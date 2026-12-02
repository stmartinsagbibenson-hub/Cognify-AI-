import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type ThemeMode = "light" | "dark";
export type AccentPalette = "teal" | "coral" | "amber";

interface ThemeContextValue {
  mode: ThemeMode;
  accent: AccentPalette;
  toggleMode: () => void;
  setAccent: (accent: AccentPalette) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const STORAGE_KEY = "cognify-theme-v2";

function readPreference(): { mode: ThemeMode; accent: AccentPalette } {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") as Partial<{ mode: ThemeMode; accent: AccentPalette }> | null;
    return {
      mode: parsed?.mode === "dark" ? "dark" : "light",
      accent: parsed?.accent === "coral" || parsed?.accent === "amber" ? parsed.accent : "teal",
    };
  } catch {
    return { mode: "light", accent: "teal" };
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(readPreference);

  useEffect(() => {
    document.documentElement.dataset.theme = preference.mode;
    document.documentElement.dataset.accent = preference.accent;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preference));
  }, [preference]);

  const toggleMode = useCallback(() => {
    setPreference((current) => ({ ...current, mode: current.mode === "light" ? "dark" : "light" }));
  }, []);

  const setAccent = useCallback((accent: AccentPalette) => {
    setPreference((current) => ({ ...current, accent }));
  }, []);

  const value = useMemo(() => ({ ...preference, toggleMode, setAccent }), [preference, toggleMode, setAccent]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside ThemeProvider");
  return context;
}
