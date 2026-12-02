import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "./AuthContext";

export type ThemeMode = "light" | "dark" | "custom";
export type AccentPalette = "teal" | "coral" | "amber";

interface ThemeContextValue {
  mode: ThemeMode;
  accent: AccentPalette;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
  setAccent: (accent: AccentPalette) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
function storageKey(userId: string | undefined): string {
  return userId ? `cognify-theme:${userId}` : "cognify-theme:guest";
}

function readPreference(key: string): { mode: ThemeMode; accent: AccentPalette } {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "null") as Partial<{ mode: ThemeMode; accent: AccentPalette }> | null;
    return {
      mode: parsed?.mode === "dark" || parsed?.mode === "custom" ? parsed.mode : "light",
      accent: parsed?.accent === "coral" || parsed?.accent === "amber" ? parsed.accent : "teal",
    };
  } catch {
    return { mode: "light", accent: "teal" };
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { profile, ready } = useAuth();
  const key = storageKey(profile?.id);
  const [preference, setPreference] = useState(() => readPreference(key));
  const [loadedKey, setLoadedKey] = useState(key);

  useEffect(() => {
    if (!ready) return;
    setPreference(readPreference(key));
    setLoadedKey(key);
  }, [key, ready]);

  useEffect(() => {
    document.documentElement.dataset.theme = preference.mode;
    document.documentElement.dataset.accent = preference.accent;
    if (ready && loadedKey === key) localStorage.setItem(key, JSON.stringify(preference));
  }, [preference, key, loadedKey, ready]);

  const setMode = useCallback((mode: ThemeMode) => {
    setPreference((current) => ({ ...current, mode }));
  }, []);

  const toggleMode = useCallback(() => {
    setPreference((current) => ({ ...current, mode: current.mode === "dark" ? "light" : "dark" }));
  }, []);

  const setAccent = useCallback((accent: AccentPalette) => {
    setPreference((current) => ({ ...current, accent }));
  }, []);

  const value = useMemo(() => ({ ...preference, setMode, toggleMode, setAccent }), [preference, setMode, toggleMode, setAccent]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside ThemeProvider");
  return context;
}
