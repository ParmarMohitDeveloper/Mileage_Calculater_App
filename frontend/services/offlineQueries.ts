import { getLocalDb, isSqliteSupported } from '@/services/localDb';
import {
  DashboardResponse,
  FuelLog,
  FuelSettings,
  FuelSummary,
  LogsResponse,
} from '@/types/fuel';
import {
  MaintenanceLog,
  MaintenanceResponse,
} from '@/types/maintenance';
import {
  DailyExpense,
  ExpenseBudget,
  ExpensesResponse,
  RecurringExpense,
} from '@/types/expenses';

const round2 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;

const round3 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 1000) / 1000;

const toIstDayKey = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
};

const toIstMonthKey = (iso: string): string => toIstDayKey(iso).slice(0, 7);

const currentIstMonthKey = (): string => toIstMonthKey(new Date().toISOString());

const currentIstDayKey = (): string => toIstDayKey(new Date().toISOString());

export const queryLocalFuelSettings = async (): Promise<FuelSettings> => {
  const db = await getLocalDb();
  const row = await db.getFirstAsync<FuelSettings>(
    `SELECT id, price_per_litre, currency_symbol, updated_at FROM local_fuel_settings WHERE id = 1`
  );
  return (
    row ?? {
      id: 1,
      price_per_litre: 100,
      currency_symbol: '₹',
      updated_at: new Date().toISOString(),
    }
  );
};

const computeFuelSummary = (logs: FuelLog[]): FuelSummary => {
  const completed = logs.filter((l) => l.status === 'completed');
  const totalDistance = round2(
    completed.reduce((acc, l) => acc + (l.distance_km ?? 0), 0)
  );
  const totalLitres = round3(
    completed.reduce((acc, l) => acc + l.litres, 0)
  );
  const totalCost = round2(logs.reduce((acc, l) => acc + l.total_cost, 0));
  const totalCostCompleted = completed.reduce((acc, l) => acc + l.total_cost, 0);

  return {
    total_cycles: completed.length,
    total_distance_km: totalDistance,
    total_litres: totalLitres,
    total_cost: totalCost,
    avg_mileage_kmpl:
      totalLitres > 0 ? round2(totalDistance / totalLitres) : null,
    avg_cost_per_km:
      totalDistance > 0 ? round2(totalCostCompleted / totalDistance) : null,
  };
};

export const queryLocalDashboard = async (): Promise<DashboardResponse> => {
  const db = await getLocalDb();
  const [settings, allLogs] = await Promise.all([
    queryLocalFuelSettings(),
    db.getAllAsync<FuelLog>(
      `SELECT * FROM local_fuel_logs ORDER BY filled_at DESC, id DESC`
    ),
  ]);

  const activeLog = allLogs.find((l) => l.status === 'active') ?? null;
  const latestCompleted =
    allLogs.find((l) => l.status === 'completed') ?? null;

  return {
    settings,
    active_log: activeLog,
    latest_completed: latestCompleted,
    summary: computeFuelSummary(allLogs),
  };
};

export const queryLocalFuelLogs = async (options?: {
  status?: 'active' | 'completed';
  limit?: number;
  offset?: number;
}): Promise<LogsResponse> => {
  const db = await getLocalDb();
  const allLogs = await db.getAllAsync<FuelLog>(
    `SELECT * FROM local_fuel_logs ORDER BY filled_at DESC, id DESC`
  );
  const summary = computeFuelSummary(allLogs);
  const filtered = options?.status
    ? allLogs.filter((l) => l.status === options.status)
    : allLogs;
  const limit = options?.limit ?? 15;
  const offset = options?.offset ?? 0;
  const page = filtered.slice(offset, offset + limit);

  return {
    logs: page,
    summary,
    pagination: {
      limit,
      offset,
      total: filtered.length,
      has_more: offset + page.length < filtered.length,
    },
  };
};

