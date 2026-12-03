<script lang="ts">
  import { createEventDispatcher, getContext } from "svelte";
  import type { Transcoding } from "../client";
  import {
    currentFolder,
    currentFolderProperties,
    group,
    selectedTranscoding,
    selection,
    selectionMode,
    deleteRequested,
    exitSelectionMode,
    transcodings,
  } from "../state/stores";
  import SfIcon from "./SfIcon.svelte";
  import {
    FolderType,
    StorageKeys,
    TranscodingCode,
    transcodingCodeToName,
    transcodingNameToCode,
  } from "../types/enums";
  import type { TranscodingName } from "../types/enums";
  import { otherTheme } from "../util/browser";
  import { clickOutside } from "../util/dom";
  const dispatch = createEventDispatcher();
  const cache = getContext("cache");

  let menuVisible = false;
  let menuButton: HTMLAnchorElement;
  let transcodingNames: TranscodingName[] = [];

  $: if ($transcodings) {
    transcodingNames = ["None", "Low", "Medium", "High"];
  }

  $: transcoding = transcodingCodeToName($selectedTranscoding);

  const transcodingLabels: Record<string, string> = {
    None: "Оригинал",
    Low: "Низкое",
    Medium: "Среднее",
    High: "Высокое",
  };

  function updateTranscoding() {
    $selectedTranscoding = transcodingNameToCode(transcoding);
    localStorage.setItem(StorageKeys.TRANSCODING, $selectedTranscoding);
    menuVisible = false;
    console.debug("Transcoding changed to ", $selectedTranscoding, transcoding);
  }

  function getBitrate(transcodingName: TranscodingName) {
    if (transcodingName === "None" || !$transcodings) {
      return "";
    } else {
      const key = transcodingName.toLocaleLowerCase();
      const transcodingInfo: Transcoding = $transcodings[key];
      return `(${transcodingInfo.bitrate} kbps)`;
    }
  }

  let themeLabel = "";
  let popupStyle = "";

  function toggleMenu() {
    if (!menuVisible) {
      // otherTheme возвращает цель переключения: подписываем, во что переключит кнопка.
      themeLabel = otherTheme() === "dark" ? "Тёмная" : "Светлая";
      const rect = menuButton.getBoundingClientRect();
      popupStyle = `top:${Math.round(rect.bottom + 8)}px;right:${Math.max(
        8,
        Math.round(window.innerWidth - rect.right),
      )}px`;
    }
    menuVisible = !menuVisible;
  }

  function select(item: string) {
    menuVisible = false;
    dispatch("menu", item);
  }

  function menuClick(evt) {
    // currentTarget: клик может попасть в иконку внутри кнопки
    select(evt.currentTarget.dataset.menu);
  }

  // Меню выносится в <body>: у стеклянной шапки свой backdrop-filter, и вложенное
  // стекло размывало бы только её, а не список под меню.
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  const shortLabels: Record<string, string> = {
    None: "Ориг.",
    Low: "Низк.",
    Medium: "Сред.",
    High: "Выс.",
  };
</script>

