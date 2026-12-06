<script lang="ts">
  import { createEventDispatcher, onDestroy } from "svelte";
  import SfIcon from "./SfIcon.svelte";
  import { foundRequired, parseCookieText } from "../util/cookie-paste";

  type ImportJob = {
    job_id: string;
    status: "queued" | "resolving" | "downloading" | "tagging" | "indexing" | "done" | "error";
    total: number;
    done: number;
    errors: string[];
    tracks: Array<{ title: string; path?: string; duplicate: boolean; error?: string }>;
  };

  type SearchTrack = {
    source_id: string;
    artist: string;
    title: string;
    album?: string;
    url: string;
    cover_url?: string;
  };

  type LibrarySummary = {
    url: string | null;
    total: number;
    vk_count: number;
    truncated: boolean;
    existing: number;
    unavailable: number;
    to_download: number;
    estimated_bytes: number;
    free_bytes: number;
    min_free_bytes: number;
    enough_space: boolean;
  };

  type ExportStatus = "none" | "listing" | "running" | "paused" | "done" | "cancelled" | "error";

  type LibraryExport = {
    status: ExportStatus;
    pause_reason?: string | null;
    error?: string | null;
    url?: string | null;
    truncated: boolean;
    total: number;
    pending: number;
    done: number;
    skipped: number;
    failed: number;
    processed: number;
    current?: string | null;
    recent_errors: Array<{ title: string; error: string }>;
    estimated_bytes_left: number;
    free_bytes?: number | null;
    can_control: boolean;
  };

  const dispatch = createEventDispatcher();
  const exportStatusNames: Record<string, string> = {
    listing: "Получение списка треков из VK",
    running: "Выгрузка",
    paused: "Пауза",
    done: "Выгрузка завершена",
    cancelled: "Выгрузка отменена",
    error: "Выгрузка остановлена",
  };
  const activeExportStatuses = ["listing", "running", "paused"];
  const statusNames: Record<string, string> = {
    queued: "В очереди",
    resolving: "Получение ссылок VK",
    downloading: "Скачивание",
    tagging: "Запись тегов",
    indexing: "Индексация библиотеки",
    done: "Готово",
    error: "Ошибка",
  };

  let url = "";
  let job: ImportJob | null = null;
  let candidates: SearchTrack[] = [];
  let selected: string[] = [];
  let searchPerformed = false;
  let error = "";
  let isSubmitting = false;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;

  // Загрузка свежих cookies (JSON-экспорты J2TEAM / Cookie-Editor).
  let sessionBusy = false;
  let sessionMessage = "";
  let sessionError = "";
  // Cookies из буфера обмена: фрагменты копятся, пока не найдутся и remixsid, и p.
  let pastedExports: unknown[] = [];
  let pasteHint = "";
  let manualPaste = false;
  let manualText = "";
  $: pastedFound = foundRequired(pastedExports);

  // Выгрузка всей музыки VK (vk-library-export).
  let libraryUrl = "";
  let librarySummary: LibrarySummary | null = null;
  let libraryExport: LibraryExport | null = null;
  let libraryBusy = "";
  let libraryError = "";
  let libraryTimer: ReturnType<typeof setTimeout> | null = null;
  // Ответ мог прийти после закрытия окна — тогда опрос не возобновляем.
  let destroyed = false;

  $: exportActive = !!libraryExport && activeExportStatuses.includes(libraryExport.status);
  $: isActive = job && !["done", "error"].includes(job.status);
  $: searchMode = isSearchLink(url);

  async function startImport() {
    const raw = url.trim();
    if (!raw || isSubmitting || isActive) return;
    if (isSearchLink(raw)) {
      await previewSearch(raw);
    } else {
      await createImport([raw]);
    }
  }

  async function previewSearch(raw: string) {
    error = "";
    job = null;
    candidates = [];
    selected = [];
    searchPerformed = false;
    isSubmitting = true;
    stopPolling();
    try {
      const response = await fetch("/api/v1/vk/search", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: raw }),
      });
      if (!response.ok) throw new Error(await response.text());
      const result: { tracks: SearchTrack[] } = await response.json();
      candidates = result.tracks;
      searchPerformed = true;
    } catch (e) {
      error = readableError(e, "поиск");
    } finally {
      isSubmitting = false;
    }
  }

  async function startSelected() {
    const urls = candidates.filter((track) => selected.includes(track.source_id)).map((track) => track.url);
    if (!urls.length || isSubmitting || isActive) return;
    await createImport(urls);
  }

  async function createImport(urls: string[]) {
    error = "";
    job = null;
    isSubmitting = true;
    stopPolling();
    try {
      const response = await fetch("/api/v1/import", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(urls.length === 1 ? { url: urls[0] } : { urls }),
      });
      if (!response.ok) throw new Error(await response.text());
      const created = await response.json();
      await pollJob(created.job_id);
    } catch (e) {
      error = readableError(e);
    } finally {
      isSubmitting = false;
    }
  }

  async function pollJob(jobId: string) {
    try {
      const response = await fetch(`/api/v1/import/${encodeURIComponent(jobId)}`, {
        credentials: "include",
      });
      if (!response.ok) throw new Error(await response.text());
      const nextJob: ImportJob = await response.json();
      job = nextJob;
      // Reactive isActive обновится только на следующем flush Svelte.
      // Решение о продолжении опроса принимаем по свежему ответу сервера.
      if (!["done", "error"].includes(nextJob.status)) {
        pollTimer = setTimeout(() => pollJob(jobId), 1500);
      } else if (nextJob.status === "done") {
        url = "";
        candidates = [];
        selected = [];
        searchPerformed = false;
      }
    } catch (e) {
      error = readableError(e);
    }
  }

  async function submitExports(exports: unknown[]) {
    const response = await fetch("/api/v1/vk/session", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ exports }),
    });
    // importer отвечает JSON только на успех; ошибки приходят plain-text.
    const text = await response.text();
    let result: { user?: string; message?: string } = {};
    try {
      result = JSON.parse(text);
    } catch {
      // текстовый ответ — покажем как есть
    }
    if (!response.ok) {
      throw new Error(result.message || text.trim() || `сервер ответил ${response.status}`);
    }
    sessionMessage = `VK-сессия обновлена (пользователь ${result.user}). Можно импортировать.`;
  }

  async function pasteFromClipboard() {
    sessionMessage = "";
    sessionError = "";
    if (sessionBusy) return;
    let text: string;
    try {
      if (!navigator.clipboard?.readText) throw new Error("unsupported");
      text = await navigator.clipboard.readText();
    } catch {
      // Firefox и некоторые WebView не дают читать буфер — вставка вручную.
      manualPaste = true;
      pasteHint = "Браузер не дал прочитать буфер обмена. Вставьте текст в поле ниже.";
      return;
    }
    await addPasted(text);
  }

  async function addPastedManual() {
    const text = manualText;
    manualText = "";
    sessionMessage = "";
    sessionError = "";
    await addPasted(text);
  }

  async function addPasted(text: string) {
    try {
      const parsed = parseCookieText(text);
      if (pastedExports.length + parsed.length > 4) {
        throw new Error("слишком много вставок — нажмите «Сбросить» и начните заново");
      }
      pastedExports = [...pastedExports, ...parsed];
    } catch (e) {
      sessionError = `Не удалось разобрать буфер обмена: ${e instanceof Error ? e.message : String(e)}`;
      return;
    }
    const found = foundRequired(pastedExports);
    if (!found.remixsid || !found.p) {
      pasteHint = !found.remixsid
        ? "Есть p, не хватает remixsid: скопируйте cookies со вкладки vk.ru и вставьте ещё раз."
        : "Есть remixsid, не хватает p: скопируйте cookies со вкладки login.vk.ru/?act=web_token и вставьте ещё раз.";
      return;
    }
    pasteHint = "";
    sessionBusy = true;
    try {
      await submitExports(pastedExports);
      manualPaste = false;
    } catch (e) {
      sessionError = `Не удалось загрузить cookies: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      sessionBusy = false;
      // Cookies — это доступ к VK: в памяти страницы их не держим дольше необходимого.
      pastedExports = [];
    }
  }

  function resetPasted() {
    pastedExports = [];
    pasteHint = "";
    manualText = "";
    sessionError = "";
  }

  async function uploadSession(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    sessionMessage = "";
    sessionError = "";
    if (!files.length || sessionBusy) return;
    if (files.length > 4) {
      sessionError = "Выберите не больше 4 JSON-файлов.";
      input.value = "";
      return;
    }
    sessionBusy = true;
    try {
      const exports: unknown[] = [];
      for (const file of files) {
        if (file.size > 128 * 1024) throw new Error(`файл ${file.name} больше 128 КБ`);
        try {
          exports.push(JSON.parse(await file.text()));
        } catch {
          throw new Error(`файл ${file.name} не является JSON-экспортом cookies`);
        }
      }
      await submitExports(exports);
    } catch (e) {
      sessionError = `Не удалось загрузить cookies: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      sessionBusy = false;
      input.value = "";
    }
  }

  // Обычный поиск: тот же запрос, что делает страница «Музыка» VK (audios…?q=).
  let query = "";

  async function searchQuery() {
    const q = query.trim();
    if (!q || isSubmitting || isActive) return;
    url = "";
    await previewSearch(`https://vk.ru/audio?q=${encodeURIComponent(q)}`);
  }

  function isSearchLink(raw: string) {
    try {
      const parsed = new URL(raw.trim());
      const host = parsed.hostname.toLowerCase();
      const isVkHost = ["vk.com", "vk.ru"].some((domain) => host === domain || host.endsWith(`.${domain}`));
      const searchPage = parsed.pathname === "/audio" || /^\/audios-?\d+\/?$/.test(parsed.pathname);
      return parsed.protocol === "https:" && isVkHost && searchPage && parsed.searchParams.has("q");
    } catch {
      return false;
    }
  }

  function handleInput() {
    candidates = [];
    selected = [];
    searchPerformed = false;
    job = null;
    error = "";
  }

  function readableError(e: unknown, action = "импорт") {
    const message = e instanceof Error ? e.message : String(e);
    return `Не удалось выполнить ${action}: ${message}. Если требуется новая VK-сессия, загрузите свежие cookies в блоке ниже.`;
  }

  function stopPolling() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
  }

  function hideBrokenCover(event: Event) {
    (event.currentTarget as HTMLImageElement).style.display = "none";
  }

  function formatGb(bytes: number) {
    const gb = bytes / 1024 ** 3;
    return gb >= 10 ? Math.round(gb).toString() : gb.toFixed(1).replace(".", ",");
  }

  function pluralTracks(n: number) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return `${n} трек`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} трека`;
    return `${n} треков`;
  }

  async function libraryRequest<T>(path: string, body?: unknown): Promise<T> {
    const response = await fetch(`/api/v1/vk/library/${path}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "include",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // importer отвечает JSON на успех и plain-text на ошибку.
    const text = await response.text();
    if (!response.ok) throw new Error(text.trim() || `сервер ответил ${response.status}`);
    return JSON.parse(text) as T;
  }

  function libraryBody() {
    const raw = libraryUrl.trim();
    return raw ? { url: raw } : {};
  }

  function isExportState(value: unknown): value is LibraryExport {
    const status = (value as LibraryExport | null)?.status;
    return typeof status === "string" && (status === "none" || status in exportStatusNames);
  }

  function applyExport(next: LibraryExport) {
    libraryExport = next.status === "none" ? null : next;
    stopLibraryPolling();
    // Решение об опросе — по свежему ответу, а не по реактивному exportActive.
    if (!destroyed && activeExportStatuses.includes(next.status)) {
      libraryTimer = setTimeout(pollExport, 3000);
    }
  }

  async function pollExport() {
    try {
      const next = await libraryRequest<LibraryExport>("export");
      if (isExportState(next)) applyExport(next);
    } catch (e) {
      // Временный сбой сети не должен останавливать слежение за выгрузкой.
      libraryError = `Не удалось получить прогресс выгрузки: ${e instanceof Error ? e.message : String(e)}`;
      stopLibraryPolling();
      if (!destroyed) libraryTimer = setTimeout(pollExport, 3000);
    }
  }

  async function countLibrary() {
    if (libraryBusy || exportActive) return;
    libraryBusy = "count";
    libraryError = "";
    librarySummary = null;
    try {
      librarySummary = await libraryRequest<LibrarySummary>("preview", libraryBody());
    } catch (e) {
      libraryError = readableError(e, "подсчёт");
    } finally {
      libraryBusy = "";
    }
  }

  async function startExport() {
    if (libraryBusy || exportActive) return;
    libraryBusy = "start";
    libraryError = "";
    try {
      applyExport(await libraryRequest<LibraryExport>("export", libraryBody()));
      librarySummary = null;
    } catch (e) {
      libraryError = readableError(e, "запуск выгрузки");
    } finally {
      libraryBusy = "";
    }
  }

  async function controlExport(action: "pause" | "resume" | "cancel" | "retry-failed") {
    if (libraryBusy) return;
    if (action === "cancel" && !confirm("Отменить выгрузку? Уже скачанные треки останутся в библиотеке.")) return;
    libraryBusy = action;
    libraryError = "";
    try {
      applyExport(await libraryRequest<LibraryExport>(`export/${action}`, {}));
    } catch (e) {
      libraryError = `Не удалось выполнить действие: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      libraryBusy = "";
    }
  }

  function stopLibraryPolling() {
    if (libraryTimer) clearTimeout(libraryTimer);
    libraryTimer = null;
  }

  function pauseHint(item: LibraryExport) {
    if (item.status !== "paused") return "";
    switch (item.pause_reason) {
      case "auth":
        return "Загрузите свежие cookies в блоке «Обновить VK-сессию» ниже и нажмите «Продолжить».";
      case "disk":
        return "Освободите место на диске сервера и нажмите «Продолжить».";
      case "resolver":
        return "VK-резолвер был недоступен. Нажмите «Продолжить», чтобы попробовать снова.";
      case "user":
        return "Выгрузка приостановлена. Нажмите «Продолжить», чтобы возобновить с того же места.";
      default:
        return "";
    }
  }

  async function loadExport() {
    try {
      const next = await libraryRequest<LibraryExport>("export");
      if (isExportState(next)) applyExport(next);
    } catch {
      // Выгрузок не было или importer старый — блок просто остаётся пустым.
    }
  }

  // Активная выгрузка подхватывается при каждом открытии окна (компонент создаётся заново).
  void loadExport();

  onDestroy(() => {
    destroyed = true;
    stopPolling();
    stopLibraryPolling();
  });
</script>

<section class="vk-import" aria-labelledby="vk-import-title">
  <div class="heading">
    <h2 id="vk-import-title">Импорт из VK Music</h2>
    <button class="outline secondary" on:click={() => dispatch("close")}>Закрыть</button>
  </div>

  <form class="vk-search" role="search" on:submit|preventDefault={searchQuery}>
    <label for="vk-query">Поиск музыки</label>
    <div class="search-field">
      <span class="search-icon"><SfIcon name="magnifyingglass" size="17px" /></span>
      <input
        id="vk-query"
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        placeholder="Исполнитель, трек или альбом"
        maxlength="200"
        disabled={isSubmitting || isActive}
        bind:value={query}
      />
    </div>
    <button type="submit" disabled={!query.trim() || isSubmitting || isActive}>
      {isSubmitting && !url ? "Поиск треков…" : "Найти"}
    </button>
  </form>

  <form on:submit|preventDefault={startImport}>
    <label for="vk-url">Ссылка на трек, плейлист или поиск</label>
    <input
      id="vk-url"
      type="url"
      inputmode="url"
      autocomplete="off"
      placeholder="https://vk.com/audio..."
      maxlength="2048"
      required
      disabled={isSubmitting || isActive}
      bind:value={url}
      on:input={handleInput}
    />
    <button type="submit" disabled={isSubmitting || isActive}>
      {isSubmitting
        ? searchMode ? "Поиск треков…" : "Создание задания…"
        : isActive
          ? "Импорт выполняется…"
          : searchMode ? "Найти треки" : "Скачать в библиотеку"}
    </button>
  </form>

  {#if candidates.length}
    <fieldset class="results" disabled={isSubmitting || isActive}>
      <legend>Найдено треков: {candidates.length}. Выберите нужные:</legend>
      <div class="selection-actions">
        <button type="button" class="outline secondary" on:click={() => (selected = candidates.map((track) => track.source_id))}>
          Выбрать все
        </button>
        <button type="button" class="outline secondary" disabled={!selected.length} on:click={() => (selected = [])}>
          Снять выбор
        </button>
      </div>
      <div class="result-list">
        {#each candidates as track}
          <label class="result">
            <span class="checkbox">
              <input type="checkbox" bind:group={selected} value={track.source_id} />
              <span class="checkmark" aria-hidden="true"><SfIcon name="checkmark" size="15px" /></span>
            </span>
            <span class="track-cover" aria-hidden="true">
              <span class="cover-fallback"><SfIcon name="music.note" size="24px" /></span>
              {#if track.cover_url}
                <img
                  src={track.cover_url}
                  alt=""
                  width="48"
                  height="48"
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  on:error={hideBrokenCover}
                />
              {/if}
            </span>
            <span class="track-meta">
              <strong>{track.title}</strong>
              <small>{track.artist}{track.album ? ` · ${track.album}` : ""}</small>
            </span>
          </label>
        {/each}
      </div>
      <button class="download-selected" type="button" disabled={!selected.length} on:click={startSelected}>
        Импортировать ({selected.length})
      </button>
    </fieldset>
  {:else if searchPerformed && !isSubmitting}
    <p>Доступные для скачивания треки не найдены.</p>
  {/if}

  {#if job}
    <div class="job" aria-live="polite">
      <strong>{statusNames[job.status] || job.status}</strong>
      <progress max={Math.max(job.total, 1)} value={job.done}></progress>
      <span>{job.done} / {job.total || "—"}</span>
      {#if job.tracks.length}
        <ul>
          {#each job.tracks as track}
            <li class:track-error={track.error}>
              {track.title}{track.duplicate ? " — уже в библиотеке" : track.error ? ` — ${track.error}` : " — сохранён"}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}

  {#if job?.errors.length}
    <details>
      <summary>Ошибки импорта</summary>
      {#each job.errors as item}<p class="error">{item}</p>{/each}
    </details>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  <section class="library-export" aria-labelledby="vk-library-title">
    <h3 id="vk-library-title">Вся музыка VK</h3>
    <p class="library-note">
      Выгрузит в библиотеку все аудиозаписи из раздела «Музыка» — ваши или другого
      пользователя (если они открыты). Треки, которые уже есть, пропускаются.
    </p>
    <form on:submit|preventDefault={countLibrary}>
      <label for="vk-library-url">Ссылка на музыку пользователя (необязательно)</label>
      <input
        id="vk-library-url"
        type="text"
        inputmode="url"
        autocomplete="off"
        placeholder="vk.ru/audios… — пусто = моя музыка"
        maxlength="2048"
        disabled={!!libraryBusy || exportActive}
        bind:value={libraryUrl}
        on:input={() => {
          librarySummary = null;
          libraryError = "";
        }}
      />
      <button type="submit" class="outline" disabled={!!libraryBusy || exportActive}>
        {libraryBusy === "count" ? "Считаю треки… это может занять пару минут" : "Посчитать"}
      </button>
    </form>

    {#if librarySummary && !exportActive}
      <div class="library-summary" aria-live="polite">
        <ul>
          <li>
            Всего треков: <strong>{librarySummary.total}</strong>
            {#if librarySummary.truncated}
              (в VK {librarySummary.vk_count} — за раз выгружаются первые {librarySummary.total})
            {/if}
          </li>
          <li>Уже в библиотеке: {librarySummary.existing}</li>
          {#if librarySummary.unavailable}
            <li>Недоступно в VK: {librarySummary.unavailable}</li>
          {/if}
          <li>Будет скачано: <strong>{librarySummary.to_download}</strong></li>
          <li>Примерный объём: ~{formatGb(librarySummary.estimated_bytes)} ГБ</li>
          <li>Свободно на диске: {formatGb(librarySummary.free_bytes)} ГБ</li>
        </ul>
        {#if !librarySummary.enough_space}
          <p class="library-warning" role="alert">
            Места может не хватить: после выгрузки останется меньше
            {formatGb(librarySummary.min_free_bytes)} ГБ. Выгрузка встанет на паузу, когда свободного
            места станет меньше {formatGb(librarySummary.min_free_bytes)} ГБ.
          </p>
        {/if}
        {#if librarySummary.to_download > 0}
          <button type="button" disabled={!!libraryBusy} on:click={startExport}>
            {libraryBusy === "start"
              ? "Запуск выгрузки…"
              : `Выгрузить ${pluralTracks(librarySummary.to_download)} (~${formatGb(librarySummary.estimated_bytes)} ГБ)`}
          </button>
        {:else}
          <p>Все доступные треки уже в библиотеке.</p>
        {/if}
      </div>
    {/if}

    {#if libraryExport}
      <div class="job library-progress" aria-live="polite">
        <strong>{exportStatusNames[libraryExport.status] || libraryExport.status}</strong>
        {#if libraryExport.status === "listing"}
          <progress></progress>
        {:else}
          <progress max={Math.max(libraryExport.total, 1)} value={libraryExport.processed}></progress>
          <span class="library-count">{libraryExport.processed} из {libraryExport.total}</span>
          <small class="library-stats">
            скачано {libraryExport.done} · пропущено {libraryExport.skipped} · ошибок {libraryExport.failed}
            {#if libraryExport.pending}
              · осталось ~{formatGb(libraryExport.estimated_bytes_left)} ГБ
            {/if}
          </small>
        {/if}
        {#if libraryExport.current}
          <p class="library-current">Сейчас: {libraryExport.current}</p>
        {/if}
        {#if libraryExport.error}
          <p class="error" role="alert">{libraryExport.error}</p>
        {/if}
        {#if pauseHint(libraryExport)}
          <p class="library-hint">{pauseHint(libraryExport)}</p>
        {/if}

        {#if libraryExport.can_control}
          <div class="selection-actions library-actions">
            {#if libraryExport.status === "running"}
              <button type="button" class="outline secondary" disabled={!!libraryBusy} on:click={() => controlExport("pause")}>
                Пауза
              </button>
            {/if}
            {#if libraryExport.status === "paused"}
              <button type="button" disabled={!!libraryBusy} on:click={() => controlExport("resume")}>
                Продолжить
              </button>
            {/if}
            {#if libraryExport.failed > 0 && ["running", "paused", "done"].includes(libraryExport.status)}
              <button type="button" class="outline secondary" disabled={!!libraryBusy} on:click={() => controlExport("retry-failed")}>
                Повторить ошибочные ({libraryExport.failed})
              </button>
            {/if}
            {#if exportActive}
              <button type="button" class="outline secondary" disabled={!!libraryBusy} on:click={() => controlExport("cancel")}>
                Отменить
              </button>
            {/if}
          </div>
        {:else if exportActive}
          <p class="library-hint">Выгрузку запустил другой пользователь Volna.</p>
        {/if}

        {#if libraryExport.recent_errors.length}
          <details>
            <summary>Ошибочные треки</summary>
            {#each libraryExport.recent_errors as item}
              <p class="error">{item.title}: {item.error}</p>
            {/each}
          </details>
        {/if}
      </div>
    {/if}
    {#if libraryError}<p class="error" role="alert">{libraryError}</p>{/if}
  </section>

  <details class="session">
    <summary>Обновить VK-сессию (cookies)</summary>
    <p>
      Выберите JSON-файлы, выгруженные расширением J2TEAM Cookies:
      один со вкладки <code>vk.ru</code>, второй — со вкладки
      <code>https://login.vk.ru/?act=web_token</code>, — или вставьте cookies из буфера
      обмена. Сервер сам возьмёт из них remixsid и p, проверит сессию и будет обновлять
      токены.
    </p>
    <details class="session-help">
      <summary>Как получить эти файлы? Пошаговая инструкция</summary>
      <ol>
        <li>Откройте <code>vk.ru</code> в Chrome и войдите в свой аккаунт — должна открыться лента.</li>
        <li>
          Установите расширение <strong>J2TEAM Cookies</strong> из Chrome Web Store
          (официальное — разработчик JUNO_OKYO). После установки нажмите значок пазла
          справа от адресной строки и закрепите расширение кнопкой-канцелярией.
        </li>
        <li>
          На вкладке <code>vk.ru</code> нажмите значок печеньки J2TEAM на панели.
          Поле <em>Password</em> оставьте пустым и нажмите <strong>Export</strong> —
          скачается файл <code>vk.ru_….json</code>.
        </li>
        <li>
          Откройте новую вкладку с адресом <code>https://login.vk.ru/?act=web_token</code>.
          Появится текст с ошибкой — так и должно быть. Не закрывая вкладку, снова нажмите
          печеньку → <strong>Export</strong> — скачается <code>login.vk.ru_….json</code>.
        </li>
        <li>
          Вернитесь сюда и выберите оба файла кнопкой ниже (в диалоге зажмите Ctrl / Cmd,
          чтобы отметить два файла). Сервер сам возьмёт из них remixsid и p.
        </li>
        <li>
          Без файлов: в расширении <strong>Cookie-Editor</strong> нажмите
          <strong>Export → JSON</strong> (cookies копируются в буфер обмена) сначала на вкладке
          <code>vk.ru</code>, затем на <code>login.vk.ru/?act=web_token</code> — и после
          каждого копирования жмите «Вставить из буфера обмена». Подойдёт и строка
          <code>p=…; remixsid=…</code>.
        </li>
      </ol>
      <p class="session-note">
        Файлы cookies — это фактически ваш пароль от VK: не пересылайте их никому и не жмите
        «Выйти» в VK после выгрузки, иначе сессия сбросится и выгрузку нужно будет повторить.
      </p>
    </details>
    <label class="session-upload" class:busy={sessionBusy}>
      <input
        type="file"
        accept=".json,application/json"
        multiple
        disabled={sessionBusy}
        on:change={uploadSession}
      />
      <span>{sessionBusy ? "Загрузка и проверка…" : "Выбрать JSON-файлы cookies"}</span>
    </label>
    <div class="session-paste">
      <button type="button" class="outline" disabled={sessionBusy} on:click={pasteFromClipboard}>
        Вставить из буфера обмена
      </button>
      {#if pastedExports.length}
        <button type="button" class="outline secondary" disabled={sessionBusy} on:click={resetPasted}>
          Сбросить
        </button>
      {/if}
    </div>
    {#if pastedExports.length}
      <p class="paste-status" role="status">
        remixsid {pastedFound.remixsid ? "✓" : "—"} · p {pastedFound.p ? "✓" : "—"}
      </p>
    {/if}
    {#if pasteHint}<p class="session-note" role="status">{pasteHint}</p>{/if}
    {#if manualPaste}
      <form class="manual-paste" on:submit|preventDefault={addPastedManual}>
        <label for="cookie-text">Скопированные cookies</label>
        <textarea
          id="cookie-text"
          rows="4"
          autocomplete="off"
          spellcheck="false"
          placeholder="JSON из Cookie-Editor или строка p=…; remixsid=…"
          bind:value={manualText}
        ></textarea>
        <button type="submit" disabled={sessionBusy || !manualText.trim()}>Добавить</button>
      </form>
    {/if}
    {#if sessionMessage}<p class="session-ok" role="status">{sessionMessage}</p>{/if}
    {#if sessionError}<p class="error" role="alert">{sessionError}</p>{/if}
  </details>
</section>

<style>
  .vk-import {
    max-width: 760px;
    margin: 1rem auto;
    padding: 0 0.5rem 6rem;
  }
  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .heading button {
    width: auto;
  }
  .results {
    /* у fieldset min-inline-size: min-content — без этого длинные названия распирают список */
    min-width: 0;
    margin-top: 1.5rem;
    padding: 1rem 0;
    border: 0;
  }
  .selection-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    margin-bottom: 1rem;
  }
  .selection-actions button {
    width: auto;
    margin: 0;
  }
  .result-list {
    margin-bottom: 1rem;
  }
  .result {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 64px;
    margin: 0 -0.5rem;
    padding: 0.5rem;
    border-bottom: 1px solid var(--muted-border-color);
    border-radius: 10px;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .result:active {
    background: var(--lg-fill-3, rgba(118, 118, 128, 0.16));
  }
  .checkbox {
    position: relative;
    display: grid;
    place-items: center;
    flex: 0 0 44px;
    width: 44px;
    height: 44px;
  }
  .result input[type="checkbox"] {
    appearance: none;
    -webkit-appearance: none;
    flex: 0 0 24px;
    width: 24px;
    height: 24px;
    min-height: 24px;
    margin: 0;
    padding: 0;
    border: 1.5px solid var(--lg-separator, var(--muted-border-color, #c6c6c8));
    border-radius: 50%;
    background: transparent;
    cursor: pointer;
  }
  .result input[type="checkbox"]:checked {
    border-color: var(--lg-accent, var(--primary));
    background: var(--lg-accent, var(--primary));
  }
  .result input[type="checkbox"]:focus-visible {
    outline: 3px solid var(--primary-focus);
    outline-offset: 3px;
  }
  .checkmark {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: white;
    opacity: 0;
    pointer-events: none;
  }
  .result input:checked + .checkmark {
    opacity: 1;
  }
  .result .track-cover {
    position: relative;
    display: block;
    flex: 0 0 48px;
    width: 48px;
    height: 48px;
    overflow: hidden;
    border-radius: 8px;
    background: var(--lg-fill-3, var(--muted-border-color, #d8dee9));
    color: var(--lg-label-2, var(--muted-color, #65738b));
  }
  .track-cover .cover-fallback {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
  }
  .track-cover img {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    margin: 0;
    object-fit: cover;
  }
  .result .track-meta {
    display: block;
    min-width: 0;
    flex: 1;
  }
  .track-meta strong,
  .result small {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .result small {
    margin-top: 0.25rem;
    color: var(--lg-label-2, var(--muted-color));
  }
  .download-selected {
    position: sticky;
    bottom: calc(12px + env(safe-area-inset-bottom));
    z-index: 50;
    min-height: 50px;
    margin-bottom: 0;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.2);
  }
  .job {
    margin-top: 1.5rem;
  }
  progress {
    width: 100%;
  }
  li {
    margin: 0.4rem 0;
  }
  .error,
  .track-error {
    color: var(--del-color, #d32f2f);
    overflow-wrap: anywhere;
  }
  .session {
    margin-top: 2rem;
  }
  .library-export {
    margin-top: 2.5rem;
    padding-top: 1.5rem;
    border-top: 1px solid var(--muted-border-color);
  }
  .library-note,
  .library-stats,
  .library-hint,
  .library-current {
    color: var(--lg-label-2, var(--muted-color));
    overflow-wrap: anywhere;
  }
  .library-summary ul {
    margin: 0 0 1rem;
    padding-left: 1.25rem;
  }
  .library-warning {
    color: var(--del-color, #d32f2f);
  }
  .library-count,
  .library-stats {
    display: block;
  }
  .library-current {
    margin: 0.5rem 0 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .library-actions {
    margin-top: 1rem;
  }
  .session-help {
    margin: 0.75rem 0 1rem;
  }
  .session-help ol {
    margin: 0.5rem 0 0;
    padding-left: 1.5rem;
  }
  .session-help li {
    margin: 0.5rem 0;
  }
  .session-note {
    margin-top: 0.75rem;
    font-size: 0.9rem;
  }
  .session-upload {
    display: inline-block;
  }
  .session-upload input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    overflow: hidden;
  }
  .session-upload span {
    display: inline-block;
    padding: 0.5rem 1rem;
    border: 1px solid var(--primary, #1565c0);
    border-radius: 4px;
    cursor: pointer;
  }
  .session-upload.busy span {
    opacity: 0.6;
    cursor: progress;
  }
  .session-ok {
    color: var(--ins-color, #2e7d32);
  }

  .search-field {
    position: relative;
    margin-bottom: var(--spacing, 1rem);
  }

  .search-icon {
    position: absolute;
    left: 12px;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    color: var(--lg-label-2, #8e8e93);
    pointer-events: none;
  }

  /* У Pico своя лупа фоном для type=search — оставляем только нашу. */
  .search-field input {
    padding-left: 38px;
    background-image: none;
    /* Отступ снизу — у обёртки, иначе лупа центрируется вместе с ним. */
    margin-bottom: 0;
  }

  .session-paste {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-top: 0.75rem;
  }

  .session-paste button {
    width: auto;
    margin: 0;
  }

  .paste-status {
    margin: 0.5rem 0 0;
    font-variant-numeric: tabular-nums;
    color: var(--lg-label-2, #8e8e93);
  }

  .manual-paste {
    margin-top: 0.75rem;
  }

  .manual-paste textarea {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.8rem;
  }
</style>
