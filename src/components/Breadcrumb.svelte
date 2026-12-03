<script lang="ts">
  import {
    currentFolder,
    exitSelectionMode,
    selectedCollection,
    selection,
    selectionMode,
  } from "../state/stores";
  import { FolderType } from "../types/enums";
  import { constructHistoryFragment } from "../util/history";
  import SfIcon from "./SfIcon.svelte";

  export let screen: "browser" | "recent" | "import" = "browser";

  let title = "Volna";
  let subtitle = "личная аудиотека";
  let parent: string | null = null;

  const screenTitles: Record<string, string> = {
    recent: "Недавнее",
    import: "Импорт из VK",
  };

  $: if (screen !== "browser") {
    title = screenTitles[screen] ?? "Volna";
    subtitle = "Volna";
    parent = null;
  } else {
    const segments =
      $currentFolder?.type === FolderType.REGULAR
        ? $currentFolder.value?.split("/").filter(Boolean) || []
        : [];
    title = segments.length ? segments[segments.length - 1] : "Volna";
    subtitle =
      segments.length > 1
        ? segments.slice(0, -1).join("/")
        : segments.length === 1
          ? "Volna"
          : "личная аудиотека";
    parent =
      segments.length > 1
        ? segments.slice(0, -1).join("/")
        : segments.length === 1
          ? ""
          : null;
  }

  // В режиме выбора заголовок показывает число отмеченных, а на месте «назад» —
  // крестик, сбрасывающий выделение.
  $: selecting = screen === "browser" && $selectionMode;
  $: shownTitle = selecting
    ? $selection.size > 0
      ? `Выбрано: ${$selection.size}`
      : "Выберите объекты"
    : title;

  function goBack() {
    if (parent === null) return;
    $currentFolder = { value: parent, type: FolderType.REGULAR };
  }
</script>

<div class="nav-bar-inner">
  <div class="cell left">
    {#if selecting}
      <button
        type="button"
        class="back close"
        aria-label="Отменить выбор"
        on:click={exitSelectionMode}><SfIcon name="xmark" size="1rem" /></button
      >
    {:else if parent !== null}
      <a
        class="back"
        href={constructHistoryFragment({
          folderType: FolderType.REGULAR,
          collection: $selectedCollection,
          value: parent,
        })}
        aria-label="Назад"
        on:click|preventDefault={goBack}><SfIcon name="chevron.left" size="1.1rem" /></a
      >
    {/if}
  </div>
  <div class="cell center" aria-current="page">
    <div class="title" aria-live="polite">{shownTitle}</div>
    <div class="subtitle">{subtitle}</div>
  </div>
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

  /* Круглая кнопка «назад» как в iOS-ките */
  .back {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: var(--lg-fill-3, rgba(118, 118, 128, 0.12));
    color: var(--lg-label, var(--primary));
    cursor: pointer;
  }

  button.back {
    border: 0;
    padding: 0;
    margin: 0;
    font: inherit;
    -webkit-tap-highlight-color: transparent;
  }

  .back:focus-visible {
    outline: 2px solid var(--lg-accent-ring);
    outline-offset: 2px;
  }

  .back:hover {
    background: var(--lg-fill-2, rgba(120, 120, 128, 0.16));
  }

  .center {
    justify-self: center;
    max-width: 50vw;
    text-align: center;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .title {
    font-weight: 600;
    font-size: 1rem;
    line-height: 1.25;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .subtitle {
    font-size: 0.72rem;
    line-height: 1.2;
    color: var(--lg-label-2, rgba(235, 235, 245, 0.6));
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .right {
    justify-self: end;
  }
</style>
