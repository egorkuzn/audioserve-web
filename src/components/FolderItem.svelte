<script lang="ts">
  import { beforeUpdate } from "svelte";

  import type { Subfolder } from "../client";
  import { selectedCollection, apiConfig, config } from "../state/stores";
  import { splitPath } from "../util";
  import type { Observer } from "../util/intersect";
  import FolderIcon from "./FolderIcon.svelte";
  import SfIcon from "./SfIcon.svelte";
  import SelectCheck from "./SelectCheck.svelte";

  export let subfolder: Subfolder;
  export let observer: Observer;
  export let extended = false;
  export let finished = false;
  /** Режим выбора: показывать кружок; папку глубже альбома выбрать нельзя. */
  export let selecting = false;
  export let selected = false;
  export let selectable = true;

  let basedir: string | undefined;
  let isVisible = false;

  beforeUpdate(() => {
    basedir = splitPath(subfolder.path).folder;
  });

  const onIntersect = (evt: CustomEvent<IntersectionObserverEntry>) => {
    isVisible = evt.detail.isIntersecting;
  };
</script>

<div
  class="item"
  class:unselectable={selecting && !selectable}
  use:observer.observe
  on:intersect={onIntersect}
>
  {#if selecting && selectable}<SelectCheck checked={selected} />{/if}
  {#if $config.folderIconSize > 0}
    <div class="icon">
      <FolderIcon
        name={subfolder.name}
        path={subfolder.path}
        visible={isVisible}
        size="{$config.folderIconSize}px"
      />
    </div>
  {/if}
  <div class="info">
    <h4 class="title">
      <div role="link" class="item-header" class:finished>{subfolder.name}{#if finished}<SfIcon name="checkmark" size="0.85em" />{/if}</div>
    </h4>
    {#if extended && basedir}
      <h6 class="subtitle">{basedir}</h6>
    {/if}
  </div>
</div>

<style>
  .item {
    display: flex;
    flex-direction: row;
    align-items: center;
    min-width: 0;
    padding: 6px 0;
  }

  .unselectable {
    opacity: 0.4;
  }

  .icon {
    margin-right: 1em;
  }
  .title {
    margin-bottom: 0.15rem;
  }

  .finished {
    font-style: italic;
    color: var(--secondary);
  }

  .subtitle {
    font-style: italic;
    margin-left: 1rem;
    font-weight: normal;
    margin-bottom: 0.1rem;
  }
</style>
