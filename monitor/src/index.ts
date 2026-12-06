import { heartbeatMessage, orderChanges, type OrderSummary, type Seen } from "./orders";
import { nextState, type Result, type State } from "./state";

const TIMEOUT_MS = 20_000;
const PDF = new TextEncoder().encode("%PDF-1.4\n%print-monitor\n%%EOF\n");

const get = (url: string, init: RequestInit = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

function expect(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function run(name: string, fn: () => Promise<string>): Promise<Result> {
  const start = Date.now();
  try {
    return { name, ok: true, detail: await fn(), ms: Date.now() - start };
  } catch (err) {
    return { name, ok: false, detail: err instanceof Error ? err.message : String(err), ms: Date.now() - start };
  }
}

async function offer(env: Env) {
  const res = await get(`${env.TARGET}/print`);
  expect(res.ok, `GET /print ${res.status}`);
  const body = JSON.stringify(await res.json());
  expect(body.includes(env.PAY_TO_EVM) && body.includes(env.PAY_TO_SVM), "offer is missing a payTo address");
  return `${res.status}`;
}

async function botTxt(env: Env) {
  const res = await get(`${env.TARGET}/bot.txt`);
  expect(res.ok, `GET /bot.txt ${res.status}`);
  const text = await res.text();
  expect(text.includes("/print"), "bot.txt has unexpected content");
  return `${res.status}, ${text.length} chars`;
}

async function paymentRequest(env: Env) {
  const up = await get(`${env.TARGET}/print/upload`, {
    method: "PUT",
    headers: { "Content-Type": "application/pdf" },
    body: PDF,
  });
  expect(up.status === 201, `PUT /print/upload ${up.status}`);
  const { upload } = (await up.json()) as { upload: string };

  const res = await get(`${env.TARGET}/print`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "print-monitor", contact: "monitor@getwetware.xyz", upload }),
  });
  expect(res.status === 402, `POST /print ${res.status}, expected 402`);
  const header = res.headers.get("payment-required");
  expect(header, "402 without PAYMENT-REQUIRED header");
  const required = JSON.parse(atob(header)) as {
    x402Version: number;
    accepts: { network: string; amount: string; payTo: string }[];
  };
  expect(required.x402Version === 2, `x402Version ${required.x402Version}`);
  for (const [network, payTo] of [
    [env.EVM_NETWORK, env.PAY_TO_EVM],
    [env.SVM_NETWORK, env.PAY_TO_SVM],
  ]) {
    const a = required.accepts.find((x) => x.network === network);
    expect(a, `402 does not accept ${network}`);
    expect(a.payTo === payTo, `${network} payTo is ${a.payTo}`);
    expect(a.amount === env.PRICE_ATOMIC, `${network} amount is ${a.amount}`);
  }
  return `402, ${required.accepts.length} networks`;
}

async function facilitator(env: Env) {
  const res = await get(`${env.FACILITATOR_URL}/supported`);
  expect(res.ok, `facilitator /supported ${res.status}`);
  const { kinds } = (await res.json()) as { kinds: { x402Version: number; scheme: string; network: string }[] };
  for (const network of [env.EVM_NETWORK, env.SVM_NETWORK]) {
    expect(
      kinds.some((k) => k.x402Version === 2 && k.scheme === "exact" && k.network === network),
      `facilitator does not support exact v2 on ${network}`,
    );
  }
  return `${res.status}`;
}

export async function checkAll(env: Env): Promise<Result[]> {
  return Promise.all([
    run("offer", () => offer(env)),
    run("bot.txt", () => botTxt(env)),
    run("x402 payment request", () => paymentRequest(env)),
    run("facilitator", () => facilitator(env)),
  ]);
}

// Post as the Discord bot; fall back to the channel webhook if the bot can't reach the channel.
async function alert(env: Env, content: string) {
  const body = JSON.stringify({ content: content.slice(0, 2000), allowed_mentions: { parse: [] } });
  const headers = { "Content-Type": "application/json" };
  if (env.DISCORD_BOT_TOKEN && env.DISCORD_CHANNEL_ID) {
    const res = await get(`https://discord.com/api/v10/channels/${env.DISCORD_CHANNEL_ID}/messages`, {
      method: "POST",
      headers: { ...headers, Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      body,
    });
    if (res.ok) return;
    console.error("discord bot post failed, using webhook", res.status, await res.text());
  }
  if (!env.DISCORD_WEBHOOK_URL) return;
  const res = await get(env.DISCORD_WEBHOOK_URL, { method: "POST", headers, body });
  if (!res.ok) console.error("discord webhook post failed", res.status, await res.text());
}

async function orderHeartbeat(env: Env) {
  if (!env.PRINT_ADMIN_TOKEN) return;
  const res = await get(`${env.TARGET}/print/admin/orders`, {
    headers: { Authorization: `Bearer ${env.PRINT_ADMIN_TOKEN}` },
  });
  if (!res.ok) {
    console.error("order heartbeat failed", res.status);
    return;
  }
  const { orders } = (await res.json()) as { orders: OrderSummary[] };
  const prev = await env.STATE.get<Seen>("orders", "json");
  const { seen, lines } = orderChanges(prev, orders);
  console.log(JSON.stringify({ heartbeat: { orders: orders.length, changes: lines.length } }));
  const message = heartbeatMessage(lines, orders);
  if (message) await alert(env, message);
  if (JSON.stringify(seen) !== JSON.stringify(prev)) await env.STATE.put("orders", JSON.stringify(seen));
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(orderHeartbeat(env).catch((err) => console.error("order heartbeat failed", err)));
    const results = await checkAll(env);
    console.log(JSON.stringify({ results }));
    const prev = (await env.STATE.get<State>("state", "json")) ?? { pending: [], alerted: [] };
    const { state, message } = nextState(prev, results, new Date(controller.scheduledTime).toISOString());
    if (message) await alert(env, message);
    if (JSON.stringify(state) !== JSON.stringify(prev)) await env.STATE.put("state", JSON.stringify(state));
  },
} satisfies ExportedHandler<Env>;
