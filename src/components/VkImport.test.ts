import { tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import VkImport from "./VkImport.svelte";

const baseJob = {
  total: 0,
  done: 0,
  errors: [] as string[],
  tracks: [] as Array<{ title: string; path?: string; duplicate: boolean; error?: string }>,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("VkImport", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("продолжает опрос после первого промежуточного статуса", async () => {
    let pollCount = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === "/api/v1/vk/library/export") return jsonResponse({ status: "none" });
      if (url === "/api/v1/import") {
        return jsonResponse({ job_id: "job-1" }, 202);
      }

      pollCount += 1;
      if (pollCount === 1) {
        return jsonResponse({ ...baseJob, job_id: "job-1", status: "resolving" });
      }
      return jsonResponse({
        ...baseJob,
        job_id: "job-1",
        status: "done",
        total: 1,
        done: 1,
        tracks: [{ title: "Тестовый трек", duplicate: true }],
      });
    });

    const target = document.createElement("div");
    document.body.append(target);
    const component = new VkImport({ target });

    try {
      const input = target.querySelector<HTMLInputElement>("#vk-url")!;
      input.value = "https://vk.ru/audio-1_2";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await tick();
      target.querySelector("#vk-url")!.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      await vi.waitFor(
        () => {
          expect(target.querySelector("strong")?.textContent).toBe("Готово");
        },
        { timeout: 4000 },
      );
      expect(pollCount).toBeGreaterThanOrEqual(2);
      expect(target.querySelector("li")?.textContent).toContain("уже в библиотеке");
    } finally {
      component.$destroy();
      target.remove();
    }
  });

  it("собирает cookies из двух вставок буфера и отправляет их одним запросом", async () => {
    let sessionBody: { exports?: unknown[] } | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/v1/vk/library/export") return jsonResponse({ status: "none" });
      if (url === "/api/v1/vk/session") {
        sessionBody = JSON.parse(String(init?.body));
        return jsonResponse({ ok: true, user: "viola" });
      }
      throw new Error(`неожиданный запрос ${url}`);
    });
    const clips = ["remixsid=sid_abc123", "p=vk1.second-part"];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { readText: vi.fn(async () => clips.shift() ?? "") },
    });

    const target = document.createElement("div");
    document.body.append(target);
    const component = new VkImport({ target });

    try {
      const paste = Array.from(target.querySelectorAll<HTMLButtonElement>("button")).find(
        (button) => button.textContent?.trim() === "Вставить из буфера обмена",
      )!;
      paste.click();
      await vi.waitFor(() => expect(target.textContent).toContain("не хватает p"));
      expect(sessionBody).toBeNull();

      paste.click();
      await vi.waitFor(() => expect(target.querySelector(".session-ok")?.textContent).toContain("viola"));
      expect(sessionBody!.exports).toHaveLength(2);
    } finally {
      component.$destroy();
      target.remove();
      Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("обычный поиск отправляет запрос как поиск VK", async () => {
    let searchBody: { url?: string } | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/v1/vk/library/export") return jsonResponse({ status: "none" });
      if (url === "/api/v1/vk/search") {
        searchBody = JSON.parse(String(init?.body));
        return jsonResponse({
          tracks: [{ source_id: "vk:-1_2", artist: "Кино", title: "Группа крови", url: "https://vk.ru/audio-1_2" }],
        });
      }
      throw new Error(`неожиданный запрос ${url}`);
    });

    const target = document.createElement("div");
    document.body.append(target);
    const component = new VkImport({ target });

    try {
      const input = target.querySelector<HTMLInputElement>("#vk-query")!;
      input.value = "кино группа крови";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await tick();
      input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      await vi.waitFor(() => expect(target.querySelectorAll(".result")).toHaveLength(1));
      expect(searchBody).toEqual({
        url: "https://vk.ru/audio?q=%D0%BA%D0%B8%D0%BD%D0%BE%20%D0%B3%D1%80%D1%83%D0%BF%D0%BF%D0%B0%20%D0%BA%D1%80%D0%BE%D0%B2%D0%B8",
      });
    } finally {
      component.$destroy();
      target.remove();
    }
  });

  it("показывает результаты поиска и отправляет выбранные треки одним пакетом", async () => {
    let importBody: { urls?: string[]; url?: string } | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/v1/vk/library/export") return jsonResponse({ status: "none" });
      if (url === "/api/v1/vk/search") {
        return jsonResponse({
          tracks: [
            { source_id: "vk:-1_2", artist: "Кино", title: "Первый", album: "Альбом", url: "https://vk.ru/audio-1_2", cover_url: "https://sun1-29.vkuserphoto.ru/cover.jpg" },
            { source_id: "vk:-3_4", artist: "Кино", title: "Второй", url: "https://vk.ru/audio-3_4" },
          ],
        });
      }
      if (url === "/api/v1/import") {
        importBody = JSON.parse(String(init?.body));
        return jsonResponse({ job_id: "job-2" }, 202);
      }
      return jsonResponse({
        ...baseJob,
        job_id: "job-2",
        status: "done",
        total: 2,
        done: 2,
        tracks: [
          { title: "Первый", duplicate: false },
          { title: "Второй", duplicate: false },
        ],
      });
    });

    const target = document.createElement("div");
    document.body.append(target);
    const component = new VkImport({ target });

    try {
      const input = target.querySelector<HTMLInputElement>("#vk-url")!;
      input.value = "https://m.vk.ru/audio?section=general&q=%D0%9A%D0%B8%D0%BD%D0%BE";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await tick();
      target.querySelector("#vk-url")!.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      await vi.waitFor(() => expect(target.querySelectorAll(".result")).toHaveLength(2));
      expect(target.querySelectorAll(".track-cover")).toHaveLength(2);
      expect(target.querySelectorAll(".track-cover img")).toHaveLength(1);
      expect(target.querySelector(".track-cover img")?.getAttribute("src")).toBe(
        "https://sun1-29.vkuserphoto.ru/cover.jpg",
      );
      expect(importBody).toBeNull();
      expect(target.querySelector<HTMLButtonElement>(".results > button")!.disabled).toBe(true);

      const selectAll = Array.from(target.querySelectorAll<HTMLButtonElement>("button")).find(
        (button) => button.textContent?.trim() === "Выбрать все",
      )!;
      selectAll.click();
      await tick();
      const download = target.querySelector<HTMLButtonElement>(".results > button")!;
      expect(download.textContent).toContain("(2)");
      expect(download.disabled).toBe(false);
      download.click();

      await vi.waitFor(() => expect(target.querySelector(".job strong")?.textContent).toBe("Готово"));
      expect(importBody).toEqual({
        urls: ["https://vk.ru/audio-1_2", "https://vk.ru/audio-3_4"],
      });
      expect(target.querySelectorAll(".job li")).toHaveLength(2);
    } finally {
      component.$destroy();
      target.remove();
    }
  });

  const runningExport = {
    status: "running",
    pause_reason: null,
    error: null,
    url: "https://vk.ru/audios1032904",
    truncated: false,
    total: 5000,
    pending: 4880,
    done: 100,
    skipped: 15,
    failed: 5,
    processed: 120,
    current: "Кино — Группа крови",
    recent_errors: [{ title: "Кино — Звезда", error: "VK не отдал ссылку на трек" }],
    estimated_bytes_left: 4880 * 8 * 1024 * 1024,
    free_bytes: 200 * 1024 ** 3,
    can_control: true,
  };

  it("подхватывает активную выгрузку при открытии и ставит её на паузу", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? "GET" });
      if (url === "/api/v1/vk/library/export/pause") {
        return jsonResponse({ ...runningExport, status: "paused", pause_reason: "user", current: null });
      }
      return jsonResponse(runningExport);
    });

    const target = document.createElement("div");
    document.body.append(target);
    const component = new VkImport({ target });

    try {
      await vi.waitFor(() => expect(target.querySelector(".library-count")?.textContent).toBe("120 из 5000"));
      expect(target.querySelector(".library-current")?.textContent).toContain("Группа крови");
      expect(target.querySelector<HTMLProgressElement>(".library-progress progress")!.value).toBe(120);
      // Пока выгрузка идёт, новую посчитать нельзя.
      expect(target.querySelector<HTMLInputElement>("#vk-library-url")!.disabled).toBe(true);

      const buttons = () => Array.from(target.querySelectorAll<HTMLButtonElement>(".library-actions button"));
      expect(buttons().map((button) => button.textContent?.trim())).toEqual([
        "Пауза",
        "Повторить ошибочные (5)",
        "Отменить",
      ]);
      buttons()[0].click();
      await vi.waitFor(() => expect(target.querySelector(".library-progress strong")?.textContent).toBe("Пауза"));
      expect(calls).toContainEqual({ url: "/api/v1/vk/library/export/pause", method: "POST" });
      expect(buttons()[0].textContent?.trim()).toBe("Продолжить");
      expect(target.querySelector(".library-hint")?.textContent).toContain("возобновить");
    } finally {
      component.$destroy();
      target.remove();
    }
  });

  it("считает музыку, предупреждает о месте и запускает выгрузку", async () => {
    let previewBody: unknown = null;
    let exportBody: unknown = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/v1/vk/library/preview") {
        previewBody = JSON.parse(String(init?.body));
        return jsonResponse({
          url: "https://vk.ru/audios1032904",
          total: 1200,
          vk_count: 1200,
          truncated: false,
          existing: 200,
          unavailable: 3,
          to_download: 997,
          estimated_bytes: 997 * 8 * 1024 * 1024,
          free_bytes: 5 * 1024 ** 3,
          min_free_bytes: 2 * 1024 ** 3,
          enough_space: false,
        });
      }
      if (url === "/api/v1/vk/library/export" && init?.method === "POST") {
        exportBody = JSON.parse(String(init?.body));
        return jsonResponse({ ...runningExport, status: "listing", total: 0, processed: 0, current: null }, 202);
      }
      return jsonResponse({ status: "none" });
    });

    const target = document.createElement("div");
    document.body.append(target);
    const component = new VkImport({ target });

    try {
      const input = target.querySelector<HTMLInputElement>("#vk-library-url")!;
      input.value = "vk.ru/audios1032904";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await tick();
      input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      await vi.waitFor(() => expect(target.querySelector(".library-summary")).not.toBeNull());
      expect(previewBody).toEqual({ url: "vk.ru/audios1032904" });
      expect(target.querySelector(".library-summary")?.textContent).toContain("Будет скачано: 997");
      expect(target.querySelector(".library-warning")?.textContent).toContain("Места может не хватить");
      const start = target.querySelector<HTMLButtonElement>(".library-summary button")!;
      expect(start.textContent?.trim()).toBe("Выгрузить 997 треков (~7,8 ГБ)");

      start.click();
      await vi.waitFor(() =>
        expect(target.querySelector(".library-progress strong")?.textContent).toBe("Получение списка треков из VK"),
      );
      expect(exportBody).toEqual({ url: "vk.ru/audios1032904" });
      expect(target.querySelector(".library-summary")).toBeNull();
    } finally {
      component.$destroy();
      target.remove();
    }
  });
});
