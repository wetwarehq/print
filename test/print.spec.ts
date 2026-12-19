import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import { encodePaymentSignatureHeader } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { validateDiscoveryExtension } from "@x402/extensions/bazaar";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src";
import { tinyPdf } from "./fixtures";
import { botTxt, llmsTxt, offer, openApi, robotsTxt, sitemapXml } from "../src/docs";
import { ORDER_REQUEST_EXAMPLE, ORDER_REQUEST_SCHEMA, ORDER_RESPONSE_EXAMPLE } from "../src/discovery";
import { docsPage } from "../src/page";

const ORIGIN = "https://getwetware.xyz";
const PDF_URL = "https://posters.test/poster.pdf";
const TX = "0x" + "ab".repeat(32);
let settlementTx = TX;
const account = privateKeyToAccount(("0x" + "11".repeat(32)) as `0x${string}`);
const discord: { via: string; body: unknown; file?: { name: string; text: string }; preview?: string }[] = [];

async function discordBody(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("multipart/form-data")) return { body: await req.json() };
  const form = await req.formData();
  const files = [0, 1].map((i) => form.get(`files[${i}]`) as File | null).filter((f): f is File => !!f);
  const pdf = files.find((f) => f.type === "application/pdf");
  const png = files.find((f) => f.type === "image/png");
  return {
    body: JSON.parse(form.get("payload_json") as string),
    ...(pdf ? { file: { name: pdf.name, text: await pdf.text() } } : {}),
    ...(png ? { preview: png.name } : {}),
  };
}
const emails: any[] = [];
const stripe: URLSearchParams[] = [];
const ops: any[] = [];
let stripeAmountTotal = 5000;
let stripeFailure = false;
let botOk = true;
const facilitator: { verify: unknown[]; settle: unknown[]; settleOk: boolean } = { verify: [], settle: [], settleOk: true };

const realFetch = globalThis.fetch;

beforeEach(() => {
  discord.length = 0;
  emails.length = 0;
  ops.length = 0;
  stripe.length = 0;
  stripeAmountTotal = 5000;
  stripeFailure = false;
  vi.spyOn(env.EMAIL, "send").mockImplementation(async (m: any) => {
    (m.to === "hellowetware@gmail.com" ? ops : emails).push(m);
    return { messageId: "m1" };
  });
  botOk = true;
  facilitator.verify.length = 0;
  facilitator.settle.length = 0;
  facilitator.settleOk = true;
  settlementTx = TX;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.origin === "https://facilitator.test") {
      if (url.pathname === "/supported") {
        return Response.json({
          kinds: [
            { x402Version: 2, scheme: "exact", network: "eip155:8453" },
            { x402Version: 2, scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", extra: { feePayer: "CjNFTjvBhbJJd2B5ePPMHRLx1ELZpa8dwQgGL727eKww" } },
          ],
          extensions: [],
          signers: {},
        });
      }
      const body = await req.json();
      if (url.pathname === "/verify") {
        facilitator.verify.push(body);
        return Response.json({ isValid: true, payer: account.address });
      }
      if (url.pathname === "/settle") {
        facilitator.settle.push(body);
        return facilitator.settleOk
          ? Response.json({ success: true, transaction: settlementTx, network: "eip155:8453", payer: account.address })
          : Response.json({ success: false, errorReason: "insufficient_funds", transaction: "", network: "eip155:8453" });
      }
    }
    if (url.origin === "https://posters.test") {
      if (url.pathname === "/poster.pdf") {
        return req.headers.has("range")
          ? new Response("%PDF-1.7\n...", { status: 206, headers: { "Content-Range": "bytes 0-11/2048" } })
          : new Response("%PDF-1.7\n%full\n", { headers: { "Content-Type": "application/pdf" } });
      }
      if (url.pathname === "/page.html") return new Response("<html>", { status: 200 });
      return new Response("nope", { status: 404 });
    }
    if (url.origin === "https://api.stripe.com") {
      expect(req.headers.get("authorization")).toBe("Bearer sk_test_x");
      stripe.push(new URLSearchParams(await req.text()));
      if (stripeFailure) return Response.json({ error: { message: "checkout unavailable" } }, { status: 500 });
      return Response.json({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1", amount_total: stripeAmountTotal });
    }
    if (url.hostname === "discord.com") {
      if (url.pathname === "/api/v10/channels/1578979746060959784/messages") {
        expect(req.headers.get("authorization")).toBe("Bot test-discord");
        if (!botOk) return Response.json({ message: "Missing Access", code: 50001 }, { status: 403 });
        discord.push({ via: "bot", ...(await discordBody(req)) });
      } else {
        expect(url.pathname).toBe("/api/webhooks/1/test");
        discord.push({ via: "webhook", ...(await discordBody(req)) });
      }
      return Response.json({ id: "1" });
    }
    return realFetch(input, init);
  });
});

