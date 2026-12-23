import { Request, Response } from "express";
import { pool } from "../database/config";
import { ensureFuelSettingsRow } from "./fuelSettingsController";

const DEFAULT_TZ = "Asia/Kolkata";

const toIso = (val: string | Date): string =>
  val instanceof Date ? val.toISOString() : new Date(val).toISOString();

const toDateStr = (val: string | Date | null): string | null => {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
};

const currentMonthKey = (): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DEFAULT_TZ,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${y}-${m}`;
};

export const getBootstrapSnapshot = async (_req: Request, res: Response) => {
  try {
    const monthKey = currentMonthKey();
    const [
      settings,
      fuelLogsRes,
      maintenanceRes,
      expensesRes,
      budgetsRes,
      recurringRes,
    ] = await Promise.all([
      ensureFuelSettingsRow(),
      pool.query(
        `SELECT * FROM fuel_logs ORDER BY filled_at DESC, id DESC LIMIT 500`
      ),
      pool.query(
        `SELECT * FROM maintenance_logs ORDER BY service_date DESC, id DESC LIMIT 500`
      ),
      pool.query(
        `SELECT * FROM daily_expenses ORDER BY spent_at DESC, id DESC LIMIT 1000`
      ),
      pool.query(
        `SELECT * FROM expense_budgets ORDER BY month_key DESC, category ASC`
      ),
      pool.query(
        `SELECT * FROM recurring_expenses WHERE is_active = TRUE ORDER BY day_of_month ASC, id ASC`
      ),
    ]);

    const fuelLogs = fuelLogsRes.rows.map((r) => {
      const filledIso = toIso(r.filled_at);
      const reserveIso = r.reserve_at ? toIso(r.reserve_at) : null;
      let daysLasted: number | null = null;
      if (reserveIso) {
        const diff = new Date(reserveIso).getTime() - new Date(filledIso).getTime();
        daysLasted =
          Number.isFinite(diff) && diff > 0
            ? Math.max(1, Math.ceil(diff / 86_400_000))
            : 0;
      }
      return {
        id: Number(r.id),
        start_odometer_km: Number(r.start_odometer_km),
        end_odometer_km:
          r.end_odometer_km !== null ? Number(r.end_odometer_km) : null,
        litres: Number(r.litres),
        price_per_litre: Number(r.price_per_litre),
        total_cost: Number(r.total_cost),
        distance_km: r.distance_km !== null ? Number(r.distance_km) : null,
        mileage_kmpl: r.mileage_kmpl !== null ? Number(r.mileage_kmpl) : null,
        cost_per_km: r.cost_per_km !== null ? Number(r.cost_per_km) : null,
        status: r.status,
        notes: r.notes,
        filled_at: filledIso,
        reserve_at: reserveIso,
        days_lasted: daysLasted,
        created_at: toIso(r.created_at),
        updated_at: toIso(r.updated_at),
      };
    });

    const maintenanceLogs = maintenanceRes.rows.map((r) => ({
      id: Number(r.id),
      title: r.title,
      category: r.category,
      amount: Number(r.amount),
      odometer_km: r.odometer_km !== null ? Number(r.odometer_km) : null,
      next_due_km: r.next_due_km !== null ? Number(r.next_due_km) : null,
      next_due_date: toDateStr(r.next_due_date),
      garage_name: r.garage_name,
      payment_mode: r.payment_mode,
      notes: r.notes,
      service_date: toIso(r.service_date),
      created_at: toIso(r.created_at),
      updated_at: toIso(r.updated_at),
    }));

    const expenses = expensesRes.rows.map((r) => ({
      id: Number(r.id),
      title: r.title,
      category: r.category,
      amount: Number(r.amount),
      payment_mode: r.payment_mode,
      expense_type: r.expense_type,
      tags: Array.isArray(r.tags) ? r.tags : [],
      notes: r.notes,
      spent_at: toIso(r.spent_at),
      created_at: toIso(r.created_at),
      updated_at: toIso(r.updated_at),
    }));

    const budgets = budgetsRes.rows.map((r) => ({
      id: Number(r.id),
      month_key: r.month_key,
      category: r.category,
      limit_amount: Number(r.limit_amount),
      updated_at: toIso(r.updated_at),
    }));

    const recurring = recurringRes.rows.map((r) => ({
      id: Number(r.id),
      title: r.title,
      category: r.category,
      amount: Number(r.amount),
      payment_mode: r.payment_mode,
      day_of_month: Number(r.day_of_month),
      is_active: Boolean(r.is_active),
      last_logged_month: r.last_logged_month,
      logged_this_month: r.last_logged_month === monthKey,
      created_at: toIso(r.created_at),
    }));

    return res.json({
      server_time: new Date().toISOString(),
      settings,
      fuel_logs: fuelLogs,
      maintenance_logs: maintenanceLogs,
      daily_expenses: expenses,
      budgets,
      recurring,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load sync snapshot";
    return res.status(500).json({ error: message });
  }
};
