/**
 * SAMAY design tokens.
 *
 * ⚠️ PROVISIONAL BRAND COLORS. The official Digital Solution Pvt. Ltd. palette could not be
 * retrieved (digitalsolutionnepal.com was unreachable from the build environment). The `brand`
 * values below are neutral placeholders chosen for accessibility (WCAG AA on white/dark), NOT
 * the official brand. Replace `brand.*` with the official values; every surface derives from them.
 */
export const BRAND_IS_PROVISIONAL = true;

export const palette = {
  brand: {
    50: '#EEF4FF',
    100: '#D9E6FF',
    200: '#B3CCFF',
    300: '#7FA8F5',
    400: '#4C82E6',
    500: '#2563CF', // primary (provisional)
    600: '#1B4FAD',
    700: '#163F8A',
    800: '#12316B',
    900: '#0D234D',
  },
  /** Accent for the SAMAY clock-hand mark (provisional). */
  accent: { 400: '#F2A33A', 500: '#E08A12', 600: '#B86F0B' },
  neutral: {
    0: '#FFFFFF',
    50: '#F7F8FA',
    100: '#EEF0F3',
    200: '#DDE1E7',
    300: '#C3C9D2',
    400: '#9AA3B0',
    500: '#6B7482',
    600: '#4D5562',
    700: '#363C46',
    800: '#22262D',
    900: '#14171B',
    950: '#0B0D10',
  },
  success: { 50: '#E9F7EF', 500: '#1E9E5A', 700: '#14703F' },
  warning: { 50: '#FFF6E5', 500: '#C98500', 700: '#8F5E00' },
  danger: { 50: '#FDECEC', 500: '#D23B3B', 700: '#9C2525' },
  info: { 50: '#EAF4FB', 500: '#2B88C8', 700: '#1D5F8C' },
} as const;

export interface ThemeColors {
  background: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  primaryText: string;
  accent: string;
  success: string;
  successBg: string;
  warning: string;
  warningBg: string;
  danger: string;
  dangerBg: string;
  info: string;
  infoBg: string;
}

export const lightTheme: ThemeColors = {
  background: palette.neutral[50],
  surface: palette.neutral[0],
  surfaceAlt: palette.neutral[100],
  border: palette.neutral[200],
  text: palette.neutral[900],
  textMuted: palette.neutral[600],
  primary: palette.brand[500],
  primaryText: palette.neutral[0],
  accent: palette.accent[500],
  success: palette.success[700],
  successBg: palette.success[50],
  warning: palette.warning[700],
  warningBg: palette.warning[50],
  danger: palette.danger[700],
  dangerBg: palette.danger[50],
  info: palette.info[700],
  infoBg: palette.info[50],
};

export const darkTheme: ThemeColors = {
  background: palette.neutral[950],
  surface: palette.neutral[900],
  surfaceAlt: palette.neutral[800],
  border: palette.neutral[700],
  text: palette.neutral[50],
  textMuted: palette.neutral[400],
  primary: palette.brand[400],
  primaryText: palette.neutral[950],
  accent: palette.accent[400],
  success: '#4CC587',
  successBg: '#0F2A1C',
  warning: '#F0B444',
  warningBg: '#2E2310',
  danger: '#F07373',
  dangerBg: '#321515',
  info: '#6BB4E6',
  infoBg: '#10263A',
};

export const spacing = { 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 } as const;
export const radius = { sm: 6, md: 10, lg: 14, xl: 20, full: 9999 } as const;
export const fontSize = { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, '2xl': 28, '3xl': 36, clock: 48 } as const;
/** Noto Sans + Noto Sans Devanagari render Nepali Unicode reliably on Android, iOS and web. */
export const fontFamily = {
  sans: "'Inter', 'Noto Sans', 'Noto Sans Devanagari', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  devanagari: "'Noto Sans Devanagari', 'Mukta', sans-serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
} as const;

/** Minimum touch target (Android 48dp / iOS 44pt). */
export const minTouchTarget = 48;

/** CSS custom properties for web. */
export function themeToCssVars(theme: ThemeColors): string {
  return Object.entries(theme)
    .map(([k, v]) => `--color-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}: ${v};`)
    .join('\n');
}
