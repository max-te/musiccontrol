import type { HelperErrorCode } from '../kodi/api/types';

export class PlaylistHelperError extends Error {
  readonly code: HelperErrorCode;

  constructor(code: HelperErrorCode) {
    super(`Playlist helper failed: ${code}`);
    this.name = 'PlaylistHelperError';
    this.code = code;
  }
}

export class PlaylistTimeoutError extends Error {
  constructor() {
    super('Playlist helper did not reply in time');
    this.name = 'PlaylistTimeoutError';
  }
}

export class PlaylistTooLargeError extends Error {
  constructor() {
    super('Playlist request is too large');
    this.name = 'PlaylistTooLargeError';
  }
}
