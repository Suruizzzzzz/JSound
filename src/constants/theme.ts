import { Platform } from 'react-native';
import { THEME_FLAVORS, ThemeFlavorId, getThemeFlavorPalette } from './themes';

export interface ThemeColors {
  background: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  primary: string;
  onPrimary: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  error: string;
}

/**
 * Builds a ThemeColors object from a flavor palette and mode.
 * For 'default' flavor, returns the exact original colors.
 */
function buildThemeColors(flavorId: ThemeFlavorId, mode: 'dark' | 'light'): ThemeColors {
  const palette = getThemeFlavorPalette(flavorId, mode);

  if (flavorId === 'default') {
    // Return exact original colors for 'default' flavor
    if (mode === 'dark') {
      return {
        background: '#141414',
        surface: '#1E1E1E',
        surfaceElevated: '#262626',
        border: '#2E2E2E',
        primary: '#F4F4F2',
        onPrimary: '#141414',
        textPrimary: '#F4F4F2',
        textSecondary: '#9A9A9A',
        textMuted: '#666666',
        error: '#E5484D',
      };
    } else {
      return {
        background: '#F7F7F5',
        surface: '#FFFFFF',
        surfaceElevated: '#EFEFED',
        border: '#E2E2DF',
        primary: '#1C1C1C',
        onPrimary: '#F7F7F5',
        textPrimary: '#1C1C1C',
        textSecondary: '#686865',
        textMuted: '#9E9E9A',
        error: '#E5484D',
      };
    }
  }

  // For non-default flavors, derive the full ThemeColors from the palette
  const isDark = mode === 'dark';
  const surfaceElevated = isDark
    ? adjustColor(palette.surface, 15)  // lighter surface for elevated
    : adjustColor(palette.surface, -10); // darker surface for elevated
  const border = isDark
    ? adjustColor(palette.surface, 25)
    : adjustColor(palette.surface, -15);
  const textSecondary = adjustColor(palette.text, isDark ? -30 : 25);

  return {
    background: palette.bg,
    surface: palette.surface,
    surfaceElevated,
    border,
    primary: palette.accent,
    onPrimary: palette.accentText,
    textPrimary: palette.text,
    textSecondary,
    textMuted: palette.muted,
    error: '#E5484D',
  };
}

/**
 * Adjusts a hex color by a percentage (positive = lighter, negative = darker)
 */
function adjustColor(hex: string, percent: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  const factor = 1 + percent / 100;
  const newR = Math.round(Math.min(255, Math.max(0, r * factor)));
  const newG = Math.round(Math.min(255, Math.max(0, g * factor)));
  const newB = Math.round(Math.min(255, Math.max(0, b * factor)));

  return `#${newR.toString(16).padStart(2, '0')}${newG.toString(16).padStart(2, '0')}${newB.toString(16).padStart(2, '0')}`;
}

// Pre-computed themes for 'default' flavor (original behavior)
export const SoftDarkTheme: ThemeColors = buildThemeColors('default', 'dark');
export const SoftLightTheme: ThemeColors = buildThemeColors('default', 'light');

export const Themes = {
  dark: SoftDarkTheme,
  light: SoftLightTheme,
} as const;

export const Colors = Themes;

export type ThemeMode = 'dark' | 'light';
export type ThemeColor = keyof ThemeColors;
export type { ThemeFlavorId };

/**
 * Get the ThemeColors for a given flavor and mode.
 * This is the main function to use for the 2-axis theme system.
 */
export function getThemeColors(flavorId: ThemeFlavorId, mode: ThemeMode): ThemeColors {
  return buildThemeColors(flavorId, mode);
}

/**
 * Get the watermark color for the cat logo (monochrome across all flavors).
 * White in dark mode, soft-black (#141416) in light mode.
 */
export function getWatermarkColor(mode: ThemeMode): string {
  return mode === 'dark' ? '#FFFFFF' : '#141416';
}

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display, sans-serif)',
    serif: 'var(--font-serif, serif)',
    rounded: 'var(--font-rounded, sans-serif)',
    mono: 'var(--font-mono, monospace)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 70 }) ?? 60;
export const MaxContentWidth = 800;