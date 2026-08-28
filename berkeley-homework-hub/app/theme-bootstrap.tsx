'use client';

import { useEffect } from 'react';
import { applyTheme, readTheme, subscribeTheme } from './theme-preference';

export default function ThemeBootstrap() {
  useEffect(() => {
    applyTheme();
    const unsubscribe = subscribeTheme(() => applyTheme());
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => { if (readTheme() === 'system') applyTheme('system'); };
    media.addEventListener?.('change', onChange);
    return () => { unsubscribe(); media.removeEventListener?.('change', onChange); };
  }, []);
  return null;
}
