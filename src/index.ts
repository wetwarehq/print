import { Hono, type Context, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { ExactSvmScheme } from "@x402/svm/exact/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import { MAX_JSON_BYTES, MAX_UPLOAD_BYTES, PAPER, STATUSES, TRANSITIONS, type Status } from "./config";
import { botTxt, offer } from "./docs";
import { docsPage, wantsHtml } from "./page";
import { sendOrderEmail, type EmailEvent } from "./email";
import type { Order } from "./orders";
import { newPassphrase, normalizePassphrase } from "./passphrase";
import { checkPoster, InputError, parseOrder, startsWithPdf, uploadKey, type OrderInput } from "./validate";

export { Orders } from "./orders";

type Vars = { order: OrderInput; orderId: string; passphrase: string };
type C = Context<{ Bindings: Env; Variables: Vars }>;

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

const fail = (c: C, status: number, error: string, message: string) =>
  c.json({ error, message }, status as 400);

const store = (env: Env) => env.ORDERS.getByName("orders");

function newId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => alphabet[b & 31]).join("");
}

const clientIp = (c: C) => c.req.header("cf-connecting-ip") ?? "unknown";

function publicOrder(o: Order) {
  const { name: _name, contact: _contact, passphrase: _passphrase, ...rest } = o;
  return rest;
}

