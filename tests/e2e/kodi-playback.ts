import { rpc } from '../../scripts/kodi-rpc.mjs';

/** Stops every active player. Stopping also ends party mode, which would keep adding songs. */
export async function stopPlayback(): Promise<void> {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
}
