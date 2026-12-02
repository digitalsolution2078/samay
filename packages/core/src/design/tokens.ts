/**
 * SAMAY design tokens.
 *
 * Brand colours are taken from the official Digital Solution Pvt. Ltd. website design system
 * (digitalsolutionnepal.com CSS custom properties, retrieved 2026-12-02):
 *   --brand #5B2CA0 / #55239A, --brand-dark #45217C / #3F1675, --brand-light #7C42CC,
 *   --brand-soft #F4EFFB / #F2EBFC, --brand-soft-border #E3D7F4, accent #F97316 (hover #EA580C), ink #1E1338.
 * Intermediate tints (100, 300) are interpolated for UI states. Change colours here only.
 */
export const BRAND_IS_PROVISIONAL = false;

export const palette = {
  brand: {
    50: '#F4EFFB',
    100: '#EBE1F8',
    200: '#E3D7F4',
    300: '#A784DE',
    400: '#7C42CC',
    500: '#5B2CA0', // primary
    600: '#55239A',
    700: '#45217C',
    800: '#3F1675',
    900: '#1E1338',
  },
  /** Accent (official orange). */
  accent: { 400: '#FB923C', 500: '#F97316', 600: '#EA580C' },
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
  primary: palette.brand[300],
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
