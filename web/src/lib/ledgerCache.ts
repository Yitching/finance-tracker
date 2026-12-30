import type { Expense, PendingExpense, Remembered } from "./types";

/** The last ledger that loaded, kept on this phone so the app still opens without a connection. */
export type LedgerCopy = {
  /** When it loaded (ms), and how far back it goes (ISO). */
  asOf: number;
  since: string;
  expenses: Expense[];
  pending: PendingExpense[];
  memory: Remembered[];
  /** Missing from copies saved before splitting existed. */
  splits?: Expense[];
};

const PREFIX = "ledger:";
const keyFor = (userId: string, part = "home") => `${PREFIX}${userId}:${part}`;

export function readCopy<T = LedgerCopy>(userId: string, part?: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(keyFor(userId, part)) ?? "null") as T | null;
  } catch {
    return null;
  }
}

export function writeCopy(userId: string, value: unknown, part?: string) {
  try {
    localStorage.setItem(keyFor(userId, part), JSON.stringify(value));
  } catch {
    // Too big or private mode: only means there's nothing to show offline.
  }
}

/** On sign-out. Unsent expenses are kept: they're yours, and send when you sign back in. */
export function forgetCopies() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  } catch {
    // Storage blocked: nothing was kept.
  }
}
