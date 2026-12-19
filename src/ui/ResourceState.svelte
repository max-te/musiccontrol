<script lang="ts" generics="T">
  import type { Snippet } from 'svelte';
  import { m } from '../lib/i18n';

  interface Props {
    resource: { readonly value: T | null; readonly error: Error | null; retry(): void };
    /** Shown when there is no value and a read failed. */
    errorMessage: string;
    children: Snippet<[T]>;
    /** Replaces the default loading text. */
    pending?: Snippet;
  }

  let { resource, errorMessage, children, pending }: Props = $props();
</script>

{#if resource.value !== null}
  {@render children(resource.value)}
{:else if resource.error}
  <div class="message">
    <p>{errorMessage}</p>
    <button type="button" class="button primary" onclick={() => resource.retry()}>
      {m.retry()}
    </button>
  </div>
{:else if pending}
  {@render pending()}
{:else}
  <p class="message">{m.loading()}</p>
{/if}

<style>
  .message {
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
  div.message {
    display: grid;
    gap: var(--space-3);
    justify-items: center;
  }
</style>
