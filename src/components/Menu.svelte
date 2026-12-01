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
  import ImportIcon from "svelte-material-icons/Download.svelte";
  import RecentIcon from "svelte-material-icons/History.svelte";
  import DoneIcon from "svelte-material-icons/CheckAll.svelte";
  import TranscodeIcon from "svelte-material-icons/ArrowCollapseVertical.svelte";
  import ThemeIcon from "svelte-material-icons/ThemeLightDark.svelte";
  import CacheIcon from "svelte-material-icons/BriefcaseDownloadOutline.svelte";
  import ClearIcon from "svelte-material-icons/DeleteOutline.svelte";
  import AboutIcon from "svelte-material-icons/InformationOutline.svelte";
  import LogoutIcon from "svelte-material-icons/Logout.svelte";
  import ChevronIcon from "svelte-material-icons/ChevronRight.svelte";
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
    on:click|preventDefault={() => (menuVisible = !menuVisible)}
    aria-label="Menu"
    aria-expanded={menuVisible}
    bind:this={menuButton}
    id="main-menu-button">Меню</a
  >
  {#if menuVisible}
    <div
      use:clickOutside={menuButton}
      on:outclick={() => (menuVisible = false)}
    >
      <aside class="dropdown-content" style={menuVisible ? "" : "display:none"}>
        <nav>
          <!-- svelte-ignore a11y-invalid-attribute -->
          <ul>
            <li>
              <a href="#" data-menu="import" on:click|preventDefault={menuClick}
                ><ImportIcon size="1.1rem" />Импорт из VK</a
              >
            </li>
            {#if $group}
              <li>
                <a
                  href="#"
                  data-menu="recent"
                  on:click|preventDefault={menuClick}
                  ><RecentIcon size="1.1rem" />Недавнее</a
                >
              </li>
            {/if}
            {#if $group && $currentFolder && $currentFolder.type === FolderType.REGULAR && $currentFolder.value !== "" && $currentFolderProperties.hasFiles}
              <li>
                <a
                  href="#"
                  data-menu="mark-read"
                  on:click|preventDefault={menuClick}
                  ><DoneIcon size="1.1rem" />Папка прослушана</a
                >
              </li>
            {/if}
            <li class="section-title">Настройки</li>
            <li>
              <details>
                <summary
                  ><span class="summary-label"
                    ><TranscodeIcon size="1.1rem" />Качество ({transcoding})</span
                  ><ChevronIcon size="1rem" /></summary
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
                        >{transcodingName} {getBitrate(transcodingName)}</label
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
                ><ThemeIcon size="1.1rem" />Тема: {otherTheme() === "dark"
                  ? "тёмная"
                  : "светлая"}</a
              >
            </li>
            {#if cache}
              <li class="section-title">Кэш</li>
              <li>
                <a
                  href="#"
                  data-menu="download"
                  on:click|preventDefault={menuClick}
                  ><CacheIcon size="1.1rem" />Скачать папку</a
                >
              </li>
              <li>
                <a
                  href="#"
                  data-menu="clear-cache"
                  on:click|preventDefault={menuClick}
                  ><ClearIcon size="1.1rem" />Очистить кэш</a
                >
              </li>
            {/if}
            <li>
              <a href="#" data-menu="about" on:click|preventDefault={menuClick}
                ><AboutIcon size="1.1rem" />О программе</a
              >
            </li>
            <li>
              <a href="#" data-menu="logout" on:click|preventDefault={menuClick}
                ><LogoutIcon size="1.1rem" />Выйти</a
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
    height: 36px;
    padding: 0 14px;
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
  }

  .section-title {
    padding: 10px 16px 2px;
    margin: 0 6px;
    font-size: 0.72rem;
    color: var(--lg-label-3, rgba(235, 235, 245, 0.3));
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

  .dropdown-content {
    position: absolute;
    right: 0;
    background-color: var(--menu-background);
    min-width: 260px;
    box-shadow: 0px 8px 16px 0px var(--menu-shadow);
    z-index: 999;
    padding-left: 1rem;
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
