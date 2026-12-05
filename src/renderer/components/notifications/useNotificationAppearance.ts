import { useEffect, useState } from 'react';
import { APPEARANCE_KEY, loadAppearance, TEXT_FONTS } from '../../app/appearance';

/** Reminders share theme and type preferences without loading chat data or user scripts. */
export function useNotificationAppearance() {
  const [appearance, setAppearance] = useState(loadAppearance);
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const systemChanged = () => setSystemDark(media.matches);
    const stored = (event: StorageEvent) => { if (event.key === APPEARANCE_KEY || event.key === null) setAppearance(loadAppearance()); };
    media.addEventListener('change', systemChanged);
    window.addEventListener('storage', stored);
    return () => { media.removeEventListener('change', systemChanged); window.removeEventListener('storage', stored); };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = appearance.mode === 'system' ? systemDark ? 'dark' : 'light' : appearance.mode;
    root.dataset.colorTheme = appearance.theme;
    root.style.setProperty('--ui-font-scale', String(appearance.uiSize / 14));
    root.style.setProperty('--app-font-family', TEXT_FONTS[appearance.font].family);
  }, [appearance, systemDark]);
}
