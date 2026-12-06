// Разбор cookies VK, скопированных в буфер обмена, в формат «экспортов»,
// который понимает сервер (/api/v1/vk/session → resolver parseCookieExports):
// объект {cookies: [...]} (J2TEAM) или «голый» массив [{name, value, domain}] (Cookie-Editor).

export type PastedCookie = { name: string; value: string; domain: string };

/** Нужная серверу пара: remixsid (vk.ru) и p (login.vk.ru). */
export const REQUIRED_COOKIES = ["remixsid", "p"] as const;

const MAX_TEXT = 128 * 1024;
const COOKIE_NAME_RE = /^[A-Za-z0-9_.-]{1,64}$/;

function isCookieObject(value: unknown): boolean {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as Record<string, unknown>).name === "string" &&
    typeof (value as Record<string, unknown>).value === "string"
  );
}

function isExport(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(isCookieObject);
  return (
    !!value &&
    typeof value === "object" &&
    Array.isArray((value as { cookies?: unknown }).cookies)
  );
}

/** Строка заголовка Cookie: «p=…; remixsid=…». */
function parseHeaderString(text: string): PastedCookie[] {
  const body = text.replace(/^\s*cookie:\s*/i, "");
  const cookies: PastedCookie[] = [];
  for (const part of body.split(/;\s*|\n+/)) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (COOKIE_NAME_RE.test(name) && value) cookies.push({ name, value, domain: "" });
  }
  return cookies;
}

/** Netscape cookies.txt: domain, flag, path, secure, expiry, name, value через табуляцию. */
function parseNetscape(text: string): PastedCookie[] {
  const cookies: PastedCookie[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^#HttpOnly_/, "").trim();
    if (!line || line.startsWith("#")) continue;
    const fields = line.split("\t");
    if (fields.length < 7) continue;
    const [domain, , , , , name, value] = fields;
    if (COOKIE_NAME_RE.test(name) && value) cookies.push({ name, value: value.trim(), domain });
  }
  return cookies;
}

/**
 * Текст из буфера → список экспортов для сервера. Бросает Error с понятным
 * сообщением, если в тексте нет ни одной cookie.
 */
export function parseCookieText(text: string): unknown[] {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("буфер обмена пуст");
  if (trimmed.length > MAX_TEXT) throw new Error("скопированный текст больше 128 КБ");

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error("скопированный текст похож на JSON, но не разбирается — скопируйте экспорт целиком");
    }
    // Массив из нескольких экспортов (например, два J2TEAM-файла подряд).
    if (Array.isArray(parsed) && parsed.length && parsed.every((item) => isExport(item) && !isCookieObject(item))) {
      return parsed;
    }
    if (isExport(parsed)) return [parsed];
    throw new Error("в JSON не найден список cookies");
  }

  const netscape = parseNetscape(trimmed);
  if (netscape.length) return [netscape];
  const header = parseHeaderString(trimmed);
  if (header.length) return [header];
  throw new Error("в скопированном тексте не найдено cookies VK");
}

function cookiesOf(item: unknown): PastedCookie[] {
  const list = Array.isArray(item)
    ? item
    : ((item as { cookies?: unknown[] } | null)?.cookies ?? []);
  return list.filter(isCookieObject) as PastedCookie[];
}

/** Какие из нужных cookies уже есть в собранных экспортах. */
export function foundRequired(exports: unknown[]): Record<(typeof REQUIRED_COOKIES)[number], boolean> {
  const names = new Set(exports.flatMap(cookiesOf).filter((c) => c.value).map((c) => c.name));
  return { remixsid: names.has("remixsid"), p: names.has("p") };
}
