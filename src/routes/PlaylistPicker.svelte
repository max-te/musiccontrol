<script module lang="ts">
  import type { PlaylistSong } from '../lib/playlists/types';

  export type PlaylistPickerTarget = {
    title: string;
    tracks: readonly PlaylistSong[];
    trigger?: HTMLElement | null;
  };
</script>

<script lang="ts">
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import { canEditPlaylists } from '../lib/playlists/availability';
  import { splitRecent } from '../lib/playlists/recent-playlists.svelte';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import type { SheetAction } from '../ui/action-sheet';
  import { toasts } from '../ui/toasts.svelte';
  import { runPlaylistCommand } from './playlist-command';
  import PlaylistNameDialog from './PlaylistNameDialog.svelte';

  let { target, onclose }: { target: PlaylistPickerTarget | null; onclose: () => void } = $props();

  const { playlistService, playlists, recentPlaylists, connection } = getServices();
  const disabled = $derived(!canEditPlaylists(connection));
  // Kept apart from target, which is cleared before the name dialog is answered.
  let creatingFor = $state<readonly PlaylistSong[] | null>(null);

  $effect(() => {
    if (target) return playlists.watch();
  });

  async function addTo(name: string, tracks: readonly PlaylistSong[]) {
    const added = await runPlaylistCommand(() => playlistService.add(name, tracks));
    if (added === undefined) return;
    toasts.show(
      added === 0 ? m.toast_playlist_already({ name }) : m.toast_playlist_added({ name }),
      'info',
    );
  }

  async function createWith(name: string, tracks: readonly PlaylistSong[]) {
    creatingFor = null;
    const created = await runPlaylistCommand(async () => {
      await playlistService.create(name, tracks);
      return true;
    });
    if (created) toasts.show(m.toast_playlist_added({ name }), 'info');
  }

  const actions = $derived.by((): SheetAction[] => {
    const tracks = target?.tracks ?? [];
    const { recent, rest } = splitRecent(playlists.value ?? [], recentPlaylists.names);
    const grouped = recent.length > 0;
    const entry = (name: string, group: string | undefined): SheetAction => ({
      label: name,
      group,
      disabled,
      onselect: () => void addTo(name, tracks),
    });
    const create: SheetAction = {
      label: m.playlists_new_menu(),
      disabled,
      onselect: () => (creatingFor = tracks),
    };
    if (playlists.value === null && playlists.error) {
      return [create, { label: m.playlists_load_error(), disabled: true, onselect: () => {} }];
    }
    return [
      create,
      ...recent.map((name) => entry(name, grouped ? m.playlist_recent() : undefined)),
      ...rest.map((name) => entry(name, grouped ? m.playlist_all() : undefined)),
    ];
  });
</script>

<ActionSheet
  open={target !== null}
  title={m.playlist_picker_title()}
  {actions}
  {onclose}
  trigger={target?.trigger ?? null}
/>
<PlaylistNameDialog
  open={creatingFor !== null}
  mode="create"
  onsubmit={(name) => void createWith(name, creatingFor ?? [])}
  oncancel={() => (creatingFor = null)}
/>
