<script lang="ts">
  import { createEventDispatcher, onDestroy } from "svelte";
  import SfIcon from "./SfIcon.svelte";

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

  const dispatch = createEventDispatcher();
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
    } catch (e) {
      sessionError = `Не удалось загрузить cookies: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      sessionBusy = false;
      input.value = "";
    }
  }

  function isSearchLink(raw: string) {
    try {
      const parsed = new URL(raw.trim());
      const host = parsed.hostname.toLowerCase();
      const isVkHost = ["vk.com", "vk.ru"].some((domain) => host === domain || host.endsWith(`.${domain}`));
      return parsed.protocol === "https:" && isVkHost && parsed.pathname === "/audio" && parsed.searchParams.has("q");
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

  onDestroy(stopPolling);
</script>

<section class="vk-import" aria-labelledby="vk-import-title">
  <div class="heading">
    <h2 id="vk-import-title">Импорт из VK Music</h2>
    <button class="outline secondary" on:click={() => dispatch("close")}>Закрыть</button>
  </div>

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

  <details class="session">
    <summary>Обновить VK-сессию (cookies)</summary>
    <p>
      Выберите JSON-файлы, выгруженные расширением J2TEAM Cookies:
      один со вкладки <code>vk.ru</code>, второй — со вкладки
      <code>https://login.vk.ru/?act=web_token</code>. Сервер сам возьмёт из них
      remixsid и p, проверит сессию и будет обновлять токены.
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
</style>