export const queryLocalMaintenance = async (options?: {
  month?: string;
  year?: string;
  category?: string;
  payment_mode?: string;
  q?: string;
  sort?: 'newest' | 'oldest' | 'highest' | 'lowest';
  limit?: number;
  offset?: number;
}): Promise<MaintenanceResponse> => {
  const db = await getLocalDb();
  const [allMaint, allFuel] = await Promise.all([
    db.getAllAsync<MaintenanceLog>(
      `SELECT * FROM local_maintenance_logs ORDER BY service_date DESC, id DESC`
    ),
    db.getAllAsync<FuelLog>(`SELECT * FROM local_fuel_logs`),
  ]);

  const qLower = options?.q?.trim().toLowerCase() ?? '';
  const cats =
    options?.category && options.category !== 'all'
      ? options.category.split(',').map((s) => s.trim())
      : null;

  let filtered = allMaint.filter((item) => {
    const monthKey = toIstMonthKey(item.service_date);
    if (options?.month && monthKey !== options.month) return false;
    if (!options?.month && options?.year && !monthKey.startsWith(options.year))
      return false;
    if (cats && !cats.includes(item.category)) return false;
    if (
      options?.payment_mode &&
      options.payment_mode !== 'all' &&
      item.payment_mode !== options.payment_mode
    )
      return false;
    if (qLower) {
      const hay = `${item.title} ${item.garage_name ?? ''} ${item.notes ?? ''}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  const sort = options?.sort ?? 'newest';
  filtered = [...filtered].sort((a, b) => {
    if (sort === 'oldest')
      return (
        new Date(a.service_date).getTime() - new Date(b.service_date).getTime()
      );
    if (sort === 'highest') return b.amount - a.amount;
    if (sort === 'lowest') return a.amount - b.amount;
    return (
      new Date(b.service_date).getTime() - new Date(a.service_date).getTime() ||
      b.id - a.id
    );
  });

  const thisMonth = currentIstMonthKey();
  const filteredTotal = round2(filtered.reduce((s, r) => s + r.amount, 0));
  const overallTotal = round2(allMaint.reduce((s, r) => s + r.amount, 0));
  const thisMonthRows = allMaint.filter(
    (r) => toIstMonthKey(r.service_date) === thisMonth
  );
  const thisMonthTotal = round2(
    thisMonthRows.reduce((s, r) => s + r.amount, 0)
  );
  const fuelTotal = round2(allFuel.reduce((s, r) => s + r.total_cost, 0));

  let latestOdo: number | null = null;
  for (const f of allFuel) {
    const v = Math.max(f.start_odometer_km, f.end_odometer_km ?? f.start_odometer_km);
    if (latestOdo === null || v > latestOdo) latestOdo = v;
  }
  for (const m of allMaint) {
    if (m.odometer_km != null && (latestOdo === null || m.odometer_km > latestOdo)) {
      latestOdo = m.odometer_km;
    }
  }

  const catMap = new Map<string, { total: number; count: number }>();
  for (const item of filtered) {
    const cur = catMap.get(item.category) ?? { total: 0, count: 0 };
    cur.total += item.amount;
    cur.count += 1;
    catMap.set(item.category, cur);
  }
  const categoryBreakdown = Array.from(catMap.entries())
    .map(([category, v]) => ({
      category,
      total_amount: round2(v.total),
      count: v.count,
      percentage: filteredTotal > 0 ? round2((v.total / filteredTotal) * 100) : 0,
    }))
    .sort((a, b) => b.total_amount - a.total_amount);

  const monthMap = new Map<string, { total: number; count: number }>();
  for (const item of allMaint) {
    const mk = toIstMonthKey(item.service_date);
    const cur = monthMap.get(mk) ?? { total: 0, count: 0 };
    cur.total += item.amount;
    cur.count += 1;
    monthMap.set(mk, cur);
  }
  const monthlyTotals = Array.from(monthMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 12)
    .map(([month, v]) => ({
      month,
      total_amount: round2(v.total),
      count: v.count,
    }));

  const upcomingDue = allMaint
    .filter((r) => r.next_due_date != null || r.next_due_km != null)
    .slice(0, 5);

  const limit = options?.limit ?? 20;
  const offset = options?.offset ?? 0;
  const page = filtered.slice(offset, offset + limit);

  return {
    logs: page,
    summary: {
      filtered_total: filteredTotal,
      filtered_count: filtered.length,
      overall_total: overallTotal,
      overall_count: allMaint.length,
      this_month_total: thisMonthTotal,
      this_month_count: thisMonthRows.length,
      fuel_total: fuelTotal,
      combined_bike_cost: round2(overallTotal + fuelTotal),
      latest_odometer_km: latestOdo,
    },
    category_breakdown: categoryBreakdown,
    monthly_totals: monthlyTotals,
    upcoming_due: upcomingDue,
    pagination: {
      limit,
      offset,
      total: filtered.length,
      has_more: offset + page.length < filtered.length,
    },
  };
};

const computeLocalStreak = (daysDesc: string[]): number => {
  if (daysDesc.length === 0) return 0;
  const today = currentIstDayKey();
  const yesterday = new Date(
    new Date(`${today}T00:00:00Z`).getTime() - 86_400_000
  )
    .toISOString()
    .slice(0, 10);

  if (daysDesc[0] !== today && daysDesc[0] !== yesterday) return 0;

  let streak = 1;
  let cursor = new Date(`${daysDesc[0]}T00:00:00Z`);
  for (let i = 1; i < daysDesc.length; i++) {
    const expected = new Date(cursor.getTime() - 86_400_000)
      .toISOString()
      .slice(0, 10);
    if (daysDesc[i] === expected) {
      streak++;
      cursor = new Date(`${expected}T00:00:00Z`);
    } else {
      break;
    }
  }
  return streak;
};

interface RawExpenseRow {
  id: number;
  title: string;
  category: string;
  amount: number;
  payment_mode: string;
  expense_type: 'expense' | 'income';
  tags_json: string;
  notes: string | null;
  spent_at: string;
  created_at: string;
  updated_at: string;
}

const mapRawExpense = (r: RawExpenseRow): DailyExpense => {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(r.tags_json || '[]');
    if (Array.isArray(parsed)) tags = parsed;
  } catch {
    tags = [];
  }
  return {
    id: r.id,
    title: r.title,
    category: r.category,
    amount: r.amount,
    payment_mode: r.payment_mode,
    expense_type: r.expense_type,
    tags,
    notes: r.notes,
    spent_at: r.spent_at,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
};

export const queryLocalExpenses = async (options?: {
  month?: string;
  from?: string;
  to?: string;
  category?: string;
  payment_mode?: string;
  type?: 'expense' | 'income';
  min_amount?: string;
  max_amount?: string;
  tag?: string;
  q?: string;
  sort?: 'newest' | 'oldest' | 'highest' | 'lowest';
  limit?: number;
  offset?: number;
}): Promise<ExpensesResponse> => {
  const db = await getLocalDb();
  const [rawExpenses, budgets, rawRecurring] = await Promise.all([
    db.getAllAsync<RawExpenseRow>(
      `SELECT * FROM local_daily_expenses ORDER BY spent_at DESC, id DESC`
    ),
    db.getAllAsync<ExpenseBudget>(`SELECT * FROM local_expense_budgets`),
    db.getAllAsync<{
      id: number;
      title: string;
      category: string;
      amount: number;
      payment_mode: string;
      day_of_month: number;
      is_active: number;
      last_logged_month: string | null;
      created_at: string;
    }>(`SELECT * FROM local_recurring_expenses WHERE is_active = 1 ORDER BY day_of_month ASC, id ASC`),
  ]);

  const allExpenses = rawExpenses.map(mapRawExpense);
  const qLower = options?.q?.trim().toLowerCase() ?? '';
  const tagLower = options?.tag?.trim().toLowerCase() ?? '';
  const minAmt =
    options?.min_amount && options.min_amount.trim() !== ''
      ? Number(options.min_amount)
      : null;
  const maxAmt =
    options?.max_amount && options.max_amount.trim() !== ''
      ? Number(options.max_amount)
      : null;
  const cats =
    options?.category && options.category !== 'all'
      ? options.category.split(',').map((s) => s.trim())
      : null;
  const modes =
    options?.payment_mode && options.payment_mode !== 'all'
      ? options.payment_mode.split(',').map((s) => s.trim())
      : null;

  let filtered = allExpenses.filter((item) => {
    const dayKey = toIstDayKey(item.spent_at);
    const monthKey = dayKey.slice(0, 7);
    if (options?.month && monthKey !== options.month) return false;
    if (options?.from && dayKey < options.from) return false;
    if (options?.to && dayKey > options.to) return false;
    if (cats && !cats.includes(item.category)) return false;
    if (modes && !modes.includes(item.payment_mode)) return false;
    if (options?.type && item.expense_type !== options.type) return false;
    if (minAmt !== null && Number.isFinite(minAmt) && item.amount < minAmt)
      return false;
    if (maxAmt !== null && Number.isFinite(maxAmt) && item.amount > maxAmt)
      return false;
    if (tagLower && !item.tags.includes(tagLower)) return false;
    if (qLower) {
      const hay = `${item.title} ${item.notes ?? ''} ${item.tags.join(' ')}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  const sort = options?.sort ?? 'newest';
  filtered = [...filtered].sort((a, b) => {
    if (sort === 'oldest')
      return new Date(a.spent_at).getTime() - new Date(b.spent_at).getTime();
    if (sort === 'highest') return b.amount - a.amount;
    if (sort === 'lowest') return a.amount - b.amount;
    return (
      new Date(b.spent_at).getTime() - new Date(a.spent_at).getTime() ||
      b.id - a.id
    );
  });

  const filteredExpenseTotal = round2(
    filtered
      .filter((e) => e.expense_type === 'expense')
      .reduce((s, e) => s + e.amount, 0)
  );
  const filteredIncomeTotal = round2(
    filtered
      .filter((e) => e.expense_type === 'income')
      .reduce((s, e) => s + e.amount, 0)
  );
  const distinctFilteredDays = Math.max(
    1,
    new Set(filtered.map((e) => toIstDayKey(e.spent_at))).size
  );

  const todayKey = currentIstDayKey();
  const activeMonth = options?.month || currentIstMonthKey();
  const weekStartKey = new Date(
    new Date(`${todayKey}T00:00:00Z`).getTime() - 6 * 86_400_000
  )
    .toISOString()
    .slice(0, 10);

  let todayExp = 0;
  let weekExp = 0;
  let monthExp = 0;
  let monthInc = 0;
  let overallExp = 0;
  let loggedToday = false;

  const allDistinctDaysSet = new Set<string>();
  const dailyMap = new Map<string, number>();

  for (const e of allExpenses) {
    const dk = toIstDayKey(e.spent_at);
    const mk = dk.slice(0, 7);
    if (dk) allDistinctDaysSet.add(dk);
    if (dk === todayKey) loggedToday = true;

    if (e.expense_type === 'expense') {
      overallExp += e.amount;
      if (dk === todayKey) todayExp += e.amount;
      if (dk >= weekStartKey) {
        weekExp += e.amount;
        dailyMap.set(dk, (dailyMap.get(dk) ?? 0) + e.amount);
      }
      if (mk === activeMonth) monthExp += e.amount;
    } else if (mk === activeMonth) {
      monthInc += e.amount;
    }
  }

  const distinctDaysDesc = Array.from(allDistinctDaysSet).sort((a, b) =>
    b.localeCompare(a)
  );

  const catMap = new Map<string, { total: number; count: number }>();
  const payMap = new Map<string, { total: number; count: number }>();
  for (const e of filtered) {
    if (e.expense_type !== 'expense') continue;
    const c = catMap.get(e.category) ?? { total: 0, count: 0 };
    c.total += e.amount;
    c.count += 1;
    catMap.set(e.category, c);

    const p = payMap.get(e.payment_mode) ?? { total: 0, count: 0 };
    p.total += e.amount;
    p.count += 1;
    payMap.set(e.payment_mode, p);
  }

  const activeBudget =
    budgets.find((b) => b.category === 'all' && b.month_key === activeMonth) ??
    budgets.find((b) => b.category === 'all' && b.month_key === 'default') ??
    null;

  const realMonth = currentIstMonthKey();
  const recurringPending: RecurringExpense[] = rawRecurring
    .map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      amount: r.amount,
      payment_mode: r.payment_mode,
      day_of_month: r.day_of_month,
      is_active: Boolean(r.is_active),
      last_logged_month: r.last_logged_month,
      logged_this_month: r.last_logged_month === realMonth,
      created_at: r.created_at,
    }))
    .filter((r) => !r.logged_this_month);

  const limit = options?.limit ?? 25;
  const offset = options?.offset ?? 0;
  const page = filtered.slice(offset, offset + limit);

  return {
    expenses: page,
    summary: {
      filtered_expense_total: filteredExpenseTotal,
      filtered_income_total: filteredIncomeTotal,
      filtered_net: round2(filteredIncomeTotal - filteredExpenseTotal),
      filtered_count: filtered.length,
      avg_daily_spend:
        filteredExpenseTotal > 0
          ? round2(filteredExpenseTotal / distinctFilteredDays)
          : 0,
      today_expense_total: round2(todayExp),
      week_expense_total: round2(weekExp),
      month_expense_total: round2(monthExp),
      month_income_total: round2(monthInc),
      overall_expense_total: round2(overallExp),
      logged_today: loggedToday,
      logging_streak: computeLocalStreak(distinctDaysDesc),
      active_month: activeMonth,
    },
    category_breakdown: Array.from(catMap.entries())
      .map(([category, v]) => ({
        category,
        total_amount: round2(v.total),
        count: v.count,
        percentage:
          filteredExpenseTotal > 0
            ? round2((v.total / filteredExpenseTotal) * 100)
            : 0,
      }))
      .sort((a, b) => b.total_amount - a.total_amount),
    payment_breakdown: Array.from(payMap.entries())
      .map(([payment_mode, v]) => ({
        payment_mode,
        total_amount: round2(v.total),
        count: v.count,
        percentage:
          filteredExpenseTotal > 0
            ? round2((v.total / filteredExpenseTotal) * 100)
            : 0,
      }))
      .sort((a, b) => b.total_amount - a.total_amount),
    daily_totals: Array.from(dailyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, total]) => ({ day, total_amount: round2(total) })),
    budget: activeBudget,
    recurring_pending: recurringPending,
    pagination: {
      limit,
      offset,
      total: filtered.length,
      has_more: offset + page.length < filtered.length,
    },
  };
};

