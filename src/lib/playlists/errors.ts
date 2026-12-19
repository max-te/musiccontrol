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

export type EditFailure = 'too_large' | 'name_taken' | 'gone' | 'failed';

export function editFailureOf(error: unknown): EditFailure {
  if (error instanceof PlaylistTooLargeError) return 'too_large';
  if (error instanceof PlaylistHelperError) {
    if (error.code === 'not_found') return 'gone';
    if (error.code === 'exists') return 'name_taken';
  }
  return 'failed';
}
