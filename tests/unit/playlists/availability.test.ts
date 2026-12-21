import { describe, expect, it } from 'vitest';
import { canEditPlaylists, playlistsUnsupported } from '../../../src/lib/playlists/availability';

describe('playlistsUnsupported', () => {
  it('is true only over unparked HTTP', () => {
    expect(playlistsUnsupported({ status: 'connected', mode: 'http' })).toBe(true);
    expect(playlistsUnsupported({ status: 'connected', mode: 'http', parked: false })).toBe(true);
    expect(playlistsUnsupported({ status: 'connected', mode: 'http', parked: true })).toBe(false);
    expect(playlistsUnsupported({ status: 'connected', mode: 'websocket' })).toBe(false);
    expect(playlistsUnsupported({ status: 'connecting', mode: null })).toBe(false);
  });
});

describe('canEditPlaylists', () => {
  it('needs a connected WebSocket', () => {
    expect(canEditPlaylists({ status: 'connected', mode: 'websocket' })).toBe(true);
    expect(canEditPlaylists({ status: 'connected', mode: 'http' })).toBe(false);
    expect(canEditPlaylists({ status: 'reconnecting', mode: 'websocket' })).toBe(false);
    expect(canEditPlaylists({ status: 'connecting', mode: null })).toBe(false);
  });
});
