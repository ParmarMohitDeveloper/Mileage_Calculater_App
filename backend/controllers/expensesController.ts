import { Request, Response } from "express";
import { pool } from "../database/config";

const DEFAULT_TZ = "Asia/Kolkata";

interface ExpenseRow {
  id: string | number;
  title: string;
  category: string;
  amount: string | number;
  payment_mode: string;
  expense_type: "expense" | "income";
  tags: string[] | null;
  notes: string | null;
  spent_at: string | Date;
  created_at: string | Date;
  updated_at: string | Date;
}

interface BudgetRow {
  id: string | number;
  month_key: string;
  category: string;
  limit_amount: string | number;
  updated_at: string | Date;
}

interface RecurringRow {
  id: string | number;
  title: string;
  category: string;
  amount: string | number;
  payment_mode: string;
  day_of_month: number;
  is_active: boolean;
  last_logged_month: string | null;
  created_at: string | Date;
}

const toIso = (val: string | Date): string =>
  val instanceof Date ? val.toISOString() : new Date(val).toISOString();

const round2 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;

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

const currentDayKey = (): string => {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DEFAULT_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
};

const mapExpense = (row: ExpenseRow) => ({
  id: Number(row.id),
  title: row.title,
  category: row.category,
  amount: Number(row.amount),
  payment_mode: row.payment_mode,
  expense_type: row.expense_type,
  tags: Array.isArray(row.tags) ? row.tags : [],
  notes: row.notes,
  spent_at: toIso(row.spent_at),
  created_at: toIso(row.created_at),
  updated_at: toIso(row.updated_at),
});

const mapBudget = (row: BudgetRow) => ({
  id: Number(row.id),
  month_key: row.month_key,
  category: row.category,
  limit_amount: Number(row.limit_amount),
  updated_at: toIso(row.updated_at),
});

const mapRecurring = (row: RecurringRow, monthKey: string) => ({
  id: Number(row.id),
  title: row.title,
  category: row.category,
  amount: Number(row.amount),
  payment_mode: row.payment_mode,
  day_of_month: Number(row.day_of_month),
  is_active: Boolean(row.is_active),
  last_logged_month: row.last_logged_month,
  logged_this_month: row.last_logged_month === monthKey,
  created_at: toIso(row.created_at),
});

