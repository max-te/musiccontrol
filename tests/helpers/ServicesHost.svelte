<script lang="ts">
  import type { Component } from 'svelte';
  import { setServices } from '../../src/app/context';
  import type { Services } from '../../src/app/services';

  let {
    services,
    component: Inner,
    innerProps,
  }: {
    services: Services;
    component: Component<Record<string, unknown>>;
    innerProps: Record<string, unknown>;
  } = $props();

  // svelte-ignore state_referenced_locally
  setServices(services);
</script>

<Inner {...innerProps} />
