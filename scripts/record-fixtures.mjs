// Record real Kodi 21 responses from the dockerized sample library into tests/fixtures/kodi/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { rpc, waitForKodi } from './kodi-rpc.mjs';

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

const albums = await rpc('AudioLibrary.GetAlbums', {
  properties: ALBUM_PROPERTIES,
  sort: { method: 'title', ignorearticle: true },
});
writeFileSync(`${OUT}/albums.json`, JSON.stringify(albums, null, 2) + '\n');

const multiDisc = albums.albums.find(
  (/** @type {{title: string}} */ a) => a.title === 'Zwei Seiten',
);
if (!multiDisc)
  throw new Error('Sample album "Zwei Seiten" missing: run sample:generate + kodi:scan');
const songs = await rpc('AudioLibrary.GetSongs', {
  filter: { albumid: multiDisc.albumid },
  properties: SONG_PROPERTIES,
  sort: { method: 'track' },
});
writeFileSync(`${OUT}/songs-zwei-seiten.json`, JSON.stringify(songs, null, 2) + '\n');

console.log(`Recorded ${albums.albums.length} albums and ${songs.songs.length} songs into ${OUT}`);
