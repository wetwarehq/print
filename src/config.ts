export const SIZES = {
  A0: { mm: [841, 1189] },
  A1: { mm: [594, 841] },
} as const;
export type Size = keyof typeof SIZES;

export const BOARDS = {
  main: { cm: [140, 90], orientation: "landscape", default_size: "A0" },
  workshop: { cm: [61, 85], orientation: "portrait", default_size: "A1" },
} as const;
export type Track = keyof typeof BOARDS;
export type Orientation = "landscape" | "portrait";

export const PAPER = "200gsm matte";
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_JSON_BYTES = 16 * 1024;
export const PICKUP_DATES = ["2026-12-07", "2026-12-13"] as const;
export const REPO = "https://github.com/wetwarehq/print";

export const sydneyDate = (now = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(now);
export const usdcPrice = (env: Env, pickup_date: string | null, now = Date.now()) =>
  pickup_date && pickup_date > sydneyDate(now) ? env.PRICE_USDC_LATER : env.PRICE_USDC;

export const STATUSES = [
  "awaiting_payment",
  "paid",
  "printing",
  "ready",
  "picked_up",
  "cancelled",
  "refunded",
] as const;
export type Status = (typeof STATUSES)[number];

export const TRANSITIONS: Record<Status, readonly Status[]> = {
  awaiting_payment: ["paid", "cancelled"],
  paid: ["printing", "ready", "cancelled", "refunded"],
  printing: ["ready", "refunded"],
  ready: ["picked_up", "refunded"],
  picked_up: [],
  cancelled: [],
  refunded: [],
};

export function fits(size: Size, orientation: Orientation, track: Track): boolean {
  const [short, long] = SIZES[size].mm.map((mm) => mm / 10);
  const [w, h] = orientation === "landscape" ? [long, short] : [short, long];
  const [bw, bh] = BOARDS[track].cm;
  return w <= bw && h <= bh;
}
