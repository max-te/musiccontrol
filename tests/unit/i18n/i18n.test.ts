import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  currentLanguageChoice,
  getLocale,
  localizeDocument,
  LOCALE_STORAGE_KEY,
  m,
  trackCount,
} from '../../../src/lib/i18n';

describe('i18n', () => {
  beforeEach(() => localStorage.setItem(LOCALE_STORAGE_KEY, 'de'));

  it('renders German messages by default in tests', () => {
    expect(getLocale()).toBe('de');
    expect(m.album_play()).toBe('Abspielen');
    expect(m.album_disc({ number: 2 })).toBe('CD 2');
  });

  it('pluralizes track counts', () => {
    expect(trackCount(1)).toBe('1 Titel');
    expect(trackCount(12)).toBe('12 Titel');
  });

  it('reports the stored language choice', () => {
    expect(currentLanguageChoice(localStorage)).toBe('de');
    localStorage.setItem(LOCALE_STORAGE_KEY, 'en');
    expect(currentLanguageChoice(localStorage)).toBe('en');
    localStorage.removeItem(LOCALE_STORAGE_KEY);
    expect(currentLanguageChoice(localStorage)).toBe('auto');
  });
});

describe('localizeDocument', () => {
  beforeEach(() => {
    document.documentElement.lang = 'de';
    document.title = 'Musik';
    document.head.innerHTML = `
      <meta name="apple-mobile-web-app-title" content="Musik" />
      <link rel="manifest" href="/addon/manifest.de.webmanifest" />`;
  });

  it('names the app and the page language in English', () => {
    localizeDocument(document, 'en');

    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('Music');
    const homeScreenTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    expect(homeScreenTitle).toHaveAttribute('content', 'Music');
    const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!;
    expect(new URL(manifest.href).pathname).toBe('/addon/manifest.en.webmanifest');
  });
});

describe('web app manifests', () => {
  const read = (locale: string) =>
    JSON.parse(readFileSync(`public/manifest.${locale}.webmanifest`, 'utf8')) as Record<
      string,
      unknown
    >;

  it.each(['de', 'en'] as const)('names the app in %s', (locale) => {
    const manifest = read(locale);
    expect(manifest.lang).toBe(locale);
    expect(manifest.name).toBe(m.app_name({}, { locale }));
    expect(manifest.short_name).toBe(m.app_name({}, { locale }));
  });

  it('differ only in name and language', () => {
    const localized = new Set(['lang', 'name', 'short_name']);
    const shared = (manifest: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(manifest).filter(([key]) => !localized.has(key)));
    expect(shared(read('en'))).toEqual(shared(read('de')));
  });
});
