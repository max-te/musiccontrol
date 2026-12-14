import { describe, expect, it } from 'vitest';
import type { KodiSong } from '../../../src/lib/kodi/api/types';
import { mapHelperEntries, toDetail } from '../../../src/lib/playlists/mappers';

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
      key: '1:/x/weg.mp3',
      file: '/x/weg.mp3',
      label: 'weg.mp3',
    });
  });

  it('gives duplicate songs distinct keys', () => {
    const entry = { file: '/m/a.mp3', song: song(3) };
    expect(mapHelperEntries([entry, entry]).map((e) => e.key)).toEqual([
      '0:/m/a.mp3',
      '1:/m/a.mp3',
    ]);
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
