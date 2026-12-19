import { toasts } from '../ui/toasts.svelte';
import { editFailureOf } from '../lib/playlists/errors';
import { editFailureMessage } from './playlist-view';

/** Runs a playlist edit; on failure logs it and shows why. Never rejects. */
export async function runPlaylistCommand<T>(action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    console.error('Playlist command failed', error);
    toasts.show(editFailureMessage(editFailureOf(error)));
    return undefined;
  }
}
