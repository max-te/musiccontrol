/** Watches a resource from an effect, as a route does, and counts the effect's runs. */
export function watchInEffect(resource: { watch(): () => void }) {
  const effect = { runs: 0 };
  const stop = $effect.root(() => {
    $effect(() => {
      effect.runs += 1;
      return resource.watch();
    });
  });
  return { effect, stop };
}
