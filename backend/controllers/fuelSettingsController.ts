import { Request, Response } from "express";
import { pool } from "../database/config";

interface FuelSettingsRow {
  id: number;
  price_per_litre: string | number;
  currency_symbol: string;
  updated_at: string | Date;
}

export interface FuelSettingsDTO {
  id: number;
  price_per_litre: number;
  currency_symbol: string;
  updated_at: string;
}

const mapSettings = (row: FuelSettingsRow): FuelSettingsDTO => ({
  id: Number(row.id),
  price_per_litre: Number(row.price_per_litre),
  currency_symbol: row.currency_symbol || "₹",
  updated_at:
    row.updated_at instanceof Date
      ? row.updated_at.toISOString()
      : String(row.updated_at),
});

export const ensureFuelSettingsRow = async (): Promise<FuelSettingsDTO> => {
  // Fast read path first — avoids unnecessary write lock on every GET
  const existing = await pool.query<FuelSettingsRow>(
    `SELECT id, price_per_litre, currency_symbol, updated_at
     FROM fuel_settings
     WHERE id = 1`
  );

  if (existing.rows[0]) {
    return mapSettings(existing.rows[0]);
  }

  const inserted = await pool.query<FuelSettingsRow>(
    `INSERT INTO fuel_settings (id, price_per_litre, currency_symbol)
     VALUES (1, 100.00, '₹')
     ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id
     RETURNING id, price_per_litre, currency_symbol, updated_at`
  );

  return mapSettings(inserted.rows[0]);
};

export const getFuelSettings = async (
  _req: Request,
  res: Response
): Promise<void> => {
  try {
    const settings = await ensureFuelSettingsRow();
    res.json(settings);
  } catch (error) {
    console.error("Error fetching fuel settings:", error);
    res.status(500).json({ error: "Failed to fetch fuel price settings" });
  }
};

export const updateFuelSettings = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { price_per_litre, currency_symbol } = req.body ?? {};
    const parsedPrice = Number(price_per_litre);

    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      res
        .status(400)
        .json({ error: "price_per_litre must be a positive number" });
      return;
    }

    const roundedPrice = Math.round((parsedPrice + Number.EPSILON) * 100) / 100;
    const symbol =
      typeof currency_symbol === "string" && currency_symbol.trim().length > 0
        ? currency_symbol.trim().slice(0, 8)
        : "₹";

    const result = await pool.query<FuelSettingsRow>(
      `INSERT INTO fuel_settings (id, price_per_litre, currency_symbol, updated_at)
       VALUES (1, $1, $2, NOW())
       ON CONFLICT (id) DO UPDATE
       SET price_per_litre = EXCLUDED.price_per_litre,
           currency_symbol = EXCLUDED.currency_symbol,
           updated_at = NOW()
       RETURNING id, price_per_litre, currency_symbol, updated_at`,
      [roundedPrice, symbol]
    );

    res.json(mapSettings(result.rows[0]));
  } catch (error) {
    console.error("Error updating fuel settings:", error);
    res.status(500).json({ error: "Failed to update fuel price settings" });
  }
};
