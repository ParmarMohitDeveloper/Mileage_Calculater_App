export type ExpenseCategory =
  | 'food'
  | 'groceries'
  | 'transport'
  | 'fuel'
  | 'shopping'
  | 'bills'
  | 'health'
  | 'entertainment'
  | 'education'
  | 'subscriptions'
  | 'family'
  | 'travel'
  | 'rent'
  | 'other';

export type ExpenseType = 'expense' | 'income';

export type PaymentMode = 'upi' | 'cash' | 'card' | 'netbanking' | 'wallet';

export interface ExpenseCategoryMeta {
  key: ExpenseCategory;
  label: string;
  icon: string;
}

export const EXPENSE_CATEGORIES: ExpenseCategoryMeta[] = [
  { key: 'food', label: 'Food & Tea', icon: '🍽️' },
  { key: 'groceries', label: 'Groceries', icon: '🛒' },
  { key: 'transport', label: 'Transport', icon: '🚕' },
  { key: 'fuel', label: 'Fuel', icon: '⛽' },
  { key: 'shopping', label: 'Shopping', icon: '🛍️' },
  { key: 'bills', label: 'Bills', icon: '🧾' },
  { key: 'health', label: 'Health', icon: '💊' },
  { key: 'entertainment', label: 'Fun', icon: '🎬' },
  { key: 'education', label: 'Study', icon: '📚' },
  { key: 'subscriptions', label: 'Subs', icon: '📱' },
  { key: 'family', label: 'Family', icon: '🏠' },
  { key: 'travel', label: 'Travel', icon: '✈️' },
  { key: 'rent', label: 'Rent', icon: '🔑' },
  { key: 'other', label: 'Other', icon: '💸' },
];

export const PAYMENT_MODES: { key: PaymentMode; label: string; icon: string }[] = [
  { key: 'upi', label: 'UPI', icon: '📲' },
  { key: 'cash', label: 'Cash', icon: '💵' },
  { key: 'card', label: 'Card', icon: '💳' },
  { key: 'netbanking', label: 'Bank', icon: '🏦' },
  { key: 'wallet', label: 'Wallet', icon: '👛' },
];

export const getExpenseCategoryMeta = (key: string): ExpenseCategoryMeta =>
  EXPENSE_CATEGORIES.find((c) => c.key === key) ?? {
    key: 'other',
    label: key,
    icon: '💸',
  };

export const getPaymentModeMeta = (key: string) =>
  PAYMENT_MODES.find((p) => p.key === key) ?? {
    key: 'upi' as PaymentMode,
    label: key.toUpperCase(),
    icon: '📲',
  };

export interface DailyExpense {
  id: number;
  title: string;
  category: string;
  amount: number;
  payment_mode: string;
  expense_type: ExpenseType;
  tags: string[];
  notes: string | null;
  spent_at: string;
  created_at: string;
  updated_at: string;
}

export interface ExpenseSummary {
  filtered_expense_total: number;
  filtered_income_total: number;
  filtered_net: number;
  filtered_count: number;
  avg_daily_spend: number;
  today_expense_total: number;
  week_expense_total: number;
  month_expense_total: number;
  month_income_total: number;
  overall_expense_total: number;
  logged_today: boolean;
  logging_streak: number;
  active_month: string;
}

export interface ExpenseBudget {
  id: number;
  month_key: string;
  category: string;
  limit_amount: number;
  updated_at: string;
}

export interface RecurringExpense {
  id: number;
  title: string;
  category: string;
  amount: number;
  payment_mode: string;
  day_of_month: number;
  is_active: boolean;
  last_logged_month: string | null;
  logged_this_month: boolean;
  created_at: string;
}

export interface ExpensesResponse {
  expenses: DailyExpense[];
  summary: ExpenseSummary;
  category_breakdown: {
    category: string;
    total_amount: number;
    count: number;
    percentage: number;
  }[];
  payment_breakdown: {
    payment_mode: string;
    total_amount: number;
    count: number;
    percentage: number;
  }[];
  daily_totals: { day: string; total_amount: number }[];
  budget: ExpenseBudget | null;
  recurring_pending: RecurringExpense[];
  pagination: {
    limit: number;
    offset: number;
    total: number;
    has_more: boolean;
  };
}

export interface ExpensePayload {
  title: string;
  category: string;
  amount: number;
  payment_mode: string;
  expense_type: ExpenseType;
  tags?: string[];
  notes?: string | null;
  spent_at?: string;
  client_uuid?: string;
}
