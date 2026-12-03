// Режим выбора в каталоге: долгое удержание, множественный выбор и тексты подтверждения удаления.

export const LONG_PRESS_MS = 500;
export const MOVE_TOLERANCE_PX = 10;

export type SelectionKind = "file" | "folder";

// ---------- Удержание ----------

export interface LongPressOptions {
  delay?: number;
  tolerance?: number;
}

/** Машина состояний удержания без DOM: таймер 500 мс, отмена сдвигом > 10 px. */
export class LongPressTracker {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private x = 0;
  private y = 0;
  /** Удержание сработало в текущем касании. */
  fired = false;
  readonly delay: number;
  readonly tolerance: number;

  constructor(private onFire: () => void, opts: LongPressOptions = {}) {
    this.delay = opts.delay ?? LONG_PRESS_MS;
    this.tolerance = opts.tolerance ?? MOVE_TOLERANCE_PX;
  }

  get pending(): boolean {
    return this.timer !== null;
  }

  start(x: number, y: number) {
    this.clear();
    this.fired = false;
    this.x = x;
    this.y = y;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.fired = true;
      this.onFire();
    }, this.delay);
  }

  move(x: number, y: number) {
    if (!this.timer) return;
    if (Math.hypot(x - this.x, y - this.y) > this.tolerance) {
      this.clear();
    }
  }

  /** Конец касания; возвращает true, если удержание сработало (клик нужно подавить). */
  end(): boolean {
    this.clear();
    return this.fired;
  }

  cancel() {
    this.clear();
    this.fired = false;
  }

  private clear() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

export interface LongPressParams extends LongPressOptions {
  enabled?: boolean;
}

/**
 * Svelte-action: событие `longpress` на элементе. Мышь и стилус — pointer-события,
 * палец — touch-события (iOS Safari не всегда присылает pointercancel при прокрутке).
 * После срабатывания подавляет ближайший click и контекстное меню, вибрирует на Android.
 */
