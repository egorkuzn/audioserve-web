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
      target.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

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

  it("показывает результаты поиска и отправляет выбранные треки одним пакетом", async () => {
    let importBody: { urls?: string[]; url?: string } | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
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
      target.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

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
});
