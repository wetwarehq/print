import { declareDiscoveryExtension } from "@x402/extensions/bazaar";
import { BOARDS, PAPER, PICKUP_DATES, SIZES } from "./config";

const optionalEnum = (values: string[], description: string) => ({
  anyOf: [{ type: "string", enum: values }, { type: "string", const: "" }, { type: "null" }],
  description,
});

const pickupDates = Array.from(
  { length: (Date.parse(`${PICKUP_DATES[1]}T00:00:00Z`) - Date.parse(`${PICKUP_DATES[0]}T00:00:00Z`)) / 86_400_000 + 1 },
  (_, index) => new Date(Date.parse(`${PICKUP_DATES[0]}T00:00:00Z`) + index * 86_400_000).toISOString().slice(0, 10),
);

export const ORDER_REQUEST_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string", minLength: 1, maxLength: 100, pattern: "\\S" },
    contact: { type: "string", minLength: 1, maxLength: 200, pattern: "\\S" },
    pdf: {
      anyOf: [
        { type: "string", format: "uri", pattern: "^https://", minLength: 1 },
        { type: "string", pattern: "^\\s*$" },
        { type: "null" },
      ],
      maxLength: 2000,
      description: "HTTPS URL of the PDF; provide exactly one of pdf or upload.",
    },
    upload: {
      anyOf: [
        { type: "string", pattern: "^[a-z2-7]{16}$" },
        { type: "string", pattern: "^\\s*$" },
        { type: "null" },
      ],
      maxLength: 16,
      description: "Upload id returned by PUT /print/upload; provide exactly one of pdf or upload.",
    },
    track: optionalEnum(Object.keys(BOARDS), "Track; defaults to main."),
    size: optionalEnum(Object.keys(SIZES), "Poster size; defaults to A0 for main and A1 for workshop."),
    orientation: optionalEnum(["landscape", "portrait"], "Poster orientation; defaults by track."),
    pickup_date: {
      anyOf: [
        { type: "string", format: "date", pattern: "^\\d{4}-\\d{2}-\\d{2}$", enum: pickupDates },
        { type: "string", pattern: "^\\s*$" },
        { type: "null" },
      ],
      maxLength: 10,
      description: `Optional pickup date between ${PICKUP_DATES[0]} and ${PICKUP_DATES[1]} inclusive.`,
    },
    promo_code: { type: ["string", "null"], maxLength: 32, description: "Optional single-use promotion code." },
    notes: { type: ["string", "null"], maxLength: 500 },
  },
  required: ["name", "contact"],
  allOf: [
    {
      oneOf: [
        {
          required: ["pdf"],
          properties: { pdf: { type: "string", minLength: 1 } },
          not: { required: ["upload"], properties: { upload: { type: "string", minLength: 1 } } },
        },
        {
          required: ["upload"],
          properties: { upload: { type: "string", minLength: 1 } },
          not: { required: ["pdf"], properties: { pdf: { type: "string", minLength: 1 } } },
        },
      ],
    },
  ],
};

export const ORDER_REQUEST_EXAMPLE = {
  name: "Ada Lovelace",
  contact: "ada@example.com",
  pdf: "https://example.com/poster.pdf",
  track: "main",
  size: "A0",
  orientation: "landscape",
  pickup_date: PICKUP_DATES[0],
  notes: "Poster #1234",
};

export const ORDER_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    id: { type: "string" },
    status: { type: "string", const: "paid" },
    status_url: { type: "string", format: "uri" },
    passphrase: { type: "string" },
    name: { type: "string" },
    contact: { type: "string" },
    size: { type: "string", enum: Object.keys(SIZES) },
    orientation: { type: "string", enum: ["landscape", "portrait"] },
    track: { type: "string", enum: Object.keys(BOARDS) },
    pickup_date: { type: ["string", "null"], maxLength: 10 },
    notes: { type: ["string", "null"], maxLength: 500 },
    poster: {
      oneOf: [
        { type: "object", properties: { upload: { type: "string", pattern: "^[a-z2-7]{16}$" } }, required: ["upload"] },
        { type: "object", properties: { url: { type: "string", format: "uri" } }, required: ["url"] },
      ],
    },
    paper: { type: "string" },
    pickup: { type: "string" },
    price: {
      type: "object",
      properties: { amount: { type: "string" }, currency: { type: "string", const: "USDC" } },
      required: ["amount", "currency"],
    },
  },
  required: [
    "id",
    "status",
    "status_url",
    "passphrase",
    "name",
    "contact",
    "size",
    "orientation",
    "track",
    "pickup_date",
    "notes",
    "poster",
    "paper",
    "pickup",
    "price",
  ],
};

export const ORDER_RESPONSE_EXAMPLE = (env: Env) => ({
  id: "abcdefghijklmnopqrstuvwxyz234567",
  status: "paid",
  status_url: `${env.ORIGIN}/print/abcdefghijklmnopqrstuvwxyz234567`,
  passphrase: "amber-monarch-harbour",
  name: ORDER_REQUEST_EXAMPLE.name,
  contact: ORDER_REQUEST_EXAMPLE.contact,
  size: ORDER_REQUEST_EXAMPLE.size,
  orientation: ORDER_REQUEST_EXAMPLE.orientation,
  track: ORDER_REQUEST_EXAMPLE.track,
  pickup_date: ORDER_REQUEST_EXAMPLE.pickup_date,
  notes: ORDER_REQUEST_EXAMPLE.notes,
  poster: { url: ORDER_REQUEST_EXAMPLE.pdf },
  paper: PAPER,
  pickup: env.PICKUP,
  price: { amount: env.PRICE_USDC, currency: "USDC" },
});

export const orderBazaarExtension = (env: Env) =>
  declareDiscoveryExtension({
    bodyType: "json",
    input: ORDER_REQUEST_EXAMPLE,
    inputSchema: ORDER_REQUEST_SCHEMA,
    output: { example: ORDER_RESPONSE_EXAMPLE(env) },
  });
