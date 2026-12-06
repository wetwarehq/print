import { PAPER } from "./config";
import type { Order } from "./orders";

export type EmailEvent = "created" | "paid" | "ready" | "picked_up" | "cancelled" | "refunded";

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
export const isEmail = (s: string) => EMAIL.test(s);

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

export function orderEmail(o: Order, event: EmailEvent, env: Env): { subject: string; text: string } {
  const url = `${env.ORIGIN}/print/${o.id}`;
  const poster = `${o.size} ${o.orientation}, ${PAPER}, ${o.track} track`;
  const phrase = o.passphrase
    ? `Your pickup passphrase is: ${o.passphrase}\nSay it when you collect the poster. Keep it to yourself.`
    : "";
  const lines: Record<EmailEvent, [string, string]> = {
    created:
      o.status === "awaiting_payment"
        ? [
            `Order ${o.id} received – awaiting payment`,
            o.payment.method === "stripe"
              ? `We have your order (${poster}).\n\nPay ${o.payment.amount} ${o.payment.currency.toUpperCase()} by card: ${o.payment.checkout_url}\nThe link expires in 24 hours. We start printing once payment goes through.`
              : `We have your order (${poster}).\n\nPay ${o.payment.amount} ${o.payment.currency} to PayID ${env.PAYID} with reference ${o.id}. We start printing once the transfer arrives.`,
          ]
        : [
            `Order ${o.id} paid – printing soon`,
            `We have your order (${poster}) and your payment of ${o.payment.amount} ${o.payment.currency}. We will email you when it is ready to collect.`,
          ],
    paid: [`Order ${o.id} paid – printing soon`, `Payment received for ${poster}. We will email you when it is ready to collect.`],
    ready: [
      `Order ${o.id} ready for pickup at ICC Sydney`,
      `Your poster is ready at ${env.PICKUP}.${o.pickup_note ? `\n\nPickup: ${o.pickup_note}` : ""}`,
    ],
    picked_up: [`Order ${o.id} collected`, `Your poster has been collected. Good luck with your session.`],
    cancelled: [`Order ${o.id} cancelled`, `Your order has been cancelled. Reply to this email if that is a mistake.`],
    refunded: [`Order ${o.id} refunded`, `Your order has been refunded.`],
  };
  const [subject, body] = lines[event];
  const showPhrase = event === "created" || event === "paid" || event === "ready";
  const text = [
    `Hi ${o.name},`,
    body,
    showPhrase ? phrase : "",
    `Order status: ${url}`,
    `– print 🦋, NeurIPS 2026 Sydney poster printing\nQuestions? Reply to this email or DM @wetwarehq on X.`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject: `print 🦋 · ${subject}`, text };
}

export const toHtml = (text: string) =>
  `<div style="font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#202122">${text
    .split("\n\n")
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("")}</div>`;

export async function sendOrderEmail(env: Env, o: Order, event: EmailEvent): Promise<void> {
  if (!env.EMAIL || !env.EMAIL_FROM || !isEmail(o.contact)) return;
  const { subject, text } = orderEmail(o, event, env);
  try {
    await env.EMAIL.send({
      to: { email: o.contact, name: o.name },
      from: { email: env.EMAIL_FROM, name: "print 🦋" },
      replyTo: env.EMAIL_REPLY_TO || undefined,
      subject,
      text,
      html: toHtml(text),
    });
  } catch (err) {
    const code = err instanceof Error && "code" in err ? (err as { code: unknown }).code : undefined;
    console.error("order email failed", o.id, event, code, err instanceof Error ? err.message : String(err));
  }
}
