export const MONITOR_USER_AGENT = "wetware-print-monitor/1.0 (+https://getwetware.xyz/print)";
const TIMEOUT_MS = 20_000;

export function monitorFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has("User-Agent")) headers.set("User-Agent", MONITOR_USER_AGENT);
  return fetch(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
}
