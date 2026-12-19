import { Hono, type Context, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { bazaarResourceServerExtension } from "@x402/extensions/bazaar";
import { ExactSvmScheme } from "@x402/svm/exact/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import { MAX_JSON_BYTES, MAX_UPLOAD_BYTES, PAPER, STATUSES, TRANSITIONS, type Status } from "./config";
import {
  botTxt,
  llmsTxt,
  openApi,
  offer,
  robotsTxt,
  rootDirectory,
  rootMarkdown,
  securityTxt,
  sitemapXml,
  wellKnownGlama,
  wellKnownMcp,
  wellKnownX402,
} from "./docs";
import { orderBazaarExtension } from "./discovery";
import { docsPage, mcpPage, rootPage, wantsHtml } from "./page";
import { emailOperator, postDiscord, posterFile } from "./alert";
import { sendOrderEmail, type EmailEvent } from "./email";
import type { Order } from "./orders";
import { newPassphrase, normalizePassphrase } from "./passphrase";
import { cardOn, createCheckout, verifyStripe } from "./stripe";
import { checkPoster, InputError, normalizePromoCode, parseOrder, startsWithPdf, uploadKey, type OrderInput } from "./validate";
import { handleMcpRequest } from "./mcp";

export { Orders } from "./orders";

type PromoSelection = { hash: string; label: string; stripeId?: string };
type Vars = {
  order: OrderInput;
  orderId: string;
  passphrase: string;
  usdcPrice: string;
  promo: PromoSelection | null;
  invalidOrder?: { error: string; message: string };
};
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

// New and newly paid orders go to Discord and the operator inbox with the print PDF attached.
function alert(c: C, o: Order, content: string) {
  const run = async () => {
    const file = await posterFile(c.env, o);
    await Promise.all([postDiscord(c.env, content, file), emailOperator(c.env, o, content, file)]);
  };
  c.executionCtx.waitUntil(run().catch((err) => console.error("order alert failed", err)));
}

function email(c: C, o: Order, event: EmailEvent) {
  c.executionCtx.waitUntil(sendOrderEmail(c.env, o, event));
}

function notifyStatusUpdate(c: C, order: Order) {
  if (order.status === "paid") {
    alert(c, order, `**Paid: print order ${order.id}**\n${describe(order, c.env).split("\n").slice(1).join("\n")}`);
  }
  if (order.status !== "printing") email(c, order, order.status as EmailEvent);
}

function describe(o: Order, env: Env): string {
  const poster = "upload" in o.poster ? `${env.ORIGIN}/print/admin/orders/${o.id}/pdf` : o.poster.url;
  const paid =
    o.payment.method === "x402"
      ? `${o.payment.amount} ${o.payment.currency} on ${o.payment.network} tx ${o.payment.transaction}${o.payment.promo ? ` (promo ${o.payment.promo})` : ""}`
      : o.payment.method === "stripe"
        ? `${o.status === "awaiting_payment" ? "awaiting " : ""}${o.payment.amount} ${o.payment.currency.toUpperCase()} by card (Stripe)${o.payment.promo ? ` (promo ${o.payment.promo})` : ""}${o.payment.transaction ? ` ${o.payment.transaction}` : ""}`
        : `${o.status === "awaiting_payment" ? "awaiting " : ""}${o.payment.amount} ${o.payment.currency} by PayID, reference ${o.id}`;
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
  const { promo_code: _promoCode, ...orderInput } = input;
  return { id, status, created: now, updated: now, ...orderInput, paper: PAPER, payment, pickup_note: null, passphrase };
}

app.onError((err, c) => {
  if (err instanceof InputError) return fail(c, err.status, err.code, err.message);
  console.error(err);
  return fail(c, 500, "internal_error", "internal error");
});

const STATIC_CACHE_CONTROL = "public, max-age=86400, stale-while-revalidate=604800";
const DISCOVERY_CACHE_CONTROL = "public, max-age=300";

app.get("/print/static/*", async (c) => {
  const res = await c.env.ASSETS.fetch(c.req.raw);
  if (res.status !== 200) return res;
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", STATIC_CACHE_CONTROL);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
});

app.get("/favicon.ico", async (c) => {
  const url = new URL("/print/static/icon.png", c.req.url);
  const res = await c.env.ASSETS.fetch(new Request(url, { method: c.req.method }));
  if (res.status !== 200) return c.body(null, 204, { "Cache-Control": STATIC_CACHE_CONTROL });
  const headers = new Headers(res.headers);
  headers.set("Content-Type", "image/png");
  headers.set("Cache-Control", STATIC_CACHE_CONTROL);
  return new Response(res.body, { status: 200, headers });
});

app.use("*", async (c, next) => {
  await next();
  c.res.headers.set("X-Content-Type-Options", "nosniff");
  c.res.headers.set("Referrer-Policy", "no-referrer");
  c.res.headers.set("X-Frame-Options", "DENY");
  c.res.headers.set("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  const ct = c.res.headers.get("content-type") ?? "";
  if (ct.includes("text/html") && !c.res.headers.has("content-security-policy")) {
    const path = new URL(c.req.url).pathname;
    c.res.headers.set(
      "Content-Security-Policy",
      path === "/"
        ? "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
        : "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self' https://checkout.stripe.com; base-uri 'none'; frame-ancestors 'none'",
    );
  }
});

app.use("*", async (c, next) => {
  const limiter = c.req.method === "PUT" ? c.env.UPLOAD_LIMITER : c.env.LIMITER;
  const { success } = await limiter.limit({ key: clientIp(c) });
  if (!success) return fail(c, 429, "rate_limited", "too many requests, slow down");
  await next();
});

const mcpCors: MiddlewareHandler = async (c, next) => {
  const setHeaders = () => {
    c.header("Access-Control-Allow-Origin", "*");
    c.header("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
    c.header(
      "Access-Control-Allow-Headers",
      "content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id",
    );
    c.header("Access-Control-Expose-Headers", "mcp-session-id");
  };
  if (c.req.method === "OPTIONS") {
    setHeaders();
    return c.body(null, 204);
  }
  await next();
  setHeaders();
};

const mcpBodyLimit: MiddlewareHandler = bodyLimit({
  maxSize: 30 * 1024 * 1024,
  onError: (c) => c.json({ error: "body_too_large", message: "MCP request body exceeds 30 MiB" }, 413),
});

const serveMcp: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c) => {
  if (c.req.method === "GET" && wantsHtml(c.req.header("accept")) && !/text\/event-stream/i.test(c.req.header("accept") ?? "")) {
    c.header("Vary", "Accept");
    return c.html(mcpPage(c.env));
  }
  const proxy = async (path: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    const ip = c.req.header("cf-connecting-ip");
    if (ip) headers.set("cf-connecting-ip", ip);
    return app.fetch(new Request(`${c.env.ORIGIN}${path}`, { ...init, headers }), c.env, c.executionCtx);
  };
  return handleMcpRequest(c.req.raw, c.env, proxy);
};

app.all("/mcp", mcpCors, mcpBodyLimit, serveMcp);
app.all("/print/mcp", mcpCors, mcpBodyLimit, serveMcp);

app.get("/", (c) => {
  c.header(
    "Link",
    [
      `<${c.env.ORIGIN}/llms.txt>; rel="describedby"; type="text/markdown"`,
      `<${c.env.ORIGIN}/openapi.json>; rel="service-desc"; type="application/openapi+json"`,
      `<${c.env.ORIGIN}/.well-known/mcp.json>; rel="service-desc"; type="application/json"`,
      `<${c.env.ORIGIN}/.well-known/x402>; rel="payment"; type="application/json"`,
    ].join(", "),
  );
  c.header("Vary", "Accept");
  c.header("Cache-Control", DISCOVERY_CACHE_CONTROL);
  const accept = c.req.header("accept");
  if (accept && /text\/markdown/i.test(accept) && !/text\/html/i.test(accept)) {
    return c.body(rootMarkdown(c.env), 200, { "Content-Type": "text/markdown; charset=utf-8" });
  }
  if (accept && /text\/plain/i.test(accept) && !/text\/html/i.test(accept) && !/application\/json/i.test(accept)) {
    return c.body(rootMarkdown(c.env), 200, { "Content-Type": "text/plain; charset=utf-8" });
  }
  if (wantsHtml(accept)) return c.html(rootPage(c.env));
  return c.json(rootDirectory(c.env));
});
app.get("/.well-known/mcp-registry-auth", (c) =>
  c.text("v=MCPv1; k=ed25519; p=aeT1Wic5rImgom0mVzMeNRCd07yTMMaW24zT69O30hY=", 200, {
    "Cache-Control": DISCOVERY_CACHE_CONTROL,
  }),
);
app.get("/.well-known/x402", (c) =>
  c.json(wellKnownX402(c.env), 200, {
    "Cache-Control": DISCOVERY_CACHE_CONTROL,
    "Access-Control-Allow-Origin": "*",
  }),
);
app.get("/.well-known/x402.json", (c) =>
  c.json(wellKnownX402(c.env), 200, {
    "Cache-Control": DISCOVERY_CACHE_CONTROL,
    "Access-Control-Allow-Origin": "*",
  }),
);
app.get("/.well-known/glama.json", (c) =>
  c.json(wellKnownGlama(), 200, {
    "Cache-Control": "public, max-age=3600",
    "Access-Control-Allow-Origin": "*",
  }),
);
app.get("/.well-known/mcp.json", (c) =>
  c.json(wellKnownMcp(c.env), 200, {
    "Cache-Control": DISCOVERY_CACHE_CONTROL,
    "Access-Control-Allow-Origin": "*",
  }),
);
app.get("/.well-known/agent.json", (c) => c.redirect(`${c.env.ORIGIN}/.well-known/agent-card.json`, 301));
app.get("/.well-known/security.txt", (c) =>
  c.text(securityTxt(c.env), 200, { "Cache-Control": "public, max-age=86400" }),
);
app.all("/.well-known/*", (c) =>
  c.json(
    { error: "not_found", message: "discovery document not published at this path" },
    404,
    { "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" },
  ),
);
app.get("/robots.txt", (c) => c.text(robotsTxt(c.env), 200, { "Cache-Control": DISCOVERY_CACHE_CONTROL }));
app.get("/sitemap.xml", (c) =>
  c.body(sitemapXml(c.env), 200, {
    "Content-Type": "application/xml; charset=utf-8",
    "Cache-Control": DISCOVERY_CACHE_CONTROL,
  }),
);
app.get("/llms.txt", (c) => c.text(llmsTxt(c.env), 200, { "Cache-Control": DISCOVERY_CACHE_CONTROL }));
app.get("/openapi.json", (c) =>
  c.json(openApi(c.env), 200, {
    "Cache-Control": DISCOVERY_CACHE_CONTROL,
    "Access-Control-Allow-Origin": "*",
  }),
);
app.get("/print/openapi.json", (c) =>
  c.json(openApi(c.env), 200, {
    "Cache-Control": DISCOVERY_CACHE_CONTROL,
    "Access-Control-Allow-Origin": "*",
  }),
);
app.get("/bot.txt", (c) => c.text(botTxt(c.env), 200, { "Cache-Control": DISCOVERY_CACHE_CONTROL }));
app.get("/print/bot.txt", (c) => c.text(botTxt(c.env), 200, { "Cache-Control": DISCOVERY_CACHE_CONTROL }));
app.get("/print", (c) => {
  c.header("Link", `<${c.env.ORIGIN}/bot.txt>; rel="describedby"; type="text/plain"`);
  c.header("Vary", "Accept");
  const accept = c.req.header("accept");
  if (accept && /text\/markdown/i.test(accept) && !/text\/html/i.test(accept)) {
    return c.body(botTxt(c.env), 200, { "Content-Type": "text/markdown; charset=utf-8" });
  }
  if (wantsHtml(accept)) return c.html(docsPage(c.env));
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

async function readOrder(c: C): Promise<void> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new InputError("invalid_body", "body must be JSON");
  }
  const order = parseOrder(body);
  await checkPoster(order.poster, c.env);
  c.set("order", order);
}

const validateOrder: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  await readOrder(c);
  await next();
};

const hasPaymentHeader = (c: C) =>
  c.req.raw.headers.has("payment-signature") || c.req.raw.headers.has("x-payment");

const validateX402Order: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  try {
    await readOrder(c);
  } catch (err) {
    if (!(err instanceof InputError) || hasPaymentHeader(c)) throw err;
    c.set("invalidOrder", { error: err.code, message: err.message });
  }
  await next();
};