const buildExpenseWhere = (query: Request["query"]) => {
  const conditions: string[] = [];
  const params: unknown[] = [];

  const month = typeof query.month === "string" ? query.month.trim() : "";
  const from = typeof query.from === "string" ? query.from.trim() : "";
  const to = typeof query.to === "string" ? query.to.trim() : "";
  const category =
    typeof query.category === "string" ? query.category.trim() : "";
  const paymentMode =
    typeof query.payment_mode === "string" ? query.payment_mode.trim() : "";
  const expenseType = typeof query.type === "string" ? query.type.trim() : "";
  const minAmount = Number(query.min_amount);
  const maxAmount = Number(query.max_amount);
  const tag = typeof query.tag === "string" ? query.tag.trim() : "";
  const q = typeof query.q === "string" ? query.q.trim() : "";

  if (/^\d{4}-\d{2}$/.test(month)) {
    params.push(month);
    conditions.push(
      `TO_CHAR(spent_at AT TIME ZONE '${DEFAULT_TZ}', 'YYYY-MM') = $${params.length}`
    );
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    params.push(from);
    conditions.push(
      `DATE(spent_at AT TIME ZONE '${DEFAULT_TZ}') >= $${params.length}::date`
    );
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    params.push(to);
    conditions.push(
      `DATE(spent_at AT TIME ZONE '${DEFAULT_TZ}') <= $${params.length}::date`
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
    const modes = paymentMode
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (modes.length === 1) {
      params.push(modes[0]);
      conditions.push(`payment_mode = $${params.length}`);
    } else if (modes.length > 1) {
      params.push(modes);
      conditions.push(`payment_mode = ANY($${params.length}::text[])`);
    }
  }

  if (expenseType === "expense" || expenseType === "income") {
    params.push(expenseType);
    conditions.push(`expense_type = $${params.length}`);
  }

  if (
    typeof query.min_amount === "string" &&
    query.min_amount.trim() !== "" &&
    Number.isFinite(minAmount) &&
    minAmount >= 0
  ) {
    params.push(minAmount);
    conditions.push(`amount >= $${params.length}`);
  }

  if (
    typeof query.max_amount === "string" &&
    query.max_amount.trim() !== "" &&
    Number.isFinite(maxAmount) &&
    maxAmount >= 0
  ) {
    params.push(maxAmount);
    conditions.push(`amount <= $${params.length}`);
  }

  if (tag) {
    params.push(tag.toLowerCase());
    conditions.push(`$${params.length} = ANY(tags)`);
  }

  if (q) {
    params.push(`%${q}%`);
    conditions.push(
      `(title ILIKE $${params.length} OR COALESCE(notes, '') ILIKE $${params.length} OR array_to_string(tags, ' ') ILIKE $${params.length})`
    );
  }

  const whereSql =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  return { whereSql, params };
};

const computeStreak = (distinctDaysDesc: string[]): number => {
  if (distinctDaysDesc.length === 0) return 0;
  const today = currentDayKey();
  const todayDate = new Date(`${today}T00:00:00Z`);
  const yesterdayDate = new Date(todayDate.getTime() - 86_400_000);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);

  // Streak is active if user logged today or yesterday
  if (distinctDaysDesc[0] !== today && distinctDaysDesc[0] !== yesterday) {
    return 0;
  }

  let streak = 1;
  let cursor = new Date(`${distinctDaysDesc[0]}T00:00:00Z`);
  for (let i = 1; i < distinctDaysDesc.length; i++) {
    const prevExpected = new Date(cursor.getTime() - 86_400_000)
      .toISOString()
      .slice(0, 10);
    if (distinctDaysDesc[i] === prevExpected) {
      streak++;
      cursor = new Date(`${prevExpected}T00:00:00Z`);
    } else {
      break;
    }
  }
  return streak;
};

const normalizeTags = (raw: unknown): string[] => {
  if (Array.isArray(raw)) {
    return raw
      .map((t) => String(t).trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 8);
  }
  if (typeof raw === "string") {
    return raw
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 8);
  }
  return [];
};

