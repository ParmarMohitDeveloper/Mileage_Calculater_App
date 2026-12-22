import { SymbolView } from 'expo-symbols';
import { Tabs } from 'expo-router';

import { useColorScheme } from '@/components/useColorScheme';
import { useClientOnlyValue } from '@/components/useClientOnlyValue';

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';

  const activeColor = isDark ? '#34d399' : '#0f766e';
  const inactiveColor = isDark ? '#6b7280' : '#94a3b8';
  const bgColor = isDark ? '#111827' : '#ffffff';
  const borderColor = isDark ? '#1f2937' : '#e2e8f0';

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: activeColor,
        tabBarInactiveTintColor: inactiveColor,
        tabBarStyle: {
          backgroundColor: bgColor,
          borderTopColor: borderColor,
        },
        headerStyle: {
          backgroundColor: bgColor,
        },
        headerTintColor: isDark ? '#f9fafb' : '#0f172a',
        headerShown: useClientOnlyValue(false, true),
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Log',
          headerTitle: 'Mileage Tracker',
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'fuelpump.fill',
                android: 'local_gas_station',
                web: 'local_gas_station',
              }}
              tintColor={color}
              size={24}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'History',
          headerTitle: 'Fuel History',
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'clock.arrow.circlepath',
                android: 'history',
                web: 'history',
              }}
              tintColor={color}
              size={24}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Master',
          headerTitle: 'Fuel Price Master',
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'indianrupeesign.circle.fill',
                android: 'tune',
                web: 'tune',
              }}
              tintColor={color}
              size={24}
            />
          ),
        }}
      />
    </Tabs>
  );
}
