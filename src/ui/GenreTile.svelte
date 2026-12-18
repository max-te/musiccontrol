<script lang="ts">
  let { href, name, hue }: { href: string; name: string; hue: number } = $props();
</script>

<a class="genre" {href} style:--hue={hue}>{name}</a>

<style>
  .genre {
    display: flex;
    align-items: flex-end;
    min-height: 72px;
    padding: var(--space-3);
    border-radius: var(--radius-m);
    background: linear-gradient(
      135deg,
      hsl(var(--hue) 45% 34%),
      hsl(calc(var(--hue) + 40) 45% 22%)
    );
    color: var(--color-text);
    font-weight: 600;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  @media (hover: hover) {
    .genre:hover {
      filter: brightness(1.08);
    }
  }
  .genre:active {
    filter: brightness(1.15);
  }
</style>
