import { cardOn } from "./stripe";
import { BOARDS, MAX_UPLOAD_BYTES, PAPER, PICKUP_DATES, REPO, SIZES, STATUSES } from "./config";
import {
  ORDER_REQUEST_EXAMPLE,
  ORDER_REQUEST_SCHEMA,
  ORDER_RESPONSE_EXAMPLE,
  ORDER_RESPONSE_SCHEMA,
} from "./discovery";

export function robotsTxt(env: Env): string {
  return `User-agent: *
Content-Signal: search=yes, ai-input=yes
Allow: /print
Allow: /checks
Allow: /syd
Allow: /wiki
Allow: /signals
Allow: /bot.txt
Allow: /llms.txt
Allow: /openapi.json
Allow: /.well-known/
Disallow: /print/admin
Disallow: /print/upload

Sitemap: ${env.ORIGIN}/sitemap.xml
Sitemap: ${env.ORIGIN}/syd/sitemap.xml
`;
}

export function sitemapXml(env: Env): string {
  const urls = [
    `${env.ORIGIN}/print`,
    `${env.ORIGIN}/bot.txt`,
    `${env.ORIGIN}/llms.txt`,
    `${env.ORIGIN}/openapi.json`,
    `${env.ORIGIN}/mcp`,
    `${env.ORIGIN}/checks`,
    `${env.ORIGIN}/checks/bot.txt`,
    `${env.ORIGIN}/checks/openapi.json`,
    `${env.ORIGIN}/checks/mcp`,
    `${env.ORIGIN}/signals`,
    `${env.ORIGIN}/signals/syd`,
    `${env.ORIGIN}/syd`,
    `${env.ORIGIN}/syd/llms.txt`,
    `${env.ORIGIN}/syd/liveness.json`,
    `${env.ORIGIN}/syd/traffic.json`,
    `${env.ORIGIN}/syd/places.json`,
    `${env.ORIGIN}/syd/openapi.json`,
    `${env.ORIGIN}/syd/mcp`,
    `${env.ORIGIN}/wiki`,
  ];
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
- [OpenAPI](${env.ORIGIN}/openapi.json): machine-readable API and x402 payment metadata
- [MCP](${env.ORIGIN}/mcp): unauthenticated Streamable HTTP; tools: get_offer, upload_poster, order_poster, get_order_status
- [Source](${REPO}): README and code

## Sibling Wetware Surfaces (getwetware.xyz)
- [Wetware Verifier](${env.ORIGIN}/checks): deterministic CPU verifier for autonomous agents (\`gate_action\`, \`verify_artifact\`, \`confirm_binding\`); 1c USD per unmatched delta node (50c first-buyer floor, cached hits free, refusals free); pay with x402 v2 USDC (Base or Solana via PayAI) or Stripe Checkout ([bot.txt](${env.ORIGIN}/checks/bot.txt), [OpenAPI](${env.ORIGIN}/checks/openapi.json), [MCP](${env.ORIGIN}/checks/mcp), [source](https://github.com/wetwareorg/verifier))
- [Wetware Central Signals](${env.ORIGIN}/signals): live physical busyness (Sydney hours + TfNSW traffic/events + Open-Meteo weather) and orthogonal 60-min agentic HTTP/MCP search demand (\`/signals/syd\`)
- [Sydney City Guide](${env.ORIGIN}/syd): 390 curated Greater Sydney places across 8 regions & 12 categories for agents (Markdown default, JSON, Wikipedia HTML; [llms.txt](${env.ORIGIN}/syd/llms.txt), [sitemap.xml](${env.ORIGIN}/syd/sitemap.xml))
- [Sydney City-as-MCP](${env.ORIGIN}/syd/mcp): unauthenticated read-only Streamable HTTP MCP; 7 tools (\`list_places\`, \`live_pulse\`, \`search_places\`, \`get_place\`, \`nearby_places\`, \`list_categories\`, \`recommend_itinerary\`) and resources (\`sydney://places\`, \`sydney://categories\`, \`sydney://pulse\`, \`sydney://traffic\`, \`sydney://places/{id}\`)
- [Helix Bio Vault](${env.ORIGIN}/wiki): 509,646 sealed biological pages (PDB, ChEBI, UniProt, HGNC, PubMed) over content-addressed HTTP ([index](${env.ORIGIN}/index?limit=100), [DAH](${env.ORIGIN}/dah), [msg/1](${env.ORIGIN}/msg))
`;
}

export function wellKnownGlama() {
  return {
    $schema: "https://glama.ai/mcp/schemas/server.json",
    maintainers: ["wetwarehq"],
  };
}

export function wellKnownMcp(env: Env) {
  return {
    provider: { name: env.OPERATOR, url: env.ORIGIN },
    servers: [
      {
        name: "wetware-verifier",
        title: "Wetware Verifier",
        url: `${env.ORIGIN}/checks/mcp`,
        transport: "streamable-http",
        auth: "none",
        docs: `${env.ORIGIN}/checks/bot.txt`,
        openapi: `${env.ORIGIN}/checks/openapi.json`,
      },
      {
        name: "wetware-print",
        title: "Wetware Print",
        url: `${env.ORIGIN}/mcp`,
        transport: "streamable-http",
        auth: "none",
        docs: `${env.ORIGIN}/bot.txt`,
        openapi: `${env.ORIGIN}/openapi.json`,
      },
      {
        name: "wetware-syd",
        title: "Sydney City Guide",
        url: `${env.ORIGIN}/syd/mcp`,
        transport: "streamable-http",
        auth: "none",
        docs: `${env.ORIGIN}/syd/llms.txt`,
        openapi: `${env.ORIGIN}/syd/openapi.json`,
      },
    ],
  };
}

export function securityTxt(env: Env): string {
  return `Contact: mailto:${env.OPERATOR_EMAIL}
Canonical: ${env.ORIGIN}/.well-known/security.txt
Preferred-Languages: en
Expires: 2027-12-19T00:00:00Z
`;
}

export function rootDirectory(env: Env) {
  return {
    name: env.OPERATOR,
    origin: env.ORIGIN,
    description: "Agent-native HTTP & MCP clearinghouse hosted at getwetware.xyz.",
    services: {
      checks: {
        name: "Wetware Verifier",
        description: "Deterministic CPU verifier for autonomous agents (gate_action, verify_artifact, confirm_binding).",
        url: `${env.ORIGIN}/checks`,
        mcp: `${env.ORIGIN}/checks/mcp`,
        openapi: `${env.ORIGIN}/checks/openapi.json`,
        docs: `${env.ORIGIN}/checks/bot.txt`,
      },
      syd: {
        name: "Sydney City Guide",
        description: "390 curated Greater Sydney places across 8 regions & 12 categories (Markdown, JSON, HTML, read-only MCP).",
        url: `${env.ORIGIN}/syd`,
        mcp: `${env.ORIGIN}/syd/mcp`,
        openapi: `${env.ORIGIN}/syd/openapi.json`,
        docs: `${env.ORIGIN}/syd/llms.txt`,
      },
      wiki: {
        name: "Helix Bio Vault",
        description: "509,646 sealed biological pages (PDB, ChEBI, UniProt, HGNC, PubMed) over content-addressed HTTP and msg/1.",
        url: `${env.ORIGIN}/wiki`,
        index: `${env.ORIGIN}/index?limit=100`,
        dah: `${env.ORIGIN}/dah`,
        msg: `${env.ORIGIN}/msg`,
      },
      print: {
        name: "Wetware Print",
        description: `On-demand Sydney poster & physical print (${env.PRICE_USDC} USDC x402, card, or ${env.PRICE_AUD} AUD PayID).`,
        url: `${env.ORIGIN}/print`,
        mcp: `${env.ORIGIN}/mcp`,
        openapi: `${env.ORIGIN}/openapi.json`,
        docs: `${env.ORIGIN}/bot.txt`,
      },
      signals: {
        name: "Wetware Signals",
        description: "Live Sydney weather, TfNSW traffic/events, and 60-min agentic demand.",
        url: `${env.ORIGIN}/signals`,
        syd: `${env.ORIGIN}/signals/syd`,
      },
    },
    discovery: {
      llms_txt: `${env.ORIGIN}/llms.txt`,
      bot_txt: `${env.ORIGIN}/bot.txt`,
      openapi: `${env.ORIGIN}/openapi.json`,
      x402: `${env.ORIGIN}/.well-known/x402`,
      mcp: `${env.ORIGIN}/.well-known/mcp.json`,
      agent_card: `${env.ORIGIN}/.well-known/agent-card.json`,
      sitemap: `${env.ORIGIN}/sitemap.xml`,
    },
  };
}

export function rootMarkdown(env: Env): string {
  return `# Wetware (${env.ORIGIN})

Agent-native HTTP and Streamable HTTP MCP clearinghouse operated by ${env.OPERATOR}, Sydney.

## Services
- [Verifier](${env.ORIGIN}/checks) — Deterministic CPU verifier (\`gate_action\`, \`verify_artifact\`, \`confirm_binding\`; x402 USDC or Stripe) · MCP: \`${env.ORIGIN}/checks/mcp\` · [bot.txt](${env.ORIGIN}/checks/bot.txt)
- [Sydney Guide](${env.ORIGIN}/syd) — 390 curated Greater Sydney places across 8 regions & 12 categories (Markdown, JSON, HTML, read-only MCP) · MCP: \`${env.ORIGIN}/syd/mcp\` · [llms.txt](${env.ORIGIN}/syd/llms.txt)
- [Helix Bio Vault](${env.ORIGIN}/wiki) — 509,646 sealed biological pages (PDB, ChEBI, UniProt, HGNC, PubMed) · [Index](${env.ORIGIN}/index?limit=100) · [DAH](${env.ORIGIN}/dah)
- [Sydney Print](${env.ORIGIN}/print) — On-demand Sydney poster & physical print (${env.PRICE_USDC} USDC x402, card, or ${env.PRICE_AUD} AUD PayID) · MCP: \`${env.ORIGIN}/mcp\` · [bot.txt](${env.ORIGIN}/bot.txt)
- [Live Signals](${env.ORIGIN}/signals) — Live Sydney pulse: weather, TfNSW traffic/events, and 60-min agentic search demand (\`/signals/syd\`)

## Discovery
- \`${env.ORIGIN}/llms.txt\` · \`${env.ORIGIN}/bot.txt\` · \`${env.ORIGIN}/openapi.json\`
- \`${env.ORIGIN}/.well-known/x402\` · \`${env.ORIGIN}/.well-known/mcp.json\` · \`${env.ORIGIN}/.well-known/agent-card.json\`
`;
}

export function wellKnownX402(env: Env) {
  const networks = [
    { network: env.EVM_NETWORK, asset: "USDC", payTo: env.PAY_TO_EVM },
    { network: env.SVM_NETWORK, asset: "USDC", payTo: env.PAY_TO_SVM },
  ];
  return {
    x402Version: 2,
    provider: { name: env.OPERATOR, url: env.ORIGIN },
    resources: [
      {
        url: `${env.ORIGIN}/checks`,
        method: "POST",
        type: "http",
        description:
          "Deterministic CPU verifier (gate_action, verify_artifact, confirm_binding). 1c per unmatched delta node (50c first-buyer floor; cached hits free).",
        offer: `${env.ORIGIN}/checks`,
        openapi: `${env.ORIGIN}/checks/openapi.json`,
        mcp: `${env.ORIGIN}/checks/mcp`,
        scheme: "exact",
        facilitator: env.FACILITATOR_URL,
        networks,
      },
      {
        url: `${env.ORIGIN}/print`,
        method: "POST",
        type: "http",
        description: `On-demand Sydney poster & physical print (${env.PRICE_USDC} USDC).`,
        offer: `${env.ORIGIN}/print`,
        openapi: `${env.ORIGIN}/openapi.json`,
        mcp: `${env.ORIGIN}/mcp`,
        scheme: "exact",
        facilitator: env.FACILITATOR_URL,
        networks,
      },
    ],
  };
}

export function openApi(env: Env) {
  const card = cardOn(env);
  const errorSchema = {
    type: "object",
    properties: { error: { type: "string" }, message: { type: "string" } },
    required: ["error", "message"],
  };
  const requestBody = {
    required: true,
    content: {
      "application/json": {
        schema: ORDER_REQUEST_SCHEMA,
        example: ORDER_REQUEST_EXAMPLE,
      },
    },
  };
  const validationResponses = {
    "400": {
      description: "Invalid request body or fields.",
      content: { "application/json": { schema: errorSchema } },
    },
    "404": {
      description: "The referenced upload does not exist.",
      content: { "application/json": { schema: errorSchema } },
    },
    "413": {
      description: "The request body or linked PDF exceeds the size limit.",
      content: { "application/json": { schema: errorSchema } },
    },
    "415": {
      description: "The linked URL does not return a PDF.",
      content: { "application/json": { schema: errorSchema } },
    },
    "422": {
      description: "Valid JSON with an invalid order or promotion code.",
      content: { "application/json": { schema: errorSchema } },
    },
  };

  const paths: Record<string, Record<string, unknown>> = {
    "/print": {
      get: {
        operationId: "get_print_offer",
        summary: "Get the print service offer",
        security: [],
        responses: {
          "200": {
            description: "Current offer, pricing, sizes, and endpoints.",
            content: { "application/json": { schema: { type: "object" }, example: offer(env) } },
          },
        },
      },
      post: {
        operationId: "order_poster",
        summary: "Order a NeurIPS poster with x402",
        "x-payment-info": {
          price: { mode: "fixed", currency: "USD", amount: Number(env.PRICE_USDC).toFixed(6) },
          protocols: [{ x402: {} }],
        },
        requestBody,
        responses: {
          "201": {
            description: "Order created after payment settles.",
            content: {
              "application/json": {
                schema: ORDER_RESPONSE_SCHEMA,
                example: ORDER_RESPONSE_EXAMPLE(env),
              },
            },
          },
          "402": {
            description: "Payment Required",
            headers: {
              "PAYMENT-REQUIRED": {
                description: "Base64-encoded x402 v2 payment requirements.",
                schema: { type: "string" },
              },
            },
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    error: { type: "string" },
                    message: { type: "string" },
                    docs: { type: "string", format: "uri" },
                    invalid: {
                      type: "object",
                      properties: { error: { type: "string" }, message: { type: "string" } },
                      required: ["error", "message"],
                    },
                  },
                  required: ["error", "message"],
                },
              },
            },
          },
          ...validationResponses,
        },
      },
    },
    "/print/upload": {
      put: {
        operationId: "upload_poster",
        summary: "Upload a poster PDF",
        security: [],
        requestBody: {
          required: true,
          content: { "application/pdf": { schema: { type: "string", format: "binary" } } },
        },
        responses: {
          "201": {
            description: "PDF uploaded.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { upload: { type: "string" }, bytes: { type: "integer" } },
                  required: ["upload", "bytes"],
                },
                example: { upload: "abcdefghijklmnop", bytes: 2048 },
              },
            },
          },
          "400": { description: "Invalid or missing PDF upload." },
          "413": { description: "PDF exceeds the upload limit." },
          "415": { description: "Content is not a PDF." },
        },
      },
    },
    "/print/{id}": {
      get: {
        operationId: "get_order_status",
        summary: "Get public order status",
        security: [],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": { description: "Public order status.", content: { "application/json": { schema: { type: "object" } } } },
          "404": { description: "Order not found.", content: { "application/json": { schema: errorSchema } } },
        },
      },
    },
    "/print/payid": {
      post: {
        operationId: "create_payid_order",
        summary: "Create an order payable by PayID",
        security: [],
        requestBody,
        responses: {
          "202": {
            description: "Order awaiting PayID payment.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    status: { type: "string", const: "awaiting_payment" },
                    status_url: { type: "string", format: "uri" },
                    passphrase: { type: "string" },
                    payid: {
                      type: "object",
                      properties: {
                        payid: { type: "string" },
                        amount: { type: "string" },
                        currency: { type: "string", const: "AUD" },
                        reference: { type: "string" },
                      },
                      required: ["payid", "amount", "currency", "reference"],
                    },
                    message: { type: "string" },
                  },
                  required: ["id", "status", "status_url", "passphrase", "payid", "message"],
                },
                example: {
                  id: "abcdefghijklmnopqrstuvwxyz234567",
                  status: "awaiting_payment",
                  status_url: `${env.ORIGIN}/print/abcdefghijklmnopqrstuvwxyz234567`,
                  passphrase: "amber-monarch-harbour",
                  payid: {
                    payid: env.PAYID,
                    amount: env.PRICE_AUD,
                    currency: "AUD",
                    reference: "abcdefghijklmnopqrstuvwxyz234567",
                  },
                  message: `Pay ${env.PRICE_AUD} AUD to PayID ${env.PAYID} with reference abcdefghijklmnopqrstuvwxyz234567.`,
                },
              },
            },
          },
          ...validationResponses,
        },
      },
    },
  };

  if (card) {
    paths["/print/checkout"] = {
      post: {
        operationId: "create_card_checkout",
        summary: "Create a card Checkout session for a poster order",
        security: [],
        requestBody,
        responses: {
          "202": {
            description: "Order awaiting card payment; send checkout_url to a human to complete payment.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    status: { type: "string", const: "awaiting_payment" },
                    status_url: { type: "string", format: "uri" },
                    passphrase: { type: "string" },
                    checkout_url: { type: "string", format: "uri" },
                    message: { type: "string" },
                  },
                  required: ["id", "status", "status_url", "passphrase", "checkout_url", "message"],
                },
              },
            },
          },
          ...validationResponses,
        },
      },
    };
  }

  paths["/checks"] = {
    get: {
      operationId: "get_verifier_offer",
      summary: "Get the deterministic CPU verifier offer, pricing, and examples",
      security: [],
      responses: {
        "200": {
          description: "Machine-readable verifier offer (JSON or text/markdown).",
          content: { "application/json": { schema: { type: "object" } } },
        },
      },
    },
    post: {
      operationId: "submit_verifier_check",
      summary: "Submit a deterministic CPU verification check (gate_action, verify_artifact, confirm_binding) with x402",
      "x-payment-info": {
        price: { mode: "dynamic", currency: "USD", min: "0.010000", max: "1.000000" },
        protocols: [{ x402: {} }],
      },
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                mode: { type: "string", enum: ["gate_action", "verify_artifact", "confirm_binding"] },
                request: { type: "object" },
              },
              required: ["mode", "request"],
            },
            example: {
              mode: "gate_action",
              request: {
                requested: ["checkout:merchant"],
                granted: ["checkout:merchant", "read:ledger"],
                policy: ["checkout:merchant"],
                bounds: [{ kind: "interval", name: "per_purchase_usd", value: "45", lo: "0", hi: "100" }],
              },
            },
          },
        },
      },
      responses: {
        "202": {
          description: "Payment settled or free hit accepted; deterministic verdict returned.",
          content: { "application/json": { schema: { type: "object" } } },
        },
        "402": {
          description: "Payment Required (x402 v2 Base/Solana USDC or Stripe Checkout).",
          headers: {
            "PAYMENT-REQUIRED": {
              description: "Base64-encoded x402 v2 payment requirements with Bazaar discovery metadata.",
              schema: { type: "string" },
            },
          },
          content: { "application/json": { schema: { type: "object" } } },
        },
        "422": {
          description: "Refused deterministically before payment (0 cents).",
          content: { "application/json": { schema: { type: "object" } } },
        },
      },
    },
  };
  paths["/checks/{id}"] = {
    get: {
      operationId: "get_verifier_check_result",
      summary: "Retrieve a settled verification verdict by job_id",
      security: [],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": { description: "Stored deterministic verdict.", content: { "application/json": { schema: { type: "object" } } } },
        "404": { description: "Job not found.", content: { "application/json": { schema: errorSchema } } },
      },
    },
  };

  const guidance = [
    "1. Upload a PDF with PUT /print/upload.",
    "2. POST /print with JSON using the returned upload id or an HTTPS PDF URL.",
    "3. On HTTP 402, sign the PAYMENT-REQUIRED challenge and retry with PAYMENT-SIGNATURE.",
    `Raise the client payment cap to ${env.PRICE_USDC} USD. Include promo_code only if you were given one.`,
    `Alternatively, use POST /print/payid for ${env.PRICE_AUD} AUD by PayID${card ? `, or POST /print/checkout for ${env.STRIPE_PRICE} ${env.STRIPE_CURRENCY.toUpperCase()} by card` : ""}.`,
    `MCP endpoint: ${env.ORIGIN}/mcp (unauthenticated Streamable HTTP; tools: get_offer, upload_poster, order_poster, get_order_status).`,
    `Deterministic CPU verifier: POST ${env.ORIGIN}/checks (x402 USDC on Base/Solana from 0.01 USD; MCP at ${env.ORIGIN}/checks/mcp; OpenAPI at ${env.ORIGIN}/checks/openapi.json).`,
    `Full instructions: ${env.ORIGIN}/bot.txt`,
  ].join(" ");

  return {
    openapi: "3.1.0",
    info: {
      title: "print 🦋 – NeurIPS 2026 Sydney poster printing",
      version: "1.0.0",
      description: `Order a NeurIPS 2026 conference poster for pickup at ICC Sydney. One poster costs ${env.PRICE_USDC} USDC via x402.`,
      contact: { email: env.OPERATOR_EMAIL },
      "x-guidance": guidance,
    },
    servers: [{ url: env.ORIGIN }],
    paths,
  };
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
Machine-readable offer: GET ${base}; OpenAPI: GET ${env.ORIGIN}/openapi.json
MCP: ${env.ORIGIN}/mcp (unauthenticated Streamable HTTP; tools: get_offer, upload_poster, order_poster, get_order_status).
Source and docs: ${REPO}

## Boards

NeurIPS main conference board: 140 x 90 cm landscape. A0 landscape fits.
NeurIPS workshop board: 61 x 85 cm portrait. A1 portrait fits; A0 does not.
Orders that do not fit the chosen board are rejected with does_not_fit_board. An unpaid x402 probe receives 402 with validation details; a paid retry or PayID/card request receives 422 before settlement or checkout.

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

Malformed unpaid POST /print requests receive HTTP 402 with an "invalid" error detail in the JSON body. Paid retries with invalid input, and invalid requests to PayID or card endpoints, return a 4xx response before payment is settled or a card session is created. A missing or used promotion code on an otherwise valid order returns 422.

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

## Sibling endpoint: wetware verifier

Deterministic CPU verifier for autonomous agents (gate_action, verify_artifact, confirm_binding):
  Offer JSON: GET ${env.ORIGIN}/checks
  Instructions: GET ${env.ORIGIN}/checks/bot.txt
  OpenAPI 3.1: GET ${env.ORIGIN}/checks/openapi.json
  MCP: POST ${env.ORIGIN}/checks/mcp
  x402 discovery: GET ${env.ORIGIN}/.well-known/x402
`;
}
