<script lang="ts">
  import { createEventDispatcher, getContext } from "svelte";
  import type { Transcoding } from "../client";
  import {
    currentFolder,
    currentFolderProperties,
    group,
    selectedTranscoding,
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

  function toggleMenu() {
    if (!menuVisible) {
      // otherTheme возвращает цель переключения, поэтому показываем противоположное — текущую тему.
      themeLabel = otherTheme() === "dark" ? "светлая" : "тёмная";
    }
    menuVisible = !menuVisible;
  }

  function menuClick(evt) {
    menuVisible = false;
    // currentTarget: клик может попасть в иконку внутри ссылки
    const item = evt.currentTarget.dataset.menu;
    dispatch("menu", item);
  }
</script>

<div class="dropdown">
  <!-- svelte-ignore a11y-invalid-attribute -->
  <a
    href="#"
    class="menu-text"
    on:click|preventDefault={toggleMenu}
    aria-label="Menu"
    aria-expanded={menuVisible}
    bind:this={menuButton}
    id="main-menu-button">Меню</a
  >
  {#if menuVisible}
    <!-- svelte-ignore a11y-click-events-have-key-events -->
    <!-- svelte-ignore a11y-no-static-element-interactions -->
    <div class="menu-scrim" on:click={() => (menuVisible = false)}></div>
    <div
      class="menu-popup"
      use:clickOutside={menuButton}
      on:outclick={() => (menuVisible = false)}
    >
      <aside class="dropdown-content" style={menuVisible ? "" : "display:none"}>
        <nav>
          <!-- svelte-ignore a11y-invalid-attribute -->
          <ul>
            <li>
              <a href="#" data-menu="import" on:click|preventDefault={menuClick}
                ><SfIcon name="square.and.arrow.down" size="1.4rem" />Импорт из VK</a
              >
            </li>
            {#if $group}
              <li>
                <a
                  href="#"
                  data-menu="recent"
                  on:click|preventDefault={menuClick}
                  ><SfIcon name="clock.arrow.circlepath" size="1.4rem" />Недавнее</a
                >
              </li>
            {/if}
            {#if $group && $currentFolder && $currentFolder.type === FolderType.REGULAR && $currentFolder.value !== "" && $currentFolderProperties.hasFiles}
              <li>
                <a
                  href="#"
                  data-menu="mark-read"
                  on:click|preventDefault={menuClick}
                  ><SfIcon name="checkmark.circle" size="1.4rem" />Папка прослушана</a
                >
              </li>
            {/if}
            <li class="section-title">Настройки</li>
            <li>
              <details>
                <summary
                  ><span class="summary-label"
                    ><SfIcon name="waveform" size="1.4rem" />Качество: {transcodingLabels[transcoding] ?? transcoding}</span
                  ><SfIcon name="chevron.right" size="0.9rem" /></summary
                >
                <ul>
                  {#each transcodingNames as transcodingName}
                    <li class="option">
                      <input
                        type="radio"
                        name="transcoding"
                        value={transcodingName}
                        id={"radio-" + transcodingName}
                        bind:group={transcoding}
                        on:change={updateTranscoding}
                      /><label for={"radio-" + transcodingName}
                        >{transcodingLabels[transcodingName] ?? transcodingName} {getBitrate(transcodingName)}</label
                      >
                    </li>
                  {/each}
                </ul>
              </details>
            </li>
            <li>
              <a
                href="#"
                data-menu="switch-theme"
                on:click|preventDefault={menuClick}
                ><SfIcon name="circle.lefthalf.filled" size="1.4rem" />Тема<span
                  class="menu-value">{themeLabel}</span
                ></a
              >
            </li>
            {#if cache}
              <li class="section-title">Кэш</li>
              <li>
                <a
                  href="#"
                  data-menu="download"
                  on:click|preventDefault={menuClick}
                  ><SfIcon name="arrow.down.circle" size="1.4rem" />Скачать папку</a
                >
              </li>
              <li>
                <a
                  href="#"
                  data-menu="clear-cache"
                  on:click|preventDefault={menuClick}
                  ><SfIcon name="trash" size="1.4rem" />Очистить кэш</a
                >
              </li>
            {/if}
            <li>
              <a href="#" data-menu="about" on:click|preventDefault={menuClick}
                ><SfIcon name="info.circle" size="1.4rem" />О программе</a
              >
            </li>
            <li>
              <a href="#" data-menu="logout" on:click|preventDefault={menuClick}
                ><SfIcon name="rectangle.portrait.and.arrow.right" size="1.4rem" />Выйти</a
              >
            </li>
          </ul>
        </nav>
      </aside>
    </div>
  {/if}
</div>

<style>
  summary {
    color: var(--primary);
  }

  summary:focus {
    color: var(--primary);
  }

  summary:hover {
    color: var(--primary-hover);
  }
  .option {
    padding-left: 1rem;
    font-size: 75%;
  }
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

  .dropdown-content a[data-menu] {
    display: flex !important;
    align-items: center;
    gap: 10px;
    min-height: 44px;
  }

  .section-title {
    padding: 10px 16px 2px;
    margin: 0 6px;
    font-size: 0.72rem;
    color: var(--lg-label-2, #8e8e93);
  }

  .menu-scrim {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.24);
    z-index: 998;
  }

  .menu-popup {
    position: relative;
    z-index: 999;
  }

  .menu-value {
    margin-left: auto;
    padding-left: 1rem;
    color: var(--lg-label-2, #8e8e93);
    font-weight: 400;
  }

  details summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .summary-label {
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }

  .dropdown-content details > summary::after {
    display: none !important;
  }

  .dropdown-content {
    position: absolute;
    right: 0;
    background-color: var(--menu-background);
    min-width: 260px;
    box-shadow: 0px 8px 16px 0px var(--menu-shadow);
    z-index: 999;
  }

  /* iOS-меню: пункты от левого края, без дефолтного отступа списка */
  .dropdown-content ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .dropdown a {
    background-color: transparent !important;
  }

  @media only screen and (min-width: 768px) {
    .dropdown-content {
      min-width: 320px;
    }
  }
</style>