// Post as the Discord bot; fall back to the channel webhook if the bot can't reach the channel.
async function postDiscord(env: Env, content: string) {
  const body = JSON.stringify({ content: content.slice(0, 2000), allowed_mentions: { parse: [] } });
  const headers = { "Content-Type": "application/json" };
  if (env.DISCORD_BOT_TOKEN && env.DISCORD_CHANNEL_ID) {
    const res = await fetch(`https://discord.com/api/v10/channels/${env.DISCORD_CHANNEL_ID}/messages`, {
      method: "POST",
      headers: { ...headers, Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      body,
    });
    if (res.ok) return;
    console.error("discord bot post failed, using webhook", res.status, await res.text());
  }
  if (!env.DISCORD_WEBHOOK_URL) return;
  const res = await fetch(env.DISCORD_WEBHOOK_URL, { method: "POST", headers, body });
  if (!res.ok) console.error("discord webhook post failed", res.status, await res.text());
}

function notify(c: C, content: string) {
  c.executionCtx.waitUntil(postDiscord(c.env, content).catch((err) => console.error("discord notify failed", err)));
}

function email(c: C, o: Order, event: EmailEvent) {
  c.executionCtx.waitUntil(sendOrderEmail(c.env, o, event));
}

function describe(o: Order, env: Env): string {
  const poster = "upload" in o.poster ? `${env.ORIGIN}/print/admin/orders/${o.id}/pdf` : o.poster.url;
  const paid =
    o.payment.method === "x402"
      ? `${o.payment.amount} ${o.payment.currency} on ${o.payment.network} tx ${o.payment.transaction}`
      : `awaiting ${o.payment.amount} ${o.payment.currency} by PayID, reference ${o.id}`;
  return [
    `**New print order ${o.id}** (${o.status})`,
    `${o.size} ${o.orientation} ${o.paper}, ${o.track} track, pickup ${o.pickup_date ?? "asap"}`,
    `${o.name} / ${o.contact}`,
    `Payment: ${paid}`,
    `Poster: ${poster}`,
    o.notes ? `Notes: ${o.notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildOrder(id: string, passphrase: string, input: OrderInput, status: Status, payment: Order["payment"]): Order {
  const now = new Date().toISOString();
  return { id, status, created: now, updated: now, ...input, paper: PAPER, payment, pickup_note: null, passphrase };
}

app.onError((err, c) => {
  if (err instanceof InputError) return fail(c, err.status, err.code, err.message);
  console.error(err);
  return fail(c, 500, "internal_error", "internal error");
});

app.notFound((c) => fail(c, 404, "not_found", "not found"));

app.get("/print/static/*", (c) => c.env.ASSETS.fetch(c.req.raw));

app.use("*", async (c, next) => {
  const limiter = c.req.method === "PUT" ? c.env.UPLOAD_LIMITER : c.env.LIMITER;
  const { success } = await limiter.limit({ key: clientIp(c) });
  if (!success) return fail(c, 429, "rate_limited", "too many requests, slow down");
  await next();
});

app.get("/bot.txt", (c) => c.text(botTxt(c.env)));
app.get("/print/bot.txt", (c) => c.text(botTxt(c.env)));
app.get("/print", (c) => {
  c.header("Link", `<${c.env.ORIGIN}/bot.txt>; rel="describedby"; type="text/plain"`);
  c.header("Vary", "Accept");
  if (wantsHtml(c.req.header("accept"))) return c.html(docsPage(c.env));
  return c.json(offer(c.env));
});

app.put("/print/upload", async (c) => {
  const type = c.req.header("content-type") ?? "";
  if (!type.startsWith("application/pdf")) {
    return fail(c, 415, "not_a_pdf", "Content-Type must be application/pdf");
  }
  const length = Number(c.req.header("content-length"));
  if (!Number.isInteger(length) || length <= 0) {
    return fail(c, 411, "length_required", "Content-Length is required");
  }
  if (length > MAX_UPLOAD_BYTES) {
    return fail(c, 413, "pdf_too_large", `pdf must be at most ${MAX_UPLOAD_BYTES} bytes`);
  }
  const body = c.req.raw.body;
  if (!body) return fail(c, 400, "invalid_body", "empty body");
  const id = newId();
  const key = uploadKey(id);
  const stream = body.pipeThrough(new FixedLengthStream(length));
  await c.env.POSTERS.put(key, stream, {
    httpMetadata: { contentType: "application/pdf" },
    customMetadata: { ip: clientIp(c) },
  });
  const head = await c.env.POSTERS.get(key, { range: { offset: 0, length: 5 } });
  if (!(await startsWithPdf(head?.body ?? null))) {
    await c.env.POSTERS.delete(key);
    return fail(c, 415, "not_a_pdf", "file is not a PDF");
  }
  return c.json({ upload: id, bytes: length }, 201);
});

const validateOrder: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new InputError("invalid_body", "body must be JSON");
  }
  const order = parseOrder(body);
  await checkPoster(order.poster, c.env);
  c.set("order", order);
  await next();
};

const jsonLimit = bodyLimit({
  maxSize: MAX_JSON_BYTES,
  onError: (c) => fail(c as C, 413, "body_too_large", `body must be at most ${MAX_JSON_BYTES} bytes`),
});

let payment: { key: string; handler: MiddlewareHandler } | undefined;

function x402(env: Env): MiddlewareHandler {
  const key = [env.FACILITATOR_URL, env.EVM_NETWORK, env.SVM_NETWORK, env.PAY_TO_EVM, env.PAY_TO_SVM, env.PRICE_USDC].join("|");
  if (payment?.key === key) return payment.handler;
  const server = new x402ResourceServer(new HTTPFacilitatorClient({ url: env.FACILITATOR_URL, timeoutMs: 30_000 }))
    .register(env.EVM_NETWORK as `${string}:${string}`, new ExactEvmScheme())
    .register(env.SVM_NETWORK as `${string}:${string}`, new ExactSvmScheme());
  const price = `$${env.PRICE_USDC}`;
  const handler = paymentMiddleware(
    {
      "POST /print": {
        accepts: [
          { scheme: "exact", price, network: env.EVM_NETWORK as `${string}:${string}`, payTo: env.PAY_TO_EVM, maxTimeoutSeconds: 300 },
          { scheme: "exact", price, network: env.SVM_NETWORK as `${string}:${string}`, payTo: env.PAY_TO_SVM, maxTimeoutSeconds: 300 },
        ],
        description: `Print one ${PAPER} NeurIPS poster, pickup at ICC Sydney`,
        mimeType: "application/json",
        serviceName: "wetware print",
        unpaidResponseBody: () => ({
          contentType: "application/json",
          body: {
            error: "payment_required",
            message: `Pay ${env.PRICE_USDC} USDC with x402 (PAYMENT-SIGNATURE header), or POST the same body to /print/payid.`,
            docs: `${env.ORIGIN}/bot.txt`,
          },
        }),
      },
    },
    server,
  );
  payment = { key, handler };
  return handler;
}

function decodePaymentResponse(header: string | null): { transaction?: string; network?: string; payer?: string } | null {
  if (!header) return null;
  try {
    return JSON.parse(atob(header));
  } catch {
    return null;
  }
}

app.post(
  "/print",
  jsonLimit,
  validateOrder,
  async (c, next) => {
    c.set("orderId", newId());
    c.set("passphrase", newPassphrase());
    await next();
    if (c.res.status !== 201) return;
    const settled = decodePaymentResponse(c.res.headers.get("payment-response"));
    if (!settled?.transaction) return;
    const order = buildOrder(c.get("orderId"), c.get("passphrase"), c.get("order"), "paid", {
      method: "x402",
      amount: c.env.PRICE_USDC,
      currency: "USDC",
      network: settled.network,
      transaction: settled.transaction,
      payer: settled.payer,
    });
    try {
      await store(c.env).create(order);
    } catch (err) {
      console.error("ORDER NOT STORED AFTER SETTLEMENT", JSON.stringify(order), err);
      throw err;
    }
    notify(c, describe(order, c.env));
    email(c, order, "created");
  },
  (c, next) => x402(c.env)(c, next),
  (c) => {
    const id = c.get("orderId");
    const input = c.get("order");
    return c.json(
      {
        id,
        status: "paid",
        status_url: `${c.env.ORIGIN}/print/${id}`,
        passphrase: c.get("passphrase"),
        ...input,
        paper: PAPER,
        pickup: c.env.PICKUP,
        price: { amount: c.env.PRICE_USDC, currency: "USDC" },
      },
      201,
    );
  },
);

app.post("/print/payid", jsonLimit, validateOrder, async (c) => {
  const order = buildOrder(newId(), newPassphrase(), c.get("order"), "awaiting_payment", {
    method: "payid",
    amount: c.env.PRICE_AUD,
    currency: "AUD",
  });
  await store(c.env).create(order);
  notify(c, describe(order, c.env));
  email(c, order, "created");
  return c.json(
    {
      id: order.id,
      status: order.status,
      status_url: `${c.env.ORIGIN}/print/${order.id}`,
      passphrase: order.passphrase,
      payid: { payid: c.env.PAYID, amount: c.env.PRICE_AUD, currency: "AUD", reference: order.id },
      message: `Pay ${c.env.PRICE_AUD} AUD to PayID ${c.env.PAYID} with reference ${order.id}.`,
    },
    202,
  );
});

const admin: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  const expected = c.env.PRINT_ADMIN_TOKEN;
  const given = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(expected ?? "")),
  ]);
  if (!expected || !crypto.subtle.timingSafeEqual(a, b)) return fail(c, 401, "unauthorized", "admin token required");
  await next();
};

app.get("/print/admin/orders", admin, async (c) => {
  const status = c.req.query("status");
  if (status && !STATUSES.includes(status as Status)) return fail(c, 400, "invalid_field", "unknown status");
  return c.json({ orders: await store(c.env).list(status) });
});

app.get("/print/admin/orders/:id/pdf", admin, async (c) => {
  const order = await store(c.env).get(c.req.param("id"));
  if (!order) return fail(c, 404, "not_found", "order not found");
  if ("url" in order.poster) return c.redirect(order.poster.url, 302);
  const obj = await c.env.POSTERS.get(uploadKey(order.poster.upload));
  if (!obj) return fail(c, 404, "not_found", "poster file missing");
  return new Response(obj.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${order.id}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
});

app.post("/print/:id/status", admin, jsonLimit, async (c) => {
  const body = (await c.req.json().catch(() => null)) as { status?: string; pickup_note?: string; passphrase?: string } | null;
  const next = body?.status as Status | undefined;
  if (!next || !STATUSES.includes(next)) return fail(c, 400, "invalid_field", `status must be one of ${STATUSES.join(", ")}`);
  const pickupNote = typeof body?.pickup_note === "string" ? body.pickup_note.slice(0, 500) : undefined;
  const orders = store(c.env);
  const current = await orders.get(c.req.param("id"));
  if (!current) return fail(c, 404, "not_found", "order not found");
  if (!TRANSITIONS[current.status].includes(next)) {
    return fail(c, 409, "invalid_transition", `cannot move from ${current.status} to ${next}`);
  }
  if (next === "picked_up" && current.passphrase) {
    const given = typeof body?.passphrase === "string" ? normalizePassphrase(body.passphrase) : "";
    if (given !== current.passphrase) {
      return fail(c, 403, "passphrase_mismatch", "picked_up needs the buyer's pickup passphrase");
    }
  }
  const updated = await orders.update(current.id, current.status, {
    status: next,
    ...(pickupNote !== undefined ? { pickup_note: pickupNote } : {}),
  });
  if (!updated) return fail(c, 409, "conflict", "order changed, retry");
  if (next !== "printing") email(c, updated, next as EmailEvent);
  return c.json(updated);
});

app.get("/print/:id", async (c) => {
  const order = await store(c.env).get(c.req.param("id"));
  if (!order) return fail(c, 404, "not_found", "order not found");
  return c.json(publicOrder(order));
});

export default app;
