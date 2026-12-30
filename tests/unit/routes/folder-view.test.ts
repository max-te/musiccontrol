import { describe, expect, it } from 'vitest';
import type { TagReport } from '../../../src/lib/files/tag-inspector.svelte';
import type { FolderFile } from '../../../src/lib/files/types';
import {
  AUTO_INSPECT_LIMIT,
  fileSubtitle,
  fileSubtitleTone,
  isActionableTagIssue,
  playableItemOfFile,
  unscannedCount,
  type DiagnosticLabels,
} from '../../../src/routes/folder-view';

const labels: DiagnosticLabels = {
  outsideSource: 'Outside music source',
  excludedFromScan: 'Excluded from scan (advancedsettings.xml)',
  nomedia: 'Skipped (.nomedia)',
  notInLibraryPath: 'Folder never scanned',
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

  it('prioritizes outsideSource, excluded_from_scan, and nomedia ahead of tag diagnostics', () => {
    const fullTags = {
      title: 'Hidden Track',
      artist: 'Quiet Band',
      albumArtist: null,
      album: 'Secret Album',
      track: null,
      disc: null,
      year: '2021',
      genre: 'Ambient',
    };

    expect(
      fileSubtitle(
        makeFile(),
        'Not in library',
        makeReport({ status: 'ok', issues: ['excluded_from_scan'], tags: fullTags }),
        labels,
        { outsideSource: true },
      ),
    ).toBe('Not in library · Outside music source');

    expect(
      fileSubtitle(makeFile(), 'Not in library', undefined, labels, { outsideSource: true }),
    ).toBe('Not in library · Outside music source');

    expect(
      fileSubtitle(
        makeFile(),
        'Not in library',
        makeReport({ status: 'ok', issues: ['excluded_from_scan', 'nomedia'], tags: fullTags }),
        labels,
      ),
    ).toBe('Not in library · Excluded from scan (advancedsettings.xml)');

    expect(
      fileSubtitle(
        makeFile(),
        'Not in library',
        makeReport({ status: 'unreadable', issues: ['nomedia', 'unreadable'] }),
        labels,
      ),
    ).toBe('Not in library · Skipped (.nomedia)');

    expect(
      fileSubtitle(
        makeFile({ songId: 5, tagArtist: 'Artist', tagTitle: 'Song' }),
        'Not in library',
        undefined,
        labels,
        { outsideSource: true },
      ),
    ).toBe('Artist — Song');
  });

  it('prioritizes nomedia ahead of not_in_library_path and not_in_library_path ahead of has_tags', () => {
    const file = makeFile();
    const taggedReport = makeReport({
      tags: { ...makeReport().tags, title: 'Descent', artist: 'Tim Larkin' },
      issues: ['not_in_library_path'],
    });
    expect(fileSubtitle(file, 'Not in library', taggedReport, labels)).toBe(
      'Not in library · Folder never scanned',
    );
    const nomediaReport = makeReport({
      tags: { ...makeReport().tags, title: 'Hidden' },
      issues: ['nomedia', 'not_in_library_path'],
    });
    expect(fileSubtitle(file, 'Not in library', nomediaReport, labels)).toBe(
      'Not in library · Skipped (.nomedia)',
    );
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

describe('fileSubtitleTone and isActionableTagIssue', () => {
  it('assigns muted tone to folder-level states, warning to tag issues, error to read failures', () => {
    const scanned = makeFile({ songId: 1 });
    const unscanned = makeFile();
    expect(fileSubtitleTone(scanned)).toBe('normal');
    expect(fileSubtitleTone(unscanned)).toBe('muted');
    expect(fileSubtitleTone(unscanned, undefined, { outsideSource: true })).toBe('muted');
    expect(fileSubtitleTone(unscanned, makeReport({ issues: ['not_in_library_path'] }))).toBe(
      'muted',
    );
    expect(fileSubtitleTone(unscanned, makeReport({ issues: ['nomedia'] }))).toBe('muted');
    expect(fileSubtitleTone(unscanned, makeReport({ issues: ['excluded_from_scan'] }))).toBe(
      'muted',
    );
    expect(
      fileSubtitleTone(unscanned, makeReport({ status: 'unreadable', issues: ['unreadable'] })),
    ).toBe('error');
    expect(
      fileSubtitleTone(unscanned, makeReport({ status: 'error', issues: ['read_error'] })),
    ).toBe('error');
    expect(fileSubtitleTone(unscanned, makeReport({ issues: ['missing_title'] }))).toBe('warning');
    expect(fileSubtitleTone(unscanned, makeReport({ issues: ['no_tags'] }))).toBe('warning');
    expect(
      fileSubtitleTone(
        unscanned,
        makeReport({ status: 'unsupported', issues: ['unsupported_format'] }),
      ),
    ).toBe('warning');
  });

  it('counts tag and read problems even when a folder-level exclusion is also present', () => {
    expect(
      isActionableTagIssue(
        makeReport({
          tags: { ...makeReport().tags, title: 'OK' },
          issues: ['not_in_library_path'],
        }),
      ),
    ).toBe(false);
    expect(
      isActionableTagIssue(
        makeReport({
          tags: { ...makeReport().tags, title: null },
          issues: ['not_in_library_path', 'missing_title'],
        }),
      ),
    ).toBe(true);
    expect(
      isActionableTagIssue(
        makeReport({
          status: 'unreadable',
          issues: ['nomedia', 'unreadable'],
        }),
      ),
    ).toBe(true);
    expect(
      isActionableTagIssue(
        makeReport({
          tags: { ...makeReport().tags, title: 'OK' },
          issues: [],
        }),
      ),
    ).toBe(false);
    expect(isActionableTagIssue(makeReport({ issues: ['missing_title'] }))).toBe(true);
  });

  it('uses folderReason on rows before per-file tag reports arrive', () => {
    const file = makeFile();
    expect(
      fileSubtitle(file, 'Not in library', undefined, labels, {
        folderReason: 'not_in_library_path',
      }),
    ).toBe('Not in library · Folder never scanned');
    expect(
      fileSubtitle(file, 'Not in library', undefined, labels, {
        folderReason: 'nomedia',
      }),
    ).toBe('Not in library · Skipped (.nomedia)');
    expect(fileSubtitleTone(file, undefined, { folderReason: 'not_in_library_path' })).toBe(
      'muted',
    );
  });
});
