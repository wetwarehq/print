import { isEmail } from "./email";
import type { Order } from "./orders";

const API = "https://api.stripe.com/v1";

export const cardOn = (env: Env) => (env.CARD as string) === "on" && !!env.STRIPE_SECRET_KEY;

export async function createCheckout(env: Env, o: Order): Promise<{ id: string; url: string }> {
  const amount = Math.round(Number(env.STRIPE_PRICE) * 100);
  const form = new URLSearchParams({
    mode: "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": env.STRIPE_CURRENCY,
    "line_items[0][price_data][unit_amount]": String(amount),
    "line_items[0][price_data][product_data][name]": `NeurIPS poster print: ${o.size} ${o.orientation}, ${o.paper}`,
    "line_items[0][price_data][product_data][description]": `Order ${o.id}, pickup at ICC Sydney`,
    client_reference_id: o.id,
    "metadata[order]": o.id,
    "payment_intent_data[metadata][order]": o.id,
    "payment_intent_data[description]": `print order ${o.id}`,
    success_url: `${env.ORIGIN}/print?order=${o.id}&paid=1`,
    cancel_url: `${env.ORIGIN}/print?order=${o.id}`,
  });
  if (isEmail(o.contact)) form.set("customer_email", o.contact);
  const res = await fetch(`${API}/checkout/sessions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": `checkout-${o.id}`,
    },
    body: form,
  });
  const body = (await res.json()) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !body.id || !body.url) throw new Error(`stripe checkout failed: ${res.status} ${body.error?.message ?? ""}`);
  return { id: body.id, url: body.url };
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

// Stripe-Signature: t=<unix>,v1=<hex hmac-sha256 of "t.payload">; reject anything older than 5 minutes.
export async function verifyStripe(payload: string, header: string | null, secret: string, now = Date.now()): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.split("=", 2) as [string, string]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isFinite(t) || !sigs.length || Math.abs(now / 1000 - t) > 300) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = enc.encode(hex(await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${payload}`))));
  return sigs.some((s) => {
    const given = enc.encode(s);
    return given.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(given, expected);
  });
}
