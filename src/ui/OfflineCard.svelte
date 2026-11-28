<script lang="ts">
  import { m } from '../lib/i18n';

  let { onretry, settingsHref }: { onretry: () => void; settingsHref: string } = $props();
</script>

<div class="offline" role="alert">
  <h2>{m.offline_title()}</h2>
  <p>{m.offline_body()}</p>
  <div class="actions">
    <button type="button" class="button primary" onclick={onretry}>{m.retry()}</button>
    <a class="button" href={settingsHref}>{m.offline_open_settings()}</a>
  </div>
</div>

<style>
  .offline {
    display: grid;
    gap: var(--space-3);
    max-width: 32rem;
    margin: 20vh auto 0;
    padding: var(--space-5);
    border-radius: var(--radius-l);
    background: var(--color-surface);
    text-align: center;
  }
  h2 {
    margin: 0;
  }
  p {
    margin: 0;
    color: var(--color-text-muted);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    justify-content: center;
  }
</style>
