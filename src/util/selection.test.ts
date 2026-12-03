import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  describeSelection,
  isSelectableFolder,
  longpress,
  LongPressTracker,
  pluralRu,
  toggleSelection,
  topLevelPaths,
} from "./selection";
import type { Selection } from "./selection";

describe("LongPressTracker", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("срабатывает через 500 мс удержания", () => {
    const fire = vi.fn();
    const t = new LongPressTracker(fire);
    t.start(10, 10);
    vi.advanceTimersByTime(499);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fire).toHaveBeenCalledOnce();
    expect(t.end()).toBe(true);
  });

  it("короткий тап не срабатывает", () => {
    const fire = vi.fn();
    const t = new LongPressTracker(fire);
    t.start(0, 0);
    vi.advanceTimersByTime(200);
    expect(t.end()).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(fire).not.toHaveBeenCalled();
  });

  it("сдвиг больше 10 px отменяет удержание, меньше — нет", () => {
    const fire = vi.fn();
    const t = new LongPressTracker(fire);
    t.start(0, 0);
    t.move(6, 6); // ~8.5 px
    expect(t.pending).toBe(true);
    t.move(0, 11);
    expect(t.pending).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(fire).not.toHaveBeenCalled();
  });
});

describe("longpress action", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function touch(node: HTMLElement, type: string, x = 0, y = 0) {
    const ev = new Event(type, { bubbles: true, cancelable: true }) as any;
    ev.touches = type === "touchend" ? [] : [{ clientX: x, clientY: y }];
    node.dispatchEvent(ev);
    return ev as Event;
  }

  it("touch: событие, вибрация и подавление клика", () => {
    const node = document.createElement("li");
    const vibrate = vi.fn();
    (navigator as any).vibrate = vibrate;
    const onLong = vi.fn();
    const onClick = vi.fn();
    node.addEventListener("longpress", onLong);
    const action = longpress(node);
    node.addEventListener("click", onClick);

    touch(node, "touchstart", 5, 5);
    vi.advanceTimersByTime(500);
    expect(onLong).toHaveBeenCalledOnce();
    expect(vibrate).toHaveBeenCalledWith(10);
    const end = touch(node, "touchend");
    expect(end.defaultPrevented).toBe(true);
    node.click();
    expect(onClick).not.toHaveBeenCalled();
    // следующий обычный тап проходит
    node.click();
    expect(onClick).toHaveBeenCalledOnce();
    action.destroy();
    delete (navigator as any).vibrate;
  });

  it("touch: прокрутка не включает удержание", () => {
    const node = document.createElement("li");
    const onLong = vi.fn();
    node.addEventListener("longpress", onLong);
    longpress(node);
    touch(node, "touchstart", 0, 0);
    touch(node, "touchmove", 0, 30);
    vi.advanceTimersByTime(800);
    expect(onLong).not.toHaveBeenCalled();
  });

  it("выключенное действие не срабатывает", () => {
    const node = document.createElement("li");
    const onLong = vi.fn();
    node.addEventListener("longpress", onLong);
    longpress(node, { enabled: false });
    touch(node, "touchstart");
    vi.advanceTimersByTime(800);
    expect(onLong).not.toHaveBeenCalled();
  });
});

describe("выбор", () => {
  it("toggle отмечает и снимает отметку, не мутируя исходный Map", () => {
    const empty: Selection = new Map();
    const one = toggleSelection(empty, "A/B", "folder");
    expect(empty.size).toBe(0);
    expect(one.get("A/B")).toBe("folder");
    expect(toggleSelection(one, "A/B", "folder").size).toBe(0);
  });

  it("topLevelPaths оставляет только верхние пути по компонентам", () => {
    expect(topLevelPaths(["Кино/Легенда", "Кино", "Кино 2/X", "Кино/Легенда/01.mp3", "Кино"]))
      .toEqual(["Кино", "Кино 2/X"]);
  });

  it("папки удаляются только на глубине 1–2", () => {
    expect(isSelectableFolder("A")).toBe(true);
    expect(isSelectableFolder("A/B")).toBe(true);
    expect(isSelectableFolder("A/B/C")).toBe(false);
    expect(isSelectableFolder("")).toBe(false);
  });

  it("русское согласование", () => {
    const f = (n: number) => pluralRu(n, "объект", "объекта", "объектов");
    expect([1, 2, 5, 11, 12, 21, 22, 25, 111].map(f)).toEqual([
      "объект", "объекта", "объектов", "объектов", "объектов", "объект", "объекта", "объектов", "объектов",
    ]);
  });

  it("тексты алерта", () => {
    const sel: Selection = new Map([
      ["Кино", "folder"],
      ["Кино/Легенда", "folder"],
      ["Adele/21", "folder"],
      ["Adele/25/01 - Hello.mp3", "file"],
      ["Adele/25/02 - Send My Love.mp3", "file"],
    ]);
    const d = describeSelection(sel);
    expect(d.count).toBe(4);
    expect(d.title).toBe("Удалить 4 объекта?");
    expect(d.message).toContain("исполнитель «Кино» со всеми альбомами");
    expect(d.message).toContain("альбом «21»");
    expect(d.message).toContain("2 трека");
    expect(d.message).toContain("нельзя");

    const single = describeSelection(new Map([["A/B/01 - Hello.mp3", "file"]]));
    expect(single.title).toBe("Удалить «01 - Hello»?");
    expect(single.message.startsWith("Будет удалён трек «01 - Hello»")).toBe(true);
  });
});
