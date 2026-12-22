import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';

import { useColorScheme } from '@/components/useColorScheme';
import { API_BASE_URL, fuelApi } from '@/services/api';
import { FuelSettings } from '@/types/fuel';
import {
  formatCurrency,
  formatDateShort,
  parsePositiveNumber,
} from '@/utils/mileage';

export default function SettingsScreen() {
  const isDark = useColorScheme() === 'dark';
  const theme = useMemo(() => getTheme(isDark), [isDark]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<FuelSettings | null>(null);
  const [priceInput, setPriceInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await fuelApi.getFuelSettings();
      setSettings(data);
      setPriceInput(data.price_per_litre.toFixed(2));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load fuel price master'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadSettings();
    }, [loadSettings])
  );

  const handleSave = async () => {
    const parsed = parsePositiveNumber(priceInput);
    if (parsed === null) {
      Alert.alert('Invalid Price', 'Enter a valid petrol price greater than 0.');
      return;
    }

    try {
      setSaving(true);
      setError(null);
      setSavedMessage(null);

      const updated = await fuelApi.updateFuelSettings(parsed, '₹');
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
      setSaving(false);
    }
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

      {savedMessage && (
        <View
          style={[
            styles.alertBox,
            { backgroundColor: theme.accentSoft, borderColor: theme.accent },
          ]}>
          <Text
            style={{ color: theme.accentText, fontSize: 13, fontWeight: '600' }}>
            {savedMessage}
          </Text>
        </View>
      )}

      <View
        style={[
          styles.heroCard,
          { backgroundColor: theme.card, borderColor: theme.border },
        ]}>
        <Text style={[styles.eyebrow, { color: theme.muted }]}>
          CURRENT DEFAULT PETROL RATE
        </Text>
        <Text style={[styles.heroPrice, { color: theme.accent }]}>
          {settings ? formatCurrency(settings.price_per_litre) : '—'}
          <Text style={[styles.heroUnit, { color: theme.muted }]}> / Litre</Text>
        </Text>
        {settings && (
          <Text style={[styles.updatedAt, { color: theme.muted }]}>
            Last updated: {formatDateShort(settings.updated_at)}
          </Text>
        )}
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: theme.border },
        ]}>
        <Text style={[styles.cardTitle, { color: theme.text }]}>
          Update Fuel Price Master
        </Text>
        <Text style={[styles.description, { color: theme.muted }]}>
          This price automatically pre-fills on every new refill. You can still
          override it for an individual refill whenever a pump charges a
          different rate.
        </Text>

        <Text style={[styles.inputLabel, { color: theme.text }]}>
          Petrol Price (₹ / L)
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
          placeholder="e.g. 104.50"
          placeholderTextColor={theme.muted}
          keyboardType="decimal-pad"
          value={priceInput}
          onChangeText={setPriceInput}
        />

        <Pressable
          style={({ pressed }) => [
            styles.primaryBtn,
            {
              backgroundColor: theme.accent,
              opacity: saving || pressed ? 0.85 : 1,
            },
          ]}
          disabled={saving}
          onPress={() => void handleSave()}>
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.primaryBtnText}>Save Master Price</Text>
          )}
        </Pressable>
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: theme.border },
        ]}>
        <Text style={[styles.eyebrow, { color: theme.muted }]}>
          CONNECTION INFO
        </Text>
        <Text style={[styles.apiText, { color: theme.text }]}>
          API URL: {API_BASE_URL}
        </Text>
        <Text style={[styles.description, { color: theme.muted, marginTop: 4 }]}>
          Currency: INR (₹) • Distance: km • Volume: Litres (L)
        </Text>
      </View>
    </ScrollView>
  );
}

interface Theme {
  bg: string;
  card: string;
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
  },
  container: {
    padding: 16,
    gap: 14,
  },
  alertBox: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  heroCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  heroPrice: {
    fontSize: 36,
    fontWeight: '800',
    marginTop: 6,
  },
  heroUnit: {
    fontSize: 16,
    fontWeight: '600',
  },
  updatedAt: {
    fontSize: 12,
    marginTop: 6,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  description: {
    fontSize: 13,
    lineHeight: 19,
    marginTop: 4,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 14,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 18,
    fontWeight: '700',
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
  apiText: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 6,
  },
});
