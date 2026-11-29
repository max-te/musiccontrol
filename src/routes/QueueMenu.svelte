<script module lang="ts">
  import type { Track } from '../lib/library/types';

  export type QueueTarget = { title: string; tracks: readonly Track[] };
</script>

<script lang="ts">
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import type { SheetAction } from '../ui/action-sheet';
  import { toasts, withErrorToast } from '../ui/toasts.svelte';

  let { target, onclose }: { target: QueueTarget | null; onclose: () => void } = $props();

  const { queueService, connection } = getServices();
  const disabled = $derived(connection.status !== 'connected');

  async function enqueue(where: 'next' | 'end', tracks: readonly Track[]) {
    const done = await withErrorToast(async () => {
      if (where === 'next') await queueService.playNext(tracks);
      else await queueService.addToQueue(tracks);
      return true;
    }, m.toast_action_failed());
    if (done) toasts.show(where === 'next' ? m.toast_queued_next() : m.toast_queued(), 'info');
  }

  // Each action captures its tracks: ActionSheet calls onclose (clearing target) before onselect.
  const actions = $derived.by((): SheetAction[] => {
    const tracks = target?.tracks ?? [];
    return [
      { label: m.queue_play_next(), disabled, onselect: () => void enqueue('next', tracks) },
      { label: m.queue_add(), disabled, onselect: () => void enqueue('end', tracks) },
    ];
  });
</script>

<ActionSheet open={target !== null} title={target?.title ?? ''} {actions} {onclose} />
