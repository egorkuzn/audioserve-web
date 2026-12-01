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
});
