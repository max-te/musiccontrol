import { KodiApi } from '../../src/lib/kodi/api/api';
import { PlaylistService } from '../../src/lib/playlists/playlist-service';
import { RecentPlaylists } from '../../src/lib/playlists/recent-playlists.svelte';
import { FakeHelper } from './fake-playlist-helper';
import { FakeRpc } from './fake-rpc';

/** The real PlaylistService, started, over a FakeHelper behind a FakeRpc. */
export function fakePlaylistService() {
  const rpc = new FakeRpc();
  const helper = new FakeHelper();
  helper.serve(rpc);
  let next = 0;
  const service = new PlaylistService(new KodiApi(rpc), {
    recent: new RecentPlaylists(),
    requestId: () => `r${++next}`,
  });
  return { rpc, helper, service, stop: service.start() };
}