export const queryLocalTodayLogged = async (): Promise<boolean> => {
  if (!isSqliteSupported()) return false;
  const db = await getLocalDb();
  const rows = await db.getAllAsync<{ spent_at: string }>(
    `SELECT spent_at FROM local_daily_expenses ORDER BY spent_at DESC LIMIT 30`
  );
  const today = currentIstDayKey();
  return rows.some((r) => toIstDayKey(r.spent_at) === today);
};

export const queryLocalBudgets = async (
  month?: string
): Promise<{ month_key: string; budgets: ExpenseBudget[] }> => {
  const db = await getLocalDb();
  const mk = month || currentIstMonthKey();
  const rows = await db.getAllAsync<ExpenseBudget>(
    `SELECT * FROM local_expense_budgets WHERE month_key IN (?, 'default') ORDER BY month_key DESC, category ASC`,
    [mk]
  );
  return { month_key: mk, budgets: rows };
};

export const queryLocalRecurring = async (): Promise<{
  month_key: string;
  recurring: RecurringExpense[];
}> => {
  const db = await getLocalDb();
  const mk = currentIstMonthKey();
  const rows = await db.getAllAsync<{
    id: number;
    title: string;
    category: string;
    amount: number;
    payment_mode: string;
    day_of_month: number;
    is_active: number;
    last_logged_month: string | null;
    created_at: string;
  }>(
    `SELECT * FROM local_recurring_expenses ORDER BY is_active DESC, day_of_month ASC, id ASC`
  );
  return {
    month_key: mk,
    recurring: rows.map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      amount: r.amount,
      payment_mode: r.payment_mode,
      day_of_month: r.day_of_month,
      is_active: Boolean(r.is_active),
      last_logged_month: r.last_logged_month,
      logged_this_month: r.last_logged_month === mk,
      created_at: r.created_at,
    })),
  };
};
