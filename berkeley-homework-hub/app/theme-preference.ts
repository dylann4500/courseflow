'use client';

export type ThemePreference = 'light' | 'dark' | 'system';
const KEY = 'courseflow-theme';
const EVENT = 'courseflow-theme-change';
let fallbackTheme: ThemePreference = 'system';
export const serverTheme = (): ThemePreference => 'system';
export function readTheme(): ThemePreference {
  try { const value = window.localStorage.getItem(KEY); return value === 'light' || value === 'dark' ? value : 'system'; }
  catch { return fallbackTheme; }
}
export function applyTheme(preference = readTheme()) {
  document.documentElement.dataset.theme = preference === 'dark' || (preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
}
export function subscribeTheme(listener: () => void) {
  window.addEventListener('storage', listener);
  window.addEventListener(EVENT, listener);
  return () => { window.removeEventListener('storage', listener); window.removeEventListener(EVENT, listener); };
}
export function saveTheme(preference: ThemePreference) {
  fallbackTheme = preference;
  try { window.localStorage.setItem(KEY, preference); } catch { /* Appearance still changes when browser storage is disabled. */ }
  applyTheme(preference);
  window.dispatchEvent(new Event(EVENT));
}
