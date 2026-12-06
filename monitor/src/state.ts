export type Result = { name: string; ok: boolean; detail: string; ms: number };
export type State = { pending: string[]; alerted: string[]; since?: string };

// A check must fail twice in a row (5+ minutes) before it alerts, so one slow request doesn't page anyone.
export function nextState(prev: State, results: Result[], now: string): { state: State; message: string | null } {
  const failing = results.filter((r) => !r.ok).map((r) => r.name);
  const alerted = failing.filter((n) => prev.pending.includes(n));
  const state: State = { pending: failing, alerted, since: prev.since };
  const key = (s: string[]) => [...s].sort().join(",");
  if (key(alerted) === key(prev.alerted)) return { state, message: null };

  if (alerted.length === 0) {
    const mins = prev.since ? Math.round((Date.parse(now) - Date.parse(prev.since)) / 60_000) : null;
    state.since = undefined;
    return { state, message: `✅ getwetware.xyz/print recovered${mins === null ? "" : ` after ~${mins} min`}.` };
  }
  if (prev.alerted.length === 0) state.since = now;
  const lines = results.filter((r) => alerted.includes(r.name)).map((r) => `• ${r.name}: ${r.detail}`);
  return { state, message: `🔴 getwetware.xyz/print check failing:\n${lines.join("\n")}` };
}
