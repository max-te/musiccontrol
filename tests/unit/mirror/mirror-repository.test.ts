import { describe, expect, it } from 'vitest';
import {
  kodiTrackId,
  type AlbumId,
  type ArtistId,
  type GenreId,
} from '../../../src/lib/library/ids';
import {
  AlbumNotFoundError,
  ArtistNotFoundError,
  GenreNotFoundError,
} from '../../../src/lib/library/repository';
import { MirrorRepository } from '../../../src/lib/mirror/mirror-repository';
import type { MirrorRecords } from '../../../src/lib/mirror/types';
import { sampleRecords } from '../../helpers/mirror-records';

const repo = new MirrorRepository(sampleRecords());
const ids = (items: { id: string }[]) => items.map((item) => item.id);
const titles = (items: { title: string }[]) => items.map((item) => item.title);

describe('MirrorRepository', () => {
  it('lists all albums by title', async () => {
    expect(titles(await repo.getAlbums())).toEqual([
      'Abbey Road',
      'Arrival',
      'Kuschelrock 5',
      'Zwei Seiten',
    ]);
  });

  it('returns an album with its tracks by disc and track number', async () => {
    const album = await repo.getAlbum('k:9' as AlbumId);
    expect(album.title).toBe('Zwei Seiten');
    expect(titles(album.tracks)).toEqual(['Straße', 'Hakštok']);
    expect(album.discCount).toBe(2);
    expect(album.totalDuration).toBe(360);
    expect(album.isCompilation).toBe(false);
    expect(album.albumArtists).toEqual([{ id: 'k:6', name: 'Testband' }]);
  });

  it('rejects an unknown album', async () => {
    await expect(repo.getAlbum('k:999' as AlbumId)).rejects.toBeInstanceOf(AlbumNotFoundError);
  });

  it('lists all artists by sort name', async () => {
    expect((await repo.getArtists()).map((a) => a.name)).toEqual([
      'ABBA',
      'The Beatles',
      'Scorpions',
      'Testband',
      'Various Artists',
    ]);
  });

  it("returns an artist's own albums and every song they perform", async () => {
    const abba = await repo.getArtist('k:4' as ArtistId);
    expect(abba.artist.name).toBe('ABBA');
    expect(titles(abba.albums)).toEqual(['Arrival']);
    expect(titles(abba.tracks)).toEqual([
      'Dancing Queen',
      'Money, Money, Money',
      'Waterloo',
      'Fernando',
    ]);
  });

  it('counts an album artist as performing every song of the album (as Kodi does)', async () => {
    const various = await repo.getArtist('k:2' as ArtistId);
    expect(titles(various.albums)).toEqual(['Kuschelrock 5']);
    expect(titles(various.tracks)).toEqual(['Fernando', 'Wind of Change']);
  });

  it('returns an artist without own albums', async () => {
    const scorpions = await repo.getArtist('k:7' as ArtistId);
    expect(scorpions.albums).toEqual([]);
    expect(titles(scorpions.tracks)).toEqual(['Wind of Change']);
  });

  it('rejects an unknown artist', async () => {
    await expect(repo.getArtist('k:999' as ArtistId)).rejects.toBeInstanceOf(ArtistNotFoundError);
  });

  it('resolves the song artists of a track', async () => {
    expect(await repo.getTrackArtists(kodiTrackId(14))).toEqual([{ id: 'k:4', name: 'ABBA' }]);
    expect(await repo.getTrackArtists(kodiTrackId(999))).toEqual([]);
  });

  it('resolves the file path of a track', async () => {
    const file = await repo.getTrackFile(kodiTrackId(14));
    expect(typeof file).toBe('string');
    expect(file).toBeTruthy();
    expect(await repo.getTrackFile(kodiTrackId(999))).toBeNull();
  });

  it('lists genres by name and the albums of a genre', async () => {
    expect((await repo.getGenres()).map((g) => g.name)).toEqual(['Liedermacher', 'Pop', 'Rock']);
    const pop = await repo.getGenreAlbums('k:1' as GenreId);
    expect(pop.genre.name).toBe('Pop');
    expect(titles(pop.albums)).toEqual(['Arrival', 'Kuschelrock 5']);
    expect((await repo.getGenreAlbums('k:3' as GenreId)).albums).toEqual([]);
  });

  it('rejects an unknown genre', async () => {
    await expect(repo.getGenreAlbums('k:999' as GenreId)).rejects.toBeInstanceOf(
      GenreNotFoundError,
    );
  });

  it('searches with the fuzzy index', async () => {
    const result = await repo.search('beatels');
    expect(ids(result.artists.items)).toEqual(['k:5']);
  });

  it('finds songs by file', () => {
    const byFile = repo.tracksByFile();
    expect(byFile.size).toBe(9);
    expect(byFile.get('/music/17.mp3')?.title).toBe('Straße');
    expect(byFile.get('/elsewhere.mp3')).toBeUndefined();
  });

  it('keeps the first song when several share a file', () => {
    const records = sampleRecords();
    const [first, second] = records.songs;
    if (!first || !second) throw new Error('sample too small');
    second.file = first.file;
    expect(new MirrorRepository(records).tracksByFile().get(first.file)?.id).toBe(first.id);
  });

  it('refuses malformed records', () => {
    expect(() => new MirrorRepository({ songs: null } as unknown as MirrorRecords)).toThrow();
  });
});
