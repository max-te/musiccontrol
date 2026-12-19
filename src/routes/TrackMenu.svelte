<script module lang="ts">
  import type { Track } from '../lib/library/types';

  export type TrackMenuTarget = { title: string; tracks: readonly Track[] };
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

  const { queueService, connection } = getServices();
  const disabled = $derived(connection.status !== 'connected');
  const playlistsAvailable = $derived(canEditPlaylists(connection));
  let picking = $state<TrackMenuTarget | null>(null);

  const actions = $derived.by((): SheetAction[] => {
    const tracks = target?.tracks ?? [];
    return [
      {
        label: m.queue_play_next(),
        disabled,
        onselect: () => void enqueueTracks(queueService, 'next', tracks),
      },
      {
        label: m.queue_add(),
        disabled,
        onselect: () => void enqueueTracks(queueService, 'end', tracks),
      },
      {
        label: m.playlist_add(),
        disabled: !playlistsAvailable,
        onselect: () => (picking = target),
      },
    ];
  });
</script>

<ActionSheet open={target !== null} title={target?.title ?? ''} {actions} {onclose} />
<PlaylistPicker target={picking} onclose={() => (picking = null)} />
