<script lang="ts">
  import ListX from '@lucide/svelte/icons/list-x';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';

  const { player, connection, queue } = getServices();

  let confirming = $state(false);
  let trigger: HTMLElement | undefined = $state();
  const disabled = $derived(
    connection.status !== 'connected' || player.item === null || queue.upcoming.length <= 1,
  );

  $effect(() => {
    if (!player.item) confirming = false;
  });

  function clear() {
    void withErrorToast(() => queue.clearUpcoming(), m.toast_action_failed());
  }
</script>

<IconButton
  label={m.queue_clear()}
  {disabled}
  onclick={(event) => {
    trigger = event.currentTarget;
    confirming = true;
  }}
>
  <ListX />
</IconButton>

<ActionSheet
  open={confirming}
  title={m.queue_clear_upcoming_confirm()}
  actions={[{ label: m.queue_clear(), onselect: clear }]}
  onclose={() => (confirming = false)}
  {trigger}
/>
