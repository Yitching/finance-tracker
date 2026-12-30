import { useCallback, useEffect, useRef, useState } from "react";
import { readCopy, writeCopy, type LedgerCopy } from "./ledgerCache";
import { failureKind, isOffline, must, OfflineError, serverMessage, within } from "./net";
import { dropEntry, putEntry, readOutbox, type ItemEntry, type OutboxEntry, type TextEntry } from "./outbox";
import { allowRenewal, supabase } from "./supabase";
import type { Answer } from "./question";
import type { Expense, ExpensePatch, PendingExpense, Remembered } from "./types";

const HISTORY_DAYS = 62;
const PAGE = 1000;

const toExpense = (e: Expense) => ({
  ...e,
  amount: Number(e.amount),
  original_amount: e.original_amount == null ? null : Number(e.original_amount),
});
/** Everyday spending only: trips are kept apart from the month (see lib/trips.ts). */
const everyday = (e: Expense) => !e.trip_id;
const toPending = (e: PendingExpense) => ({ ...e, amount: e.amount === null ? null : Number(e.amount) });

type Row = { id: string; spent_at: string };
const newestFirst = (a: Row, b: Row) => new Date(b.spent_at).getTime() - new Date(a.spent_at).getTime();
/** Put rows into a list, replacing any already there. */
const merge = <T extends Row>(list: T[], rows: T[]) => {
  const ids = new Set(rows.map((r) => r.id));
  return [...rows, ...list.filter((e) => !ids.has(e.id))].sort(newestFirst);
};

/** Ids go in the address, which has a length limit: "Keep all" on a long statement needs several. */
const batches = (ids: string[]) =>
  Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100));

type Query = {
  range: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown; count: number | null }>;
};
/**
 * Every row of a query. The server returns at most 1,000 at a time without saying it stopped,
 * which would quietly leave the rest out of your totals.
 */
async function allRows<T extends { id: string }>(query: () => Query): Promise<T[]> {
  const rows = new Map<string, T>();
  let from = 0;
  for (;;) {
    const { data, error, count } = await query().range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data ?? []) as T[];
    for (const r of page) rows.set(r.id, r);
    from += page.length;
    if (!page.length || (count === null ? page.length < PAGE : from >= count)) return [...rows.values()];
  }
}

const confirmed = () =>
  supabase
    .from("expenses")
    .select("*", { count: "exact" })
    .eq("status", "confirmed")
    .order("spent_at", { ascending: false })
    .order("id");

/** What sending an entry did. `missingPrice`: items it couldn't price. */
export type Sent = { entry: OutboxEntry; saved: Expense[]; missingPrice: string[] };
/** Why the ledger isn't up to date: no connection, or the server didn't answer properly. */
export type LedgerProblem = "offline" | "error" | null;

type NewItem = Pick<ItemEntry, "item" | "amount" | "category" | "source" | "spentAt" | "trip" | "card">;

