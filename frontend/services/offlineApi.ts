import { expensesApi, fuelApi, maintenanceApi } from '@/services/api';
import {
  generateClientUuid,
  getLocalDb,
  hasHydratedCache,
  isSqliteSupported,
  nextTempLocalId,
} from '@/services/localDb';
import {
  queryLocalBudgets,
  queryLocalDashboard,
  queryLocalExpenses,
  queryLocalFuelLogs,
  queryLocalFuelSettings,
  queryLocalMaintenance,
  queryLocalRecurring,
  queryLocalTodayLogged,
} from '@/services/offlineQueries';
import { scheduleSilentSync, syncSilently } from '@/services/syncEngine';
import {
  CompleteReservePayload,
  CreateRefillPayload,
  DashboardResponse,
  FuelLog,
  FuelSettings,
  LogsResponse,
} from '@/types/fuel';
import {
  MaintenanceLog,
  MaintenancePayload,
  MaintenanceResponse,
} from '@/types/maintenance';
import {
  DailyExpense,
  ExpenseBudget,
  ExpensePayload,
  ExpensesResponse,
  RecurringExpense,
} from '@/types/expenses';

const round2 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;

const enqueueOutbox = async (
  entity: string,
  action: string,
  localId: number | null,
  clientUuid: string | null,
  payload: unknown
): Promise<void> => {
  const db = await getLocalDb();
  await db.runAsync(
    `INSERT INTO sync_outbox (entity, action, local_id, client_uuid, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      entity,
      action,
      localId,
      clientUuid,
      JSON.stringify(payload),
      new Date().toISOString(),
    ]
  );
};

const ensureHydratedOrNetwork = async (): Promise<boolean> => {
  if (!isSqliteSupported()) return false;
  if (await hasHydratedCache()) return true;
  await syncSilently(true);
  return hasHydratedCache();
};

export const offlineFuelApi = {
  getFuelSettings: async (): Promise<FuelSettings> => {
    if (!isSqliteSupported()) return fuelApi.getFuelSettings();
    if (await ensureHydratedOrNetwork()) {
      scheduleSilentSync(100);
      return queryLocalFuelSettings();
    }
    return fuelApi.getFuelSettings();
  },

  updateFuelSettings: async (
    pricePerLitre: number,
    currencySymbol = '₹'
  ): Promise<FuelSettings> => {
    if (!isSqliteSupported()) {
      return fuelApi.updateFuelSettings(pricePerLitre, currencySymbol);
    }
    const db = await getLocalDb();
    const now = new Date().toISOString();
    const rounded = round2(pricePerLitre);
    await db.runAsync(
      `INSERT INTO local_fuel_settings (id, price_per_litre, currency_symbol, updated_at)
       VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         price_per_litre = excluded.price_per_litre,
         currency_symbol = excluded.currency_symbol,
         updated_at = excluded.updated_at`,
      [rounded, currencySymbol, now]
    );
    await enqueueOutbox('fuel_settings', 'upsert', 1, null, {
      price_per_litre: rounded,
      currency_symbol: currencySymbol,
    });
    scheduleSilentSync(50);
    return {
      id: 1,
      price_per_litre: rounded,
      currency_symbol: currencySymbol,
      updated_at: now,
    };
  },

  getDashboard: async (): Promise<DashboardResponse> => {
    if (!isSqliteSupported()) return fuelApi.getDashboard();
    if (await ensureHydratedOrNetwork()) {
      scheduleSilentSync(100);
      return queryLocalDashboard();
    }
    return fuelApi.getDashboard();
  },

  getFuelLogs: async (options?: {
    status?: 'active' | 'completed';
    limit?: number;
    offset?: number;
  }): Promise<LogsResponse> => {
    if (!isSqliteSupported()) return fuelApi.getFuelLogs(options);
    if (await ensureHydratedOrNetwork()) {
      scheduleSilentSync(100);
      return queryLocalFuelLogs(options);
    }
    return fuelApi.getFuelLogs(options);
  },

  createRefill: async (payload: CreateRefillPayload): Promise<FuelLog> => {
    if (!isSqliteSupported()) return fuelApi.createRefill(payload);

    const db = await getLocalDb();
    const settings = await queryLocalFuelSettings();
    const rate = round2(payload.price_per_litre ?? settings.price_per_litre);
    const totalCost = round2(payload.litres * rate);
    const now = new Date().toISOString();
    const filledAt = payload.filled_at ?? now;
    const clientUuid = payload.client_uuid ?? generateClientUuid();
    const localId = await nextTempLocalId();

    const record: FuelLog = {
      id: localId,
      start_odometer_km: round2(payload.start_odometer_km),
      end_odometer_km: null,
      litres: payload.litres,
      price_per_litre: rate,
      total_cost: totalCost,
      distance_km: null,
      mileage_kmpl: null,
      cost_per_km: null,
      status: 'active',
      notes: payload.notes?.trim() || null,
      filled_at: filledAt,
      reserve_at: null,
      days_lasted: null,
      created_at: now,
      updated_at: now,
    };

    await db.runAsync(
      `INSERT INTO local_fuel_logs (
        id, start_odometer_km, end_odometer_km, litres, price_per_litre,
        total_cost, distance_km, mileage_kmpl, cost_per_km, status, notes,
        filled_at, reserve_at, days_lasted, created_at, updated_at, client_uuid
      ) VALUES (?, ?, NULL, ?, ?, ?, NULL, NULL, NULL, 'active', ?, ?, NULL, NULL, ?, ?, ?)`,
      [
        record.id,
        record.start_odometer_km,
        record.litres,
        record.price_per_litre,
        record.total_cost,
        record.notes,
        record.filled_at,
        record.created_at,
        record.updated_at,
        clientUuid,
      ]
    );

    await enqueueOutbox('fuel_log', 'create', localId, clientUuid, {
      ...payload,
      price_per_litre: rate,
      filled_at: filledAt,
      client_uuid: clientUuid,
    });
    scheduleSilentSync(50);
    return record;
  },

  completeReserve: async (
    id: number,
    payload: CompleteReservePayload
  ): Promise<FuelLog> => {
    if (!isSqliteSupported()) return fuelApi.completeReserve(id, payload);

    const db = await getLocalDb();
    const existing = await db.getFirstAsync<FuelLog>(
      `SELECT * FROM local_fuel_logs WHERE id = ?`,
      [id]
    );
    if (!existing) {
      throw new Error('Fuel log not found locally');
    }

    const endKm = round2(payload.end_odometer_km);
    if (endKm <= existing.start_odometer_km) {
      throw new Error(
        `Reserve odometer (${endKm} km) must be greater than refill odometer (${existing.start_odometer_km} km)`
      );
    }

    const distanceKm = round2(endKm - existing.start_odometer_km);
    const mileageKmpl = round2(distanceKm / existing.litres);
    const costPerKm = round2(existing.total_cost / distanceKm);
    const reserveAt = payload.reserve_at ?? new Date().toISOString();
    const diffMs =
      new Date(reserveAt).getTime() - new Date(existing.filled_at).getTime();
    const daysLasted =
      Number.isFinite(diffMs) && diffMs > 0
        ? Math.max(1, Math.ceil(diffMs / 86_400_000))
        : 0;
    const notes = payload.notes?.trim() || existing.notes;
    const now = new Date().toISOString();

    await db.runAsync(
      `UPDATE local_fuel_logs
       SET end_odometer_km = ?, distance_km = ?, mileage_kmpl = ?, cost_per_km = ?,
           status = 'completed', reserve_at = ?, days_lasted = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        endKm,
        distanceKm,
        mileageKmpl,
        costPerKm,
        reserveAt,
        daysLasted,
        notes,
        now,
        id,
      ]
    );

    await enqueueOutbox('fuel_log', 'reserve', id, null, {
      ...payload,
      end_odometer_km: endKm,
      reserve_at: reserveAt,
    });
    scheduleSilentSync(50);

    return {
      ...existing,
      end_odometer_km: endKm,
      distance_km: distanceKm,
      mileage_kmpl: mileageKmpl,
      cost_per_km: costPerKm,
      status: 'completed',
      reserve_at: reserveAt,
      days_lasted: daysLasted,
      notes,
      updated_at: now,
    };
  },

  deleteFuelLog: async (id: number): Promise<{ deleted: boolean; id: number }> => {
    if (!isSqliteSupported()) return fuelApi.deleteFuelLog(id);
    const db = await getLocalDb();
    await db.runAsync(`DELETE FROM local_fuel_logs WHERE id = ?`, [id]);
    await enqueueOutbox('fuel_log', 'delete', id, null, {});
    scheduleSilentSync(50);
    return { deleted: true, id };
  },
};

