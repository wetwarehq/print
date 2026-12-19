import {
  BOARDS,
  fits,
  MAX_UPLOAD_BYTES,
  PICKUP_DATES,
  SIZES,
  type Orientation,
  type Size,
  type Track,
} from "./config";

export interface OrderInput {
  name: string;
  contact: string;
  size: Size;
  orientation: Orientation;
  track: Track;
  pickup_date: string | null;
  promo_code: string | null;
  notes: string | null;
  poster: { upload: string } | { url: string };
}

export class InputError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: 400 | 404 | 413 | 415 | 422 = 400,
  ) {
    super(message);
  }
}

const UPLOAD_ID = /^[a-z2-7]{16}$/;
const MAX_PDF_REDIRECTS = 3;

function isPrivateOrLocalHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!host || host === "localhost" || !host.includes(".")) return true;
  if (
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return true;
  }
  // Reject all IPv6 literals and dotted-quad/integer IPv4 literals to prevent SSRF to loopback/private/link-local space.
  if (host.includes(":") || /^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return false;
}

export function parseSafePublicHttpsUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new InputError("invalid_field", "pdf must be an https URL");
  }
  if (parsed.protocol !== "https:") {
    throw new InputError("invalid_field", "pdf must be an https URL");
  }
  if (parsed.username || parsed.password) {
    throw new InputError("invalid_field", "pdf URL must not contain credentials");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new InputError("invalid_field", "pdf URL must use standard HTTPS port 443");
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new InputError("invalid_field", "pdf URL must use a public hostname");
  }
  return parsed;
}

export async function safeFetchPublicHttps(
  rawUrl: string,
  init: Omit<RequestInit, "redirect"> = {},
): Promise<Response> {
  let current = parseSafePublicHttpsUrl(rawUrl);
  for (let hop = 0; hop <= MAX_PDF_REDIRECTS; hop++) {
    const res = await fetch(current.toString(), { ...init, redirect: "manual" });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      res.body?.cancel();
      if (!location || hop === MAX_PDF_REDIRECTS) {
        throw new InputError("pdf_unreachable", "pdf URL redirected too many times or lacked Location", 422);
      }
      current = parseSafePublicHttpsUrl(new URL(location, current).toString());
      continue;
    }
    return res;
  }
  throw new InputError("pdf_unreachable", "could not fetch pdf URL", 422);
}

export const normalizePromoCode = (value: string) => value.toUpperCase().replace(/[\s-]/g, "");

function text(body: Record<string, unknown>, key: string, max: number, required: boolean): string | null {
  const value = body[key];
  if (value === undefined || value === null || value === "") {
    if (required) throw new InputError("missing_field", `${key} is required`);
    return null;
  }
  if (typeof value !== "string") throw new InputError("invalid_field", `${key} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new InputError("invalid_field", `${key} must be at most ${max} characters`);
  if (required && !trimmed) throw new InputError("missing_field", `${key} is required`);
  return trimmed || null;
}

function oneOf<T extends string>(body: Record<string, unknown>, key: string, allowed: readonly T[]): T | undefined {
  const value = body[key];
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new InputError("invalid_field", `${key} must be one of ${allowed.join(", ")}`);
  }
  return value as T;
}

export function parseOrder(body: unknown): OrderInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new InputError("invalid_body", "body must be a JSON object");
  }
  const b = body as Record<string, unknown>;
  const name = text(b, "name", 100, true)!;
  const contact = text(b, "contact", 200, true)!;
  const notes = text(b, "notes", 500, false);
  const track = oneOf(b, "track", Object.keys(BOARDS) as Track[]) ?? "main";
  const size = oneOf(b, "size", Object.keys(SIZES) as Size[]) ?? BOARDS[track].default_size;
  const orientation = oneOf(b, "orientation", ["landscape", "portrait"] as const) ?? BOARDS[track].orientation;
  if (!fits(size, orientation, track)) {
    const [w, h] = BOARDS[track].cm;
    throw new InputError(
      "does_not_fit_board",
      `${size} ${orientation} does not fit the NeurIPS ${track} poster board (${w} x ${h} cm)`,
      422,
    );
  }

  const pickup_date = text(b, "pickup_date", 10, false);
  if (pickup_date !== null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pickup_date) || pickup_date < PICKUP_DATES[0] || pickup_date > PICKUP_DATES[1]) {
      throw new InputError("invalid_field", `pickup_date must be between ${PICKUP_DATES[0]} and ${PICKUP_DATES[1]}`);
    }
  }

  const promoCode = text(b, "promo_code", 32, false);
  const promo_code = promoCode === null ? null : normalizePromoCode(promoCode);

  const upload = text(b, "upload", 16, false);
  const url = text(b, "pdf", 2000, false);
  if ((upload === null) === (url === null)) {
    throw new InputError("missing_poster", "provide exactly one of pdf (https URL) or upload (id from PUT /print/upload)");
  }
  let poster: OrderInput["poster"];
  if (upload !== null) {
    if (!UPLOAD_ID.test(upload)) throw new InputError("invalid_field", "upload is not a valid upload id");
    poster = { upload };
  } else {
    const parsed = parseSafePublicHttpsUrl(url!);
    poster = { url: parsed.toString() };
  }

  return { name, contact, size, orientation, track, pickup_date, promo_code, notes, poster };
}

export async function checkPoster(poster: OrderInput["poster"], env: Env): Promise<void> {
  if ("upload" in poster) {
    const head = await env.POSTERS.head(uploadKey(poster.upload));
    if (!head) throw new InputError("upload_not_found", "upload not found; PUT the PDF to /print/upload first", 404);
    return;
  }
  let res: Response;
  try {
    res = await safeFetchPublicHttps(poster.url, {
      headers: { Range: "bytes=0-1023", "User-Agent": "wetware-print/1.0" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    if (err instanceof InputError) throw err;
    throw new InputError("pdf_unreachable", "could not fetch pdf URL", 422);
  }
  if (!res.ok) {
    res.body?.cancel();
    throw new InputError("pdf_unreachable", `pdf URL returned HTTP ${res.status}`, 422);
  }
  const total = Number(res.headers.get("content-range")?.split("/")[1] ?? (res.status === 200 ? res.headers.get("content-length") : NaN));
  if (Number.isFinite(total) && total > MAX_UPLOAD_BYTES) {
    res.body?.cancel();
    throw new InputError("pdf_too_large", `pdf must be at most ${MAX_UPLOAD_BYTES} bytes`, 413);
  }
  if (!(await startsWithPdf(res.body))) {
    throw new InputError("not_a_pdf", "pdf URL must point directly at a PDF file", 415);
  }
}

export async function startsWithPdf(body: ReadableStream<Uint8Array> | null): Promise<boolean> {
  if (!body) return false;
  const reader = body.getReader();
  const head = new Uint8Array(5);
  let filled = 0;
  try {
    while (filled < 5) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = Math.min(5 - filled, value.length);
      head.set(value.subarray(0, take), filled);
      filled += take;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return new TextDecoder().decode(head.subarray(0, filled)) === "%PDF-";
}

export const uploadKey = (id: string) => `uploads/${id}.pdf`;
