import { describe, expect, it } from "vitest";
import { foundRequired, parseCookieText } from "./cookie-paste";

describe("parseCookieText", () => {
  it("принимает JSON-массив Cookie-Editor", () => {
    const text = JSON.stringify([
      { name: "remixsid", value: "sid_abc123", domain: ".vk.ru" },
      { name: "remixlang", value: "0", domain: ".vk.ru" },
    ]);
    const exports = parseCookieText(text);
    expect(exports).toHaveLength(1);
    expect(foundRequired(exports)).toEqual({ remixsid: true, p: false });
  });

  it("принимает J2TEAM-экспорт и массив из двух экспортов", () => {
    const vk = { url: "https://vk.ru/feed", cookies: [{ name: "remixsid", value: "sid_1", domain: ".vk.ru" }] };
    const login = { url: "https://login.vk.ru", cookies: [{ name: "p", value: "vk1.x", domain: ".login.vk.ru" }] };
    expect(parseCookieText(JSON.stringify(vk))).toEqual([vk]);
    const both = parseCookieText(JSON.stringify([vk, login]));
    expect(both).toEqual([vk, login]);
    expect(foundRequired(both)).toEqual({ remixsid: true, p: true });
  });

  it("принимает строку заголовка Cookie", () => {
    const exports = parseCookieText("Cookie: p=vk1.aaa-bbb; remixsid=sid_xyz789; remixlang=0");
    expect(exports).toEqual([
      [
        { name: "p", value: "vk1.aaa-bbb", domain: "" },
        { name: "remixsid", value: "sid_xyz789", domain: "" },
        { name: "remixlang", value: "0", domain: "" },
      ],
    ]);
    expect(foundRequired(exports)).toEqual({ remixsid: true, p: true });
  });

  it("принимает Netscape cookies.txt", () => {
    const text = [
      "# Netscape HTTP Cookie File",
      ".login.vk.ru\tTRUE\t/\tTRUE\t1999999999\tp\tvk1.netscape",
      "#HttpOnly_.vk.ru\tTRUE\t/\tTRUE\t1999999999\tremixsid\tsid_net",
    ].join("\n");
    const [cookies] = parseCookieText(text) as { name: string; domain: string }[][];
    expect(cookies.map((c) => `${c.name}@${c.domain}`)).toEqual(["p@.login.vk.ru", "remixsid@.vk.ru"]);
  });

  it("объясняет, что не так", () => {
    expect(() => parseCookieText("   ")).toThrow(/пуст/);
    expect(() => parseCookieText("{битый json")).toThrow(/не разбирается/);
    expect(() => parseCookieText('{"hello":"world"}')).toThrow(/не найден список cookies/);
    expect(() => parseCookieText("просто текст без cookies")).toThrow(/не найдено cookies/);
    expect(() => parseCookieText("x".repeat(129 * 1024))).toThrow(/128 КБ/);
  });

  it("копит фрагменты: две вставки дают полную пару", () => {
    const first = parseCookieText("remixsid=sid_1");
    expect(foundRequired(first)).toEqual({ remixsid: true, p: false });
    const both = [...first, ...parseCookieText("p=vk1.second")];
    expect(foundRequired(both)).toEqual({ remixsid: true, p: true });
  });
});
