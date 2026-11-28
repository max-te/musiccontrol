<script lang="ts">
  import type { AlbumId } from '../lib/library/ids';

  let { id }: { id: AlbumId } = $props();
</script>

<h1>{id}</h1>
