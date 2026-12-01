<script lang="ts">
  import { createEventDispatcher, onDestroy } from "svelte";

  type ImportJob = {
    job_id: string;
    status: "queued" | "resolving" | "downloading" | "tagging" | "indexing" | "done" | "error";
    total: number;
    done: number;
    errors: string[];
    tracks: Array<{ title: string; path?: string; duplicate: boolean; error?: string }>;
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
  let error = "";
  let isSubmitting = false;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;

  $: isActive = job && !["done", "error"].includes(job.status);

  async function startImport() {
    if (!url.trim() || isSubmitting || isActive) return;
    error = "";
    job = null;
    isSubmitting = true;
    stopPolling();
    try {
      const response = await fetch("/api/v1/import", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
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
      }
    } catch (e) {
      error = readableError(e);
    }
  }

  function readableError(e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    return `Не удалось выполнить импорт: ${message}. Если требуется новая VK-сессия, обновите cookies на сервере.`;
  }

  function stopPolling() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
  }

  onDestroy(stopPolling);
</script>

<section class="vk-import" aria-labelledby="vk-import-title">
  <div class="heading">
    <h2 id="vk-import-title">Импорт из VK Music</h2>
    <button class="outline secondary" on:click={() => dispatch("close")}>Закрыть</button>
  </div>

  <form on:submit|preventDefault={startImport}>
    <label for="vk-url">Ссылка на трек или плейлист</label>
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
    />
    <button type="submit" disabled={isSubmitting || isActive}>
      {isSubmitting ? "Создание задания…" : isActive ? "Импорт выполняется…" : "Скачать в библиотеку"}
    </button>
  </form>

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
</style>
