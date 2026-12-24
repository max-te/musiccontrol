<script module lang="ts">
  import type { AlbumId, TrackId } from '../lib/library/ids';
  import type { ArtistRef, Track } from '../lib/library/types';
  import type { SheetAction } from '../ui/action-sheet';

  /** A queue row. It may be no library song, and it already knows its artists. */
  export type QueuedTrack = {
    trackId: TrackId | null;
    albumId?: AlbumId;
    artists: readonly ArtistRef[];
  };

  export type TrackMenuTarget = {
    title: string;
    trigger?: HTMLElement | null;
    /** The host's own entries, such as move and remove, listed last. */
    position?: readonly SheetAction[];
  } & ({ tracks: readonly Track[] } | { queued: QueuedTrack });
</script>

<script lang="ts">
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import { canEditPlaylists } from '../lib/playlists/availability';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import { joinSections } from '../ui/action-sheet';
  import { enqueueActions } from './enqueue';
  import { navigationActions } from './library-actions';
  import { playlistAddActions } from './playlist-actions';
  import PlaylistPicker, { type PlaylistPickerTarget } from './PlaylistPicker.svelte';

  let { target, onclose }: { target: TrackMenuTarget | null; onclose: () => void } = $props();

  const { queue, connection, router, library } = getServices();
  const disabled = $derived(connection.status !== 'connected');
  const playlistsAvailable = $derived(canEditPlaylists(connection));
  let picking = $state<PlaylistPickerTarget | null>(null);
  let choosing = $state<{ artists: readonly ArtistRef[]; trigger: HTMLElement | null } | null>(
    null,
  );

  const libraryTracks = $derived(target && 'tracks' in target ? target.tracks : []);
  const songs = $derived(
    target && 'queued' in target
      ? target.queued.trackId
        ? [{ id: target.queued.trackId }]
        : []
      : libraryTracks.map((track) => ({ id: track.id })),
  );
  const albumId = $derived(
    target && 'queued' in target
      ? target.queued.albumId
      : libraryTracks.length === 1
        ? libraryTracks[0]?.albumId
        : undefined,
  );

  // Library tracks carry no artist ids, so a single track's artists are looked up on open.
  let lookedUp = $state<readonly ArtistRef[]>([]);
  $effect(() => {
    const only = libraryTracks.length === 1 ? libraryTracks[0]!.id : null;
    lookedUp = [];
    if (only === null) return;
    let current = true;
    library.getTrackArtists(only).then(
      (artists) => {
        if (current) lookedUp = artists;
      },
      () => {},
    );
    return () => {
      current = false;
    };
  });
  const artists = $derived(target && 'queued' in target ? target.queued.artists : lookedUp);

  const actions = $derived.by(() => {
    if (!target) return [];
    const trigger = target.trigger ?? null;
    return joinSections(
      enqueueActions(queue, libraryTracks, disabled),
      playlistAddActions(
        songs,
        playlistsAvailable,
        () => (picking = { title: target.title, tracks: songs, trigger }),
      ),
      navigationActions({
        route: router.route,
        albumId,
        artists,
        disabled,
        navigate: (route) => router.navigate(route),
        chooseArtist: (choices) => (choosing = { artists: choices, trigger }),
      }),
      target.position ?? [],
    );
  });
</script>

<ActionSheet
  open={target !== null}
  title={target?.title ?? ''}
  {actions}
  {onclose}
  trigger={target?.trigger ?? null}
/>
<ActionSheet
  open={choosing !== null}
  title={m.go_to_artist()}
  actions={(choosing?.artists ?? []).map((artist) => ({
    label: artist.name,
    onselect: () => router.navigate({ name: 'artist', id: artist.id }),
  }))}
  onclose={() => (choosing = null)}
  trigger={choosing?.trigger ?? null}
/>
<PlaylistPicker target={picking} onclose={() => (picking = null)} />
