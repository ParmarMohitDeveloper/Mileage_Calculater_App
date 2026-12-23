import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

import type { BootstrapSnapshot } from '@/services/api';

const DB_NAME = 'ridespend_offline_v1.db';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export const isSqliteSupported = (): boolean => Platform.OS !== 'web';

export const getLocalDb = async (): Promise<SQLite.SQLiteDatabase> => {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync(`
        PRAGMA journal_mode = WAL;

        CREATE TABLE IF NOT EXISTS local_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS local_fuel_settings (
          id INTEGER PRIMARY KEY DEFAULT 1,
          price_per_litre REAL NOT NULL DEFAULT 100.0,
          currency_symbol TEXT NOT NULL DEFAULT '₹',
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS local_fuel_logs (
          id INTEGER PRIMARY KEY,
          start_odometer_km REAL NOT NULL,
          end_odometer_km REAL,
          litres REAL NOT NULL,
          price_per_litre REAL NOT NULL,
          total_cost REAL NOT NULL,
          distance_km REAL,
          mileage_kmpl REAL,
          cost_per_km REAL,
          status TEXT NOT NULL,
          notes TEXT,
          filled_at TEXT NOT NULL,
          reserve_at TEXT,
          days_lasted INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          client_uuid TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_local_fuel_filled
          ON local_fuel_logs (filled_at DESC, id DESC);

        CREATE TABLE IF NOT EXISTS local_maintenance_logs (
          id INTEGER PRIMARY KEY,
          title TEXT NOT NULL,
          category TEXT NOT NULL,
          amount REAL NOT NULL,
          odometer_km REAL,
          next_due_km REAL,
          next_due_date TEXT,
          garage_name TEXT,
          payment_mode TEXT NOT NULL,
          notes TEXT,
          service_date TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          client_uuid TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_local_maint_date
          ON local_maintenance_logs (service_date DESC, id DESC);

        CREATE TABLE IF NOT EXISTS local_daily_expenses (
          id INTEGER PRIMARY KEY,
          title TEXT NOT NULL,
          category TEXT NOT NULL,
          amount REAL NOT NULL,
          payment_mode TEXT NOT NULL,
          expense_type TEXT NOT NULL,
          tags_json TEXT NOT NULL DEFAULT '[]',
          notes TEXT,
          spent_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          client_uuid TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_local_exp_date
          ON local_daily_expenses (spent_at DESC, id DESC);

        CREATE TABLE IF NOT EXISTS local_expense_budgets (
          id INTEGER PRIMARY KEY,
          month_key TEXT NOT NULL,
          category TEXT NOT NULL,
          limit_amount REAL NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE (month_key, category)
        );

        CREATE TABLE IF NOT EXISTS local_recurring_expenses (
          id INTEGER PRIMARY KEY,
          title TEXT NOT NULL,
          category TEXT NOT NULL,
          amount REAL NOT NULL,
          payment_mode TEXT NOT NULL,
          day_of_month INTEGER NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          last_logged_month TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sync_outbox (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity TEXT NOT NULL,
          action TEXT NOT NULL,
          local_id INTEGER,
          client_uuid TEXT,
          payload_json TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sync_id_map (
          local_id INTEGER PRIMARY KEY,
          entity TEXT NOT NULL,
          server_id INTEGER NOT NULL
        );
      `);

      await db.runAsync(
        `INSERT OR IGNORE INTO local_fuel_settings (id, price_per_litre, currency_symbol, updated_at)
         VALUES (1, 100.0, '₹', ?)`,
        [new Date().toISOString()]
      );

      return db;
    })().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
};

export const generateClientUuid = (): string =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const nextTempLocalId = async (): Promise<number> => {
  const db = await getLocalDb();
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM local_meta WHERE key = 'temp_id_seq'`
  );
  const next = row ? Number(row.value) - 1 : -1;
  await db.runAsync(
    `INSERT INTO local_meta (key, value) VALUES ('temp_id_seq', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [String(next)]
  );
  return next;
};

