declare const idBrand: unique symbol;

export type AlbumId = string & { readonly [idBrand]: 'AlbumId' };
export type TrackId = string & { readonly [idBrand]: 'TrackId' };

const KODI_ID = /^k:(\d+)$/;

export function kodiAlbumId(albumid: number): AlbumId {
  return `k:${albumid}` as AlbumId;
}

export function kodiTrackId(songid: number): TrackId {
  return `k:${songid}` as TrackId;
}

/** The Kodi database id behind an id, or null if the entity is not a plain Kodi entity. */
export function kodiNumericId(id: AlbumId | TrackId): number | null {
  const match = KODI_ID.exec(id);
  return match ? Number(match[1]) : null;
}

export function parseAlbumId(raw: string): AlbumId | null {
  return KODI_ID.test(raw) ? (raw as AlbumId) : null;
}
