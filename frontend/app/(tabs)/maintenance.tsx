import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';

import { CARBON_THEME, MONO_NUMBER_STYLE } from '@/constants/designTokens';
import { offlineMaintenanceApi } from '@/services/offlineApi';
import { subscribeSyncUpdates } from '@/services/syncEngine';
import { PAYMENT_MODES, getPaymentModeMeta } from '@/types/expenses';
import {
  MAINTENANCE_CATEGORIES,
  MaintenanceLog,
  MaintenanceResponse,
  getMaintenanceCategoryMeta,
} from '@/types/maintenance';
import {
  formatCurrency,
  formatDateShort,
  formatNumber,
  parseNonNegativeNumber,
} from '@/utils/mileage';

const PAGE_SIZE = 20;

const getCurrentMonthKey = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const shiftMonthKey = (monthKey: string, delta: number): string => {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const formatMonthLabel = (monthKey: string): string => {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
};

const todayYmd = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function MaintenanceScreen() {
  const theme = CARBON_THEME;

  // Scope & filters
  const [scope, setScope] = useState<'month' | 'overall'>('month');
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey());
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [paymentFilter, setPaymentFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<
    'newest' | 'oldest' | 'highest' | 'lowest'
  >('newest');

  // Data state
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<MaintenanceResponse | null>(null);
  const [logs, setLogs] = useState<MaintenanceLog[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const fetchingMoreRef = useRef(false);
  const hasLoadedRef = useRef(false);

  // Add / Edit modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState('general_service');
  const [formAmount, setFormAmount] = useState('');
  const [formOdo, setFormOdo] = useState('');
  const [formNextDueKm, setFormNextDueKm] = useState('');
  const [formNextDueDate, setFormNextDueDate] = useState('');
  const [formGarage, setFormGarage] = useState('');
  const [formPayment, setFormPayment] = useState('upi');
  const [formDate, setFormDate] = useState(todayYmd());
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadFirstPage = useCallback(
    async (silent = false) => {
      try {
        if (!silent && !hasLoadedRef.current) setLoading(true);
        setError(null);

        const res = await offlineMaintenanceApi.getMaintenanceLogs({
          month: scope === 'month' ? selectedMonth : undefined,
          category: categoryFilter,
          payment_mode: paymentFilter,
          q: searchQuery.trim() || undefined,
          sort: sortOrder,
          limit: PAGE_SIZE,
          offset: 0,
        });
        setData(res);
        setLogs(res.logs);
        setHasMore(res.pagination.has_more);
        hasLoadedRef.current = true;
      } catch (err) {
        if (!silent) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load maintenance logs'
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [scope, selectedMonth, categoryFilter, paymentFilter, searchQuery, sortOrder]
  );

  const loadNextPage = useCallback(async () => {
    if (!hasMore || loadingMore || fetchingMoreRef.current) return;
    fetchingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const res = await offlineMaintenanceApi.getMaintenanceLogs({
        month: scope === 'month' ? selectedMonth : undefined,
        category: categoryFilter,
        payment_mode: paymentFilter,
        q: searchQuery.trim() || undefined,
        sort: sortOrder,
        limit: PAGE_SIZE,
        offset: logs.length,
      });
      setLogs((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...res.logs.filter((x) => !seen.has(x.id))];
      });
      setHasMore(res.pagination.has_more);
    } catch {
      // ignore pagination transient error
    } finally {
      setLoadingMore(false);
      fetchingMoreRef.current = false;
    }
  }, [
    hasMore,
    loadingMore,
    scope,
    selectedMonth,
    categoryFilter,
    paymentFilter,
    searchQuery,
    sortOrder,
    logs.length,
  ]);

  useFocusEffect(
    useCallback(() => {
      void loadFirstPage(false);
    }, [loadFirstPage])
  );

  useEffect(() => {
    return subscribeSyncUpdates(() => {
      void loadFirstPage(true);
    });
  }, [loadFirstPage]);

  const openAddModal = () => {
    setEditingId(null);
    setFormTitle('');
    setFormCategory('general_service');
    setFormAmount('');
    setFormOdo(
      data?.summary.latest_odometer_km
        ? String(data.summary.latest_odometer_km)
        : ''
    );
    setFormNextDueKm('');
    setFormNextDueDate('');
    setFormGarage('');
    setFormPayment('upi');
    setFormDate(todayYmd());
    setFormNotes('');
    setModalVisible(true);
  };

  const openEditModal = (item: MaintenanceLog) => {
    setEditingId(item.id);
    setFormTitle(item.title);
    setFormCategory(item.category);
    setFormAmount(String(item.amount));
    setFormOdo(item.odometer_km != null ? String(item.odometer_km) : '');
    setFormNextDueKm(item.next_due_km != null ? String(item.next_due_km) : '');
    setFormNextDueDate(item.next_due_date ?? '');
    setFormGarage(item.garage_name ?? '');
    setFormPayment(item.payment_mode);
    setFormDate(item.service_date.slice(0, 10));
    setFormNotes(item.notes ?? '');
    setModalVisible(true);
  };

  const handleSave = async () => {
    const title = formTitle.trim();
    const amount = parseNonNegativeNumber(formAmount);
    if (!title) {
      Alert.alert('Missing Title', 'Enter a short description (e.g. Motul Engine Oil).');
      return;
    }
    if (amount === null) {
      Alert.alert('Invalid Amount', 'Enter a valid cost in ₹.');
      return;
    }
    const odo = formOdo.trim() ? parseNonNegativeNumber(formOdo) : null;
    if (formOdo.trim() && odo === null) {
      Alert.alert('Invalid Odometer', 'Enter a valid odometer reading in km.');
      return;
    }
    const nextKm = formNextDueKm.trim()
      ? parseNonNegativeNumber(formNextDueKm)
      : null;
    if (formNextDueKm.trim() && nextKm === null) {
      Alert.alert('Invalid Next Due KM', 'Enter a valid next service km.');
      return;
    }

    const serviceIso = /^\d{4}-\d{2}-\d{2}$/.test(formDate.trim())
      ? new Date(`${formDate.trim()}T12:00:00+05:30`).toISOString()
      : new Date().toISOString();

    const payload = {
      title,
      category: formCategory,
      amount,
      odometer_km: odo,
      next_due_km: nextKm,
      next_due_date: /^\d{4}-\d{2}-\d{2}$/.test(formNextDueDate.trim())
        ? formNextDueDate.trim()
        : null,
      garage_name: formGarage.trim() || null,
      payment_mode: formPayment,
      service_date: serviceIso,
      notes: formNotes.trim() || null,
    };

    try {
      setSaving(true);
      if (editingId) {
        await offlineMaintenanceApi.updateMaintenanceLog(editingId, payload);
      } else {
        await offlineMaintenanceApi.createMaintenanceLog(payload);
      }
      setModalVisible(false);
      await loadFirstPage(true);
    } catch (err) {
      Alert.alert(
        'Save Failed',
        err instanceof Error ? err.message : 'Could not save maintenance log'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item: MaintenanceLog) => {
    Alert.alert('Delete Record', `Remove "${item.title}" (${formatCurrency(item.amount)})?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await offlineMaintenanceApi.deleteMaintenanceLog(item.id);
            await loadFirstPage(true);
          } catch (err) {
            Alert.alert(
              'Delete Failed',
              err instanceof Error ? err.message : 'Could not delete record'
            );
          }
        },
      },
    ]);
  };

  const summary = data?.summary;
  const cycleSort = () => {
    const order: ('newest' | 'highest' | 'lowest' | 'oldest')[] = [
      'newest',
      'highest',
      'lowest',
      'oldest',
    ];
    const next = order[(order.indexOf(sortOrder) + 1) % order.length];
    setSortOrder(next);
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <FlatList
        data={logs}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.container}
        onEndReached={() => void loadNextPage()}
        onEndReachedThreshold={0.4}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 12 }}>
            {error && (
              <View style={[styles.alertBox, { backgroundColor: theme.dangerBg, borderColor: theme.danger }]}>
                <Text style={{ color: theme.danger, fontSize: 13, fontWeight: '600' }}>
                  {error}
                </Text>
              </View>
            )}

            {/* Month-wise vs Overall Scope Switcher */}
            <View style={styles.scopeRow}>
              <Pressable
                style={[
                  styles.scopeBtn,
                  {
                    backgroundColor: scope === 'month' ? theme.accent : theme.card,
                    borderColor: scope === 'month' ? theme.accent : theme.border,
                  },
                ]}
                onPress={() => setScope('month')}>
                <Text
                  style={[
                    styles.scopeBtnText,
                    { color: scope === 'month' ? theme.onAccent : theme.text },
                  ]}>
                  Month-wise
                </Text>
              </Pressable>

              <Pressable
                style={[
                  styles.scopeBtn,
                  {
                    backgroundColor: scope === 'overall' ? theme.accent : theme.card,
                    borderColor: scope === 'overall' ? theme.accent : theme.border,
                  },
                ]}
                onPress={() => setScope('overall')}>
                <Text
                  style={[
                    styles.scopeBtnText,
                    { color: scope === 'overall' ? theme.onAccent : theme.text },
                  ]}>
                  Overall (All Time)
                </Text>
              </Pressable>
            </View>

            {scope === 'month' && (
              <View style={[styles.monthStepper, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Pressable
                  style={styles.monthArrow}
                  onPress={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}>
                  <Text style={{ color: theme.accent, fontWeight: '800', fontSize: 16 }}>◀</Text>
                </Pressable>
                <View style={{ alignItems: 'center' }}>
                  <Text style={[styles.monthText, { color: theme.text }]}>
                    {formatMonthLabel(selectedMonth)}
                  </Text>
                  <Text style={{ color: theme.muted, fontSize: 11 }}>
                    Tap arrows to inspect any month
                  </Text>
                </View>
                <Pressable
                  style={styles.monthArrow}
                  onPress={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}>
                  <Text style={{ color: theme.accent, fontWeight: '800', fontSize: 16 }}>▶</Text>
                </Pressable>
              </View>
            )}

            {/* Hero Spend Card */}
            <View style={[styles.heroCard, { backgroundColor: theme.heroBg, borderColor: theme.heroBorder }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[styles.eyebrow, { color: theme.accentText }]}>
                  {scope === 'month'
                    ? `${formatMonthLabel(selectedMonth).toUpperCase()} MAINTENANCE`
                    : 'OVERALL LIFETIME MAINTENANCE'}
                </Text>
                <Text style={[styles.countChip, MONO_NUMBER_STYLE, { backgroundColor: theme.accentSoft, color: theme.accentText }]}>
                  {summary?.filtered_count ?? 0} logs
                </Text>
              </View>
              <Text style={[styles.heroValue, MONO_NUMBER_STYLE, { color: theme.accent }]}>
                {formatCurrency(summary?.filtered_total ?? 0)}
              </Text>
              <View style={styles.heroFooter}>
                <Text style={{ color: theme.subtext, fontSize: 12 }}>
                  Overall Paid:{' '}
                  <Text style={[MONO_NUMBER_STYLE, { color: theme.text, fontWeight: '800' }]}>
                    {formatCurrency(summary?.overall_total ?? 0)}
                  </Text>
                </Text>
                <Text style={{ color: theme.subtext, fontSize: 12 }}>
                  This Month:{' '}
                  <Text style={[MONO_NUMBER_STYLE, { color: theme.text, fontWeight: '800' }]}>
                    {formatCurrency(summary?.this_month_total ?? 0)}
                  </Text>
                </Text>
              </View>
            </View>

            {/* Bike Total Ownership Cost + Odometer */}
            <View style={styles.statsRow}>
              <View style={[styles.statCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={[styles.eyebrow, { color: theme.muted }]}>TOTAL BIKE COST</Text>
                <Text style={[styles.statVal, MONO_NUMBER_STYLE, { color: theme.text }]}>
                  {formatCurrency(summary?.combined_bike_cost ?? 0)}
                </Text>
                <Text style={{ color: theme.muted, fontSize: 11, marginTop: 2 }}>
                  Fuel + Maintenance
                </Text>
              </View>
              <View style={[styles.statCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={[styles.eyebrow, { color: theme.muted }]}>LATEST ODOMETER</Text>
                <Text style={[styles.statVal, MONO_NUMBER_STYLE, { color: theme.text }]}>
                  {summary?.latest_odometer_km != null
                    ? `${formatNumber(summary.latest_odometer_km, 0)} km`
                    : '—'}
                </Text>
                <Text style={{ color: theme.muted, fontSize: 11, marginTop: 2 }}>
                  Fuel: {formatCurrency(summary?.fuel_total ?? 0)}
                </Text>
              </View>
            </View>

            {/* Month-wise Quick History Strip */}
            {data && data.monthly_totals.length > 0 && (
              <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={[styles.eyebrow, { color: theme.muted, marginBottom: 8 }]}>
                  MONTH-WISE SPEND HISTORY
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {data.monthly_totals.map((m) => {
                    const active = scope === 'month' && selectedMonth === m.month;
                    return (
                      <Pressable
                        key={m.month}
                        style={[
                          styles.monthPill,
                          {
                            backgroundColor: active ? theme.accentSoft : theme.surface,
                            borderColor: active ? theme.accent : theme.border,
                          },
                        ]}
                        onPress={() => {
                          setScope('month');
                          setSelectedMonth(m.month);
                        }}>
                        <Text style={{ color: active ? theme.accent : theme.muted, fontSize: 11, fontWeight: '700' }}>
                          {formatMonthLabel(m.month)}
                        </Text>
                        <Text style={[MONO_NUMBER_STYLE, { color: theme.text, fontSize: 13, fontWeight: '800', marginTop: 2 }]}>
                          {formatCurrency(m.total_amount)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Category Breakdown */}
            {data && data.category_breakdown.length > 0 && (
              <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={[styles.eyebrow, { color: theme.muted, marginBottom: 8 }]}>
                  CATEGORY BREAKDOWN
                </Text>
                {data.category_breakdown.slice(0, 5).map((cat) => {
                  const meta = getMaintenanceCategoryMeta(cat.category);
                  return (
                    <View key={cat.category} style={{ marginBottom: 8 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 }}>
                        <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>
                          {meta.icon} {meta.label} ({cat.count})
                        </Text>
                        <Text style={[MONO_NUMBER_STYLE, { color: theme.subtext, fontSize: 12, fontWeight: '700' }]}>
                          {formatCurrency(cat.total_amount)} ({cat.percentage}%)
                        </Text>
                      </View>
                      <View style={[styles.progTrack, { backgroundColor: theme.surface }]}>
                        <View
                          style={[
                            styles.progFill,
                            { width: `${Math.min(100, cat.percentage)}%`, backgroundColor: theme.accent },
                          ]}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {/* Upcoming Due Service */}
            {data && data.upcoming_due.length > 0 && (
              <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.amber }]}>
                <Text style={[styles.eyebrow, { color: theme.amber, marginBottom: 6 }]}>
                  NEXT SERVICE REMINDERS
                </Text>
                {data.upcoming_due.slice(0, 3).map((u) => (
                  <View key={u.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                    <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600', flex: 1 }}>
                      {getMaintenanceCategoryMeta(u.category).icon} {u.title}
                    </Text>
                    <Text style={[MONO_NUMBER_STYLE, { color: theme.amber, fontSize: 12, fontWeight: '700' }]}>
                      {u.next_due_km ? `${u.next_due_km} km` : ''}
                      {u.next_due_km && u.next_due_date ? ' • ' : ''}
                      {u.next_due_date ?? ''}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {/* Search & Filters */}
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  style={[
                    styles.searchInput,
                    { backgroundColor: theme.card, borderColor: theme.border, color: theme.text },
                  ]}
                  placeholder="Search part, garage, note..."
                  placeholderTextColor={theme.muted}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
                <Pressable
                  style={[styles.sortBtn, { backgroundColor: theme.card, borderColor: theme.border }]}
                  onPress={cycleSort}>
                  <Text style={{ color: theme.accent, fontSize: 12, fontWeight: '700' }}>
                    ↕ {sortOrder.toUpperCase()}
                  </Text>
                </Pressable>
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                <Pressable
                  style={[
                    styles.chip,
                    {
                      backgroundColor: categoryFilter === 'all' ? theme.accent : theme.card,
                      borderColor: categoryFilter === 'all' ? theme.accent : theme.border,
                    },
                  ]}
                  onPress={() => setCategoryFilter('all')}>
                  <Text style={{ color: categoryFilter === 'all' ? theme.onAccent : theme.subtext, fontSize: 12, fontWeight: '700' }}>
                    All Parts
                  </Text>
                </Pressable>
                {MAINTENANCE_CATEGORIES.map((c) => {
                  const active = categoryFilter === c.key;
                  return (
                    <Pressable
                      key={c.key}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? theme.accent : theme.card,
                          borderColor: active ? theme.accent : theme.border,
                        },
                      ]}
                      onPress={() => setCategoryFilter(active ? 'all' : c.key)}>
                      <Text style={{ color: active ? theme.onAccent : theme.subtext, fontSize: 12, fontWeight: '700' }}>
                        {c.icon} {c.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                <Pressable
                  style={[
                    styles.chip,
                    {
                      backgroundColor: paymentFilter === 'all' ? theme.surface : theme.card,
                      borderColor: paymentFilter === 'all' ? theme.accent : theme.border,
                    },
                  ]}
                  onPress={() => setPaymentFilter('all')}>
                  <Text style={{ color: paymentFilter === 'all' ? theme.accent : theme.muted, fontSize: 11, fontWeight: '700' }}>
                    All Payments
                  </Text>
                </Pressable>
                {PAYMENT_MODES.map((p) => {
                  const active = paymentFilter === p.key;
                  return (
                    <Pressable
                      key={p.key}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? theme.accentSoft : theme.card,
                          borderColor: active ? theme.accent : theme.border,
                        },
                      ]}
                      onPress={() => setPaymentFilter(active ? 'all' : p.key)}>
                      <Text style={{ color: active ? theme.accent : theme.muted, fontSize: 11, fontWeight: '700' }}>
                        {p.icon} {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        }
        renderItem={({ item }) => {
          const cat = getMaintenanceCategoryMeta(item.category);
          const pay = getPaymentModeMeta(item.payment_mode);
          return (
            <View style={[styles.logCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <View style={{ flexDirection: 'row', gap: 10, flex: 1 }}>
                  <View style={[styles.iconBox, { backgroundColor: theme.accentSoft }]}>
                    <Text style={{ fontSize: 18 }}>{cat.icon}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.text, fontSize: 15, fontWeight: '700' }}>
                      {item.title}
                    </Text>
                    <Text style={{ color: theme.muted, fontSize: 12, marginTop: 2 }}>
                      {cat.label} • {formatDateShort(item.service_date)} • {pay.label}
                    </Text>
                    {(item.odometer_km != null || item.garage_name) && (
                      <Text style={{ color: theme.subtext, fontSize: 12, marginTop: 3 }}>
                        {item.odometer_km != null ? `${item.odometer_km} km` : ''}
                        {item.odometer_km != null && item.garage_name ? ' • ' : ''}
                        {item.garage_name ?? ''}
                      </Text>
                    )}
                    {(item.next_due_km != null || item.next_due_date) && (
                      <Text style={{ color: theme.amber, fontSize: 11, marginTop: 3, fontWeight: '600' }}>
                        Next due: {item.next_due_km ? `${item.next_due_km} km` : ''}
                        {item.next_due_km && item.next_due_date ? ' / ' : ''}
                        {item.next_due_date ?? ''}
                      </Text>
                    )}
                    {item.notes && (
                      <Text style={{ color: theme.muted, fontSize: 12, marginTop: 3, fontStyle: 'italic' }}>
                        {item.notes}
                      </Text>
                    )}
                  </View>
                </View>

                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[MONO_NUMBER_STYLE, { color: theme.accent, fontSize: 16, fontWeight: '800' }]}>
                    {formatCurrency(item.amount)}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                    <Pressable onPress={() => openEditModal(item)} hitSlop={8}>
                      <Text style={{ color: theme.cyan, fontSize: 12, fontWeight: '700' }}>Edit</Text>
                    </Pressable>
                    <Pressable onPress={() => handleDelete(item)} hitSlop={8}>
                      <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>Delete</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator size="large" color={theme.accent} style={{ marginTop: 32 }} />
          ) : (
            <View style={[styles.emptyCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Text style={{ color: theme.text, fontSize: 15, fontWeight: '700' }}>
                No maintenance logs found
              </Text>
              <Text style={{ color: theme.muted, fontSize: 13, marginTop: 4, textAlign: 'center' }}>
                Tap + Log Maintenance below to record your bike service, oil change, tyres, or repairs.
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          loadingMore ? (
            <ActivityIndicator size="small" color={theme.accent} style={{ paddingVertical: 16 }} />
          ) : undefined
        }
      />

      {/* Floating Add Button */}
      <Pressable
        style={({ pressed }) => [
          styles.fab,
          { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 },
        ]}
        onPress={openAddModal}>
        <Text style={[styles.fabText, { color: theme.onAccent }]}>+ Log Service</Text>
      </Pressable>

      {/* Add / Edit Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.modalSheet, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.modalHeader}>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: '800' }}>
                {editingId ? 'Edit Maintenance' : 'Log Bike Maintenance'}
              </Text>
              <Pressable onPress={() => setModalVisible(false)}>
                <Text style={{ color: theme.muted, fontSize: 18, fontWeight: '700' }}>✕</Text>
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 18 }}>
              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Work / Part Title *</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                placeholder="e.g. Motul 10W40 Oil + Filter"
                placeholderTextColor={theme.muted}
                value={formTitle}
                onChangeText={setFormTitle}
              />

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Category</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {MAINTENANCE_CATEGORIES.map((c) => {
                  const active = formCategory === c.key;
                  return (
                    <Pressable
                      key={c.key}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? theme.accent : theme.surface,
                          borderColor: active ? theme.accent : theme.border,
                        },
                      ]}
                      onPress={() => setFormCategory(c.key)}>
                      <Text style={{ color: active ? theme.onAccent : theme.text, fontSize: 12, fontWeight: '700' }}>
                        {c.icon} {c.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.inputLabel, { color: theme.subtext }]}>Amount (₹) *</Text>
                  <TextInput
                    style={[styles.input, MONO_NUMBER_STYLE, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                    placeholder="850"
                    placeholderTextColor={theme.muted}
                    keyboardType="decimal-pad"
                    value={formAmount}
                    onChangeText={setFormAmount}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.inputLabel, { color: theme.subtext }]}>Odometer (km)</Text>
                  <TextInput
                    style={[styles.input, MONO_NUMBER_STYLE, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                    placeholder="12450"
                    placeholderTextColor={theme.muted}
                    keyboardType="decimal-pad"
                    value={formOdo}
                    onChangeText={setFormOdo}
                  />
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.inputLabel, { color: theme.subtext }]}>Service Date</Text>
                  <TextInput
                    style={[styles.input, MONO_NUMBER_STYLE, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={theme.muted}
                    value={formDate}
                    onChangeText={setFormDate}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.inputLabel, { color: theme.subtext }]}>Garage / Shop</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                    placeholder="Service Center"
                    placeholderTextColor={theme.muted}
                    value={formGarage}
                    onChangeText={setFormGarage}
                  />
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.inputLabel, { color: theme.subtext }]}>Next Due KM</Text>
                  <TextInput
                    style={[styles.input, MONO_NUMBER_STYLE, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                    placeholder="15000"
                    placeholderTextColor={theme.muted}
                    keyboardType="decimal-pad"
                    value={formNextDueKm}
                    onChangeText={setFormNextDueKm}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.inputLabel, { color: theme.subtext }]}>Next Due Date</Text>
                  <TextInput
                    style={[styles.input, MONO_NUMBER_STYLE, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={theme.muted}
                    value={formNextDueDate}
                    onChangeText={setFormNextDueDate}
                  />
                </View>
              </View>

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Payment Mode</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {PAYMENT_MODES.map((p) => {
                  const active = formPayment === p.key;
                  return (
                    <Pressable
                      key={p.key}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? theme.accent : theme.surface,
                          borderColor: active ? theme.accent : theme.border,
                        },
                      ]}
                      onPress={() => setFormPayment(p.key)}>
                      <Text style={{ color: active ? theme.onAccent : theme.text, fontSize: 12, fontWeight: '700' }}>
                        {p.icon} {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Notes</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                placeholder="Warranty, mechanic name, etc."
                placeholderTextColor={theme.muted}
                value={formNotes}
                onChangeText={setFormNotes}
              />

              <Pressable
                style={[styles.saveBtn, { backgroundColor: theme.accent, opacity: saving ? 0.7 : 1 }]}
                disabled={saving}
                onPress={() => void handleSave()}>
                {saving ? (
                  <ActivityIndicator color={theme.onAccent} />
                ) : (
                  <Text style={{ color: theme.onAccent, fontSize: 15, fontWeight: '800' }}>
                    {editingId ? 'Update Maintenance Log' : 'Save Maintenance Log'}
                  </Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 96 },
  alertBox: { borderWidth: 1, borderRadius: 10, padding: 12 },
  scopeRow: { flexDirection: 'row', gap: 8 },
  scopeBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  scopeBtnText: { fontSize: 13, fontWeight: '800' },
  monthStepper: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthArrow: { padding: 6 },
  monthText: { fontSize: 15, fontWeight: '800' },
  heroCard: { borderWidth: 1, borderRadius: 14, padding: 16 },
  eyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 0.7 },
  countChip: {
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  heroValue: { fontSize: 32, fontWeight: '800', marginTop: 6 },
  heroFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  statsRow: { flexDirection: 'row', gap: 10 },
  statCard: { flex: 1, borderWidth: 1, borderRadius: 14, padding: 13 },
  statVal: { fontSize: 18, fontWeight: '800', marginTop: 4 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14 },
  monthPill: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 96,
  },
  progTrack: { height: 6, borderRadius: 999, overflow: 'hidden' },
  progFill: { height: '100%', borderRadius: 999 },
  searchInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  sortBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  chip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  logCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
    marginBottom: 10,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 13,
    elevation: 4,
  },
  fabText: { fontSize: 14, fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    padding: 18,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  inputLabel: { fontSize: 12, fontWeight: '700', marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
  },
  saveBtn: {
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
});
