import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';

import { CARBON_THEME, MONO_NUMBER_STYLE } from '@/constants/designTokens';
import { API_BASE_URL } from '@/services/api';
import { offlineExpensesApi, offlineFuelApi } from '@/services/offlineApi';
import { subscribeSyncUpdates } from '@/services/syncEngine';
import {
  DEFAULT_REMINDER_SETTINGS,
  ReminderSettings,
  formatReminderTime,
  loadReminderSettings,
  saveReminderSettings,
  sendTestReminderNotification,
  syncExpenseReminders,
} from '@/services/notifications';
import { FuelSettings } from '@/types/fuel';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  RecurringExpense,
  getExpenseCategoryMeta,
} from '@/types/expenses';
import {
  formatCurrency,
  formatDateShort,
  parsePositiveNumber,
} from '@/utils/mileage';

const TIME_PRESETS: { label: string; hour: number; minute: number }[] = [
  { label: '9:00 PM', hour: 21, minute: 0 },
  { label: '9:30 PM', hour: 21, minute: 30 },
  { label: '10:00 PM', hour: 22, minute: 0 },
  { label: '10:30 PM', hour: 22, minute: 30 },
  { label: '11:00 PM', hour: 23, minute: 0 },
];

export default function SettingsScreen() {
  const theme = CARBON_THEME;

  const [loading, setLoading] = useState(true);
  const hasLoadedRef = useRef(false);
  const [savingFuel, setSavingFuel] = useState(false);
  const [savingBudget, setSavingBudget] = useState(false);
  const [savingRecurring, setSavingRecurring] = useState(false);

  const [settings, setSettings] = useState<FuelSettings | null>(null);
  const [priceInput, setPriceInput] = useState('');
  const [budgetInput, setBudgetInput] = useState('');

  const [reminder, setReminder] = useState<ReminderSettings>(
    DEFAULT_REMINDER_SETTINGS
  );
  const [scheduledCount, setScheduledCount] = useState<number | null>(null);

  const [recurringList, setRecurringList] = useState<RecurringExpense[]>([]);
  const [recTitle, setRecTitle] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recCategory, setRecCategory] = useState('bills');
  const [recPayment, setRecPayment] = useState('upi');
  const [recDay, setRecDay] = useState('1');

  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const loadAll = useCallback(async (silent = false) => {
    try {
      if (!silent && !hasLoadedRef.current) setLoading(true);
      setError(null);
      const [fuelData, budgetData, recData, remPrefs] = await Promise.all([
        offlineFuelApi.getFuelSettings(),
        offlineExpensesApi.getBudgets(),
        offlineExpensesApi.getRecurring(),
        loadReminderSettings(),
      ]);
      setSettings(fuelData);
      setPriceInput(fuelData.price_per_litre.toFixed(2));

      const defaultBudget =
        budgetData.budgets.find((b) => b.category === 'all') ?? null;
      setBudgetInput(defaultBudget ? String(defaultBudget.limit_amount) : '');
      setRecurringList(recData.recurring);
      setReminder(remPrefs);
      hasLoadedRef.current = true;
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to load settings');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadAll(false);
    }, [loadAll])
  );

  useEffect(() => {
    return subscribeSyncUpdates(() => {
      void loadAll(true);
    });
  }, [loadAll]);

  const applyReminderChange = async (next: ReminderSettings) => {
    setReminder(next);
    await saveReminderSettings(next);

    let loggedToday = false;
    if (next.enabled && next.skipIfLoggedToday) {
      try {
        const s = await offlineExpensesApi.getTodayStatus();
        loggedToday = s.logged_today;
      } catch {
        // offline fallback
      }
    }

    const res = await syncExpenseReminders({
      settings: next,
      loggedToday,
      askPermission: next.enabled,
    });
    setScheduledCount(res.scheduledCount);

    if (next.enabled && !res.permissionGranted) {
      Alert.alert(
        'Permission Needed',
        'Please allow notifications in Android App Settings so daily reminders can fire.'
      );
      return;
    }

    setSavedMessage(
      next.enabled
        ? `Reminder dynamically updated to ${formatReminderTime(next.hour, next.minute)} daily`
        : 'Daily expense reminder paused'
    );
  };

  const shiftTime = (deltaMinutes: number) => {
    const total = (reminder.hour * 60 + reminder.minute + deltaMinutes + 1440) % 1440;
    const hour = Math.floor(total / 60);
    const minute = total % 60;
    void applyReminderChange({ ...reminder, hour, minute });
  };

  const handleSaveFuelPrice = async () => {
    const parsed = parsePositiveNumber(priceInput);
    if (parsed === null) {
      Alert.alert('Invalid Price', 'Enter a valid petrol price greater than 0.');
      return;
    }
    try {
      setSavingFuel(true);
      setError(null);
      setSavedMessage(null);
      const updated = await offlineFuelApi.updateFuelSettings(parsed, '₹');
      setSettings(updated);
      setPriceInput(updated.price_per_litre.toFixed(2));
      setSavedMessage(
        `Master petrol price updated to ${formatCurrency(updated.price_per_litre)}/L`
      );
    } catch (err) {
      Alert.alert(
        'Update Failed',
        err instanceof Error ? err.message : 'Could not save master price'
      );
    } finally {
      setSavingFuel(false);
    }
  };

  const handleSaveBudget = async () => {
    const parsed = parsePositiveNumber(budgetInput);
    if (parsed === null) {
      Alert.alert('Invalid Budget', 'Enter a monthly budget limit greater than 0.');
      return;
    }
    try {
      setSavingBudget(true);
      setSavedMessage(null);
      await offlineExpensesApi.upsertBudget(parsed, 'default', 'all');
      setSavedMessage(`Monthly expense budget set to ${formatCurrency(parsed)}`);
    } catch (err) {
      Alert.alert(
        'Budget Update Failed',
        err instanceof Error ? err.message : 'Could not save budget'
      );
    } finally {
      setSavingBudget(false);
    }
  };

  const handleAddRecurring = async () => {
    const title = recTitle.trim();
    const amount = parsePositiveNumber(recAmount);
    const day = Number(recDay);
    if (!title || amount === null) {
      Alert.alert('Invalid Entry', 'Enter both title and amount > 0.');
      return;
    }
    try {
      setSavingRecurring(true);
      await offlineExpensesApi.createRecurring({
        title,
        amount,
        category: recCategory,
        payment_mode: recPayment,
        day_of_month: Number.isInteger(day) && day >= 1 && day <= 31 ? day : 1,
      });
      setRecTitle('');
      setRecAmount('');
      const recData = await offlineExpensesApi.getRecurring();
      setRecurringList(recData.recurring);
      setSavedMessage(`Added recurring template "${title}"`);
    } catch (err) {
      Alert.alert(
        'Save Failed',
        err instanceof Error ? err.message : 'Could not save recurring item'
      );
    } finally {
      setSavingRecurring(false);
    }
  };

  const handleDeleteRecurring = async (id: number) => {
    try {
      await offlineExpensesApi.deleteRecurring(id);
      setRecurringList((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      Alert.alert(
        'Delete Failed',
        err instanceof Error ? err.message : 'Could not delete recurring item'
      );
    }
  };

  const handleTestNotification = async () => {
    const ok = await sendTestReminderNotification();
    if (!ok) {
      Alert.alert(
        'Unavailable',
        'Test notifications work on physical Android/iOS builds with notification permission granted.'
      );
      return;
    }
    Alert.alert('Scheduled!', 'A test reminder will arrive in ~2 seconds.');
  };

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.bg }]}>
        <ActivityIndicator size="large" color={theme.accent} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.bg }}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled">
      {error && (
        <View style={[styles.alertBox, { backgroundColor: theme.dangerBg, borderColor: theme.danger }]}>
          <Text style={{ color: theme.danger, fontSize: 13, fontWeight: '600' }}>
            {error}
          </Text>
        </View>
      )}

      {savedMessage && (
        <View style={[styles.alertBox, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}>
          <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: '700' }}>
            ✓ {savedMessage}
          </Text>
        </View>
      )}

      {/* Fuel Price Master */}
      <View style={[styles.heroCard, { backgroundColor: theme.heroBg, borderColor: theme.heroBorder }]}>
        <Text style={[styles.eyebrow, { color: theme.accentText }]}>
          DEFAULT PETROL RATE
        </Text>
        <Text style={[styles.heroPrice, MONO_NUMBER_STYLE, { color: theme.accent }]}>
          {settings ? formatCurrency(settings.price_per_litre) : '—'}
          <Text style={[styles.heroUnit, { color: theme.muted }]}> / Litre</Text>
        </Text>
        {settings && (
          <Text style={{ color: theme.subtext, fontSize: 12, marginTop: 4 }}>
            Updated: {formatDateShort(settings.updated_at)}
          </Text>
        )}

        <Text style={[styles.inputLabel, { color: theme.subtext, marginTop: 14 }]}>
          Petrol Price (₹ / L)
        </Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TextInput
            style={[
              styles.input,
              MONO_NUMBER_STYLE,
              {
                flex: 1,
                backgroundColor: theme.inputBg,
                borderColor: theme.border,
                color: theme.text,
              },
            ]}
            placeholder="104.50"
            placeholderTextColor={theme.muted}
            keyboardType="decimal-pad"
            value={priceInput}
            onChangeText={setPriceInput}
          />
          <Pressable
            style={[styles.inlineBtn, { backgroundColor: theme.accent, opacity: savingFuel ? 0.7 : 1 }]}
            disabled={savingFuel}
            onPress={() => void handleSaveFuelPrice()}>
            {savingFuel ? (
              <ActivityIndicator color={theme.onAccent} />
            ) : (
              <Text style={{ color: theme.onAccent, fontWeight: '800', fontSize: 13 }}>Save</Text>
            )}
          </Pressable>
        </View>
      </View>

      {/* Dynamic Daily Expense Reminder */}
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>
              🔔 Daily Expense Reminder
            </Text>
            <Text style={{ color: theme.muted, fontSize: 12, marginTop: 2 }}>
              Adapts dynamically as soon as you change the time below
            </Text>
          </View>
          <Switch
            value={reminder.enabled}
            onValueChange={(v) => void applyReminderChange({ ...reminder, enabled: v })}
            trackColor={{ false: theme.surface, true: theme.heroBorder }}
            thumbColor={reminder.enabled ? theme.accent : theme.muted}
          />
        </View>

        {/* Current Time & Steppers */}
        <View style={[styles.timeBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.eyebrow, { color: theme.muted }]}>REMINDER TIME</Text>
          <Text style={[styles.timeDisplay, MONO_NUMBER_STYLE, { color: theme.accent }]}>
            {formatReminderTime(reminder.hour, reminder.minute)}
          </Text>
          <View style={styles.stepperRow}>
            <Pressable style={[styles.stepBtn, { borderColor: theme.border }]} onPress={() => shiftTime(-60)}>
              <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>-1h</Text>
            </Pressable>
            <Pressable style={[styles.stepBtn, { borderColor: theme.border }]} onPress={() => shiftTime(-15)}>
              <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>-15m</Text>
            </Pressable>
            <Pressable style={[styles.stepBtn, { borderColor: theme.border }]} onPress={() => shiftTime(15)}>
              <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>+15m</Text>
            </Pressable>
            <Pressable style={[styles.stepBtn, { borderColor: theme.border }]} onPress={() => shiftTime(60)}>
              <Text style={{ color: theme.text, fontSize: 12, fontWeight: '700' }}>+1h</Text>
            </Pressable>
          </View>
        </View>

        {/* Quick Time Presets */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 10 }}>
          {TIME_PRESETS.map((p) => {
            const active = reminder.hour === p.hour && reminder.minute === p.minute;
            return (
              <Pressable
                key={p.label}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? theme.accent : theme.surface,
                    borderColor: active ? theme.accent : theme.border,
                  },
                ]}
                onPress={() =>
                  void applyReminderChange({
                    ...reminder,
                    enabled: true,
                    hour: p.hour,
                    minute: p.minute,
                  })
                }>
                <Text style={{ color: active ? theme.onAccent : theme.text, fontSize: 12, fontWeight: '700' }}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={[styles.switchRow, { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: theme.divider }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700' }}>
              Skip tonight if logged today
            </Text>
            <Text style={{ color: theme.muted, fontSize: 11, marginTop: 2 }}>
              Automatically skips today once you log an expense; keeps tomorrow armed
            </Text>
          </View>
          <Switch
            value={reminder.skipIfLoggedToday}
            onValueChange={(v) =>
              void applyReminderChange({ ...reminder, skipIfLoggedToday: v })
            }
            trackColor={{ false: theme.surface, true: theme.heroBorder }}
            thumbColor={reminder.skipIfLoggedToday ? theme.accent : theme.muted}
          />
        </View>

        <Pressable
          style={[styles.secondaryBtn, { borderColor: theme.accent, backgroundColor: theme.accentSoft }]}
          onPress={() => void handleTestNotification()}>
          <Text style={{ color: theme.accent, fontWeight: '800', fontSize: 13 }}>
            Send Test Notification (2s)
          </Text>
        </Pressable>

        {scheduledCount !== null && (
          <Text style={{ color: theme.muted, fontSize: 11, marginTop: 6, textAlign: 'center' }}>
            Active scheduled triggers on device: {scheduledCount}
          </Text>
        )}
      </View>

      {/* Monthly Budget */}
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.cardTitle, { color: theme.text }]}>
          Monthly Expense Budget
        </Text>
        <Text style={{ color: theme.muted, fontSize: 12, marginTop: 2, marginBottom: 10 }}>
          Shows live progress bar on the Expenses tab
        </Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TextInput
            style={[
              styles.input,
              MONO_NUMBER_STYLE,
              { flex: 1, backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text },
            ]}
            placeholder="e.g. 12000"
            placeholderTextColor={theme.muted}
            keyboardType="decimal-pad"
            value={budgetInput}
            onChangeText={setBudgetInput}
          />
          <Pressable
            style={[styles.inlineBtn, { backgroundColor: theme.accent, opacity: savingBudget ? 0.7 : 1 }]}
            disabled={savingBudget}
            onPress={() => void handleSaveBudget()}>
            {savingBudget ? (
              <ActivityIndicator color={theme.onAccent} />
            ) : (
              <Text style={{ color: theme.onAccent, fontWeight: '800', fontSize: 13 }}>Set Cap</Text>
            )}
          </Pressable>
        </View>
      </View>

      {/* Recurring Expenses Manager */}
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.cardTitle, { color: theme.text }]}>
          Recurring Monthly Expenses
        </Text>
        <Text style={{ color: theme.muted, fontSize: 12, marginTop: 2, marginBottom: 10 }}>
          Quick one-tap templates (Rent, Gym, Recharge, EMI) shown on Expenses tab
        </Text>

        {recurringList.map((r) => (
          <View
            key={r.id}
            style={[styles.recRow, { borderBottomColor: theme.divider }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: theme.text, fontSize: 13, fontWeight: '700' }}>
                {getExpenseCategoryMeta(r.category).icon} {r.title}
              </Text>
              <Text style={{ color: theme.muted, fontSize: 11 }}>
                Day {r.day_of_month} • {r.payment_mode.toUpperCase()}
                {r.logged_this_month ? ' • ✓ Logged this month' : ''}
              </Text>
            </View>
            <Text style={[MONO_NUMBER_STYLE, { color: theme.accent, fontWeight: '800', fontSize: 13, marginRight: 10 }]}>
              {formatCurrency(r.amount)}
            </Text>
            <Pressable onPress={() => void handleDeleteRecurring(r.id)}>
              <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>Del</Text>
            </Pressable>
          </View>
        ))}

        <View style={{ gap: 8, marginTop: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              style={[styles.input, { flex: 2, backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
              placeholder="Title (e.g. Jio Fiber)"
              placeholderTextColor={theme.muted}
              value={recTitle}
              onChangeText={setRecTitle}
            />
            <TextInput
              style={[styles.input, MONO_NUMBER_STYLE, { flex: 1, backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text }]}
              placeholder="₹"
              placeholderTextColor={theme.muted}
              keyboardType="decimal-pad"
              value={recAmount}
              onChangeText={setRecAmount}
            />
            <TextInput
              style={[styles.input, MONO_NUMBER_STYLE, { width: 52, backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text, textAlign: 'center' }]}
              placeholder="Day"
              placeholderTextColor={theme.muted}
              keyboardType="number-pad"
              value={recDay}
              onChangeText={setRecDay}
            />
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {EXPENSE_CATEGORIES.slice(0, 8).map((c) => {
              const active = recCategory === c.key;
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
                  onPress={() => setRecCategory(c.key)}>
                  <Text style={{ color: active ? theme.onAccent : theme.text, fontSize: 11, fontWeight: '700' }}>
                    {c.icon} {c.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {PAYMENT_MODES.map((p) => {
              const active = recPayment === p.key;
              return (
                <Pressable
                  key={p.key}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? theme.accentSoft : theme.surface,
                      borderColor: active ? theme.accent : theme.border,
                    },
                  ]}
                  onPress={() => setRecPayment(p.key)}>
                  <Text style={{ color: active ? theme.accent : theme.muted, fontSize: 11, fontWeight: '700' }}>
                    {p.icon} {p.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            style={[styles.primaryBtn, { backgroundColor: theme.accent, opacity: savingRecurring ? 0.7 : 1 }]}
            disabled={savingRecurring}
            onPress={() => void handleAddRecurring()}>
            {savingRecurring ? (
              <ActivityIndicator color={theme.onAccent} />
            ) : (
              <Text style={{ color: theme.onAccent, fontWeight: '800', fontSize: 14 }}>
                + Add Recurring Template
              </Text>
            )}
          </Pressable>
        </View>
      </View>

      {/* Connection Info */}
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <Text style={[styles.eyebrow, { color: theme.muted }]}>SYSTEM INFO</Text>
        <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600', marginTop: 6 }}>
          Theme: Design #02 — OLED Carbon Racing
        </Text>
        <Text style={{ color: theme.muted, fontSize: 12, marginTop: 3 }}>
          API: {API_BASE_URL}
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { padding: 16, gap: 14, paddingBottom: 40 },
  alertBox: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  heroCard: { borderWidth: 1, borderRadius: 14, padding: 16 },
  eyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 0.7 },
  heroPrice: { fontSize: 32, fontWeight: '800', marginTop: 4 },
  heroUnit: { fontSize: 15, fontWeight: '600' },
  card: { borderWidth: 1, borderRadius: 14, padding: 16 },
  cardTitle: { fontSize: 16, fontWeight: '800' },
  inputLabel: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '700',
  },
  inlineBtn: {
    borderRadius: 10,
    paddingHorizontal: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  timeBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    marginTop: 12,
  },
  timeDisplay: { fontSize: 28, fontWeight: '800', marginTop: 4 },
  stepperRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  stepBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 12,
  },
  recRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  primaryBtn: {
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
  },
});
