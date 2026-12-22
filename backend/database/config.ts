import dotenv from "dotenv";
import { Pool } from "pg";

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

const rawDatabaseUrl = process.env.DATABASE_URL ?? "";
const isNeon = rawDatabaseUrl.includes("neon.tech");
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

export const config: AppConfig = {
  port: Number(process.env.PORT) || 3000,
  databaseUrl: rawDatabaseUrl,
  allowedOrigins,
};

if (config.databaseUrl) {
  if (isNeon) {
    console.log("🚀 [DB] Connected to PRODUCTION — Neon Cloud PostgreSQL");
  } else {
    console.log("🟢 [DB] Connected to LOCAL — PostgreSQL");
  }
}

export const pool = new Pool({
  connectionString: config.databaseUrl || undefined,
  ssl: isNeon ? { rejectUnauthorized: false } : false,
});

export const connectDatabase = async (): Promise<void> => {
  if (!config.databaseUrl) {
    throw new Error("DATABASE_URL is missing in environment variables");
  }
  await pool.query("SELECT NOW()");
};
