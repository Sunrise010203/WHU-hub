import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

type Preference = 'system' | 'light' | 'dark';
type Theme = 'light' | 'dark';
const key = 'luojia:appearance';
const motionKey = 'luojia:reduce-motion';
export const MOTION_PREFERENCE_EVENT = 'luojia:motion-preference';
const savedMotion = () => { try { return localStorage.getItem(motionKey) === 'on'; } catch { return false; } };
function applyMotion(reduced: boolean) { document.documentElement.dataset.motion = reduced ? 'reduce' : 'system'; }
const saved = (): Preference => { try { const value = localStorage.getItem(key); return value === 'light' || value === 'dark' ? value : 'system'; } catch { return 'system'; } };
const systemTheme = (): Theme => window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
function apply(preference: Preference, system: Theme) { const theme = preference === 'system' ? system : preference; document.documentElement.dataset.theme = theme; document.documentElement.style.colorScheme = theme; return theme; }
// Apply before rendering the application; no route or form is remounted.
export function initializeAppearance() { apply(saved(), systemTheme()); applyMotion(savedMotion()); }
const Context = createContext<{ preference: Preference; resolved: Theme; change: (value: Preference) => void; reduceMotion: boolean; setReduceMotion: (value: boolean) => void } | null>(null);
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<Preference>(saved), [system, setSystem] = useState<Theme>(systemTheme);
  const [reduceMotion, changeMotion] = useState(savedMotion);
  const resolved = preference === 'system' ? system : preference;
  useEffect(() => { const media = window.matchMedia('(prefers-color-scheme: dark)'); const listener = () => setSystem(media.matches ? 'dark' : 'light'); media.addEventListener('change', listener); listener(); return () => media.removeEventListener('change', listener); }, []);
  useEffect(() => { apply(preference, system); }, [preference, system]);
  function change(value: Preference) { apply(value, system); setPreference(value); try { localStorage.setItem(key, value); } catch {} }
  function setReduceMotion(value: boolean) { applyMotion(value); changeMotion(value); try { localStorage.setItem(motionKey, value ? 'on' : 'off'); } catch {} window.dispatchEvent(new Event(MOTION_PREFERENCE_EVENT)); }
  return <Context.Provider value={{ preference, resolved, change, reduceMotion, setReduceMotion }}>{children}</Context.Provider>;
}
export function useAppearance() { const value = useContext(Context); if (!value) throw Error('AppearanceProvider is required'); return value; }
export function AppearancePicker() {
  const { preference, change } = useAppearance();
  return <label className="appearance-picker"><span className="visually-hidden">外观</span><select aria-label="外观" value={preference} onChange={event => change(event.target.value as Preference)}><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label>;
}
export function MotionPreference() {
  const { reduceMotion, setReduceMotion } = useAppearance();
  return <label className="motion-preference"><input type="checkbox" checked={reduceMotion} onChange={event => setReduceMotion(event.target.checked)} /><span>减少动态效果<small>减少界面动画和折射，系统的减少动态设置仍会生效。</small></span></label>;
}