export function longpress(node: HTMLElement, params: LongPressParams = {}) {
  let enabled = params.enabled ?? true;
  let suppressClick = false;
  let suppressTimer: ReturnType<typeof setTimeout> | null = null;

  const tracker = new LongPressTracker(() => {
    suppressClick = true;
    if (suppressTimer) clearTimeout(suppressTimer);
    // Если click так и не придёт (touchend с preventDefault), не глотаем следующий тап.
    suppressTimer = setTimeout(() => (suppressClick = false), 800);
    try {
      navigator.vibrate?.(10);
    } catch {
      // vibrate может быть запрещён политикой страницы
    }
    node.dispatchEvent(new CustomEvent("longpress", { bubbles: true }));
  }, params);

  function onPointerDown(e: PointerEvent) {
    if (!enabled || e.pointerType === "touch" || e.button !== 0) return;
    tracker.start(e.clientX, e.clientY);
  }
  function onPointerMove(e: PointerEvent) {
    if (e.pointerType !== "touch") tracker.move(e.clientX, e.clientY);
  }
  function onPointerEnd(e: PointerEvent) {
    if (e.pointerType === "touch") return;
    if (e.type === "pointercancel") tracker.cancel();
    else tracker.end();
  }
  function onTouchStart(e: TouchEvent) {
    if (!enabled || e.touches.length !== 1) {
      tracker.cancel();
      return;
    }
    const t = e.touches[0];
    tracker.start(t.clientX, t.clientY);
  }
  function onTouchMove(e: TouchEvent) {
    const t = e.touches[0];
    if (t) tracker.move(t.clientX, t.clientY);
  }
  function onTouchEnd(e: TouchEvent) {
    if (tracker.end() && e.cancelable) {
      // Не даём браузеру синтезировать click после удержания.
      e.preventDefault();
    }
  }
  function onTouchCancel() {
    tracker.cancel();
  }
  function onClick(e: MouseEvent) {
    if (suppressClick) {
      suppressClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }
  function onContextMenu(e: Event) {
    if (enabled) e.preventDefault();
  }

  node.addEventListener("pointerdown", onPointerDown);
  node.addEventListener("pointermove", onPointerMove);
  node.addEventListener("pointerup", onPointerEnd);
  node.addEventListener("pointercancel", onPointerEnd);
  node.addEventListener("pointerleave", onPointerEnd);
  node.addEventListener("touchstart", onTouchStart, { passive: true });
  node.addEventListener("touchmove", onTouchMove, { passive: true });
  node.addEventListener("touchend", onTouchEnd);
  node.addEventListener("touchcancel", onTouchCancel);
  node.addEventListener("click", onClick, true);
  node.addEventListener("contextmenu", onContextMenu);

  return {
    update(next: LongPressParams = {}) {
      enabled = next.enabled ?? true;
      if (!enabled) tracker.cancel();
    },
    destroy() {
      tracker.cancel();
      if (suppressTimer) clearTimeout(suppressTimer);
      node.removeEventListener("pointerdown", onPointerDown);
      node.removeEventListener("pointermove", onPointerMove);
      node.removeEventListener("pointerup", onPointerEnd);
      node.removeEventListener("pointercancel", onPointerEnd);
      node.removeEventListener("pointerleave", onPointerEnd);
      node.removeEventListener("touchstart", onTouchStart);
      node.removeEventListener("touchmove", onTouchMove);
      node.removeEventListener("touchend", onTouchEnd);
      node.removeEventListener("touchcancel", onTouchCancel);
      node.removeEventListener("click", onClick, true);
      node.removeEventListener("contextmenu", onContextMenu);
    },
  };
}

// ---------- Выбор ----------

export type Selection = Map<string, SelectionKind>;

/** Новый Map с отмеченным или снятым путём (Svelte-store обновляется присваиванием). */
export function toggleSelection(
  selection: Selection,
  path: string,
  kind: SelectionKind
): Selection {
  const next = new Map(selection);
  if (next.has(path)) next.delete(path);
  else next.set(path, kind);
  return next;
}

/** `path` совпадает с `parent` или лежит внутри него (по целым компонентам). */
export function isWithin(path: string, parent: string): boolean {
  return path === parent || path.startsWith(parent + "/");
}

/** Только верхние пути: исполнитель поглощает свои альбомы и треки. */
export function topLevelPaths(paths: Iterable<string>): string[] {
  const sorted = [...new Set(paths)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const out: string[] = [];
  for (const p of sorted) {
    if (!out.some((kept) => isWithin(p, kept))) out.push(p);
  }
  return out;
}

export function pathDepth(path: string): number {
  return path.split("/").filter(Boolean).length;
}

/** Удалять можно папку исполнителя (глубина 1) или альбома (глубина 2). */
export function isSelectableFolder(path: string): boolean {
  const depth = pathDepth(path);
  return depth >= 1 && depth <= 2;
}

/** Русское согласование: 1 трек, 2 трека, 5 треков. */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function baseName(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1] || path;
}

function stripExt(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.substring(0, idx) : name;
}

function joinRu(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return parts.slice(0, -1).join(", ") + " и " + parts[parts.length - 1];
}

/** Заголовок и текст алерта подтверждения. */
export function describeSelection(selection: Selection): {
  title: string;
  message: string;
  count: number;
} {
  const paths = topLevelPaths(selection.keys());
  const tracks: string[] = [];
  const albums: string[] = [];
  const artists: string[] = [];
  for (const p of paths) {
    if (selection.get(p) === "file") tracks.push(p);
    else if (pathDepth(p) === 1) artists.push(p);
    else albums.push(p);
  }
  const count = paths.length;
  const title =
    count === 1
      ? `Удалить «${stripExt(baseName(paths[0]))}»?`
      : `Удалить ${count} ${pluralRu(count, "объект", "объекта", "объектов")}?`;

  const part = (items: string[], one: string, few: string, many: string, name = baseName) =>
    items.length === 1
      ? `${one} «${name(items[0])}»`
      : `${items.length} ${pluralRu(items.length, one, few, many)}`;
  const parts: string[] = [];
  if (artists.length)
    parts.push(
      part(artists, "исполнитель", "исполнителя", "исполнителей") +
        " со всеми альбомами"
    );
  if (albums.length) parts.push(part(albums, "альбом", "альбома", "альбомов"));
  if (tracks.length)
    parts.push(part(tracks, "трек", "трека", "треков", (p) => stripExt(baseName(p))));

  const verb = count === 1 ? "Будет удалён" : "Будут удалены";
  const message =
    count === 0
      ? ""
      : `${verb} ${joinRu(parts)}. Музыка исчезнет у всех пользователей Volna, отменить удаление из приложения нельзя.`;
  return { title, message, count };
}
