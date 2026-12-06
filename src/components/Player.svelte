<script lang="ts">
  import {
    createEventDispatcher,
    getContext,
    onDestroy,
    onMount,
    tick,
  } from "svelte";
  import type {
    Cache,
    CachedItem,
    CacheEvent,
    PrefetchRequest,
  } from "../cache";
  import { EventType } from "../cache";
  import SfIcon from "./SfIcon.svelte";

  import {
    config,
    apiConfig,
    playItem,
    playList,
    positionWsApi,
    positionsApi,
    selectedCollection,
  } from "../state/stores";
  import { FolderType, NavigateTarget, StorageKeys } from "../types/enums";
  import { PlayItem } from "../types/play-item";
  import { formatTime, formatTimeAgo } from "../util/date";
  import { splitExtInName, splitPath, splitRootPath, splitUrl, splitTrackNumber } from "../util";
  import { Throttler } from "../util/events";
  import { getLocationPath } from "../util/browser";
  import { calculateAutorewind } from "../util/play";
  import ConfirmDialog from "./ConfirmDialog.svelte";
  import { PositionExtraApi } from "../client-position/extra-api";
  import type { Position } from "../client";

  const fileIconSize = "1.5rem";
  const controlSize = "28px";
  const previousNextSize = "32px";
  const playControlSize = "64px";
  const playbackRates = [0.75, 1, 1.25, 1.5, 2];
  let showRemainingTime = true;
  const MEDIA_ERRORS = [
    "MEDIA_ERR_ABORTED",
    "MEDIA_ERR_NETWORK",
    "MEDIA_ERR_DECODE",
    "MEDIA_ERR_SRC_NOT_SUPPORTED",
  ];

  const codeName = (code: number) => {
    if (code > 0 && code <= MEDIA_ERRORS.length) return MEDIA_ERRORS[code - 1];
    else return `UNKNOWN_${code}`;
  };

  function playerError() {
    progressValueChanging = false;
    const e = player.error;
    console.error("Player error", e);
    const msg = e.message
      ? `${codeName(e.code)} : ${e.message}`
      : codeName(e.code);
    alert(`Player Error: ${msg}, will reload window`);
    window.location.reload();
  }

  const dispatch = createEventDispatcher();
  const cache: Cache = getContext("cache");

  let nowPlaying = false;

  let duration: number;
  let expectedDuration: number;
  // TODO: This is WA, as ADTS with aac does not provide correct duration when cached.
  $: if (
    isFinite(duration) &&
    (!mime.startsWith("audio/m4b") || transcoded) &&
    duration > expectedDuration
  ) {
    expectedDuration = duration;
  }
  $: formattedDuration = formatTime(expectedDuration);
  let timeOffset = 0;
  let playbackTime: number;

  let currentTime: number;
  $: {
    currentTime = timeOffset + playbackTime;
  }
  function setCurrentTime(val: number, resetOffset = false) {
    if (resetOffset) timeOffset = 0;
    try {
      player.currentTime = val - timeOffset;
      progressValue = val;
    } catch (e) {
      console.error(
        `Cannot set currentTime, val=${val}, offset=${timeOffset}: ${e}`,
      );
    }
  }

  let paused: boolean;
  $: {
    const state = paused == null ? "none" : paused ? "paused" : "playing";
    if (navigator.mediaSession) navigator.mediaSession.playbackState = state;
  }
  export const pause = () => {
    paused = true;
  };
  let preparingPlayback = false;
  let wantPlay = false;

  let player: HTMLAudioElement;
  let playbackRate: number = Number(
    localStorage.getItem(StorageKeys.PLAYBACK_SPEED) || 1.0,
  );

  function onPlayStarted() {
    autorewind();
    ensureAudioAnalyser();
    if (analyserCtx && analyserCtx.state === "suspended") {
      analyserCtx.resume().catch(() => {});
    }
    startBgLoop();
  }

  // --- Аудио-реактивный фон: градиент пульсирует в такт музыке ---
  let analyserCtx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let freqData: Uint8Array<ArrayBuffer> | null = null;
  let bgRafId = 0;
  let bgLastUpdate = 0;
  const bgLevels = { bass: 0, mid: 0, treble: 0 };

  function ensureAudioAnalyser() {
    if (analyser || !player) return;
    try {
      analyserCtx = new AudioContext();
      // Звук теперь идёт через Web Audio graph — обязательно выводим в destination
      const source = analyserCtx.createMediaElementSource(player);
      analyser = analyserCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.45;
      source.connect(analyser);
      analyser.connect(analyserCtx.destination);
      freqData = new Uint8Array(analyser.frequencyBinCount);
    } catch (e) {
      console.warn("Audio-reactive background unavailable", e);
      analyser = null;
      analyserCtx = null;
    }
  }

  function startBgLoop() {
    if (bgRafId || !analyser) return;
    bgRafId = requestAnimationFrame(bgLoop);
  }

  function bgLoop(ts: number) {
    bgRafId = 0;
    if (!analyser || !freqData) return;
    // ~30 кадров/с — отзывчивая пульсация без лишней нагрузки
    if (ts - bgLastUpdate < 33) {
      bgRafId = requestAnimationFrame(bgLoop);
      return;
    }
    bgLastUpdate = ts;

    let targetBass = 0;
    let targetMid = 0;
    let targetTreble = 0;
    if (!paused) {
      analyser.getByteFrequencyData(freqData);
      const n = freqData.length;
      const avg = (from: number, to: number) => {
        let sum = 0;
        for (let i = from; i < to; i++) sum += freqData[i];
        return sum / ((to - from) * 255);
      };
      // Усиление с компрессией и контрастом: пики бьют в потолок,
      // тишина быстро проваливается — отрывистая пульсация
      const boost = (v: number) => Math.min(1, Math.pow(v * 2.8, 0.9));
      targetBass = boost(avg(1, Math.floor(n * 0.12)));
      targetMid = boost(avg(Math.floor(n * 0.12), Math.floor(n * 0.5)));
      targetTreble = boost(avg(Math.floor(n * 0.5), n));
    }

    // Асимметричное сглаживание: резкая атака, быстрое спадание
    const follow = (cur: number, target: number) =>
      cur + (target - cur) * (paused ? 0.1 : target > cur ? 0.7 : 0.22);
    bgLevels.bass = follow(bgLevels.bass, targetBass);
    bgLevels.mid = follow(bgLevels.mid, targetMid);
    bgLevels.treble = follow(bgLevels.treble, targetTreble);

    const level = Math.min(
      1,
      bgLevels.bass * 0.5 + bgLevels.mid * 0.35 + bgLevels.treble * 0.3,
    );
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty("--bg-bass", bgLevels.bass.toFixed(3));
    rootStyle.setProperty("--bg-mid", bgLevels.mid.toFixed(3));
    rootStyle.setProperty("--bg-treble", bgLevels.treble.toFixed(3));
    rootStyle.setProperty("--bg-level", level.toFixed(3));

    const settled =
      paused &&
      Math.max(bgLevels.bass, bgLevels.mid, bgLevels.treble) < 0.015;
    if (settled) {
      rootStyle.setProperty("--bg-bass", "0");
      rootStyle.setProperty("--bg-mid", "0");
      rootStyle.setProperty("--bg-treble", "0");
      rootStyle.setProperty("--bg-level", "0");
    } else {
      bgRafId = requestAnimationFrame(bgLoop);
    }
  }

  function onPlayPaused() {
    localStorage.setItem(StorageKeys.LAST_PAUSE, Date.now().toString());
  }

  $: if (player) {
    if (playbackRate) {
      player.defaultPlaybackRate = playbackRate;
      localStorage.setItem(StorageKeys.PLAYBACK_SPEED, playbackRate.toString());
    }

    player.addEventListener("play", onPlayStarted);
    player.addEventListener("pause", onPlayPaused);
  }

  let volume: number = Number(
    localStorage.getItem(StorageKeys.PLAYBACK_VOLUME) || 1.0,
  );

  $: {
    localStorage.setItem(StorageKeys.PLAYBACK_VOLUME, volume.toString());
  }

  let fileDisplayName = "";
  let filePath: string;
  let folder = "";
  let folderPosition = 0;
  let collection: number;
  let transcoded: boolean = false;
  let cached: boolean = false;
  let mime: string;
  $: coverUrl =
    filePath && collection != null
      ? `${$apiConfig.basePath}/${collection}/cover/${encodeURIComponent(filePath)}`
      : "";

  // Трек без APIC: показываем обложку папки альбома (cover.* через /icon/), иначе заглушку.
  $: folderCoverUrl =
    $playList?.hasImage && folder && collection != null
      ? `${$apiConfig.basePath}/${collection}/icon/${encodeURIComponent(folder)}`
      : "";

  function hideBrokenCover(event: Event) {
    const img = event.currentTarget as HTMLImageElement;
    if (folderCoverUrl && !img.dataset.fallback) {
      img.dataset.fallback = "1";
      img.src = folderCoverUrl;
      return;
    }
    img.style.display = "none";
  }

  let progressValue = 0;
  let progressValueChanging = false;

  const handleProgressMouseUp = () => {
    if (progressValueChanging) {
      window.removeEventListener("mouseup", handleProgressMouseUp);
      window.removeEventListener("touchend", handleProgressMouseUp);
      window.requestAnimationFrame(() => {
        // on recent Chrome range value is sometime updated in next animation frame
        jumpTime(progressValue);
        setTimeout(() => {
          progressValueChanging = false;
        }, 200);
      });
    }
  };

  const handleProgressMouseDown = () => {
    progressValueChanging = true;
    window.addEventListener("mouseup", handleProgressMouseUp);
    window.addEventListener("touchend", handleProgressMouseUp);
  };

  $: formattedCurrentTime = formatTime(progressValue);
  $: formattedRemainingTime = `-${formatTime(Math.max((expectedDuration || 0) - progressValue, 0))}`;
  $: progressFill = `${Math.min(100, Math.max(0, (progressValue / Math.max(expectedDuration || 0, 1)) * 100))}%`;
  $: volumeFill = `${Math.min(100, Math.max(0, volume * 100))}%`;

  function cyclePlaybackRate() {
    const currentIndex = playbackRates.findIndex((rate) => Math.abs(rate - playbackRate) < 0.01);
    playbackRate = playbackRates[(currentIndex + 1) % playbackRates.length];
  }

  function formatPlaybackRate(rate: number) {
    return `${rate.toLocaleString("ru-RU")}×`;
  }

  const lastPositionThrottler = new Throttler((_time: number) => {
    localStorage.setItem(StorageKeys.LAST_POSITION, currentTime.toString());
    reportPosition();
  }, 250);

  $: if (currentTime != undefined && isFinite(currentTime)) {
    if (!progressValueChanging) {
      progressValue = currentTime;
    }
    updateMediaSessionState();
    lastPositionThrottler.throttle(currentTime);
  }

  function prepareSeekUrl(url: string, time: number) {
    const newUrl = url + `&seek=${time}`;
    timeOffset = time;
    return newUrl;
  }
  async function loadTime(time: number, startPlayback = false) {
    console.debug(`Seeking time on url ${$playItem.url} to time ${time}`);
    const newUrl = prepareSeekUrl($playItem.url, time);
    let wasPlaying = !paused;
    //player.src = null;
    player.src = newUrl;
    //player.load()
    player.currentTime = 0;
    if (wasPlaying || startPlayback) {
      await playPlayer();
    }
  }

  const safeToSeekInPlayer = (time: number) => {
    let diff = time - currentTime;
    for (let i = 0; i < player.buffered.length; i++) {
      const start = timeOffset + player.buffered.start(i);
      const end = timeOffset + player.buffered.end(i);
      // console.debug(`Checking buffer star ${start} end ${end} for time ${time}`);
      if (start <= time && time <= end) {
        return true;
      } else if (time < start && diff < 0) {
        const newDiff = time - start;
        if (newDiff > diff) diff = newDiff;
      } else if (time > end && diff > 0) {
        const newDiff = time - end;
        if (newDiff < diff) diff = newDiff;
      }
    }

    return !(isNaN(diff) || diff < 0 || diff > $config.transcodingJumpLimit);
  };

  function jumpTime(time: number) {
    if (transcoded && !cached) {
      // can move only to already buffered or slightly beyond
      // otherwise use seek on server
      if (safeToSeekInPlayer(time)) {
        setCurrentTime(time);
      } else {
        // maybe file was cached meanwhile
        if (cache) {
          const cachedItem = cache
            .getCachedUrl($playItem.url)
            .then((cachedItem) => {
              if (cachedItem) {
                switchCurrentToCached(cachedItem, false, time);
              } else {
                loadTime(time);
              }
            });
        } else {
          loadTime(time);
        }
      }
    } else {
      setCurrentTime(time);
    }
  }

  function jumpTimeRelative(amt: number) {
    return (evt) => {
      let toTime = progressValue + amt;
      if (toTime < 0) {
        toTime = 0;
      } else if (paused && toTime > expectedDuration) {
        toTime = expectedDuration;
      }
      jumpTime(toTime);
    };
  }

  function reportPosition(force?: boolean) {
    if ((paused && !force) || isNaN(currentTime)) return;
    const fullPath = `/${collection}/${filePath}`;
    $positionWsApi.enqueuePosition(fullPath, currentTime);
  }

  async function startPlay(item: PlayItem): Promise<void> {
    if (item && player) {
      let source;
      if (item.cached) {
        const cachedItem = await cache?.getCachedUrl(item.url);
        if (cachedItem) {
          source = cachedItem.cachedUrl;
          console.debug("Playing cached item", source);
          cached = true;
        } else {
          console.warn("Item was removed from cache");
          cached = false;
          source = item.url;
        }
      } else {
        //const url = item.createMediaSourceUrl();
        source = item.url;
        cached = false;
      }
      timeOffset = 0;
      if (
        !cached &&
        item.transcoded &&
        item.time > $config.transcodingJumpLimit
      ) {
        source = prepareSeekUrl(source, item.time);
      }

      player.src = source;
      localStorage.setItem(StorageKeys.LAST_FILE, item.path);

      if (item.time != null && isFinite(item.time)) {
        setCurrentTime(item.time);
      }
      expectedDuration = item.duration;
      duration = 0;
      fileDisplayName = splitTrackNumber(splitExtInName(item).baseName).name;
      filePath = item.path;
      folderPosition = item.position;
      transcoded = item.transcoded;
      mime = item.mime;
      folder = $playList.folder;
      collection = $playList.collection;

      if (item.startPlay) {
        await safePlayPlayer(true);
        reportPosition();
      } else {
        paused = true;
        wantPlay = false;
      }
      await updateMediaSessionMetadata(item);
    }
  }

  async function signUrl(path: string): Promise<string> {
    const url = `${$apiConfig.basePath}/sign-path`;
    const resp = await fetch(url, {
      method: "POST",
      credentials: "include",
      mode: "cors",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ path }),
    });
    let data = await resp.json();
    return `exp=${data.exp}&sig=${data.sig}`;
  }

  async function updateMediaSessionMetadata(item: PlayItem) {
    document.title = `${fileDisplayName} (${item.path})`;
    if ("mediaSession" in navigator) {
      let icon = "favicon.png";
      if ($playList.hasImage) {
        const iconPath = `/pub-icon/${$selectedCollection}/${$playList.folder}`;
        try {
          const signatureQuery = await signUrl(iconPath);
          icon = `${$apiConfig.basePath}/pub-icon/${$selectedCollection}/${encodeURIComponent($playList.folder)}?${signatureQuery}`;
          console.debug("Setting icon to", icon);
        } catch (e) {
          console.error("Error signing icon path", iconPath, e);
        }
      }
      const { root: artist, path: album } = splitRootPath(
        splitPath(item.path).folder,
      );
      navigator.mediaSession.setPositionState(null);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: fileDisplayName,
        album,
        artist,
        artwork: [{ src: icon, type: "image/png" }],
      });

      navigator.mediaSession.setActionHandler(
        "seekbackward",
        jumpTimeRelative(-$config.jumpBackTime),
      );
      navigator.mediaSession.setActionHandler(
        "seekforward",
        jumpTimeRelative($config.jumpForwardTime),
      );
      //navigator.mediaSession.setActionHandler('seekto', function() { /* Code excerpted. */ });
      navigator.mediaSession.setActionHandler("previoustrack", playPrevious);
      navigator.mediaSession.setActionHandler("nexttrack", playNext);
    }
  }

  function updateMediaSessionState() {
    if (
      isFinite(currentTime) &&
      isFinite(duration) &&
      currentTime <= duration
    ) {
      navigator.mediaSession?.setPositionState({
        duration,
        playbackRate: player.playbackRate,
        position: currentTime,
      });
    }
  }

  let cacheAheadTimer: number;
  const unsubscribePlayItem = playItem.subscribe(startPlay);
  const unsubscribePlayList = playList.subscribe((pl) => {
    if (pl.folder != folder || pl.collection != collection) {
      window.clearTimeout(cacheAheadTimer);
    }
  });

  function tryCacheAhead(pos: number, currentCached = false) {
    if (cacheAheadTimer) window.clearTimeout(cacheAheadTimer);
    const delay = Math.min(
      $config.cacheAheadDelay * 1000,
      (1000 * $playItem.duration) / 2,
    );

    if (delay == 0) {
      startCacheAhead(pos, currentCached);
    } else {
      cacheAheadTimer = window.setTimeout(
        startCacheAhead,
        delay,
        pos,
        currentCached,
      );
    }
  }

  function startCacheAhead(pos: number, currentCached = false) {
    if (!cache) return;
    const cacheAheadCount = $config.cacheAheadFiles;
    const preCaches: PrefetchRequest[] = [];
    for (let newPos = pos + 1; newPos <= pos + cacheAheadCount; newPos++) {
      if (newPos < $playList.files.length) {
        const nextFile = $playList.files[newPos];
        if (!nextFile.cached) {
          const item = new PlayItem({
            file: nextFile,
            collection,
            position: newPos,
          });
          preCaches.push({
            url: item.url,
            folderPosition: item.position,
            lowPriority: false,
          });
        }
      }
    }
    if (!currentCached || preCaches.length) {
      cache.ensureStarted();
    }

    if (cache && preCaches.length) {
      cache.cacheAhead(preCaches, {
        url: $playItem.url,
        folderPosition: $playItem.position,
      });
    }
  }

  function updateCurrentlyPlaying(evt: CacheEvent) {
    if (!cached && evt.kind === EventType.FileCached) {
      const { collection: cachedCollection, path: cachedPath } = splitUrl(
        evt.item.originalUrl,
        getLocationPath(),
      );
      if (
        cachedCollection === collection &&
        cachedPath === filePath &&
        (paused || $config.enableEagerSwitchToCached)
      ) {
        switchCurrentToCached(evt.item, paused);
      }
    }
  }

  cache?.addListener(updateCurrentlyPlaying);

  function switchCurrentToCached(
    cachedItem: CachedItem,
    keepPaused = false,
    atTime?: number,
  ) {
    console.debug(
      `Current file ${$playItem.url} switched to cached on url ${cachedItem.cachedUrl}`,
    );
    const pos = atTime !== undefined ? atTime : currentTime;
    player.src = cachedItem.cachedUrl;
    cached = true;
    // $playItem.cached = true;
    if (!keepPaused) {
      progressValueChanging = true;
      playPlayer();
      player.addEventListener(
        "canplay",
        (evt) => {
          progressValueChanging = false;
          setCurrentTime(pos, true);
        },
        { once: true },
      );
    } else {
      setCurrentTime(pos, true);
    }
  }

  async function playPlayer() {
    try {
      preparingPlayback = true;
      await player.play();
    } catch (e) {
      console.error("Playback start failed because of error", e);
    }
    preparingPlayback = false;
  }

  async function safePlayPlayer(coldStart = false) {
    wantPlay = true;
    // might get cached in the meantime
    if (!cached) {
      const cachedItem = await cache?.getCachedUrl($playItem.url);
      if (cachedItem) {
        switchCurrentToCached(cachedItem, true);
      }
    }

    if (
      !coldStart &&
      transcoded &&
      !cached &&
      progressValue > $config.transcodingJumpLimit
    ) {
      if (safeToSeekInPlayer(progressValue)) {
        await playPlayer();
      } else {
        console.debug(`Should seek to position ${progressValue}`);
        await loadTime(progressValue, true);
      }
    } else {
      await playPlayer();
    }
    tryCacheAhead(folderPosition, cached);
  }

  async function playPause() {
    if (paused) {
      console.log("STARTED PLAYING", $playItem);
      if (await checkLastPosition()) {
        // Will use different position and thus different mean to start playing
        return;
      }
      reportPosition(true);
      await safePlayPlayer();
    } else {
      reportPosition(true);
      wantPlay = false;
      player.pause();
      preparingPlayback = false;
      window.clearTimeout(cacheAheadTimer);
    }
  }

  let newerPosition: Position | null = null;

  async function checkLastPosition(): Promise<boolean> {
    if (
      !$positionsApi ||
      !$config.enableCheckLatestPosition ||
      !navigator.onLine
    )
      return;
    // this is hack because generated API missed that function
    try {
      const position = await (
        ($positionsApi as any).extra as PositionExtraApi
      ).checkPositionForFolder($playList.collection, $playList.folder);

      console.log("Last position check", position);
      const lastLocalPause =
        parseInt(localStorage.getItem(StorageKeys.LAST_PAUSE)) || 0;

      const timeTolerance = $config.positionReportingPeriod * 1500;

      if (
        position &&
        $playList &&
        $playItem &&
        position.folder === $playList.folder &&
        position.timestamp > lastLocalPause + timeTolerance
      ) {
        const positionPath = position.folder + "/" + position.file;
        const idx = $playList.files.findIndex((f) => f.path === positionPath);
        if (idx < 0) {
          console.warn(
            "Last position file not found in playlist",
            position.file,
          );
          return;
        }

        if (
          $playItem.path === positionPath &&
          Math.abs(currentTime - position.position) < timeTolerance / 1000
        ) {
          return;
        }

        newerPosition = position;
        newerPositionDialog.toggleModal();
        const result = await newerPositionDialog.waitForDialog();
        if (result) {
          console.debug("Use newer position");
          const item = new PlayItem({
            file: $playList.files[idx],
            position: idx,
            startPlay: true,
            time: position.position,
          });

          $playItem = item;
          return true;
        }
      }
    } catch (e) {
      console.error("Last position check failed", e);
    }
  }

  function autorewind() {
    if ($config.autorewind && progressValue > 0) {
      const lastPosition =
        Number(localStorage.getItem(StorageKeys.LAST_POSITION)) || 0;
      const lastTimestamp =
        Number(localStorage.getItem(StorageKeys.LAST_PAUSE)) || Date.now();
      const diff = Math.abs(progressValue - lastPosition); // used for sanity check, if we are in synch
      const offset = calculateAutorewind(lastTimestamp);
      if (offset > 0 && diff <= 1) {
        let newTime = progressValue - offset;
        if (newTime < timeOffset) newTime = timeOffset;
        if (
          cached ||
          !transcoded ||
          (transcoded && safeToSeekInPlayer(newTime))
        ) {
          console.debug("Autorewind to " + newTime);
          setCurrentTime(newTime, false);
        }
      }
    }
  }

  function tryNextFile() {
    if (currentTime < expectedDuration - 60) {
      console.warn(
        `Playback ended at ${currentTime} before expected duration ${expectedDuration}, maybe problem with cached version`,
      );
    } else {
      console.debug(`File ${$playItem.name} on ${$playItem.path} finished`);
    }
    if (wantPlay) {
      const nextPosition = $playItem.position + 1;
      playPosition(nextPosition);
      // This is a hack to stabilize transitions on Chromium, where finished is fired twice sometimes
      if ($config.cacheAheadDelay > 0) {
        const wasPlay = wantPlay;
        wantPlay = false;
        window.setTimeout(() => (wantPlay = wasPlay), 100);
      }
    }
  }

  function playPosition(nextPosition: number, startPlay = true) {
    if (nextPosition >= 0 && nextPosition < $playList.files.length) {
      const nextFile = $playList.files[nextPosition];
      const item = new PlayItem({
        file: nextFile,
        position: nextPosition,
        startPlay,
        collection: $playList.collection,
        time: 0,
      });
      $playItem = item;
    }
  }

  function navigateToFolder() {
    nowPlaying = false;
    dispatch("navigate", NavigateTarget.PLAYLIST_FOLDER);
  }

  function locateFile() {
    nowPlaying = false;
    dispatch("navigate", NavigateTarget.PLAY_ITEM);
  }

  function playPrevious() {
    playPosition($playItem.position - 1, !paused);
  }

  function playNext() {
    playPosition($playItem.position + 1, !paused);
  }

  // handle arrows and space
  // play and forward and rewind by keys
  let longerJump = false;
  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("keyup", handleKeyUp);

  function handleKeyUp(evt: KeyboardEvent) {
    if (evt.key === "Shift") {
      longerJump = false;
    }
  }

  function handleKeyDown(evt: KeyboardEvent) {
    if (evt.key === "Shift") {
      longerJump = true;
      return;
    }
    const multiplier = longerJump ? 5 : 1;

    if (evt.key === "MediaPause" || evt.key === "MediaStop") {
      pause();
      return;
    }

    if (evt.key === "MediaPlay") {
      if (paused) playPause();
      return;
    }

    if (evt.key == "MediaPlayPause") {
      playPause();
    }

    if (evt.key === "MediaTrackNext") {
      playNext();
      return;
    }
    if (evt.key == "MediaTrackPrevious") {
      playPrevious();
      return;
    }

    // disable for certain elements where keys plays a role
    if (
      (!["INPUT", "SELECT", "TEXTAREA"].includes(
        (evt.target as HTMLElement).tagName,
      ) ||
        (evt.target instanceof HTMLInputElement &&
          evt.target.classList.contains("allow-global-keys"))) &&
      ["ArrowLeft", "ArrowRight", " "].includes(evt.key)
    ) {
      evt.preventDefault();
      evt.stopPropagation();

      if (evt.key === "ArrowRight") {
        jumpTimeRelative($config.jumpForwardTime * multiplier)(null);
      } else if (evt.key == "ArrowLeft") {
        jumpTimeRelative(-$config.jumpBackTime * multiplier)(null);
      } else if (evt.key == " ") {
        playPause();
      }
      return false;
    }
  }

  onMount(async () => {
    if ($playItem) {
      await startPlay($playItem);
    }
  });

  onDestroy(() => {
    unsubscribePlayItem();
    unsubscribePlayList();
    window.removeEventListener("mouseup", handleProgressMouseUp);
    window.removeEventListener("touchend", handleProgressMouseUp);
    window.removeEventListener("keydown", handleKeyDown);
    window.removeEventListener("keyup", handleKeyUp);
    cache?.removeListener(updateCurrentlyPlaying);
    player?.removeEventListener("play", onPlayStarted);
    if (bgRafId) cancelAnimationFrame(bgRafId);
    bgRafId = 0;
    analyserCtx?.close().catch(() => {});
    analyserCtx = null;
    analyser = null;
    player?.removeEventListener("pause", onPlayPaused);
  });

  let newerPositionDialog: ConfirmDialog;

  // Оверлей Now Playing выносим в <body>: у панели-пилюли есть
  // backdrop-filter, а такой предок ломает position: fixed у потомков
  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return {
      destroy() {
        node.parentNode?.removeChild(node);
      },
    };
  }
