import { m } from '../../paraglide/messages.js';
import { getLocale, setLocale } from '../../paraglide/runtime.js';

export { m, getLocale };

export type LanguageChoice = 'auto' | 'de' | 'en';

/** Must match `localStorageKey` of the Paraglide plugin in vite.config.ts. */
export const LOCALE_STORAGE_KEY = 'mc.locale';

export function currentLanguageChoice(storage: Storage): LanguageChoice {
  const stored = storage.getItem(LOCALE_STORAGE_KEY);
  return stored === 'de' || stored === 'en' ? stored : 'auto';
}

/** Persist the choice and reload so every message re-renders in the new language. */
export function chooseLanguage(choice: LanguageChoice): void {
  if (choice === 'auto') {
    localStorage.removeItem(LOCALE_STORAGE_KEY);
    location.reload();
  } else {
    void setLocale(choice);
  }
}

export function trackCount(count: number): string {
  return count === 1 ? m.album_track_count_one() : m.album_track_count_other({ count });
}
