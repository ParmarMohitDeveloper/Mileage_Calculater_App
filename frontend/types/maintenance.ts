export type MaintenanceCategory =
  | 'engine_oil'
  | 'general_service'
  | 'tyres'
  | 'brakes'
  | 'chain_lube'
  | 'battery'
  | 'electrical'
  | 'wash_detailing'
  | 'insurance'
  | 'puc_challan'
  | 'spares'
  | 'accessories'
  | 'labour'
  | 'other';

export type PaymentMode = 'upi' | 'cash' | 'card' | 'netbanking' | 'wallet';

export interface CategoryMeta {
  key: MaintenanceCategory;
  label: string;
  icon: string;
}

export const MAINTENANCE_CATEGORIES: CategoryMeta[] = [
  { key: 'engine_oil', label: 'Engine Oil', icon: '🛢️' },
  { key: 'general_service', label: 'Service', icon: '🔧' },
  { key: 'tyres', label: 'Tyres', icon: '🛞' },
  { key: 'brakes', label: 'Brakes', icon: '🛑' },
  { key: 'chain_lube', label: 'Chain / Lube', icon: '⛓️' },
  { key: 'battery', label: 'Battery', icon: '🔋' },
  { key: 'electrical', label: 'Electrical', icon: '⚡' },
  { key: 'wash_detailing', label: 'Wash', icon: '🫧' },
  { key: 'insurance', label: 'Insurance', icon: '🛡️' },
  { key: 'puc_challan', label: 'PUC / Fine', icon: '📄' },
  { key: 'spares', label: 'Spares', icon: '⚙️' },
  { key: 'accessories', label: 'Accessories', icon: '🪖' },
  { key: 'labour', label: 'Labour', icon: '🛠️' },
  { key: 'other', label: 'Other', icon: '📦' },
];

export const getMaintenanceCategoryMeta = (key: string): CategoryMeta =>
  MAINTENANCE_CATEGORIES.find((c) => c.key === key) ?? {
    key: 'other',
    label: key,
    icon: '🔧',
  };

export interface MaintenanceLog {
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

export interface MaintenanceSummary {
  filtered_total: number;
  filtered_count: number;
  overall_total: number;
  overall_count: number;
  this_month_total: number;
  this_month_count: number;
  fuel_total: number;
  combined_bike_cost: number;
  latest_odometer_km: number | null;
}

export interface MaintenanceCategoryBreakdown {
  category: string;
  total_amount: number;
  count: number;
  percentage: number;
}

export interface MaintenanceMonthlyTotal {
  month: string;
  total_amount: number;
  count: number;
}

export interface MaintenanceResponse {
  logs: MaintenanceLog[];
  summary: MaintenanceSummary;
  category_breakdown: MaintenanceCategoryBreakdown[];
  monthly_totals: MaintenanceMonthlyTotal[];
  upcoming_due: MaintenanceLog[];
  pagination: {
    limit: number;
    offset: number;
    total: number;
    has_more: boolean;
  };
}

export interface MaintenancePayload {
  title: string;
  category: string;
  amount: number;
  odometer_km?: number | null;
  next_due_km?: number | null;
  next_due_date?: string | null;
  garage_name?: string | null;
  payment_mode: string;
  notes?: string | null;
  service_date?: string;
  client_uuid?: string;
}
