import { DurableObject } from "cloudflare:workers";
import type { Status } from "./config";

export interface Order {
  id: string;
  status: Status;
  created: string;
  updated: string;
  name: string;
  contact: string;
  size: string;
  orientation: string;
  track: string;
  paper: string;
  pickup_date: string | null;
  notes: string | null;
  poster: { upload: string } | { url: string };
  payment: {
    method: "x402" | "payid" | "stripe";
    amount: string;
    currency: string;
    network?: string;
    transaction?: string;
    payer?: string;
    promo?: string;
    checkout_url?: string;
  };
  pickup_note: string | null;
  passphrase?: string;
}

export class Orders extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS orders (
          id TEXT PRIMARY KEY,
          status TEXT NOT NULL,
          created TEXT NOT NULL,
          tx TEXT UNIQUE,
          data TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS orders_status ON orders (status, created);
        CREATE TABLE IF NOT EXISTS promos (
          hash TEXT PRIMARY KEY,
          label TEXT NOT NULL,
          price TEXT NOT NULL,
          created TEXT NOT NULL,
          used_by TEXT,
          used_at TEXT,
          stripe_id TEXT
        );
      `);
      const promoColumns = this.ctx.storage.sql.exec<{ name: string }>("PRAGMA table_info(promos)").toArray();
      if (!promoColumns.some((column) => column.name === "stripe_id")) {
        this.ctx.storage.sql.exec("ALTER TABLE promos ADD COLUMN stripe_id TEXT");
      }
    });
  }

  addPromos(rows: { hash: string; label: string; price: string }[]): void {
    const created = new Date().toISOString();
    for (const row of rows) {
      this.ctx.storage.sql.exec(
        "INSERT INTO promos (hash, label, price, created, used_by, used_at) VALUES (?, ?, ?, ?, NULL, NULL)",
        row.hash,
        row.label,
        row.price,
        created,
      );
    }
  }

  promo(hash: string): { label: string; price: string; used_by: string | null; stripe_id: string | null } | null {
    const row = this.ctx.storage.sql
      .exec<{ label: string; price: string; used_by: string | null; stripe_id: string | null }>(
        "SELECT label, price, used_by, stripe_id FROM promos WHERE hash = ?",
        hash,
      )
      .toArray()[0];
    return row ?? null;
  }

  linkPromo(hash: string, stripeId: string): boolean {
    return this.ctx.storage.sql.exec(
      "UPDATE promos SET stripe_id = ? WHERE hash = ?",
      stripeId,
      hash,
    ).rowsWritten > 0;
  }

  redeemPromo(hash: string, orderId: string): boolean {
    const cursor = this.ctx.storage.sql.exec(
      "UPDATE promos SET used_by = ?, used_at = ? WHERE hash = ? AND used_by IS NULL",
      orderId,
      new Date().toISOString(),
      hash,
    );
    return cursor.rowsWritten > 0;
  }

  releasePromo(orderId: string): boolean {
    return this.ctx.storage.sql.exec(
      "UPDATE promos SET used_by = NULL, used_at = NULL WHERE used_by = ?",
      orderId,
    ).rowsWritten > 0;
  }

  listPromos(): {
    label: string;
    price: string;
    created: string;
    used_by: string | null;
    used_at: string | null;
    card: boolean;
    state: "unused" | "held" | "used";
  }[] {
    const rows = this.ctx.storage.sql
      .exec<{
        label: string;
        price: string;
        created: string;
        used_by: string | null;
        used_at: string | null;
        stripe_id: string | null;
        order_status: string | null;
      }>(
        `SELECT p.label, p.price, p.created, p.used_by, p.used_at, p.stripe_id, o.status AS order_status
         FROM promos p LEFT JOIN orders o ON o.id = p.used_by
         ORDER BY p.created DESC, p.label`,
      )
      .toArray();
    return rows.map(({ stripe_id, order_status, ...promo }) => ({
      ...promo,
      card: stripe_id !== null,
      state: promo.used_by === null ? "unused" : order_status === "awaiting_payment" ? "held" : "used",
    }));
  }

  create(order: Order): boolean {
    const cursor = this.ctx.storage.sql.exec(
      "INSERT INTO orders (id, status, created, tx, data) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
      order.id,
      order.status,
      order.created,
      order.payment.transaction ?? null,
      JSON.stringify(order),
    );
    return cursor.rowsWritten > 0;
  }

  get(id: string): Order | null {
    const row = this.ctx.storage.sql
      .exec<{ data: string }>("SELECT data FROM orders WHERE id = ?", id)
      .toArray()[0];
    return row ? (JSON.parse(row.data) as Order) : null;
  }

  list(status?: string, limit = 200): Order[] {
    const rows = status
      ? this.ctx.storage.sql.exec<{ data: string }>(
          "SELECT data FROM orders WHERE status = ? ORDER BY created DESC LIMIT ?",
          status,
          limit,
        )
      : this.ctx.storage.sql.exec<{ data: string }>(
          "SELECT data FROM orders ORDER BY created DESC LIMIT ?",
          limit,
        );
    return rows.toArray().map((r) => JSON.parse(r.data) as Order);
  }

  update(id: string, from: Status, patch: Partial<Order>): Order | null {
    const current = this.get(id);
    if (!current || current.status !== from) return null;
    const next: Order = { ...current, ...patch, id, updated: new Date().toISOString() };
    this.ctx.storage.sql.exec(
      "UPDATE orders SET status = ?, data = ? WHERE id = ?",
      next.status,
      JSON.stringify(next),
      id,
    );
    return next;
  }
}
