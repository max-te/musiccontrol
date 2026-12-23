<script lang="ts">
  import Square from '@lucide/svelte/icons/square';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';

  /** `onstopped` runs after playback has stopped, but not when stopping fails. */
  let { onstopped }: { onstopped?: () => void } = $props();

  const { player, connection, queue } = getServices();

  let confirming = $state(false);
  let trigger: HTMLElement | undefined = $state();
  const disabled = $derived(connection.status !== 'connected' || player.item === null);

  $effect(() => {
    if (!player.item) confirming = false;
  });

  async function stopPlayback() {
    const ok = await withErrorToast(async () => {
      await queue.clear();
      return true;
    }, m.toast_action_failed());
    if (ok) onstopped?.();
  }
</script>

<IconButton
  label={m.player_stop()}
  {disabled}
  onclick={(event) => {
    trigger = event.currentTarget;
    confirming = true;
  }}
>
  <Square />
</IconButton>

<ActionSheet
  open={confirming}
  title={m.queue_clear_all_confirm()}
  actions={[{ label: m.player_stop(), onselect: () => void stopPlayback() }]}
  onclose={() => (confirming = false)}
  {trigger}
/>