export const getExpenses = async (req: Request, res: Response) => {
  try {
    const limitRaw = Number(req.query.limit);
    const offsetRaw = Number(req.query.offset);
    const limit =
      Number.isFinite(limitRaw) && limitRaw > 0
        ? Math.min(Math.floor(limitRaw), 100)
        : 25;
    const offset =
      Number.isFinite(offsetRaw) && offsetRaw >= 0 ? Math.floor(offsetRaw) : 0;

    const sortParam =
      typeof req.query.sort === "string" ? req.query.sort : "newest";
    const orderBy =
      sortParam === "oldest"
        ? "spent_at ASC, id ASC"
        : sortParam === "highest"
          ? "amount DESC, spent_at DESC"
          : sortParam === "lowest"
            ? "amount ASC, spent_at DESC"
            : "spent_at DESC, id DESC";

    const { whereSql, params } = buildExpenseWhere(req.query);
    const activeMonth =
      typeof req.query.month === "string" &&
      /^\d{4}-\d{2}$/.test(req.query.month.trim())
        ? req.query.month.trim()
        : currentMonthKey();

    const [
      listResult,
      filteredAggResult,
      globalAggResult,
      categoryResult,
      paymentResult,
      dailyResult,
      streakDaysResult,
      budgetResult,
      recurringResult,
    ] = await Promise.all([
      pool.query<ExpenseRow>(
        `SELECT * FROM daily_expenses ${whereSql} ORDER BY ${orderBy} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      ),
      pool.query<{
        total_count: string;
        expense_total: string;
        income_total: string;
        distinct_days: string;
      }>(
        `SELECT
           COUNT(*)::text AS total_count,
           COALESCE(SUM(amount) FILTER (WHERE expense_type = 'expense'), 0)::text AS expense_total,
           COALESCE(SUM(amount) FILTER (WHERE expense_type = 'income'), 0)::text AS income_total,
           COUNT(DISTINCT DATE(spent_at AT TIME ZONE '${DEFAULT_TZ}'))::text AS distinct_days
         FROM daily_expenses ${whereSql}`,
        params
      ),
      pool.query<{
        today_expense: string;
        week_expense: string;
        month_expense: string;
        month_income: string;
        overall_expense: string;
        logged_today_count: string;
      }>(
        `SELECT
           COALESCE(SUM(amount) FILTER (
             WHERE expense_type = 'expense'
               AND DATE(spent_at AT TIME ZONE '${DEFAULT_TZ}') = DATE(NOW() AT TIME ZONE '${DEFAULT_TZ}')
           ), 0)::text AS today_expense,
           COALESCE(SUM(amount) FILTER (
             WHERE expense_type = 'expense'
               AND DATE(spent_at AT TIME ZONE '${DEFAULT_TZ}') >= DATE(NOW() AT TIME ZONE '${DEFAULT_TZ}') - INTERVAL '6 days'
           ), 0)::text AS week_expense,
           COALESCE(SUM(amount) FILTER (
             WHERE expense_type = 'expense'
               AND TO_CHAR(spent_at AT TIME ZONE '${DEFAULT_TZ}', 'YYYY-MM') = $1
           ), 0)::text AS month_expense,
           COALESCE(SUM(amount) FILTER (
             WHERE expense_type = 'income'
               AND TO_CHAR(spent_at AT TIME ZONE '${DEFAULT_TZ}', 'YYYY-MM') = $1
           ), 0)::text AS month_income,
           COALESCE(SUM(amount) FILTER (WHERE expense_type = 'expense'), 0)::text AS overall_expense,
           COUNT(*) FILTER (
             WHERE DATE(spent_at AT TIME ZONE '${DEFAULT_TZ}') = DATE(NOW() AT TIME ZONE '${DEFAULT_TZ}')
           )::text AS logged_today_count
         FROM daily_expenses`,
        [activeMonth]
      ),
      pool.query<{ category: string; total_amount: string; count: string }>(
        `SELECT category, COALESCE(SUM(amount), 0)::text AS total_amount, COUNT(*)::text AS count
         FROM daily_expenses
         ${whereSql ? `${whereSql} AND expense_type = 'expense'` : `WHERE expense_type = 'expense'`}
         GROUP BY category
         ORDER BY SUM(amount) DESC`,
        params
      ),
      pool.query<{ payment_mode: string; total_amount: string; count: string }>(
        `SELECT payment_mode, COALESCE(SUM(amount), 0)::text AS total_amount, COUNT(*)::text AS count
         FROM daily_expenses
         ${whereSql ? `${whereSql} AND expense_type = 'expense'` : `WHERE expense_type = 'expense'`}
         GROUP BY payment_mode
         ORDER BY SUM(amount) DESC`,
        params
      ),
      pool.query<{ day: string; total_amount: string }>(
        `SELECT
           TO_CHAR(spent_at AT TIME ZONE '${DEFAULT_TZ}', 'YYYY-MM-DD') AS day,
           COALESCE(SUM(amount), 0)::text AS total_amount
         FROM daily_expenses
         WHERE expense_type = 'expense'
           AND DATE(spent_at AT TIME ZONE '${DEFAULT_TZ}') >= DATE(NOW() AT TIME ZONE '${DEFAULT_TZ}') - INTERVAL '6 days'
         GROUP BY 1
         ORDER BY 1 ASC`
      ),
      pool.query<{ day: string }>(
        `SELECT DISTINCT TO_CHAR(spent_at AT TIME ZONE '${DEFAULT_TZ}', 'YYYY-MM-DD') AS day
         FROM daily_expenses
         ORDER BY 1 DESC
         LIMIT 90`
      ),
      pool.query<BudgetRow>(
        `SELECT * FROM expense_budgets
         WHERE category = 'all' AND month_key IN ($1, 'default')
         ORDER BY CASE WHEN month_key = $1 THEN 0 ELSE 1 END
         LIMIT 1`,
        [activeMonth]
      ),
      pool.query<RecurringRow>(
        `SELECT * FROM recurring_expenses WHERE is_active = TRUE ORDER BY day_of_month ASC, id ASC`
      ),
    ]);

    const filteredCount = Number(filteredAggResult.rows[0]?.total_count ?? 0);
    const filteredExpenseTotal = round2(
      Number(filteredAggResult.rows[0]?.expense_total ?? 0)
    );
    const filteredIncomeTotal = round2(
      Number(filteredAggResult.rows[0]?.income_total ?? 0)
    );
    const distinctDays = Math.max(
      1,
      Number(filteredAggResult.rows[0]?.distinct_days ?? 0)
    );

    const g = globalAggResult.rows[0];
    const monthExpense = round2(Number(g?.month_expense ?? 0));
    const monthIncome = round2(Number(g?.month_income ?? 0));
    const budgetRow = budgetResult.rows[0] ?? null;

    return res.json({
      expenses: listResult.rows.map(mapExpense),
      summary: {
        filtered_expense_total: filteredExpenseTotal,
        filtered_income_total: filteredIncomeTotal,
        filtered_net: round2(filteredIncomeTotal - filteredExpenseTotal),
        filtered_count: filteredCount,
        avg_daily_spend:
          filteredExpenseTotal > 0
            ? round2(filteredExpenseTotal / distinctDays)
            : 0,
        today_expense_total: round2(Number(g?.today_expense ?? 0)),
        week_expense_total: round2(Number(g?.week_expense ?? 0)),
        month_expense_total: monthExpense,
        month_income_total: monthIncome,
        overall_expense_total: round2(Number(g?.overall_expense ?? 0)),
        logged_today: Number(g?.logged_today_count ?? 0) > 0,
        logging_streak: computeStreak(streakDaysResult.rows.map((r) => r.day)),
        active_month: activeMonth,
      },
      category_breakdown: categoryResult.rows.map((row) => {
        const amt = round2(Number(row.total_amount));
        return {
          category: row.category,
          total_amount: amt,
          count: Number(row.count),
          percentage:
            filteredExpenseTotal > 0
              ? round2((amt / filteredExpenseTotal) * 100)
              : 0,
        };
      }),
      payment_breakdown: paymentResult.rows.map((row) => {
        const amt = round2(Number(row.total_amount));
        return {
          payment_mode: row.payment_mode,
          total_amount: amt,
          count: Number(row.count),
          percentage:
            filteredExpenseTotal > 0
              ? round2((amt / filteredExpenseTotal) * 100)
              : 0,
        };
      }),
      daily_totals: dailyResult.rows.map((row) => ({
        day: row.day,
        total_amount: round2(Number(row.total_amount)),
      })),
      budget: budgetRow ? mapBudget(budgetRow) : null,
      recurring_pending: recurringResult.rows
        .map((r) => mapRecurring(r, currentMonthKey()))
        .filter((r) => !r.logged_this_month),
      pagination: {
        limit,
        offset,
        total: filteredCount,
        has_more: offset + listResult.rows.length < filteredCount,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load daily expenses";
    return res.status(500).json({ error: message });
  }
};

export const getTodayExpenseStatus = async (_req: Request, res: Response) => {
  try {
    const result = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM daily_expenses
       WHERE DATE(spent_at AT TIME ZONE '${DEFAULT_TZ}') = DATE(NOW() AT TIME ZONE '${DEFAULT_TZ}')`
    );
    const count = Number(result.rows[0]?.count ?? 0);
    return res.json({ logged_today: count > 0, today_count: count });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to check today status";
    return res.status(500).json({ error: message });
  }
};

export const createExpense = async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const clientUuid =
      typeof body.client_uuid === "string" && body.client_uuid.trim()
        ? body.client_uuid.trim().slice(0, 64)
        : null;
    if (clientUuid) {
      const existing = await pool.query<ExpenseRow>(
        `SELECT * FROM daily_expenses WHERE client_uuid = $1 LIMIT 1`,
        [clientUuid]
      );
      if (existing.rows.length > 0) {
        return res.status(200).json(mapExpense(existing.rows[0]));
      }
    }
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const category =
      typeof body.category === "string" && body.category.trim()
        ? body.category.trim()
        : "other";
    const amount = Number(body.amount);
    const paymentMode =
      typeof body.payment_mode === "string" && body.payment_mode.trim()
        ? body.payment_mode.trim()
        : "upi";
    const expenseType =
      body.expense_type === "income" ? "income" : "expense";
    const tags = normalizeTags(body.tags);
    const notes =
      typeof body.notes === "string" && body.notes.trim()
        ? body.notes.trim()
        : null;
    const spentAt =
      typeof body.spent_at === "string" && body.spent_at.trim()
        ? new Date(body.spent_at)
        : new Date();

    if (!title) {
      return res.status(400).json({ error: "Title is required" });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: "Amount must be greater than 0" });
    }
    if (Number.isNaN(spentAt.getTime())) {
      return res.status(400).json({ error: "Invalid expense date" });
    }

    const result = await pool.query<ExpenseRow>(
      `INSERT INTO daily_expenses (
        title, category, amount, payment_mode, expense_type, tags, notes, spent_at, client_uuid
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (client_uuid) WHERE client_uuid IS NOT NULL
      DO UPDATE SET updated_at = daily_expenses.updated_at
      RETURNING *`,
      [
        title,
        category,
        round2(amount),
        paymentMode,
        expenseType,
        tags,
        notes,
        spentAt.toISOString(),
        clientUuid,
      ]
    );

    return res.status(201).json(mapExpense(result.rows[0]));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to save expense";
    return res.status(500).json({ error: message });
  }
};

