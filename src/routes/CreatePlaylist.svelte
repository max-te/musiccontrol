<script lang="ts">
  import { getServices } from '../app/context';
  import { runPlaylistCommand } from './playlist-command';
  import PlaylistNameDialog from './PlaylistNameDialog.svelte';

  /** The dialog that names and creates an empty playlist. */
  let { open, onclose }: { open: boolean; onclose: () => void } = $props();

  const { playlists, playlistService } = getServices();

  async function create(name: string) {
    onclose();
    const created = await runPlaylistCommand(async () => {
      await playlistService.create(name, []);
      return true;
    });
    if (!created) playlists.retry();
  }
</script>

<PlaylistNameDialog
  {open}
  mode="create"
  onsubmit={(name) => void create(name)}
  oncancel={onclose}
/>
