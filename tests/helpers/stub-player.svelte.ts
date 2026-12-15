import type { NowPlaying } from '../../src/lib/player/now-playing';

/** Reactive stand-in for the player store, so a screen sees the track change. */
export class StubPlayer {
  item = $state<NowPlaying | null>(null);
}
