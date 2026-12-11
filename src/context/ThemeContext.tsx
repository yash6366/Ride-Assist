import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppPalette, darkPalette, lightPalette } from '../theme/theme';
import { UI_PREF_KEYS } from '../constants/config';
import { ThemeMode } from '../types';

interface ThemeContextValue {
  themeMode: ThemeMode;
  isDark: boolean;
  palette: AppPalette;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue>({
  themeMode: 'system',
  isDark: false,
  palette: lightPalette,
  setThemeMode: async () => undefined,
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const systemScheme = useColorScheme();
  const [themeMode, setModeState] = useState<ThemeMode>('system');

  useEffect(() => {
    AsyncStorage.getItem(UI_PREF_KEYS.THEME_MODE)
      .then((saved) => {
        if (saved === 'light' || saved === 'dark' || saved === 'system') {
          setModeState(saved);
        }
      })
      .catch(() => undefined);
  }, []);

  const setThemeMode = async (mode: ThemeMode) => {
    setModeState(mode);
    await AsyncStorage.setItem(UI_PREF_KEYS.THEME_MODE, mode).catch(() => undefined);
  };

  const isDark = themeMode === 'dark' || (themeMode === 'system' && systemScheme === 'dark');

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeMode,
      isDark,
      palette: isDark ? darkPalette : lightPalette,
      setThemeMode,
    }),
    [themeMode, isDark]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