const rejectPromoForOtherPayment: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  if (c.get("order").promo_code !== null) {
    throw new InputError("invalid_field", "promo_code only applies to x402 orders (POST /print)", 422);
  }
  await next();
};

const resolveCardPromo: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  const code = c.get("order").promo_code;
  if (code === null) {
    c.set("promo", null);
    await next();
    return;
  }
  const hash = await promoHash(code);
  const found = await store(c.env).promo(hash);
  if (!found || found.used_by !== null || !found.stripe_id) {
    throw new InputError("invalid_promo", "promo code is invalid or already used", 422);
  }
  c.set("promo", { hash, label: found.label, stripeId: found.stripe_id });
  await next();
};

const jsonLimit = bodyLimit({
  maxSize: MAX_JSON_BYTES,
  onError: (c) => fail(c as C, 413, "body_too_large", `body must be at most ${MAX_JSON_BYTES} bytes`),
});

const PROMO_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const PROMO_REJECTION_LIMIT = Math.floor(256 / PROMO_ALPHABET.length) * PROMO_ALPHABET.length;

function newPromoCode(): string {
  let chars = "";
  while (chars.length < 8) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      if (byte < PROMO_REJECTION_LIMIT) chars += PROMO_ALPHABET[byte % PROMO_ALPHABET.length];
      if (chars.length === 8) break;
    }
  }
  return `WW-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

async function promoHash(code: string): Promise<string> {
  const bytes = new TextEncoder().encode(normalizePromoCode(code));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const payments = new Map<string, MiddlewareHandler>();

function x402(env: Env, price: string): MiddlewareHandler {
  const key = [env.FACILITATOR_URL, env.EVM_NETWORK, env.SVM_NETWORK, env.PAY_TO_EVM, env.PAY_TO_SVM, env.PRICE_USDC, price].join("|");
  const cached = payments.get(key);
  if (cached) return cached;
  const server = new x402ResourceServer(new HTTPFacilitatorClient({ url: env.FACILITATOR_URL, timeoutMs: 30_000 }))
    .register(env.EVM_NETWORK as `${string}:${string}`, new ExactEvmScheme())
    .register(env.SVM_NETWORK as `${string}:${string}`, new ExactSvmScheme())
    .registerExtension(bazaarResourceServerExtension);
  const amount = `$${price}`;
  const handler = paymentMiddleware(
    {
      "POST /print": {
        accepts: [
          { scheme: "exact", price: amount, network: env.EVM_NETWORK as `${string}:${string}`, payTo: env.PAY_TO_EVM, maxTimeoutSeconds: 300 },
          { scheme: "exact", price: amount, network: env.SVM_NETWORK as `${string}:${string}`, payTo: env.PAY_TO_SVM, maxTimeoutSeconds: 300 },
        ],
        extensions: orderBazaarExtension(env),
        description: `Print one ${PAPER} NeurIPS poster, pickup at ICC Sydney`,
        mimeType: "application/json",
        serviceName: "wetware print",
        unpaidResponseBody: () => ({
          contentType: "application/json",
          body: {
            error: "payment_required",
            message: `Pay ${price} USDC with x402 (PAYMENT-SIGNATURE header), or POST the same body to /print/payid.`,
            docs: `${env.ORIGIN}/bot.txt`,
          },
        }),
      },
    },
    server,
  );
  payments.set(key, handler);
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
  validateX402Order,
  async (c, next) => {
    if (c.get("invalidOrder")) {
      c.set("promo", null);
      c.set("usdcPrice", c.env.PRICE_USDC);
      await next();
      return;
    }
    const code = c.get("order").promo_code;
    let promo: PromoSelection | null = null;
    let price: string = c.env.PRICE_USDC;
    if (code !== null) {
      const hash = await promoHash(code);
      const found = await store(c.env).promo(hash);
      if (!found || found.used_by !== null) {
        throw new InputError("invalid_promo", "promo code is invalid or already used", 422);
      }
      promo = { hash, label: found.label };
      price = found.price;
    }
    c.set("promo", promo);
    c.set("usdcPrice", price);
    await next();
  },
  async (c, next) => {
    const invalidOrder = c.get("invalidOrder");
    if (invalidOrder) {
      await next();
      if (c.res.status === 402) {
        const response = c.res;
        const headers = new Headers(response.headers);
        const body = (await response.json()) as Record<string, unknown>;
        const json = JSON.stringify({ ...body, invalid: invalidOrder });
        c.res = new Response(json, { status: response.status, headers });
        if (headers.has("content-length")) {
          c.res.headers.set("content-length", String(new TextEncoder().encode(json).byteLength));
        }
      }
      return;
    }
    c.set("orderId", newId());
    c.set("passphrase", newPassphrase());
    const promo = c.get("promo");
    const hasPayment = hasPaymentHeader(c);
    if (promo && hasPayment && !(await store(c.env).redeemPromo(promo.hash, c.get("orderId")))) {
      throw new InputError("invalid_promo", "promo code is invalid or already used", 422);
    }
    let settled = false;
    try {
      await next();
      if (c.res.status !== 201) return;
      const payment = decodePaymentResponse(c.res.headers.get("payment-response"));
      if (!payment?.transaction) return;
      settled = true;
      const order = buildOrder(c.get("orderId"), c.get("passphrase"), c.get("order"), "paid", {
        method: "x402",
        amount: c.get("usdcPrice"),
        currency: "USDC",
        network: payment.network,
        transaction: payment.transaction,
        payer: payment.payer,
        ...(promo && { promo: promo.label }),
      });
      try {
        await store(c.env).create(order);
      } catch (err) {
        console.error("ORDER NOT STORED AFTER SETTLEMENT", JSON.stringify(order), err);
        throw err;
      }
      alert(c, order, describe(order, c.env));
      email(c, order, "created");
    } finally {
      if (promo && hasPayment && !settled) await store(c.env).releasePromo(c.get("orderId"));
    }
  },
  (c, next) => x402(c.env, c.get("usdcPrice"))(c, next),
  (c) => {
    const id = c.get("orderId");
    const { promo_code: _promoCode, ...input } = c.get("order");
    return c.json(
      {
        id,
        status: "paid",
        status_url: `${c.env.ORIGIN}/print/${id}`,
        passphrase: c.get("passphrase"),
        ...input,
        paper: PAPER,
        pickup: c.env.PICKUP,
        price: { amount: c.get("usdcPrice"), currency: "USDC" },
      },
      201,
    );
  },
);

app.post("/print/payid", jsonLimit, validateOrder, rejectPromoForOtherPayment, async (c) => {
  const order = buildOrder(newId(), newPassphrase(), c.get("order"), "awaiting_payment", {
    method: "payid",
    amount: c.env.PRICE_AUD,
    currency: "AUD",
  });
  await store(c.env).create(order);
  alert(c, order, describe(order, c.env));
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

app.post("/print/checkout", jsonLimit, validateOrder, resolveCardPromo, async (c) => {
  if (!cardOn(c.env)) return fail(c, 503, "card_unavailable", "card payment is not configured; use x402 or /print/payid");
  const promo = c.get("promo");
  const order = buildOrder(newId(), newPassphrase(), c.get("order"), "awaiting_payment", {
    method: "stripe",
    amount: c.env.STRIPE_PRICE,
    currency: c.env.STRIPE_CURRENCY,
    ...(promo && { promo: promo.label }),
  });
  if (promo && !(await store(c.env).redeemPromo(promo.hash, order.id))) {
    throw new InputError("invalid_promo", "promo code is invalid or already used", 422);
  }
  let session: { id: string; url: string; amount: string };
  try {
    session = await createCheckout(c.env, order, promo ? { hash: promo.hash, stripeId: promo.stripeId! } : undefined);
  } catch (err) {
    if (promo) await store(c.env).releasePromo(order.id);
    throw err;
  }
  order.payment.amount = session.amount;
  order.payment.checkout_url = session.url;
  await store(c.env).create(order);
  alert(c, order, describe(order, c.env));
  email(c, order, "created");
  return c.json(
    {
      id: order.id,
      status: order.status,
      status_url: `${c.env.ORIGIN}/print/${order.id}`,
      passphrase: order.passphrase,
      checkout_url: session.url,
      message: `Open checkout_url in a browser and pay ${order.payment.amount} ${order.payment.currency.toUpperCase()} by card. The link expires in 24 hours.`,
    },
    202,
  );
});

app.post("/print/stripe/webhook", async (c) => {
  const payload = await c.req.text();
  if (!(await verifyStripe(payload, c.req.header("stripe-signature") ?? null, c.env.STRIPE_WEBHOOK_SECRET ?? ""))) {
    return fail(c, 400, "bad_signature", "invalid Stripe signature");
  }
  const event = JSON.parse(payload) as {
    type: string;
    data: { object: { id: string; payment_status?: string; payment_intent?: string; metadata?: { order?: string; promo?: string } } };
  };
  const session = event.data.object;
  const id = session.metadata?.order;
  const orders = store(c.env);
  if (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
    if (!id) return c.json({ received: true });
    const current = await orders.get(id);
    if (current?.payment.method === "stripe" && current.status === "awaiting_payment") {
      const updated = await orders.update(id, "awaiting_payment", {
        status: "cancelled",
        pickup_note: event.type === "checkout.session.expired" ? "checkout expired" : "checkout payment failed",
      });
      if (updated) {
        await orders.releasePromo(id);
        notifyStatusUpdate(c, updated);
      }
    }
    return c.json({ received: true });
  }
  const paid =
    (event.type === "checkout.session.completed" && session.payment_status === "paid") ||
    event.type === "checkout.session.async_payment_succeeded";
  if (!paid || !id) return c.json({ received: true });
  const current = await orders.get(id);
  if (!current || current.payment.method !== "stripe" || current.status !== "awaiting_payment") return c.json({ received: true });
  const updated = await orders.update(id, "awaiting_payment", {
    status: "paid",
    payment: { ...current.payment, transaction: session.payment_intent ?? session.id },
  });
  if (updated) {
    if (session.metadata?.promo) {
      const promo = await orders.promo(session.metadata.promo);
      if (promo?.used_by !== id && !(await orders.redeemPromo(session.metadata.promo, id))) {
        console.error("promo already redeemed after payment", { orderId: id });
      }
    }
    notifyStatusUpdate(c, updated);
  }
  return c.json({ received: true });
});

async function sha256Equal(left: string, right: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(left)),
    crypto.subtle.digest("SHA-256", enc.encode(right)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

const admin: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  const expected = c.env.PRINT_ADMIN_TOKEN;
  const given = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || !(await sha256Equal(given, expected))) {
    c.header("Cache-Control", "private, no-store");
    return fail(c, 401, "unauthorized", "admin token required");
  }
  await next();
  c.res.headers.set("Cache-Control", "private, no-store");
};

app.post("/print/admin/promos", admin, jsonLimit, async (c) => {
  let value: unknown;
  try {
    value = await c.req.json();
  } catch {
    throw new InputError("invalid_body", "body must be JSON");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new InputError("invalid_body", "body must be a JSON object");
  }
  const body = value as Record<string, unknown>;
  const count = body.count === undefined ? 12 : body.count;
  const price = body.price === undefined ? "30" : body.price;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 50) {
    throw new InputError("invalid_field", "count must be an integer between 1 and 50");
  }
  if (
    typeof price !== "string" ||
    !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(price) ||
    !Number.isFinite(Number(price)) ||
    Number(price) <= 0 ||
    Number(price) > Number(c.env.PRICE_USDC)
  ) {
    throw new InputError("invalid_field", `price must be a positive decimal string no greater than ${c.env.PRICE_USDC}`);
  }
  const codes = Array.from({ length: count }, () => {
    const code = newPromoCode();
    return { code, label: `WW-…${code.slice(-4)}`, price };
  });
  await store(c.env).addPromos(
    await Promise.all(codes.map(async ({ code, label, price }) => ({ hash: await promoHash(code), label, price }))),
  );
  return c.json({ codes });
});

app.post("/print/admin/promos/stripe", admin, jsonLimit, async (c) => {
  let value: unknown;
  try {
    value = await c.req.json();
  } catch {
    throw new InputError("invalid_field", "body must contain links");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new InputError("invalid_field", "body must contain links");
  }
  const links = (value as Record<string, unknown>).links;
  if (!Array.isArray(links) || links.length < 1 || links.length > 50) {
    throw new InputError("invalid_field", "links must contain between 1 and 50 entries");
  }
  const entries = links.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new InputError("invalid_field", "each link must contain code and stripe_id");
    }
    const { code, stripe_id } = entry as Record<string, unknown>;
    if (
      typeof code !== "string" ||
      code.length < 1 ||
      code.length > 32 ||
      typeof stripe_id !== "string" ||
      !/^promo_[A-Za-z0-9]+$/.test(stripe_id)
    ) {
      throw new InputError("invalid_field", "each link must contain a valid code and Stripe promotion-code ID");
    }
    return { code, stripe_id };
  });
  let linked = 0;
  const missing: string[] = [];
  for (const { code, stripe_id } of entries) {
    if (await store(c.env).linkPromo(await promoHash(code), stripe_id)) linked++;
    else missing.push(code);
  }
  return c.json({ linked, missing });
});

app.get("/print/admin/promos", admin, async (c) => c.json({ promos: await store(c.env).listPromos() }));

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
    if (!(await sha256Equal(given, current.passphrase))) {
      return fail(c, 403, "passphrase_mismatch", "picked_up needs the buyer's pickup passphrase");
    }
  }
  const updated = await orders.update(current.id, current.status, {
    status: next,
    ...(pickupNote !== undefined ? { pickup_note: pickupNote } : {}),
  });
  if (!updated) return fail(c, 409, "conflict", "order changed, retry");
  if (current.status === "awaiting_payment" && next === "cancelled") await orders.releasePromo(current.id);
  notifyStatusUpdate(c, updated);
  return c.json(updated);
});

app.get("/print/:id", async (c) => {
  const order = await store(c.env).get(c.req.param("id"));
  if (!order) return fail(c, 404, "not_found", "order not found");
  return c.json(publicOrder(order));
});

app.notFound((c) => fail(c, 404, "not_found", "not found"));

export default app;
