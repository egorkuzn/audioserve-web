<script lang="ts">
  import { currentFolder, selectedCollection } from "../state/stores";
  import { FolderType } from "../types/enums";
  import { constructHistoryFragment } from "../util/history";

  let title = "Volna";
  let parent: string | null = null;

  $: {
    const segments =
      $currentFolder?.type === FolderType.REGULAR
        ? $currentFolder.value?.split("/").filter(Boolean) || []
        : [];
    title = segments.length ? segments[segments.length - 1] : "Volna";
    parent =
      segments.length > 1
        ? segments.slice(0, -1).join("/")
        : segments.length === 1
          ? ""
          : null;
  }

  function goBack() {
    if (parent === null) return;
    $currentFolder = { value: parent, type: FolderType.REGULAR };
  }
</script>

<div class="nav-bar-inner">
  <div class="cell left">
    {#if parent !== null}
      <a
        class="back"
        href={constructHistoryFragment({
          folderType: FolderType.REGULAR,
          collection: $selectedCollection,
          value: parent,
        })}
        on:click|preventDefault={goBack}>‹ Назад</a
      >
    {/if}
  </div>
  <div class="cell center" aria-current="page">{title}</div>
  <div class="cell right"><slot /></div>
</div>

<style>
  .nav-bar-inner {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
  }

  .left {
    justify-self: start;
    min-width: 0;
  }

  .center {
    justify-self: center;
    max-width: 50vw;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .right {
    justify-self: end;
  }

  .back {
    white-space: nowrap;
    cursor: pointer;
  }
</style>
