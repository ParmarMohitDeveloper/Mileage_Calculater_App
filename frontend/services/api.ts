import {
  CompleteReservePayload,
  CreateRefillPayload,
  DashboardResponse,
  FuelLog,
  FuelSettings,
  LogsResponse,
} from '@/types/fuel';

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
