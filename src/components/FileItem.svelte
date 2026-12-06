<script lang="ts" context="module">
  let remFactor: number = parseFloat(
    getComputedStyle(document.documentElement).fontSize
  );
</script>

<script lang="ts">
  import {
    config,
    currentFolder,
    playItem,
    playList,
    selectedCollection,
  } from "../state/stores";
  import { formatTime } from "../util/date";
  import { splitExtInName, splitTrackNumber } from "../util";
  import SfIcon from "./SfIcon.svelte";
  import SelectCheck from "./SelectCheck.svelte";
  import { longpress } from "../util/selection";
  import { FolderType } from "../types/enums";
  import type { AudioFileExt } from "../types/types";
  import { Scroller } from "../util/dom";
  import { slideAction } from "../util/browser";
  import { spring } from "svelte/motion";
  import { createEventDispatcher } from "svelte";

  export let file: AudioFileExt;
  export let position: number;
  export let container: HTMLElement;
  export let playFunction: (
    position: number,
    startPlay: boolean,
    time: number
  ) => void;
  /** Режим выбора удаления: тап отмечает трек вместо воспроизведения. */
  export let selecting = false;
  export let selected = false;
  export let selectionEnabled = false;

  $: scroller = container ? new Scroller(container) : null;
  let title: string;
  let baseName: string;
  let trackNumber: number;
  let formattedDuration: string;

  $: {
    const split = splitTrackNumber(splitExtInName(file).baseName, (file.meta?.tags as Record<string, unknown> | undefined)?.track);
    baseName = split.name;
    // Нет номера ни в теге, ни в имени — показываем порядок в списке.
    trackNumber = split.number ?? position + 1;
    title = preprocessTitle(file.meta?.tags);
    formattedDuration = formatTime(file.meta?.duration);
  }

  let elem: HTMLElement;
  const dispatch = createEventDispatcher<{ toggle: void }>();

  function preprocessTitle(tags: any) {
    let title = tags?.title;
    if (!title) return;
    if (title == baseName) return;
    if (title == baseName.replace("_", " ")) return;
    return title;
  }

  $: isPlaying =
    $playItem &&
    $playList &&
    $playItem.position === position &&
    $playItem.path === file.path &&
    $playList.folder === $currentFolder.value &&
    $currentFolder.type === FolderType.REGULAR &&
    $playList.collection === $selectedCollection;
  $: if (isPlaying && elem && scroller) {
    scroller.scrollToView(elem);
  }

  const DEFAULT_SPRING_PARAMS = { stiffness: 0.05, damping: 0.5 };
  const SLIDING_SPRING_PARAMS = { stiffness: 1, damping: 1 };
  let slidePct = spring(0, DEFAULT_SPRING_PARAMS);
  const slideActionIconSize = 2;
  let slideActionIconTop = 0;
  $: if (elem) {
    slideActionIconTop =
      (elem.clientHeight - remFactor * slideActionIconSize) / 2;
  }

  function handleSlide(evt: CustomEvent) {
    let delta = evt.detail.dx;
    delta = delta < 0 ? 0 : delta;
    let rel = delta / (elem.clientWidth / 2);
    $slidePct = rel > 1 ? 1 : rel;
  }
</script>

<!-- svelte-ignore a11y-click-events-have-key-events -->
<!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
<li
  bind:this={elem}
  class:active={isPlaying && !selecting}
  class:selected
  use:longpress={{ enabled: selectionEnabled && !selecting }}
  on:longpress
  on:click={(evt) => {
    if (selecting) {
      dispatch("toggle");
      return;
    }
    if (!$config.enableSlideInBrowser) {
      playFunction(position, true, 0);
    }
  }}
  use:slideAction={{ disabled: !$config.enableSlideInBrowser || selecting }}
  on:slidestart={(evt) => {
    $slidePct = 0;
    slidePct.stiffness = SLIDING_SPRING_PARAMS.stiffness;
    slidePct.damping = SLIDING_SPRING_PARAMS.damping;
  }}
  on:slidemove={handleSlide}
  on:slideend={(evt) => {
    if ($slidePct > 0.9999) {
      playFunction(position, true, 0);
    }
    slidePct.stiffness = DEFAULT_SPRING_PARAMS.stiffness;
    slidePct.damping = DEFAULT_SPRING_PARAMS.damping;
    $slidePct = 0;
  }}
>
  {#if $slidePct > 0}
    <div
      class="play-slide-action"
      style:opacity={$slidePct * $slidePct}
      style:top={`${slideActionIconTop}px`}
    >
      <span>
        <SfIcon name="play.circle" size="{slideActionIconSize}rem" />
      </span>
    </div>
  {/if}

  <div
    class="item"
    draggable="false"
    style:transform={`translateX(${1.15 * slideActionIconSize * $slidePct}rem)`}
  >
    {#if selecting}<SelectCheck checked={selected} />{/if}
    <!-- Колонка номера: у играющего трека вместо номера — значок. -->
    <div class="meta track-number">
      {#if isPlaying && !selecting}<span class="now-playing-indicator" aria-label="Сейчас играет"
          ><SfIcon name="play.fill" size="0.75rem" /></span
        >{:else}<span aria-label="Номер трека">{trackNumber}</span>{/if}
    </div>
    <div class="info">
      <h4 class="file-name">
        <div class="item-header" role="link">{baseName}</div>
      </h4>
      {#if title}
        <h6 class="title">{title}</h6>
      {/if}
    </div>
    <div class="meta time" aria-label="Длительность">{formattedDuration}</div>
    <div class="icons">
      {#if file.cached}
        <span aria-label="Сохранено в кэше"><SfIcon name="arrow.down.circle.fill" size="1.2em" /></span>
      {/if}
    </div>
  </div>
</li>

<style>
  li {
    border-radius: 10px;
  }

  li.active {
    background-color: var(--primary-focus);
  }

  .title {
    display: -webkit-box;
    margin-bottom: 0.1rem;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .play-slide-action {
    overflow-x: hidden;
    color: var(--primary);
    opacity: 1;
    position: absolute;
    z-index: 9999;
  }

  .item {
    /* li — flex-контейнер: без flex:1 строка сжимается по тексту и значок кэша не уходит вправо */
    flex: 1;
    display: flex;
    align-items: center;
    min-width: 0;
    background: transparent;
  }

  .track-number {
    flex: 0 0 2rem;
    justify-content: center;
    margin-right: 0.5rem;
  }

  .now-playing-indicator {
    display: inline-flex;
    color: var(--lg-accent, var(--primary));
  }

  .time {
    flex: 0 0 auto;
    margin-left: 0.75rem;
  }

  .icons {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 44px;
    min-height: 44px;
    margin-left: auto;
  }

  .info {
    flex: 1;
    min-width: 0;
    overflow: hidden;
  }

  .meta {
    display: flex;
    align-items: center;
    overflow: hidden;
    font-size: 0.8rem;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
  }

  .file-name {
    margin-bottom: 0;
    font-size: 1.06rem;
    font-weight: 400;
    line-height: 1.3;
  }

  .item-header {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
</style>