</script>

<!-- Весь мини-плеер открывает полный плеер; кнопки управления останавливают всплытие. -->
<!-- role="button" на контейнере не ставим: Pico красит такие элементы как кнопки,
     а внутри есть свои кнопки. С клавиатуры плеер открывается через .mini-meta. -->
<!-- svelte-ignore a11y-click-events-have-key-events -->
<!-- svelte-ignore a11y-no-static-element-interactions -->
<div class="mini-player" on:click={() => (nowPlaying = true)}>
  <div class="mini-progress" aria-hidden="true">
    <div
      class="mini-progress-fill"
      style="width: {Math.min(
        100,
        (progressValue / Math.max(expectedDuration || 1, 1)) * 100,
      )}%"
    ></div>
  </div>
  <div class="cover-thumb" aria-hidden="true">
    {#if coverUrl}
      {#key coverUrl}
        <img src={coverUrl} alt="" on:error={hideBrokenCover} />
      {/key}
    {/if}
  </div>
  <!-- svelte-ignore a11y-no-noninteractive-tabindex -->
  <div
    class="mini-meta"
    tabindex="0"
    aria-label="Открыть полный плеер"
    on:keydown={(evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.preventDefault();
        nowPlaying = true;
      }
    }}
  >
    <strong class="mini-title">{fileDisplayName}</strong>
    <small class="mini-sub">{folder}</small>
  </div>
  <audio
    preload="none"
    crossorigin="use-credentials"
    bind:duration
    bind:currentTime={playbackTime}
    bind:paused
    bind:volume
    bind:playbackRate
    bind:this={player}
    on:error={playerError}
    on:ended={tryNextFile}
  />
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <!-- svelte-ignore a11y-no-static-element-interactions -->
  <div class="mini-buttons" on:click|stopPropagation on:keydown|stopPropagation>
    <!-- svelte-ignore a11y-click-events-have-key-events -->
    <span
      tabindex="0"
      role="button"
      aria-label={paused ? "Play" : "Pause"}
      class="control-button button-like"
      class:blink={preparingPlayback}
      on:click={playPause}
    >
      {#if paused}<SfIcon name="play.fill" size="34px" />{:else}<SfIcon name="pause.fill" size="34px" />{/if}
    </span>
    <!-- svelte-ignore a11y-click-events-have-key-events -->
    <span
      tabindex="0"
      role="button"
      aria-label="Next"
      class="control-button button-like"
      on:click={playNext}
    >
      <SfIcon name="forward.fill" size="34px" />
    </span>
  </div>
</div>

<svelte:window
  on:keydown={(evt) => {
    if (nowPlaying && evt.key === "Escape") nowPlaying = false;
  }}
/>

{#if nowPlaying}
  <div class="now-playing" use:portal role="dialog" aria-modal="true" aria-label="Сейчас играет">
    <!-- svelte-ignore a11y-click-events-have-key-events -->
    <span
      class="np-close button-like"
      role="button"
      tabindex="0"
      aria-label="Скрыть плеер"
      on:click={() => (nowPlaying = false)}
    >
      <SfIcon name="chevron.down" size="28px" />
    </span>

    <div class="np-cover" aria-hidden="true">
      {#if coverUrl}
        {#key coverUrl}
          <img src={coverUrl} alt="" on:error={hideBrokenCover} />
        {/key}
      {/if}
    </div>

    <div class="np-meta">
      <!-- svelte-ignore a11y-click-events-have-key-events -->
      <div
        class="np-title link-like"
        role="link"
        tabindex="0"
        aria-label="Показать файл в списке"
        on:click={locateFile}
      >
        {fileDisplayName}
      </div>
      <!-- svelte-ignore a11y-click-events-have-key-events -->
      <div
        class="np-sub link-like"
        role="link"
        tabindex="0"
        aria-label="Перейти к папке"
        on:click={navigateToFolder}
      >
        {folder}
      </div>
    </div>

    <div class="player np-block">
      <div class="play-time" aria-label="Прошло времени">
        {formattedCurrentTime}
      </div>
      <div class="progress">
        <div class="progress-bar">
          <input
            class="allow-global-keys filled-range"
            type="range"
            id="playback-progress"
            min="0"
            max={expectedDuration}
            bind:value={progressValue}
            style:--fill={progressFill}
            on:mousedown={handleProgressMouseDown}
            on:touchstart={handleProgressMouseDown}
            aria-label="Позиция воспроизведения"
            aria-valuetext={`${formattedCurrentTime} из ${formattedDuration}`}
            on:keydown={(evt) => evt.preventDefault()}
          />
        </div>
      </div>
      <button
        type="button"
        class="total-time"
        aria-label={showRemainingTime ? "Показать общую длительность" : "Показать оставшееся время"}
        on:click={() => (showRemainingTime = !showRemainingTime)}
      >
        {showRemainingTime ? formattedRemainingTime : formattedDuration}
      </button>
    </div>

    <div class="controls-bar np-block">
      <div class="player-controls">
        <!-- svelte-ignore a11y-click-events-have-key-events -->
        <span
          tabindex="0"
          role="button"
          aria-label="Предыдущий трек"
          class="control-button button-like"
          on:click={playPrevious}
        >
          <SfIcon name="backward.fill" size={previousNextSize} />
        </span>
        <!-- svelte-ignore a11y-click-events-have-key-events -->
        <span
          tabindex="0"
          role="button"
          aria-label="Назад на 15 секунд"
          class="control-button button-like"
          title="Можно также использовать клавишу со стрелкой влево"
          on:click={jumpTimeRelative(-$config.jumpBackTime)}
        >
          <SfIcon name="gobackward.15" size={controlSize} />
        </span>
        <!-- svelte-ignore a11y-click-events-have-key-events -->
        <span
          tabindex="0"
          role="button"
          aria-label={paused ? "Воспроизвести" : "Пауза"}
          title="Можно также использовать пробел"
          class="control-button button-like main-control"
          class:blink={preparingPlayback}
          on:click={playPause}
        >
          {#if paused}
            <SfIcon name="play.fill" size={playControlSize} />
          {:else}
            <SfIcon name="pause.fill" size={playControlSize} />
          {/if}
        </span>
        <!-- svelte-ignore a11y-click-events-have-key-events -->
        <span
          tabindex="0"
          role="button"
          aria-label="Вперёд на 15 секунд"
          class="control-button button-like"
          title="Можно также использовать клавишу со стрелкой вправо"
          on:click={jumpTimeRelative($config.jumpForwardTime)}
        >
          <SfIcon name="goforward.15" size={controlSize} />
        </span>
        <!-- svelte-ignore a11y-click-events-have-key-events -->
        <span
          tabindex="0"
          role="button"
          aria-label="Следующий трек"
          class="control-button button-like"
          on:click={playNext}
        >
          <SfIcon name="forward.fill" size={previousNextSize} />
        </span>
      </div>
    </div>

    <div class="extra-controls np-block">
      <div class="volume-control slider-control extra-control">
        <span><SfIcon name="speaker.wave.3.fill" size={fileIconSize} /></span>
        <input
          class="filled-range"
          tabindex="0"
          type="range"
          name="volume"
          id="volume"
          min="0"
          max="1"
          step="0.01"
          aria-label="Громкость"
          bind:value={volume}
          style:--fill={volumeFill}
        />
      </div>

      <div class="speed-control extra-control">
        <span><SfIcon name="speedometer" size={fileIconSize} /></span>
        <span class="speed-label">Скорость</span>
        <button
          type="button"
          class="speed-button"
          aria-label="Изменить скорость воспроизведения"
          on:click={cyclePlaybackRate}
        >{formatPlaybackRate(playbackRate)}</button>
      </div>
    </div>
  </div>
{/if}
<ConfirmDialog id="newer-position-dialog" bind:this={newerPositionDialog}>
  <svelte:fragment slot="header">Newer Playback Position</svelte:fragment>
  <svelte:fragment slot="body">
    <b>File:</b>
    {newerPosition?.file}
    <br />
    <b>Position:</b>
    {newerPosition ? formatTime(newerPosition.position) : ""}
    <br />
    <b>From: </b>
    {newerPosition ? formatTimeAgo(newerPosition.timestamp) : ""}
    <br />
    Play rather from this position?
  </svelte:fragment>
</ConfirmDialog>

<style>
  /* --- Мини-плеер (пилюля над нижним краем) --- */
  .mini-player {
    position: relative;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.45rem 0.5rem 0.4rem;
  }

  .mini-meta:focus-visible {
    outline: 2px solid var(--lg-accent-ring, var(--lg-accent));
    outline-offset: 2px;
    border-radius: inherit;
  }

  .mini-progress {
    position: absolute;
    top: 0;
    left: 14px;
    right: 14px;
    height: 2px;
    border-radius: 2px;
    background: var(--lg-fill-3, rgba(118, 118, 128, 0.16));
    overflow: hidden;
  }

  .mini-progress-fill {
    height: 100%;
    background: var(--lg-accent, var(--primary));
    transition: width 0.3s linear;
  }

  /* Заглушка обложки — оранжевый квадрат */
  .cover-thumb {
    flex: 0 0 auto;
    width: 42px;
    height: 42px;
    border-radius: 10px;
    background: var(--lg-orange, #ff9f0a);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.3);
  }

  .cover-thumb img,
  .np-cover img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: inherit;
  }

  .mini-meta {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .mini-title,
  .mini-sub {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mini-title {
    font-weight: 600;
    font-size: 0.95rem;
  }

  .mini-sub {
    opacity: 0.6;
    font-size: 0.8rem;
  }

  .mini-buttons {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--primary);
  }

  .mini-buttons span {
    display: block;
    cursor: pointer;
  }

  /* --- Полноэкранный Now Playing --- */
  .now-playing {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    min-height: 100dvh;
    padding: calc(3.5rem + env(safe-area-inset-top)) 1.5rem calc(1.5rem + env(safe-area-inset-bottom));
    background: color-mix(in srgb, var(--lg-bg, #000) 76%, transparent);
    -webkit-backdrop-filter: blur(60px) saturate(180%);
    backdrop-filter: blur(60px) saturate(180%);
  }

  .control-button {
    display: inline-flex !important;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
  }

  .main-control {
    min-width: 72px;
    min-height: 72px;
  }

  .np-close {
    position: absolute;
    top: calc(0.75rem + env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    color: var(--lg-label, var(--primary));
    cursor: pointer;
    opacity: 0.7;
    display: inline-flex !important;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
  }

  .np-cover {
    width: min(72vw, 34vh);
    aspect-ratio: 1;
    border-radius: 10px;
    background: var(--lg-orange, #ff9f0a);
    box-shadow: 0 12px 24px rgba(0, 0, 0, 0.18);
  }

  .np-meta {
    width: 100%;
    max-width: min(560px, 90vw);
    text-align: center;
  }

  .np-title {
    /* .link-like сбрасывает display в inline, а на inline ellipsis не работает */
    display: block;
    max-width: 100%;
    overflow: hidden;
    font-size: 1.25rem;
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
    cursor: pointer;
  }

  .np-sub {
    display: block;
    max-width: 100%;
    overflow: hidden;
    margin-top: 0.3rem;
    color: var(--lg-label-2, #8e8e93);
    font-size: 1.06rem;
    white-space: nowrap;
    text-overflow: ellipsis;
    cursor: pointer;
  }

  .np-block {
    width: min(560px, 100%);
  }

  .player {
    display: flex;
    flex-flow: row;
    align-items: center;
  }

  .progress {
    flex: 1;
    min-width: 0;
    margin: 0 0.5rem;
  }

  .play-time,
  .total-time {
    flex: 0 0 4rem;
    width: 4rem;
    min-height: 44px;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--lg-label-2, #8e8e93);
    box-shadow: none;
    font-variant-numeric: tabular-nums;
    font-size: 0.85rem;
    line-height: 1;
    /* div и button по-разному ставят текст по вертикали — выравниваем явно. */
    display: flex;
    align-items: center;
  }

  .play-time {
    justify-content: flex-end;
  }

  .total-time {
    justify-content: flex-start;
    font-family: inherit;
    cursor: pointer;
  }

  .filled-range {
    width: 100%;
    min-height: 44px;
    margin: 0;
    padding: 0;
    appearance: none;
    -webkit-appearance: none;
    background: transparent;
    cursor: pointer;
  }

  .filled-range::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 999px;
    background: linear-gradient(90deg, var(--lg-accent, var(--primary)) var(--fill), var(--lg-fill-3, rgba(118, 118, 128, 0.24)) var(--fill));
  }

  .filled-range::-moz-range-track {
    height: 4px;
    border-radius: 999px;
    background: linear-gradient(90deg, var(--lg-accent, var(--primary)) var(--fill), var(--lg-fill-3, rgba(118, 118, 128, 0.24)) var(--fill));
  }

  .filled-range::-webkit-slider-thumb {
    width: 28px;
    height: 28px;
    margin-top: -12px;
    border: 0;
    border-radius: 50%;
    appearance: none;
    -webkit-appearance: none;
    background: var(--lg-label, #fff);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
  }

  .filled-range::-moz-range-thumb {
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 50%;
    background: var(--lg-label, #fff);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
  }

  .player-controls {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    max-width: 420px;
    margin-left: auto;
    margin-right: auto;
    color: var(--lg-label, var(--primary));
  }

  .player-controls span {
    display: block;
    cursor: pointer;
  }

  .extra-controls {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .extra-control {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 1em;
  }

  .slider-control {
    flex-grow: 1;
  }

  .speed-label {
    color: var(--lg-label-2, #8e8e93);
  }

  .speed-button {
    width: auto;
    min-width: 64px;
    min-height: 44px;
    margin: 0 0 0 auto;
    padding: 0 1rem;
    border: 0;
    border-radius: 10px;
    background: var(--lg-fill-3, rgba(118, 118, 128, 0.16));
    color: var(--lg-label, inherit);
    box-shadow: none;
    font-variant-numeric: tabular-nums;
  }

  .blink {
    animation: blink 4s infinite both;
  }

  @keyframes blink {
    0%,
    50%,
    100% {
      opacity: 1;
    }
    25%,
    75% {
      opacity: 0.5;
    }
  }

  @media (max-height: 500px) {
    .np-cover {
      width: min(40vw, 28vh);
    }
  }
</style>
