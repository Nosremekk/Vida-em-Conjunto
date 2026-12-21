import React, { createContext, useContext } from 'react';

import { COLORS, ColorPalette } from './tokens';

interface ThemeContextValue {
  colors: ColorPalette;
}

const FIXED_THEME: ThemeContextValue = {
  colors: COLORS,
};

const ThemeContext = createContext<ThemeContextValue>(FIXED_THEME);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return <ThemeContext.Provider value={FIXED_THEME}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
