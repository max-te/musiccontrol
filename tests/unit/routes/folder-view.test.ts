import { describe, expect, it } from 'vitest';
import type { FolderFile } from '../../../src/lib/files/types';
import { fileSubtitle, playableItemOfFile, unscannedCount } from '../../../src/routes/folder-view';

function makeFile(overrides: Partial<FolderFile> = {}): FolderFile {
  return {
    path: '/music/Rock/01.flac',
    filename: '01.flac',
    duration: 180,
    tagTitle: '',
    tagArtist: '',
    tagAlbum: '',
    track: null,
    songId: null,
    albumId: null,
    artists: [],
    ...overrides,
  };
}

describe('playableItemOfFile', () => {
  it('uses songid for library files and file path for unscanned files', () => {
    expect(playableItemOfFile(makeFile({ songId: 42 }))).toEqual({ songid: 42 });
    expect(playableItemOfFile(makeFile({ path: '/music/new.flac', songId: null }))).toEqual({
      file: '/music/new.flac',
    });
  });
});

describe('fileSubtitle', () => {
  it('formats library files with artist and title or album', () => {
    expect(
      fileSubtitle(
        makeFile({ songId: 1, tagArtist: 'ABBA', tagTitle: 'Waterloo', tagAlbum: 'Waterloo' }),
        'Nicht in der Bibliothek',
      ),
    ).toBe('ABBA — Waterloo');
    expect(
      fileSubtitle(
        makeFile({ songId: 1, tagArtist: 'ABBA', tagTitle: '', tagAlbum: 'Arrival' }),
        'Nicht in der Bibliothek',
      ),
    ).toBe('ABBA — Arrival');
  });

  it('labels unscanned files and appends any header tags', () => {
    expect(fileSubtitle(makeFile(), 'Nicht in der Bibliothek')).toBe('Nicht in der Bibliothek');
    expect(
      fileSubtitle(
        makeFile({ tagArtist: 'Demo Band', tagTitle: 'Rough Mix' }),
        'Nicht in der Bibliothek',
      ),
    ).toBe('Nicht in der Bibliothek · Demo Band — Rough Mix');
  });
});

describe('unscannedCount', () => {
  it('counts only files with songId null', () => {
    expect(
      unscannedCount([
        makeFile({ songId: 1 }),
        makeFile({ songId: null }),
        makeFile({ songId: null, path: '/music/02.flac' }),
      ]),
    ).toBe(2);
  });
});
