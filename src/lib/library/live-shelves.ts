import type { LiveOptions, LiveResource, RefreshTrigger } from '../live-resource.svelte';
import { HISTORY_SHELVES, type HistoryShelf, type Shelf } from './shelves';
import type { AlbumSummary } from './types';

type Live = <T>(load: () => Promise<T>, options?: LiveOptions) => LiveResource<T>;

export interface ShelfTriggers {
  /** A scan or clean finished. */
  scanFinished: RefreshTrigger;
  reconnected: RefreshTrigger;
  /** The playing track changed. */
  trackChanged: RefreshTrigger;
}

/** Reading for the Library page shelves, or for the longer see-all lists. */
export type ShelfSize = 'shelf' | 'page';

/** The Library shelves and see-all lists. Kodi counts a song as played once the next one starts. */
export function liveShelves(
  live: Live,
  triggers: ShelfTriggers,
  load: (shelf: Shelf, size: ShelfSize) => Promise<AlbumSummary[]>,
) {
  const { scanFinished, reconnected, trackChanged } = triggers;
  const resource = (shelf: Shelf, size: ShelfSize) => {
    // Random albums change on every visit, so they have no triggers.
    if (shelf === 'random') {
      return live(() => load(shelf, size), { staleWhenUnwatched: true });
    }
    const on = [scanFinished, reconnected];
    if (shelf !== 'added') on.push(trackChanged);
    return live(() => load(shelf, size), { on });
  };
  return {
    shelves: {
      played: resource('played', 'shelf'),
      added: resource('added', 'shelf'),
      top: resource('top', 'shelf'),
      random: resource('random', 'shelf'),
    },
    shelfPages: Object.fromEntries(
      HISTORY_SHELVES.map((shelf) => [shelf, resource(shelf, 'page')]),
    ) as Record<HistoryShelf, LiveResource<AlbumSummary[]>>,
  };
}
