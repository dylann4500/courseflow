'use client';

import { useEffect } from 'react';

const KEY = 'courseflow-theme';
type ThemePreference = 'light' | 'dark' | 'system';

function applyTheme(preference: ThemePreference) {
  const dark = preference === 'dark' || (preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export default function ThemeBootstrap() {
  useEffect(() => {
    const preference = (localStorage.getItem(KEY) as ThemePreference | null) ?? 'system';
    applyTheme(preference === 'light' || preference === 'dark' || preference === 'system' ? preference : 'system');
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => { if ((localStorage.getItem(KEY) ?? 'system') === 'system') applyTheme('system'); };
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);
  return null;
}
