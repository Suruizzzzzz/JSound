import { create } from 'zustand';
import { LayoutAnimation, Platform, UIManager } from 'react-native';
import { ThemeColors, ThemeMode, getThemeColors, ThemeFlavorId } from '@/constants/theme';
import { THEME_FLAVORS } from '@/constants/themes';
import { getSetting, setSetting } from '@/lib/database';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const defaultThemeMode: ThemeMode = 'dark';
const defaultThemeFlavor: ThemeFlavorId = 'default';

interface ThemeState {
  mode: ThemeMode;
  flavor: ThemeFlavorId;
  theme: ThemeColors;
  isLoaded: boolean;
  initTheme: () => Promise<void>;
  toggleTheme: () => void;
  setThemeMode: (mode: ThemeMode) => void;
  setThemeFlavor: (flavor: ThemeFlavorId) => void;
}

function buildTheme(mode: ThemeMode, flavor: ThemeFlavorId): ThemeColors {
  return getThemeColors(flavor, mode);
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: defaultThemeMode,
  flavor: defaultThemeFlavor,
  theme: buildTheme(defaultThemeMode, defaultThemeFlavor),
  isLoaded: false,

  initTheme: async () => {
    try {
      const [savedMode, savedFlavor] = await Promise.all([
        getSetting('theme_mode'),
        getSetting('theme_flavor'),
      ]);

      const mode = (savedMode === 'light' || savedMode === 'dark') ? savedMode : defaultThemeMode;
      const validFlavorIds = THEME_FLAVORS.map(f => f.id);
      const flavor = (savedFlavor && validFlavorIds.includes(savedFlavor as ThemeFlavorId))
        ? (savedFlavor as ThemeFlavorId)
        : defaultThemeFlavor;

      set({
        mode,
        flavor,
        theme: buildTheme(mode, flavor),
        isLoaded: true,
      });
      return;
    } catch (e) {
      console.warn('Failed to load saved theme:', e);
    }
    set({
      mode: defaultThemeMode,
      flavor: defaultThemeFlavor,
      theme: buildTheme(defaultThemeMode, defaultThemeFlavor),
      isLoaded: true,
    });
  },

  toggleTheme: () => {
    const currentMode = get().mode;
    const nextMode: ThemeMode = currentMode === 'dark' ? 'light' : 'dark';
    get().setThemeMode(nextMode);
  },

  setThemeMode: (mode: ThemeMode) => {
    const currentMode = get().mode;
    const currentFlavor = get().flavor;
    if (currentMode === mode) {
      return;
    }

    try {
      LayoutAnimation.configureNext(
        LayoutAnimation.create(
          180,
          LayoutAnimation.Types.easeInEaseOut,
          LayoutAnimation.Properties.opacity
        )
      );
    } catch (e) {
      console.warn('LayoutAnimation error on theme change:', e);
    }

    set({
      mode,
      theme: buildTheme(mode, currentFlavor),
    });

    setSetting('theme_mode', mode).catch((e) => {
      console.warn('Failed to persist theme mode:', e);
    });
  },

  setThemeFlavor: (flavor: ThemeFlavorId) => {
    const currentFlavor = get().flavor;
    const currentMode = get().mode;
    if (currentFlavor === flavor) {
      return;
    }

    try {
      LayoutAnimation.configureNext(
        LayoutAnimation.create(
          180,
          LayoutAnimation.Types.easeInEaseOut,
          LayoutAnimation.Properties.opacity
        )
      );
    } catch (e) {
      console.warn('LayoutAnimation error on flavor change:', e);
    }

    set({
      flavor,
      theme: buildTheme(currentMode, flavor),
    });

    setSetting('theme_flavor', flavor).catch((e) => {
      console.warn('Failed to persist theme flavor:', e);
    });
  },
}));