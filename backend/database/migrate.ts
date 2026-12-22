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
