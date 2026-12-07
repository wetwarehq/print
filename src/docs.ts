import { cardOn } from "./stripe";
import { BOARDS, MAX_UPLOAD_BYTES, PAPER, PICKUP_DATES, REPO, SIZES, STATUSES } from "./config";

export function robotsTxt(env: Env): string {
  return `User-agent: *
Allow: /print
Allow: /bot.txt
Allow: /llms.txt
Disallow: /print/admin
Disallow: /print/upload

Sitemap: ${env.ORIGIN}/sitemap.xml
`;
}

export function sitemapXml(env: Env): string {
  const urls = [`${env.ORIGIN}/print`, `${env.ORIGIN}/bot.txt`, `${env.ORIGIN}/llms.txt`];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `  <url><loc>${url}</loc></url>`).join("\n")}
</urlset>
`;
}

export function llmsTxt(env: Env): string {
  const card = cardOn(env);
  return `# print 🦋

> NeurIPS 2026 Sydney poster printing for AI agents and people. Upload a PDF, order over HTTP, pay ${env.PRICE_USDC} USDC with x402 (Base or Solana)${card ? `, ${env.STRIPE_PRICE} ${env.STRIPE_CURRENCY.toUpperCase()} by card` : ""} or ${env.PRICE_AUD} AUD by PayID, and collect the printed poster at ICC Sydney.

## Docs
- [bot.txt](${env.ORIGIN}/bot.txt): full ordering instructions for agents
- [Offer JSON](${env.ORIGIN}/print): price, sizes and endpoints (send Accept: application/json)
- [Source](${REPO}): README and code
`;
}

export function offer(env: Env) {
  const base = `${env.ORIGIN}/print`;
  const card = cardOn(env);
  return {
    service: "wetware print",
    description: `Poster printing for NeurIPS 2026 Sydney. ${PAPER}, picked up at ICC Sydney.`,
    docs: { agents: `${env.ORIGIN}/bot.txt`, readme: `${REPO}#readme` },
    product: {
      default: { size: "A0", paper: PAPER, track: "main", orientation: "landscape" },
      paper: PAPER,
      sizes: SIZES,
      boards: BOARDS,
    },
    price: {
      x402: { amount: env.PRICE_USDC, currency: "USDC" },
      payid: { amount: env.PRICE_AUD, currency: "AUD" },
      ...(card && { card: { amount: env.STRIPE_PRICE, currency: env.STRIPE_CURRENCY.toUpperCase() } }),
    },
    payment: {
      x402: {
        version: 2,
        scheme: "exact",
        networks: [
          { network: env.EVM_NETWORK, asset: "USDC", payTo: env.PAY_TO_EVM },
          { network: env.SVM_NETWORK, asset: "USDC", payTo: env.PAY_TO_SVM },
        ],
        facilitator: env.FACILITATOR_URL,
        endpoint: `POST ${base}`,
      },
      payid: { payid: env.PAYID, currency: "AUD", endpoint: `POST ${base}/payid` },
      ...(card && {
        card: { provider: "Stripe Checkout", endpoint: `POST ${base}/checkout`, note: "Returns checkout_url; a human opens it and pays by card, Apple Pay or Google Pay." },
      }),
    },
    operator: { name: env.OPERATOR, city: "Sydney", contact: "https://x.com/wetwarehq", source: REPO },
    fulfilment: {
      method: "manual",
      pickup: env.PICKUP,
      pickup_dates: PICKUP_DATES,
      note: "Printed locally in Sydney on business days. GET the order to see when and where to collect it.",
      passphrase: "Each order gets a word passphrase (e.g. amber-monarch-harbour), returned once when the order is created and emailed to an email contact. Give it at pickup; it is never shown by GET.",
    },
    endpoints: {
      upload: { method: "PUT", url: `${base}/upload`, content_type: "application/pdf", max_bytes: MAX_UPLOAD_BYTES },
      order: { method: "POST", url: base, payment: "x402" },
      order_payid: { method: "POST", url: `${base}/payid`, payment: "payid" },
      ...(card && { order_card: { method: "POST", url: `${base}/checkout`, payment: "card" } }),
      status: { method: "GET", url: `${base}/{id}` },
    },
    order_schema: {
      name: "string, required: name on the order",
      contact: "string, required: email, phone or handle for pickup. An email address gets order updates and the pickup passphrase by email",
      pdf: "https URL of the poster PDF (or use upload)",
      upload: "upload id from PUT /print/upload (or use pdf)",
      track: `one of ${Object.keys(BOARDS).join(", ")}; default main`,
      size: `one of ${Object.keys(SIZES).join(", ")}; default A0 for main, A1 for workshop`,
      orientation: "landscape | portrait; default landscape for main, portrait for workshop",
      pickup_date: `YYYY-MM-DD between ${PICKUP_DATES[0]} and ${PICKUP_DATES[1]}, optional`,
      promo_code: card
        ? "optional, single-use promotion code; x402 (POST /print) or card (POST /print/checkout), not PayID; held while payment is in progress and released if checkout expires or payment fails"
        : "optional, single-use promotion code; x402 (POST /print) only, not PayID; held while payment is in progress and released if payment fails",
      notes: "string, optional",
    },
    statuses: STATUSES,
  };
}

