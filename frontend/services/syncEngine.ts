import NetInfo from '@react-native-community/netinfo';
import { AppState, Platform } from 'react-native';

import {
  expensesApi,
  fuelApi,
  maintenanceApi,
  syncApi,
} from '@/services/api';
import {
  getLocalDb,
  isSqliteSupported,
  replaceLocalCacheFromBootstrap,
} from '@/services/localDb';
import { CompleteReservePayload, CreateRefillPayload } from '@/types/fuel';
import { MaintenancePayload } from '@/types/maintenance';
import { ExpensePayload } from '@/types/expenses';

interface OutboxRow {
  id: number;
  entity: string;
  action: string;
  local_id: number | null;
  client_uuid: string | null;
  payload_json: string;
  attempts: number;
}

type SyncListener = () => void;
const listeners = new Set<SyncListener>();

let isSyncing = false;
let initialized = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;

export const subscribeSyncUpdates = (listener: SyncListener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const notifyListeners = () => {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
};

const resolveServerId = async (
  entity: string,
  localId: number | null
): Promise<number | null> => {
  if (localId === null) return null;
  if (localId > 0) return localId;
  const db = await getLocalDb();
  const mapped = await db.getFirstAsync<{ server_id: number }>(
    `SELECT server_id FROM sync_id_map WHERE local_id = ? AND entity = ?`,
    [localId, entity]
  );
  return mapped ? mapped.server_id : null;
};

const isNotFoundError = (err: unknown): boolean => {
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return msg.includes('not found') || msg.includes('404');
};

const isNetworkError = (err: unknown): boolean => {
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('cannot reach backend') ||
    msg.includes('network request failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('timeout')
  );
};

const processOutboxRow = async (row: OutboxRow): Promise<void> => {
  const db = await getLocalDb();
  const payload = JSON.parse(row.payload_json);

  if (row.entity === 'fuel_settings' && row.action === 'upsert') {
    await fuelApi.updateFuelSettings(
      payload.price_per_litre,
      payload.currency_symbol ?? '₹'
    );
    return;
  }

  if (row.entity === 'fuel_log') {
    if (row.action === 'create') {
      const created = await fuelApi.createRefill(payload as CreateRefillPayload);
      if (row.local_id !== null && row.local_id < 0) {
        await db.runAsync(
          `INSERT OR REPLACE INTO sync_id_map (local_id, entity, server_id) VALUES (?, 'fuel_log', ?)`,
          [row.local_id, created.id]
        );
        await db.runAsync(
          `UPDATE local_fuel_logs SET id = ? WHERE id = ?`,
          [created.id, row.local_id]
        );
      }
      return;
    }

    const targetId = await resolveServerId('fuel_log', row.local_id);
    if (!targetId) return;

    if (row.action === 'reserve') {
      await fuelApi.completeReserve(targetId, payload as CompleteReservePayload);
      return;
    }
    if (row.action === 'delete') {
      await fuelApi.deleteFuelLog(targetId);
      return;
    }
  }

  if (row.entity === 'maintenance') {
    if (row.action === 'create') {
      const created = await maintenanceApi.createMaintenanceLog(
        payload as MaintenancePayload
      );
      if (row.local_id !== null && row.local_id < 0) {
        await db.runAsync(
          `INSERT OR REPLACE INTO sync_id_map (local_id, entity, server_id) VALUES (?, 'maintenance', ?)`,
          [row.local_id, created.id]
        );
        await db.runAsync(
          `UPDATE local_maintenance_logs SET id = ? WHERE id = ?`,
          [created.id, row.local_id]
        );
      }
      return;
    }

    const targetId = await resolveServerId('maintenance', row.local_id);
    if (!targetId) return;

    if (row.action === 'update') {
      await maintenanceApi.updateMaintenanceLog(
        targetId,
        payload as MaintenancePayload
      );
      return;
    }
    if (row.action === 'delete') {
      await maintenanceApi.deleteMaintenanceLog(targetId);
      return;
    }
  }

  if (row.entity === 'expense') {
    if (row.action === 'create') {
      const created = await expensesApi.createExpense(payload as ExpensePayload);
      if (row.local_id !== null && row.local_id < 0) {
        await db.runAsync(
          `INSERT OR REPLACE INTO sync_id_map (local_id, entity, server_id) VALUES (?, 'expense', ?)`,
          [row.local_id, created.id]
        );
        await db.runAsync(
          `UPDATE local_daily_expenses SET id = ? WHERE id = ?`,
          [created.id, row.local_id]
        );
      }
      return;
    }

    const targetId = await resolveServerId('expense', row.local_id);
    if (!targetId) return;

    if (row.action === 'update') {
      await expensesApi.updateExpense(targetId, payload as ExpensePayload);
      return;
    }
    if (row.action === 'delete') {
      await expensesApi.deleteExpense(targetId);
      return;
    }
  }

  if (row.entity === 'budget' && row.action === 'upsert') {
    await expensesApi.upsertBudget(
      payload.limit_amount,
      payload.month_key ?? 'default',
      payload.category ?? 'all'
    );
    return;
  }

  if (row.entity === 'recurring') {
    if (row.action === 'create') {
      const created = await expensesApi.createRecurring(payload);
      if (row.local_id !== null && row.local_id < 0) {
        await db.runAsync(
          `INSERT OR REPLACE INTO sync_id_map (local_id, entity, server_id) VALUES (?, 'recurring', ?)`,
          [row.local_id, created.id]
        );
        await db.runAsync(
          `UPDATE local_recurring_expenses SET id = ? WHERE id = ?`,
          [created.id, row.local_id]
        );
      }
      return;
    }

    const targetId = await resolveServerId('recurring', row.local_id);
    if (!targetId) return;

    if (row.action === 'log_recurring') {
      await expensesApi.logRecurring(targetId);
      return;
    }
    if (row.action === 'delete') {
      await expensesApi.deleteRecurring(targetId);
      return;
    }
  }
};

export const syncSilently = async (pullIfEmpty = true): Promise<boolean> => {
  if (!isSqliteSupported() || isSyncing) return false;

  const net = await NetInfo.fetch().catch(() => null);
  if (net && (!net.isConnected || net.isInternetReachable === false)) {
    return false;
  }

  isSyncing = true;
  let changed = false;

  try {
    const db = await getLocalDb();
    const queue = await db.getAllAsync<OutboxRow>(
      `SELECT * FROM sync_outbox ORDER BY id ASC`
    );

    for (const row of queue) {
      try {
        await processOutboxRow(row);
        await db.runAsync(`DELETE FROM sync_outbox WHERE id = ?`, [row.id]);
        changed = true;
      } catch (err) {
        if (isNotFoundError(err)) {
          // Stale update/delete for a row already removed on server
          await db.runAsync(`DELETE FROM sync_outbox WHERE id = ?`, [row.id]);
          changed = true;
          continue;
        }

        const msg = err instanceof Error ? err.message : 'Sync failed';
        await db.runAsync(
          `UPDATE sync_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?`,
          [msg, row.id]
        );

        if (isNetworkError(err)) {
          break;
        }
        // Drop invalid 4xx payload after 3 failed attempts so queue never stalls permanently
        if (row.attempts + 1 >= 3) {
          await db.runAsync(`DELETE FROM sync_outbox WHERE id = ?`, [row.id]);
        }
      }
    }

    if (pullIfEmpty) {
      const remaining = await db.getFirstAsync<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM sync_outbox`
      );
      if ((remaining?.cnt ?? 0) === 0) {
        const snapshot = await syncApi.getBootstrap();
        await replaceLocalCacheFromBootstrap(snapshot);
        changed = true;
      }
    }
  } catch {
    // Completely silent in background
  } finally {
    isSyncing = false;
    if (changed) {
      notifyListeners();
    }
  }

  return changed;
};

export const scheduleSilentSync = (delayMs = 250): void => {
  if (!isSqliteSupported()) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    void syncSilently(true);
  }, delayMs);
};

export const startBackgroundSyncEngine = (): (() => void) => {
  if (!isSqliteSupported() || Platform.OS === 'web' || initialized) {
    return () => {};
  }
  initialized = true;

  void syncSilently(true);

  const unsubNet = NetInfo.addEventListener((state) => {
    if (state.isConnected && state.isInternetReachable !== false) {
      scheduleSilentSync(300);
    }
  });

  const appStateSub = AppState.addEventListener('change', (nextState) => {
    if (nextState === 'active') {
      scheduleSilentSync(300);
    }
  });

  return () => {
    initialized = false;
    unsubNet();
    appStateSub.remove();
  };
};
