export type FuelLogStatus = 'active' | 'completed';

export interface FuelSettings {
  id: number;
  price_per_litre: number;
  currency_symbol: string;
  updated_at: string;
}

export interface FuelLog {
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

export interface FuelSummary {
  total_cycles: number;
  total_distance_km: number;
  total_litres: number;
  total_cost: number;
  avg_mileage_kmpl: number | null;
  avg_cost_per_km: number | null;
}

export interface PaginationInfo {
  limit: number;
  offset: number;
  total: number;
  has_more: boolean;
}

export interface LogsResponse {
  logs: FuelLog[];
  summary: FuelSummary;
  pagination: PaginationInfo;
}

export interface DashboardResponse {
  settings: FuelSettings;
  active_log: FuelLog | null;
  latest_completed: FuelLog | null;
  summary: FuelSummary;
}

export interface CreateRefillPayload {
  start_odometer_km: number;
  litres: number;
  price_per_litre?: number;
  notes?: string;
  filled_at?: string;
  client_uuid?: string;
}

export interface CompleteReservePayload {
  end_odometer_km: number;
  notes?: string;
  reserve_at?: string;
}
