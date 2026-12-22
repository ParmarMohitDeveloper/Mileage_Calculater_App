import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';

import { useColorScheme } from '@/components/useColorScheme';
import { fuelApi } from '@/services/api';
import { FuelLog, FuelSettings, FuelSummary } from '@/types/fuel';
import {
  calculateReservePreview,
  calculateTotalCost,
  formatCurrency,
  formatDateShort,
  formatNumber,
  getDaysElapsed,
  parseNonNegativeNumber,
  parsePositiveNumber,
} from '@/utils/mileage';

export default function LogScreen() {
  const isDark = useColorScheme() === 'dark';
  const theme = useMemo(() => getTheme(isDark), [isDark]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const [settings, setSettings] = useState<FuelSettings | null>(null);
  const [activeLog, setActiveLog] = useState<FuelLog | null>(null);
  const [summary, setSummary] = useState<FuelSummary | null>(null);
  const [latestCompleted, setLatestCompleted] = useState<FuelLog | null>(null);

  // Reserve completion form state
  const [reserveOdometer, setReserveOdometer] = useState('');
  const [savingReserve, setSavingReserve] = useState(false);

  // New refill form state
  const [startOdometer, setStartOdometer] = useState('');
  const [litres, setLitres] = useState('');
  const [priceOverride, setPriceOverride] = useState('');
  const [priceEdited, setPriceEdited] = useState(false);
  const [notes, setNotes] = useState('');
  const [savingRefill, setSavingRefill] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      const dashboard = await fuelApi.getDashboard();

      setSettings(dashboard.settings);
      setSummary(dashboard.summary);
      setActiveLog(dashboard.active_log);
      setLatestCompleted(dashboard.latest_completed);

      // Keep refill price synced with master unless user manually edited it
      setPriceOverride((prev) => {
        if (!prev) return dashboard.settings.price_per_litre.toFixed(2);
        return prev;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load mileage data'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData(false);
    }, [loadData])
  );

  // When master price changes and user hasn't manually edited the rate input, sync it
  const displayedPrice = priceEdited
    ? priceOverride
    : settings
      ? settings.price_per_litre.toFixed(2)
      : priceOverride;

  const parsedStartKm = parseNonNegativeNumber(startOdometer);
  const parsedLitres = parsePositiveNumber(litres);
  const parsedRate = parsePositiveNumber(displayedPrice);
  const refillTotalCost = calculateTotalCost(parsedLitres, parsedRate);

  const parsedReserveKm = parseNonNegativeNumber(reserveOdometer);
  const reservePreview = activeLog
    ? calculateReservePreview(
        activeLog.start_odometer_km,
        parsedReserveKm,
        activeLog.litres,
        activeLog.total_cost
      )
    : null;

  const handlePriceChange = (text: string) => {
    setPriceOverride(text);
    setPriceEdited(true);
  };

  const handleResetPriceToMaster = () => {
    if (!settings) return;
    setPriceOverride(settings.price_per_litre.toFixed(2));
    setPriceEdited(false);
  };

  const submitRefill = async () => {
    if (parsedStartKm === null) {
      Alert.alert('Invalid Odometer', 'Enter a valid current odometer reading.');
      return;
    }
    if (parsedLitres === null) {
      Alert.alert('Invalid Litres', 'Enter how many litres of petrol you filled.');
      return;
    }
    if (parsedRate === null) {
      Alert.alert('Invalid Rate', 'Enter a valid petrol price per litre.');
      return;
    }

    try {
      setSavingRefill(true);
      setError(null);
      setSuccessBanner(null);

      await fuelApi.createRefill({
        start_odometer_km: parsedStartKm,
        litres: parsedLitres,
        price_per_litre: parsedRate,
        notes: notes.trim() || undefined,
      });

      setStartOdometer('');
      setLitres('');
      setNotes('');
      setPriceEdited(false);
      if (settings) {
        setPriceOverride(settings.price_per_litre.toFixed(2));
      }

      setSuccessBanner(
        `Refill saved! ${parsedLitres} L @ ${formatCurrency(parsedRate)}/L = ${formatCurrency(
          calculateTotalCost(parsedLitres, parsedRate)
        )}`
      );
      await loadData(true);
    } catch (err) {
      Alert.alert(
        'Could Not Save Refill',
        err instanceof Error ? err.message : 'Something went wrong'
      );
    } finally {
      setSavingRefill(false);
    }
  };

  const handleSaveRefill = () => {
    if (activeLog) {
      Alert.alert(
        'Active Cycle Still Open',
        `You have an open refill from ${activeLog.start_odometer_km} km (${activeLog.litres} L). Log a new refill anyway?`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save New Refill', onPress: () => void submitRefill() },
        ]
      );
      return;
    }
    void submitRefill();
  };

  const handleCompleteReserve = async () => {
    if (!activeLog) return;
    if (parsedReserveKm === null) {
      Alert.alert(
        'Invalid Reserve KM',
        'Enter the odometer reading when your bike hit reserve.'
      );
      return;
    }
    if (parsedReserveKm <= activeLog.start_odometer_km) {
      Alert.alert(
        'Check Reading',
        `Reserve reading (${parsedReserveKm} km) must be greater than refill reading (${activeLog.start_odometer_km} km).`
      );
      return;
    }

    try {
      setSavingReserve(true);
      setError(null);
      setSuccessBanner(null);

      const completed = await fuelApi.completeReserve(activeLog.id, {
        end_odometer_km: parsedReserveKm,
      });

      setReserveOdometer('');
      setSuccessBanner(
        `Done! ${formatNumber(completed.distance_km, 1)} km • ${formatNumber(
          completed.mileage_kmpl
        )} km/L • ${formatCurrency(completed.cost_per_km)}/km`
      );
      await loadData(true);
    } catch (err) {
      Alert.alert(
        'Could Not Save Reserve',
        err instanceof Error ? err.message : 'Something went wrong'
      );
    } finally {
      setSavingReserve(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.bg }]}>
        <ActivityIndicator size="large" color={theme.accent} />
        <Text style={[styles.mutedText, { color: theme.muted, marginTop: 12 }]}>
          Loading tracker...
        </Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.bg }}
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadData(true)}
            tintColor={theme.accent}
          />
        }
        keyboardShouldPersistTaps="handled">
        {error && (
          <View style={[styles.alertBox, { backgroundColor: theme.dangerBg, borderColor: theme.danger }]}>
            <Text style={[styles.alertText, { color: theme.danger }]}>{error}</Text>
          </View>
        )}

        {successBanner && (
          <View style={[styles.alertBox, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}>
            <Text style={[styles.alertText, { color: theme.accentText }]}>
              {successBanner}
            </Text>
          </View>
        )}

        {/* Quick Stats Banner */}
        <View style={styles.statsRow}>
          <View style={[styles.statCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.statLabel, { color: theme.muted }]}>
              {latestCompleted ? 'LAST MILEAGE' : 'AVG MILEAGE'}
            </Text>
            <Text style={[styles.statValue, { color: theme.accent }]}>
              {latestCompleted?.mileage_kmpl != null
                ? `${formatNumber(latestCompleted.mileage_kmpl)}`
                : summary?.avg_mileage_kmpl != null
                  ? `${formatNumber(summary.avg_mileage_kmpl)}`
                  : '—'}
              <Text style={[styles.statUnit, { color: theme.muted }]}> km/L</Text>
            </Text>
          </View>

          <View style={[styles.statCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.statLabel, { color: theme.muted }]}>
              {latestCompleted ? 'LAST COST / KM' : 'AVG COST / KM'}
            </Text>
            <Text style={[styles.statValue, { color: theme.text }]}>
              {latestCompleted?.cost_per_km != null
                ? formatCurrency(latestCompleted.cost_per_km)
                : summary?.avg_cost_per_km != null
                  ? formatCurrency(summary.avg_cost_per_km)
                  : '—'}
              <Text style={[styles.statUnit, { color: theme.muted }]}> /km</Text>
            </Text>
          </View>
        </View>

        {/* Active Refill Cycle — Reserve Logger */}
        {activeLog && (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.card,
                borderColor: theme.accent,
                borderWidth: 1.5,
              },
            ]}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={[styles.badge, { backgroundColor: theme.accentSoft, color: theme.accentText }]}>
                  ACTIVE CYCLE
                </Text>
                <Text style={[styles.cardTitle, { color: theme.text, marginTop: 6 }]}>
                  Bike Hit Reserve?
                </Text>
              </View>
              <Text style={[styles.daysPill, { color: theme.muted }]}>
                {getDaysElapsed(activeLog.filled_at)}d elapsed
              </Text>
            </View>

            <View style={[styles.infoStrip, { backgroundColor: theme.surface }]}>
              <InfoItem label="Refill KM" value={`${activeLog.start_odometer_km}`} theme={theme} />
              <InfoItem label="Fuel" value={`${activeLog.litres} L`} theme={theme} />
              <InfoItem label="Rate" value={`${formatCurrency(activeLog.price_per_litre)}`} theme={theme} />
              <InfoItem label="Spent" value={`${formatCurrency(activeLog.total_cost)}`} theme={theme} />
            </View>

            <Text style={[styles.label, { color: theme.muted, marginTop: 12 }]}>
              Filled on {formatDateShort(activeLog.filled_at)}
              {activeLog.notes ? ` • ${activeLog.notes}` : ''}
            </Text>

            <Text style={[styles.inputLabel, { color: theme.text, marginTop: 14 }]}>
              Reserve Odometer Reading (km)
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: theme.inputBg,
                  borderColor: theme.border,
                  color: theme.text,
                },
              ]}
              placeholder={`Must be > ${activeLog.start_odometer_km}`}
              placeholderTextColor={theme.muted}
              keyboardType="decimal-pad"
              value={reserveOdometer}
              onChangeText={setReserveOdometer}
            />

            {reservePreview && (
              <View style={[styles.previewBox, { backgroundColor: theme.accentSoft }]}>
                <PreviewStat
                  label="Distance"
                  value={`${formatNumber(reservePreview.distance_km, 1)} km`}
                  color={theme.accentText}
                />
                <PreviewStat
                  label="Mileage"
                  value={`${formatNumber(reservePreview.mileage_kmpl)} km/L`}
                  color={theme.accentText}
                />
                <PreviewStat
                  label="Cost / km"
                  value={`${formatCurrency(reservePreview.cost_per_km)}`}
                  color={theme.accentText}
                />
              </View>
            )}

            <Pressable
              style={({ pressed }) => [
                styles.primaryBtn,
                {
                  backgroundColor: theme.accent,
                  opacity: savingReserve || pressed ? 0.85 : 1,
                },
              ]}
              disabled={savingReserve}
              onPress={() => void handleCompleteReserve()}>
              {savingReserve ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryBtnText}>Calculate & Save Reserve</Text>
              )}
            </Pressable>
          </View>
        )}

        {/* New Refill Form */}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>New Refill</Text>
          <Text style={[styles.mutedText, { color: theme.muted, marginTop: 2 }]}>
            Enter odometer & litres. Rate auto-fills from Master.
          </Text>

          <View style={styles.rowInputs}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.inputLabel, { color: theme.text }]}>
                Odometer (km)
              </Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
                placeholder="e.g. 12450"
                placeholderTextColor={theme.muted}
                keyboardType="decimal-pad"
                value={startOdometer}
                onChangeText={setStartOdometer}
              />
            </View>

            <View style={{ width: 12 }} />

            <View style={{ flex: 1 }}>
              <Text style={[styles.inputLabel, { color: theme.text }]}>
                Petrol (Litres)
              </Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
                placeholder="e.g. 5"
                placeholderTextColor={theme.muted}
                keyboardType="decimal-pad"
                value={litres}
                onChangeText={setLitres}
              />
            </View>
          </View>

          <View style={styles.rateHeaderRow}>
            <Text style={[styles.inputLabel, { color: theme.text, marginTop: 12 }]}>
              Fuel Price (₹ / L)
            </Text>
            {priceEdited && settings && (
              <Pressable onPress={handleResetPriceToMaster} style={{ marginTop: 12 }}>
                <Text style={[styles.resetLink, { color: theme.accent }]}>
                  Edited • Reset to ₹{settings.price_per_litre.toFixed(2)}
                </Text>
              </Pressable>
            )}
          </View>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: theme.inputBg,
                borderColor: priceEdited ? theme.accent : theme.border,
                color: theme.text,
              },
            ]}
            placeholder="e.g. 104.50"
            placeholderTextColor={theme.muted}
            keyboardType="decimal-pad"
            value={displayedPrice}
            onChangeText={handlePriceChange}
          />

          <View style={[styles.totalStrip, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.totalLabel, { color: theme.muted }]}>
              Total Petrol Amount
            </Text>
            <Text style={[styles.totalValue, { color: theme.text }]}>
              {refillTotalCost !== null ? formatCurrency(refillTotalCost) : '₹0.00'}
            </Text>
          </View>

          <Text style={[styles.inputLabel, { color: theme.text, marginTop: 12 }]}>
            Note (Optional)
          </Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: theme.inputBg,
                borderColor: theme.border,
                color: theme.text,
              },
            ]}
            placeholder="e.g. IndianOil highway pump"
            placeholderTextColor={theme.muted}
            value={notes}
            onChangeText={setNotes}
          />

          <Pressable
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: isDark ? '#0d9488' : '#0f766e',
                opacity: savingRefill || pressed ? 0.85 : 1,
              },
            ]}
            disabled={savingRefill}
            onPress={handleSaveRefill}>
            {savingRefill ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryBtnText}>Save Refill</Text>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function InfoItem({
  label,
  value,
  theme,
}: {
  label: string;
  value: string;
  theme: Theme;
}) {
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <Text style={{ fontSize: 11, color: theme.muted, marginBottom: 2 }}>{label}</Text>
      <Text style={{ fontSize: 14, fontWeight: '700', color: theme.text }}>{value}</Text>
    </View>
  );
}

