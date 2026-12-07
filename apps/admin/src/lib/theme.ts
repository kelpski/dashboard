import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark' | 'system';
const apply = (t: Theme) => {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
};
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('cc.theme') as Theme) || 'system');
  useEffect(() => {
    apply(theme);
    localStorage.setItem('cc.theme', theme);
    const m = matchMedia('(prefers-color-scheme: dark)');
    const h = () => theme === 'system' && apply('system');
    m.addEventListener('change', h);
    return () => m.removeEventListener('change', h);
  }, [theme]);
  return [theme, setTheme] as const;
}
apply((localStorage.getItem('cc.theme') as Theme) || 'system');
