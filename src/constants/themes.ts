export interface ThemeFlavorPalette {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
}

export interface ThemeFlavor {
  id: string;
  label: string;
  dark: ThemeFlavorPalette;
  light: ThemeFlavorPalette;
}

export const THEME_FLAVORS: readonly ThemeFlavor[] = [
  {
    id: 'default',
    label: 'Default',
    dark: {
      bg: '#141414',
      surface: '#1E1E1E',
      text: '#F4F4F2',
      muted: '#666666',
      accent: '#F4F4F2',
      accentText: '#141414',
    },
    light: {
      bg: '#F7F7F5',
      surface: '#FFFFFF',
      text: '#1C1C1C',
      muted: '#9E9E9A',
      accent: '#1C1C1C',
      accentText: '#F7F7F5',
    },
  },
  {
    id: 'emerald',
    label: 'Emerald',
    dark: {
      bg: '#050A07',
      surface: '#0D1711',
      text: '#FFFFFF',
      muted: '#86998E',
      accent: '#10B981',
      accentText: '#FFFFFF',
    },
    light: {
      bg: '#ECFDF5',
      surface: '#D1FAE5',
      text: '#064E3B',
      muted: '#047857',
      accent: '#059669',
      accentText: '#FFFFFF',
    },
  },
  {
    id: 'ocean',
    label: 'Ocean',
    dark: {
      bg: '#060B14',
      surface: '#0F1829',
      text: '#FFFFFF',
      muted: '#8494B0',
      accent: '#3B82F6',
      accentText: '#FFFFFF',
    },
    light: {
      bg: '#EFF6FF',
      surface: '#DBEAFE',
      text: '#1E3A8A',
      muted: '#1D4ED8',
      accent: '#2563EB',
      accentText: '#FFFFFF',
    },
  },
  {
    id: 'rose',
    label: 'Rose',
    dark: {
      bg: '#12060B',
      surface: '#210C15',
      text: '#FFFFFF',
      muted: '#B08496',
      accent: '#F43F5E',
      accentText: '#FFFFFF',
    },
    light: {
      bg: '#FFF1F2',
      surface: '#FFE4E6',
      text: '#881337',
      muted: '#BE123C',
      accent: '#E11D48',
      accentText: '#FFFFFF',
    },
  },
  {
    id: 'violet',
    label: 'Violet',
    dark: {
      bg: '#0B0714',
      surface: '#160E26',
      text: '#FFFFFF',
      muted: '#998CB5',
      accent: '#8B5CF6',
      accentText: '#FFFFFF',
    },
    light: {
      bg: '#F5F3FF',
      surface: '#EDE9FE',
      text: '#4C1D95',
      muted: '#6D28D9',
      accent: '#7C3AED',
      accentText: '#FFFFFF',
    },
  },
  {
    id: 'amber',
    label: 'Amber',
    dark: {
      bg: '#120C05',
      surface: '#21160A',
      text: '#FFFFFF',
      muted: '#AD9882',
      accent: '#F59E0B',
      accentText: '#0A0A0A',
    },
    light: {
      bg: '#FFFBEB',
      surface: '#FEF3C7',
      text: '#78350F',
      muted: '#B45309',
      accent: '#D97706',
      accentText: '#FFFFFF',
    },
  },
] as const;

export type ThemeFlavorId = (typeof THEME_FLAVORS)[number]['id'];

export function getThemeFlavorById(id: string): ThemeFlavor | undefined {
  return THEME_FLAVORS.find((f) => f.id === id);
}

export function getThemeFlavorPalette(flavorId: string, mode: 'dark' | 'light'): ThemeFlavorPalette {
  const flavor = getThemeFlavorById(flavorId);
  if (!flavor) {
    // Fallback to default
    return THEME_FLAVORS[0][mode];
  }
  return flavor[mode];
}