<script lang="ts">
  import { SF_SYMBOLS } from "../icons/sf-symbols";

  export let name: string;
  export let size: string = "1.5rem";
  export let label: string | undefined = undefined;

  $: svg = SF_SYMBOLS[name] ?? "";
</script>

<span
  class="sf-icon"
  style:--sf-size={size}
  role={label ? "img" : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : "true"}
>
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html svg}
</span>

<style>
  .sf-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--sf-size);
    height: var(--sf-size);
    flex-shrink: 0;
  }
  .sf-icon :global(svg) {
    width: 100%;
    height: 100%;
  }
</style>
