import { beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  currentLanguageChoice,
  getLocale,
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
