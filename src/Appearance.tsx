import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

type Preference = 'system' | 'light' | 'dark';
type Theme = 'light' | 'dark';
const key = 'luojia:appearance';
const saved = (): Preference => { try { const value = localStorage.getItem(key); return value === 'light' || value === 'dark' ? value : 'system'; } catch { return 'system'; } };
const systemTheme = (): Theme => window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
function apply(preference: Preference, system: Theme) { const theme = preference === 'system' ? system : preference; document.documentElement.dataset.theme = theme; document.documentElement.style.colorScheme = theme; return theme; }
// Apply before rendering the application; no route or form is remounted.
export function initializeAppearance() { apply(saved(), systemTheme()); }
const Context = createContext<{ preference: Preference; resolved: Theme; change: (value: Preference) => void } | null>(null);
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<Preference>(saved), [system, setSystem] = useState<Theme>(systemTheme);
  const resolved = preference === 'system' ? system : preference;
  useEffect(() => { const media = window.matchMedia('(prefers-color-scheme: dark)'); const listener = () => setSystem(media.matches ? 'dark' : 'light'); media.addEventListener('change', listener); listener(); return () => media.removeEventListener('change', listener); }, []);
  useEffect(() => { apply(preference, system); }, [preference, system]);
  function change(value: Preference) { apply(value, system); setPreference(value); try { localStorage.setItem(key, value); } catch {} }
  return <Context.Provider value={{ preference, resolved, change }}>{children}</Context.Provider>;
}
export function useAppearance() { const value = useContext(Context); if (!value) throw Error('AppearanceProvider is required'); return value; }
export function AppearancePicker() {
  const { preference, change } = useAppearance();
  return <label className="appearance-picker"><span className="visually-hidden">外观</span><select aria-label="外观" value={preference} onChange={event => change(event.target.value as Preference)}><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label>;
}
