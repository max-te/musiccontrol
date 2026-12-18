<script lang="ts">
  import Cover from '../../src/ui/Cover.svelte';

  /** Passes src through a row object, as QueueList does, so each new row re-runs Cover's getters. */
  let { row }: { row: { src: string } } = $props();
</script>

<Cover src={row.src} placeholder={{ initials: 'AR', hue: 200 }} alt="Arrival" />
