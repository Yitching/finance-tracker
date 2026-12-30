// What the nook endpoint does with each request, apart from the database itself.
// Nothing here is Deno-only, so it can be tested with Node (see nookSync.test.ts).

export type Row = { id: string; item: string; merchant: string | null; amount: number | null; spent_at: string; tossed?: boolean };

export type NewRow = {
  item: string;
  merchant: string;
  amount: number;
  category: string;
  source: "nook" | "nook_bill";
  spent_at: string;
  external_id: string;
};

/** The signed-in person's expenses. */
export type Store = {
  /** Looks in Recently tossed too, so one that's put back is up to date. */
  find(externalId: string): Promise<Row | null>;
  /** False if it was already there. */
  insert(row: NewRow): Promise<boolean>;
  update(row: Row, patch: Partial<Row>): Promise<void>;
  remove(row: Row): Promise<void>;
  /** The name and category you gave this before, if you changed one. */
  remembered(title: string): Promise<{ display_name: string; category: string } | null>;
};

export type Result = { status: number; body: Record<string, unknown> };

/** "YYYY-MM-DD" in Singapore time. */
export function sgtDay(iso: string | number): string {
  return new Date(new Date(iso).getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

/** nook only knows the day. Today means now; any other day is its midday in Singapore. */
export function spentAt(day: string, now: number): string {
  return day === sgtDay(now) ? new Date(now).toISOString() : new Date(`${day}T12:00:00+08:00`).toISOString();
}

export function guessCategory(title: string, bill: boolean): string {
  if (bill) return "Bills";
  if (/grocer|supermarket|market|fairprice|ntuc|cold storage|sheng siong|giant/i.test(title)) return "Groceries";
  if (/dinner|lunch|breakfast|supper|takeaway|take-away|restaurant|food|kopi|coffee/i.test(title)) return "Food";
  if (/\b(grab|taxi|petrol|parking|bus|mrt)\b/i.test(title)) return "Transport";
  return "Others";
}

type Owes = { amount: number; state: string };
/** What was charged: your share (`amount`) plus what others owe or have paid back. */
export const charged = (amount: number, split: Owes[] | null) =>
  Math.round((amount + others(split)) * 100) / 100;
/** The charge changed on something you split: others still owe the same. A split bigger than the charge is dropped. */
export function shareOf(full: number, split: Owes[] | null): { amount: number; split?: null } {
  const left = Math.round((full - others(split)) * 100) / 100;
  return left >= 0 ? { amount: left } : { amount: full, split: null };
}
const others = (split: Owes[] | null) => (split ?? []).reduce((s, o) => s + (o.state === "lost" ? 0 : o.amount), 0);

const bad = (error: string): Result => ({ status: 400, body: { error } });

function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/**
 * { action: "check" }                  is the code still good?
 * { action: "create", id, title, amount_cents, paid_on, bill }   a new payment, for the Inbox
 * { action: "update", ... }            the same payment, edited. Never brings back one you tossed.
 * { action: "delete", id }             it's gone from nook
 */
export async function handle(body: unknown, store: Store, now = Date.now()): Promise<Result> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (b.action === "check") return { status: 200, body: { ok: true } };

  if (typeof b.id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(b.id)) return bad("Bad id");
  const externalId = `nook:${b.id}`;
  const existing = await store.find(externalId);

  if (b.action === "delete") {
    if (existing) await store.remove(existing);
    return { status: 200, body: { ok: true } };
  }
  if (b.action !== "create" && b.action !== "update") return bad("Unknown action");

  const title = typeof b.title === "string" ? b.title.trim().slice(0, 80) : "";
  const cents = b.amount_cents;
  if (!title) return bad("Bad title");
  if (typeof cents !== "number" || !Number.isInteger(cents) || cents < 1 || cents > 100_000_000) return bad("Bad amount");
  if (!isDay(b.paid_on)) return bad("Bad date");
  const amount = cents / 100;

  if (existing) {
    const patch: Partial<Row> = {};
    if (existing.amount === null || Math.round(existing.amount * 100) !== cents) patch.amount = amount;
    if (sgtDay(existing.spent_at) !== b.paid_on) patch.spent_at = spentAt(b.paid_on, now);
    if (existing.merchant !== title) {
      patch.merchant = title;
      // Keep a name you gave it yourself.
      if (existing.item === existing.merchant) patch.item = title;
    }
    if (Object.keys(patch).length) await store.update(existing, patch);
    return { status: 200, body: { ok: true } };
  }
  if (b.action === "update") return { status: 200, body: { ok: true, gone: true } };

  const bill = b.bill === true;
  const known = await store.remembered(title);
  await store.insert({
    item: known?.display_name ?? title,
    merchant: title,
    amount,
    category: known?.category ?? guessCategory(title, bill),
    source: bill ? "nook_bill" : "nook",
    spent_at: spentAt(b.paid_on, now),
    external_id: externalId,
  });
  return { status: 200, body: { ok: true } };
}
