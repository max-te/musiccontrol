import { describe, expect, it } from 'vite-plus/test';
import type { HelperEntry, KodiSong } from '../../../src/lib/kodi/api/types';
import {
  detailOf,
  fillAt,
  fillEntries,
  mapHelperEntries,
  pendingEntries,
  toDetail,
  withKnown,
  withLibrary,
} from '../../../src/lib/playlists/mappers';

function song(songid: number, duration = 60): KodiSong {
  return {
    songid,
    label: 'Titel',
    title: 'Titel',
    displayartist: 'ABBA',
    albumid: 7,
    album: 'Arrival',
    track: 1,
    disc: 1,
    duration,
    thumbnail: '',
  };
}

describe('mapHelperEntries', () => {
  it('maps songs and missing files', () => {
    const [found, missing] = mapHelperEntries([
      { file: '/m/a.mp3', song: song(3) },
      { file: '/x/weg.mp3', song: null },
    ]);
    expect(found).toMatchObject({ kind: 'track', file: '/m/a.mp3', track: { id: 'k:3' } });
    expect(missing).toEqual({
      kind: 'missing',
      key: '/x/weg.mp3#0',
      file: '/x/weg.mp3',
      label: 'weg.mp3',
    });
  });

  it('gives duplicate songs distinct keys', () => {
    const entry = { file: '/m/a.mp3', song: song(3) };
    expect(mapHelperEntries([entry, entry]).map((e) => e.key)).toEqual([
      '/m/a.mp3#0',
      '/m/a.mp3#1',
    ]);
  });

  it('keeps every key when an entry moves', () => {
    const a = { file: '/m/a.mp3', song: song(1) };
    const b = { file: '/m/b.mp3', song: song(2) };
    const c = { file: '/x/weg.mp3', song: null };
    const keys = (entries: HelperEntry[]) =>
      new Map(mapHelperEntries(entries).map((entry) => [entry.file, entry.key]));
    expect(keys([c, a, b])).toEqual(keys([a, b, c]));
  });
});

describe('toDetail', () => {
  it('sums only available tracks', () => {
    const detail = toDetail('Oma', [
      { file: '/m/a.mp3', song: song(1) },
      { file: '/m/gone.mp3', song: null },
      { file: '/m/b.mp3', song: song(2) },
    ]);
    expect(detail.name).toBe('Oma');
    expect(detail.entries).toHaveLength(3);
    expect(detail.tracks).toHaveLength(2);
    expect(detail.totalDuration).toBe(120);
  });
});

describe('pendingEntries', () => {
  it('keys every path like a read would and labels it by its base name', () => {
    const entries = pendingEntries(['/m/a.mp3', '/m/b.mp3', '/m/a.mp3']);
    expect(entries.map((e) => e.kind)).toEqual(['pending', 'pending', 'pending']);
    expect(entries.map((e) => e.key)).toEqual(['/m/a.mp3#0', '/m/b.mp3#0', '/m/a.mp3#1']);
    expect(entries[1]).toEqual({
      kind: 'pending',
      key: '/m/b.mp3#0',
      file: '/m/b.mp3',
      label: 'b.mp3',
    });
  });
});

describe('fillEntries', () => {
  const pending = pendingEntries(['/m/a.mp3', '/m/b.mp3', '/m/a.mp3']);

  it('fills a batch at its offset and keeps the keys', () => {
    const filled = fillEntries(pending, 1, [
      { file: '/m/b.mp3', song: song(2) },
      { file: '/m/a.mp3', song: song(1) },
    ]);
    expect(filled.map((e) => e.kind)).toEqual(['pending', 'track', 'track']);
    expect(filled.map((e) => e.key)).toEqual(['/m/a.mp3#0', '/m/b.mp3#0', '/m/a.mp3#1']);
  });

  it('fills a file outside the library as missing', () => {
    const filled = fillEntries(pending, 0, [{ file: '/m/a.mp3', song: null }]);
    expect(filled[0]).toEqual({
      kind: 'missing',
      key: '/m/a.mp3#0',
      file: '/m/a.mp3',
      label: 'a.mp3',
    });
  });
});

describe('fillAt', () => {
  it('fills scattered positions in batch order and keeps the keys', () => {
    const pending = pendingEntries(['/m/a.mp3', '/m/b.mp3', '/m/c.mp3']);
    const filled = fillAt(
      pending,
      [2, 0],
      [
        { file: '/m/c.mp3', song: song(3) },
        { file: '/m/a.mp3', song: null },
      ],
    );
    expect(filled.map((e) => e.kind)).toEqual(['missing', 'pending', 'track']);
    expect(filled.map((e) => e.key)).toEqual(pending.map((e) => e.key));
  });
});

describe('withLibrary', () => {
  it('fills pending entries whose file the library knows and keeps their keys', () => {
    const [track] = mapHelperEntries([{ file: '/m/a.mp3', song: song(1) }]);
    if (track?.kind !== 'track') throw new Error('expected a track');
    const filled = withLibrary(
      pendingEntries(['/m/b.mp3', '/m/a.mp3', '/m/a.mp3']),
      new Map([['/m/a.mp3', track.track]]),
    );
    expect(filled.map((e) => e.kind)).toEqual(['pending', 'track', 'track']);
    expect(filled.map((e) => e.key)).toEqual(['/m/b.mp3#0', '/m/a.mp3#0', '/m/a.mp3#1']);
  });
});

describe('detailOf', () => {
  it('counts only filled tracks', () => {
    const entries = fillEntries(pendingEntries(['/m/a.mp3', '/m/b.mp3']), 0, [
      { file: '/m/a.mp3', song: song(1, 90) },
    ]);
    const detail = detailOf('P', entries);
    expect(detail.entries).toBe(entries);
    expect(detail.tracks.map((t) => t.duration)).toEqual([90]);
    expect(detail.totalDuration).toBe(90);
  });
});

describe('withKnown', () => {
  it('fills pending entries from a previous read, matched by file', () => {
    const previous = mapHelperEntries([
      { file: '/m/a.mp3', song: song(1) },
      { file: '/m/c.mp3', song: null },
    ]);
    const filled = withKnown(
      pendingEntries(['/m/a.mp3', '/m/b.mp3', '/m/a.mp3', '/m/c.mp3']),
      previous,
    );
    expect(filled.map((e) => e.kind)).toEqual(['track', 'pending', 'track', 'missing']);
    expect(filled.map((e) => e.key)).toEqual([
      '/m/a.mp3#0',
      '/m/b.mp3#0',
      '/m/a.mp3#1',
      '/m/c.mp3#0',
    ]);
  });
});
