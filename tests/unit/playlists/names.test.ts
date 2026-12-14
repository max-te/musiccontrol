import { describe, expect, it } from 'vite-plus/test';
import { nameFromFile, validateName } from '../../../src/lib/playlists/names';

describe('validateName', () => {
  it('refuses empty, separators and leading dots', () => {
    expect(validateName('  ', [])).toBe('empty');
    expect(validateName('a/b', [])).toBe('separator');
    expect(validateName('a\\b', [])).toBe('separator');
    expect(validateName('.x', [])).toBe('dot');
    expect(validateName(' Oma ', [])).toBeNull();
  });

  it("refuses another playlist's name in any case", () => {
    expect(validateName('oma', ['Oma'])).toBe('taken');
  });

  it('rename may change only the case', () => {
    expect(validateName('Oma', ['oma', 'Opa'], 'oma')).toBeNull();
    expect(validateName('opa', ['oma', 'Opa'], 'oma')).toBe('taken');
  });
});

describe('nameFromFile', () => {
  it('strips the folder and a case-insensitive .m3u', () => {
    expect(nameFromFile('special://profile/playlists/music/Sonntagsfrühstück.m3u')).toBe(
      'Sonntagsfrühstück',
    );
    expect(nameFromFile('special://profile/playlists/music/Nr. #1.M3U')).toBe('Nr. #1');
  });
});
