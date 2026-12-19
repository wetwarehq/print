import { isEmail, toHtml } from "./email";
import type { Order } from "./orders";
import { renderPreview } from "./preview";
import { safeFetchPublicHttps, uploadKey } from "./validate";

// Discord rejects files over 10 MiB on unboosted servers; Email Sending caps a message at 25 MiB after base64.
export const DISCORD_FILE_BYTES = 10 * 1024 * 1024;
export const EMAIL_FILE_BYTES = 18 * 1024 * 1024;

export type PosterFile = { name: string; bytes: Uint8Array; preview?: Uint8Array | null };

async function withPreview(file: PosterFile, id: string): Promise<PosterFile> {
  try {
    file.preview = await renderPreview(file.bytes);
  } catch (err) {
    console.error("poster preview failed", id, err instanceof Error ? err.message : String(err));
  }
  return file;
}

async function readCapped(body: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

export async function posterFile(env: Env, o: Order, max = EMAIL_FILE_BYTES): Promise<PosterFile | null> {
  const name = `${o.id}.pdf`;
  try {
    if ("upload" in o.poster) {
      const obj = await env.POSTERS.get(uploadKey(o.poster.upload));
      if (!obj) return null;
      if (obj.size > max) {
        await obj.body.cancel();
        return null;
      }
      return withPreview({ name, bytes: new Uint8Array(await obj.arrayBuffer()) }, o.id);
    }
    const res = await safeFetchPublicHttps(o.poster.url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok || !res.body || Number(res.headers.get("content-length") ?? 0) > max) {
      await res.body?.cancel();
      return null;
    }
    const bytes = await readCapped(res.body, max);
    return bytes && withPreview({ name, bytes }, o.id);
  } catch (err) {
    console.error("poster fetch for alert failed", o.id, err instanceof Error ? err.message : String(err));
    return null;
  }
}

// Post as the Discord bot; fall back to the channel webhook if the bot can't reach the channel.
export async function postDiscord(env: Env, content: string, file?: PosterFile | null): Promise<void> {
  const payload = { content: content.slice(0, 2000), allowed_mentions: { parse: [] as string[] } };
  const body = () => {
    const files: { name: string; bytes: Uint8Array; type: string }[] = [];
    if (file?.preview) files.push({ name: file.name.replace(/\.pdf$/, ".png"), bytes: file.preview, type: "image/png" });
    if (file && file.bytes.byteLength <= DISCORD_FILE_BYTES) files.push({ name: file.name, bytes: file.bytes, type: "application/pdf" });
    if (!files.length) return JSON.stringify(payload);
    const form = new FormData();
    form.append("payload_json", JSON.stringify({ ...payload, attachments: files.map((f, id) => ({ id, filename: f.name })) }));
    files.forEach((f, i) => form.append(`files[${i}]`, new Blob([f.bytes], { type: f.type }), f.name));
    return form;
  };
  const json = typeof body() === "string" ? { "Content-Type": "application/json" } : undefined;
  if (env.DISCORD_BOT_TOKEN && env.DISCORD_CHANNEL_ID) {
    const res = await fetch(`https://discord.com/api/v10/channels/${env.DISCORD_CHANNEL_ID}/messages`, {
      method: "POST",
      headers: { ...json, Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      body: body(),
    });
    if (res.ok) return;
    console.error("discord bot post failed, using webhook", res.status, await res.text());
  }
  if (!env.DISCORD_WEBHOOK_URL) return;
  const res = await fetch(env.DISCORD_WEBHOOK_URL, { method: "POST", headers: json, body: body() });
  if (!res.ok) console.error("discord webhook post failed", res.status, await res.text());
}

export async function emailOperator(env: Env, o: Order, content: string, file?: PosterFile | null): Promise<void> {
  const to = env.OPERATOR_EMAIL;
  if (!env.EMAIL || !env.EMAIL_FROM || !to || !isEmail(to)) return;
  const text = content.replace(/\*\*/g, "") + (file ? "" : "\n\nThe PDF is too large to attach; use the poster link above.");
  try {
    await env.EMAIL.send({
      to,
      from: { email: env.EMAIL_FROM, name: "print 🦋" },
      subject: `print 🦋 · ${o.status === "paid" ? "Print" : "New order, awaiting payment"}: ${o.id} (${o.size} ${o.orientation})`,
      text,
      html: toHtml(text) + (file?.preview ? `<p><img src="cid:preview" alt="Poster preview" style="max-width:100%;border:1px solid #a2a9b1"></p>` : ""),
      attachments: file
        ? [
            { content: file.bytes, filename: file.name, type: "application/pdf", disposition: "attachment" as const },
            ...(file.preview
              ? [{ content: file.preview, filename: file.name.replace(/\.pdf$/, ".png"), type: "image/png", disposition: "inline" as const, contentId: "preview" }]
              : []),
          ]
        : undefined,
    });
  } catch (err) {
    const code = err instanceof Error && "code" in err ? (err as { code: unknown }).code : undefined;
    console.error("operator email failed", o.id, code, err instanceof Error ? err.message : String(err));
  }
}
