import { rpc, waitForKodi } from '../../scripts/kodi-rpc.mjs';
import { stopPlayback } from './kodi-playback';

export default async function globalSetup(): Promise<void> {
  try {
    await waitForKodi(15_000);
  } catch {
    throw new Error(
      'Dockerized Kodi is not running. Start it with: pnpm run sample:generate && pnpm run kodi:up sample && pnpm run kodi:scan',
    );
  }
  const { albums = [] } = (await rpc('AudioLibrary.GetAlbums', { properties: ['title'] })) as {
    albums?: { title: string }[];
  };
  if (!albums.some((album) => album.title === 'Zwei Seiten')) {
    throw new Error('Sample library not scanned. Run: pnpm run kodi:scan');
  }
  const { songs = [] } = (await rpc('AudioLibrary.GetSongs', {
    filter: { field: 'title', operator: 'is', value: 'Einzelstück' },
  })) as { songs?: unknown[] };
  if (songs.length === 0) {
    throw new Error(
      'Sample library is out of date. Run: pnpm run sample:generate, restart Kodi (pnpm run kodi:down && pnpm run kodi:up sample), then pnpm run kodi:scan',
    );
  }
  const { addon } = (await rpc('Addons.GetAddonDetails', {
    addonid: 'webinterface.musiccontrol',
    properties: ['dependencies'],
  })) as { addon: { dependencies: { addonid: string }[] } };
  if (!addon.dependencies.some((dependency) => dependency.addonid === 'xbmc.python')) {
    throw new Error(
      'Rebuild and restart Kodi so it loads the playlist helper: pnpm run build && pnpm run kodi:down && pnpm run kodi:up sample',
    );
  }
  // Start every run from a stopped player.
  await stopPlayback();
}