export const updateExpense = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid expense ID" });
    }

    const body = req.body ?? {};
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const category =
      typeof body.category === "string" && body.category.trim()
        ? body.category.trim()
        : "other";
    const amount = Number(body.amount);
    const paymentMode =
      typeof body.payment_mode === "string" && body.payment_mode.trim()
        ? body.payment_mode.trim()
        : "upi";
    const expenseType =
      body.expense_type === "income" ? "income" : "expense";
    const tags = normalizeTags(body.tags);
    const notes =
      typeof body.notes === "string" && body.notes.trim()
        ? body.notes.trim()
        : null;
    const spentAt =
      typeof body.spent_at === "string" && body.spent_at.trim()
        ? new Date(body.spent_at)
        : new Date();

    if (!title) {
      return res.status(400).json({ error: "Title is required" });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: "Amount must be greater than 0" });
    }
    if (Number.isNaN(spentAt.getTime())) {
      return res.status(400).json({ error: "Invalid expense date" });
    }

    const result = await pool.query<ExpenseRow>(
      `UPDATE daily_expenses
       SET title = $1,
           category = $2,
           amount = $3,
           payment_mode = $4,
           expense_type = $5,
           tags = $6,
           notes = $7,
           spent_at = $8,
           updated_at = NOW()
       WHERE id = $9
       RETURNING *`,
      [
        title,
        category,
        round2(amount),
        paymentMode,
        expenseType,
        tags,
        notes,
        spentAt.toISOString(),
        id,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Expense not found" });
    }

    return res.json(mapExpense(result.rows[0]));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to update expense";
    return res.status(500).json({ error: message });
  }
};

