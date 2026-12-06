import { describe, expect, it } from "vitest";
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
