import { describe, expect, it } from 'vite-plus/test';
import { kodiAlbumId, kodiTrackId } from '../../../src/lib/library/ids';
import type { Track } from '../../../src/lib/library/types';
import {
  PlaylistHelperError,
  PlaylistTimeoutError,
  PlaylistTooLargeError,
} from '../../../src/lib/playlists/errors';
import { pendingEntries } from '../../../src/lib/playlists/mappers';
import type { PlaylistEntry } from '../../../src/lib/playlists/types';
import {
  nameProblemMessage,
  playlistErrorMessage,
  playlistRows,
  trackIndexAt,
} from '../../../src/routes/playlist-view';

function track(id: number): Track {
  return {
    id: kodiTrackId(id),
    title: `Titel ${id}`,
    displayArtist: 'ABBA',
    albumId: kodiAlbumId(1),
    albumTitle: 'Arrival',
    disc: 1,
    trackNumber: id,
    duration: 90,
  };
}

const entries: PlaylistEntry[] = [
  { kind: 'track', key: '/m/a.mp3#0', file: '/m/a.mp3', track: track(1) },
  { kind: 'missing', key: '/x/weg.mp3#0', file: '/x/weg.mp3', label: 'weg.mp3' },
  { kind: 'track', key: '/m/b.mp3#0', file: '/m/b.mp3', track: track(2) },
];

describe('playlistErrorMessage', () => {
  it('names a request that is too large', () => {
    expect(playlistErrorMessage(new PlaylistTooLargeError())).toBe('Playlist ist zu groß');
  });

  it('says a playlist that is not found is gone', () => {
    expect(playlistErrorMessage(new PlaylistHelperError('not_found'))).toBe(
      'Diese Playlist gibt es nicht mehr.',
    );
  });

  it('says a name that already exists is taken', () => {
    expect(playlistErrorMessage(new PlaylistHelperError('exists'))).toBe(
      'Es gibt schon eine Playlist mit diesem Namen.',
    );
  });

  it('reports anything else as a failed save', () => {
    for (const error of [
      new PlaylistHelperError('failed'),
      new PlaylistTimeoutError(),
      new PlaylistHelperError('bad_position'),
      'weird',
    ]) {
      expect(playlistErrorMessage(error)).toBe('Playlist konnte nicht gespeichert werden');
    }
  });
});

describe('nameProblemMessage', () => {
  it('explains each problem', () => {
    expect(nameProblemMessage('empty')).toBe('Bitte einen Namen eingeben.');
    expect(nameProblemMessage('separator')).toBe('Der Name darf kein „/“ oder „\\“ enthalten.');
    expect(nameProblemMessage('dot')).toBe('Der Name darf nicht mit einem Punkt beginnen.');
    expect(nameProblemMessage('taken')).toBe('Es gibt schon eine Playlist mit diesem Namen.');
  });
});

describe('playlistRows', () => {
  it('shows a track with its title, artist and duration', () => {
    expect(playlistRows(entries, 'Nicht in der Bibliothek', 'Wird geladen …')[0]).toEqual({
      key: '/m/a.mp3#0',
      title: 'Titel 1',
      artist: 'ABBA',
      duration: 90,
      available: true,
    });
  });

  it('shows a missing entry by its file name, unavailable', () => {
    expect(playlistRows(entries, 'Nicht in der Bibliothek', 'Wird geladen …')[1]).toEqual({
      key: '/x/weg.mp3#0',
      title: 'weg.mp3',
      artist: 'Nicht in der Bibliothek',
      duration: 0,
      available: false,
    });
  });
  it('shows a pending entry by its file name while it loads', () => {
    const [pending] = pendingEntries(['/m/neu.mp3']);
    expect(playlistRows([pending!], 'Nicht in der Bibliothek', 'Wird geladen …')).toEqual([
      {
        key: '/m/neu.mp3#0',
        title: 'neu.mp3',
        artist: 'Wird geladen …',
        duration: 0,
        available: false,
      },
    ]);
  });
});

describe('trackIndexAt', () => {
  it('counts only tracks, and gives null for a missing entry', () => {
    expect([0, 1, 2].map((position) => trackIndexAt(entries, position))).toEqual([0, null, 1]);
  });

  it('gives null for a position outside the list', () => {
    expect(trackIndexAt(entries, 3)).toBeNull();
  });
});
