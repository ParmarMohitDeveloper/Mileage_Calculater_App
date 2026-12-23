import { Request, Response } from "express";
import { pool } from "../database/config";

const DEFAULT_TZ = "Asia/Kolkata";

interface MaintenanceRow {
  id: string | number;
  title: string;
  category: string;
  amount: string | number;
  odometer_km: string | number | null;
  next_due_km: string | number | null;
  next_due_date: string | Date | null;
  garage_name: string | null;
  payment_mode: string;
  notes: string | null;
  service_date: string | Date;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface MaintenanceLogDTO {
  id: number;
  title: string;
  category: string;
  amount: number;
  odometer_km: number | null;
  next_due_km: number | null;
  next_due_date: string | null;
  garage_name: string | null;
  payment_mode: string;
  notes: string | null;
  service_date: string;
  created_at: string;
  updated_at: string;
}

const toIso = (val: string | Date): string =>
  val instanceof Date ? val.toISOString() : new Date(val).toISOString();

const toDateStr = (val: string | Date | null): string | null => {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
};

const round2 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;

const parseOptionalNonNegative = (raw: unknown): number | null => {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return NaN;
  return num;
};

const mapRow = (row: MaintenanceRow): MaintenanceLogDTO => ({
  id: Number(row.id),
  title: row.title,
  category: row.category,
  amount: Number(row.amount),
  odometer_km: row.odometer_km !== null ? Number(row.odometer_km) : null,
  next_due_km: row.next_due_km !== null ? Number(row.next_due_km) : null,
  next_due_date: toDateStr(row.next_due_date),
  garage_name: row.garage_name,
  payment_mode: row.payment_mode,
  notes: row.notes,
  service_date: toIso(row.service_date),
  created_at: toIso(row.created_at),
  updated_at: toIso(row.updated_at),
});

const buildWhereClause = (query: Request["query"]) => {
  const conditions: string[] = [];
  const params: unknown[] = [];

  const month = typeof query.month === "string" ? query.month.trim() : "";
  const year = typeof query.year === "string" ? query.year.trim() : "";
  const category =
    typeof query.category === "string" ? query.category.trim() : "";
  const paymentMode =
    typeof query.payment_mode === "string" ? query.payment_mode.trim() : "";
  const q = typeof query.q === "string" ? query.q.trim() : "";

  if (/^\d{4}-\d{2}$/.test(month)) {
    params.push(month);
    conditions.push(
      `TO_CHAR(service_date AT TIME ZONE '${DEFAULT_TZ}', 'YYYY-MM') = $${params.length}`
    );
  } else if (/^\d{4}$/.test(year)) {
    params.push(year);
    conditions.push(
      `TO_CHAR(service_date AT TIME ZONE '${DEFAULT_TZ}', 'YYYY') = $${params.length}`
    );
  }

  if (category && category !== "all") {
    const cats = category
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (cats.length === 1) {
      params.push(cats[0]);
      conditions.push(`category = $${params.length}`);
    } else if (cats.length > 1) {
      params.push(cats);
      conditions.push(`category = ANY($${params.length}::text[])`);
    }
  }

  if (paymentMode && paymentMode !== "all") {
    params.push(paymentMode);
    conditions.push(`payment_mode = $${params.length}`);
  }

  if (q) {
    params.push(`%${q}%`);
    conditions.push(
      `(title ILIKE $${params.length} OR COALESCE(garage_name, '') ILIKE $${params.length} OR COALESCE(notes, '') ILIKE $${params.length})`
    );
  }

  const whereSql =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  return { whereSql, params };
};

export const getMaintenanceLogs = async (req: Request, res: Response) => {
  try {
    const limitRaw = Number(req.query.limit);
    const offsetRaw = Number(req.query.offset);
    const limit =
      Number.isFinite(limitRaw) && limitRaw > 0
        ? Math.min(Math.floor(limitRaw), 100)
        : 20;
    const offset =
      Number.isFinite(offsetRaw) && offsetRaw >= 0 ? Math.floor(offsetRaw) : 0;

    const sortParam = typeof req.query.sort === "string" ? req.query.sort : "newest";
    const orderBy =
      sortParam === "oldest"
        ? "service_date ASC, id ASC"
        : sortParam === "highest"
          ? "amount DESC, service_date DESC"
          : sortParam === "lowest"
            ? "amount ASC, service_date DESC"
            : "service_date DESC, id DESC";

    const { whereSql, params } = buildWhereClause(req.query);

    const listParams = [...params, limit, offset];
    const [
      logsResult,
      filteredSummaryResult,
      overallResult,
      categoryResult,
      monthlyResult,
      fuelTotalResult,
      latestOdoResult,
      upcomingResult,
    ] = await Promise.all([
      pool.query<MaintenanceRow>(
        `SELECT * FROM maintenance_logs ${whereSql} ORDER BY ${orderBy} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        listParams
      ),
      pool.query<{ total_count: string; total_amount: string }>(
        `SELECT COUNT(*)::text AS total_count, COALESCE(SUM(amount), 0)::text AS total_amount FROM maintenance_logs ${whereSql}`,
        params
      ),
      pool.query<{
        overall_count: string;
        overall_total: string;
        this_month_total: string;
        this_month_count: string;
      }>(
        `SELECT
          COUNT(*)::text AS overall_count,
          COALESCE(SUM(amount), 0)::text AS overall_total,
          COALESCE(SUM(amount) FILTER (
            WHERE TO_CHAR(service_date AT TIME ZONE '${DEFAULT_TZ}', 'YYYY-MM') = TO_CHAR(NOW() AT TIME ZONE '${DEFAULT_TZ}', 'YYYY-MM')
          ), 0)::text AS this_month_total,
          COUNT(*) FILTER (
            WHERE TO_CHAR(service_date AT TIME ZONE '${DEFAULT_TZ}', 'YYYY-MM') = TO_CHAR(NOW() AT TIME ZONE '${DEFAULT_TZ}', 'YYYY-MM')
          )::text AS this_month_count
        FROM maintenance_logs`
      ),
      pool.query<{ category: string; total_amount: string; count: string }>(
        `SELECT category, COALESCE(SUM(amount), 0)::text AS total_amount, COUNT(*)::text AS count
         FROM maintenance_logs ${whereSql}
         GROUP BY category
         ORDER BY SUM(amount) DESC`,
        params
      ),
      pool.query<{ month: string; total_amount: string; count: string }>(
        `SELECT
           TO_CHAR(service_date AT TIME ZONE '${DEFAULT_TZ}', 'YYYY-MM') AS month,
           COALESCE(SUM(amount), 0)::text AS total_amount,
           COUNT(*)::text AS count
         FROM maintenance_logs
         GROUP BY 1
         ORDER BY 1 DESC
         LIMIT 12`
      ),
      pool.query<{ fuel_total: string }>(
        `SELECT COALESCE(SUM(total_cost), 0)::text AS fuel_total FROM fuel_logs`
      ),
      pool.query<{ max_odo: string | null }>(
        `SELECT MAX(odo)::text AS max_odo FROM (
           SELECT MAX(GREATEST(start_odometer_km, COALESCE(end_odometer_km, start_odometer_km))) AS odo FROM fuel_logs
           UNION ALL
           SELECT MAX(odometer_km) AS odo FROM maintenance_logs
         ) t`
      ),
      pool.query<MaintenanceRow>(
        `SELECT * FROM maintenance_logs
         WHERE next_due_date IS NOT NULL OR next_due_km IS NOT NULL
         ORDER BY COALESCE(next_due_date, DATE '2099-12-31') ASC, service_date DESC
         LIMIT 5`
      ),
    ]);

    const filteredTotalCount = Number(filteredSummaryResult.rows[0]?.total_count ?? 0);
    const filteredTotalAmount = round2(
      Number(filteredSummaryResult.rows[0]?.total_amount ?? 0)
    );
    const overallTotal = round2(Number(overallResult.rows[0]?.overall_total ?? 0));
    const overallCount = Number(overallResult.rows[0]?.overall_count ?? 0);
    const thisMonthTotal = round2(
      Number(overallResult.rows[0]?.this_month_total ?? 0)
    );
    const thisMonthCount = Number(overallResult.rows[0]?.this_month_count ?? 0);
    const fuelTotal = round2(Number(fuelTotalResult.rows[0]?.fuel_total ?? 0));
    const latestOdo = latestOdoResult.rows[0]?.max_odo
      ? Number(latestOdoResult.rows[0].max_odo)
      : null;

    const categoryBreakdown = categoryResult.rows.map((row) => {
      const amt = round2(Number(row.total_amount));
      return {
        category: row.category,
        total_amount: amt,
        count: Number(row.count),
        percentage:
          filteredTotalAmount > 0
            ? round2((amt / filteredTotalAmount) * 100)
            : 0,
      };
    });

    const monthlyTotals = monthlyResult.rows.map((row) => ({
      month: row.month,
      total_amount: round2(Number(row.total_amount)),
      count: Number(row.count),
    }));

    return res.json({
      logs: logsResult.rows.map(mapRow),
      summary: {
        filtered_total: filteredTotalAmount,
        filtered_count: filteredTotalCount,
        overall_total: overallTotal,
        overall_count: overallCount,
        this_month_total: thisMonthTotal,
        this_month_count: thisMonthCount,
        fuel_total: fuelTotal,
        combined_bike_cost: round2(overallTotal + fuelTotal),
        latest_odometer_km: latestOdo,
      },
      category_breakdown: categoryBreakdown,
      monthly_totals: monthlyTotals,
      upcoming_due: upcomingResult.rows.map(mapRow),
      pagination: {
        limit,
        offset,
        total: filteredTotalCount,
        has_more: offset + logsResult.rows.length < filteredTotalCount,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load maintenance logs";
    return res.status(500).json({ error: message });
  }
};

export const createMaintenanceLog = async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const clientUuid =
      typeof body.client_uuid === "string" && body.client_uuid.trim()
        ? body.client_uuid.trim().slice(0, 64)
        : null;
    if (clientUuid) {
      const existing = await pool.query<MaintenanceRow>(
        `SELECT * FROM maintenance_logs WHERE client_uuid = $1 LIMIT 1`,
        [clientUuid]
      );
      if (existing.rows.length > 0) {
        return res.status(200).json(mapRow(existing.rows[0]));
      }
    }
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const category =
      typeof body.category === "string" && body.category.trim()
        ? body.category.trim()
        : "general_service";
    const amount = Number(body.amount);
    const odometerKm = parseOptionalNonNegative(body.odometer_km);
    const nextDueKm = parseOptionalNonNegative(body.next_due_km);
    const nextDueDate =
      typeof body.next_due_date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(body.next_due_date.trim())
        ? body.next_due_date.trim()
        : null;
    const garageName =
      typeof body.garage_name === "string" && body.garage_name.trim()
        ? body.garage_name.trim()
        : null;
    const paymentMode =
      typeof body.payment_mode === "string" && body.payment_mode.trim()
        ? body.payment_mode.trim()
        : "upi";
    const notes =
      typeof body.notes === "string" && body.notes.trim()
        ? body.notes.trim()
        : null;
    const serviceDate =
      typeof body.service_date === "string" && body.service_date.trim()
        ? new Date(body.service_date)
        : new Date();

    if (!title) {
      return res.status(400).json({ error: "Title is required" });
    }
    if (!Number.isFinite(amount) || amount < 0) {
      return res.status(400).json({ error: "Amount must be 0 or greater" });
    }
    if (odometerKm !== null && Number.isNaN(odometerKm)) {
      return res.status(400).json({ error: "Invalid odometer reading" });
    }
    if (nextDueKm !== null && Number.isNaN(nextDueKm)) {
      return res.status(400).json({ error: "Invalid next due odometer reading" });
    }
    if (Number.isNaN(serviceDate.getTime())) {
      return res.status(400).json({ error: "Invalid service date" });
    }

    const result = await pool.query<MaintenanceRow>(
      `INSERT INTO maintenance_logs (
        title, category, amount, odometer_km, next_due_km, next_due_date,
        garage_name, payment_mode, notes, service_date, client_uuid
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      ON CONFLICT (client_uuid) WHERE client_uuid IS NOT NULL
      DO UPDATE SET updated_at = maintenance_logs.updated_at
      RETURNING *`,
      [
        title,
        category,
        round2(amount),
        odometerKm,
        nextDueKm,
        nextDueDate,
        garageName,
        paymentMode,
        notes,
        serviceDate.toISOString(),
        clientUuid,
      ]
    );

    return res.status(201).json(mapRow(result.rows[0]));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to save maintenance log";
    return res.status(500).json({ error: message });
  }
};

export const updateMaintenanceLog = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid maintenance log ID" });
    }

    const body = req.body ?? {};
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const category =
      typeof body.category === "string" && body.category.trim()
        ? body.category.trim()
        : "general_service";
    const amount = Number(body.amount);
    const odometerKm = parseOptionalNonNegative(body.odometer_km);
    const nextDueKm = parseOptionalNonNegative(body.next_due_km);
    const nextDueDate =
      typeof body.next_due_date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(body.next_due_date.trim())
        ? body.next_due_date.trim()
        : null;
    const garageName =
      typeof body.garage_name === "string" && body.garage_name.trim()
        ? body.garage_name.trim()
        : null;
    const paymentMode =
      typeof body.payment_mode === "string" && body.payment_mode.trim()
        ? body.payment_mode.trim()
        : "upi";
    const notes =
      typeof body.notes === "string" && body.notes.trim()
        ? body.notes.trim()
        : null;
    const serviceDate =
      typeof body.service_date === "string" && body.service_date.trim()
        ? new Date(body.service_date)
        : new Date();

    if (!title) {
      return res.status(400).json({ error: "Title is required" });
    }
    if (!Number.isFinite(amount) || amount < 0) {
      return res.status(400).json({ error: "Amount must be 0 or greater" });
    }
    if (odometerKm !== null && Number.isNaN(odometerKm)) {
      return res.status(400).json({ error: "Invalid odometer reading" });
    }
    if (nextDueKm !== null && Number.isNaN(nextDueKm)) {
      return res.status(400).json({ error: "Invalid next due odometer reading" });
    }
    if (Number.isNaN(serviceDate.getTime())) {
      return res.status(400).json({ error: "Invalid service date" });
    }

    const result = await pool.query<MaintenanceRow>(
      `UPDATE maintenance_logs
       SET title = $1,
           category = $2,
           amount = $3,
           odometer_km = $4,
           next_due_km = $5,
           next_due_date = $6,
           garage_name = $7,
           payment_mode = $8,
           notes = $9,
           service_date = $10,
           updated_at = NOW()
       WHERE id = $11
       RETURNING *`,
      [
        title,
        category,
        round2(amount),
        odometerKm,
        nextDueKm,
        nextDueDate,
        garageName,
        paymentMode,
        notes,
        serviceDate.toISOString(),
        id,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Maintenance log not found" });
    }

    return res.json(mapRow(result.rows[0]));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to update maintenance log";
    return res.status(500).json({ error: message });
  }
};

export const deleteMaintenanceLog = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid maintenance log ID" });
    }

    const result = await pool.query(
      `DELETE FROM maintenance_logs WHERE id = $1 RETURNING id`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Maintenance log not found" });
    }

    return res.json({ deleted: true, id });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to delete maintenance log";
    return res.status(500).json({ error: message });
  }
};
