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
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { CARBON_THEME, MONO_NUMBER_STYLE } from '@/constants/designTokens';
import { offlineExpensesApi } from '@/services/offlineApi';
import { subscribeSyncUpdates } from '@/services/syncEngine';
import {
  ReminderSettings,
  formatReminderTime,
  loadReminderSettings,
  syncExpenseReminders,
} from '@/services/notifications';
import {
  DailyExpense,
  EXPENSE_CATEGORIES,
  ExpenseType,
  ExpensesResponse,
  PAYMENT_MODES,
  getExpenseCategoryMeta,
  getPaymentModeMeta,
} from '@/types/expenses';
import {
  formatCurrency,
  formatDateShort,
  parsePositiveNumber,
} from '@/utils/mileage';

const PAGE_SIZE = 25;

type TimePreset = 'month' | 'today' | 'week' | 'overall' | 'custom';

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
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });
};

const ymdOffset = (daysOffset = 0): string => {
  const d = new Date(Date.now() + daysOffset * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function ExpensesScreen() {
  const theme = CARBON_THEME;
  const router = useRouter();
  const params = useLocalSearchParams<{ openAdd?: string }>();

  // Filters
  const [timePreset, setTimePreset] = useState<TimePreset>('month');
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey());
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ExpenseType>('all');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<
    'newest' | 'oldest' | 'highest' | 'lowest'
  >('newest');
  const [filterModalVisible, setFilterModalVisible] = useState(false);

  // Data
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ExpensesResponse | null>(null);
  const [expenses, setExpenses] = useState<DailyExpense[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [reminderPrefs, setReminderPrefs] = useState<ReminderSettings | null>(null);
  const fetchingMoreRef = useRef(false);
  const hasLoadedRef = useRef(false);

  // Add / Edit Modal
  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formType, setFormType] = useState<ExpenseType>('expense');
  const [formAmount, setFormAmount] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState('food');
  const [formPayment, setFormPayment] = useState('upi');
  const [formDate, setFormDate] = useState(ymdOffset(0));
  const [formTags, setFormTags] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const buildApiFilterOptions = useCallback(
    (offset = 0) => {
      let month: string | undefined;
      let from: string | undefined;
      let to: string | undefined;

      if (timePreset === 'month') {
        month = selectedMonth;
      } else if (timePreset === 'today') {
        const today = ymdOffset(0);
        from = today;
        to = today;
      } else if (timePreset === 'week') {
        from = ymdOffset(-6);
        to = ymdOffset(0);
      } else if (timePreset === 'custom') {
        if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate.trim())) from = fromDate.trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(toDate.trim())) to = toDate.trim();
      }

      return {
        month,
        from,
        to,
        category: categoryFilter,
        payment_mode: paymentFilter,
        type: typeFilter === 'all' ? undefined : typeFilter,
        min_amount: minAmount.trim() || undefined,
        max_amount: maxAmount.trim() || undefined,
        tag: tagFilter.trim() || undefined,
        q: searchQuery.trim() || undefined,
        sort: sortOrder,
        limit: PAGE_SIZE,
        offset,
      };
    },
    [
      timePreset,
      selectedMonth,
      fromDate,
      toDate,
      categoryFilter,
      paymentFilter,
      typeFilter,
      minAmount,
      maxAmount,
      tagFilter,
      searchQuery,
      sortOrder,
    ]
  );

  const loadFirstPage = useCallback(
    async (silent = false) => {
      try {
        if (!silent && !hasLoadedRef.current) setLoading(true);
        setError(null);

        const [res, rem] = await Promise.all([
          offlineExpensesApi.getExpenses(buildApiFilterOptions(0)),
          loadReminderSettings(),
        ]);
        setData(res);
        setExpenses(res.expenses);
        setHasMore(res.pagination.has_more);
        setReminderPrefs(rem);
        hasLoadedRef.current = true;
      } catch (err) {
        if (!silent) {
          setError(
            err instanceof Error ? err.message : 'Failed to load daily expenses'
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [buildApiFilterOptions]
  );

  const loadNextPage = useCallback(async () => {
    if (!hasMore || loadingMore || fetchingMoreRef.current) return;
    fetchingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const res = await offlineExpensesApi.getExpenses(
        buildApiFilterOptions(expenses.length)
      );
      setExpenses((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...res.expenses.filter((x) => !seen.has(x.id))];
      });
      setHasMore(res.pagination.has_more);
    } catch {
      // ignore transient pagination error
    } finally {
      setLoadingMore(false);
      fetchingMoreRef.current = false;
    }
  }, [hasMore, loadingMore, buildApiFilterOptions, expenses.length]);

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

  useEffect(() => {
    if (params.openAdd === '1') {
      openAddModal();
    }
  }, [params.openAdd]);

  const openAddModal = () => {
    setEditingId(null);
    setFormType('expense');
    setFormAmount('');
    setFormTitle('');
    setFormCategory('food');
    setFormPayment('upi');
    setFormDate(ymdOffset(0));
    setFormTags('');
    setFormNotes('');
    setModalVisible(true);
  };

  const openEditModal = (item: DailyExpense) => {
    setEditingId(item.id);
    setFormType(item.expense_type);
    setFormAmount(String(item.amount));
    setFormTitle(item.title);
    setFormCategory(item.category);
    setFormPayment(item.payment_mode);
    setFormDate(item.spent_at.slice(0, 10));
    setFormTags(item.tags.join(', '));
    setFormNotes(item.notes ?? '');
    setModalVisible(true);
  };

  const handleSave = async () => {
    const title = formTitle.trim();
    const amount = parsePositiveNumber(formAmount);
    if (!title) {
      Alert.alert('Missing Title', 'Enter what you spent on (e.g. Lunch, Chai, Metro).');
      return;
    }
    if (amount === null) {
      Alert.alert('Invalid Amount', 'Enter an amount greater than 0.');
      return;
    }

    const spentIso = /^\d{4}-\d{2}-\d{2}$/.test(formDate.trim())
      ? new Date(`${formDate.trim()}T18:00:00+05:30`).toISOString()
      : new Date().toISOString();

    const tags = formTags
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    const payload = {
      title,
      category: formCategory,
      amount,
      payment_mode: formPayment,
      expense_type: formType,
      tags,
      notes: formNotes.trim() || null,
      spent_at: spentIso,
    };

    try {
      setSaving(true);
      if (editingId) {
        await offlineExpensesApi.updateExpense(editingId, payload);
      } else {
        await offlineExpensesApi.createExpense(payload);
      }
      setModalVisible(false);

      // If logged for today, reschedule reminders so tonight's reminder skips
      if (formDate.trim() === ymdOffset(0)) {
        await syncExpenseReminders({ loggedToday: true }).catch(() => {});
      }

      await loadFirstPage(true);
    } catch (err) {
      Alert.alert(
        'Save Failed',
        err instanceof Error ? err.message : 'Could not save expense'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item: DailyExpense) => {
    Alert.alert('Delete Entry', `Remove "${item.title}" (${formatCurrency(item.amount)})?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await offlineExpensesApi.deleteExpense(item.id);
            await loadFirstPage(true);
          } catch (err) {
            Alert.alert(
              'Delete Failed',
              err instanceof Error ? err.message : 'Could not delete entry'
            );
          }
        },
      },
    ]);
  };

  const handleLogRecurring = async (id: number, title: string) => {
    try {
      await offlineExpensesApi.logRecurring(id);
      await syncExpenseReminders({ loggedToday: true }).catch(() => {});
      Alert.alert('Logged', `"${title}" added to this month’s expenses.`);
      await loadFirstPage(true);
    } catch (err) {
      Alert.alert(
        'Failed',
        err instanceof Error ? err.message : 'Could not log recurring item'
      );
    }
  };

  const resetAllFilters = () => {
    setTimePreset('month');
    setSelectedMonth(getCurrentMonthKey());
    setFromDate('');
    setToDate('');
    setCategoryFilter('all');
    setPaymentFilter('all');
    setTypeFilter('all');
    setMinAmount('');
    setMaxAmount('');
    setTagFilter('');
    setSearchQuery('');
    setSortOrder('newest');
  };

  const activeFilterCount =
    (timePreset !== 'month' ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (paymentFilter !== 'all' ? 1 : 0) +
    (typeFilter !== 'all' ? 1 : 0) +
    (minAmount.trim() || maxAmount.trim() ? 1 : 0) +
    (tagFilter.trim() ? 1 : 0);

  const summary = data?.summary;
  const budgetLimit = data?.budget?.limit_amount ?? null;
  const monthExpense = summary?.month_expense_total ?? 0;
  const budgetPct =
    budgetLimit && budgetLimit > 0
      ? Math.min(100, Math.round((monthExpense / budgetLimit) * 100))
      : null;

  const maxDailyChart = Math.max(
    1,
    ...(data?.daily_totals.map((d) => d.total_amount) ?? [1])
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <FlatList
        data={expenses}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.container}
        onEndReached={() => void loadNextPage()}
        onEndReachedThreshold={0.4}
        ListHeaderComponent={
          <View style={{ gap: 11, marginBottom: 12 }}>
            {error && (
              <View style={[styles.alertBox, { backgroundColor: theme.dangerBg, borderColor: theme.danger }]}>
                <Text style={{ color: theme.danger, fontSize: 13, fontWeight: '600' }}>
                  {error}
                </Text>
              </View>
            )}

            {/* Reminder Status Banner */}
            <Pressable
              style={[styles.bellStrip, { backgroundColor: theme.accentSoft, borderColor: theme.heroBorder }]}
              onPress={() => router.push('/(tabs)/settings')}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '800' }}>
                  🔔{' '}
                  {reminderPrefs?.enabled
                    ? `Daily Reminder at ${formatReminderTime(reminderPrefs.hour, reminderPrefs.minute)}`
                    : 'Daily Reminder Paused'}
                </Text>
                <Text style={{ color: theme.subtext, fontSize: 11, marginTop: 1 }}>
                  {summary?.logged_today
                    ? '✓ Logged today • Tonight’s reminder skipped'
                    : 'Tap to customize time in Master'}
                </Text>
              </View>
              <View style={[styles.streakBadge, { backgroundColor: theme.card }]}>
                <Text style={[MONO_NUMBER_STYLE, { color: theme.accent, fontSize: 12, fontWeight: '800' }]}>
                  🔥 {summary?.logging_streak ?? 0}d
                </Text>
              </View>
            </Pressable>

            {/* Hero Card */}
            <View style={[styles.heroCard, { backgroundColor: theme.heroBg, borderColor: theme.heroBorder }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={[styles.eyebrow, { color: theme.accentText }]}>
                  {timePreset === 'month'
                    ? `${formatMonthLabel(selectedMonth).toUpperCase()} SPENT`
                    : timePreset === 'today'
                      ? 'TODAY’S SPEND'
                      : timePreset === 'week'
                        ? 'LAST 7 DAYS SPEND'
                        : timePreset === 'overall'
                          ? 'OVERALL SPEND'
                          : 'FILTERED SPEND'}
                </Text>
                <Text style={[styles.countChip, MONO_NUMBER_STYLE, { backgroundColor: theme.accentSoft, color: theme.accentText }]}>
                  {summary?.filtered_count ?? 0} txns
                </Text>
              </View>

              <Text style={[styles.heroValue, MONO_NUMBER_STYLE, { color: theme.accent }]}>
                {formatCurrency(summary?.filtered_expense_total ?? 0)}
              </Text>

              <View style={styles.heroStatsRow}>
                <Text style={{ color: theme.subtext, fontSize: 12 }}>
                  Today:{' '}
                  <Text style={[MONO_NUMBER_STYLE, { color: theme.text, fontWeight: '800' }]}>
                    {formatCurrency(summary?.today_expense_total ?? 0)}
                  </Text>
                </Text>
                <Text style={{ color: theme.subtext, fontSize: 12 }}>
                  Avg/day:{' '}
                  <Text style={[MONO_NUMBER_STYLE, { color: theme.text, fontWeight: '800' }]}>
                    {formatCurrency(summary?.avg_daily_spend ?? 0)}
                  </Text>
                </Text>
                {(summary?.filtered_income_total ?? 0) > 0 && (
                  <Text style={{ color: theme.subtext, fontSize: 12 }}>
                    In:{' '}
                    <Text style={[MONO_NUMBER_STYLE, { color: theme.cyan, fontWeight: '800' }]}>
                      {formatCurrency(summary?.filtered_income_total ?? 0)}
                    </Text>
                  </Text>
                )}
              </View>

              {budgetLimit !== null && budgetPct !== null && (
                <View style={{ marginTop: 10 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                    <Text style={{ color: theme.subtext, fontSize: 11, fontWeight: '700' }}>
                      Monthly Budget ({formatCurrency(monthExpense)} / {formatCurrency(budgetLimit)})
                    </Text>
                    <Text
                      style={[
                        MONO_NUMBER_STYLE,
                        {
                          color: budgetPct >= 90 ? theme.danger : theme.accent,
                          fontSize: 11,
                          fontWeight: '800',
                        },
                      ]}>
                      {budgetPct}%
                    </Text>
                  </View>
                  <View style={[styles.progTrack, { backgroundColor: theme.surface }]}>
                    <View
                      style={[
                        styles.progFill,
                        {
                          width: `${budgetPct}%`,
                          backgroundColor: budgetPct >= 90 ? theme.danger : theme.accent,
                        },
                      ]}
                    />
                  </View>
                </View>
              )}
            </View>

            {/* Pending Recurring Quick-Log */}
            {data && data.recurring_pending.length > 0 && (
              <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text style={[styles.eyebrow, { color: theme.amber, marginBottom: 8 }]}>
                  DUE THIS MONTH (RECURRING)
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {data.recurring_pending.map((rec) => (
                    <Pressable
                      key={rec.id}
                      style={[styles.recCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
                      onPress={() => void handleLogRecurring(rec.id, rec.title)}>
                      <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>
                        {getExpenseCategoryMeta(rec.category).icon} {rec.title}
                      </Text>
                      <Text style={[MONO_NUMBER_STYLE, { color: theme.accent, fontSize: 13, fontWeight: '800', marginTop: 3 }]}>
                        + Log {formatCurrency(rec.amount)}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Time Preset Row */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {(
                [
                  ['month', 'Month'],
                  ['today', 'Today'],
                  ['week', '7 Days'],
                  ['overall', 'Overall'],
                  ['custom', 'Date Range'],
                ] as [TimePreset, string][]
              ).map(([key, label]) => {
                const active = timePreset === key;
                return (
                  <Pressable
                    key={key}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? theme.accent : theme.card,
                        borderColor: active ? theme.accent : theme.border,
                      },
                    ]}
                    onPress={() => {
                      if (key === 'custom') setFilterModalVisible(true);
                      setTimePreset(key);
                    }}>
                    <Text style={{ color: active ? theme.onAccent : theme.subtext, fontSize: 12, fontWeight: '700' }}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {timePreset === 'month' && (
              <View style={[styles.monthStepper, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Pressable style={styles.monthArrow} onPress={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}>
                  <Text style={{ color: theme.accent, fontWeight: '800', fontSize: 16 }}>◀</Text>
                </Pressable>
                <Text style={{ color: theme.text, fontSize: 14, fontWeight: '800' }}>
                  {formatMonthLabel(selectedMonth)}
                </Text>
                <Pressable style={styles.monthArrow} onPress={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}>
                  <Text style={{ color: theme.accent, fontWeight: '800', fontSize: 16 }}>▶</Text>
                </Pressable>
              </View>
            )}

            {/* Search + Advanced Filter Button */}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                style={[
                  styles.searchInput,
                  { backgroundColor: theme.card, borderColor: theme.border, color: theme.text },
                ]}
                placeholder="Search title, note, #tag..."
                placeholderTextColor={theme.muted}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              <Pressable
                style={[
                  styles.filterBtn,
                  {
                    backgroundColor: activeFilterCount > 0 ? theme.accentSoft : theme.card,
                    borderColor: activeFilterCount > 0 ? theme.accent : theme.border,
                  },
                ]}
                onPress={() => setFilterModalVisible(true)}>
                <Text style={{ color: activeFilterCount > 0 ? theme.accent : theme.text, fontSize: 12, fontWeight: '800' }}>
                  Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                </Text>
              </Pressable>
            </View>

            {/* Quick Category Chips */}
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
                <Text style={{ color: categoryFilter === 'all' ? theme.onAccent : theme.subtext, fontSize: 11, fontWeight: '700' }}>
                  All
                </Text>
              </Pressable>
              {EXPENSE_CATEGORIES.map((c) => {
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
                    <Text style={{ color: active ? theme.onAccent : theme.subtext, fontSize: 11, fontWeight: '700' }}>
                      {c.icon} {c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Mini 7-day bar chart + Category Split */}
            {data && (data.daily_totals.length > 0 || data.category_breakdown.length > 0) && (
              <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                {data.daily_totals.length > 0 && (
                  <>
                    <Text style={[styles.eyebrow, { color: theme.muted, marginBottom: 8 }]}>
                      7-DAY DAILY SPEND
                    </Text>
                    <View style={styles.chartRow}>
                      {data.daily_totals.map((d) => {
                        const pct = Math.max(8, Math.round((d.total_amount / maxDailyChart) * 100));
                        return (
                          <View key={d.day} style={styles.chartCol}>
                            <View style={styles.chartBarWrap}>
                              <View style={[styles.chartBar, { height: `${pct}%`, backgroundColor: theme.accent }]} />
                            </View>
                            <Text style={{ color: theme.muted, fontSize: 9, fontWeight: '700' }}>
                              {d.day.slice(8)}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </>
                )}

                {data.category_breakdown.length > 0 && (
                  <View style={{ marginTop: data.daily_totals.length > 0 ? 12 : 0 }}>
                    <Text style={[styles.eyebrow, { color: theme.muted, marginBottom: 6 }]}>
                      TOP CATEGORIES
                    </Text>
                    {data.category_breakdown.slice(0, 4).map((cat) => {
                      const meta = getExpenseCategoryMeta(cat.category);
                      return (
                        <View key={cat.category} style={{ marginBottom: 6 }}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 }}>
                            <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600' }}>
                              {meta.icon} {meta.label}
                            </Text>
                            <Text style={[MONO_NUMBER_STYLE, { color: theme.subtext, fontSize: 12, fontWeight: '700' }]}>
                              {formatCurrency(cat.total_amount)} ({cat.percentage}%)
                            </Text>
                          </View>
                          <View style={[styles.progTrack, { backgroundColor: theme.surface }]}>
                            <View style={[styles.progFill, { width: `${Math.min(100, cat.percentage)}%`, backgroundColor: theme.accent }]} />
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            )}
          </View>
        }
        renderItem={({ item }) => {
          const cat = getExpenseCategoryMeta(item.category);
          const pay = getPaymentModeMeta(item.payment_mode);
          const isIncome = item.expense_type === 'income';
          return (
            <View style={[styles.logCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <View style={{ flexDirection: 'row', gap: 10, flex: 1 }}>
                  <View style={[styles.iconBox, { backgroundColor: isIncome ? theme.cyanSoft : theme.accentSoft }]}>
                    <Text style={{ fontSize: 18 }}>{cat.icon}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.text, fontSize: 15, fontWeight: '700' }}>
                      {item.title}
                    </Text>
                    <Text style={{ color: theme.muted, fontSize: 12, marginTop: 2 }}>
                      {cat.label} • {formatDateShort(item.spent_at)} • {pay.label}
                    </Text>
                    {item.tags.length > 0 && (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                        {item.tags.map((t) => (
                          <Pressable
                            key={t}
                            style={[styles.tagPill, { backgroundColor: theme.surface }]}
                            onPress={() => setTagFilter(tagFilter === t ? '' : t)}>
                            <Text style={{ color: theme.accentText, fontSize: 10, fontWeight: '700' }}>
                              #{t}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    )}
                    {item.notes && (
                      <Text style={{ color: theme.muted, fontSize: 12, marginTop: 3, fontStyle: 'italic' }}>
                        {item.notes}
                      </Text>
                    )}
                  </View>
                </View>

                <View style={{ alignItems: 'flex-end' }}>
                  <Text
                    style={[
                      MONO_NUMBER_STYLE,
                      {
                        color: isIncome ? theme.cyan : theme.text,
                        fontSize: 16,
                        fontWeight: '800',
                      },
                    ]}>
                    {isIncome ? '+' : '-'}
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
                No expenses match your filters
              </Text>
              <Text style={{ color: theme.muted, fontSize: 13, marginTop: 4, textAlign: 'center' }}>
                Tap + Add Expense to record today’s spending, or reset your active filters.
              </Text>
              {activeFilterCount > 0 && (
                <Pressable
                  style={[styles.chip, { backgroundColor: theme.accentSoft, borderColor: theme.accent, marginTop: 12 }]}
                  onPress={resetAllFilters}>
                  <Text style={{ color: theme.accent, fontWeight: '700', fontSize: 12 }}>Reset Filters</Text>
                </Pressable>
              )}
            </View>
          )
        }
        ListFooterComponent={
          loadingMore ? (
            <ActivityIndicator size="small" color={theme.accent} style={{ paddingVertical: 16 }} />
          ) : undefined
        }
      />

      {/* Quick Add FAB */}
      <Pressable
        style={({ pressed }) => [
          styles.fab,
          { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 },
        ]}
        onPress={openAddModal}>
        <Text style={[styles.fabText, { color: theme.onAccent }]}>+ Add Expense</Text>
      </Pressable>

      {/* Multi-Filter Sheet */}
      <Modal visible={filterModalVisible} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.modalHeader}>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: '800' }}>
                Filter Expenses
              </Text>
              <Pressable onPress={() => setFilterModalVisible(false)}>
                <Text style={{ color: theme.muted, fontSize: 18, fontWeight: '700' }}>✕</Text>
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Entry Type</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(['all', 'expense', 'income'] as const).map((t) => {
                  const active = typeFilter === t;
                  return (
                    <Pressable
                      key={t}
                      style={[
                        styles.chip,
                        {
                          flex: 1,
                          alignItems: 'center',
                          backgroundColor: active ? theme.accent : theme.surface,
                          borderColor: active ? theme.accent : theme.border,
                        },
                      ]}
                      onPress={() => setTypeFilter(t)}>
                      <Text style={{ color: active ? theme.onAccent : theme.text, fontSize: 12, fontWeight: '700' }}>
                        {t.toUpperCase()}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Payment Mode</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <Pressable
                  style={[
                    styles.chip,
                    {
                      backgroundColor: paymentFilter === 'all' ? theme.accent : theme.surface,
                      borderColor: paymentFilter === 'all' ? theme.accent : theme.border,
                    },
                  ]}
                  onPress={() => setPaymentFilter('all')}>
                  <Text style={{ color: paymentFilter === 'all' ? theme.onAccent : theme.text, fontSize: 12, fontWeight: '700' }}>
                    All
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
                          backgroundColor: active ? theme.accent : theme.surface,
                          borderColor: active ? theme.accent : theme.border,
                        },
                      ]}
                      onPress={() => setPaymentFilter(active ? 'all' : p.key)}>
                      <Text style={{ color: active ? theme.onAccent : theme.text, fontSize: 12, fontWeight: '700' }}>
                        {p.icon} {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Amount Range (₹)</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TextInput
                  style={[styles.input, MONO_NUMBER_STYLE, { flex: 1, backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                  placeholder="Min ₹"
                  placeholderTextColor={theme.muted}
                  keyboardType="decimal-pad"
                  value={minAmount}
                  onChangeText={setMinAmount}
                />
                <TextInput
                  style={[styles.input, MONO_NUMBER_STYLE, { flex: 1, backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                  placeholder="Max ₹"
                  placeholderTextColor={theme.muted}
                  keyboardType="decimal-pad"
                  value={maxAmount}
                  onChangeText={setMaxAmount}
                />
              </View>

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Custom Date Range (YYYY-MM-DD)</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TextInput
                  style={[styles.input, MONO_NUMBER_STYLE, { flex: 1, backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                  placeholder="From 2026-12-01"
                  placeholderTextColor={theme.muted}
                  value={fromDate}
                  onChangeText={(v) => {
                    setFromDate(v);
                    setTimePreset('custom');
                  }}
                />
                <TextInput
                  style={[styles.input, MONO_NUMBER_STYLE, { flex: 1, backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                  placeholder="To 2026-12-31"
                  placeholderTextColor={theme.muted}
                  value={toDate}
                  onChangeText={(v) => {
                    setToDate(v);
                    setTimePreset('custom');
                  }}
                />
              </View>

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Filter by #Tag</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                placeholder="e.g. office, weekend"
                placeholderTextColor={theme.muted}
                value={tagFilter}
                onChangeText={setTagFilter}
              />

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Sort By</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {(['newest', 'highest', 'lowest', 'oldest'] as const).map((s) => {
                  const active = sortOrder === s;
                  return (
                    <Pressable
                      key={s}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? theme.accent : theme.surface,
                          borderColor: active ? theme.accent : theme.border,
                        },
                      ]}
                      onPress={() => setSortOrder(s)}>
                      <Text style={{ color: active ? theme.onAccent : theme.text, fontSize: 12, fontWeight: '700' }}>
                        {s.toUpperCase()}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                <Pressable
                  style={[styles.saveBtn, { flex: 1, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border }]}
                  onPress={() => {
                    resetAllFilters();
                    setFilterModalVisible(false);
                  }}>
                  <Text style={{ color: theme.text, fontWeight: '700' }}>Reset All</Text>
                </Pressable>
                <Pressable
                  style={[styles.saveBtn, { flex: 1, backgroundColor: theme.accent }]}
                  onPress={() => setFilterModalVisible(false)}>
                  <Text style={{ color: theme.onAccent, fontWeight: '800' }}>Apply Filters</Text>
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Add / Edit Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.modalSheet, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.modalHeader}>
              <Text style={{ color: theme.text, fontSize: 18, fontWeight: '800' }}>
                {editingId ? 'Edit Entry' : 'Add Daily Expense'}
              </Text>
              <Pressable onPress={() => setModalVisible(false)}>
                <Text style={{ color: theme.muted, fontSize: 18, fontWeight: '700' }}>✕</Text>
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 18 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(['expense', 'income'] as ExpenseType[]).map((t) => {
                  const active = formType === t;
                  return (
                    <Pressable
                      key={t}
                      style={[
                        styles.chip,
                        {
                          flex: 1,
                          alignItems: 'center',
                          backgroundColor: active
                            ? t === 'income'
                              ? theme.cyan
                              : theme.accent
                            : theme.surface,
                          borderColor: active ? theme.accent : theme.border,
                        },
                      ]}
                      onPress={() => setFormType(t)}>
                      <Text style={{ color: active ? theme.onAccent : theme.text, fontSize: 12, fontWeight: '800' }}>
                        {t === 'expense' ? '💸 EXPENSE' : '💰 INCOME'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.inputLabel, { color: theme.subtext }]}>Amount (₹) *</Text>
                  <TextInput
                    style={[styles.input, MONO_NUMBER_STYLE, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text, fontSize: 18 }]}
                    placeholder="150"
                    placeholderTextColor={theme.muted}
                    keyboardType="decimal-pad"
                    value={formAmount}
                    onChangeText={setFormAmount}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.inputLabel, { color: theme.subtext }]}>Date</Text>
                  <TextInput
                    style={[styles.input, MONO_NUMBER_STYLE, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={theme.muted}
                    value={formDate}
                    onChangeText={setFormDate}
                  />
                </View>
              </View>

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>What did you spend on? *</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                placeholder="e.g. Tea & Samosa, Metro ticket, Groceries"
                placeholderTextColor={theme.muted}
                value={formTitle}
                onChangeText={setFormTitle}
              />

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Category</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {EXPENSE_CATEGORIES.map((c) => {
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

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Tags (optional, comma-separated)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                placeholder="office, friends, weekend"
                placeholderTextColor={theme.muted}
                value={formTags}
                onChangeText={setFormTags}
              />

              <Text style={[styles.inputLabel, { color: theme.subtext }]}>Notes (optional)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
                placeholder="Any extra detail..."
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
                    {editingId ? 'Update Entry' : 'Save Expense'}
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
  bellStrip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  streakBadge: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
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
  heroStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 8,
  },
  progTrack: { height: 6, borderRadius: 999, overflow: 'hidden' },
  progFill: { height: '100%', borderRadius: 999 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14 },
  recCard: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  monthStepper: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthArrow: { padding: 4 },
  searchInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  filterBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 13,
    justifyContent: 'center',
  },
  chip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 64,
    gap: 8,
  },
  chartCol: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: 4 },
  chartBarWrap: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  chartBar: { width: '100%', borderRadius: 4, minHeight: 4 },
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
  tagPill: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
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
