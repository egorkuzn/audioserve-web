<script lang="ts">
  import { createEventDispatcher, onMount } from "svelte";
  import type { Position } from "../client";
  import {
    config,
    currentFolder,
    group,
    positionsApi,
    selectedCollection,
  } from "../state/stores";
  import { DAY_IN_MILIS } from "../types/constants";
  import { FolderType, StorageKeys } from "../types/enums";
  import ClosableTitle from "./ClosableTitle.svelte";
  import PositionItem from "./PositionItem.svelte";
  import SfIcon from "./SfIcon.svelte";

  const dispatch = createEventDispatcher();

  const close = () => dispatch("close");
  let items: Position[] = [];
  let loading = true;
  onMount(() => {
    let from: number = undefined;
    if ($config.recentDays) {
      from = Date.now() - $config.recentDays * DAY_IN_MILIS;
    }
    $positionsApi
      .positionsGroupGet({ group: $group, to: from })
      .then((positions) => (items = positions))
      .catch((e) => console.error("Cannot fetch recent positions", e))
      .finally(() => (loading = false));
  });

  const goToPosition = (position: Position) => {
    return () => {
      $selectedCollection = position.collection;
      $currentFolder = { value: position.folder, type: FolderType.REGULAR };
      localStorage.setItem(StorageKeys.LAST_FOLDER, position.folder);
      localStorage.setItem(StorageKeys.LAST_FILE, position.file);
      localStorage.setItem(
        StorageKeys.LAST_POSITION,
        position.position.toString()
      );
    };
  };
</script>

<div class="recent">
  <ClosableTitle on:close={close}>Недавнее</ClosableTitle>
  {#if loading}
    <p class="loading" role="status">Загрузка…</p>
  {:else if items.length}
    <details open>
      <summary>Треки</summary>
      <ul class="items-list">
        {#each items as position}
          <!-- svelte-ignore a11y-click-events-have-key-events -->
          <!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
          <li on:click={goToPosition(position)}><PositionItem {position} /></li>
        {/each}
      </ul>
    </details>
  {:else}
    <div class="empty-state">
      <div class="empty-icon" aria-hidden="true"><SfIcon name="clock" size="48px" /></div>
      <h3>Пока ничего не прослушано</h3>
      <p>Здесь появятся недавно прослушанные треки.</p>
      <button type="button" on:click={close}>Открыть медиатеку</button>
    </div>
  {/if}
</div>

<style>
  .recent {
    min-height: 100%;
  }

  summary {
    font-weight: 600;
    font-size: 1.25rem;
    line-height: 1.5rem;
  }

  .loading {
    padding: 2rem 0;
    text-align: center;
    color: var(--lg-label-2, #8e8e93);
  }

  .empty-state {
    min-height: 55vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 2rem 1rem 6rem;
    text-align: center;
  }

  .empty-icon {
    color: var(--lg-label-2, #8e8e93);
    margin-bottom: 1rem;
  }

  .empty-state h3 {
    margin-bottom: 0.5rem;
    font-size: 1.25rem;
  }

  .empty-state p {
    max-width: 280px;
    color: var(--lg-label-2, #8e8e93);
  }

  .empty-state button {
    max-width: 280px;
    min-height: 44px;
    margin-top: 1rem;
  }
</style>
