// Record real Kodi 21 responses from the dockerized sample library into tests/fixtures/kodi/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { rpc, waitForKodi } from './kodi-rpc.ts';

const OUT = 'tests/fixtures/kodi';
const ALBUM_PROPERTIES = ['title', 'displayartist', 'year', 'thumbnail', 'compilation', 'artistid'];
const SONG_PROPERTIES = [
  'title',
  'displayartist',
  'albumid',
  'album',
  'track',
  'disc',
  'duration',
  'thumbnail',
];

await waitForKodi();
mkdirSync(OUT, { recursive: true });

const albums = (await rpc('AudioLibrary.GetAlbums', {
  properties: ALBUM_PROPERTIES,
  sort: { method: 'title', ignorearticle: true },
})) as { albums: Array<{ title: string; albumid: number }> };
writeFileSync(`${OUT}/albums.json`, JSON.stringify(albums, null, 2) + '\n');

const multiDisc = albums.albums.find((a) => a.title === 'Zwei Seiten');
if (!multiDisc)
  throw new Error('Sample album "Zwei Seiten" missing: run sample:generate + kodi:scan');
const songs = (await rpc('AudioLibrary.GetSongs', {
  filter: { albumid: multiDisc.albumid },
  properties: SONG_PROPERTIES,
  sort: { method: 'track' },
})) as { songs: unknown[] };
writeFileSync(`${OUT}/songs-zwei-seiten.json`, JSON.stringify(songs, null, 2) + '\n');

const artists = (await rpc('AudioLibrary.GetArtists', {
  albumartistsonly: false,
  properties: ['thumbnail'],
  sort: { method: 'artist', ignorearticle: true },
})) as { artists: Array<{ artist: string; artistid: number }> };
writeFileSync(`${OUT}/artists.json`, JSON.stringify(artists, null, 2) + '\n');

// Kodi matches artist names case-insensitively, so "ABBA" and the variant "Abba" share one entry.
const abba = artists.artists.find((a) => a.artist.toLowerCase() === 'abba');
if (!abba) throw new Error('Sample artist ABBA missing: run sample:generate + kodi:scan');
const abbaAlbums = await rpc('AudioLibrary.GetAlbums', {
  filter: { artistid: abba.artistid },
  properties: ALBUM_PROPERTIES,
});
const abbaSongs = await rpc('AudioLibrary.GetSongs', {
  filter: { artistid: abba.artistid },
  properties: SONG_PROPERTIES,
});
writeFileSync(
  `${OUT}/artist-abba.json`,
  JSON.stringify({ artist: abba, albums: abbaAlbums, songs: abbaSongs }, null, 2) + '\n',
);

const genres = (await rpc('AudioLibrary.GetGenres', {
  properties: ['title'],
  sort: { method: 'title' },
})) as { genres: unknown[] };
writeFileSync(`${OUT}/genres.json`, JSON.stringify(genres, null, 2) + '\n');

console.log(
  `Recorded ${albums.albums.length} albums, ${songs.songs.length} songs, ` +
    `${artists.artists.length} artists and ${genres.genres.length} genres into ${OUT}`,
);
