import { Platform, TextStyle } from 'react-native';

/**
 * Design #02: OLED Carbon Racing
 * True black OLED telemetry aesthetic with hyper-lime (#a3e635) accents
 * and crisp tabular monospace numeric readouts.
 */
export const CARBON_THEME = {
  bg: '#050505',
  card: '#111214',
  surface: '#1c1e22',
  inputBg: '#0b0c0e',
  border: '#22242a',
  heroBg: '#12150e',
  heroBorder: '#3f6212',
  divider: '#1f2228',
  text: '#f4f4f5',
  muted: '#71717a',
  subtext: '#a1a1aa',
  accent: '#a3e635',
  onAccent: '#09090b',
  accentSoft: 'rgba(163, 230, 53, 0.14)',
  accentText: '#bef264',
  amber: '#fbbf24',
  amberSoft: 'rgba(251, 191, 36, 0.15)',
  cyan: '#38bdf8',
  cyanSoft: 'rgba(56, 189, 248, 0.14)',
  danger: '#f87171',
  dangerBg: 'rgba(248, 113, 113, 0.14)',
  navBg: '#0a0a0c',
  navBorder: '#1f2228',
  navActiveBg: 'rgba(163, 230, 53, 0.12)',
} as const;

export const CARBON_RADII = {
  card: 14,
  sm: 8,
  btn: 10,
  pill: 8,
} as const;

export const MONO_NUMBER_STYLE: TextStyle = {
  fontFamily: Platform.select({
    ios: 'Menlo',
    android: 'monospace',
    default: 'SpaceMono',
  }),
  fontVariant: ['tabular-nums'],
};