afterEach(() => vi.restoreAllMocks());

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const ctx = createExecutionContext();
  const headers = new Headers(init.headers);
  if (!headers.has("cf-connecting-ip")) headers.set("cf-connecting-ip", crypto.randomUUID());
  const res = await worker.fetch(new Request(`${ORIGIN}${path}`, { ...init, headers }), env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

const order = (extra: Record<string, unknown> = {}) => ({
  name: "Ada Lovelace",
  contact: "ada@example.com",
  pdf: PDF_URL,
  ...extra,
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

const admin = { Authorization: "Bearer test-admin" };

async function hashPromo(code: string): Promise<string> {
  const normalized = code.toUpperCase().replace(/[\s-]/g, "");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function signedPaymentHeaders(quote: Response) {
  const client = new x402HTTPClient(
    new x402Client()
      .register("eip155:8453", new ExactEvmScheme(account))
      .setSpendControls({ maxAmountPerPayment: "$50" }),
  );
  const required = client.getPaymentRequiredResponse((n) => quote.headers.get(n), await quote.clone().json());
  return client.encodePaymentSignatureHeader(await client.createPaymentPayload(required));
}

async function paymentPayload(quote: Response) {
  const client = new x402HTTPClient(
    new x402Client()
      .register("eip155:8453", new ExactEvmScheme(account))
      .setSpendControls({ maxAmountPerPayment: "$50" }),
  );
  const required = client.getPaymentRequiredResponse((n) => quote.headers.get(n), await quote.clone().json());
  return client.createPaymentPayload(required);
}

async function mcpRequest(method: string, params: Record<string, unknown> = {}) {
  return call("/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: crypto.randomUUID(), method, params }),
  });
}

async function mcpTool(name: string, args: Record<string, unknown> = {}, meta?: Record<string, unknown>) {
  const response = await mcpRequest("tools/call", {
    name,
    arguments: args,
    ...(meta ? { _meta: meta } : {}),
  });
  return { response, body: (await response.json()) as any };
}

async function payAndOrder(body: unknown) {
  const first = await post("/print", body);
  expect(first.status).toBe(402);
  return post("/print", body, await signedPaymentHeaders(first));
}

describe("docs", () => {
  it("serves bot.txt and the offer", async () => {
    const bot = await call("/bot.txt");
    expect(bot.status).toBe(200);
    const text = await bot.text();
    expect(text).toContain("50 USDC");
    expect(text).toContain('add "promo_code":"WW-XXXX-XXXX"');
    expect(text).toContain("x402 (POST /print) or card (POST /print/checkout), not PayID");
    expect(text).toContain("the 402 or the Stripe checkout page states the discounted amount");
    expect(text).toContain("held while payment is in progress and released if checkout expires or payment fails");
    expect(text).not.toContain("30 USDC");
    expect(text).toContain("+61466686452");
    const offer = await call("/print");
    const json = (await offer.json()) as any;
    expect(json.price.x402).toEqual({ amount: "50", currency: "USDC" });
    expect(json.order_schema.promo_code).toContain("optional, single-use promotion code; x402 (POST /print) or card (POST /print/checkout), not PayID");
    expect(json.order_schema.promo_code).toContain("held while payment is in progress");
    expect(json.payment.x402.networks.map((n: any) => n.payTo)).toEqual([
      "0x88A177F34a005B25Cd52D76b1Cc1440E66069F9c",
      "CMh6Hc5koFPgoqh9zPqw9svfYKqyU1enyATdNXG4gbj5",
    ]);
  });
});

describe("crawler discovery", () => {
  it("serves root index (HTML/Markdown/JSON), discovery files, and well-known routes without 522 fallthrough", async () => {
    const rootJsonRes = await call("/");
    expect(rootJsonRes.status).toBe(200);
    expect(rootJsonRes.headers.get("content-type")).toMatch(/application\/json/);
    expect(rootJsonRes.headers.get("vary")).toBe("Accept");
    expect(rootJsonRes.headers.get("cache-control")).toContain("public");
    const rootJson = (await rootJsonRes.json()) as any;
    expect(Object.keys(rootJson.services)).toEqual(["checks", "syd", "wiki", "print", "signals"]);
    expect(rootJson.services.wiki.url).toBe(`${ORIGIN}/wiki`);

    const rootHtmlRes = await call("/", { headers: { Accept: "text/html,application/xhtml+xml" } });
    expect(rootHtmlRes.status).toBe(200);
    expect(rootHtmlRes.headers.get("content-type")).toMatch(/text\/html/);
    const rootHtml = await rootHtmlRes.text();
    expect(rootHtml).toContain(`${ORIGIN}/print`);
    expect(rootHtml).toContain(`${ORIGIN}/checks`);
    expect(rootHtml).toContain(`${ORIGIN}/syd`);
    expect(rootHtml).toContain(`${ORIGIN}/signals`);

    const rootMdRes = await call("/", { headers: { Accept: "text/markdown" } });
    expect(rootMdRes.status).toBe(200);
    expect(rootMdRes.headers.get("content-type")).toMatch(/text\/markdown/);
    expect(await rootMdRes.text()).toContain(`${ORIGIN}/checks`);

    const glama = await call("/.well-known/glama.json");
    expect(glama.status).toBe(200);
    expect(((await glama.json()) as any).maintainers).toEqual(["wetwarehq"]);

    const wkMcp = await call("/.well-known/mcp.json");
    expect(wkMcp.status).toBe(200);
    expect(((await wkMcp.json()) as any).servers.map((s: any) => s.url)).toEqual([
      `${ORIGIN}/checks/mcp`,
      `${ORIGIN}/mcp`,
      `${ORIGIN}/syd/mcp`,
    ]);

    const x402Alias = await call("/.well-known/x402.json");
    expect(x402Alias.status).toBe(200);
    expect(((await x402Alias.json()) as any).x402Version).toBe(2);

    const agentAlias = await call("/.well-known/agent.json");
    expect(agentAlias.status).toBe(301);
    expect(agentAlias.headers.get("location")).toBe(`${ORIGIN}/.well-known/agent-card.json`);

    const secTxt = await call("/.well-known/security.txt");
    expect(secTxt.status).toBe(200);
    expect(await secTxt.text()).toContain(`Canonical: ${ORIGIN}/.well-known/security.txt`);

    const wkUnknown = await call("/.well-known/ai-catalog.json");
    expect(wkUnknown.status).toBe(404);
    expect(((await wkUnknown.json()) as any).error).toBe("not_found");

    const printOpenApi = await call("/print/openapi.json");
    expect(printOpenApi.status).toBe(200);
    expect(((await printOpenApi.json()) as any).openapi).toBe("3.1.0");

    const staticAsset = await call("/print/static/butterfly.svg");
    expect(staticAsset.status).toBe(200);
    expect(staticAsset.headers.get("cache-control")).toContain("max-age=86400");

    const favicon = await call("/favicon.ico");
    expect([200, 204]).toContain(favicon.status);
    expect(favicon.headers.get("cache-control")).toContain("max-age=86400");

    const robots = await call("/robots.txt");
    expect(robots.status).toBe(200);
    expect(robots.headers.get("content-type")).toMatch(/^text\/plain/);
    const robotText = await robots.text();
    expect(robotText).toContain("User-agent: *");
    expect(robotText).toContain("Allow: /print");
    expect(robotText).toContain("Allow: /bot.txt");
    expect(robotText).toContain("Allow: /llms.txt");
    expect(robotText).toContain("Allow: /openapi.json");
    expect(robotText).toContain("Allow: /.well-known/");
    expect(robotText).toContain("Content-Signal: search=yes, ai-input=yes");
    expect(robotText).toContain("Allow: /checks");
    expect(robotText).toContain("Allow: /syd");
    expect(robotText).toContain("Allow: /signals");
    expect(robotText).toContain("Disallow: /print/admin");
    expect(robotText).toContain("Disallow: /print/upload");
    expect(robotText).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
    expect(robotText).toContain(`Sitemap: ${ORIGIN}/syd/sitemap.xml`);

    const registryAuth = await call("/.well-known/mcp-registry-auth");
    expect(registryAuth.status).toBe(200);
    expect(registryAuth.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(await registryAuth.text()).toBe(
      "v=MCPv1; k=ed25519; p=aeT1Wic5rImgom0mVzMeNRCd07yTMMaW24zT69O30hY=",
    );

    const sitemap = await call("/sitemap.xml");
    expect(sitemap.status).toBe(200);
    expect(sitemap.headers.get("content-type")).toMatch(/^application\/xml/);
    const xml = await sitemap.text();
    expect(xml).toContain("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">");
    expect(xml).toContain(`<loc>${ORIGIN}/print</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/bot.txt</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/llms.txt</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/openapi.json</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/checks</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/checks/openapi.json</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/checks/mcp</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/signals</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/signals/syd</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/syd</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/syd/mcp</loc>`);
    expect(xml).not.toContain("lastmod");

    const llms = await call("/llms.txt");
    expect(llms.status).toBe(200);
    expect(llms.headers.get("content-type")).toMatch(/^text\/plain/);
    const llmsText = await llms.text();
    expect(llmsText).toContain("# print 🦋");
    expect(llmsText).toContain("50 USDC with x402 (Base or Solana), 50 USD by card or 75 AUD by PayID");
    expect(llmsText).toContain(`[bot.txt](${ORIGIN}/bot.txt)`);
    expect(llmsText).toContain(`[Offer JSON](${ORIGIN}/print)`);
    expect(llmsText).toContain(`[OpenAPI](${ORIGIN}/openapi.json)`);
    expect(llmsText).toContain(`[Wetware Verifier](${ORIGIN}/checks)`);
    expect(llmsText).toContain(`[Wetware Central Signals](${ORIGIN}/signals)`);
    expect(llmsText).toContain(`[Sydney City-as-MCP](${ORIGIN}/syd/mcp)`);
    expect(llmsTxt({ ...env, CARD: "off" } as unknown as Env)).not.toContain("by card");
    expect(robotsTxt(env)).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
    expect(sitemapXml(env)).toContain(`<loc>${ORIGIN}/llms.txt</loc>`);

    const x402Discovery = await call("/.well-known/x402");
    expect(x402Discovery.status).toBe(200);
    const x402Json = (await x402Discovery.json()) as any;
    expect(x402Json.x402Version).toBe(2);
    expect(x402Json.resources.map((r: any) => r.url)).toEqual([`${ORIGIN}/checks`, `${ORIGIN}/print`]);
  });

  it("serves OpenAPI 3.1 with x402 discovery and unprotected free operations", async () => {
    const response = await call("/openapi.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/application\/json/);
    const spec = (await response.json()) as any;
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info).toMatchObject({
      title: "print 🦋 – NeurIPS 2026 Sydney poster printing",
      version: "1.0.0",
      contact: { email: env.OPERATOR_EMAIL },
    });
    expect(spec.info["x-guidance"]).toContain("PUT /print/upload");
    expect(spec.info["x-guidance"]).toContain("PAYMENT-SIGNATURE");
    expect(spec.servers).toEqual([{ url: ORIGIN }]);
    const orderPost = spec.paths["/print"].post;
    expect(orderPost.operationId).toBe("order_poster");
    expect(orderPost["x-payment-info"]).toEqual({
      price: { mode: "fixed", currency: "USD", amount: "50.000000" },
      protocols: [{ x402: {} }],
    });
    expect(orderPost.responses["402"].description).toBe("Payment Required");
    expect(orderPost.requestBody.content["application/json"].schema).toEqual(ORDER_REQUEST_SCHEMA);
    expect(orderPost.requestBody.content["application/json"].example).toEqual(ORDER_REQUEST_EXAMPLE);
    expect(orderPost.responses["201"].content["application/json"].example).toEqual(ORDER_RESPONSE_EXAMPLE(env));
    expect(orderPost.responses["201"].content["application/json"].schema.required).toContain("passphrase");
    const freeOperations = [
      ["/print", "get"],
      ["/print/upload", "put"],
      ["/print/{id}", "get"],
      ["/print/payid", "post"],
      ...(spec.paths["/print/checkout"] ? [["/print/checkout", "post"]] : []),
    ];
    for (const [path, method] of freeOperations) {
      expect(spec.paths[path][method].security).toEqual([]);
    }
    expect(Object.keys(spec.paths).some((path: string) => path.includes("/admin"))).toBe(false);
    expect(JSON.stringify(spec)).not.toContain("WW-AAAA-AAAA");
    expect(openApi({ ...env, CARD: "off" } as unknown as Env).paths).not.toHaveProperty("/print/checkout");
  });
});

describe("docs page", () => {
  it("serves HTML to browsers and JSON to agents", async () => {
    const html = await call("/print", { headers: { Accept: "text/html,application/xhtml+xml,*/*;q=0.8" } });
    expect(html.headers.get("content-type")).toMatch(/text\/html/);
    expect(html.headers.get("vary")).toBe("Accept");
    const body = await html.text();
    expect(body).toContain("50 USDC");
    expect(body).toContain('Have a promotion code? Add "promo_code" to the body for x402 or card, not PayID.');
    expect(body).toContain('name="promo_code" maxlength="32"');
    expect(body).toContain('<button type="submit">Pay by card</button>');
    expect(body).toContain("+61466686452");
    expect(body).toContain("https://x.com/wetwarehq");
    expect(body).toContain("Copy instructions for agent");
    const bot = await (await call("/bot.txt")).text();
    expect(body).toContain(JSON.stringify(bot).replace(/</g, "\\u003c"));
    const markdown = await call("/print", { headers: { Accept: "text/markdown" } });
    expect(markdown.status).toBe(200);
    expect(markdown.headers.get("content-type")).toMatch(/^text\/markdown;\s*charset=utf-8$/i);
    expect(markdown.headers.get("vary")).toBe("Accept");
    expect(await markdown.text()).toBe(bot);
    for (const accept of [undefined, "*/*", "application/json", "application/json, text/html"]) {
      const res = await call("/print", accept ? { headers: { Accept: accept } } : {});
      expect(res.headers.get("content-type")).toMatch(/application\/json/);
    }
  });

  it("adds search metadata and valid Service JSON-LD", () => {
    const html = docsPage(env);
    expect(html).toContain("<title>NeurIPS 2026 Sydney poster printing – A0, pickup at ICC Sydney | print 🦋</title>");
    expect(html).toContain(`content="Print your NeurIPS 2026 poster in Sydney: A0 on 200gsm matte, fits the 140 × 90 cm board, collected at ICC Sydney. Still open after the official NeurIPS print deadline. Agents order over HTTP and pay 50 USDC (x402), 50 USD by card or 75 AUD by PayID."`);
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/print">`);
    expect(html).toContain(`<meta property="og:url" content="${ORIGIN}/print">`);
    expect(html).toContain('<meta property="og:type" content="website">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).toContain("Still open after the official NeurIPS print deadline (16 November).");

    const script = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(script).not.toBeNull();
    const service = JSON.parse(script![1]!) as any;
    expect(service).toMatchObject({
      "@context": "https://schema.org",
      "@type": "Service",
      name: "NeurIPS 2026 Sydney poster printing",
      serviceType: "Conference poster printing",
      url: `${ORIGIN}/print`,
      provider: {
        "@type": "Organization",
        name: env.OPERATOR,
        address: {
          "@type": "PostalAddress",
          addressLocality: "Sydney",
          addressRegion: "NSW",
          addressCountry: "AU",
        },
      },
      areaServed: { "@type": "City", name: "Sydney" },
    });
    expect(service.offers).toHaveLength(2);
    expect(service.offers.map((offer: any) => offer.priceCurrency)).toEqual(["USD", "AUD"]);
    expect(service.availableChannel).not.toHaveProperty("servicePhone");
    expect(service.potentialAction.target).toMatchObject({
      "@type": "EntryPoint",
      urlTemplate: `${ORIGIN}/print`,
      httpMethod: "POST",
      contentType: "application/json",
    });

    const off = { ...env, CARD: "off" } as unknown as Env;
    const offHtml = docsPage(off);
    const offScript = offHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(JSON.parse(offScript![1]!).offers).toHaveLength(1);
  });
});

describe("promo codes", () => {
  it("requires admin auth and generates unique single-use codes", async () => {
    expect((await post("/print/admin/promos", { count: 12 })).status).toBe(401);
    const response = await post("/print/admin/promos", { count: 12 }, admin);
    expect(response.status).toBe(200);
    const { codes } = (await response.json()) as any;
    expect(codes).toHaveLength(12);
    expect(new Set(codes.map((promo: any) => promo.code)).size).toBe(12);
    expect(codes.every((promo: any) => /^WW-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(promo.code))).toBe(true);
    expect(codes.every((promo: any) => promo.price === "30")).toBe(true);
  });

  it("links Stripe promotion IDs with admin auth and reports missing codes", async () => {
    const generated = await post("/print/admin/promos", { count: 1 }, admin);
    const [{ code, label }] = ((await generated.json()) as any).codes;
    const links = [
      { code, stripe_id: "promo_liveAbc123" },
      { code: "unknown-code", stripe_id: "promo_liveMissing" },
    ];
    expect((await post("/print/admin/promos/stripe", { links })).status).toBe(401);
    const response = await post("/print/admin/promos/stripe", { links }, admin);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ linked: 1, missing: ["unknown-code"] });
    const listed = await call("/print/admin/promos", { headers: admin });
    const promo = ((await listed.json()) as any).promos.find((item: any) => item.label === label);
    expect(promo.card).toBe(true);
    expect(promo.state).toBe("unused");
    expect(promo).not.toHaveProperty("stripe_id");

    const invalid = await post("/print/admin/promos/stripe", { links: [{ code, stripe_id: "coupon_bad" }] }, admin);
    expect(invalid.status).toBe(400);
    expect(((await invalid.json()) as any).error).toBe("invalid_field");
    const malformed = await post("/print/admin/promos/stripe", { links: { code, stripe_id: "promo_badShape" } }, admin);
    expect(malformed.status).toBe(400);
    expect(((await malformed.json()) as any).error).toBe("invalid_field");
  });

  it("creates a discounted card checkout from a linked promo and stores Stripe's total", async () => {
    const generated = await post("/print/admin/promos", { count: 1 }, admin);
    const [{ code, label }] = ((await generated.json()) as any).codes;
    await post("/print/admin/promos/stripe", { links: [{ code, stripe_id: "promo_liveCard30" }] }, admin);
    stripeAmountTotal = 3000;

    const response = await post("/print/checkout", order({ promo_code: code }));
    expect(response.status).toBe(202);
    const created = (await response.json()) as any;
    const form = stripe[0]!;
    expect(form.get("discounts[0][promotion_code]")).toBe("promo_liveCard30");
    expect(form.get("metadata[promo]")).toBe(await hashPromo(code));
    expect(created.message).toContain("pay 30 USD by card");
    const stored = (await (await call(`/print/${created.id}`)).json()) as any;
    expect(stored.payment).toMatchObject({ amount: "30", promo: label });
    expect(discord[0]!.body).toMatchObject({ content: expect.stringContaining(`promo ${label}`) });
    const listed = await call("/print/admin/promos", { headers: admin });
    expect(((await listed.json()) as any).promos.find((item: any) => item.label === label)).toMatchObject({
      state: "held",
      used_by: created.id,
    });
  });

  it("holds a card promo against concurrent card and x402 attempts", async () => {
    const generated = await post("/print/admin/promos", { count: 1 }, admin);
    const [{ code, label }] = ((await generated.json()) as any).codes;
    await post("/print/admin/promos/stripe", { links: [{ code, stripe_id: "promo_cardHeld30" }] }, admin);
    const body = order({ promo_code: code });
    const quote = await post("/print", body);
    expect(quote.status).toBe(402);
    const paymentHeaders = await signedPaymentHeaders(quote);

    const checkout = await post("/print/checkout", body);
    expect(checkout.status).toBe(202);
    const created = (await checkout.json()) as any;
    const listed = await call("/print/admin/promos", { headers: admin });
    expect(((await listed.json()) as any).promos.find((item: any) => item.label === label)).toMatchObject({
      state: "held",
      used_by: created.id,
    });

    const stripeCount = stripe.length;
    const verifyCount = facilitator.verify.length;
    const secondCheckout = await post("/print/checkout", body);
    expect(secondCheckout.status).toBe(422);
    expect(((await secondCheckout.json()) as any).error).toBe("invalid_promo");
    const secondX402 = await post("/print", body, paymentHeaders);
    expect(secondX402.status).toBe(422);
    expect(((await secondX402.json()) as any).error).toBe("invalid_promo");
    expect(stripe).toHaveLength(stripeCount);
    expect(facilitator.verify).toHaveLength(verifyCount);
  });

  it("releases a promo if creating the Checkout session fails", async () => {
    const generated = await post("/print/admin/promos", { count: 1 }, admin);
    const [{ code, label }] = ((await generated.json()) as any).codes;
    await post("/print/admin/promos/stripe", { links: [{ code, stripe_id: "promo_checkoutFail30" }] }, admin);
    stripeFailure = true;

    const response = await post("/print/checkout", order({ promo_code: code }));
    expect(response.status).toBe(500);
    expect(stripe).toHaveLength(1);
    const orderId = stripe[0]!.get("metadata[order]")!;
    expect((await call(`/print/${orderId}`)).status).toBe(404);
    const listed = await call("/print/admin/promos", { headers: admin });
    expect(((await listed.json()) as any).promos.find((item: any) => item.label === label)).toMatchObject({
      state: "unused",
      used_by: null,
      used_at: null,
    });
  });

  it("rejects unlinked and used codes at card checkout without calling Stripe", async () => {
    const generated = await post("/print/admin/promos", { count: 2 }, admin);
    const [unlinked, used] = ((await generated.json()) as any).codes;
    settlementTx = "0x" + "ef".repeat(32);
    expect((await payAndOrder(order({ promo_code: used.code }))).status).toBe(201);
    const verifyCount = facilitator.verify.length;

    for (const code of [unlinked.code, used.code]) {
      const response = await post("/print/checkout", order({ promo_code: code }));
      expect(response.status).toBe(422);
      expect(((await response.json()) as any).error).toBe("invalid_promo");
    }
    expect(stripe).toHaveLength(0);
    expect(facilitator.verify).toHaveLength(verifyCount);
  });

  it("discounts x402, redeems once, and rejects invalid codes before payment", async () => {
    const generated = await post("/print/admin/promos", { count: 1 }, admin);
    const { code, label } = ((await generated.json()) as any).codes[0];
    const promo_code = code.toLowerCase().replace(/-/g, " ");

    const regular = await post("/print", order());
    expect(regular.status).toBe(402);
    expect(JSON.parse(atob(regular.headers.get("payment-required")!)).accepts.map((a: any) => a.amount)).toEqual([
      "50000000",
      "50000000",
    ]);

    const discounted = await post("/print", order({ promo_code }));
    expect(discounted.status).toBe(402);
    expect(JSON.parse(atob(discounted.headers.get("payment-required")!)).accepts.map((a: any) => a.amount)).toEqual([
      "30000000",
      "30000000",
    ]);
    const paymentHeaders = await signedPaymentHeaders(discounted);
    expect(((await discounted.json()) as any).message).toContain("Pay 30 USDC");
    expect(facilitator.verify).toHaveLength(0);
    let listed = await call("/print/admin/promos", { headers: admin });
    expect(((await listed.json()) as any).promos.find((item: any) => item.label === label)).toMatchObject({
      state: "unused",
      used_by: null,
      used_at: null,
    });

    settlementTx = "0x" + "cd".repeat(32);
    const response = await post("/print", order({ promo_code }), paymentHeaders);
    expect(response.status).toBe(201);
    const created = (await response.json()) as any;
    expect(created.price.amount).toBe("30");
    const status = (await (await call(`/print/${created.id}`)).json()) as any;
    expect(status.payment.amount).toBe("30");
    expect(status.payment.promo).toBe(label);
    expect(status.promo_code).toBeUndefined();

    listed = await call("/print/admin/promos", { headers: admin });
    const promo = ((await listed.json()) as any).promos.find((item: any) => item.label === label);
    expect(promo).toMatchObject({ label, price: "30", used_by: created.id, state: "used" });
    expect(promo.used_at).toBeTruthy();
    expect(promo.hash).toBeUndefined();

    const verifyCount = facilitator.verify.length;
    const duplicatePaid = await post("/print", order({ promo_code }), paymentHeaders);
    expect(duplicatePaid.status).toBe(422);
    expect(((await duplicatePaid.json()) as any).error).toBe("invalid_promo");
    const unknown = await post("/print", order({ promo_code: "WW-AAAA-AAAA" }));
    expect(unknown.status).toBe(422);
    expect(((await unknown.json()) as any).error).toBe("invalid_promo");
    expect(facilitator.verify).toHaveLength(verifyCount);
  });

  it("releases an x402 promo when settlement fails", async () => {
    const generated = await post("/print/admin/promos", { count: 1 }, admin);
    const [{ code, label }] = ((await generated.json()) as any).codes;
    facilitator.settleOk = false;

    const response = await payAndOrder(order({ promo_code: code }));
    expect(response.status).toBe(402);
    const listed = await call("/print/admin/promos", { headers: admin });
    expect(((await listed.json()) as any).promos.find((item: any) => item.label === label)).toMatchObject({
      state: "unused",
      used_by: null,
      used_at: null,
    });
  });

  it("rejects promo codes for PayID", async () => {
    const payid = await post("/print/payid", order({ promo_code: "WW-AAAA-AAAA" }));
    expect(payid.status).toBe(422);
    expect(((await payid.json()) as any).error).toBe("invalid_field");
    const tooLong = await post("/print", order({ promo_code: "x".repeat(33) }));
    expect(tooLong.status).toBe(402);
    expect(((await tooLong.json()) as any).invalid.error).toBe("invalid_field");
  });
});

describe("x402 order", () => {
  it("returns invalid unpaid probes as 402 with validation details", async () => {
    const empty = await post("/print", {});
    expect(empty.status).toBe(402);
    expect(empty.headers.get("payment-required")).toBeTruthy();
    const emptyRequired = JSON.parse(atob(empty.headers.get("payment-required")!));
    expect(emptyRequired.accepts[0].amount).toBe("50000000");
    expect(emptyRequired.extensions.bazaar).toBeTruthy();
    expect(((await empty.json()) as any).invalid).toMatchObject({
      error: "missing_field",
      message: "name is required",
    });

    const nonJson = await call("/print", { method: "POST", body: "not json" });
    expect(nonJson.status).toBe(402);
    expect(nonJson.headers.get("payment-required")).toBeTruthy();
    expect(((await nonJson.json()) as any).invalid).toMatchObject({
      error: "invalid_body",
      message: "body must be JSON",
    });

    for (const header of ["payment-signature", "x-payment"]) {
      const paidInvalid = await post("/print", {}, { [header]: "invalid-payment" });
      expect(paidInvalid.status).toBe(400);
      expect(((await paidInvalid.json()) as any).error).toBe("missing_field");
    }
    const invalidWithPromo = await post("/print", { promo_code: "WW-AAAA-AAAA" });
    expect(invalidWithPromo.status).toBe(402);
    expect(((await invalidWithPromo.json()) as any).invalid.error).toBe("missing_field");
    expect(JSON.parse(atob(invalidWithPromo.headers.get("payment-required")!)).accepts[0].amount).toBe("50000000");
    expect(facilitator.verify).toHaveLength(0);
  });

  it("returns validation details inside 402 for other unpaid invalid orders", async () => {
    const tooBig = await post("/print", order({ track: "workshop", size: "A0" }));
    expect(tooBig.status).toBe(402);
    expect(((await tooBig.json()) as any).invalid.error).toBe("does_not_fit_board");
    const portrait = await post("/print", order({ orientation: "portrait" }));
    expect(portrait.status).toBe(402);
    expect(((await portrait.json()) as any).invalid.error).toBe("does_not_fit_board");
    const html = await post("/print", order({ pdf: "https://posters.test/page.html" }));
    expect(html.status).toBe(402);
    expect(((await html.json()) as any).invalid.error).toBe("not_a_pdf");
    const http = await post("/print", order({ pdf: "http://posters.test/poster.pdf" }));
    expect(http.status).toBe(402);
    expect(((await http.json()) as any).invalid.error).toBe("invalid_field");
    expect(facilitator.verify).toHaveLength(0);
  });

  it("returns x402 v2 payment requirements with a valid Bazaar discovery extension", async () => {
    const res = await post("/print", order());
    expect(res.status).toBe(402);
    const required = JSON.parse(atob(res.headers.get("payment-required")!));
    const bazaar = required.extensions.bazaar;
    expect(bazaar.info).toMatchObject({
      input: {
        type: "http",
        method: "POST",
        bodyType: "json",
        body: ORDER_REQUEST_EXAMPLE,
      },
      output: { type: "json", example: ORDER_RESPONSE_EXAMPLE(env) },
    });
    expect(bazaar.schema).toBeTruthy();
    expect(validateDiscoveryExtension(bazaar)).toMatchObject({ valid: true });
  });

  it("validates orders before asking for payment", async () => {
    const invalidPromo = await post("/print", order({ promo_code: "WW-AAAA-AAAA" }));
    expect(invalidPromo.status).toBe(422);
    expect(((await invalidPromo.json()) as any).error).toBe("invalid_promo");
    expect(facilitator.verify).toHaveLength(0);
  });

  it("returns x402 v2 payment requirements for both networks at 50 USDC", async () => {
    const res = await post("/print", order());
    expect(res.status).toBe(402);
    const required = JSON.parse(atob(res.headers.get("payment-required")!));
    expect(required.x402Version).toBe(2);
    const accepts = required.accepts.map((a: any) => [a.network, a.payTo, a.amount, a.asset]);
    expect(accepts).toEqual([
      ["eip155:8453", "0x88A177F34a005B25Cd52D76b1Cc1440E66069F9c", "50000000", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"],
      ["solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", "CMh6Hc5koFPgoqh9zPqw9svfYKqyU1enyATdNXG4gbj5", "50000000", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"],
    ]);
    expect(required.extensions.bazaar).toBeTruthy();
  });

  it("settles, stores a paid order and alerts Discord", async () => {
    const res = await payAndOrder(order({ pickup_date: "2026-12-08" }));
    expect(res.status).toBe(201);
    expect(res.headers.get("payment-response")).toBeTruthy();
    const created = (await res.json()) as any;
    expect(created.status).toBe("paid");
    expect(created.passphrase).toMatch(/^[a-z]+-[a-z]+-[a-z]+$/);
    expect(facilitator.settle).toHaveLength(1);
    expect(emails).toHaveLength(1);
    expect(emails[0].subject).toContain(`${created.id} paid`);
    expect(emails[0].text).toContain(created.passphrase);

    const status = (await (await call(`/print/${created.id}`)).json()) as any;
    expect(status.status).toBe("paid");
    expect(status.payment.transaction).toBe(TX);
    expect(status.contact).toBeUndefined();
    expect(discord).toHaveLength(1);
    expect(discord[0]!.via).toBe("bot");
    expect(JSON.stringify(discord[0]!.body)).toContain(created.id);
    expect(discord[0]!.file).toEqual({ name: `${created.id}.pdf`, text: "%PDF-1.7\n%full\n" });
    expect(ops).toHaveLength(1);
    expect(ops[0].subject).toBe(`print 🦋 · Print: ${created.id} (A0 landscape)`);
    expect(ops[0].attachments).toMatchObject([{ filename: `${created.id}.pdf`, type: "application/pdf", disposition: "attachment" }]);
    expect(new TextDecoder().decode(ops[0].attachments[0].content)).toBe("%PDF-1.7\n%full\n");
  });

  it("falls back to the webhook when the bot can't post", async () => {
    botOk = false;
    const res = await payAndOrder(order());
    expect(res.status).toBe(201);
    expect(discord.map((d) => d.via)).toEqual(["webhook"]);
    expect(discord[0]!.file?.text).toBe("%PDF-1.7\n%full\n");
  });

  it("does not store an order when settlement fails", async () => {
    const count = async () => ((await (await call("/print/admin/orders", { headers: admin })).json()) as any).orders.length;
    const before = await count();
    facilitator.settleOk = false;
    const res = await payAndOrder(order());
    expect(res.status).toBe(402);
    expect(await count()).toBe(before);
    expect(discord).toHaveLength(0);
  });
});

describe("PayID order and admin flow", () => {
  it("moves through awaiting_payment -> paid -> ready -> picked_up", async () => {
    const res = await post("/print/payid", order({ track: "workshop" }));
    expect(res.status).toBe(202);
    const created = (await res.json()) as any;
    expect(created.payid).toMatchObject({ payid: "+61466686452", amount: "75", reference: created.id });

    const unauth = await post(`/print/${created.id}/status`, { status: "paid" });
    expect(unauth.status).toBe(401);
    const skip = await post(`/print/${created.id}/status`, { status: "ready" }, admin);
    expect(skip.status).toBe(409);

    expect(created.passphrase).toMatch(/^[a-z]+-[a-z]+-[a-z]+$/);
    for (const status of ["paid", "ready"]) {
      const r = await post(`/print/${created.id}/status`, { status, pickup_note: "ICC level 1 foyer, 9am" }, admin);
      expect(r.status).toBe(200);
    }
    const noPhrase = await post(`/print/${created.id}/status`, { status: "picked_up" }, admin);
    expect(noPhrase.status).toBe(403);
    const wrong = await post(`/print/${created.id}/status`, { status: "picked_up", passphrase: "wrong-words-here" }, admin);
    expect(((await wrong.json()) as any).error).toBe("passphrase_mismatch");
    const spoken = created.passphrase.toUpperCase().replace(/-/g, " ");
    const done = await post(`/print/${created.id}/status`, { status: "picked_up", passphrase: spoken }, admin);
    expect(done.status).toBe(200);
    const final = (await (await call(`/print/${created.id}`)).json()) as any;
    expect(final).toMatchObject({ status: "picked_up", size: "A1", orientation: "portrait", pickup_note: "ICC level 1 foyer, 9am" });
    expect(final.passphrase).toBeUndefined();

    expect(emails.map((m) => m.subject)).toEqual([
      `print 🦋 · Order ${created.id} received – awaiting payment`,
      `print 🦋 · Order ${created.id} paid – printing soon`,
      `print 🦋 · Order ${created.id} ready for pickup at ICC Sydney`,
      `print 🦋 · Order ${created.id} collected`,
    ]);
    expect(emails[0]).toMatchObject({
      to: { email: "ada@example.com", name: "Ada Lovelace" },
      from: { email: "print@getwetware.xyz" },
      replyTo: "hellowetware@gmail.com",
    });
    expect(emails[0].text).toContain(`reference ${created.id}`);
    expect(emails[0].text).toContain(created.passphrase);
    expect(emails[2].text).toContain("ICC level 1 foyer, 9am");
    expect(emails[3].text).not.toContain(created.passphrase);
    expect(ops.map((m) => m.subject)).toEqual([
      `print 🦋 · New order, awaiting payment: ${created.id} (A1 portrait)`,
      `print 🦋 · Print: ${created.id} (A1 portrait)`,
    ]);
    expect(ops.every((m) => m.attachments?.[0]?.filename === `${created.id}.pdf`)).toBe(true);
    expect(discord.map((d) => (d.body as any).content.split("\n")[0])).toEqual([
      `**New print order ${created.id}** (awaiting_payment)`,
      `**Paid: print order ${created.id}**`,
    ]);
    expect(discord.every((d) => d.file?.name === `${created.id}.pdf`)).toBe(true);
  });

  it("does not email non-email contacts and survives send failures", async () => {
    const res = await post("/print/payid", order({ contact: "@ada on X" }));
    expect(res.status).toBe(202);
    expect(emails).toHaveLength(0);
    vi.mocked(env.EMAIL.send).mockRejectedValue(Object.assign(new Error("not onboarded"), { code: "E_SENDER_DOMAIN_NOT_AVAILABLE" }));
    expect((await post("/print/payid", order())).status).toBe(202);
  });
});

describe("uploads", () => {
  it("stores a PDF and accepts it as the poster", async () => {
    const pdf = tinyPdf();
    const pdfText = new TextDecoder().decode(pdf);
    const up = await call("/print/upload", {
      method: "PUT",
      headers: { "Content-Type": "application/pdf", "Content-Length": String(pdf.length) },
      body: pdf,
    });
    expect(up.status).toBe(201);
    const { upload } = (await up.json()) as any;
    const res = await post("/print/payid", { name: "Ada", contact: "ada@example.com", upload });
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as any;
    const file = await call(`/print/admin/orders/${id}/pdf`, { headers: admin });
    expect(file.headers.get("content-type")).toBe("application/pdf");
    expect(await file.text()).toBe(pdfText);
    expect(discord.at(-1)).toMatchObject({ file: { name: `${id}.pdf`, text: pdfText }, preview: `${id}.png` });
    const [att, inline] = ops.at(-1).attachments;
    expect(new TextDecoder().decode(att.content)).toBe(pdfText);
    expect(inline).toMatchObject({ filename: `${id}.png`, type: "image/png", disposition: "inline", contentId: "preview" });
    expect(Array.from(inline.content.slice(1, 4))).toEqual([80, 78, 71]);
    expect(ops.at(-1).html).toContain('src="cid:preview"');
  });

  it("rejects non-PDF uploads and unknown upload ids", async () => {
    const junk = new TextEncoder().encode("hello world");
    const up = await call("/print/upload", {
      method: "PUT",
      headers: { "Content-Type": "application/pdf", "Content-Length": String(junk.length) },
      body: junk,
    });
    expect(up.status).toBe(415);
    const res = await post("/print/payid", { name: "Ada", contact: "ada@example.com", upload: "aaaaaaaaaaaaaaaa" });
    expect(res.status).toBe(404);
  });
});

async function stripeEvent(event: unknown, secret = "whsec_test") {
  const payload = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${payload}`))), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return call("/print/stripe/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${t},v1=${sig}` },
    body: payload,
  });
}

describe("card order (Stripe Checkout)", () => {
  it("returns a checkout link and is marked paid by the signed webhook", async () => {
    const res = await call("/print/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(order()) });
    expect(res.status).toBe(202);
    const created = (await res.json()) as any;
    expect(created.checkout_url).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
    expect(created.passphrase).toMatch(/^[a-z]+-[a-z]+-[a-z]+$/);
    const form = stripe[0]!;
    expect(form.get("line_items[0][price_data][unit_amount]")).toBe("5000");
    expect(form.get("line_items[0][price_data][currency]")).toBe("usd");
    expect(form.get("metadata[order]")).toBe(created.id);
    expect(form.get("customer_email")).toBe("ada@example.com");
    expect(emails[0].text).toContain("https://checkout.stripe.com/c/pay/cs_test_1");
    expect(discord[0]!.body).toMatchObject({ content: expect.stringContaining("by card (Stripe)") });

    const session = { id: "cs_test_1", payment_status: "paid", payment_intent: "pi_1", metadata: { order: created.id } };
    expect((await stripeEvent({ type: "checkout.session.completed", data: { object: session } }, "whsec_wrong")).status).toBe(400);
    expect((await call(`/print/${created.id}`).then((r) => r.json()) as any).status).toBe("awaiting_payment");

    expect((await stripeEvent({ type: "checkout.session.completed", data: { object: session } })).status).toBe(200);
    const paid = (await call(`/print/${created.id}`).then((r) => r.json())) as any;
    expect(paid.status).toBe("paid");
    expect(paid.payment.transaction).toBe("pi_1");
    expect(emails.at(-1).subject).toContain("paid");
    expect(discord.at(-1)!.body).toMatchObject({ content: expect.stringContaining(`Paid: print order ${created.id}`) });

    const alerts = discord.length;
    expect((await stripeEvent({ type: "checkout.session.completed", data: { object: session } })).status).toBe(200);
    expect(discord.length).toBe(alerts);
  });

  it("keeps a held promo used after the signed payment webhook", async () => {
    const generated = await post("/print/admin/promos", { count: 1 }, admin);
    const [{ code, label }] = ((await generated.json()) as any).codes;
    await post("/print/admin/promos/stripe", { links: [{ code, stripe_id: "promo_liveWebhook30" }] }, admin);
    stripeAmountTotal = 3000;

    const response = await post("/print/checkout", order({ promo_code: code }));
    expect(response.status).toBe(202);
    const created = (await response.json()) as any;
    const promoHash = stripe[0]!.get("metadata[promo]")!;
    let listed = await call("/print/admin/promos", { headers: admin });
    expect(((await listed.json()) as any).promos.find((item: any) => item.label === label)).toMatchObject({
      state: "held",
      used_by: created.id,
    });
    const session = {
      id: "cs_test_1",
      payment_status: "paid",
      payment_intent: "pi_promo",
      metadata: { order: created.id, promo: promoHash },
    };
    expect((await stripeEvent({ type: "checkout.session.completed", data: { object: session } })).status).toBe(200);
    const paid = (await (await call(`/print/${created.id}`)).json()) as any;
    expect(paid.status).toBe("paid");
    expect(paid.payment.promo).toBe(label);
    listed = await call("/print/admin/promos", { headers: admin });
    const promo = ((await listed.json()) as any).promos.find((item: any) => item.label === label);
    expect(promo).toMatchObject({ used_by: created.id, state: "used" });

    const verifyCount = facilitator.verify.length;
    const reused = await post("/print", order({ promo_code: code }));
    expect(reused.status).toBe(422);
    expect(((await reused.json()) as any).error).toBe("invalid_promo");
    expect(facilitator.verify).toHaveLength(verifyCount);
  });

  it("releases and cancels an awaiting Checkout when the session expires", async () => {
    const generated = await post("/print/admin/promos", { count: 1 }, admin);
    const [{ code, label }] = ((await generated.json()) as any).codes;
    await post("/print/admin/promos/stripe", { links: [{ code, stripe_id: "promo_checkoutExpired30" }] }, admin);
    const response = await post("/print/checkout", order({ promo_code: code }));
    const created = (await response.json()) as any;

    const expired = {
      id: "cs_expired",
      metadata: { order: created.id, promo: await hashPromo(code) },
    };
    expect((await stripeEvent({ type: "checkout.session.expired", data: { object: expired } })).status).toBe(200);
    const cancelled = (await (await call(`/print/${created.id}`)).json()) as any;
    expect(cancelled).toMatchObject({ status: "cancelled", pickup_note: "checkout expired" });
    const listed = await call("/print/admin/promos", { headers: admin });
    expect(((await listed.json()) as any).promos.find((item: any) => item.label === label)).toMatchObject({
      state: "unused",
      used_by: null,
      used_at: null,
    });
    expect(emails.at(-1).subject.toLowerCase()).toContain("cancel");

    const unknown = { id: "cs_unknown", metadata: { order: "unknown-order" } };
    expect((await stripeEvent({ type: "checkout.session.expired", data: { object: unknown } })).status).toBe(200);
  });

  it("releases and cancels an awaiting Checkout when asynchronous payment fails", async () => {
    const generated = await post("/print/admin/promos", { count: 1 }, admin);
    const [{ code, label }] = ((await generated.json()) as any).codes;
    await post("/print/admin/promos/stripe", { links: [{ code, stripe_id: "promo_asyncFailed30" }] }, admin);
    const response = await post("/print/checkout", order({ promo_code: code }));
    const created = (await response.json()) as any;

    const failed = {
      id: "cs_async_failed",
      metadata: { order: created.id, promo: await hashPromo(code) },
    };
    expect((await stripeEvent({ type: "checkout.session.async_payment_failed", data: { object: failed } })).status).toBe(200);
    const cancelled = (await (await call(`/print/${created.id}`)).json()) as any;
    expect(cancelled).toMatchObject({ status: "cancelled", pickup_note: "checkout payment failed" });
    const listed = await call("/print/admin/promos", { headers: admin });
    expect(((await listed.json()) as any).promos.find((item: any) => item.label === label)).toMatchObject({
      state: "unused",
      used_by: null,
      used_at: null,
    });
  });

  it("releases an awaiting promo on admin cancellation but keeps a paid promo used", async () => {
    const generated = await post("/print/admin/promos", { count: 2 }, admin);
    const [awaitingPromo, paidPromo] = ((await generated.json()) as any).codes;
    await post(
      "/print/admin/promos/stripe",
      {
        links: [
          { code: awaitingPromo.code, stripe_id: "promo_adminCancelAwaiting" },
          { code: paidPromo.code, stripe_id: "promo_adminCancelPaid" },
        ],
      },
      admin,
    );

    const awaitingResponse = await post("/print/checkout", order({ promo_code: awaitingPromo.code }));
    const awaitingOrder = (await awaitingResponse.json()) as any;
    const cancelAwaiting = await post(`/print/${awaitingOrder.id}/status`, { status: "cancelled" }, admin);
    expect(cancelAwaiting.status).toBe(200);
    let listed = await call("/print/admin/promos", { headers: admin });
    let promos = ((await listed.json()) as any).promos;
    expect(promos.find((item: any) => item.label === awaitingPromo.label)).toMatchObject({
      state: "unused",
      used_by: null,
    });
    expect(emails.at(-1).subject.toLowerCase()).toContain("cancel");

    const paidResponse = await post("/print/checkout", order({ promo_code: paidPromo.code }));
    const paidOrder = (await paidResponse.json()) as any;
    const session = {
      id: "cs_paid_admin_cancel",
      payment_status: "paid",
      payment_intent: "pi_paid_admin_cancel",
      metadata: { order: paidOrder.id, promo: stripe.at(-1)!.get("metadata[promo]") },
    };
    expect((await stripeEvent({ type: "checkout.session.completed", data: { object: session } })).status).toBe(200);
    expect((await post(`/print/${paidOrder.id}/status`, { status: "cancelled" }, admin)).status).toBe(200);

    listed = await call("/print/admin/promos", { headers: admin });
    promos = ((await listed.json()) as any).promos;
    expect(promos.find((item: any) => item.label === paidPromo.label)).toMatchObject({
      state: "used",
      used_by: paidOrder.id,
    });
  });

  it("is hidden and refused when CARD is off", async () => {
    const off = { ...env, CARD: "off" } as unknown as Env;
    expect(offer(off).payment).not.toHaveProperty("card");
    expect(botTxt(off)).not.toContain("/checkout");
    expect(docsPage(off)).not.toContain('id="buy"');
    expect(docsPage(env)).toContain('id="buy"');
    expect(botTxt(env)).toContain("/checkout");
  });

  it("validates before creating a checkout", async () => {
    const res = await call("/print/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(order({ track: "workshop", size: "A0" })) });
    expect(res.status).toBe(422);
    expect(stripe).toHaveLength(0);
  });
});

describe("MCP", () => {
  it("serves a docs page to browsers and keeps MCP for clients", async () => {
    for (const path of ["/mcp", "/print/mcp"]) {
      const html = await call(path, { headers: { Accept: "text/html,application/xhtml+xml,*/*;q=0.8" } });
      expect(html.status).toBe(200);
      expect(html.headers.get("content-type")).toMatch(/text\/html/);
      const body = await html.text();
      expect(body).toContain(`${ORIGIN}/mcp`);
      expect(body).toContain(">Copy</button>");
      expect(body).toContain("claude mcp add --transport http wetware-print");
      for (const tool of ["get_offer", "upload_poster", "order_poster", "get_order_status"]) expect(body).toContain(tool);
    }
    const listed = await mcpRequest("tools/list");
    expect(listed.headers.get("content-type")).toMatch(/application\/json/);
    expect(await call("/sitemap.xml").then((r) => r.text())).toContain(`<loc>${ORIGIN}/mcp</loc>`);
  });

  it("initializes and lists the four proxy tools", async () => {
    const initialize = await mcpRequest("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "print-tests", version: "1.0.0" },
    });
    expect(initialize.status).toBe(200);
    expect(((await initialize.json()) as any).result.serverInfo.name).toBe("wetware-print");

    const listed = await mcpRequest("tools/list");
    expect(listed.status).toBe(200);
    expect(((await listed.json()) as any).result.tools.map((tool: any) => tool.name)).toEqual([
      "get_offer",
      "upload_poster",
      "order_poster",
      "get_order_status",
    ]);
  });

  it("returns the offer as structured content", async () => {
    const { response, body } = await mcpTool("get_offer");
    expect(response.status).toBe(200);
    expect(body.result.structuredContent.price.x402).toEqual({ amount: "50", currency: "USDC" });
    expect(body.result.content[0].text).toContain('"USDC"');
  });

  it("uploads PDFs and reports route validation errors", async () => {
    const pdf = tinyPdf();
    const encodedPdf = btoa(Array.from(pdf, (byte) => String.fromCharCode(byte)).join(""));
    const uploaded = await mcpTool("upload_poster", { pdf_base64: encodedPdf });
    expect(uploaded.response.status).toBe(200);
    expect(uploaded.body.result.structuredContent.upload).toMatch(/^[a-z2-7]{16}$/);
    expect(uploaded.body.result.structuredContent.bytes).toBe(pdf.byteLength);

    const invalid = await mcpTool("upload_poster", { pdf_base64: btoa("not a PDF") });
    expect(invalid.body.result.isError).toBe(true);
    expect(invalid.body.result.structuredContent.error).toBe("not_a_pdf");
  });

  it("returns x402 requirements for unpaid orders and validation errors for missing fields", async () => {
    const unpaid = await mcpTool("order_poster", order());
    expect(unpaid.body.result.isError).toBe(true);
    expect(unpaid.body.result.structuredContent.accepts).toHaveLength(2);
    expect(unpaid.body.result.structuredContent.accepts.map((item: any) => item.amount)).toEqual([
      "50000000",
      "50000000",
    ]);
    expect(unpaid.body.result.content[0].text).toContain("_meta[\"x402/payment\"]");

    const missingName = await mcpTool("order_poster", { contact: "ada@example.com", pdf: PDF_URL });
    expect(missingName.body.result.isError).toBe(true);
    expect(missingName.body.result.structuredContent).toEqual({
      error: "missing_field",
      message: "name is required",
    });
    expect(missingName.body.result.structuredContent).not.toHaveProperty("accepts");
    expect(facilitator.verify).toHaveLength(0);
  });

  it("settles x402 orders from metadata and payment_signature", async () => {
    settlementTx = `0x${crypto.randomUUID().replaceAll("-", "")}`;
    const args = order();
    const metadataQuote = await post("/print", args);
    const metadataPayment = await paymentPayload(metadataQuote);
    const metadataOrder = await mcpTool("order_poster", args, { "x402/payment": metadataPayment });
    expect(metadataOrder.body.result.isError).not.toBe(true);
    expect(metadataOrder.body.result.structuredContent.status).toBe("paid");
    expect(metadataOrder.body.result._meta["x402/payment-response"]).toBeTruthy();
    expect(emails).toHaveLength(1);

    const signatureQuote = await post("/print", order({ name: "Grace Hopper", contact: "grace@example.com" }));
    const signaturePayment = await paymentPayload(signatureQuote);
    const signed = await mcpTool("order_poster", {
      ...order({ name: "Grace Hopper", contact: "grace@example.com" }),
      payment_signature: encodePaymentSignatureHeader(signaturePayment),
    });
    expect(signed.body.result.isError).not.toBe(true);
    expect(signed.body.result.structuredContent.status).toBe("paid");
    expect(signed.body.result._meta["x402/payment-response"]).toBeTruthy();

    const status = await mcpTool("get_order_status", { id: metadataOrder.body.result.structuredContent.id });
    expect(status.body.result.structuredContent.status).toBe("paid");
    expect(status.body.result.structuredContent).not.toHaveProperty("name");
    expect(status.body.result.structuredContent).not.toHaveProperty("contact");
    expect(status.body.result.structuredContent).not.toHaveProperty("passphrase");
  });

  it("returns PayID and card checkout details", async () => {
    const payid = await mcpTool("order_poster", { ...order(), payment: "payid" });
    expect(payid.body.result.structuredContent.status).toBe("awaiting_payment");
    expect(payid.body.result.structuredContent.payid).toMatchObject({
      amount: "75",
      payid: "+61466686452",
    });

    const card = await mcpTool("order_poster", { ...order(), payment: "card" });
    expect(card.body.result.structuredContent.checkout_url).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
  });

  it("sets the required CORS headers on OPTIONS", async () => {
    const response = await call("/mcp", { method: "OPTIONS" });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("access-control-allow-methods")).toBe("GET,POST,DELETE,OPTIONS");
    expect(response.headers.get("access-control-allow-headers")).toBe(
      "content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id",
    );
    expect(response.headers.get("access-control-expose-headers")).toBe("mcp-session-id");
  });
});

describe("security hardening", () => {
  it("sets strict security headers on HTML and private no-store on admin routes", async () => {
    const rootHtml = await call("/", { headers: { Accept: "text/html" } });
    expect(rootHtml.status).toBe(200);
    expect(rootHtml.headers.get("x-content-type-options")).toBe("nosniff");
    expect(rootHtml.headers.get("x-frame-options")).toBe("DENY");
    expect(rootHtml.headers.get("referrer-policy")).toBe("no-referrer");
    expect(rootHtml.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(rootHtml.headers.get("content-security-policy")).toContain("default-src 'none'");

    const unauth = await call("/print/admin/orders");
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("cache-control")).toBe("private, no-store");

    const authed = await call("/print/admin/orders", {
      headers: { Authorization: `Bearer ${env.PRINT_ADMIN_TOKEN}` },
    });
    expect(authed.status).toBe(200);
    expect(authed.headers.get("cache-control")).toBe("private, no-store");
  });

  it("blocks SSRF pdf URLs (localhost, IP literals, non-443 ports, credentials)", async () => {
    const badUrls = [
      "https://localhost/poster.pdf",
      "https://internal.local/poster.pdf",
      "https://127.0.0.1/poster.pdf",
      "https://[::1]/poster.pdf",
      "https://example.com:8443/poster.pdf",
      "https://user:pass@example.com/poster.pdf",
    ];
    for (const pdf of badUrls) {
      const res = await call("/print/payid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Sec Test", contact: "sec@example.com", pdf }),
      });
      expect(res.status, `expected 400 for ${pdf}`).toBe(400);
    }
  });
});