export const deleteExpense = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid expense ID" });
    }

    const result = await pool.query(
      `DELETE FROM daily_expenses WHERE id = $1 RETURNING id`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Expense not found" });
    }
    return res.json({ deleted: true, id });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to delete expense";
    return res.status(500).json({ error: message });
  }
};

export const getBudgets = async (req: Request, res: Response) => {
  try {
    const monthKey =
      typeof req.query.month === "string" &&
      /^\d{4}-\d{2}$/.test(req.query.month.trim())
        ? req.query.month.trim()
        : currentMonthKey();

    const result = await pool.query<BudgetRow>(
      `SELECT * FROM expense_budgets
       WHERE month_key IN ($1, 'default')
       ORDER BY month_key DESC, category ASC`,
      [monthKey]
    );

    return res.json({
      month_key: monthKey,
      budgets: result.rows.map(mapBudget),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch budgets";
    return res.status(500).json({ error: message });
  }
};

export const upsertBudget = async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const monthKey =
      typeof body.month_key === "string" &&
      (body.month_key === "default" || /^\d{4}-\d{2}$/.test(body.month_key))
        ? body.month_key
        : "default";
    const category =
      typeof body.category === "string" && body.category.trim()
        ? body.category.trim()
        : "all";
    const limitAmount = Number(body.limit_amount);

    if (!Number.isFinite(limitAmount) || limitAmount <= 0) {
      return res
        .status(400)
        .json({ error: "Budget limit must be greater than 0" });
    }

    const result = await pool.query<BudgetRow>(
      `INSERT INTO expense_budgets (month_key, category, limit_amount, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (month_key, category)
       DO UPDATE SET limit_amount = EXCLUDED.limit_amount, updated_at = NOW()
       RETURNING *`,
      [monthKey, category, round2(limitAmount)]
    );

    return res.json(mapBudget(result.rows[0]));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to save budget";
    return res.status(500).json({ error: message });
  }
};

