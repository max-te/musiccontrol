declare const idBrand: unique symbol;

export type AlbumId = string & { readonly [idBrand]: 'AlbumId' };
export type TrackId = string & { readonly [idBrand]: 'TrackId' };
export type ArtistId = string & { readonly [idBrand]: 'ArtistId' };
export type GenreId = string & { readonly [idBrand]: 'GenreId' };

const KODI_ID = /^k:(\d+)$/;

export function kodiAlbumId(albumid: number): AlbumId {
  return `k:${albumid}` as AlbumId;
}

export function kodiTrackId(songid: number): TrackId {
  return `k:${songid}` as TrackId;
}

export function kodiArtistId(artistid: number): ArtistId {
  return `k:${artistid}` as ArtistId;
}

export function kodiGenreId(genreid: number): GenreId {
  return `k:${genreid}` as GenreId;
}

/** The Kodi database id behind an id, or null if the entity is not a plain Kodi entity. */
export function kodiNumericId(id: AlbumId | TrackId | ArtistId | GenreId): number | null {
  const match = KODI_ID.exec(id);
  return match ? Number(match[1]) : null;
}

export function parseAlbumId(raw: string): AlbumId | null {
  return KODI_ID.test(raw) ? (raw as AlbumId) : null;
}

export function parseArtistId(raw: string): ArtistId | null {
  return KODI_ID.test(raw) ? (raw as ArtistId) : null;
}

export function parseGenreId(raw: string): GenreId | null {
  return KODI_ID.test(raw) ? (raw as GenreId) : null;
}
