import { describe, expect, it } from 'vitest';
import {
  editFailureOf,
  PlaylistHelperError,
  PlaylistTimeoutError,
  PlaylistTooLargeError,
} from '../../../src/lib/playlists/errors';

describe('editFailureOf', () => {
  it('maps a request that is too large', () => {
    expect(editFailureOf(new PlaylistTooLargeError())).toBe('too_large');
  });

  it('maps not_found to gone and exists to name_taken', () => {
    expect(editFailureOf(new PlaylistHelperError('not_found'))).toBe('gone');
    expect(editFailureOf(new PlaylistHelperError('exists'))).toBe('name_taken');
  });

  it('maps anything else to failed', () => {
    for (const error of [
      new PlaylistHelperError('failed'),
      new PlaylistHelperError('bad_position'),
      new PlaylistTimeoutError(),
      'weird',
    ]) {
      expect(editFailureOf(error)).toBe('failed');
    }
  });
});
