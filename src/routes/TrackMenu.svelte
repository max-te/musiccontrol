<script module lang="ts">
  import type { FolderFile } from '../lib/files/types';
  import type { AlbumId, TrackId } from '../lib/library/ids';
  import type { ArtistRef, Track } from '../lib/library/types';
  import type { SheetAction } from '../ui/action-sheet';

  /** A queue row. It may be no library song, and it already knows its artists. */
  export type QueuedTrack = {
    trackId: TrackId | null;
    albumId?: AlbumId;
    artists: readonly ArtistRef[];
    file?: string;
  };

  export type TrackMenuTarget = {
    title: string;
    trigger?: HTMLElement | null;
    /** The host's own entries, such as move and remove, listed last. */
    position?: readonly SheetAction[];
  } & ({ tracks: readonly Track[] } | { queued: QueuedTrack } | { file: FolderFile });
</script>

<script lang="ts">
  import { getServices } from '../app/context';
  import { directoryOf, displayName } from '../lib/files/paths';
  import { m } from '../lib/i18n';
  import { kodiNumericId, kodiTrackId } from '../lib/library/ids';
  import { canEditPlaylists } from '../lib/playlists/availability';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import { joinSections } from '../ui/action-sheet';
  import { enqueueActions, enqueueItemActions } from './enqueue';
  import { playableItemOfFile } from './folder-view';
  import { navigationActions } from './library-actions';
  import { playlistAddActions } from './playlist-actions';
  import PlaylistPicker, { type PlaylistPickerTarget } from './PlaylistPicker.svelte';
  import TagDetailsSheet from './TagDetailsSheet.svelte';

  let { target, onclose }: { target: TrackMenuTarget | null; onclose: () => void } = $props();

  const { queue, connection, router, library, tagInspector } = getServices();
  const disabled = $derived(connection.status !== 'connected');
  const playlistsAvailable = $derived(canEditPlaylists(connection));
  let picking = $state<PlaylistPickerTarget | null>(null);
  let inspectingFile = $state<Pick<FolderFile, 'path' | 'filename' | 'songId'> | null>(null);
  let choosing = $state<{ artists: readonly ArtistRef[]; trigger: HTMLElement | null } | null>(
    null,
  );

  const libraryTracks = $derived(target && 'tracks' in target ? target.tracks : []);
  const folderFile = $derived(target && 'file' in target ? target.file : null);
  const queued = $derived(target && 'queued' in target ? target.queued : null);

  const songs = $derived(
    queued
      ? queued.trackId
        ? [{ id: queued.trackId }]
        : []
      : folderFile
        ? folderFile.songId !== null
          ? [{ id: kodiTrackId(folderFile.songId) }]
          : []
        : libraryTracks.map((track) => ({ id: track.id })),
  );
  const albumId = $derived(
    queued
      ? queued.albumId
      : folderFile
        ? (folderFile.albumId ?? undefined)
        : libraryTracks.length === 1
          ? libraryTracks[0]?.albumId
          : undefined,
  );

  const artistLookupId = $derived(
    libraryTracks.length === 1
      ? libraryTracks[0]!.id
      : folderFile && folderFile.songId !== null && folderFile.artists.length === 0
        ? kodiTrackId(folderFile.songId)
        : null,
  );
  const fileLookupId = $derived(
    folderFile
      ? null
      : queued
        ? queued.file
          ? null
          : queued.trackId
        : libraryTracks.length === 1
          ? libraryTracks[0]!.id
          : null,
  );

  // Library tracks carry no artist ids or file path, so a single track's details are looked up on open.
  // Key each result by track id so switching `target` directly never shows the previous track's actions.
  let lookedUpArtists = $state<{ id: TrackId; artists: readonly ArtistRef[] } | null>(null);
  let lookedUpFile = $state<{ id: TrackId; path: string | null } | null>(null);

  $effect(() => {
    const id = artistLookupId;
    if (id === null) return;
    let current = true;
    library.getTrackArtists(id).then(
      (found) => {
        if (current) lookedUpArtists = { id, artists: found };
      },
      () => {},
    );
    return () => {
      current = false;
    };
  });

  $effect(() => {
    const id = fileLookupId;
    if (id === null) return;
    let current = true;
    library.getTrackFile(id).then(
      (found) => {
        if (current) lookedUpFile = { id, path: found };
      },
      () => {},
    );
    return () => {
      current = false;
    };
  });

  const artists = $derived(
    queued
      ? queued.artists
      : folderFile && folderFile.artists.length > 0
        ? folderFile.artists
        : lookedUpArtists?.id === artistLookupId
          ? lookedUpArtists.artists
          : [],
  );
  const filePath = $derived(
    folderFile?.path ??
      queued?.file ??
      (lookedUpFile?.id === fileLookupId ? lookedUpFile.path : null),
  );
  const folderPath = $derived(filePath ? directoryOf(filePath) : null);
  const tagTarget = $derived.by((): Pick<FolderFile, 'path' | 'filename' | 'songId'> | null => {
    if (folderFile) {
      return { path: folderFile.path, filename: folderFile.filename, songId: folderFile.songId };
    }
    if (!filePath) return null;
    if (queued) {
      return {
        path: filePath,
        filename: displayName(filePath),
        songId: queued.trackId ? kodiNumericId(queued.trackId) : null,
      };
    }
    if (libraryTracks.length === 1) {
      return {
        path: filePath,
        filename: displayName(filePath),
        songId: kodiNumericId(libraryTracks[0]!.id),
      };
    }
    return null;
  });

  const actions = $derived.by(() => {
    if (!target) return [];
    const trigger = target.trigger ?? null;
    return joinSections(
      folderFile
        ? enqueueItemActions(queue, [playableItemOfFile(folderFile)], disabled)
        : enqueueActions(queue, libraryTracks, disabled),
      playlistAddActions(
        songs,
        playlistsAvailable,
        () => (picking = { title: target.title, tracks: songs, trigger }),
      ),
      navigationActions({
        route: router.route,
        albumId,
        artists,
        folderPath,
        disabled,
        navigate: (route) => router.navigate(route),
        chooseArtist: (choices) => (choosing = { artists: choices, trigger }),
      }),
      tagTarget && tagInspector.available
        ? [
            {
              label: m.tag_details_action(),
              onselect: () => (inspectingFile = tagTarget),
            },
          ]
        : [],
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
<TagDetailsSheet file={inspectingFile} onclose={() => (inspectingFile = null)} />