export const hasHydratedCache = async (): Promise<boolean> => {
  if (!isSqliteSupported()) return false;
  const db = await getLocalDb();
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM local_meta WHERE key = 'last_bootstrap_at'`
  );
  return Boolean(row?.value);
};

export const replaceLocalCacheFromBootstrap = async (
  snapshot: BootstrapSnapshot
): Promise<void> => {
  if (!isSqliteSupported()) return;
  const db = await getLocalDb();

  await db.withExclusiveTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO local_fuel_settings (id, price_per_litre, currency_symbol, updated_at)
       VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         price_per_litre = excluded.price_per_litre,
         currency_symbol = excluded.currency_symbol,
         updated_at = excluded.updated_at`,
      [
        snapshot.settings.price_per_litre,
        snapshot.settings.currency_symbol,
        snapshot.settings.updated_at,
      ]
    );

    await db.runAsync(`DELETE FROM local_fuel_logs`);
    for (const f of snapshot.fuel_logs) {
      await db.runAsync(
        `INSERT INTO local_fuel_logs (
          id, start_odometer_km, end_odometer_km, litres, price_per_litre,
          total_cost, distance_km, mileage_kmpl, cost_per_km, status, notes,
          filled_at, reserve_at, days_lasted, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          f.id,
          f.start_odometer_km,
          f.end_odometer_km,
          f.litres,
          f.price_per_litre,
          f.total_cost,
          f.distance_km,
          f.mileage_kmpl,
          f.cost_per_km,
          f.status,
          f.notes,
          f.filled_at,
          f.reserve_at,
          f.days_lasted,
          f.created_at,
          f.updated_at,
        ]
      );
    }

    await db.runAsync(`DELETE FROM local_maintenance_logs`);
    for (const m of snapshot.maintenance_logs) {
      await db.runAsync(
        `INSERT INTO local_maintenance_logs (
          id, title, category, amount, odometer_km, next_due_km, next_due_date,
          garage_name, payment_mode, notes, service_date, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          m.id,
          m.title,
          m.category,
          m.amount,
          m.odometer_km,
          m.next_due_km,
          m.next_due_date,
          m.garage_name,
          m.payment_mode,
          m.notes,
          m.service_date,
          m.created_at,
          m.updated_at,
        ]
      );
    }

    await db.runAsync(`DELETE FROM local_daily_expenses`);
    for (const e of snapshot.daily_expenses) {
      await db.runAsync(
        `INSERT INTO local_daily_expenses (
          id, title, category, amount, payment_mode, expense_type, tags_json,
          notes, spent_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          e.id,
          e.title,
          e.category,
          e.amount,
          e.payment_mode,
          e.expense_type,
          JSON.stringify(e.tags ?? []),
          e.notes,
          e.spent_at,
          e.created_at,
          e.updated_at,
        ]
      );
    }

    await db.runAsync(`DELETE FROM local_expense_budgets`);
    for (const b of snapshot.budgets) {
      await db.runAsync(
        `INSERT INTO local_expense_budgets (id, month_key, category, limit_amount, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [b.id, b.month_key, b.category, b.limit_amount, b.updated_at]
      );
    }

    await db.runAsync(`DELETE FROM local_recurring_expenses`);
    for (const r of snapshot.recurring) {
      await db.runAsync(
        `INSERT INTO local_recurring_expenses (
          id, title, category, amount, payment_mode, day_of_month, is_active,
          last_logged_month, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          r.id,
          r.title,
          r.category,
          r.amount,
          r.payment_mode,
          r.day_of_month,
          r.is_active ? 1 : 0,
          r.last_logged_month,
          r.created_at,
        ]
      );
    }

    await db.runAsync(
      `INSERT INTO local_meta (key, value) VALUES ('last_bootstrap_at', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [snapshot.server_time]
    );
  });
};
