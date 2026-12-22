import dotenv from "dotenv";
import { Pool as PgPool, QueryResult, QueryResultRow } from "pg";
import { neon } from "@neondatabase/serverless";

// Load local .env file when running in Node (no-op on Cloudflare Workers)
try {
  dotenv.config();
} catch {
  // Ignore when filesystem/.env loading is unavailable in Workers runtime
}

export interface AppConfig {
  port: number;
  databaseUrl: string;
  allowedOrigins: string[];
}

const getDatabaseUrl = (): string => process.env.DATABASE_URL ?? "";

const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

export const config: AppConfig = {
  port: Number(process.env.PORT) || 3000,
  get databaseUrl() {
    return getDatabaseUrl();
  },
  allowedOrigins,
};

let localPgPool: PgPool | null = null;

const getLocalPool = (connectionString: string): PgPool => {
  if (!localPgPool) {
    localPgPool = new PgPool({ connectionString, ssl: false });
  }
  return localPgPool;
};

/**
 * Dual-runtime PostgreSQL adapter:
 * - Uses @neondatabase/serverless (HTTP fetch) for Neon Cloud URLs, which works
 *   natively on Cloudflare Workers without raw TCP proxy errors.
 * - Uses standard pg Pool for local PostgreSQL during development.
 */
export const pool = {
  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<QueryResult<T>> {
    const connectionString = getDatabaseUrl();

    if (!connectionString) {
      throw new Error("DATABASE_URL is missing in environment variables");
    }

    const isNeon = connectionString.includes("neon.tech");

    if (isNeon) {
      const sql = neon(connectionString);
      const rows = (await sql.query(text, params ?? [])) as T[];
      return {
        rows,
        rowCount: rows.length,
        command: "",
        oid: 0,
        fields: [],
      };
    }

    const pgPool = getLocalPool(connectionString);
    return pgPool.query<T>(text, params);
  },
};

export const connectDatabase = async (): Promise<void> => {
  const connectionString = getDatabaseUrl();
  if (!connectionString) {
    throw new Error("DATABASE_URL is missing in environment variables");
  }
  if (connectionString.includes("neon.tech")) {
    console.log("🚀 [DB] Connected to PRODUCTION — Neon Cloud PostgreSQL");
  } else {
    console.log("🟢 [DB] Connected to LOCAL — PostgreSQL");
  }
  await pool.query("SELECT NOW()");
};
