export interface AppPalette {
  mode: 'light' | 'dark';
  background: string;
  surface: string;
  surfaceElevated: string;
  navy: string;
  navyDeep: string;
  primary: string;
  primaryLight: string;
  primaryDark: string;
  accentGreen: string;
  accentGreenSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textOnDark: string;
  border: string;
  divider: string;
  skeleton: string;
  inactive: string;
  shadow: string;
}

export const lightPalette: AppPalette = {
  mode: 'light',
  background: '#F4F7FC',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  navy: '#0B1A33',
  navyDeep: '#061021',
  primary: '#2563EB',
  primaryLight: '#DBEAFE',
  primaryDark: '#1D4ED8',
  accentGreen: '#10B981',
  accentGreenSoft: '#D1FAE5',
  warning: '#F59E0B',
  warningSoft: '#FEF3C7',
  danger: '#EF4444',
  dangerSoft: '#FEE2E2',
  textPrimary: '#0B1A33',
  textSecondary: '#475569',
  textMuted: '#64748B',
  textOnDark: '#FFFFFF',
  border: '#E2E8F0',
  divider: '#EEF2F7',
  skeleton: '#E2E8F0',
  inactive: '#94A3B8',
  shadow: '#0B1A33',
};

export const darkPalette: AppPalette = {
  mode: 'dark',
  background: '#061021',
  surface: '#0E1B33',
  surfaceElevated: '#152542',
  navy: '#0B1A33',
  navyDeep: '#030914',
  primary: '#3B82F6',
  primaryLight: '#1E3A5F',
  primaryDark: '#2563EB',
  accentGreen: '#10B981',
  accentGreenSoft: '#064E3B',
  warning: '#FBBF24',
  warningSoft: '#451A03',
  danger: '#F87171',
  dangerSoft: '#450A0A',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  textOnDark: '#FFFFFF',
  border: '#1E2F4D',
  divider: '#172642',
  skeleton: '#1E2F4D',
  inactive: '#64748B',
  shadow: '#000000',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
} as const;

export const typography = {
  hero: { fontSize: 28, fontWeight: '800' as const, letterSpacing: -0.5 },
  h1: { fontSize: 24, fontWeight: '700' as const, letterSpacing: -0.3 },
  h2: { fontSize: 20, fontWeight: '700' as const, letterSpacing: -0.2 },
  h3: { fontSize: 16, fontWeight: '700' as const },
  body: { fontSize: 14, fontWeight: '400' as const, lineHeight: 20 },
  bodyMedium: { fontSize: 14, fontWeight: '600' as const, lineHeight: 20 },
  caption: { fontSize: 12, fontWeight: '500' as const, lineHeight: 16 },
  micro: { fontSize: 11, fontWeight: '600' as const, letterSpacing: 0.4 },
};