{#if $selectionMode}
  <div class="selection-actions">
    <button type="button" class="done-button" on:click={exitSelectionMode}
      >Готово</button
    >
    <button
      type="button"
      class="menu-text trash-button"
      id="main-menu-button"
      disabled={$selection.size === 0}
      aria-label={`Удалить выбранное: ${$selection.size}`}
      on:click={() => ($deleteRequested = true)}
      ><SfIcon name="trash" size="1.15rem" />{#if $selection.size > 0}<span
          class="count">{$selection.size}</span
        >{/if}</button
    >
  </div>
{:else}
<div class="dropdown">
  <!-- svelte-ignore a11y-invalid-attribute -->
  <a
    href="#"
    class="menu-text"
    on:click|preventDefault={toggleMenu}
    aria-label="Меню"
    aria-expanded={menuVisible}
    bind:this={menuButton}
    id="main-menu-button">Меню</a
  >
</div>
{/if}
{#if menuVisible}
  <div class="menu-layer" use:portal>
    <!-- svelte-ignore a11y-click-events-have-key-events -->
    <!-- svelte-ignore a11y-no-static-element-interactions -->
    <div class="menu-scrim" on:click={() => (menuVisible = false)}></div>
    <div
      class="menu-sheet"
      role="menu"
      style={popupStyle}
      use:clickOutside={menuButton}
      on:outclick={() => (menuVisible = false)}
    >
      <div class="quick-actions">
        <button type="button" data-menu="import" on:click={menuClick}
          ><SfIcon name="square.and.arrow.down" size="1.5rem" /><span
            >Импорт</span
          ></button
        >
        {#if cache}
          <button type="button" data-menu="download" on:click={menuClick}
            ><SfIcon name="arrow.down.circle" size="1.5rem" /><span
              >Скачать</span
            ></button
          >
        {/if}
        <button type="button" data-menu="switch-theme" on:click={menuClick}
          ><SfIcon name="circle.lefthalf.filled" size="1.5rem" /><span
            >{themeLabel}</span
          ></button
        >
      </div>

      <div class="group">
        {#if $group}
          <button type="button" class="row" data-menu="recent" on:click={menuClick}
            ><SfIcon name="clock.arrow.circlepath" size="1.3rem" />Недавнее</button
          >
        {/if}
        {#if $group && $currentFolder && $currentFolder.type === FolderType.REGULAR && $currentFolder.value !== "" && $currentFolderProperties.hasFiles}
          <button type="button" class="row" data-menu="mark-read" on:click={menuClick}
            ><SfIcon name="checkmark.circle" size="1.3rem" />Папка прослушана</button
          >
        {/if}
        <div class="row quality" role="group" aria-label="Качество">
          <SfIcon name="waveform" size="1.3rem" />
          <div class="segmented">
            {#each transcodingNames as transcodingName}
              <label
                class:selected={transcoding === transcodingName}
                title={`${transcodingLabels[transcodingName]} ${getBitrate(transcodingName)}`}
                ><input
                  type="radio"
                  name="transcoding"
                  value={transcodingName}
                  bind:group={transcoding}
                  on:change={updateTranscoding}
                />{shortLabels[transcodingName] ?? transcodingName}</label
              >
            {/each}
          </div>
        </div>
        {#if cache}
          <button type="button" class="row" data-menu="clear-cache" on:click={menuClick}
            ><SfIcon name="trash" size="1.3rem" />Очистить кэш</button
          >
        {/if}
        <button type="button" class="row" data-menu="about" on:click={menuClick}
          ><SfIcon name="info.circle" size="1.3rem" />О программе</button
        >
      </div>

      <div class="group">
        <button type="button" class="row destructive" data-menu="logout" on:click={menuClick}
          ><SfIcon name="rectangle.portrait.and.arrow.right" size="1.3rem" />Выйти</button
        >
      </div>
    </div>
  </div>
{/if}

<style>
  .dropdown {
    position: relative;
    display: inline-block;
  }

  .menu-text {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 44px;
    padding: 0 16px;
    border-radius: 999px;
    background: var(--lg-fill-3, rgba(118, 118, 128, 0.12));
    color: var(--lg-label, inherit);
    font-weight: 600;
    white-space: nowrap;
    text-decoration: none;
  }

  .menu-text:hover {
    background: var(--lg-fill-2, rgba(120, 120, 128, 0.16));
  }

  .selection-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .selection-actions button {
    all: unset;
    box-sizing: border-box;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  .selection-actions .done-button {
    display: inline-flex;
    align-items: center;
    height: 44px;
    padding: 0 10px;
    color: var(--lg-accent);
    font-weight: 600;
    white-space: nowrap;
  }

  .selection-actions .trash-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 44px;
    min-width: 44px;
    padding: 0 14px;
    border-radius: 999px;
    background: var(--lg-fill-3, rgba(118, 118, 128, 0.12));
    color: var(--lg-destructive);
    font-variant-numeric: tabular-nums;
    transition: opacity 0.15s ease;
  }

  @media (hover: hover) {
    .selection-actions .trash-button:hover:not([disabled]) {
      background: var(--lg-fill-2, rgba(120, 120, 128, 0.16));
    }
  }

  .selection-actions .trash-button:active:not([disabled]) {
    background: var(--lg-fill-2, rgba(120, 120, 128, 0.16));
  }

  .selection-actions .trash-button[disabled] {
    cursor: default;
    color: var(--lg-label-3);
  }

  .selection-actions button:focus-visible {
    outline: 2px solid var(--lg-accent-ring);
    outline-offset: 2px;
  }

  .count {
    font-weight: 600;
  }

  /* Прозрачная подложка: ловит тап вне меню, не затемняя то, что видно сквозь стекло */
  .menu-scrim {
    position: fixed;
    inset: 0;
    z-index: 998;
  }

  .menu-sheet {
    position: fixed;
    z-index: 999;
    width: min(300px, calc(100vw - 16px));
    max-height: calc(100dvh - 120px);
    overflow-y: auto;
    padding: 6px;
    border-radius: var(--lg-radius-menu, 22px);
    background-color: var(--lg-glass-bg-solid);
    box-shadow:
      var(--lg-glass-shadow),
      inset 0 0 0 0.5px var(--lg-glass-hairline);
    color: var(--lg-label);
    animation: menu-in 0.16s ease-out;
    transform-origin: top right;
  }

  @supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .menu-sheet {
      background-color: var(--lg-glass-bg);
      -webkit-backdrop-filter: var(--lg-blur);
      backdrop-filter: var(--lg-blur);
    }
  }

  @keyframes menu-in {
    from {
      opacity: 0;
      transform: scale(0.94);
    }
  }

  button {
    all: unset;
    box-sizing: border-box;
    cursor: pointer;
  }

  .quick-actions {
    display: flex;
    gap: 6px;
  }

  .quick-actions button {
    flex: 1 1 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 64px;
    padding: 8px 4px;
    border-radius: 14px;
    background: var(--lg-fill-3);
    font-size: 0.75rem;
    text-align: center;
  }

  .quick-actions button:hover,
  .row:hover {
    background: var(--lg-fill-2);
  }

  .group {
    margin-top: 6px;
    padding-top: 6px;
    border-top: 0.5px solid var(--lg-separator);
  }

  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 44px;
    padding: 0 10px;
    border-radius: 10px;
  }

  .row.quality:hover {
    background: none;
  }

  .destructive {
    color: var(--lg-destructive, #ff3b30);
  }

  .segmented {
    flex: 1;
    display: flex;
    padding: 2px;
    border-radius: 9px;
    background: var(--lg-fill-3);
  }

  .segmented label {
    flex: 1;
    margin: 0;
    padding: 6px 0;
    border-radius: 7px;
    font-size: 0.78rem;
    text-align: center;
    cursor: pointer;
  }

  .segmented label.selected {
    background: var(--lg-glass-bg-solid);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
    font-weight: 600;
  }

  .segmented input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .menu-sheet {
      animation: none;
    }
  }

  @media (prefers-reduced-transparency: reduce) {
    .menu-sheet {
      background-color: var(--lg-glass-bg-solid);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }
  }
</style>
