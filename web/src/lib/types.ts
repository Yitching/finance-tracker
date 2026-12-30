export const CATEGORIES = [
  "Food",
  "Transport",
  "Groceries",
  "Shopping",
  "Bills",
  "Entertainment",
  "Health",
  "Others",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_EMOJI: Record<string, string> = {
  Food: "🍜",
  Transport: "🚕",
  Groceries: "🛒",
  Shopping: "🛍️",
  Bills: "🧾",
  Entertainment: "🎬",
  Health: "💊",
  Others: "📦",
};

/** Someone's part of an expense you paid for. "lost" = you won't get it back. */
export type Owes = { who: string; amount: number; state: "open" | "paid" | "lost" };

export type Expense = {
  id: string;
  item: string;
  /** Your own share when it's split (see lib/splits.ts); otherwise what was charged. */
  amount: number;
  category: string;
  spent_at: string;
  source: string;
  status: "confirmed" | "pending";
  raw_input: string | null;
  /** Raw merchant text from a bank alert, e.g. "GRAB*A-6XYZ". Only on captured charges. */
  merchant: string | null;
  /** Your own note on it, e.g. "paid for Mei and hubby too". */
  note: string | null;
  /** Which of your cards paid, picked by hand (a card id from Settings → Cards). */
  card?: string | null;
  /** Who owes you part of it. */
  split?: Owes[] | null;
  /** Added by a recurring expense: which one, and for which due date. */
  recurring_id?: string | null;
  recurring_on?: string | null;
  /** The trip this belongs to; null = everyday spending (counts towards the month). */
  trip_id?: string | null;
  /** What a foreign charge said before conversion, e.g. 1200 JPY. `amount` is always SGD. */
  original_amount?: number | null;
  original_currency?: string | null;
  /** Where it came from, so an app that sent it can still find it (and it isn't added twice). */
  external_id?: string | null;
  statement_fingerprint?: string | null;
  created_at: string;
};

/**
 * A captured charge waiting in the Inbox. Some alerts (often PayNow) don't say
 * how much, so amount stays null until you fill it in.
 */
export type PendingExpense = Omit<Expense, "amount"> & { amount: number | null };

/** What you can change on an expense by editing it. */
export type ExpensePatch = Partial<Pick<Expense, "item" | "amount" | "category" | "spent_at" | "note" | "card" | "trip_id" | "split">>;

export type MerchantRule = {
  merchant_key: string;
  example: string | null;
  display_name: string;
  category: string;
};

export type Remembered = {
  item_key: string;
  display_name: string;
  last_amount: number;
  category: string;
  use_count: number;
  hour_counts: number[];
  last_used_at: string;
};
