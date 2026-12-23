<script module lang="ts">
  import type { Track } from '../lib/library/types';

  export type TrackMenuTarget = {
    title: string;
    tracks: readonly Track[];
    trigger?: HTMLElement | null;
  };
</script>

<script lang="ts">
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import { canEditPlaylists } from '../lib/playlists/availability';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import type { SheetAction } from '../ui/action-sheet';
  import { enqueueTracks } from './enqueue';
  import PlaylistPicker from './PlaylistPicker.svelte';

  let { target, onclose }: { target: TrackMenuTarget | null; onclose: () => void } = $props();

  const { queue, connection, router } = getServices();
  const disabled = $derived(connection.status !== 'connected');
  const playlistsAvailable = $derived(canEditPlaylists(connection));
  let picking = $state<TrackMenuTarget | null>(null);

  const actions = $derived.by((): SheetAction[] => {
    const tracks = target?.tracks ?? [];
    const isAlbumPage = router.route.name === 'album';
    const albumId = tracks.length === 1 && tracks[0]?.albumId;
    return [
      {
        label: m.queue_play_next(),
        disabled,
        onselect: () => void enqueueTracks(queue, 'next', tracks),
      },
      {
        label: m.queue_add(),
        disabled,
        onselect: () => void enqueueTracks(queue, 'end', tracks),
      },
      {
        label: m.playlist_add(),
        disabled: !playlistsAvailable,
        onselect: () => (picking = target),
      },
      ...(albumId && !isAlbumPage
        ? [
            {
              label: m.go_to_album(),
              disabled,
              onselect: () => router.navigate({ name: 'album', id: albumId }),
            },
          ]
        : []),
    ];
  });
</script>

<ActionSheet
  open={target !== null}
  title={target?.title ?? ''}
  {actions}
  {onclose}
  trigger={target?.trigger ?? null}
/>
<PlaylistPicker target={picking} onclose={() => (picking = null)} />
