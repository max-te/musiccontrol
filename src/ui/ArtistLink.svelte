<script lang="ts">
  import { m } from '../lib/i18n';
  import type { ArtistRef } from '../lib/library/types';
  import ActionSheet from './ActionSheet.svelte';
  import type { SheetAction } from './action-sheet';

  /**
   * Shows `label` as a link to the artist's page. With several artists, a tap first asks which
   * one. Without any known artist, `label` is plain text.
   */
  let {
    label,
    artists,
    class: className = '',
    onselect,
  }: {
    label: string;
    artists: readonly ArtistRef[];
    class?: string;
    onselect: (artist: ArtistRef) => void;
  } = $props();

  let choosing = $state(false);
  let trigger: HTMLElement | undefined = $state();

  const actions = $derived(
    artists.map((artist): SheetAction => ({
      label: artist.name,
      onselect: () => onselect(artist),
    })),
  );

  function open() {
    const [only, ...others] = artists;
    if (only && others.length === 0) onselect(only);
    else choosing = true;
  }
</script>

{#if artists.length > 0}
  <button bind:this={trigger} type="button" class={['artist-link', className]} onclick={open}>
    {label}
  </button>
  {#if artists.length > 1}
    <ActionSheet
      open={choosing}
      title={m.go_to_artist()}
      {actions}
      onclose={() => (choosing = false)}
      {trigger}
    />
  {/if}
{:else}
  <p class={className}>{label}</p>
{/if}

<style>
  /* Zero specificity, so the caller's class can restyle the link. */
  :where(.artist-link) {
    display: block;
    max-width: 100%;
    padding: 0;
    border: none;
    background: none;
    color: var(--color-accent);
    text-align: inherit;
    cursor: pointer;
  }
</style>
