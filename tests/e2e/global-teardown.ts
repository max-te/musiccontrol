import { stopPlayback } from './kodi-playback';

/** Leaves Kodi idle, so a finished run does not keep playing and loading the machine. */
export default async function globalTeardown(): Promise<void> {
  try {
    await stopPlayback();
  } catch (error) {
    // A Kodi that went away during the run must not hide the test results.
    console.warn(`Could not stop Kodi playback after the run: ${String(error)}`);
  }
}
