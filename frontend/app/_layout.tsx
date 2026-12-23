import { useFonts } from 'expo-font';
import { DarkTheme, Href, Stack, ThemeProvider, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import 'react-native-reanimated';

import { CARBON_THEME } from '@/constants/designTokens';
import { offlineExpensesApi } from '@/services/offlineApi';
import {
  configureNotificationHandler,
  loadReminderSettings,
  syncExpenseReminders,
} from '@/services/notifications';
import { startBackgroundSyncEngine } from '@/services/syncEngine';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  anchor: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();
configureNotificationHandler();

const OLED_DARK_THEME = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: CARBON_THEME.bg,
    card: CARBON_THEME.navBg,
    text: CARBON_THEME.text,
    border: CARBON_THEME.navBorder,
    primary: CARBON_THEME.accent,
  },
};

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return <RootLayoutNav />;
}

function RootLayoutNav() {
  const router = useRouter();

  useEffect(() => {
    if (Platform.OS === 'web') return;

    const stopSyncEngine = startBackgroundSyncEngine();

    // Refresh rolling reminder schedule on app launch
    (async () => {
      try {
        const settings = await loadReminderSettings();
        if (!settings.enabled) return;
        let loggedToday = false;
        if (settings.skipIfLoggedToday) {
          try {
            const status = await offlineExpensesApi.getTodayStatus();
            loggedToday = status.logged_today;
          } catch {
            // Ignore offline errors; keep existing scheduled triggers
          }
        }
        await syncExpenseReminders({ settings, loggedToday });
      } catch {
        // Non-blocking
      }
    })();

    const sub = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content.data as
          | { route?: string; openAdd?: string }
          | undefined;
        if (data?.route === '/(tabs)/expenses') {
          router.push({
            pathname: '/(tabs)/expenses',
            params: data.openAdd ? { openAdd: data.openAdd } : undefined,
          } as unknown as Href);
        }
      }
    );

    return () => {
      stopSyncEngine();
      sub.remove();
    };
  }, [router]);

  return (
    <ThemeProvider value={OLED_DARK_THEME}>
      <StatusBar style="light" />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
      </Stack>
    </ThemeProvider>
  );
}
