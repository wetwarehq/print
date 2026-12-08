import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import { z } from "zod";
import { MAX_UPLOAD_BYTES } from "./config";
import { cardOn } from "./stripe";

const MCP_MAX_BODY_BYTES = 30 * 1024 * 1024;
const MCP_MAX_UPLOAD_BYTES = Math.min(MAX_UPLOAD_BYTES, 20 * 1024 * 1024);

type Proxy = (path: string, init: RequestInit) => Promise<Response>;
type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function responseObject(response: Response): Promise<JsonObject> {
  try {
    const value: unknown = await response.json();
    return isObject(value) ? value : { error: "invalid_response", message: "route returned a non-object JSON response" };
  } catch {
    return { error: "invalid_response", message: "route did not return JSON" };
  }
}

function toolResult(value: JsonObject, isError = false, text = JSON.stringify(value), meta?: JsonObject) {
  return {
    content: [{ type: "text" as const, text }],
    structuredContent: value,
    ...(isError ? { isError: true } : {}),
    ...(meta ? { _meta: meta } : {}),
  };
}

async function routeResult(response: Response) {
  const value = await responseObject(response);
  return toolResult(value, !response.ok);
}

function jsonHeaders() {
  return { Accept: "application/json", "Content-Type": "application/json" };
}

function instructions(env: Env) {
  const card = cardOn(env) ? `, ${env.STRIPE_PRICE} ${env.STRIPE_CURRENCY.toUpperCase()} by card` : "";
  return `Order NeurIPS 2026 Sydney posters for pickup at ICC Sydney. Prices are ${env.PRICE_USDC} USDC by x402${card} or ${env.PRICE_AUD} AUD by PayID. Upload a PDF, create an order, then check its status with get_order_status.`;
}

function registerTools(server: McpServer, env: Env, proxy: Proxy) {
  server.registerTool(
    "get_offer",
    {
      title: "Get print offer",
      description: "Get current poster sizes, prices, and ordering options.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () =>
      routeResult(
        await proxy("/print", {
          method: "GET",
          headers: { Accept: "application/json" },
        }),
      ),
  );

  server.registerTool(
    "upload_poster",
    {
      title: "Upload poster PDF",
      description: `Upload a base64-encoded PDF (maximum ${MCP_MAX_UPLOAD_BYTES} bytes). For larger files, use PUT ${env.ORIGIN}/print/upload directly or pass an HTTPS pdf URL to order_poster.`,
      inputSchema: z.object({ pdf_base64: z.string() }),
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ pdf_base64 }) => {
      const encoded = pdf_base64.replace(/\s/g, "");
      if (encoded.length > Math.ceil(MCP_MAX_UPLOAD_BYTES / 3) * 4) {
        return toolResult(
          { error: "pdf_too_large", message: `decoded PDF must be at most ${MCP_MAX_UPLOAD_BYTES} bytes` },
          true,
        );
      }

      let binary: string;
      try {
        binary = atob(encoded);
      } catch {
        return toolResult({ error: "invalid_field", message: "pdf_base64 must be valid base64" }, true);
      }
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      if (bytes.byteLength > MCP_MAX_UPLOAD_BYTES) {
        return toolResult(
          { error: "pdf_too_large", message: `decoded PDF must be at most ${MCP_MAX_UPLOAD_BYTES} bytes` },
          true,
        );
      }

      return routeResult(
        await proxy("/print/upload", {
          method: "PUT",
          headers: {
            "Content-Type": "application/pdf",
            "Content-Length": String(bytes.byteLength),
          },
          body: bytes,
        }),
      );
    },
  );

  const orderSchema = z.object({
    name: z.string().optional(),
    contact: z.string().optional(),
    pdf: z.string().optional(),
    upload: z.string().optional(),
    track: z.string().optional(),
    size: z.string().optional(),
    orientation: z.string().optional(),
    pickup_date: z.string().optional(),
    promo_code: z.string().optional(),
    notes: z.string().optional(),
    payment: z.enum(["x402", "card", "payid"]).default("x402"),
    payment_signature: z.string().optional(),
  });

  server.registerTool(
    "order_poster",
    {
      title: "Order a poster",
      description: "Create a poster order using x402, Stripe Checkout, or PayID.",
      inputSchema: orderSchema,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ payment, payment_signature, ...order }, extra) => {
      if (payment === "card" || payment === "payid") {
        const path = payment === "card" ? "/print/checkout" : "/print/payid";
        return routeResult(
          await proxy(path, {
            method: "POST",
            headers: jsonHeaders(),
            body: JSON.stringify(order),
          }),
        );
      }

      const headers = new Headers(jsonHeaders());
      if (payment_signature) {
        headers.set("PAYMENT-SIGNATURE", payment_signature);
      } else {
        const paymentPayload = (extra._meta as Record<string, unknown> | undefined)?.["x402/payment"];
        if (isObject(paymentPayload)) {
          try {
            headers.set(
              "PAYMENT-SIGNATURE",
              encodePaymentSignatureHeader(
                paymentPayload as Parameters<typeof encodePaymentSignatureHeader>[0],
              ),
            );
          } catch {
            return toolResult(
              { error: "invalid_payment", message: '_meta["x402/payment"] must be a valid x402 PaymentPayload' },
              true,
            );
          }
        }
      }

      const response = await proxy("/print", {
        method: "POST",
        headers,
        body: JSON.stringify(order),
      });
      const value = await responseObject(response);

      if (response.status === 402) {
        if (isObject(value.invalid)) {
          return toolResult(value.invalid, true);
        }
        const encoded = response.headers.get("payment-required");
        if (encoded) {
          try {
            const paymentRequired = decodePaymentRequiredHeader(encoded) as JsonObject;
            const hint =
              'Sign the payment request and call order_poster again with the same arguments and either _meta["x402/payment"] or payment_signature.';
            return toolResult(
              paymentRequired,
              true,
              `${JSON.stringify(paymentRequired)}\n\n${hint}`,
            );
          } catch {
            return toolResult({ error: "invalid_payment_required", message: "could not decode PAYMENT-REQUIRED" }, true);
          }
        }
      }

      if (!response.ok) return toolResult(value, true);

      const encodedResponse = response.headers.get("payment-response");
      const meta = encodedResponse
        ? { "x402/payment-response": decodePaymentResponseHeader(encodedResponse) }
        : undefined;
      return toolResult(value, false, JSON.stringify(value), meta);
    },
  );

  server.registerTool(
    "get_order_status",
    {
      title: "Get order status",
      description: "Get public status for an order without personal details or its passphrase.",
      inputSchema: z.object({ id: z.string() }),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ id }) =>
      routeResult(
        await proxy(`/print/${encodeURIComponent(id)}`, {
          method: "GET",
          headers: { Accept: "application/json" },
        }),
      ),
  );
}

export async function handleMcpRequest(request: Request, env: Env, proxy: Proxy): Promise<Response> {
  const server = new McpServer(
    { name: "wetware-print", version: "1.0.0" },
    { instructions: instructions(env) },
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: MCP_MAX_BODY_BYTES,
  });
  registerTools(server, env, proxy);
  await server.connect(transport);
  return transport.handleRequest(request);
}
