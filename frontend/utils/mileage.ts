export const CURRENCY_SYMBOL = '₹';

export const round2 = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

export const parsePositiveNumber = (raw: string): number | null => {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
};

export const parseNonNegativeNumber = (raw: string): number | null => {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
};

export const calculateTotalCost = (
  litres: number | null,
  pricePerLitre: number | null
): number | null => {
  if (litres === null || pricePerLitre === null) return null;
  return round2(litres * pricePerLitre);
};

export interface ReservePreview {
  distance_km: number;
  mileage_kmpl: number;
  cost_per_km: number;
}

export const calculateReservePreview = (
  startOdometerKm: number,
  endOdometerKm: number | null,
  litres: number,
  totalCost: number
): ReservePreview | null => {
  if (endOdometerKm === null || endOdometerKm <= startOdometerKm || litres <= 0) {
    return null;
  }
  const distance_km = round2(endOdometerKm - startOdometerKm);
  const mileage_kmpl = round2(distance_km / litres);
  const cost_per_km = round2(totalCost / distance_km);
  return { distance_km, mileage_kmpl, cost_per_km };
};

export const formatCurrency = (
  value: number | null | undefined,
  symbol = CURRENCY_SYMBOL
): string => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return `${symbol}${value.toFixed(2)}`;
};

export const formatNumber = (
  value: number | null | undefined,
  decimals = 2
): string => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return value.toFixed(decimals);
};

export const formatDateShort = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

export const getDaysElapsed = (filledAtIso: string): number => {
  const diffMs = Date.now() - new Date(filledAtIso).getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 0;
  return Math.floor(diffMs / 86_400_000);
};
