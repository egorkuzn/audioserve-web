<script lang="ts">
  import "@picocss/pico";
  import Login from "./components/Login.svelte";
  import Menu from "./components/Menu.svelte";
  import { SvelteToast, toast } from "@zerodevx/svelte-toast";

  import {
    apiConfig,
    colApi,
    isAuthenticated,
    collections,
    transcodings,
    selectedCollection,
    config,
    currentFolder,
    windowSize,
    playItem,
    positionsApi,
    group,
    positionWsApi,
  } from "./state/stores";
  import { onMount, setContext } from "svelte";
  import { Configuration, ResponseError } from "./client";
  import { deleteCookie } from "./util/auth";
  import Browser from "./components/Browser.svelte";
  import { FolderType, StorageKeys } from "./types/enums";
  import Breadcrumb from "./components/Breadcrumb.svelte";
  import { baseUrl, otherTheme } from "./util/browser";
  import Player from "./components/Player.svelte";
  import type { Cache, PrefetchRequest } from "./cache";
  import { APP_COMMIT, APP_VERSION, isDevelopment } from "./util/version";
  import ConfirmDialog from "./components/ConfirmDialog.svelte";
  import { HistoryWrapper, parseHistoryFragment } from "./util/history";
  import { API_CACHE_NAME, SMALL_SCREEN_WIDTH_LIMIT } from "./types/constants";
  import Recent from "./components/Recent.svelte";
  import VkImport from "./components/VkImport.svelte";
  import { PlayItem } from "./types/play-item";

  export let cache: Cache;
  if (cache) {
    cache.maxParallelLoads = $config.maxParallelDownload;
    setContext("cache", cache);
  }
  export let initialHash: string | undefined;

  if (initialHash) {
    const fld = parseHistoryFragment(initialHash);
    if (fld) {
      $selectedCollection = fld.collection;
      $currentFolder = { type: fld.folderType, value: fld.value };
    }
  }

  const historyChanged = () => {
    showComponent = "browser";
  };
  const history = new HistoryWrapper(historyChanged);
  setContext("history", history);

  const themePreference = localStorage.getItem(StorageKeys.THEME);
  if (themePreference) {
    document.querySelector("html").setAttribute("data-theme", themePreference);
  }

  const API_BASE_URL = baseUrl(isDevelopment);
  apiConfig.set(
    new Configuration({
      basePath: API_BASE_URL,
      credentials: "include",
    })
  );

  let container: HTMLDivElement;
  let browser: Browser;
  let isInitialized = false;

  async function loadCollections() {
    const res = Promise.all([
      $colApi.collectionsGet().then((cols) => {
        console.debug("Got collections list", cols);
        $collections = cols;
        let parsedCollection: number = parseInt(
          localStorage.getItem(StorageKeys.LAST_COLLECTION) || "0"
        );
        if (parsedCollection >= cols.names.length) parsedCollection = 0;
        $selectedCollection = parsedCollection;
      }),
      $colApi.transcodingsGet().then((trans) => {
        console.debug("Got transcodings list", trans);
        $transcodings = trans;
      }),
    ]);

    await res;
    isInitialized = true;
  }

  function markFolderAsRead() {
    if (
      $group &&
      $currentFolder &&
      $currentFolder.type === FolderType.REGULAR
    ) {
      let folder = $currentFolder.value;
      if ($playItem && $playItem.path.startsWith(folder)) {
        player.pause();
        $positionWsApi.clearPendingPosition();
      }
      $positionsApi
        .positionsGroupPost({
          group: $group,
          position: {
            timestamp: new Date().getTime(),
            collection: $selectedCollection,
            folder: folder,
            file: "",
            position: 0,
            folderFinished: true,
          },
        })
        .then(() => {
          toast.push("Folder marked as finished");
        })
        .catch((err) => {
          console.error("Failed to mark folder as read", err);
        });
    }
  }

  function actOnMenu(menuEvt) {
    const menuSelection: string = menuEvt.detail;
    console.debug("Menu selected", menuSelection);
    switch (menuSelection) {
      case "logout":
        logout();
        break;
      case "switch-theme":
        const theme = otherTheme();
        document.querySelector("html").setAttribute("data-theme", theme);
        localStorage.setItem(StorageKeys.THEME, theme);
        break;
      case "clear-cache":
        clearCache().then(() => window.location.reload());
        break;
      case "about":
        showAboutDialog();
        break;
      case "recent":
        showComponent = "recent";
        break;
      case "import":
        showComponent = "import";
        break;
      case "download":
        showComponent = "browser";
        downloadCurrentFolder();
        break;
      case "mark-read":
        markFolderAsRead();
        break;
    }
  }

  function clearCache() {
    return Promise.all([
      cache?.clearCache().then(() => {
        cache.cancelPendingLoads("", true);
      }),
      window?.caches?.delete(API_CACHE_NAME),
    ]).catch((e) => console.error("Error clearing cache " + e));
  }

  async function logout() {
    // Cookie HttpOnly: гасит только серверный /logout.
    try {
      await fetch(`${$apiConfig.basePath}/logout`, {
        method: "POST",
        credentials: "same-origin",
      });
    } catch (e) {
      console.error("Server logout failed", e);
    }
    $isAuthenticated = false;
    $playItem = null;
    deleteCookie();
    await clearCache();
    window.location.reload();
  }

  function downloadCurrentFolder() {
    if (!cache || !browser) return;
    const preCaches: PrefetchRequest[] = [];
    const files = browser.getFiles();
    for (let i = 0; i < files.length; i++) {
      const nextFile = files[i];
      if (!nextFile.cached) {
        const item = new PlayItem({
          file: nextFile,
          collection: $selectedCollection,
          position: i,
        });
        preCaches.push({
          url: item.url,
          folderPosition: item.position,
          lowPriority: true,
        });
      }
    }
    if (cache && preCaches.length > 0) {
      console.log(`Try to cache ${preCaches.length} files`);
      cache.cacheAhead(preCaches);
    }
  }

  let error: string = null;

  onMount(async () => {
    try {
      await loadCollections();
    } catch (e) {
      console.error("Error loading initial lists", e);
      if (e instanceof ResponseError) {
        if (e.response.status === 401) {
          $isAuthenticated = false;
          // try to load again after authentication
          const unsubscribeAuthentication = isAuthenticated.subscribe(
            async (ok) => {
              if (ok) {
                try {
                  await loadCollections();
                } catch (e) {
                  error = `Fail to load collections after authentication, one reason can be insecure context and API on different origin`;
                }
              }
            },
            () => unsubscribeAuthentication()
          );
        } else {
          error = `Unexpected respose from server: ${e.response.status} ${e}`;
        }
      } else {
        error = `Cannot contact server: ${e}`;
      }
    }
  });

  $: console.debug("Selected collection is " + $selectedCollection);

  let smallScreen = false;

  windowSize.subscribe((sz) => {
    smallScreen = sz.width <= SMALL_SCREEN_WIDTH_LIMIT;
  });

  // About Dialog

  const ABOUT_DIALOG_ID = "about-dialog";

  let aboutDialog: ConfirmDialog;

  function showAboutDialog() {
    aboutDialog.toggleModal();
  }

  let player: Player;

  let showComponent: "browser" | "recent" | "import" = "browser";

  selectedCollection.subscribe((_col) => {
    showComponent = "browser";
  });

  currentFolder.subscribe((_folder) => {
    showComponent = "browser";
  });
