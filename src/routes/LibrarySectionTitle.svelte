<script lang="ts">
  import BackButton from './BackButton.svelte';

  let { title }: { title: string } = $props();
</script>

<div class="title">
  <BackButton fallback={{ name: 'library' }} />
  <h1>{title}</h1>
</div>

<style>
  .title {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-left: calc(var(--space-3) * -1);
  }
  h1 {
    margin: 0;
    font-size: var(--text-xl);
  }
</style>
