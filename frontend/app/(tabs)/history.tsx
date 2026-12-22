import { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';

import { useColorScheme } from '@/components/useColorScheme';
import { fuelApi } from '@/services/api';
import { FuelLog, FuelSummary } from '@/types/fuel';
import {
  formatCurrency,
  formatDateShort,
  formatNumber,
} from '@/utils/mileage';

const PAGE_SIZE = 15;

export default function HistoryScreen() {
  const isDark = useColorScheme() === 'dark';
  const theme = useMemo(() => getTheme(isDark), [isDark]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<FuelLog[]>([]);
  const [summary, setSummary] = useState<FuelSummary | null>(null);

  const isFetchingMoreRef = useRef(false);

  const loadFirstPage = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      const data = await fuelApi.getFuelLogs({ limit: PAGE_SIZE, offset: 0 });
      setLogs(data.logs);
      setSummary(data.summary);
      setHasMore(data.pagination.has_more);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load history');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadNextPage = useCallback(async () => {
    if (!hasMore || loadingMore || isFetchingMoreRef.current) return;
    isFetchingMoreRef.current = true;
    setLoadingMore(true);

    try {
      const data = await fuelApi.getFuelLogs({
        limit: PAGE_SIZE,
        offset: logs.length,
      });
      setLogs((prev) => {
        const seen = new Set(prev.map((l) => l.id));
        const fresh = data.logs.filter((l) => !seen.has(l.id));
        return [...prev, ...fresh];
      });
      setSummary(data.summary);
      setHasMore(data.pagination.has_more);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load more entries'
      );
    } finally {
      setLoadingMore(false);
      isFetchingMoreRef.current = false;
    }
  }, [hasMore, loadingMore, logs.length]);

  useFocusEffect(
    useCallback(() => {
      loadFirstPage(false);
    }, [loadFirstPage])
  );

  const handleDelete = useCallback(
    (log: FuelLog) => {
      Alert.alert(
        'Delete Entry',
        `Remove refill from ${log.start_odometer_km} km (${log.litres} L)?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              try {
                await fuelApi.deleteFuelLog(log.id);
                await loadFirstPage(true);
              } catch (err) {
                Alert.alert(
                  'Delete Failed',
                  err instanceof Error ? err.message : 'Could not delete entry'
                );
              }
            },
          },
        ]
      );
    },
    [loadFirstPage]
  );

  const renderItem = useCallback(
    ({ item }: { item: FuelLog }) => (
      <FuelLogCard item={item} theme={theme} onDelete={handleDelete} />
    ),
    [theme, handleDelete]
  );

  const keyExtractor = useCallback((item: FuelLog) => String(item.id), []);

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.bg }]}>
        <ActivityIndicator size="large" color={theme.accent} />
      </View>
    );
  }

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: theme.bg }}
      contentContainerStyle={styles.container}
      data={logs}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      initialNumToRender={10}
      maxToRenderPerBatch={10}
      windowSize={5}
      removeClippedSubviews
      onEndReached={() => void loadNextPage()}
      onEndReachedThreshold={0.4}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void loadFirstPage(true)}
          tintColor={theme.accent}
        />
      }
      ListHeaderComponent={
        <View style={{ marginBottom: 14, gap: 12 }}>
          {error && (
            <View
              style={[
                styles.alertBox,
                { backgroundColor: theme.dangerBg, borderColor: theme.danger },
              ]}>
              <Text style={{ color: theme.danger, fontSize: 13, fontWeight: '600' }}>
                {error}
              </Text>
            </View>
          )}

          {summary && (
            <View style={styles.summaryGrid}>
              <SummaryTile
                label="Avg Mileage"
                value={
                  summary.avg_mileage_kmpl != null
                    ? `${formatNumber(summary.avg_mileage_kmpl)} km/L`
                    : '—'
                }
                theme={theme}
                highlight
              />
              <SummaryTile
                label="Avg Cost / km"
                value={
                  summary.avg_cost_per_km != null
                    ? `${formatCurrency(summary.avg_cost_per_km)}/km`
                    : '—'
                }
                theme={theme}
              />
              <SummaryTile
                label="Total Distance"
                value={`${formatNumber(summary.total_distance_km, 1)} km`}
                theme={theme}
              />
              <SummaryTile
                label="Total Spent"
                value={formatCurrency(summary.total_cost)}
                theme={theme}
              />
            </View>
          )}
        </View>
      }
      ListFooterComponent={
        loadingMore ? (
          <View style={styles.footerLoader}>
            <ActivityIndicator size="small" color={theme.accent} />
            <Text style={{ color: theme.muted, fontSize: 12, marginLeft: 8 }}>
              Loading more...
            </Text>
          </View>
        ) : undefined
      }
      ListEmptyComponent={
        <View
          style={[
            styles.emptyCard,
            { backgroundColor: theme.card, borderColor: theme.border },
          ]}>
          <Text style={[styles.emptyTitle, { color: theme.text }]}>
            No fuel logs yet
          </Text>
          <Text style={[styles.emptySub, { color: theme.muted }]}>
            Save your first refill from the Log tab to start tracking mileage.
          </Text>
        </View>
      }
    />
  );
}

const FuelLogCard = memo(function FuelLogCard({
  item,
  theme,
  onDelete,
}: {
  item: FuelLog;
  theme: Theme;
  onDelete: (log: FuelLog) => void;
}) {
  const isActive = item.status === 'active';
  return (
    <View
      style={[
        styles.logCard,
        {
          backgroundColor: theme.card,
          borderColor: isActive ? theme.accent : theme.border,
        },
      ]}>
      <View style={styles.logHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text
            style={[
              styles.statusBadge,
              isActive
                ? { backgroundColor: theme.accentSoft, color: theme.accentText }
                : { backgroundColor: theme.surface, color: theme.muted },
            ]}>
            {isActive ? 'ACTIVE' : 'COMPLETED'}
          </Text>
          <Text style={[styles.dateText, { color: theme.muted }]}>
            {formatDateShort(item.filled_at)}
            {item.days_lasted != null ? ` • ${item.days_lasted}d` : ''}
          </Text>
        </View>

        <Pressable onPress={() => onDelete(item)} hitSlop={10}>
          <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>
            Delete
          </Text>
        </Pressable>
      </View>

      <Text style={[styles.odometerLine, { color: theme.text }]}>
        {item.start_odometer_km} km
        {item.end_odometer_km != null
          ? `  →  ${item.end_odometer_km} km`
          : '  →  Awaiting reserve'}
      </Text>

      <View style={[styles.metricsRow, { backgroundColor: theme.surface }]}>
        <Metric label="Fuel" value={`${item.litres} L`} theme={theme} />
        <Metric
          label="Rate"
          value={formatCurrency(item.price_per_litre)}
          theme={theme}
        />
        <Metric
          label="Total"
          value={formatCurrency(item.total_cost)}
          theme={theme}
        />
        {!isActive && (
          <>
            <Metric
              label="Mileage"
              value={`${formatNumber(item.mileage_kmpl)}`}
              suffix="km/L"
              theme={theme}
              accent
            />
            <Metric
              label="Burn"
              value={formatCurrency(item.cost_per_km)}
              suffix="/km"
              theme={theme}
            />
          </>
        )}
      </View>

      {item.notes && (
        <Text style={[styles.notesText, { color: theme.muted }]}>
          Note: {item.notes}
        </Text>
      )}
    </View>
  );
});

function SummaryTile({
  label,
  value,
  theme,
  highlight,
}: {
  label: string;
  value: string;
  theme: Theme;
  highlight?: boolean;
}) {
  return (
    <View
      style={[
        styles.summaryTile,
        { backgroundColor: theme.card, borderColor: theme.border },
      ]}>
      <Text style={{ fontSize: 11, fontWeight: '700', color: theme.muted }}>
        {label.toUpperCase()}
      </Text>
      <Text
        style={{
          fontSize: 18,
          fontWeight: '800',
          marginTop: 4,
          color: highlight ? theme.accent : theme.text,
        }}>
        {value}
      </Text>
    </View>
  );
}

function Metric({
  label,
  value,
  suffix,
  theme,
  accent,
}: {
  label: string;
  value: string;
  suffix?: string;
  theme: Theme;
  accent?: boolean;
}) {
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <Text style={{ fontSize: 10, color: theme.muted }}>{label}</Text>
      <Text
        style={{
          fontSize: 13,
          fontWeight: '800',
          color: accent ? theme.accent : theme.text,
          marginTop: 2,
        }}>
        {value}
        {suffix ? (
          <Text style={{ fontSize: 9, fontWeight: '600', color: theme.muted }}>
            {' '}
            {suffix}
          </Text>
        ) : null}
      </Text>
    </View>
  );
}

interface Theme {
  bg: string;
  card: string;
  surface: string;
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
  },
  container: {
    padding: 16,
    paddingBottom: 32,
  },
  alertBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  summaryTile: {
    width: '48.5%',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: 6,
  },
  footerLoader: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 16,
  },
  logCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  logHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusBadge: {
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
    letterSpacing: 0.5,
  },
  dateText: {
    fontSize: 12,
    fontWeight: '600',
  },
  odometerLine: {
    fontSize: 16,
    fontWeight: '800',
    marginTop: 10,
  },
  metricsRow: {
    flexDirection: 'row',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 6,
    marginTop: 10,
  },
  notesText: {
    fontSize: 12,
    marginTop: 8,
    fontStyle: 'italic',
  },
});
