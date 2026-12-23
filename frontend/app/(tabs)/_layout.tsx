import { SymbolView } from 'expo-symbols';
import { Tabs } from 'expo-router';

import { useClientOnlyValue } from '@/components/useClientOnlyValue';
import { CARBON_THEME } from '@/constants/designTokens';

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: CARBON_THEME.accent,
        tabBarInactiveTintColor: CARBON_THEME.muted,
        tabBarStyle: {
          backgroundColor: CARBON_THEME.navBg,
          borderTopColor: CARBON_THEME.navBorder,
          borderTopWidth: 1,
          height: 62,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
        },
        headerStyle: {
          backgroundColor: CARBON_THEME.navBg,
          borderBottomColor: CARBON_THEME.navBorder,
          borderBottomWidth: 1,
        },
        headerTintColor: CARBON_THEME.text,
        headerTitleStyle: {
          fontWeight: '800',
          letterSpacing: -0.3,
        },
        headerShown: useClientOnlyValue(false, true),
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Fuel',
          headerTitle: 'Fuel & Mileage',
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'fuelpump.fill',
                android: 'local_gas_station',
                web: 'local_gas_station',
              }}
              tintColor={color}
              size={22}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="maintenance"
        options={{
          title: 'Maint.',
          headerTitle: 'Bike Maintenance',
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'wrench.and.screwdriver.fill',
                android: 'build',
                web: 'build',
              }}
              tintColor={color}
              size={22}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="expenses"
        options={{
          title: 'Expenses',
          headerTitle: 'Daily Expenses',
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'indianrupeesign.square.fill',
                android: 'account_balance_wallet',
                web: 'account_balance_wallet',
              }}
              tintColor={color}
              size={22}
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
              size={22}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Master',
          headerTitle: 'Master & Alerts',
          tabBarIcon: ({ color }) => (
            <SymbolView
              name={{
                ios: 'slider.horizontal.3',
                android: 'tune',
                web: 'tune',
              }}
              tintColor={color}
              size={22}
            />
          ),
        }}
      />
    </Tabs>
  );
}
