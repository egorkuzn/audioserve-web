<script lang="ts">
  import { currentFolder, selectedCollection } from "../state/stores";
  import { FolderType } from "../types/enums";
  import { constructHistoryFragment } from "../util/history";

  let pathSegments: string[] = [];

  $: pathSegments = $currentFolder?.value?.split("/").filter(Boolean) || [];

  function goHome() {
    $currentFolder = { value: "", type: FolderType.REGULAR };
  }

  function changeFolder(idx: number) {
    return () => {
      const path = pathSegments.slice(0, idx + 1).join("/");
      $currentFolder = { value: path, type: FolderType.REGULAR };
    };
  }
</script>

<nav aria-label="Breadcrumb">
  <div class="breadcrumb">
    <a
      href={constructHistoryFragment({
        folderType: FolderType.REGULAR,
        collection: $selectedCollection,
        value: "",
      })}
      on:click|preventDefault={goHome}
      aria-current={pathSegments.length === 0 ? "page" : null}>Home</a
    >
    {#each pathSegments as seg, idx}
      <!-- svelte-ignore a11y-invalid-attribute -->
      /
      <a
        href={constructHistoryFragment({
          folderType: FolderType.REGULAR,
          collection: $selectedCollection,
          value: pathSegments.slice(0, idx + 1).join("/"),
        })}
        on:click|preventDefault={changeFolder(idx)}
        aria-current={idx === pathSegments.length - 1 ? "page" : null}
      >
        {seg}&nbsp;
      </a>
    {/each}
  </div>
</nav>

<style>
  nav {
    display: block;
    flex: 1 1 auto;
    min-width: 0;
  }
  .breadcrumb {
    padding: 0.25rem 0.5rem;
    margin-bottom: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .breadcrumb a {
    padding-top: 0;
    padding-bottom: 0;
  }
</style>
