/**
 * Expenses you've logged that the server hasn't confirmed yet. Each is written here before it's
 * sent and removed once it's saved, so a dropped connection or a closed app can't lose one.
 * `id` travels with every attempt, so sending twice never logs twice.
 */
type Base = {
  id: string;
  /** When you logged it (ISO): "yesterday" and the time of day are read from here, not from when it's sent. */
  at: string;
  /** The day you picked, as ISO midday; absent = `at`. */
  spentAt?: string;
  /** The trip that was on. */
  trip?: string | null;
  /** The card you'd picked (its id, or "none" for cash or PayNow); absent = not said. */
  card?: string | null;
  tries?: number;
  /** Set when sending it again by itself won't help. */
  problem?: string;
};
export type TextEntry = Base & { kind: "text"; text: string };
export type ItemEntry = Base & { kind: "item"; item: string; amount: number; category: string; source: string };
export type OutboxEntry = TextEntry | ItemEntry;

const keyFor = (userId: string) => `outbox:${userId}`;

export function readOutbox(userId: string): OutboxEntry[] {
  try {
    const list = JSON.parse(localStorage.getItem(keyFor(userId)) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((e) => e && typeof e.id === "string" && typeof e.at === "string") : [];
  } catch {
    return [];
  }
}

/** Always changes a fresh copy, so two open tabs don't drop each other's entries. False = not stored. */
function change(userId: string, fn: (list: OutboxEntry[]) => OutboxEntry[]): boolean {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(fn(readOutbox(userId))));
    return true;
  } catch {
    return false; // private mode or full storage
  }
}

export const putEntry = (userId: string, entry: OutboxEntry) =>
  change(userId, (list) =>
    list.some((e) => e.id === entry.id) ? list.map((e) => (e.id === entry.id ? entry : e)) : [...list, entry],
  );

export const dropEntry = (userId: string, id: string) => change(userId, (list) => list.filter((e) => e.id !== id));

export const entryLabel = (e: OutboxEntry) => (e.kind === "text" ? e.text : `${e.item} $${e.amount.toFixed(2)}`);