function PreviewStat({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <Text style={{ fontSize: 11, color, opacity: 0.8 }}>{label}</Text>
      <Text style={{ fontSize: 15, fontWeight: '800', color, marginTop: 2 }}>{value}</Text>
    </View>
  );
}

interface Theme {
  bg: string;
  card: string;
  surface: string;
  inputBg: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  danger: string;
  dangerBg: string;
}

const getTheme = (isDark: boolean): Theme =>
  isDark
    ? {
        bg: '#030712',
        card: '#111827',
        surface: '#1f2937',
        inputBg: '#0b1220',
        border: '#273244',
        text: '#f9fafb',
        muted: '#9ca3af',
        accent: '#10b981',
        accentSoft: 'rgba(16, 185, 129, 0.16)',
        accentText: '#6ee7b7',
        danger: '#f87171',
        dangerBg: 'rgba(239, 68, 68, 0.15)',
      }
    : {
        bg: '#f1f5f9',
        card: '#ffffff',
        surface: '#f8fafc',
        inputBg: '#ffffff',
        border: '#e2e8f0',
        text: '#0f172a',
        muted: '#64748b',
        accent: '#0f766e',
        accentSoft: '#ccfbf1',
        accentText: '#115e59',
        danger: '#dc2626',
        dangerBg: '#fef2f2',
      };

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  container: {
    padding: 16,
    paddingBottom: 36,
    gap: 14,
  },
  alertBox: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  alertText: {
    fontSize: 13,
    fontWeight: '600',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  statCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  statValue: {
    fontSize: 24,
    fontWeight: '800',
    marginTop: 4,
  },
  statUnit: {
    fontSize: 13,
    fontWeight: '600',
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    overflow: 'hidden',
  },
  daysPill: {
    fontSize: 12,
    fontWeight: '700',
  },
  infoStrip: {
    flexDirection: 'row',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 8,
    marginTop: 14,
  },
  label: {
    fontSize: 12,
  },
  mutedText: {
    fontSize: 13,
  },
  rowInputs: {
    flexDirection: 'row',
    marginTop: 12,
  },
  rateHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  resetLink: {
    fontSize: 12,
    fontWeight: '700',
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    fontWeight: '600',
  },
  previewBox: {
    flexDirection: 'row',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 8,
    marginTop: 12,
  },
  totalStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 14,
  },
  totalLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  totalValue: {
    fontSize: 20,
    fontWeight: '800',
  },
  primaryBtn: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
});
