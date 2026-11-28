<script lang="ts">
  let { open, onclose }: { open: boolean; onclose: () => void } = $props();
</script>

{#if open}<button type="button" onclick={onclose}>×</button>{/if}
