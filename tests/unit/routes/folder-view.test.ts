import { describe, expect, it } from 'vitest';
import type { TagReport } from '../../../src/lib/files/tag-inspector.svelte';
import type { FolderFile } from '../../../src/lib/files/types';
import {
  AUTO_INSPECT_LIMIT,
  fileSubtitle,
  playableItemOfFile,
  unscannedCount,
  type DiagnosticLabels,
} from '../../../src/routes/folder-view';

const labels: DiagnosticLabels = {
  noTags: 'No tags',
  missingTitle: 'Missing title',
  truncatedNoTitle: 'Title not found (header truncated)',
  unreadable: 'Could not read file',
  unsupported: 'Unsupported format',
  hasTags: 'Has tags (rescan library?)',
};

function makeReport(overrides: Partial<TagReport> = {}): TagReport {
  return {
    file: '/music/Rock/01.flac',
    status: 'ok',
    container: 'flac',
    tagFormats: ['vorbis'],
    tags: {
      title: null,
      artist: null,
      albumArtist: null,
      album: null,
      track: null,
      disc: null,
      year: null,
      genre: null,
    },
    presentKeys: [],
    issues: [],
    truncated: false,
    hasArtwork: false,
    ...overrides,
  };
}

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
    expect(fileSubtitle(makeFile(), 'Not in library')).toBe('Not in library');
    expect(
      fileSubtitle(makeFile({ tagArtist: 'Demo Band', tagTitle: 'Rough Mix' }), 'Not in library'),
    ).toBe('Not in library · Demo Band — Rough Mix');
  });

  it('formats tag diagnostic subtitles according to priority order', () => {
    expect(AUTO_INSPECT_LIMIT).toBe(25);

    expect(
      fileSubtitle(makeFile(), 'Not in library', makeReport({ issues: ['no_tags'] }), labels),
    ).toBe('Not in library · No tags');

    expect(
      fileSubtitle(
        makeFile(),
        'Not in library',
        makeReport({
          issues: ['missing_title'],
          tags: {
            title: null,
            artist: 'Chip',
            albumArtist: null,
            album: 'Retro',
            track: null,
            disc: null,
            year: null,
            genre: null,
          },
        }),
        labels,
      ),
    ).toBe('Not in library · Missing title · Chip — Retro');

    expect(
      fileSubtitle(makeFile(), 'Not in library', makeReport({ issues: ['missing_title'] }), labels),
    ).toBe('Not in library · Missing title');

    expect(
      fileSubtitle(
        makeFile(),
        'Not in library',
        makeReport({ truncated: true, issues: ['missing_title'] }),
        labels,
      ),
    ).toBe('Not in library · Title not found (header truncated)');

    expect(
      fileSubtitle(
        makeFile(),
        'Not in library',
        makeReport({ status: 'unreadable', issues: ['unreadable'] }),
        labels,
      ),
    ).toBe('Not in library · Could not read file');

    expect(
      fileSubtitle(
        makeFile(),
        'Not in library',
        makeReport({ status: 'unsupported', issues: ['unsupported_format'] }),
        labels,
      ),
    ).toBe('Not in library · Unsupported format');

    expect(
      fileSubtitle(
        makeFile(),
        'Not in library',
        makeReport({ status: 'error', issues: ['read_error'] }),
        labels,
      ),
    ).toBe('Not in library · Could not read file');

    expect(
      fileSubtitle(
        makeFile(),
        'Not in library',
        makeReport({
          status: 'ok',
          tags: {
            title: 'Song',
            artist: 'Artist',
            albumArtist: null,
            album: 'Album',
            track: null,
            disc: null,
            year: null,
            genre: null,
          },
        }),
        labels,
      ),
    ).toBe('Not in library · Has tags (rescan library?)');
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
