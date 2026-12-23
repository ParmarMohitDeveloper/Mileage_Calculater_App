import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const STORAGE_KEY = '@mileage_calc_reminder_prefs_v1';
const CHANNEL_ID = 'daily-expense-reminder';
const REMINDER_TAG = 'daily_expense_reminder';

export interface ReminderSettings {
  enabled: boolean;
  hour: number; // 0..23 (default 22 = 10:00 PM)
  minute: number; // 0..59 (default 0)
  skipIfLoggedToday: boolean;
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: true,
  hour: 22,
  minute: 0,
  skipIfLoggedToday: true,
};

export const formatReminderTime = (hour: number, minute: number): string => {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${String(minute).padStart(2, '0')} ${period}`;
};

export const configureNotificationHandler = () => {
  if (Platform.OS === 'web') return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
};

export const ensureNotificationChannel = async (): Promise<void> => {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Daily Expense Reminder',
    description: 'Reminds you at your chosen evening time to log daily expenses',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: '#a3e635',
    sound: 'default',
  });
};

export const requestNotificationPermissions = async (): Promise<boolean> => {
  if (Platform.OS === 'web') return false;
  await ensureNotificationChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
};

export const loadReminderSettings = async (): Promise<ReminderSettings> => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_REMINDER_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ReminderSettings>;
    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_REMINDER_SETTINGS.enabled,
      hour:
        typeof parsed.hour === 'number' && parsed.hour >= 0 && parsed.hour <= 23
          ? parsed.hour
          : DEFAULT_REMINDER_SETTINGS.hour,
      minute:
        typeof parsed.minute === 'number' &&
        parsed.minute >= 0 &&
        parsed.minute <= 59
          ? parsed.minute
          : DEFAULT_REMINDER_SETTINGS.minute,
      skipIfLoggedToday:
        typeof parsed.skipIfLoggedToday === 'boolean'
          ? parsed.skipIfLoggedToday
          : DEFAULT_REMINDER_SETTINGS.skipIfLoggedToday,
    };
  } catch {
    return DEFAULT_REMINDER_SETTINGS;
  }
};

export const saveReminderSettings = async (
  settings: ReminderSettings
): Promise<void> => {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
};

const cancelExistingReminders = async (): Promise<void> => {
  if (Platform.OS === 'web') return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const ours = scheduled.filter(
    (item) => item.content?.data?.tag === REMINDER_TAG
  );
  await Promise.all(
    ours.map((item) =>
      Notifications.cancelScheduledNotificationAsync(item.identifier)
    )
  );
};

/**
 * Dynamically schedules local reminders according to the user's Master settings.
 * When `skipIfLoggedToday` is true and `loggedToday` is true, tonight's trigger
 * is skipped while tomorrow through +14 days remain armed.
 */
export const syncExpenseReminders = async (options?: {
  settings?: ReminderSettings;
  loggedToday?: boolean;
  askPermission?: boolean;
}): Promise<{ scheduledCount: number; permissionGranted: boolean }> => {
  if (Platform.OS === 'web') {
    return { scheduledCount: 0, permissionGranted: false };
  }

  const settings = options?.settings ?? (await loadReminderSettings());
  await cancelExistingReminders();

  if (!settings.enabled) {
    return { scheduledCount: 0, permissionGranted: true };
  }

  const granted = options?.askPermission
    ? await requestNotificationPermissions()
    : (await Notifications.getPermissionsAsync()).granted;

  if (!granted) {
    return { scheduledCount: 0, permissionGranted: false };
  }

  await ensureNotificationChannel();

  const content: Notifications.NotificationContentInput = {
    title: 'Log Today’s Expenses 💸',
    body: 'Quick 10-second check-in: tap to record what you spent today.',
    sound: 'default',
    data: {
      tag: REMINDER_TAG,
      route: '/(tabs)/expenses',
      openAdd: '1',
    },
  };

  if (!settings.skipIfLoggedToday) {
    await Notifications.scheduleNotificationAsync({
      content,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        channelId: CHANNEL_ID,
        hour: settings.hour,
        minute: settings.minute,
      },
    });
    return { scheduledCount: 1, permissionGranted: true };
  }

  // Rolling 14-day schedule so we can cleanly skip today without dropping tomorrow
  const now = new Date();
  const skipToday = Boolean(options?.loggedToday);
  let count = 0;

  for (let dayOffset = 0; dayOffset < 14; dayOffset++) {
    if (dayOffset === 0 && skipToday) continue;

    const target = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + dayOffset,
      settings.hour,
      settings.minute,
      0,
      0
    );

    if (target.getTime() <= now.getTime() + 5000) {
      continue;
    }

    await Notifications.scheduleNotificationAsync({
      content,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        channelId: CHANNEL_ID,
        date: target,
      },
    });
    count++;
  }

  return { scheduledCount: count, permissionGranted: true };
};

export const sendTestReminderNotification = async (): Promise<boolean> => {
  if (Platform.OS === 'web') return false;
  const granted = await requestNotificationPermissions();
  if (!granted) return false;

  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Test Reminder: Log Today’s Expenses 💸',
      body: 'Notifications are working! Tap to jump straight to Expenses.',
      sound: 'default',
      data: {
        tag: `${REMINDER_TAG}_test`,
        route: '/(tabs)/expenses',
        openAdd: '1',
      },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      channelId: CHANNEL_ID,
      seconds: 2,
    },
  });
  return true;
};