export const offlineMaintenanceApi = {
  getMaintenanceLogs: async (options?: {
    month?: string;
    year?: string;
    category?: string;
    payment_mode?: string;
    q?: string;
    sort?: 'newest' | 'oldest' | 'highest' | 'lowest';
    limit?: number;
    offset?: number;
  }): Promise<MaintenanceResponse> => {
    if (!isSqliteSupported()) return maintenanceApi.getMaintenanceLogs(options);
    if (await ensureHydratedOrNetwork()) {
      scheduleSilentSync(100);
      return queryLocalMaintenance(options);
    }
    return maintenanceApi.getMaintenanceLogs(options);
  },

  createMaintenanceLog: async (
    payload: MaintenancePayload
  ): Promise<MaintenanceLog> => {
    if (!isSqliteSupported()) return maintenanceApi.createMaintenanceLog(payload);
    const db = await getLocalDb();
    const now = new Date().toISOString();
    const clientUuid = payload.client_uuid ?? generateClientUuid();
    const localId = await nextTempLocalId();

    const record: MaintenanceLog = {
      id: localId,
      title: payload.title.trim(),
      category: payload.category,
      amount: round2(payload.amount),
      odometer_km: payload.odometer_km ?? null,
      next_due_km: payload.next_due_km ?? null,
      next_due_date: payload.next_due_date ?? null,
      garage_name: payload.garage_name ?? null,
      payment_mode: payload.payment_mode,
      notes: payload.notes ?? null,
      service_date: payload.service_date ?? now,
      created_at: now,
      updated_at: now,
    };

    await db.runAsync(
      `INSERT INTO local_maintenance_logs (
        id, title, category, amount, odometer_km, next_due_km, next_due_date,
        garage_name, payment_mode, notes, service_date, created_at, updated_at, client_uuid
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.title,
        record.category,
        record.amount,
        record.odometer_km,
        record.next_due_km,
        record.next_due_date,
        record.garage_name,
        record.payment_mode,
        record.notes,
        record.service_date,
        record.created_at,
        record.updated_at,
        clientUuid,
      ]
    );

    await enqueueOutbox('maintenance', 'create', localId, clientUuid, {
      ...payload,
      service_date: record.service_date,
      client_uuid: clientUuid,
    });
    scheduleSilentSync(50);
    return record;
  },

  updateMaintenanceLog: async (
    id: number,
    payload: MaintenancePayload
  ): Promise<MaintenanceLog> => {
    if (!isSqliteSupported()) {
      return maintenanceApi.updateMaintenanceLog(id, payload);
    }
    const db = await getLocalDb();
    const now = new Date().toISOString();
    const serviceDate = payload.service_date ?? now;

    await db.runAsync(
      `UPDATE local_maintenance_logs
       SET title = ?, category = ?, amount = ?, odometer_km = ?, next_due_km = ?,
           next_due_date = ?, garage_name = ?, payment_mode = ?, notes = ?,
           service_date = ?, updated_at = ?
       WHERE id = ?`,
      [
        payload.title.trim(),
        payload.category,
        round2(payload.amount),
        payload.odometer_km ?? null,
        payload.next_due_km ?? null,
        payload.next_due_date ?? null,
        payload.garage_name ?? null,
        payload.payment_mode,
        payload.notes ?? null,
        serviceDate,
        now,
        id,
      ]
    );

    await enqueueOutbox('maintenance', 'update', id, null, {
      ...payload,
      service_date: serviceDate,
    });
    scheduleSilentSync(50);

    return {
      id,
      title: payload.title.trim(),
      category: payload.category,
      amount: round2(payload.amount),
      odometer_km: payload.odometer_km ?? null,
      next_due_km: payload.next_due_km ?? null,
      next_due_date: payload.next_due_date ?? null,
      garage_name: payload.garage_name ?? null,
      payment_mode: payload.payment_mode,
      notes: payload.notes ?? null,
      service_date: serviceDate,
      created_at: now,
      updated_at: now,
    };
  },

  deleteMaintenanceLog: async (
    id: number
  ): Promise<{ deleted: boolean; id: number }> => {
    if (!isSqliteSupported()) return maintenanceApi.deleteMaintenanceLog(id);
    const db = await getLocalDb();
    await db.runAsync(`DELETE FROM local_maintenance_logs WHERE id = ?`, [id]);
    await enqueueOutbox('maintenance', 'delete', id, null, {});
    scheduleSilentSync(50);
    return { deleted: true, id };
  },
};

export const offlineExpensesApi = {
  getExpenses: async (options?: {
    month?: string;
    from?: string;
    to?: string;
    category?: string;
    payment_mode?: string;
    type?: 'expense' | 'income';
    min_amount?: string;
    max_amount?: string;
    tag?: string;
    q?: string;
    sort?: 'newest' | 'oldest' | 'highest' | 'lowest';
    limit?: number;
    offset?: number;
  }): Promise<ExpensesResponse> => {
    if (!isSqliteSupported()) return expensesApi.getExpenses(options);
    if (await ensureHydratedOrNetwork()) {
      scheduleSilentSync(100);
      return queryLocalExpenses(options);
    }
    return expensesApi.getExpenses(options);
  },

  getTodayStatus: async (): Promise<{ logged_today: boolean }> => {
    if (!isSqliteSupported()) return expensesApi.getTodayStatus();
    if (await hasHydratedCache()) {
      return { logged_today: await queryLocalTodayLogged() };
    }
    return expensesApi.getTodayStatus();
  },

  createExpense: async (payload: ExpensePayload): Promise<DailyExpense> => {
    if (!isSqliteSupported()) return expensesApi.createExpense(payload);
    const db = await getLocalDb();
    const now = new Date().toISOString();
    const clientUuid = payload.client_uuid ?? generateClientUuid();
    const localId = await nextTempLocalId();
    const tags = payload.tags ?? [];
    const spentAt = payload.spent_at ?? now;

    const record: DailyExpense = {
      id: localId,
      title: payload.title.trim(),
      category: payload.category,
      amount: round2(payload.amount),
      payment_mode: payload.payment_mode,
      expense_type: payload.expense_type,
      tags,
      notes: payload.notes ?? null,
      spent_at: spentAt,
      created_at: now,
      updated_at: now,
    };

    await db.runAsync(
      `INSERT INTO local_daily_expenses (
        id, title, category, amount, payment_mode, expense_type, tags_json,
        notes, spent_at, created_at, updated_at, client_uuid
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.title,
        record.category,
        record.amount,
        record.payment_mode,
        record.expense_type,
        JSON.stringify(tags),
        record.notes,
        record.spent_at,
        record.created_at,
        record.updated_at,
        clientUuid,
      ]
    );

    await enqueueOutbox('expense', 'create', localId, clientUuid, {
      ...payload,
      spent_at: spentAt,
      client_uuid: clientUuid,
    });
    scheduleSilentSync(50);
    return record;
  },

  updateExpense: async (
    id: number,
    payload: ExpensePayload
  ): Promise<DailyExpense> => {
    if (!isSqliteSupported()) return expensesApi.updateExpense(id, payload);
    const db = await getLocalDb();
    const now = new Date().toISOString();
    const tags = payload.tags ?? [];
    const spentAt = payload.spent_at ?? now;

    await db.runAsync(
      `UPDATE local_daily_expenses
       SET title = ?, category = ?, amount = ?, payment_mode = ?, expense_type = ?,
           tags_json = ?, notes = ?, spent_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        payload.title.trim(),
        payload.category,
        round2(payload.amount),
        payload.payment_mode,
        payload.expense_type,
        JSON.stringify(tags),
        payload.notes ?? null,
        spentAt,
        now,
        id,
      ]
    );

    await enqueueOutbox('expense', 'update', id, null, {
      ...payload,
      spent_at: spentAt,
    });
    scheduleSilentSync(50);

    return {
      id,
      title: payload.title.trim(),
      category: payload.category,
      amount: round2(payload.amount),
      payment_mode: payload.payment_mode,
      expense_type: payload.expense_type,
      tags,
      notes: payload.notes ?? null,
      spent_at: spentAt,
      created_at: now,
      updated_at: now,
    };
  },

  deleteExpense: async (
    id: number
  ): Promise<{ deleted: boolean; id: number }> => {
    if (!isSqliteSupported()) return expensesApi.deleteExpense(id);
    const db = await getLocalDb();
    await db.runAsync(`DELETE FROM local_daily_expenses WHERE id = ?`, [id]);
    await enqueueOutbox('expense', 'delete', id, null, {});
    scheduleSilentSync(50);
    return { deleted: true, id };
  },

  getBudgets: async (
    month?: string
  ): Promise<{ month_key: string; budgets: ExpenseBudget[] }> => {
    if (!isSqliteSupported()) return expensesApi.getBudgets(month);
    if (await ensureHydratedOrNetwork()) {
      scheduleSilentSync(100);
      return queryLocalBudgets(month);
    }
    return expensesApi.getBudgets(month);
  },

  upsertBudget: async (
    limit_amount: number,
    month_key = 'default',
    category = 'all'
  ): Promise<ExpenseBudget> => {
    if (!isSqliteSupported()) {
      return expensesApi.upsertBudget(limit_amount, month_key, category);
    }
    const db = await getLocalDb();
    const now = new Date().toISOString();
    const rounded = round2(limit_amount);
    const localId = await nextTempLocalId();

    await db.runAsync(
      `INSERT INTO local_expense_budgets (id, month_key, category, limit_amount, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(month_key, category) DO UPDATE SET
         limit_amount = excluded.limit_amount,
         updated_at = excluded.updated_at`,
      [localId, month_key, category, rounded, now]
    );

    await enqueueOutbox('budget', 'upsert', null, null, {
      limit_amount: rounded,
      month_key,
      category,
    });
    scheduleSilentSync(50);

    return {
      id: localId,
      month_key,
      category,
      limit_amount: rounded,
      updated_at: now,
    };
  },

  getRecurring: async (): Promise<{
    month_key: string;
    recurring: RecurringExpense[];
  }> => {
    if (!isSqliteSupported()) return expensesApi.getRecurring();
    if (await ensureHydratedOrNetwork()) {
      scheduleSilentSync(100);
      return queryLocalRecurring();
    }
    return expensesApi.getRecurring();
  },

  createRecurring: async (payload: {
    title: string;
    category: string;
    amount: number;
    payment_mode: string;
    day_of_month: number;
  }): Promise<RecurringExpense> => {
    if (!isSqliteSupported()) return expensesApi.createRecurring(payload);
    const db = await getLocalDb();
    const now = new Date().toISOString();
    const localId = await nextTempLocalId();

    await db.runAsync(
      `INSERT INTO local_recurring_expenses (
        id, title, category, amount, payment_mode, day_of_month, is_active, last_logged_month, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?)`,
      [
        localId,
        payload.title.trim(),
        payload.category,
        round2(payload.amount),
        payload.payment_mode,
        payload.day_of_month,
        now,
      ]
    );

    await enqueueOutbox('recurring', 'create', localId, null, payload);
    scheduleSilentSync(50);

    return {
      id: localId,
      title: payload.title.trim(),
      category: payload.category,
      amount: round2(payload.amount),
      payment_mode: payload.payment_mode,
      day_of_month: payload.day_of_month,
      is_active: true,
      last_logged_month: null,
      logged_this_month: false,
      created_at: now,
    };
  },

  logRecurring: async (id: number): Promise<DailyExpense> => {
    if (!isSqliteSupported()) return expensesApi.logRecurring(id);
    const db = await getLocalDb();
    const rec = await db.getFirstAsync<{
      id: number;
      title: string;
      category: string;
      amount: number;
      payment_mode: string;
    }>(`SELECT * FROM local_recurring_expenses WHERE id = ?`, [id]);

    if (!rec) {
      throw new Error('Recurring item not found locally');
    }

    const now = new Date().toISOString();
    const monthKey = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
    })
      .format(new Date())
      .slice(0, 7);

    const expId = await nextTempLocalId();
    const expense: DailyExpense = {
      id: expId,
      title: rec.title,
      category: rec.category,
      amount: rec.amount,
      payment_mode: rec.payment_mode,
      expense_type: 'expense',
      tags: ['recurring'],
      notes: `Recurring (${monthKey})`,
      spent_at: now,
      created_at: now,
      updated_at: now,
    };

    await db.runAsync(
      `INSERT INTO local_daily_expenses (
        id, title, category, amount, payment_mode, expense_type, tags_json, notes, spent_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'expense', ?, ?, ?, ?, ?)`,
      [
        expense.id,
        expense.title,
        expense.category,
        expense.amount,
        expense.payment_mode,
        JSON.stringify(expense.tags),
        expense.notes,
        expense.spent_at,
        expense.created_at,
        expense.updated_at,
      ]
    );
    await db.runAsync(
      `UPDATE local_recurring_expenses SET last_logged_month = ? WHERE id = ?`,
      [monthKey, id]
    );

    await enqueueOutbox('recurring', 'log_recurring', id, null, {});
    scheduleSilentSync(50);
    return expense;
  },

  deleteRecurring: async (
    id: number
  ): Promise<{ deleted: boolean; id: number }> => {
    if (!isSqliteSupported()) return expensesApi.deleteRecurring(id);
    const db = await getLocalDb();
    await db.runAsync(`DELETE FROM local_recurring_expenses WHERE id = ?`, [id]);
    await enqueueOutbox('recurring', 'delete', id, null, {});
    scheduleSilentSync(50);
    return { deleted: true, id };
  },
};
