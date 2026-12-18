import { m } from '../../paraglide/messages.js';
import { getLocale, setLocale, type Locale } from '../../paraglide/runtime.js';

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

/**
 * Switches the German defaults of index.html to `locale`: page language, app name and manifest.
 * There is one manifest file per locale, because Kodi serves only static files.
 */
export function localizeDocument(document: Document, locale: Locale): void {
  const appName = m.app_name({}, { locale });
  document.documentElement.lang = locale;
  document.title = appName;
  document
    .querySelector('meta[name="apple-mobile-web-app-title"]')
    ?.setAttribute('content', appName);
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  // Relative to the current manifest, so the path still works under Kodi's addon prefix.
  if (manifest) manifest.href = new URL(`manifest.${locale}.webmanifest`, manifest.href).href;
}

export function trackCount(count: number): string {
  return count === 1 ? m.album_track_count_one() : m.album_track_count_other({ count });
}
