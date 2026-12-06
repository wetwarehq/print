export type OrderSummary = {
  id: string;
  status: string;
  created: string;
  size: string;
  orientation: string;
  track: string;
  name: string;
  payment: { method: string; amount: string | number; currency: string };
};
export type Seen = Record<string, string>;

// Diff the admin order list against what the last run saw; first run only records a baseline.
export function orderChanges(prev: Seen | null, orders: OrderSummary[]): { seen: Seen; lines: string[] } {
  const seen: Seen = Object.fromEntries(orders.map((o) => [o.id, o.status]));
  if (!prev) return { seen, lines: [] };
  const lines: string[] = [];
  for (const o of [...orders].sort((a, b) => a.created.localeCompare(b.created))) {
    const was = prev[o.id];
    if (!was) {
      lines.push(
        `🆕 ${o.id} (${o.status}): ${o.size} ${o.orientation}, ${o.track}, ${o.name}, ${o.payment.amount} ${o.payment.currency} via ${o.payment.method}`,
      );
    } else if (was !== o.status) {
      lines.push(`🔄 ${o.id}: ${was} → ${o.status}`);
    }
  }
  return { seen, lines };
}

export const OPEN = ["awaiting_payment", "paid", "printing", "ready"] as const;

export function heartbeatMessage(lines: string[], orders: OrderSummary[]): string | null {
  if (lines.length === 0) return null;
  const open = OPEN.map((s) => [s, orders.filter((o) => o.status === s).length] as const).filter(([, n]) => n > 0);
  const tally = open.length ? open.map(([s, n]) => `${n} ${s}`).join(", ") : "none";
  return `**print orders**\n${lines.join("\n")}\nOpen: ${tally}`;
}