export function botTxt(env: Env): string {
  const base = `${env.ORIGIN}/print`;
  const card = cardOn(env);
  return `# wetware print

Poster printing for NeurIPS 2026 Sydney. Agents order over HTTP and pay with x402${card ? ",\nPayID, or a card checkout link for a human" : "\nor PayID"}. Run by ${env.OPERATOR}, Sydney.

Product: ${PAPER}, A0 by default. Pickup: ${env.PICKUP}.
Price: ${env.PRICE_USDC} USDC per poster (x402)${card ? `, ${env.PRICE_AUD} AUD by PayID, or ${env.STRIPE_PRICE} ${env.STRIPE_CURRENCY.toUpperCase()} by card` : ` or ${env.PRICE_AUD} AUD by PayID`}.
Fulfilment is manual: posters are printed in Sydney on business days.
Machine-readable offer: GET ${base}
Source and docs: ${REPO}

## Boards

NeurIPS main conference board: 140 x 90 cm landscape. A0 landscape fits.
NeurIPS workshop board: 61 x 85 cm portrait. A1 portrait fits; A0 does not.
Orders that do not fit the chosen board are rejected with 422 does_not_fit_board.

## 1. Provide the poster

Either link it (the URL must return the PDF itself, not a viewer page):
  "pdf": "https://example.com/poster.pdf"

Or upload it (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB, 5 uploads per minute per IP):
  curl -X PUT ${base}/upload -H 'Content-Type: application/pdf' --data-binary @poster.pdf
  -> {"upload":"abcdefghijklmnop", ...}
  then use "upload": "abcdefghijklmnop"

## 2. Order and pay with x402 (USDC on Base or Solana)

POST ${base}
Content-Type: application/json
{"name":"Ada Lovelace","contact":"ada@example.com","pdf":"https://example.com/poster.pdf",
 "track":"main","size":"A0","pickup_date":"2026-12-08","notes":"Poster #1234"}

Promotion code: if you were given one, add "promo_code":"WW-XXXX-XXXX" to the body. Codes are single-use, apply to x402 (POST /print)${card ? " or card (POST /print/checkout), not PayID, and the 402 or the Stripe checkout page states the discounted amount." : " only, not PayID, and the 402 states the discounted amount."} The code is held while payment is in progress and released if checkout expires or payment fails.

The first response is HTTP 402 with a PAYMENT-REQUIRED header (x402 v2).
Sign one of the accepted requirements and repeat the identical request with a
PAYMENT-SIGNATURE header. On success you get HTTP 201, the order JSON, and a
PAYMENT-RESPONSE header with the settlement transaction.

x402 clients cap payments at 1 USD by default; raise the cap to ${env.PRICE_USDC} USD. Example:

  import { wrapFetchWithPaymentFromConfig } from "@x402/fetch";
  import { ExactEvmScheme } from "@x402/evm";
  import { privateKeyToAccount } from "viem/accounts";
  const pay = wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network: "${env.EVM_NETWORK}", client: new ExactEvmScheme(privateKeyToAccount(KEY)) }],
    spendControls: { maxAmountPerPayment: "$${env.PRICE_USDC}" },
  });
  const res = await pay("${base}", { method: "POST", headers: { "Content-Type": "application/json" }, body });

Validation errors (400/404/413/415/422) are returned before any payment is requested.

## 2b. Or pay by PayID (AUD)

POST ${base}/payid with the same JSON body.
-> HTTP 202 {"id":"...","status":"awaiting_payment","passphrase":"amber-monarch-harbour","payid":{"payid":"${env.PAYID}","amount":"${env.PRICE_AUD}","reference":"<id>"}}
Pay ${env.PRICE_AUD} AUD to PayID ${env.PAYID} with the order id as the reference.
The order moves to "paid" once the operator sees the transfer.
${
  card
    ? `
## 2c. Or pay by card (no crypto needed)

POST ${base}/checkout with the same JSON body.
-> HTTP 202 {"id":"...","status":"awaiting_payment","passphrase":"amber-monarch-harbour","checkout_url":"https://checkout.stripe.com/..."}
Give checkout_url to your human. They pay ${env.STRIPE_PRICE} ${env.STRIPE_CURRENCY.toUpperCase()} by card, Apple Pay or Google Pay
on Stripe's page; the link expires in 24 hours. The order moves to "paid" automatically.
`
    : ""
}
## 3. Pickup passphrase and email

Every order gets a word passphrase like "amber-monarch-harbour". It is in the
201/202 order response, and is never shown again by GET. Save it: the buyer says
it at pickup and the poster is only handed over when it matches.
If "contact" is an email address, it also gets the passphrase and status emails
(received, paid, ready for pickup, collected) from print@getwetware.xyz.

## 4. Track the order

GET ${base}/<id>
Statuses: ${STATUSES.join(" -> ")}
When status is "ready", pickup_note says when and where to collect the poster at ICC Sydney.

## Errors

JSON body: {"error":"<code>","message":"..."}
Codes: invalid_body, missing_field, invalid_field, invalid_promo, missing_poster, upload_not_found,
pdf_unreachable, pdf_too_large, not_a_pdf, does_not_fit_board, rate_limited, not_found.
`;
}