/** `onSent` hears about entries that were waiting and have now gone through. */
export function useLedger(userId: string, onSent: (sent: Sent[]) => void) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [pending, setPending] = useState<PendingExpense[]>([]);
  const [memory, setMemory] = useState<Remembered[]>([]);
  // Every split expense, trips and older ones included, for "Owed to you".
  const [splits, setSplits] = useState<Expense[]>([]);
  // When the numbers on screen were loaded (ms). null = nothing to show, so no total can be trusted.
  const [asOf, setAsOf] = useState<number | null>(null);
  const [since, setSince] = useState<string | null>(null);
  // Loaded from the server since the app opened, not from the copy on this phone.
  const [fresh, setFresh] = useState(false);
  const [problem, setProblem] = useState<LedgerProblem>(null);
  const loading = asOf === null && !problem;

  // The lists as they are now, to put back what a failed save changed.
  const now = useRef({ expenses, pending, splits });
  useEffect(() => {
    now.current = { expenses, pending, splits };
  }, [expenses, pending, splits]);

  const newest = useRef(0);
  const shown = useRef(false);
  /** Reload from the server. False when it couldn't: the last copy stays up, marked as old. */
  const refresh = useCallback(async (): Promise<boolean> => {
    const mine = ++newest.current;
    const fail = (kind: LedgerProblem) => {
      if (mine !== newest.current) return;
      const copy = shown.current ? null : readCopy<LedgerCopy>(userId);
      if (copy) {
        shown.current = true;
        setExpenses(copy.expenses);
        setPending(copy.pending);
        setMemory(copy.memory);
        setSplits(copy.splits ?? []);
        setSince(copy.since);
        setAsOf(copy.asOf);
      }
      setProblem(kind);
    };
    if (isOffline()) {
      fail("offline");
      return false;
    }
    allowRenewal();
    const from = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString();
    const load = async () => {
      const [exp, pend, mem, split] = await Promise.all([
        allRows<Expense>(() => confirmed().gte("spent_at", from)),
        allRows<PendingExpense>(() =>
          supabase
            .from("expenses")
            .select("*", { count: "exact" })
            .eq("status", "pending")
            .order("spent_at", { ascending: false })
            .order("id"),
        ),
        supabase.from("price_memory").select("*").order("use_count", { ascending: false }).limit(200),
        // Not worth failing the whole reload for: the list you have stays.
        allRows<Expense>(() => confirmed().not("split", "is", null)).catch(() => null),
      ]);
      if (mine !== newest.current) return; // a newer reload has taken over
      shown.current = true;
      setExpenses(exp.map(toExpense).filter(everyday));
      setPending(pend.map(toPending));
      if (mem.data) setMemory(mem.data.map((m) => ({ ...m, last_amount: Number(m.last_amount) })));
      if (split) setSplits(split.map(toExpense));
      setSince(from);
      setAsOf(Date.now());
      setFresh(true);
      setProblem(null);
    };
    try {
      // Past 10 seconds the old copy shows. If the answer still comes, it replaces it.
      await within(load(), 10_000);
      return true;
    } catch (e) {
      fail(failureKind(e) === "offline" ? "offline" : "error");
      return false;
    }
  }, [userId]);

  // Keep the copy on this phone in step with what's on screen.
  useEffect(() => {
    if (fresh && asOf !== null && since) writeCopy(userId, { asOf, since, expenses, pending, memory, splits } satisfies LedgerCopy);
  }, [userId, fresh, asOf, since, expenses, pending, memory, splits]);

  // ── Logging ────────────────────────────────────────────────────────────────
  const sending = useRef(new Set<string>());
  const [waiting, setWaiting] = useState<OutboxEntry[]>([]);
  // Entries this phone wouldn't store (private mode): held until the app closes.
  const unstored = useRef<OutboxEntry[]>([]);
  const listWaiting = useCallback(() => {
    const stored = readOutbox(userId);
    const all = [...stored, ...unstored.current.filter((e) => !stored.some((s) => s.id === e.id))];
    return all.filter((e) => !sending.current.has(e.id));
  }, [userId]);
  const showWaiting = useCallback(() => setWaiting(listWaiting()), [listWaiting]);
  const keep = useCallback(
    (entry: OutboxEntry) => {
      unstored.current = unstored.current.filter((e) => e.id !== entry.id);
      if (!putEntry(userId, entry)) unstored.current.push(entry);
    },
    [userId],
  );
  const discard = useCallback(
    (id: string) => {
      unstored.current = unstored.current.filter((e) => e.id !== id);
      dropEntry(userId, id);
      showWaiting();
    },
    [userId, showWaiting],
  );

  /** Undo for `discard`. */
  const requeue = useCallback(
    (entry: OutboxEntry) => {
      keep(entry);
      showWaiting();
    },
    [keep, showWaiting],
  );

  const sendText = useCallback(async (entry: TextEntry): Promise<Sent> => {
    const { data, error } = await within(
      supabase.functions.invoke<{ saved: Expense[]; missingPrice: string[] }>("parse-expense", {
        // `key` makes a repeat safe; `loggedAt` keeps "yesterday" right when it's sent late.
        body: { text: entry.text, spentAt: entry.spentAt, key: entry.id, loggedAt: entry.at },
      }),
      25_000,
    );
    if (error) throw error;
    let saved = (data?.saved ?? []).map(toExpense);
    // The card and the trip go on separately, so a trip deleted meanwhile can't lose the card.
    for (const patch of [entry.card && { card: entry.card }, entry.trip && { trip_id: entry.trip }]) {
      if (!patch || !saved.length) continue;
      try {
        await must(supabase.from("expenses").update(patch).in("id", saved.map((r) => r.id)));
        saved = saved.map((r) => ({ ...r, ...patch }));
      } catch (e) {
        // Refused (e.g. the trip is gone): the expense stands without it. Anything else: try again.
        if (failureKind(e) !== "rejected") throw e;
      }
    }
    return { entry, saved, missingPrice: data?.missingPrice ?? [] };
  }, []);

  const sendItem = useCallback(async (entry: ItemEntry): Promise<Sent> => {
    const { id, item, amount, category, source } = entry;
    const row = { id, item, amount, category, source, spent_at: entry.spentAt ?? entry.at, ...(entry.card ? { card: entry.card } : {}) };
    const insert = async (extra: { trip_id?: string }) =>
      within(supabase.from("expenses").insert({ ...row, ...extra }).select().single(), 15_000);
    let { data, error } = await insert(entry.trip ? { trip_id: entry.trip } : {});
    if (error?.code === "23503" && entry.trip) ({ data, error } = await insert({})); // trip deleted meanwhile
    if (error?.code === "23505") {
      // An earlier try did get through; only its answer was lost.
      data = await must(supabase.from("expenses").select("*").eq("id", id).maybeSingle());
      return { entry, saved: data ? [toExpense(data as Expense)] : [], missingPrice: [] };
    }
    if (error) throw error;
    // Only teaches the price for next time, so it can't fail the expense.
    void supabase.rpc("remember_item", { p_name: item, p_amount: amount, p_category: category }).then(() => {});
    return { entry, saved: [toExpense(data as Expense)], missingPrice: [] };
  }, []);

  /** Send one entry. It leaves the outbox only once the server has it. */
  const send = useCallback(
    async (entry: OutboxEntry): Promise<Sent> => {
      sending.current.add(entry.id);
      showWaiting();
      try {
        if (isOffline()) throw new OfflineError();
        const sent = entry.kind === "text" ? await sendText(entry) : await sendItem(entry);
        discard(entry.id);
        const mine = sent.saved.filter(everyday);
        if (mine.length) setExpenses((prev) => merge(prev, mine));
        return sent;
      } finally {
        sending.current.delete(entry.id);
        showWaiting();
      }
    },
    [sendText, sendItem, discard, showWaiting],
  );

  /**
   * Log something. null = it's kept on this phone and will be sent later. Throws only when the
   * server refused it for good, with a message to show.
   */
  const log = useCallback(
    async (entry: OutboxEntry): Promise<Sent | null> => {
      keep(entry);
      try {
        const sent = await send(entry);
        await refresh();
        return sent;
      } catch (e) {
        if (failureKind(e) !== "rejected") return null;
        const why = (await serverMessage(e)) ?? "Couldn't save that";
        discard(entry.id);
        throw new Error(why, { cause: e });
      }
    },
    [keep, send, refresh, discard],
  );

  const stamp = () => ({ id: crypto.randomUUID(), at: new Date().toISOString() });
  /** Free text → AI → saved rows. `spentAt` (ISO) puts them all on a day you picked. */
  const addText = useCallback(
    (text: string, spentAt?: string, trip?: string | null, card?: string | null) =>
      log({ ...stamp(), kind: "text", text, spentAt, trip, card }),
    [log],
  );
  /** Direct insert, no AI. Used by quick chips and "how much was X?" prompts. */
  const addDirect = useCallback((entry: NewItem) => log({ ...stamp(), kind: "item", ...entry }), [log]);

  const heard = useRef(onSent);
  useEffect(() => {
    heard.current = onSent;
  }, [onSent]);

  const flushing = useRef(false);
  /** Send what's waiting. `force` also retries entries that had given up. True = nothing left. */
  const flush = useCallback(
    async (force = false): Promise<boolean> => {
      const todo = listWaiting().filter((e) => force || !e.problem);
      if (flushing.current || !todo.length || isOffline()) return !listWaiting().length;
      flushing.current = true;
      const done: Sent[] = [];
      try {
        for (const entry of todo) {
          try {
            const sent = await send(entry);
            if (sent.saved.length || sent.missingPrice.length) done.push(sent);
            else keep({ ...entry, problem: "No purchase found in this" });
          } catch (e) {
            const kind = failureKind(e);
            if (kind === "offline") break; // still no connection: the rest would fail too
            const tries = (force ? 0 : (entry.tries ?? 0)) + 1;
            const problem =
              kind === "rejected" ? ((await serverMessage(e)) ?? "Couldn't be saved") : tries >= 3 ? "Couldn't be added" : undefined;
            keep({ ...entry, tries, problem });
          }
        }
      } finally {
        flushing.current = false;
        showWaiting();
      }
      if (done.length) {
        await refresh();
        heard.current(done);
      }
      return !listWaiting().length;
    },
    [listWaiting, send, keep, showWaiting, refresh],
  );

  // Load and send on open, on return to the app (captured charges arrive in the background), and
  // when the connection comes back.
  useEffect(() => {
    const sync = () => {
      void refresh();
      void flush();
    };
    const onShow = () => {
      if (document.visibilityState === "visible") sync();
    };
    const onLost = () => setProblem("offline");
    showWaiting();
    sync();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("online", sync);
    window.addEventListener("offline", onLost);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", onLost);
    };
  }, [refresh, flush, showWaiting]);

  // A weak signal never fires "online": while something is stuck, look again every 20 seconds,
  // and as soon as the sign-in has been renewed.
  const stuck = problem !== null || waiting.some((e) => !e.problem);
  useEffect(() => {
    if (!stuck) return;
    const t = window.setInterval(() => {
      if (document.visibilityState !== "visible" || isOffline()) return;
      if (problem) void refresh();
      void flush();
    }, 20_000);
    const { data } = supabase.auth.onAuthStateChange((event) => {
      // Not inside the callback: the library waits for it before letting requests through.
      if (event === "TOKEN_REFRESHED") window.setTimeout(() => void refresh().then(() => flush()), 0);
    });
    return () => {
      window.clearInterval(t);
      data.subscription.unsubscribe();
    };
  }, [stuck, problem, refresh, flush]);

  /** A question about your spending → an answer worked out from confirmed expenses. Saves nothing. */
  const ask = useCallback(async (text: string) => {
    if (isOffline()) throw new OfflineError();
    const { data, error } = await within(supabase.functions.invoke<Answer>("ask-ledger", { body: { text } }), 25_000);
    if (error || !data) throw error ?? new Error("No answer");
    return data;
  }, []);

  /** Receipt photo (base64 JPEG) → AI → pending rows in the Inbox. */
  const addReceipt = useCallback(
    async (image: string) => {
      if (isOffline()) throw new OfflineError();
      const { data, error } = await supabase.functions.invoke<{
        saved: Expense[];
        store: string | null;
        notReceipt?: boolean;
      }>("parse-receipt", { body: { image, mediaType: "image/jpeg" } });
      if (error) throw error;
      await refresh();
      return data ?? { saved: [], store: null };
    },
    [refresh],
  );

  /** PDF bank statement -> historical pending rows in the Inbox. */
  const addStatement = useCallback(
    async (pdf: string) => {
      if (isOffline()) throw new OfflineError();
      const { data, error } = await supabase.functions.invoke<{
        saved: Expense[];
        parsed: number;
        inserted: number;
        skipped: number;
      }>("parse-statement", { body: { pdf } });
      if (error) throw error;
      await refresh();
      return data ?? { saved: [], parsed: 0, inserted: 0, skipped: 0 };
    },
    [refresh],
  );

  /** Explicit history query used by Spending and CSV export; home keeps its fast 62-day query. */
  const getConfirmedRange = useCallback(async (from?: string, to?: string, includeTrips = false) => {
    if (isOffline()) throw new OfflineError();
    const rows = await allRows<Expense>(() => {
      let query = confirmed();
      if (from) query = query.gte("spent_at", from);
      if (to) query = query.lt("spent_at", to);
      return query;
    });
    const all = rows.map(toExpense);
    return includeTrips ? all : all.filter(everyday);
  }, []);

  /** Every confirmed expense in one trip, newest first. Offline: the last copy, if there is one. */
  const getTripExpenses = useCallback(
    async (tripId: string) => {
      try {
        if (isOffline()) throw new OfflineError();
        const rows = (await within(allRows<Expense>(() => confirmed().eq("trip_id", tripId)), 15_000)).map(toExpense);
        writeCopy(userId, rows, `trip-${tripId}`);
        return rows;
      } catch (e) {
        const copy = readCopy<Expense[]>(userId, `trip-${tripId}`);
        if (!copy) throw e;
        setProblem((p) => p ?? (failureKind(e) === "offline" ? "offline" : "error"));
        return copy;
      }
    },
    [userId],
  );

  // ── Changing what's saved ──────────────────────────────────────────────────
  // Each of these shows the change at once, puts it back and throws if saving fails.

  /** Put several expenses under a trip, on a card, or both. */
  const tag = useCallback(
    async (ids: string[], patch: Pick<ExpensePatch, "trip_id" | "card">) => {
      for (const some of batches(ids)) await must(supabase.from("expenses").update(patch).in("id", some));
      if (ids.length) await refresh();
    },
    [refresh],
  );

  const remove = useCallback(
    async (ids: string[]) => {
      const before = {
        expenses: now.current.expenses.filter((e) => ids.includes(e.id)),
        pending: now.current.pending.filter((e) => ids.includes(e.id)),
      };
      setExpenses((prev) => prev.filter((e) => !ids.includes(e.id)));
      setPending((prev) => prev.filter((e) => !ids.includes(e.id)));
      try {
        for (const some of batches(ids)) await must(supabase.from("expenses").delete().in("id", some));
      } catch (e) {
        setExpenses((prev) => merge<Expense>(prev, before.expenses));
        setPending((prev) => merge(prev, before.pending));
        void refresh(); // part of it may have gone through
        throw e;
      }
      await refresh();
    },
    [refresh],
  );

  const restore = useCallback(
    async (rows: PendingExpense[]) => {
      const { error } = await within(
        supabase.from("expenses").insert(
          rows.map(({ id, item, amount, category, spent_at, source, status, raw_input, merchant, note, card, split, recurring_id, recurring_on, trip_id, original_amount, original_currency, external_id, statement_fingerprint }) => ({
            id,
            item,
            amount,
            category,
            spent_at,
            source,
            status,
            raw_input,
            merchant,
            note,
            // Only when set, so undo still works before the card migration is pushed.
            ...(card ? { card } : {}),
            ...(split ? { split } : {}),
            ...(recurring_id ? { recurring_id, recurring_on } : {}),
            ...(trip_id ? { trip_id } : {}),
            ...(original_currency ? { original_amount, original_currency } : {}),
            // Without these, nook's edits no longer reach it and a repeat alert adds it twice.
            ...(external_id ? { external_id } : {}),
            ...(statement_fingerprint ? { statement_fingerprint } : {}),
          })),
        ),
        15_000,
      );
      if (error && error.code !== "23505") throw error; // 23505: it's already back
      await refresh();
    },
    [refresh],
  );

  /** Inbox: toss a charge. It stays in Recently tossed for 30 days. */
  const toss = useCallback(
    async (id: string) => {
      const before = now.current.pending.filter((e) => e.id === id);
      setPending((prev) => prev.filter((e) => e.id !== id));
      try {
        await must(supabase.rpc("toss_expense", { p_id: id }));
      } catch (e) {
        setPending((prev) => merge(prev, before));
        void refresh(); // it may have gone through
        throw e;
      }
      await refresh();
    },
    [refresh],
  );

  /** Back to the Inbox from Recently tossed. */
  const putBack = useCallback(
    async (id: string) => {
      await must(supabase.rpc("put_back_expense", { p_id: id }));
      await refresh();
    },
    [refresh],
  );

  const update = useCallback(
    async (id: string, patch: ExpensePatch) => {
      const old = [...now.current.expenses, ...now.current.pending].find((e) => e.id === id);
      const apply = (p: Partial<PendingExpense>) => {
        const change = <T extends PendingExpense>(prev: T[]) => prev.map((e) => (e.id === id ? { ...e, ...p } : e));
        setExpenses(change);
        setPending(change);
      };
      apply(patch);
      let row: Expense | null;
      try {
        row = (await must(supabase.from("expenses").update(patch).eq("id", id).select().maybeSingle())) as Expense | null;
        if (!row) throw new Error("That expense no longer exists");
      } catch (e) {
        if (old) apply(Object.fromEntries(Object.keys(patch).map((k) => [k, old[k as keyof ExpensePatch]])));
        void refresh();
        throw e;
      }
      // Renaming a captured charge teaches its merchant: "GRAB*A-6XYZ" → Grab / Transport from now on.
      // The edit itself is saved by now, so a failure here isn't worth an error.
      if (row.merchant && (patch.item || patch.category)) {
        await within(
          supabase.rpc("remember_merchant", { p_merchant: row.merchant, p_name: row.item, p_category: row.category }),
          15_000,
        ).catch(() => {});
      }
      await refresh(); // re-sorts, moves it in or out of a trip, renames that merchant's other charges
    },
    [refresh],
  );

  /**
   * Inbox: keep captured charges ("confirmed"), or put them back ("pending") for Undo.
   * `amount` fills in a charge that arrived without one, in the same update.
   */
  const setStatus = useCallback(
    async (ids: string[], status: Expense["status"], amount?: number) => {
      const before = now.current.pending.filter((e) => ids.includes(e.id));
      if (status === "confirmed") setPending((prev) => prev.filter((e) => !ids.includes(e.id)));
      try {
        const patch = amount === undefined ? { status } : { status, amount };
        for (const some of batches(ids)) await must(supabase.from("expenses").update(patch).in("id", some));
      } catch (e) {
        if (status === "confirmed") setPending((prev) => merge(prev, before));
        void refresh();
        throw e;
      }
      await refresh();
    },
    [refresh],
  );

  /** Who has paid you back: save new splits, with your share to match, on several expenses. */
  const saveSplits = useCallback(
    async (rows: Expense[]) => {
      const before = now.current.splits.filter((e) => rows.some((r) => r.id === e.id));
      const show = (changed: Expense[]) => {
        const change = (prev: Expense[]) => prev.map((e) => changed.find((r) => r.id === e.id) ?? e);
        setExpenses(change);
        setSplits(change);
      };
      show(rows);
      try {
        for (const { id, amount, split } of rows) {
          const row = await must(supabase.from("expenses").update({ amount, split }).eq("id", id).select("id").maybeSingle());
          if (!row) throw new Error("That expense no longer exists");
        }
      } catch (e) {
        show(before);
        void refresh(); // some of them may have gone through
        throw e;
      }
      await refresh();
    },
    [refresh],
  );

  return {
    expenses,
    splits,
    saveSplits,
    pending,
    memory,
    loading,
    fresh,
    problem,
    asOf,
    since,
    waiting,
    flush,
    discard,
    requeue,
    addText,
    ask,
    addReceipt,
    addStatement,
    getConfirmedRange,
    getTripExpenses,
    tag,
    addDirect,
    remove,
    restore,
    toss,
    putBack,
    update,
    setStatus,
    refresh,
  };
}
