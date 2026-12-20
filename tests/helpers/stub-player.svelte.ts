import type { RepeatMode } from '../../src/lib/playback/playback-service';
import type { NowPlaying } from '../../src/lib/player/now-playing';
import type { PositionClock } from '../../src/lib/player/position';

/** Reactive stand-in for the player store, so screens see playback state changes. */
export class StubPlayer {
  item = $state<NowPlaying | null>(null);
  playing = $state(false);
  clock = $state<PositionClock>({ base: 0, at: 0, playing: false, duration: 0 });
  shuffled = $state(false);
  repeat = $state<RepeatMode>('off');
  partyMode = $state(false);
  muted = $state(false);
  volume = $state(100);
}
