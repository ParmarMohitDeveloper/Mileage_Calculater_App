import {
  CompleteReservePayload,
  CreateRefillPayload,
  DashboardResponse,
  FuelLog,
  FuelSettings,
  LogsResponse,
} from '@/types/fuel';
import {
  MaintenanceLog,
  MaintenancePayload,
  MaintenanceResponse,
} from '@/types/maintenance';
import {
  DailyExpense,
  ExpenseBudget,
  ExpensePayload,
  ExpensesResponse,
  RecurringExpense,
} from '@/types/expenses';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3005'
).replace(/\/+$/, '');

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const url = `${API_BASE_URL}${path}`;

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers ?? {}),
      },
    });
  } catch {
    throw new Error(
      `Cannot reach backend at ${API_BASE_URL}. Make sure the server is running.`
    );
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Non-JSON response
  }

  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${response.status})`;
    throw new Error(message);
  }

  return data as T;
}

export const fuelApi = {
  getFuelSettings: () => request<FuelSettings>('/api/settings/fuel-price'),

  updateFuelSettings: (pricePerLitre: number, currencySymbol = '₹') =>
    request<FuelSettings>('/api/settings/fuel-price', {
      method: 'PUT',
      body: JSON.stringify({
        price_per_litre: pricePerLitre,
        currency_symbol: currencySymbol,
      }),
    }),

  getDashboard: () => request<DashboardResponse>('/api/logs/dashboard'),

  getFuelLogs: (options?: {
    status?: 'active' | 'completed';
    limit?: number;
    offset?: number;
  }) => {
    const params = new URLSearchParams();
    if (options?.status) params.set('status', options.status);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.offset !== undefined) params.set('offset', String(options.offset));
    const query = params.toString();
    return request<LogsResponse>(`/api/logs${query ? `?${query}` : ''}`);
  },

  getActiveFuelLog: () =>
    request<{ active_log: FuelLog | null }>('/api/logs/active'),

  createRefill: (payload: CreateRefillPayload) =>
    request<FuelLog>('/api/logs/refill', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  completeReserve: (id: number, payload: CompleteReservePayload) =>
    request<FuelLog>(`/api/logs/${id}/reserve`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteFuelLog: (id: number) =>
    request<{ deleted: boolean; id: number }>(`/api/logs/${id}`, {
      method: 'DELETE',
    }),
};

export const maintenanceApi = {
  getMaintenanceLogs: (options?: {
    month?: string;
    year?: string;
    category?: string;
    payment_mode?: string;
    q?: string;
    sort?: 'newest' | 'oldest' | 'highest' | 'lowest';
    limit?: number;
    offset?: number;
  }) => {
    const params = new URLSearchParams();
    if (options?.month) params.set('month', options.month);
    if (options?.year) params.set('year', options.year);
    if (options?.category && options.category !== 'all')
      params.set('category', options.category);
    if (options?.payment_mode && options.payment_mode !== 'all')
      params.set('payment_mode', options.payment_mode);
    if (options?.q) params.set('q', options.q);
    if (options?.sort) params.set('sort', options.sort);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.offset !== undefined) params.set('offset', String(options.offset));
    const query = params.toString();
    return request<MaintenanceResponse>(
      `/api/maintenance${query ? `?${query}` : ''}`
    );
  },

  createMaintenanceLog: (payload: MaintenancePayload) =>
    request<MaintenanceLog>('/api/maintenance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMaintenanceLog: (id: number, payload: MaintenancePayload) =>
    request<MaintenanceLog>(`/api/maintenance/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteMaintenanceLog: (id: number) =>
    request<{ deleted: boolean; id: number }>(`/api/maintenance/${id}`, {
      method: 'DELETE',
    }),
};

export const expensesApi = {
  getExpenses: (options?: {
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
  }) => {
    const params = new URLSearchParams();
    if (options?.month) params.set('month', options.month);
    if (options?.from) params.set('from', options.from);
    if (options?.to) params.set('to', options.to);
    if (options?.category && options.category !== 'all')
      params.set('category', options.category);
    if (options?.payment_mode && options.payment_mode !== 'all')
      params.set('payment_mode', options.payment_mode);
    if (options?.type) params.set('type', options.type);
    if (options?.min_amount) params.set('min_amount', options.min_amount);
    if (options?.max_amount) params.set('max_amount', options.max_amount);
    if (options?.tag) params.set('tag', options.tag);
    if (options?.q) params.set('q', options.q);
    if (options?.sort) params.set('sort', options.sort);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    if (options?.offset !== undefined) params.set('offset', String(options.offset));
    const query = params.toString();
    return request<ExpensesResponse>(
      `/api/expenses${query ? `?${query}` : ''}`
    );
  },

  getTodayStatus: () =>
    request<{ logged_today: boolean; today_count: number }>(
      '/api/expenses/today-status'
    ),

  createExpense: (payload: ExpensePayload) =>
    request<DailyExpense>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateExpense: (id: number, payload: ExpensePayload) =>
    request<DailyExpense>(`/api/expenses/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteExpense: (id: number) =>
    request<{ deleted: boolean; id: number }>(`/api/expenses/${id}`, {
      method: 'DELETE',
    }),

  getBudgets: (month?: string) =>
    request<{ month_key: string; budgets: ExpenseBudget[] }>(
      `/api/expenses/budgets${month ? `?month=${month}` : ''}`
    ),

  upsertBudget: (limit_amount: number, month_key = 'default', category = 'all') =>
    request<ExpenseBudget>('/api/expenses/budgets', {
      method: 'PUT',
      body: JSON.stringify({ limit_amount, month_key, category }),
    }),

  getRecurring: () =>
    request<{ month_key: string; recurring: RecurringExpense[] }>(
      '/api/expenses/recurring'
    ),

  createRecurring: (payload: {
    title: string;
    category: string;
    amount: number;
    payment_mode: string;
    day_of_month: number;
  }) =>
    request<RecurringExpense>('/api/expenses/recurring', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logRecurring: (id: number) =>
    request<DailyExpense>(`/api/expenses/recurring/${id}/log`, {
      method: 'POST',
    }),

  deleteRecurring: (id: number) =>
    request<{ deleted: boolean; id: number }>(`/api/expenses/recurring/${id}`, {
      method: 'DELETE',
    }),
};

export interface BootstrapSnapshot {
  server_time: string;
  settings: FuelSettings;
  fuel_logs: FuelLog[];
  maintenance_logs: MaintenanceLog[];
  daily_expenses: DailyExpense[];
  budgets: ExpenseBudget[];
  recurring: RecurringExpense[];
}

export const syncApi = {
  getBootstrap: () => request<BootstrapSnapshot>('/api/sync/bootstrap'),
};
