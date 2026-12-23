import { Request, Response } from "express";
import { pool } from "../database/config";
import { ensureFuelSettingsRow } from "./fuelSettingsController";

type FuelLogStatus = "active" | "completed";

interface FuelLogRow {
  id: string | number;
  start_odometer_km: string | number;
  end_odometer_km: string | number | null;
  litres: string | number;
  price_per_litre: string | number;
  total_cost: string | number;
  distance_km: string | number | null;
  mileage_kmpl: string | number | null;
  cost_per_km: string | number | null;
  status: FuelLogStatus;
  notes: string | null;
  filled_at: string | Date;
  reserve_at: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
}

interface SummaryAggregateRow {
  total_count: string;
  total_cycles: string;
  total_distance_km: string;
  total_litres: string;
  total_cost: string;
  total_cost_completed: string;
}

export interface FuelLogDTO {
  id: number;
  start_odometer_km: number;
  end_odometer_km: number | null;
  litres: number;
  price_per_litre: number;
  total_cost: number;
  distance_km: number | null;
  mileage_kmpl: number | null;
  cost_per_km: number | null;
  status: FuelLogStatus;
  notes: string | null;
  filled_at: string;
  reserve_at: string | null;
  days_lasted: number | null;
  created_at: string;
  updated_at: string;
}

export interface FuelSummaryDTO {
  total_cycles: number;
  total_distance_km: number;
  total_litres: number;
  total_cost: number;
  avg_mileage_kmpl: number | null;
  avg_cost_per_km: number | null;
}

const LOG_COLUMNS = `
  id,
  start_odometer_km,
  end_odometer_km,
  litres,
  price_per_litre,
  total_cost,
  distance_km,
  mileage_kmpl,
  cost_per_km,
  status,
  notes,
  filled_at,
  reserve_at,
  created_at,
  updated_at
`;

const SUMMARY_QUERY = `
  SELECT
    COUNT(*)::text AS total_count,
    COUNT(*) FILTER (WHERE status = 'completed')::text AS total_cycles,
    COALESCE(SUM(distance_km) FILTER (WHERE status = 'completed'), 0)::text AS total_distance_km,
    COALESCE(SUM(litres) FILTER (WHERE status = 'completed'), 0)::text AS total_litres,
    COALESCE(SUM(total_cost), 0)::text AS total_cost,
    COALESCE(SUM(total_cost) FILTER (WHERE status = 'completed'), 0)::text AS total_cost_completed
  FROM fuel_logs
`;

const round2 = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

const round3 = (value: number): number =>
  Math.round((value + Number.EPSILON) * 1000) / 1000;

const toIso = (value: string | Date): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const computeDaysLasted = (
  filledAt: string | Date,
  reserveAt: string | Date | null
): number | null => {
  if (!reserveAt) return null;
  const diffMs = new Date(reserveAt).getTime() - new Date(filledAt).getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 0;
  return Math.max(1, Math.ceil(diffMs / 86_400_000));
};

const mapFuelLog = (row: FuelLogRow): FuelLogDTO => ({
  id: Number(row.id),
  start_odometer_km: Number(row.start_odometer_km),
  end_odometer_km:
    row.end_odometer_km !== null ? Number(row.end_odometer_km) : null,
  litres: Number(row.litres),
  price_per_litre: Number(row.price_per_litre),
  total_cost: Number(row.total_cost),
  distance_km: row.distance_km !== null ? Number(row.distance_km) : null,
  mileage_kmpl: row.mileage_kmpl !== null ? Number(row.mileage_kmpl) : null,
  cost_per_km: row.cost_per_km !== null ? Number(row.cost_per_km) : null,
  status: row.status,
  notes: row.notes,
  filled_at: toIso(row.filled_at),
  reserve_at: row.reserve_at ? toIso(row.reserve_at) : null,
  days_lasted: computeDaysLasted(row.filled_at, row.reserve_at),
  created_at: toIso(row.created_at),
  updated_at: toIso(row.updated_at),
});

const mapSummary = (
  row: SummaryAggregateRow
): { summary: FuelSummaryDTO; totalCount: number } => {
  const totalDistanceKm = round2(Number(row.total_distance_km));
  const totalLitres = round3(Number(row.total_litres));
  const totalCostCompleted = Number(row.total_cost_completed);

  return {
    totalCount: Number(row.total_count),
    summary: {
      total_cycles: Number(row.total_cycles),
      total_distance_km: totalDistanceKm,
      total_litres: totalLitres,
      total_cost: round2(Number(row.total_cost)),
      avg_mileage_kmpl:
        totalLitres > 0 ? round2(totalDistanceKm / totalLitres) : null,
      avg_cost_per_km:
        totalDistanceKm > 0
          ? round2(totalCostCompleted / totalDistanceKm)
          : null,
    },
  };
};

const parseIdParam = (raw: string | string[] | undefined): number | null => {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};