</script>

<main>
  {#if error}
    <h2>Error!</h2>
    <p>{error}</p>
  {:else if !$isAuthenticated}
    <Login />
  {:else}
    <div class="head">
      <nav class="nav-bar">
        <Breadcrumb screen={showComponent}>
          <Menu on:menu={actOnMenu} />
        </Breadcrumb>
      </nav>
    </div>

    {#if showComponent == "recent"}
      <div class="browser">
        <Recent on:close={() => (showComponent = "browser")} />
      </div>
    {:else if showComponent == "import"}
      <div class="browser">
        <VkImport on:close={() => (showComponent = "browser")} />
      </div>
    {:else}
      <div class="browser" bind:this={container}>
        {#if isInitialized}
          <Browser {container} infoOpen={!smallScreen} bind:this={browser} />
        {/if}
      </div>
    {/if}
    {#if $playItem}
      <div class="player" role="region" aria-label="Player">
        <Player
          bind:this={player}
          on:navigate={(evt) => browser?.navigate(evt.detail)}
        />
      </div>
    {/if}
  {/if}
</main>

<ConfirmDialog id={ABOUT_DIALOG_ID} noConfirm={true} bind:this={aboutDialog}>
  <svelte:fragment slot="header">Audioserve Web Client</svelte:fragment>
  <svelte:fragment slot="body">
    <p>
      New PWA client built with Svelte and TypeScript<br />
      <a href="https://github.com/izderadicka/audioserve-web">Check it's site</a
      >
    </p>
    {#if !cache}
      <p class="red">Cache via service worker is not available</p>
    {/if}
    <p>Version: {APP_VERSION}({APP_COMMIT})</p>
    <p>Server Version: {$collections?.version} ({$collections?.commit})</p>
  </svelte:fragment>
</ConfirmDialog>

<div class="toaster">
  <SvelteToast options={{ pausable: true, initial: 0, next: 1 }} />
</div>

<style>
  .red {
    color: red;
  }

  main {
    /* viewport-fit=cover + black-translucent: в PWA на iPhone контент иначе
       уходит под статус-бар/Dynamic Island и индикатор Home. */
    padding: calc(16px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right))
      calc(16px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left));
    /* Один grid-ряд: шапка и плеер накладываются на скроллящийся
       список — контент проходит «под стеклом» и размывается backdrop-filter. */
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    /* Без явной колонки длинный nowrap-текст плеера растягивает её по min-content
       и раздувает страницу шире экрана. */
    grid-template-columns: minmax(0, 1fr);
    height: 100%;
  }

  .head {
    grid-area: 1 / 1;
    align-self: start;
    z-index: 100;
    margin-bottom: 8px;
  }
  .browser {
    grid-area: 1 / 1;
    min-height: 0; /* иначе grid-ребёнок не сжимается и конец списка уходит под плеер */
    overflow-y: scroll;
    position: relative;
    /* верх списка прячется под nav-bar: min-height + вертикальные паддинги панели + отступ */
    padding-top: calc(2.3rem + 0.8rem + 0.5rem);
    scroll-padding-bottom: 24px;
  }
  .player {
    grid-area: 1 / 1;
    align-self: end;
    z-index: 90;
  }
  /* запас снизу, чтобы последние элементы можно было проскроллить выше плеера */
  main:has(.player) .browser {
    padding-bottom: 9rem;
  }

  @media (max-height: 740px) {
    main {
      padding-top: calc(4px + env(safe-area-inset-top));
      padding-bottom: env(safe-area-inset-bottom);
    }
  }
</style>
