<script lang="ts">
  import { untrack } from 'svelte';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import { validateName } from '../lib/playlists/names';
  import NameDialog from '../ui/NameDialog.svelte';
  import { nameProblemMessage } from './playlist-view';

  let {
    open,
    mode,
    current,
    onsubmit,
    oncancel,
  }: {
    open: boolean;
    mode: 'create' | 'rename';
    current?: string;
    onsubmit: (name: string) => void;
    oncancel: () => void;
  } = $props();

  const { playlists } = getServices();
  let error = $state<string | null>(null);

  $effect(() => {
    if (!open) return;
    untrack(() => {
      error = null;
      // The names are needed to refuse a name that is taken.
      void playlists.ensureLoaded();
    });
  });

  function submit(raw: string) {
    const problem = validateName(raw, playlists.items ?? [], current);
    error = problem ? nameProblemMessage(problem) : null;
    if (!problem) onsubmit(raw.trim());
  }
</script>

<NameDialog
  {open}
  title={mode === 'create' ? m.playlists_new() : m.playlist_rename_title()}
  initial={current ?? ''}
  {error}
  onsubmit={submit}
  {oncancel}
/>