const parsePagination = (
  rawLimit: unknown,
  rawOffset: unknown
): { limit: number; offset: number } => {
  const parsedLimit = Number(rawLimit);
  const parsedOffset = Number(rawOffset);

  const limit =
    Number.isInteger(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, 100)
      : 20;
  const offset =
    Number.isInteger(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;

  return { limit, offset };
};

/**
 * Lightweight single-request payload for the Home/Log screen.
 * Fetches settings, active refill, latest completed log, and SQL summary in parallel.
 */
export const getDashboard = async (
  _req: Request,
  res: Response
): Promise<void> => {
  try {
    const [settings, activeRes, latestCompletedRes, summaryRes] =
      await Promise.all([
        ensureFuelSettingsRow(),
        pool.query<FuelLogRow>(
          `SELECT ${LOG_COLUMNS}
           FROM fuel_logs
           WHERE status = 'active'
           ORDER BY filled_at DESC, id DESC
           LIMIT 1`
        ),
        pool.query<FuelLogRow>(
          `SELECT ${LOG_COLUMNS}
           FROM fuel_logs
           WHERE status = 'completed'
           ORDER BY filled_at DESC, id DESC
           LIMIT 1`
        ),
        pool.query<SummaryAggregateRow>(SUMMARY_QUERY),
      ]);

    const { summary } = mapSummary(summaryRes.rows[0]);

    res.json({
      settings,
      active_log: activeRes.rows[0] ? mapFuelLog(activeRes.rows[0]) : null,
      latest_completed: latestCompletedRes.rows[0]
        ? mapFuelLog(latestCompletedRes.rows[0])
        : null,
      summary,
    });
  } catch (error) {
    console.error("Error fetching dashboard:", error);
    res.status(500).json({ error: "Failed to load dashboard data" });
  }
};

export const getFuelLogs = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const statusParam = req.query.status;
    const { limit, offset } = parsePagination(req.query.limit, req.query.offset);

    const hasStatusFilter =
      statusParam === "active" || statusParam === "completed";
    const listParams: Array<string | number> = [];
    let whereClause = "";

    if (hasStatusFilter) {
      listParams.push(statusParam);
      whereClause = "WHERE status = $1";
    }

    const limitPlaceholder = `$${listParams.length + 1}`;
    const offsetPlaceholder = `$${listParams.length + 2}`;
    listParams.push(limit, offset);

    // Fetch paginated page + SQL-level summary concurrently
    const [logsRes, summaryRes] = await Promise.all([
      pool.query<FuelLogRow>(
        `SELECT ${LOG_COLUMNS}
         FROM fuel_logs
         ${whereClause}
         ORDER BY filled_at DESC, id DESC
         LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
        listParams
      ),
      pool.query<SummaryAggregateRow>(SUMMARY_QUERY),
    ]);

    const logs = logsRes.rows.map(mapFuelLog);
    const { summary, totalCount } = mapSummary(summaryRes.rows[0]);
    const filteredTotal = hasStatusFilter
      ? statusParam === "completed"
        ? summary.total_cycles
        : totalCount - summary.total_cycles
      : totalCount;

    res.json({
      logs,
      summary,
      pagination: {
        limit,
        offset,
        total: filteredTotal,
        has_more: offset + logs.length < filteredTotal,
      },
    });
  } catch (error) {
    console.error("Error fetching fuel logs:", error);
    res.status(500).json({ error: "Failed to fetch fuel logs" });
  }
};

export const getActiveFuelLog = async (
  _req: Request,
  res: Response
): Promise<void> => {
  try {
    const result = await pool.query<FuelLogRow>(
      `SELECT ${LOG_COLUMNS}
       FROM fuel_logs
       WHERE status = 'active'
       ORDER BY filled_at DESC, id DESC
       LIMIT 1`
    );

    res.json({ active_log: result.rows[0] ? mapFuelLog(result.rows[0]) : null });
  } catch (error) {
    console.error("Error fetching active fuel log:", error);
    res.status(500).json({ error: "Failed to fetch active refill cycle" });
  }
};

export const createRefill = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const {
      start_odometer_km,
      litres,
      price_per_litre,
      notes,
      filled_at,
      client_uuid,
    } = req.body ?? {};

    const cleanClientUuid =
      typeof client_uuid === "string" && client_uuid.trim().length > 0
        ? client_uuid.trim().slice(0, 64)
        : null;

    if (cleanClientUuid) {
      const existing = await pool.query<FuelLogRow>(
        `SELECT ${LOG_COLUMNS} FROM fuel_logs WHERE client_uuid = $1 LIMIT 1`,
        [cleanClientUuid]
      );
      if (existing.rows.length > 0) {
        res.status(200).json(mapFuelLog(existing.rows[0]));
        return;
      }
    }

    const startKm = Number(start_odometer_km);
    const fuelLitres = Number(litres);

    if (!Number.isFinite(startKm) || startKm < 0) {
      res
        .status(400)
        .json({ error: "start_odometer_km must be a non-negative number" });
      return;
    }

    if (!Number.isFinite(fuelLitres) || fuelLitres <= 0) {
      res.status(400).json({ error: "litres must be a positive number" });
      return;
    }

    let rate: number;
    if (
      price_per_litre !== undefined &&
      price_per_litre !== null &&
      price_per_litre !== ""
    ) {
      const parsedRate = Number(price_per_litre);
      if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
        res
          .status(400)
          .json({ error: "price_per_litre must be a positive number" });
        return;
      }
      rate = round2(parsedRate);
    } else {
      const settings = await ensureFuelSettingsRow();
      rate = round2(settings.price_per_litre);
    }

    const totalCost = round2(fuelLitres * rate);
    const cleanNotes =
      typeof notes === "string" && notes.trim().length > 0
        ? notes.trim()
        : null;

    let filledAtDate: Date | null = null;
    if (filled_at !== undefined && filled_at !== null && filled_at !== "") {
      const parsedDate = new Date(filled_at);
      if (Number.isNaN(parsedDate.getTime())) {
        res.status(400).json({ error: "filled_at must be a valid date" });
        return;
      }
      filledAtDate = parsedDate;
    }

    const result = await pool.query<FuelLogRow>(
      `INSERT INTO fuel_logs (
         start_odometer_km,
         litres,
         price_per_litre,
         total_cost,
         status,
         notes,
         filled_at,
         client_uuid
       )
       VALUES ($1, $2, $3, $4, 'active', $5, COALESCE($6, NOW()), $7)
       ON CONFLICT (client_uuid) WHERE client_uuid IS NOT NULL
       DO UPDATE SET updated_at = fuel_logs.updated_at
       RETURNING ${LOG_COLUMNS}`,
      [
        round2(startKm),
        round3(fuelLitres),
        rate,
        totalCost,
        cleanNotes,
        filledAtDate,
        cleanClientUuid,
      ]
    );

    res.status(201).json(mapFuelLog(result.rows[0]));
  } catch (error) {
    console.error("Error creating refill log:", error);
    res.status(500).json({ error: "Failed to save refill log" });
  }
};

export const completeReserve = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const id = parseIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid fuel log id" });
      return;
    }

    const { end_odometer_km, reserve_at, notes } = req.body ?? {};
    const endKm = Number(end_odometer_km);

    if (!Number.isFinite(endKm) || endKm <= 0) {
      res
        .status(400)
        .json({ error: "end_odometer_km must be a positive number" });
      return;
    }

    const existingResult = await pool.query<FuelLogRow>(
      `SELECT ${LOG_COLUMNS} FROM fuel_logs WHERE id = $1`,
      [id]
    );

    const existing = existingResult.rows[0];
    if (!existing) {
      res.status(404).json({ error: "Fuel log not found" });
      return;
    }

    const startKm = Number(existing.start_odometer_km);
    if (endKm <= startKm) {
      res.status(400).json({
        error: `Reserve odometer (${endKm} km) must be greater than refill odometer (${startKm} km)`,
      });
      return;
    }

    let reserveAtDate: Date | null = null;
    if (reserve_at !== undefined && reserve_at !== null && reserve_at !== "") {
      const parsedDate = new Date(reserve_at);
      if (Number.isNaN(parsedDate.getTime())) {
        res.status(400).json({ error: "reserve_at must be a valid date" });
        return;
      }
      reserveAtDate = parsedDate;
    }

    const litres = Number(existing.litres);
    const totalCost = Number(existing.total_cost);
    const distanceKm = round2(endKm - startKm);
    const mileageKmpl = round2(distanceKm / litres);
    const costPerKm = round2(totalCost / distanceKm);

    const updatedNotes =
      typeof notes === "string" && notes.trim().length > 0
        ? notes.trim()
        : existing.notes;

    const updatedResult = await pool.query<FuelLogRow>(
      `UPDATE fuel_logs
       SET end_odometer_km = $1,
           distance_km = $2,
           mileage_kmpl = $3,
           cost_per_km = $4,
           status = 'completed',
           reserve_at = COALESCE($5, NOW()),
           notes = $6,
           updated_at = NOW()
       WHERE id = $7
       RETURNING ${LOG_COLUMNS}`,
      [
        round2(endKm),
        distanceKm,
        mileageKmpl,
        costPerKm,
        reserveAtDate,
        updatedNotes,
        id,
      ]
    );

    res.json(mapFuelLog(updatedResult.rows[0]));
  } catch (error) {
    console.error("Error completing reserve log:", error);
    res.status(500).json({ error: "Failed to calculate and save reserve" });
  }
};

export const deleteFuelLog = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const id = parseIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid fuel log id" });
      return;
    }

    const result = await pool.query(
      `DELETE FROM fuel_logs WHERE id = $1 RETURNING id`,
      [id]
    );

    if (result.rowCount === 0) {
      res.status(404).json({ error: "Fuel log not found" });
      return;
    }

    res.json({ deleted: true, id });
  } catch (error) {
    console.error("Error deleting fuel log:", error);
    res.status(500).json({ error: "Failed to delete fuel log" });
  }
};
