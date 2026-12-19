import { afterEach, describe, expect, it, vi } from "vitest";
import { MONITOR_USER_AGENT, monitorFetch } from "../monitor/src/http";
import { heartbeatMessage, orderChanges, type OrderSummary } from "../monitor/src/orders";
import { nextState } from "../monitor/src/state";

const r = (name: string, ok: boolean) => ({ name, ok, detail: ok ? "ok" : `${name} broke`, ms: 1 });
const empty = { pending: [], alerted: [] };

describe("monitor state", () => {
  it("alerts only after two consecutive failures, then on recovery", () => {
    const t0 = "2026-12-06T00:00:00.000Z";
    const t1 = "2026-12-06T00:05:00.000Z";
    const t2 = "2026-12-06T00:20:00.000Z";

    const first = nextState(empty, [r("offer", false), r("bot.txt", true)], t0);
    expect(first.message).toBeNull();

    const second = nextState(first.state, [r("offer", false), r("bot.txt", true)], t1);
    expect(second.message).toContain("offer: offer broke");
    expect(second.state.since).toBe(t1);

    const still = nextState(second.state, [r("offer", false), r("bot.txt", true)], t1);
    expect(still.message).toBeNull();

    const back = nextState(still.state, [r("offer", true), r("bot.txt", true)], t2);
    expect(back.message).toContain("recovered after ~15 min");
    expect(back.state).toEqual({ pending: [], alerted: [], since: undefined });
  });

  it("ignores a single blip", () => {
    const a = nextState(empty, [r("facilitator", false)], "2026-12-06T00:00:00.000Z");
    const b = nextState(a.state, [r("facilitator", true)], "2026-12-06T00:05:00.000Z");
    expect(a.message).toBeNull();
    expect(b.message).toBeNull();
  });
});

const order = (id: string, status: string, created: string): OrderSummary => ({
  id, status, created, size: "A0", orientation: "landscape", track: "main", name: "Ada",
  payment: { method: "payid", amount: 75, currency: "AUD" },
});

describe("order heartbeat", () => {
  it("baselines silently, then reports new orders and status changes", () => {
    const a = order("a", "awaiting_payment", "2026-12-07T00:00:00Z");
    const first = orderChanges(null, [a]);
    expect(first.lines).toEqual([]);
    expect(heartbeatMessage(first.lines, [a])).toBeNull();

    const quiet = orderChanges(first.seen, [a]);
    expect(quiet.lines).toEqual([]);

    const b = order("b", "paid", "2026-12-07T01:00:00Z");
    const paidA = { ...a, status: "paid" };
    const next = orderChanges(quiet.seen, [b, paidA]);
    expect(next.lines).toEqual([
      "🔄 a: awaiting_payment → paid",
      "🆕 b (paid): A0 landscape, main, Ada, 75 AUD via payid",
    ]);
    expect(heartbeatMessage(next.lines, [b, paidA])).toContain("Open: 2 paid");
    expect(next.seen).toEqual({ a: "paid", b: "paid" });
  });
});

describe("monitor user agent", () => {
  afterEach(() => vi.restoreAllMocks());

  it("tags synthetic probes with MONITOR_USER_AGENT while preserving caller headers", async () => {
    const seen: Headers[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      seen.push(new Headers(init?.headers));
      return new Response("ok", { status: 200 });
    });

    await monitorFetch("https://getwetware.xyz/print");
    await monitorFetch("https://getwetware.xyz/print/admin/orders", {
      headers: { Authorization: "Bearer secret" },
    });
    await monitorFetch("https://getwetware.xyz/bot.txt", {
      headers: { "User-Agent": "custom/1.0" },
    });

    expect(seen).toHaveLength(3);
    expect(seen[0]?.get("user-agent")).toBe(MONITOR_USER_AGENT);
    expect(seen[1]?.get("user-agent")).toBe(MONITOR_USER_AGENT);
    expect(seen[1]?.get("authorization")).toBe("Bearer secret");
    expect(seen[2]?.get("user-agent")).toBe("custom/1.0");
  });
});
