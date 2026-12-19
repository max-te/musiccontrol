<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import type { Route } from '../lib/router/router.svelte';
  import IconButton from '../ui/IconButton.svelte';

  /** The button opens `fallback` when there is no history, as after a start from a bookmark. */
  let { fallback }: { fallback: Route } = $props();

  const { router } = getServices();

  function back() {
    if (history.length > 1) history.back();
    else router.navigate(fallback);
  }
</script>

<IconButton label={m.back()} onclick={back}><ChevronLeft /></IconButton>