export const getRecurringExpenses = async (_req: Request, res: Response) => {
  try {
    const monthKey = currentMonthKey();
    const result = await pool.query<RecurringRow>(
      `SELECT * FROM recurring_expenses ORDER BY is_active DESC, day_of_month ASC, id ASC`
    );
    return res.json({
      month_key: monthKey,
      recurring: result.rows.map((r) => mapRecurring(r, monthKey)),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load recurring expenses";
    return res.status(500).json({ error: message });
  }
};

export const createRecurringExpense = async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const category =
      typeof body.category === "string" && body.category.trim()
        ? body.category.trim()
        : "bills";
    const amount = Number(body.amount);
    const paymentMode =
      typeof body.payment_mode === "string" && body.payment_mode.trim()
        ? body.payment_mode.trim()
        : "upi";
    const dayRaw = Number(body.day_of_month ?? 1);
    const dayOfMonth =
      Number.isInteger(dayRaw) && dayRaw >= 1 && dayRaw <= 31 ? dayRaw : 1;

    if (!title) {
      return res.status(400).json({ error: "Title is required" });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: "Amount must be greater than 0" });
    }

    const result = await pool.query<RecurringRow>(
      `INSERT INTO recurring_expenses (title, category, amount, payment_mode, day_of_month)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [title, category, round2(amount), paymentMode, dayOfMonth]
    );

    return res
      .status(201)
      .json(mapRecurring(result.rows[0], currentMonthKey()));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to save recurring expense";
    return res.status(500).json({ error: message });
  }
};

export const logRecurringExpense = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid recurring expense ID" });
    }

    const existing = await pool.query<RecurringRow>(
      `SELECT * FROM recurring_expenses WHERE id = $1`,
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Recurring expense not found" });
    }

    const rec = existing.rows[0];
    const monthKey = currentMonthKey();

    const expenseResult = await pool.query<ExpenseRow>(
      `INSERT INTO daily_expenses (
        title, category, amount, payment_mode, expense_type, tags, notes, spent_at
      ) VALUES ($1, $2, $3, $4, 'expense', $5, $6, NOW())
      RETURNING *`,
      [
        rec.title,
        rec.category,
        Number(rec.amount),
        rec.payment_mode,
        ["recurring"],
        `Recurring (${monthKey})`,
      ]
    );

    await pool.query(
      `UPDATE recurring_expenses SET last_logged_month = $1 WHERE id = $2`,
      [monthKey, id]
    );

    return res.status(201).json(mapExpense(expenseResult.rows[0]));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to log recurring expense";
    return res.status(500).json({ error: message });
  }
};

export const deleteRecurringExpense = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Invalid recurring expense ID" });
    }
    const result = await pool.query(
      `DELETE FROM recurring_expenses WHERE id = $1 RETURNING id`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Recurring expense not found" });
    }
    return res.json({ deleted: true, id });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to delete recurring expense";
    return res.status(500).json({ error: message });
  }
};
