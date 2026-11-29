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
  // Start every run from a stopped player.
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
}
