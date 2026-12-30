// Enable our webinterface addon (if built) and run a full music library scan, waiting for it to finish.
import { listen, rpc, waitForKodi, withTimeout } from './kodi-rpc.ts';

const ADDON_ID = 'webinterface.musiccontrol';

await waitForKodi();

try {
  await rpc('Addons.SetAddonEnabled', { addonid: ADDON_ID, enabled: true });
  console.log(`Enabled addon ${ADDON_ID}`);
} catch (error) {
  console.warn(
    `Addon ${ADDON_ID} not enabled (${(error as Error).message}). Run "pnpm run build" first if you need it.`,
  );
}

const finished = await listen('AudioLibrary.OnScanFinished');
// Without `directory` Kodi only rescans paths already in its database, so a fresh library stays empty.
await rpc('AudioLibrary.Scan', { directory: '/music/', showdialogs: false });
console.log('Scanning music library …');
await withTimeout(finished.received, 10 * 60_000, 'AudioLibrary.OnScanFinished');
finished.close();

const { limits } = (await rpc('AudioLibrary.GetAlbums', { limits: { start: 0, end: 1 } })) as {
  limits: { total: number };
};
console.log(`Scan finished: ${limits.total} albums in library.`);
