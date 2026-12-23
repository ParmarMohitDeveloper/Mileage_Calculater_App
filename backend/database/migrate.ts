import { pool } from "./config";

/**
 * Idempotent database schema migration.
 * Embedded as SQL strings (instead of reading schema.sql from disk) so it
 * works identically on both local Node.js and Cloudflare Workers.
 */
const MIGRATION_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS fuel_settings (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    price_per_litre NUMERIC(10, 2) NOT NULL DEFAULT 100.00 CHECK (price_per_litre > 0),
    currency_symbol VARCHAR(8) NOT NULL DEFAULT '₹',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `INSERT INTO fuel_settings (id, price_per_litre, currency_symbol)
   VALUES (1, 100.00, '₹')
   ON CONFLICT (id) DO NOTHING`,

  `CREATE TABLE IF NOT EXISTS fuel_logs (
    id BIGSERIAL PRIMARY KEY,
    start_odometer_km NUMERIC(10, 2) NOT NULL CHECK (start_odometer_km >= 0),
    end_odometer_km NUMERIC(10, 2),
    litres NUMERIC(10, 3) NOT NULL CHECK (litres > 0),
    price_per_litre NUMERIC(10, 2) NOT NULL CHECK (price_per_litre > 0),
    total_cost NUMERIC(12, 2) NOT NULL CHECK (total_cost >= 0),
    distance_km NUMERIC(10, 2),
    mileage_kmpl NUMERIC(10, 2),
    cost_per_km NUMERIC(10, 2),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
    notes TEXT,
    filled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reserve_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_odometer_range CHECK (
      end_odometer_km IS NULL OR end_odometer_km > start_odometer_km
    )
  )`,

  `CREATE INDEX IF NOT EXISTS idx_fuel_logs_status_filled_at
   ON fuel_logs (status, filled_at DESC, id DESC)`,

  `CREATE INDEX IF NOT EXISTS idx_fuel_logs_filled_at
   ON fuel_logs (filled_at DESC, id DESC)`,

  `CREATE TABLE IF NOT EXISTS maintenance_logs (
    id BIGSERIAL PRIMARY KEY,
    title VARCHAR(140) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'general_service',
    amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
    odometer_km NUMERIC(10, 2) CHECK (odometer_km IS NULL OR odometer_km >= 0),
    next_due_km NUMERIC(10, 2) CHECK (next_due_km IS NULL OR next_due_km >= 0),
    next_due_date DATE,
    garage_name VARCHAR(120),
    payment_mode VARCHAR(30) NOT NULL DEFAULT 'upi',
    notes TEXT,
    service_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_maintenance_service_date
   ON maintenance_logs (service_date DESC, id DESC)`,

  `CREATE INDEX IF NOT EXISTS idx_maintenance_category
   ON maintenance_logs (category, service_date DESC)`,

  `CREATE TABLE IF NOT EXISTS daily_expenses (
    id BIGSERIAL PRIMARY KEY,
    title VARCHAR(140) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'other',
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    payment_mode VARCHAR(30) NOT NULL DEFAULT 'upi',
    expense_type VARCHAR(20) NOT NULL DEFAULT 'expense' CHECK (expense_type IN ('expense', 'income')),
    tags TEXT[] NOT NULL DEFAULT '{}',
    notes TEXT,
    spent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_expenses_spent_at
   ON daily_expenses (spent_at DESC, id DESC)`,

  `CREATE INDEX IF NOT EXISTS idx_expenses_category_spent_at
   ON daily_expenses (category, spent_at DESC)`,

  `CREATE INDEX IF NOT EXISTS idx_expenses_payment_mode
   ON daily_expenses (payment_mode, spent_at DESC)`,

  `CREATE TABLE IF NOT EXISTS expense_budgets (
    id BIGSERIAL PRIMARY KEY,
    month_key VARCHAR(7) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'all',
    limit_amount NUMERIC(12, 2) NOT NULL CHECK (limit_amount > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (month_key, category)
  )`,

  `CREATE TABLE IF NOT EXISTS recurring_expenses (
    id BIGSERIAL PRIMARY KEY,
    title VARCHAR(140) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'bills',
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    payment_mode VARCHAR(30) NOT NULL DEFAULT 'upi',
    day_of_month INTEGER NOT NULL DEFAULT 1 CHECK (day_of_month BETWEEN 1 AND 31),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_logged_month VARCHAR(7),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `ALTER TABLE fuel_logs ADD COLUMN IF NOT EXISTS client_uuid VARCHAR(64)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_fuel_logs_client_uuid ON fuel_logs (client_uuid) WHERE client_uuid IS NOT NULL`,

  `ALTER TABLE maintenance_logs ADD COLUMN IF NOT EXISTS client_uuid VARCHAR(64)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_maintenance_logs_client_uuid ON maintenance_logs (client_uuid) WHERE client_uuid IS NOT NULL`,

  `ALTER TABLE daily_expenses ADD COLUMN IF NOT EXISTS client_uuid VARCHAR(64)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_daily_expenses_client_uuid ON daily_expenses (client_uuid) WHERE client_uuid IS NOT NULL`,
];

let migrationPromise: Promise<void> | null = null;

export const runMigrations = async (): Promise<void> => {
  for (const statement of MIGRATION_STATEMENTS) {
    await pool.query(statement);
  }
  console.log("✅ [DB] Schema auto-migration verified");
};

/**
 * Ensures migrations run once per runtime isolate (useful for Cloudflare Workers
 * where startServer() is not invoked). Safe to call on every cold start.
 */
export const ensureMigrated = async (): Promise<void> => {
  if (!migrationPromise) {
    migrationPromise = runMigrations().catch((err) => {
      migrationPromise = null;
      throw err;
    });
  }
  await migrationPromise;
};
