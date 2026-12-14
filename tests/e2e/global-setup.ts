import { rpc, waitForKodi } from '../../scripts/kodi-rpc.mjs';

export default async function globalSetup(): Promise<void> {
  try {
    await waitForKodi(15_000);
  } catch {
    throw new Error(
      'Dockerized Kodi is not running. Start it with: mise run sample:generate && mise run kodi:up sample && mise run kodi:scan',
    );
  }
  const { albums = [] } = (await rpc('AudioLibrary.GetAlbums', { properties: ['title'] })) as {
    albums?: { title: string }[];
  };
  if (!albums.some((album) => album.title === 'Zwei Seiten')) {
    throw new Error('Sample library not scanned. Run: mise run kodi:scan');
  }
  const { songs = [] } = (await rpc('AudioLibrary.GetSongs', {
    filter: { field: 'title', operator: 'is', value: 'Einzelstück' },
  })) as { songs?: unknown[] };
  if (songs.length === 0) {
    throw new Error(
      'Sample library is out of date. Run: mise run sample:generate, restart Kodi (mise run kodi:down && mise run kodi:up sample), then mise run kodi:scan',
    );
  }
  const { addon } = (await rpc('Addons.GetAddonDetails', {
    addonid: 'webinterface.musiccontrol',
    properties: ['dependencies'],
  })) as { addon: { dependencies: { addonid: string }[] } };
  if (!addon.dependencies.some((dependency) => dependency.addonid === 'xbmc.python')) {
    throw new Error(
      'Rebuild and restart Kodi so it loads the playlist helper: mise run build && mise run kodi:down && mise run kodi:up sample',
    );
  }
  // Start every run from a stopped player.
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
}
