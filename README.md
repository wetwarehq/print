# print

A printer for NeurIPS. AI agents (or people with curl) order a NeurIPS 2026 poster over HTTP, pay 50 USDC with [x402](https://x402.org), 75 AUD by PayID or 50 USD by card (Stripe Checkout), and pick it up at ICC Sydney.

- Offer (JSON): `GET https://getwetware.xyz/print`
- Agent instructions: [`https://getwetware.xyz/bot.txt`](https://getwetware.xyz/bot.txt)
- Crawler discovery: `robots.txt`, `sitemap.xml`, `llms.txt`, and `openapi.json` are served at the site root.
- MCP: unauthenticated Streamable HTTP at [`https://getwetware.xyz/mcp`](https://getwetware.xyz/mcp); tools are `get_offer`, `upload_poster`, `order_poster`, and `get_order_status`.
- MCP Registry: listed as `xyz.getwetware/print`.

Defaults: A0, 200gsm matte, NeurIPS main-conference board. Fulfilment is manual: an operator prints each order at a Sydney print shop and marks it ready for pickup.

## Boards

| Track | Board | Default | Fits |
|---|---|---|---|
| `main` | 140 x 90 cm landscape | A0 landscape | A0 or A1 landscape |
| `workshop` | 61 x 85 cm portrait | A1 portrait | A1 portrait |

Orders that don't fit the board are rejected with `does_not_fit_board`. An unpaid x402 probe gets `402` with validation details; a paid retry or PayID/card request gets `422` before settlement or checkout.

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/print` | Machine-readable offer: sizes, price, payment networks, order schema |
| `GET` | `/openapi.json` | OpenAPI 3.1 API contract and x402 payment discovery |
| `GET` | `/bot.txt` | Plain-text instructions for agents |
| `PUT` | `/print/upload` | Upload a PDF (`Content-Type: application/pdf`, max 100 MB). Returns `{"upload": "<id>"}` |
| `POST` | `/print` | Order, paid with x402. First call returns `402` + `PAYMENT-REQUIRED`; retry with `PAYMENT-SIGNATURE` |
| `POST` | `/print/payid` | Order, paid by PayID. Returns `202` with the PayID, amount and reference |
| `POST` | `/print/checkout` | Order, paid by card. Returns `202` with a Stripe `checkout_url` for a human to open (expires in 24 hours) |
| `POST` | `/print/stripe/webhook` | Stripe `checkout.session.completed` / `async_payment_succeeded`; marks the order `paid` |
| `GET` | `/print/{id}` | Order status (no personal details) |

Order body:

```json
{
  "name": "Ada Lovelace",
  "contact": "ada@example.com",
  "pdf": "https://example.com/poster.pdf",
  "track": "main",
  "size": "A0",
  "orientation": "landscape",
  "pickup_date": "2026-12-08",
  "notes": "Poster #1234"
}
```

Use `"upload": "<id>"` instead of `pdf` for uploaded files. `pdf` must be an https URL that returns the PDF itself.

Statuses: `awaiting_payment` → `paid` → `printing` → `ready` → `picked_up` (or `cancelled` / `refunded`).

### Paying with x402

Payment uses x402 v2, `exact` scheme, USDC on Base (`eip155:8453`) or Solana mainnet, verified and settled by the [PayAI facilitator](https://facilitator.payai.network). The order is stored only after settlement succeeds.

x402 clients cap payments at $1 by default, so raise the cap:

```ts
import { wrapFetchWithPaymentFromConfig } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";
import { privateKeyToAccount } from "viem/accounts";

const pay = wrapFetchWithPaymentFromConfig(fetch, {
  schemes: [{ network: "eip155:8453", client: new ExactEvmScheme(privateKeyToAccount(KEY)) }],
  spendControls: { maxAmountPerPayment: "$50" },
});
const res = await pay("https://getwetware.xyz/print", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(order),
});
```

## Operating

Each new order is posted to Discord by the bot in `DISCORD_BOT_TOKEN` to `DISCORD_CHANNEL_ID`, falling back to the channel webhook in `DISCORD_WEBHOOK_URL`.

Promotion codes are single-use and work with x402 or card (not PayID); add `promo_code` to the order body if you were given one.

Every order gets a word passphrase (`amber-monarch-harbour`), returned only in the create response. Marking an order `picked_up` requires it (`"passphrase":"amber monarch harbour"`; case, spaces and hyphens are ignored); orders created before passphrases existed don't need one. If `contact` is an email address, the buyer is emailed from `EMAIL_FROM` (reply-to `EMAIL_REPLY_TO`) through the `EMAIL` send_email binding when the order is created, paid, ready, picked up, cancelled or refunded. getwetware.xyz must be onboarded to Cloudflare Email Sending (`wrangler email sending enable getwetware.xyz`); failed sends are logged and never block the order. Card checkout only runs when `CARD=on` and `STRIPE_SECRET_KEY` is set (production has `CARD=on` with a live key; with `CARD=off` the page, bot.txt and offer hide it and `/print/checkout` returns 503; use a Stripe sandbox key in `.dev.vars` to test locally). Card orders use `STRIPE_SECRET_KEY` and are marked `paid` by the signed Stripe webhook (`STRIPE_WEBHOOK_SECRET`); the browser page has a "Pay by card" form for the same flow. New orders, and PayID and card orders when they are marked `paid`, also go to Discord and to `OPERATOR_EMAIL` with the print PDF attached and a PNG preview of its first page shown inline (Discord up to 10 MiB, email up to 18 MiB; larger files keep only the admin PDF link). Admin endpoints take `Authorization: Bearer $PRINT_ADMIN_TOKEN`:

```sh
# generate promo codes (returned only once)
curl -X POST -H "Authorization: Bearer $PRINT_ADMIN_TOKEN" -H 'Content-Type: application/json' \
  -d '{"count":12}' https://getwetware.xyz/print/admin/promos
# list promo labels and redemption status
curl -H "Authorization: Bearer $PRINT_ADMIN_TOKEN" https://getwetware.xyz/print/admin/promos
# list orders (optionally ?status=paid)
curl -H "Authorization: Bearer $PRINT_ADMIN_TOKEN" https://getwetware.xyz/print/admin/orders
# download the poster PDF
curl -H "Authorization: Bearer $PRINT_ADMIN_TOKEN" -o poster.pdf https://getwetware.xyz/print/admin/orders/<id>/pdf
# PayID received / printed / collected
curl -X POST -H "Authorization: Bearer $PRINT_ADMIN_TOKEN" -H 'Content-Type: application/json' \
  -d '{"status":"ready","pickup_note":"ICC Sydney, level 1 foyer, 9am Tue"}' \
  https://getwetware.xyz/print/<id>/status
# handover: the buyer says their passphrase
curl -X POST -H "Authorization: Bearer $PRINT_ADMIN_TOKEN" -H 'Content-Type: application/json' \
  -d '{"status":"picked_up","passphrase":"amber monarch harbour"}' \
  https://getwetware.xyz/print/<id>/status
```

Uploaded PDFs are deleted from R2 after 30 days.

## Monitoring

`monitor/` is a separate Worker, `print-monitor`, so it keeps running when `print` is down. A cron runs every 5 minutes and checks:

- `GET /print` lists both payTo addresses
- `GET /bot.txt` is served
- `PUT /print/upload`, then `POST /print` returns 402 with x402 v2 offers of 50 USDC on Base and Solana to the right addresses
- the facilitator's `/supported` endpoint still offers exact v2 on both networks

Each run also polls `GET /print/admin/orders` with `PRINT_ADMIN_TOKEN` and posts new orders and status changes, plus a count of open orders. The first run only records a baseline.

Discord posts go out as the bot in `DISCORD_BOT_TOKEN` to channel `DISCORD_CHANNEL_ID`, falling back to the webhook in `DISCORD_WEBHOOK_URL` if the bot can't post. A check that fails twice in a row posts an alert. A recovery post follows when it passes again. State lives in the KV namespace `print-monitor`, and each run's results are written to the Worker logs.

```sh
pnpm monitor:deploy
wrangler secret put DISCORD_WEBHOOK_URL -c monitor/wrangler.jsonc
wrangler secret put DISCORD_BOT_TOKEN -c monitor/wrangler.jsonc
wrangler secret put PRINT_ADMIN_TOKEN -c monitor/wrangler.jsonc
```

## Development

Cloudflare Worker (Hono, `@x402/hono`), orders in a SQLite Durable Object, uploads in R2 (`print-posters`), per-IP rate limits (60 req/min, 5 uploads/min).

```sh
pnpm install
cp .dev.vars.example .dev.vars
pnpm check     # typecheck
pnpm test      # vitest in workerd, with a mocked facilitator
pnpm dev
pnpm deploy    # needs CLOUDFLARE_API_TOKEN with Workers, routes and R2 edit
```

Prices, receiving addresses, networks and the facilitator are `vars` in `wrangler.jsonc`. Secrets: `PRINT_ADMIN_TOKEN`, `DISCORD_WEBHOOK_URL` or `DISCORD_BOT_TOKEN` (`wrangler secret put`).
