import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { savedUserId, supabase } from "./lib/supabase";
import { useLedger, type Sent } from "./lib/useLedger";
import { forgetCopies } from "./lib/ledgerCache";
import { failureKind, isOffline, serverMessage, whyFailed } from "./lib/net";
import { keepSettingsSynced } from "./lib/saveSetting";
import { entryLabel, type OutboxEntry } from "./lib/outbox";
import { LoadNotice, WaitingList } from "./components/SyncNotice";
import { findDuplicates } from "./lib/duplicates";
import { shrinkPhoto } from "./lib/image";
import { dateValue, dayLabel, money, moneyWhole, onDay, startOfDay, startOfWeek } from "./lib/money";
import { type Expense, type Owes, type ExpensePatch, type PendingExpense, type Remembered } from "./lib/types";
import { Login } from "./components/Login";
import { QuickAdd } from "./components/QuickAdd";
import { PeriodSummary } from "./components/Summary";
import { OwedBanner, OwedScreen } from "./components/OwedScreen";
import { SplitSheet } from "./components/SplitSheet";
import { fullAmount, othersPart, peopleIn, payPart, settle, SplitContext, totalOf, withSplit, type Debt } from "./lib/splits";
import { RecentList } from "./components/RecentList";
import { AskPrice } from "./components/AskPrice";
import { Inbox, InboxBanner } from "./components/Inbox";
import { AnswerCard } from "./components/AnswerCard";
import { looksLikeQuestion, type Answer } from "./lib/question";
import { Settings, type SettingsGroup } from "./components/Settings";
import { Insights } from "./components/Insights";
import { periodContaining, periodFor, periodTitle, shiftPeriod, type Period } from "./lib/period";
import { budgetFor, useDailyTargets, useRecoveryPlans, type RecoveryPlan } from "./lib/recovery";
import { DEFAULT_BUDGET, useMonthlyBudget, usePeriodEnds, useStatementDay } from "./lib/settings";
import { StatementOut } from "./components/StatementOut";
import { feedback } from "./lib/feedback";
import { AddCategoryContext, existingCategory, newCategory, useCustomCategories } from "./lib/customCategories";
import { type PaletteColour, useCategoryColours } from "./lib/categoryStyle";
import { usePots } from "./lib/pots";
import { safeToSpend } from "./lib/safeToSpend";
import { BudgetCard } from "./components/BudgetCard";
import { BudgetSetup } from "./components/BudgetSetup";
import { PotsCard } from "./components/PotsCard";
import { MonthlyBudget, PotRows } from "./components/MonthlyBudget";
import { ScreenHeader } from "./components/ScreenHeader";
import { amountIn, BUDGET_ID, potsFor, usePotChanges } from "./lib/pots";
import { SafeToSpend } from "./components/SafeToSpend";
import { PaceChart } from "./components/PaceChart";
import { SpendingCalendar } from "./components/SpendingCalendar";
import { NO_FILTERS, SpendingFilters, type Filters } from "./components/SpendingFilters";
import { BillsRadar } from "./components/BillsRadar";
import { findRecurring, nameKey, type RecurringCandidate } from "./lib/recurring";
import { asBill, BANK_SOURCES, CadenceContext, describeCadence, linkExpenses, matchingOccurrences, nextDue, RepeatContext, useRecurringExpenses, type Cadence } from "./lib/recurringExpenses";
import { billChecker, billsOutlook, committedUntil, useBillPrefs } from "./lib/bills";
import { CardsContext, useCardSettings, usePayCard } from "./lib/cards";
import { CardRewards } from "./components/CardRewards";
import { InsightTeaser } from "./components/InsightTeaser";
import { TripsScreen } from "./components/TripsScreen";
import { AppTop, type Tab } from "./components/AppTabs";
import { Icon } from "./components/Icons";
import { activeTrip, tripStats, TripsContext, useTrips } from "./lib/trips";
import { DEFAULT_LAYOUT, moveSection, sectionLabel, toggleSection, useHomeLayout, type HomeLayout, type HomeSectionId } from "./lib/homeLayout";

export default function App() {
  // From this phone's saved sign-in, so the app opens at once, with or without a connection.
  const [userId, setUserId] = useState(savedUserId);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") forgetCopies();
      // No session can just mean it couldn't be renewed offline. You're signed out once the saved one is gone.
      setUserId(session?.user.id ?? savedUserId());
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return userId ? <Home key={userId} userId={userId} /> : <Login />;
}

type Toast = { text: string; undo?: () => void; retry?: () => void; split?: () => void };
/** "How much was X?", with the day and trip X was logged for. */
type Ask = { item: string; day: string | null; trip?: string | null; card?: string | null };
type View = "home" | "spending" | "insights" | "inbox" | "settings" | "cards" | "trips" | "budget" | "owed";

/** Unanswered price questions survive closing the app, or the item would be lost. */
function useAskQueue(userId: string) {
  const key = `ask-price:${userId}`;
  const [queue, setQueue] = useState<Ask[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
      return Array.isArray(saved) ? saved.filter((a) => typeof a?.item === "string") : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(queue));
    } catch {
      // Private mode: they last until the app closes.
    }
  }, [key, queue]);
  return [queue, setQueue] as const;
}

function Home({ userId }: { userId: string }) {
  const {
    expenses,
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
    splits,
    saveSplits,
  } = useLedger(userId, handleSent);
  useEffect(() => keepSettingsSynced(userId), [userId]);
  const [view, setView] = useState<View>("home");
  const [busy, setBusy] = useState(false);
  // The expense being split.
  const [splitting, setSplitting] = useState<Expense | null>(null);
  // Text put back in the box to fix: an entry that found nothing, or one you tapped in the waiting list.
  const [draft, setDraft] = useState<{ text: string; n: number } | null>(null);
  // Quick add, opened from the + button on tabs other than Home (where it's always there).
  const [adding, setAdding] = useState(false);
  // The answer to the last question typed into the text box ("how much on grab?").
  const [answer, setAnswer] = useState<{ question: string; answer: Answer } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [askQueue, setAskQueue] = useAskQueue(userId);
  // The day new entries go on ("YYYY-MM-DD"); null = today. Stays until you clear it, for backfilling.
  const [day, setDay] = useState<string | null>(null);
  const [statementDay, setStatementDay] = useStatementDay();
  const [periodEnds, setPeriodEnds] = usePeriodEnds();
  // The budget before any month's changes; `budgetSet` gives a month's own.
  const [ownBudget, accountUnset, setOwnBudget] = useMonthlyBudget();
  const baseBudget = ownBudget ?? DEFAULT_BUDGET;
  const [pots, setPots, addToPot] = usePots();
  // Month-by-month amounts, for pots and the whole budget: a change for one month, or from a month onwards.
  const [potChanges, setPotChanges] = usePotChanges();
  // Nothing chosen yet: ask, rather than show a number you never picked.
  const noBudget = accountUnset && !potChanges.some((c) => c.pot === BUDGET_ID);
  const budgetSet = (key: string) => amountIn(BUDGET_ID, baseBudget, key, potChanges).amount;
  // The month the budget screen opens on; null = the one you're in now.
  const [budgetAt, setBudgetAt] = useState<{ month: string | null; pot: string | null }>({ month: null, pot: null });
  function openBudget(month: string | null = null, pot: string | null = null) {
    setBudgetAt({ month, pot });
    open("budget");
  }
  const [cardSettings, setCardSettings] = useCardSettings();
  const [payCard, setPayCard] = usePayCard(cardSettings.cards);
  const [categoryColours, setCategoryColours] = useCategoryColours();
  const [customCategories, setCustomCategories] = useCustomCategories();
  /** "+ New category" in any picker: the name to use, which may be one you already have. */
  function addCategory(name: string, emoji: string, colour: PaletteColour) {
    const have = existingCategory(name);
    if (have) return have;
    const made = newCategory(name, emoji, colour);
    setCustomCategories([...customCategories, made]).catch(() =>
      showToast({ text: "Saved on this phone, but couldn't sync your category" }),
    );
    return made.name;
  }
  const recurringApi = useRecurringExpenses(userId);
  // Trips: travel spending kept out of the month. While one is on, quick add logs into it
  // (the ✈️ switch above the input turns that off for a home bill).
  const tripsApi = useTrips(userId);
  const currentTrip = useMemo(() => activeTrip(tripsApi.trips), [tripsApi.trips]);
  const [tripOn, setTripOn] = useState(true);
  const logTrip = currentTrip && tripOn ? currentTrip : null;
  const [openTripId, setOpenTripId] = useState<string | null>(null);
  // null = not loaded, so its spending isn't known (which is not the same as $0).
  const [currentTripExpenses, setCurrentTripExpenses] = useState<Expense[] | null>(null);
  useEffect(() => {
    if (!currentTrip) return;
    let alive = true;
    void getTripExpenses(currentTrip.id)
      .then((rows) => alive && setCurrentTripExpenses(rows))
      .catch(() => alive && setCurrentTripExpenses(null));
    return () => {
      alive = false;
    };
  }, [currentTrip, getTripExpenses, expenses]);
  const [homeLayout, setHomeLayout] = useHomeLayout();
  // Arranging Home in place: each section gets ▲ ▼ and Hide / Show, on the real screen.
  const [arranging, setArranging] = useState(false);
  const [lastMoved, setLastMoved] = useState<HomeSectionId | null>(null);
  const sectionEls = useRef<Partial<Record<HomeSectionId, HTMLDivElement | null>>>({});
  // Keep the section you just moved in view, so you see where it landed.
  useEffect(() => {
    if (lastMoved) sectionEls.current[lastMoved]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [homeLayout, lastMoved]);
  const cadenceById = useMemo(
    () => Object.fromEntries(recurringApi.rules.map((r) => [r.id, r.cadence])),
    [recurringApi.rules],
  );
  // The Spending screen's period ("YYYY-MM"); null = the one you're in now.
  const [periodKey, setPeriodKey] = useState<string | null>(null);
  const period = useMemo(
    () => (periodKey ? periodFor(periodKey, statementDay, periodEnds) : periodContaining(statementDay, periodEnds)),
    [periodKey, statementDay, periodEnds],
  );
  const previous = useMemo(
    () => shiftPeriod(period.key, -1, statementDay, periodEnds),
    [period, statementDay, periodEnds],
  );
  const isCurrent = period.key === periodContaining(statementDay, periodEnds).key;
  // Covers this period and the one before, for the comparison.
  const [historyExpenses, setHistoryExpenses] = useState<Expense[]>([]);
  // Which period those rows are for, and whether the last try failed.
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [historyTry, setHistoryTry] = useState(0);
  const [insightExpenses, setInsightExpenses] = useState<Expense[]>([]);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  // Spending shows one of these at a time; search and export open from the title row.
  const [spendingView, setSpendingView] = useState<"list" | "calendar" | "breakdown">("list");
  const [spendingPanel, setSpendingPanel] = useState<"search" | "export" | null>(null);
  /** Open or close a panel. Closing search clears it, so nothing stays filtered out of sight. */
  function toggleSpendingPanel(panel: "search" | "export") {
    setFilters(NO_FILTERS);
    setSpendingPanel((p) => (p === panel ? null : panel));
  }
  // Settings opens on its list of groups, or straight at one setting when a screen links to it.
  const [settingsAt, setSettingsAt] = useState<{ group: SettingsGroup | null; fold: string | null }>({ group: null, fold: null });
  const toastTimer = useRef<number | undefined>(undefined);

  // Each screen gets a history entry, so Android's back gesture returns home instead of closing the app.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      setSplitting(null);
      setAdding(false);
      setAnswer(null);
      const state = e.state as { view?: View; group?: SettingsGroup; fold?: string } | null;
      setSettingsAt({ group: state?.group ?? null, fold: state?.fold ?? null });
      setView(state?.view ?? "home");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function open(v: View) {
    setSplitting(null);
    setAdding(false);
    setAnswer(null);
    window.history.pushState({ view: v }, "");
    setSettingsAt({ group: null, fold: null });
    setView(v);
    window.scrollTo({ top: 0 });
  }
  function openSettings(group: SettingsGroup, fold: string | null = null) {
    open("settings");
    window.history.replaceState({ view: "settings", group, fold }, "");
    setSettingsAt({ group, fold });
  }
  const goHome = () => window.history.back();

  const TAB_VIEWS: Tab[] = ["home", "spending", "insights", "trips", "cards"];
  const isTab = (v: View): v is Tab => (TAB_VIEWS as View[]).includes(v);
  function switchTab(tab: Tab) {
    if (tab === "trips") setOpenTripId(null);
    window.scrollTo({ top: 0 });
    setAdding(false);
    setAnswer(null);
    if (tab === view) return;
    if (tab === "home") return goHome();
    if (view === "home") return open(tab);
    window.history.replaceState({ view: tab }, "");
    setView(tab);
  }

  function showToast(t: Toast) {
    window.clearTimeout(toastTimer.current);
    setToast(t);
    toastTimer.current = window.setTimeout(() => setToast(null), t.retry ? 9000 : 5000);
  }

  /** Save something, then say so. If it fails, say what's still true and offer to try again. */
  function attempt(save: () => Promise<void>, ifNot: string, then?: () => void) {
    void save().then(then, (e: unknown) => {
      feedback("error");
      showToast({ text: `${whyFailed(e)} ${ifNot}`, retry: () => attempt(save, ifNot, then) });
    });
  }

  useEffect(() => {
    if (view !== "spending") return;
    // Local-time boundaries: an expense at 2am SGT on the 1st belongs to the 1st.
    let alive = true; // a slow answer for a period you've left mustn't replace this one
    setHistoryFailed(false);
    const done = (rows: Expense[]) => {
      setHistoryExpenses(rows);
      setHistoryFor(period.key);
    };
    getConfirmedRange(previous.from.toISOString(), period.to.toISOString())
      .then((rows) => alive && done(rows))
      .catch(() => {
        if (!alive) return;
        // Recent months are also in Home's copy; the notice at the top says how old that is.
        if (since && previous.from.getTime() >= new Date(since).getTime()) {
          done(expenses.filter((e) => new Date(e.spent_at) >= previous.from && new Date(e.spent_at) < period.to));
        } else setHistoryFailed(true);
      });
    return () => {
      alive = false;
    };
    // `expenses` is a dependency so edits and new entries show up here too.
  }, [view, period, previous, getConfirmedRange, expenses, since, historyTry]);
  const historyReady = historyFor === period.key;

  // A year of history: Insights, and the Bills radar that also feeds Home and the calendar.
  // Loads once at start, then again whenever Insights opens.
  const yearLoaded = useRef(false);
  useEffect(() => {
    if (view !== "insights" && yearLoaded.current) return;
    yearLoaded.current = true;
    setInsightsLoading(true);
    const from = new Date(Date.now() - 370 * 86_400_000).toISOString();
    void getConfirmedRange(from).then(setInsightExpenses).catch(() => {
      yearLoaded.current = false; // try again when the ledger next loads
      setInsightExpenses((old) => (old.length ? old : expenses));
    }).finally(() => setInsightsLoading(false));
  }, [view, getConfirmedRange, expenses]);

  const periodExpenses = useMemo(
    () =>
      historyExpenses.filter((e) => {
        const t = new Date(e.spent_at).getTime();
        return t >= period.from.getTime() && t < period.to.getTime();
      }),
    [historyExpenses, period],
  );

  const periodTotal = useMemo(() => periodExpenses.reduce((s, e) => s + e.amount, 0), [periodExpenses]);

  // Home's hero: the period you're in now, from the fast 62-day query.
  const homePeriod = useMemo(() => periodContaining(statementDay, periodEnds), [statementDay, periodEnds]);
  const homeNext = useMemo(() => shiftPeriod(homePeriod.key, 1, statementDay, periodEnds), [homePeriod, statementDay, periodEnds]);

  // Recovery plans: an over-budget period paid back by lowering the next 1–3 budgets.
  const [recoveryPlans, setRecoveryPlans] = useRecoveryPlans();
  const [dailyTargets, setDailyTargets] = useDailyTargets();
  const totalIn = (p: Period) => {
    const from = p.from.getTime();
    const to = p.to.getTime();
    return expenses.reduce((sum, e) => {
      const t = new Date(e.spent_at).getTime();
      return t >= from && t < to ? sum + e.amount : sum;
    }, 0);
  };
  /** How far over a plan's period went (or is going, while it's still running). */
  const overspendOf = (plan: RecoveryPlan): number => {
    const p = periodFor(plan.period, statementDay, periodEnds);
    // Only earlier plans can lower that period's budget, so this can't loop back to `plan`.
    const { budget: b } = budgetFor(plan.period, budgetSet(plan.period), recoveryPlans, overspendOf);
    return Math.max(0, Math.round((totalIn(p) - b) * 100) / 100);
  };
  const homeBudget = budgetFor(homePeriod.key, budgetSet(homePeriod.key), recoveryPlans, overspendOf);
  const homePlan = recoveryPlans.find((p) => p.period === homePeriod.key) ?? null;
  const homeOverspend = Math.max(0, totalIn(homePeriod) - homeBudget.budget);
  // Next period's budget without this period's own plan, to preview each choice.
  const nextBudget = budgetFor(homeNext.key, budgetSet(homeNext.key), recoveryPlans, overspendOf).budget;
  const nextBase = budgetFor(homeNext.key, budgetSet(homeNext.key), recoveryPlans.filter((p) => p.period !== homePeriod.key), overspendOf).budget;
  const recovery = {
    off: homeBudget.off,
    plan: homePlan ? { months: homePlan.months, perMonth: homeOverspend / homePlan.months } : null,
    options: ([1, 2, 3] as const).map((months) => ({
      months,
      perMonth: homeOverspend / months,
      budgetAfter: Math.max(0, nextBase - homeOverspend / months),
    })),
    nextLabel: periodTitle(homeNext, statementDay),
    onStart: (months: 1 | 2 | 3) => {
      const next = [...recoveryPlans.filter((p) => p.period !== homePeriod.key), { period: homePeriod.key, months, amount: null, created_at: new Date().toISOString() }];
      feedback("fresh");
      setRecoveryPlans(next).catch(() => showToast({ text: "Saved on this phone, but couldn't sync your plan" }));
    },
    onCancel: () => {
      setRecoveryPlans(recoveryPlans.filter((p) => p.period !== homePeriod.key)).catch(() => {});
    },
  };

  // Once a plan's period has ended, fix its final overspend (or drop it if it ended under budget).
  useEffect(() => {
    // Only from freshly loaded numbers: an empty list would look like no overspend and drop the plan.
    if (!fresh) return;
    const ended = recoveryPlans.filter((p) => p.amount === null && p.period < homePeriod.key);
    if (!ended.length) return;
    const next = recoveryPlans
      .map((p) => (ended.includes(p) ? { ...p, amount: overspendOf(p) } : p))
      .filter((p) => p.amount === null || p.amount > 0);
    void setRecoveryPlans(next).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recompute when plans, periods or the ledger change
  }, [fresh, recoveryPlans, homePeriod, expenses]);

  // "Statement's out": end the current period today; the next one starts now.
  async function endPeriodEarly() {
    const before = periodEnds;
    const ended = homePeriod;
    try {
      await setPeriodEnds({ ...before, [ended.key]: dateValue() });
    } catch (e) {
      feedback("error");
      showToast({ text: `${whyFailed(e)} The new budget wasn't started.` });
      return;
    }
    setPeriodKey(null);
    feedback("fresh");
    showToast({
      text: `New budget started · ${periodTitle(homeNext, statementDay)}`,
      undo: () => void setPeriodEnds(before).catch(() => showToast({ text: "Couldn't undo that" })),
    });
  }
  // Recurring charges from the year of history, with the live 62-day window on top so a bill
  // you just confirmed (or deleted) counts straight away.
  const billPrefs = useBillPrefs();
  const recurring = useMemo(() => {
    const windowStart = expenses.length ? Math.min(...expenses.map((e) => new Date(e.spent_at).getTime())) : Infinity;
    const older = insightExpenses.filter((e) => new Date(e.spent_at).getTime() < windowStart);
    const detected = findRecurring([...older, ...expenses]);
    // Recurring expenses you set up are exact; drop the guesses that are the same thing.
    const yours = recurringApi.rules.map(asBill).filter((b): b is RecurringCandidate => b !== null);
    const yourNames = new Set(recurringApi.rules.map((r) => nameKey(r.item)));
    return [...yours, ...detected.filter((d) => !yourNames.has(d.key))];
  }, [insightExpenses, expenses, recurringApi.rules]);
  const hiddenBills = useMemo(
    () => recurring.filter((b) => billPrefs.prefs.hidden.includes(b.key)),
    [recurring, billPrefs.prefs.hidden],
  );
  const outlook = useMemo(
    () => billsOutlook(recurring.filter((b) => !billPrefs.prefs.hidden.includes(b.key))),
    [recurring, billPrefs.prefs.hidden],
  );
  const committed = useMemo(() => committedUntil(outlook.upcoming, homePeriod.to), [outlook, homePeriod]);
  const isBill = useMemo(
    () =>
      billChecker(
        recurring.filter((b) => !billPrefs.prefs.hidden.includes(b.key)),
        new Set(recurringApi.rules.filter((r) => r.in_daily).map((r) => r.id)),
      ),
    [recurring, recurringApi.rules, billPrefs.prefs.hidden],
  );
  // Today's share and where the month is heading: worked out once, shown on Home, Spending and Insights.
  const safe = useMemo(
    () => safeToSpend(expenses, homePeriod, homeBudget.budget, committed, isBill),
    [expenses, homePeriod, homeBudget.budget, committed, isBill],
  );
  const budgetSetup = (
    <BudgetSetup
      onSave={(amount) => {
        feedback("target");
        setOwnBudget(amount).then(
          () => showToast({ text: `Budget set to ${moneyWhole(amount)} a month` }),
          () => showToast({ text: "Saved on this phone, but couldn't sync your budget" }),
        );
      }}
    />
  );
  // Bills on future days of the Spending calendar.
  const billsDue = useMemo(
    () => outlook.upcoming.map((d) => ({ date: d.date, name: d.bill.name, amount: d.amount })),
    [outlook],
  );

  const homeExpenses = useMemo(() => {
    const from = homePeriod.from.getTime();
    const to = homePeriod.to.getTime();
    return expenses.filter((e) => {
      const t = new Date(e.spent_at).getTime();
      return t >= from && t < to;
    });
  }, [expenses, homePeriod]);

  const homePots = useMemo(() => potsFor(pots, homePeriod.key, potChanges), [pots, homePeriod, potChanges]);
  const shortMonth = (key: string) => {
    const [y, m] = key.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString("en-SG", { month: "short" });
  };
  /** Spending by category in a list of expenses. */
  const byCategory = (rows: Expense[]) => {
    const out: Record<string, number> = {};
    for (const e of rows) out[e.category] = (out[e.category] ?? 0) + e.amount;
    return out;
  };

  // Spending pots: what each category has used in the period you're in now.
  const homeSpentByCategory = useMemo(() => {
    const from = homePeriod.from.getTime();
    const to = homePeriod.to.getTime();
    const byCategory: Record<string, number> = {};
    for (const e of expenses) {
      const t = new Date(e.spent_at).getTime();
      if (t >= from && t < to) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount;
    }
    return byCategory;
  }, [expenses, homePeriod]);

  // Bloop when a spending pot tips over budget (not for pots that were already over when the app opened).
  const overPots = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!fresh) return;
    const over = new Set(
      homePots.filter((p) => p.kind === "spend" && (homeSpentByCategory[p.category ?? ""] ?? 0) > p.amount).map((p) => p.id),
    );
    const before = overPots.current;
    overPots.current = over;
    if (before && [...over].some((id) => !before.has(id))) feedback("overflow");
  }, [fresh, homePots, homeSpentByCategory]);

  const sources = useMemo(() => [...new Set(historyExpenses.map((e) => e.source).filter(Boolean))].sort(), [historyExpenses]);
  const filteredHistory = useMemo(() => historyExpenses.filter((e) => {
    const text = filters.text.trim().toLowerCase(); const date = new Date(e.spent_at); const amount = e.amount;
    return (!text || `${e.item} ${e.merchant ?? ""}`.toLowerCase().includes(text)) && (!filters.category || e.category === filters.category) && (!filters.source || e.source === filters.source) && (!filters.minAmount || amount >= Number(filters.minAmount)) && (!filters.maxAmount || amount <= Number(filters.maxAmount)) && (!filters.from || date >= new Date(`${filters.from}T00:00:00`)) && (!filters.to || date < new Date(`${filters.to}T23:59:59.999`));
  }), [historyExpenses, filters]);
  const hasFilters = Object.values(filters).some(Boolean);
  const visiblePeriodExpenses = useMemo(() => periodExpenses.filter((e) => filteredHistory.includes(e)), [periodExpenses, filteredHistory]);

  // Recurring expenses: add whatever has come due, when the app opens or comes back.
  const catchingUp = useRef(false);
  async function runCatchUp() {
    if (catchingUp.current) return;
    catchingUp.current = true;
    try {
      // Recent confirmed charges, so tracked bank charges can be labelled as they arrive.
      const { added, toInbox, labelled } = await recurringApi.catchUp(expenses);
      if (!added) {
        if (labelled) await refresh(); // show the new recurring tags
        return;
      }
      await refresh();
      feedback("log");
      const s = added === 1 ? "" : "s";
      showToast({
        text: toInbox === added ? `${added} recurring expense${s} to confirm in your Inbox` : `Added ${added} recurring expense${s}`,
      });
    } finally {
      catchingUp.current = false;
    }
  }
  // Runs whenever the ledger reloads (on open, on returning to the app, after logging), so
  // due ones are added and new bank charges for tracked ones are labelled straight away.
  // Settles quickly: a second pass finds nothing new to add or label.
  useEffect(() => {
    if (!fresh || problem) return;
    void runCatchUp().catch(() => {}); // runs again on the next reload
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runCatchUp reads the latest state
  }, [fresh, problem, expenses]);

  /**
   * "Repeat monthly" from the expense editor: adds future ones starting after this one, and
   * labels this one and earlier matching ones (same name, similar amount) as recurring.
   */
  async function repeatExpense(e: Expense, cadence: Cadence) {
    const day = dateValue(new Date(e.spent_at));
    // Charges from bank alerts keep arriving by themselves: track, don't add copies.
    const autoAdd = !BANK_SOURCES.includes(e.source);
    try {
      const rule = await recurringApi.save({
        item: e.item,
        amount: fullAmount(e),
        category: e.category,
        cadence,
        start_date: day,
        end_date: null,
        to_inbox: false,
        paused: false,
        auto_add: autoAdd,
        logged_through: day,
      });
      // The year of history plus the live window, so older charges can be labelled too.
      const history = new Map([...insightExpenses, ...expenses].map((x) => [x.id, x]));
      const linked = await linkExpenses(rule.id, matchingOccurrences(e, [...history.values()]));
      await refresh();
      feedback("log");
      const next = nextDue(rule);
      const past = linked - 1;
      showToast({
        text: `${e.item} repeats ${describeCadence(rule).toLowerCase()}${next ? `, next on ${dayLabel(onDay(next).toISOString())}` : ""}${
          past > 0 ? ` · ${past} past one${past === 1 ? "" : "s"} labelled` : ""
        }`,
        // Deleting the recurring expense unlinks everything it labelled (on delete set null).
        undo: () => attempt(async () => void (await recurringApi.remove(rule.id).then(refresh)), `${e.item} still repeats.`),
      });
    } catch (err) {
      feedback("error");
      showToast({ text: `${whyFailed(err)} ${e.item} wasn't set to repeat.` });
    }
  }

  /** Midday on the picked day as ISO, or undefined for "now". */
  const spentAt = (d: string | null) => (d ? onDay(d).toISOString() : undefined);
  const forDay = (d: string | null) => (d ? ` for ${dayLabel(onDay(d).toISOString())}` : "");

  function describe(rows: PendingExpense[]) {
    if (rows.length === 1) {
      const [r] = rows;
      return r.amount === null ? r.item : `${r.item} ${money(r.amount)}`;
    }
    return `${rows.length} items · ${money(rows.reduce((s, r) => s + (r.amount ?? 0), 0))}`;
  }

  const toTrip = (id?: string | null) => {
    const t = id && tripsApi.trips.find((x) => x.id === id);
    return t ? ` to ${t.emoji} ${t.name}` : "";
  };
  /** " · UOB One" when these are on a card, from what was actually saved. */
  const onCard = (rows: Expense[]) => {
    const c = cardSettings.cards.find((x) => x.id === rows[0]?.card);
    return c ? ` · ${c.name}` : "";
  };
  const undoAdd = (rows: Expense[]) => () =>
    attempt(() => remove(rows.map((r) => r.id)), `${describe(rows)} is still there.`);

  /** A "Split" button on the message, when just one thing was logged. */
  const splitOne = (rows: Expense[]) => (rows.length === 1 ? () => setSplitting(rows[0]) : undefined);

  /** It's on this phone, waiting. Never "Added": the server doesn't have it yet. */
  function sayKept() {
    feedback("log");
    showToast({
      text: isOffline()
        ? "You're offline. Kept on this phone, and added when you're back online."
        : "Couldn't add it yet. It's kept on this phone and will be tried again.",
    });
  }

  /** After entries that were waiting have gone through. */
  function handleSent(sent: Sent[]) {
    const rows = sent.flatMap((s) => s.saved);
    const missing = sent.flatMap((s) =>
      s.missingPrice.map((item) => ({ item, day: dateValue(new Date(s.entry.spentAt ?? s.entry.at)), trip: s.entry.trip, card: s.entry.card })),
    );
    if (missing.length) setAskQueue((q) => [...q, ...missing]);
    if (rows.length) showToast({ text: `Added what was waiting: ${describe(rows)}`, undo: undoAdd(rows) });
  }

  /** False = nothing was logged, so the text goes back in the box. */
  async function handleText(text: string): Promise<boolean> {
    return looksLikeQuestion(text) ? handleQuestion(text) : handleExpenseText(text);
  }

  async function handleQuestion(text: string): Promise<boolean> {
    setBusy(true);
    try {
      const found = await ask(text);
      setToast(null);
      setAnswer({ question: text, answer: found });
      return true;
    } catch (e) {
      feedback("error");
      showToast({
        text: failureKind(e) === "offline" ? "Questions need a connection. Try again when you're online." : ((await serverMessage(e)) ?? "Couldn't answer that. Try again?"),
      });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleExpenseText(text: string): Promise<boolean> {
    setAnswer(null);
    setBusy(true);
    try {
      const trip = logTrip?.id ?? null;
      const sent = await addText(text, spentAt(day), trip, payCard);
      if (!sent) {
        sayKept();
        return true;
      }
      const { saved, missingPrice } = sent;
      if (saved.length) {
        feedback("log");
        showToast({ text: `Added ${describe(saved)}${forDay(day)}${toTrip(trip)}${onCard(saved)}`, undo: undoAdd(saved), split: splitOne(saved) });
      }
      if (missingPrice.length) setAskQueue((q) => [...q, ...missingPrice.map((item) => ({ item, day, trip, card: payCard }))]);
      if (saved.length || missingPrice.length) return true;
      feedback("error");
      showToast({ text: "Hmm, didn't catch any purchase there 🤔" });
      return false;
    } catch (e) {
      feedback("error");
      showToast({ text: e instanceof Error ? e.message : "Couldn't save that" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Log an item whose price is known. */
  async function logItem(
    entry: { item: string; amount: number; category: string; source: string },
    on: string | null,
    trip: string | null,
    hint = "",
    card = payCard,
  ): Promise<boolean> {
    try {
      const sent = await addDirect({ ...entry, spentAt: spentAt(on), trip, card });
      if (!sent) sayKept();
      else {
        feedback("log");
        showToast({ text: `Added ${describe(sent.saved)}${forDay(on)}${toTrip(trip)}${onCard(sent.saved)}${hint}`, undo: undoAdd(sent.saved), split: splitOne(sent.saved) });
      }
      return true;
    } catch {
      feedback("error");
      showToast({ text: `Couldn't save ${entry.item} ${money(entry.amount)}. It wasn't added.` });
      return false;
    }
  }

  const handleChip = (m: Remembered) =>
    logItem({ item: m.display_name, amount: m.last_amount, category: m.category, source: "chip" }, day, logTrip?.id ?? null);

  const handleRemembered = (item: string, amount: number, category: string) =>
    logItem({ item, amount, category, source: "memory" }, day, logTrip?.id ?? null);

  // Receipt items go to the Inbox to check, since a photo can be misread.
  async function handlePhoto(file: File) {
    setBusy(true);
    try {
      const { saved, store, notReceipt } = await addReceipt(await shrinkPhoto(file));
      if (saved.length) {
        const extra = { ...(logTrip && { trip_id: logTrip.id }), ...(payCard && { card: payCard }) };
        const missed = Object.keys(extra).length > 0 && (await tag(saved.map((r) => r.id), extra).then(() => false, () => true));
        showToast({
          text: `🧾 ${store ? `${store}: ` : ""}${describe(saved)} to check${missed ? `. Couldn't set the ${[logTrip && "trip", payCard && "card"].filter(Boolean).join(" or ")}.` : ""}`,
          undo: undoAdd(saved),
        });
        open("inbox");
      } else {
        showToast({
          text: notReceipt ? "That doesn't look like a receipt 🤔" : "Couldn't find any items on that receipt",
        });
      }
    } catch {
      feedback("error");
      showToast({
        text: isOffline()
          ? "You're offline. Receipts need a connection, so keep the photo and add it later."
          : "Couldn't read the receipt. Try again, or a clearer photo?",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleStatement(file: File) {
    if (file.size > 10 * 1024 * 1024) {
      showToast({ text: "That PDF is too large (10 MB maximum)" });
      return;
    }
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const result = await addStatement(btoa(binary));
      showToast({ text: `Statement: ${result.inserted} new rows${result.skipped ? ` · ${result.skipped} already imported` : ""} to check` });
      if (result.inserted) open("inbox");
    } catch (e) {
      showToast({
        text: isOffline()
          ? "You're offline. Statements need a connection."
          : ((await serverMessage(e)) ?? "Couldn't read that statement"),
      });
    } finally {
      setBusy(false);
    }
  }

  function csvCell(value: string | number) {
    const s = String(value);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  async function exportCsv(allHistory: boolean) {
    try {
      let rows: Expense[];
      if (allHistory) rows = await getConfirmedRange(undefined, undefined, true);
      else rows = await getConfirmedRange(period.from.toISOString(), period.to.toISOString());
      const tripName = (id?: string | null) => (id ? (tripsApi.trips.find((t) => t.id === id)?.name ?? "Trip") : "");
      const csv = ["Date,Description,Amount,Category,Source,Note,Trip,Original amount,Paid in full,Split with", ...rows.map((r) => [r.spent_at.slice(0, 10), r.item, r.amount.toFixed(2), r.category, r.source, r.note ?? "", tripName(r.trip_id), r.original_currency ? `${r.original_currency} ${r.original_amount}` : "", r.split?.length ? fullAmount(r).toFixed(2) : "", (r.split ?? []).map((o) => `${o.who} ${o.amount.toFixed(2)} ${{ open: "owes you", paid: "paid back", lost: "not paid back" }[o.state]}`).join("; ")].map(csvCell).join(","))].join("\r\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `lazy-ledger-${allHistory ? "all-history" : `${period.key}${statementDay ? "-bill" : ""}`}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      showToast({ text: `${whyFailed(e)} Nothing was exported.` });
    }
  }

  async function handleAskedPrice(ask: Ask, amount: number) {
    const ok = await logItem(
      { item: ask.item, amount, category: "Others", source: "manual" },
      ask.day,
      ask.trip ?? null,
      " · tap it to set a category",
      ask.card ?? null,
    );
    if (ok) setAskQueue((q) => q.filter((a) => a !== ask));
  }

  /** Bring deleted rows back. */
  const undoRemove = (rows: PendingExpense[]) => () =>
    attempt(() => restore(rows), `${describe(rows)} is still deleted.`);

  // The row leaves the screen at once; the message waits for the server, and a failure puts it back.
  function handleDelete(e: Expense) {
    feedback("delete");
    attempt(
      () => remove([e.id]),
      `${e.item} wasn't deleted.`,
      () => showToast({ text: `Deleted ${e.item}`, undo: undoRemove([e]) }),
    );
  }

  function handleUpdate(id: string, patch: ExpensePatch) {
    const name = [...expenses, ...historyExpenses, ...pending].find((e) => e.id === id)?.item;
    attempt(() => update(id, patch), `Your change${name ? ` to ${name}` : ""} wasn't saved.`);
  }

  function handleSplit(e: Expense, split: Owes[]) {
    const patch = withSplit(e, split);
    setSplitting(null);
    attempt(
      () => update(e.id, patch),
      `${e.item} is split as it was before.`,
      () => {
        feedback("log");
        showToast({
          text: othersPart(split) > 0 ? `Split. ${money(patch.amount)} counts in your budget` : `${e.item} isn't split any more`,
          undo: () => attempt(() => update(e.id, { amount: e.amount, split: e.split ?? null }), "The split is unchanged."),
        });
      },
    );
  }

  /** Someone paid you back, or won't. */
  function handleSettle(debts: Debt[], state: Owes["state"]) {
    const before = [...new Set(debts.map((d) => d.expense))];
    const { who } = debts[0].owes;
    const total = money(totalOf(debts));
    attempt(
      () => saveSplits(settle(debts, state)),
      `${who}'s ${total} is unchanged.`,
      () => {
        feedback(state === "paid" ? "keep" : "undo");
        showToast({
          text: { paid: `${who} paid you back ${total}`, lost: `${total} added to your spending`, open: `${who} owes you ${total} again` }[state],
          undo: () => attempt(() => saveSplits(before), "That's still saved."),
        });
      },
    );
  }

  /** Someone paid back some of what they owe. */
  function handlePart(debts: Debt[], amount: number) {
    const owed = totalOf(debts);
    if (amount >= owed) return handleSettle(debts, "paid");
    const { who } = debts[0].owes;
    const after = payPart(debts, amount);
    const before = [...new Set(debts.map((d) => d.expense))].filter((e) => after.some((a) => a.id === e.id));
    attempt(
      () => saveSplits(after),
      `${who}'s ${money(owed)} is unchanged.`,
      () => {
        feedback("keep");
        showToast({
          text: `${who} paid ${money(amount)} · ${money(owed - amount)} still owed`,
          undo: () => attempt(() => saveSplits(before), "That's still saved."),
        });
      },
    );
  }

  async function copyReminder(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      showToast({ text: `Copied: “${text}”` });
    } catch {
      showToast({ text: `Couldn't copy. Here it is: “${text}”` });
    }
  }

  const splitActions = { split: setSplitting, seeOwed: () => open("owed") };
  const splitSheet = splitting && (
    <SplitSheet
      key={splitting.id}
      expense={splitting}
      people={peopleIn(splits).slice(0, 8)}
      cards={cardSettings.cards}
      onSave={(split) => handleSplit(splitting, split)}
      onClose={() => setSplitting(null)}
    />
  );

  const duplicates = useMemo(() => findDuplicates(pending, expenses), [pending, expenses]);

  const undoKeep = (ids: string[]) => () => attempt(() => setStatus(ids, "pending"), "They're still kept.");

  function handleKeep(e: PendingExpense, amount?: number) {
    attempt(
      () => setStatus([e.id], "confirmed", amount),
      `${e.item} is still in your Inbox.`,
      () => showToast({ text: `Kept ${describe([{ ...e, amount: amount ?? e.amount }])}`, undo: undoKeep([e.id]), split: splitOne([{ ...e, status: "confirmed", amount: amount ?? e.amount ?? 0 }]) }),
    );
  }

  function handleToss(e: PendingExpense) {
    attempt(
      () => toss(e.id),
      `${e.item} is still in your Inbox.`,
      () =>
        showToast({
          text: `Tossed ${describe([e])}`,
          undo: () => attempt(() => putBack(e.id), `${e.item} is still in Recently tossed.`),
        }),
    );
  }

  // Likely duplicates and charges with no amount stay behind for a manual call.
  function handleKeepAll() {
    const keep = pending.filter((e) => !duplicates.has(e.id) && e.amount !== null);
    if (!keep.length) return;
    const ids = keep.map((e) => e.id);
    feedback("keep");
    const skipped = pending.length - keep.length;
    attempt(
      () => setStatus(ids, "confirmed"),
      "Check your Inbox: some may still be there.",
      () => showToast({ text: `Kept ${describe(keep)}${skipped ? ` · ${skipped} left to check` : ""}`, undo: undoKeep(ids) }),
    );
  }

  // Gentle, unbreakable consistency signal: days logged this week (Mon–Sun).
  const daysLogged = useMemo(() => {
    const from = startOfWeek().getTime();
    const days = new Set(
      expenses
        .filter((e) => new Date(e.created_at).getTime() >= from)
        .map((e) => startOfDay(new Date(e.created_at)).getTime()),
    );
    return days.size;
  }, [expenses]);

  const greeting = useMemo(() => {
    const now = new Date();
    const h = now.getHours();
    const greet = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
    const date = now.toLocaleDateString("en-SG", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
    return `${greet} · ${date}`;
  }, []);

  const toastBar = toast && (
    <div role="status" className="flex items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-sm text-bg shadow-lg">
      <span className="line-clamp-4 min-w-0 flex-1 break-words">{toast.text}</span>
      {toast.retry && (
        <button
          onClick={() => {
            const again = toast.retry;
            setToast(null);
            again?.();
          }}
          className="shrink-0 font-semibold text-accent-soft"
        >
          Try again
        </button>
      )}
      {toast.split && (
        <button
          onClick={() => {
            setToast(null);
            toast.split?.();
          }}
          className="-my-3 min-h-11 px-1 font-semibold text-accent-soft"
        >
          Split
        </button>
      )}
      {toast.undo && (
        <button
          onClick={() => {
            const undo = toast.undo;
            feedback("undo");
            setToast(null);
            undo?.();
          }}
          className="font-semibold text-accent-soft"
        >
          Undo
        </button>
      )}
    </div>
  );

  const askPrice = askQueue[0] && (
    <AskPrice
      key={askQueue[0].item + askQueue.length}
      item={askQueue[0].item}
      onSave={(n) => void handleAskedPrice(askQueue[0], n)}
      onSkip={() => setAskQueue((q) => q.slice(1))}
    />
  );
  const answerCard = answer && (
    <AnswerCard
      question={answer.question}
      answer={answer.answer}
      onClose={() => setAnswer(null)}
      onLogInstead={() => {
        const { question } = answer;
        void handleExpenseText(question).then((ok) => {
          if (ok) return;
          // Back into the box to fix.
          setDraft({ text: question, n: Date.now() });
          if (view !== "home") setAdding(true);
        });
      }}
    />
  );
  /** `after` runs once something has been logged: the other tabs close quick add then. */
  const quickAdd = (after?: () => void) => (
    <QuickAdd
      draft={draft}
      onSubmit={(text) => handleText(text).then((ok) => (ok && after?.(), ok))}
      onRemembered={(item, amount, category) => handleRemembered(item, amount, category).then((ok) => (ok && after?.(), ok))}
      onPhoto={(file) => handlePhoto(file).then(after)}
      onStatement={(file) => handleStatement(file).then(after)}
      onUsual={(m) => void handleChip(m).then((ok) => ok && after?.())}
      usualsOpen={!!after}
      memory={memory}
      busy={busy}
      day={day}
      onDayChange={setDay}
      trip={currentTrip ? { emoji: currentTrip.emoji, name: currentTrip.name, on: tripOn, onToggle: () => setTripOn((on) => !on) } : null}
      pay={cardSettings.cards.length ? { cards: cardSettings.cards, chosen: payCard, onChoose: setPayCard } : null}
    />
  );

  // Nothing has ever loaded on this phone: show no totals rather than $0.
  const unknown = asOf === null && problem !== null;
  const notices = (
    <>
      <LoadNotice problem={problem} asOf={asOf} onTry={() => Promise.all([refresh(), flush()])} />
      <WaitingList
        entries={waiting}
        offline={problem === "offline"}
        onSend={() => flush(true)}
        onEdit={(e: OutboxEntry) => {
          // Back into the box, on the day it was for, to fix and send again.
          discard(e.id);
          const on = dateValue(new Date(e.spentAt ?? e.at));
          setDay(on === dateValue() ? null : on);
          setDraft({ text: entryLabel(e).replace(" $", " "), n: Date.now() });
          if (view !== "home") setAdding(true);
        }}
        onRemove={(e: OutboxEntry) => {
          discard(e.id);
          setDraft(null);
          showToast({ text: `Removed ${entryLabel(e)}`, undo: () => requeue(e) });
        }}
      />
    </>
  );

  const weekTotal = useMemo(() => {
    const from = startOfWeek().getTime();
    return expenses.reduce((sum, e) => (new Date(e.spent_at).getTime() >= from ? sum + e.amount : sum), 0);
  }, [expenses]);

  // Home only lists today and yesterday; the full history lives in Spending.
  const recent = useMemo(() => {
    const from = startOfDay(new Date(Date.now() - 86_400_000)).getTime();
    return expenses.filter((e) => new Date(e.spent_at).getTime() >= from);
  }, [expenses]);

  if (view !== "home") {
    return (
      <AddCategoryContext.Provider value={addCategory}>
      <CardsContext.Provider value={cardSettings.cards}>
      <SplitContext.Provider value={splitActions}>
      <RepeatContext.Provider value={repeatExpense}>
      <CadenceContext.Provider value={cadenceById}>
      <TripsContext.Provider value={tripsApi.trips}>
      <div className="mx-auto flex min-h-dvh max-w-lg flex-col">
        {isTab(view) && (
          <AppTop
            title={{ spending: "Spending", insights: "Insights", trips: "Trips", cards: "Cards", home: "Lazy Ledger" }[view]}
            subtitle={
              {
                spending: "Every expense, by period",
                insights: "Patterns and your bills",
                trips: "Travel, kept apart from the month",
                cards: "Which card to use, and what you've earned",
                home: "",
              }[view]
            }
            extra={
              view === "spending" &&
              ([
                ["search", "Search and filter"],
                ["export", "Export"],
              ] as const).map(([panel, label]) => (
                <button
                  key={panel}
                  onClick={() => toggleSpendingPanel(panel)}
                  aria-label={label}
                  aria-expanded={spendingPanel === panel}
                  className={`grid size-10 place-items-center rounded-full ring-1 transition active:scale-95 ${
                    spendingPanel === panel ? "bg-ink text-bg ring-ink" : "text-ink ring-line"
                  }`}
                >
                  <Icon name={panel} />
                </button>
              ))
            }
            active={view}
            onTab={switchTab}
            onSettings={() => open("settings")}
          />
        )}
        {isTab(view) && (problem || waiting.length > 0) && <div className="space-y-3 px-4 pb-4">{notices}</div>}
        {isTab(view) && unknown ? (
          <div className="flex-1" />
        ) : view === "spending" ? (
          <div className="flex flex-1 flex-col space-y-4 px-4 pb-28">
            <BudgetCard
              total={periodTotal}
              period={period}
              statementDay={statementDay}
              budget={noBudget ? null : budgetFor(period.key, budgetSet(period.key), recoveryPlans, overspendOf).budget}
              safe={isCurrent ? safe : null}
              loading={!historyReady}
              failed={!historyReady && historyFailed}
              onPrevious={() => setPeriodKey(previous.key)}
              onNext={isCurrent ? null : () => setPeriodKey(shiftPeriod(period.key, 1, statementDay, periodEnds).key)}
              onChangeBudget={isCurrent ? () => openBudget(period.key) : undefined}
            >
              {isCurrent ? (
                statementDay && (
                  <div className="mt-3">
                    <StatementOut current={homePeriod} next={homeNext} statementDay={statementDay} onConfirm={endPeriodEarly} />
                  </div>
                )
              ) : (
                <button onClick={() => setPeriodKey(null)} className="mt-3 text-sm font-bold text-accent">
                  Back to {statementDay ? "current bill" : "this month"}
                </button>
              )}
            </BudgetCard>

            {spendingPanel === "search" && (
              <SpendingFilters
                filters={filters}
                onChange={setFilters}
                sources={sources}
                matches={hasFilters ? visiblePeriodExpenses.length : null}
              />
            )}
            {spendingPanel === "export" && (
              <section className="animate-fade-up divide-y divide-line rounded-3xl bg-card px-4" aria-label="Export">
                {[
                  { all: false, title: `Export ${periodTitle(period, statementDay)}`, hint: `${periodExpenses.length} expense${periodExpenses.length === 1 ? "" : "s"}, as a CSV file` },
                  { all: true, title: "Export everything", hint: "All months, trips included" },
                ].map((o) => (
                  <button
                    key={o.title}
                    onClick={() => {
                      setSpendingPanel(null);
                      void exportCsv(o.all);
                    }}
                    className="flex w-full items-center gap-3 py-3 text-left transition active:opacity-70"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{o.title}</span>
                      <span className="block text-sm text-ink-soft">{o.hint}</span>
                    </span>
                    <Icon name="export" className="size-5 text-accent" />
                  </button>
                ))}
              </section>
            )}

            <div className="grid grid-cols-3 rounded-2xl bg-card p-1" role="group" aria-label="Show spending as">
              {(["list", "calendar", "breakdown"] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setSpendingView(v)}
                  aria-pressed={spendingView === v}
                  className={`rounded-xl py-2.5 text-sm font-bold capitalize transition ${
                    spendingView === v ? "bg-ink text-bg" : "text-ink-soft"
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>

            {!historyReady && !historyFailed ? (
              <div className="h-32 animate-pulse rounded-3xl bg-card" />
            ) : !historyReady ? (
              <div className="rounded-3xl bg-card px-4 py-6 text-center">
                <p className="text-ink-soft">Couldn't load {periodTitle(period, statementDay)}.</p>
                <button onClick={() => setHistoryTry((n) => n + 1)} className="mt-2 px-3 py-2 font-bold text-accent">
                  Try again
                </button>
              </div>
            ) : spendingView === "list" ? (
              visiblePeriodExpenses.length > 0 ? (
                <RecentList expenses={visiblePeriodExpenses} onDelete={handleDelete} onUpdate={handleUpdate} />
              ) : (
                <p className="rounded-3xl bg-card px-4 py-6 text-center text-ink-soft">
                  {hasFilters
                    ? `No matches in ${periodTitle(period, statementDay)}. Change or clear the search to see more.`
                    : `Nothing logged in ${periodTitle(period, statementDay)}${isCurrent ? " yet. Tap + to add an expense." : "."}`}
                </p>
              )
            ) : spendingView === "calendar" ? (
              <SpendingCalendar
                key={period.key}
                expenses={visiblePeriodExpenses}
                period={period}
                filtered={hasFilters}
                bills={billsDue}
                onDelete={handleDelete}
                onUpdate={handleUpdate}
              />
            ) : (
              <>
                <PeriodSummary
                  key={period.key}
                  period={period}
                  previous={previous}
                  previousTitle={periodTitle(previous, statementDay)}
                  expenses={filteredHistory}
                  filtered={hasFilters}
                  onSeeAll={(category) => {
                    // With the search open, so it's clear why it's only these, and how to clear it.
                    setFilters({ ...filters, category });
                    setSpendingPanel("search");
                    setSpendingView("list");
                    window.scrollTo({ top: 0 });
                  }}
                />
                {!noBudget && (
                  <PaceChart
                    expenses={periodExpenses}
                    period={period}
                    budget={budgetFor(period.key, budgetSet(period.key), recoveryPlans, overspendOf).budget}
                    projected={isCurrent ? (safe?.projected ?? null) : null}
                  />
                )}
                {pots.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="px-1 text-sm font-bold text-ink-soft">Pots in {periodTitle(period, statementDay)}</h2>
                    <PotRows
                      pots={potsFor(pots, period.key, potChanges)}
                      spent={byCategory(periodExpenses)}
                      monthLabel={shortMonth(period.key)}
                    />
                  </section>
                )}
              </>
            )}
          </div>
        ) : view === "insights" ? (
          <div className="flex flex-1 flex-col space-y-5 px-4 pb-28"><Insights expenses={expenses} projected={safe?.projected ?? null}>
              <BillsRadar
                outlook={outlook}
                hidden={hiddenBills}
                seen={billPrefs.prefs.seen}
                periodEnd={homePeriod.to}
                loading={insightsLoading}
                onHide={billPrefs.hide}
                onUnhide={billPrefs.unhide}
                onSeen={billPrefs.markSeen}
                onManageRecurring={() => openSettings("budget", "recurring")}
              />
            </Insights></div>
        ) : view === "trips" ? (
          <div className="flex flex-1 flex-col space-y-5 px-4 pb-24">
            {openTripId && (
              <button onClick={() => setOpenTripId(null)} className="self-start text-sm font-bold text-accent">
                ‹ All trips
              </button>
            )}
            <TripsScreen
              trips={tripsApi.trips}
              openTripId={openTripId}
              onOpenTrip={setOpenTripId}
              onSave={tripsApi.save}
              onDelete={async (id) => {
                await tripsApi.remove(id);
                await refresh(); // its expenses rejoin everyday spending
              }}
              loadExpenses={getTripExpenses}
              reloadKey={expenses}
              onDeleteExpense={handleDelete}
              onUpdateExpense={handleUpdate}
            />
          </div>
        ) : view === "owed" ? (
          <OwedScreen splits={splits} onSettle={handleSettle} onPart={handlePart} onCopy={(t) => void copyReminder(t)} onBack={goHome} />
        ) : view === "budget" ? (
          <div className="flex flex-1 flex-col space-y-5 px-4 pb-24">
            <ScreenHeader title="Budget by month" subtitle="Your total and your pots" onBack={goHome} />
            {noBudget ? budgetSetup : <MonthlyBudget
              pots={pots}
              changes={potChanges}
              onChanges={(next, said) => {
                const before = potChanges;
                const set = (value: typeof next, ifNot: string, then?: () => void) =>
                  void setPotChanges(value).then(then, () => showToast({ text: ifNot }));
                feedback("keep");
                set(next, "Saved on this phone, but couldn't sync your budget", () =>
                  showToast({ text: said, undo: () => set(before, "Couldn't undo that") }),
                );
              }}
              current={homePeriod}
              statementDay={statementDay}
              periodEnds={periodEnds}
              spendIn={async (p) => byCategory(await getConfirmedRange(p.from.toISOString(), p.to.toISOString()))}
              startAt={budgetAt.month}
              startPot={budgetAt.pot}
              spendNow={homeSpentByCategory}
              base={baseBudget}
              payingBack={(key) => budgetFor(key, 0, recoveryPlans, overspendOf).off}
              onPots={(next, said) => {
                const before = { pots, changes: potChanges };
                // Start every save at once: each keeps its own copy on this phone, so one failing can't lose another.
                const set = (to: { pots: typeof pots; changes: typeof potChanges }) => Promise.all([setPots(to.pots), setPotChanges(to.changes)]);
                feedback("keep");
                Promise.all([next.category && setCustomCategories([...customCategories, next.category]), set(next)]).then(
                  () => showToast({ text: said, undo: () => void set(before).catch(() => showToast({ text: "Couldn't undo that" })) }),
                  () => showToast({ text: "Saved on this phone, but couldn't sync your pots" }),
                );
              }}
            />}
          </div>
        ) : view === "cards" ? (
          <div className="flex flex-1 flex-col space-y-5 px-4 pb-28">
            <CardRewards
              settings={cardSettings}
              expenses={homeExpenses}
              period={homePeriod}
              statementDay={statementDay}
              room={noBudget || !safe ? null : Math.max(0, homeBudget.budget - safe.total)}
              onManage={() => openSettings("cards")}
              onAssign={(id, card) => handleUpdate(id, { card })}
            />
          </div>
        ) : view === "inbox" ? (
          <Inbox
            pending={pending}
            duplicates={duplicates}
            onKeep={handleKeep}
            onToss={handleToss}
            onKeepAll={handleKeepAll}
            onUpdate={handleUpdate}
            onOpenTossed={() => openSettings("tossed")}
            onBack={goHome}
          />
        ) : (
          <Settings
            group={settingsAt.group}
            initialFold={settingsAt.fold}
            onOpenGroup={openSettings}
            onBack={goHome}
            onPutBack={async (e) => {
              await putBack(e.id);
              showToast({ text: `${describe([e])} is back in your Inbox` });
            }}
            onCaptured={() => void refresh()}
            statementDay={statementDay}
            periodEnds={periodEnds}
            onPeriodEndsChange={setPeriodEnds}
            statementOut={
              statementDay ? (
                <StatementOut current={homePeriod} next={homeNext} statementDay={statementDay} onConfirm={endPeriodEarly} />
              ) : null
            }
            monthlyBudget={noBudget ? null : budgetSet(homePeriod.key)}
            onOpenBudget={() => openBudget()}
            potCount={homePots.length}
            potCategories={pots.flatMap((p) => (p.category ? [p.category] : []))}
            customCategories={customCategories}
            onCustomCategoriesChange={setCustomCategories}
            cardSettings={cardSettings}
            onCardSettingsChange={setCardSettings}
            recurringExpenses={recurringApi.rules}
            onRecurringSave={async (draft) => {
              await recurringApi.save(draft);
              void runCatchUp(); // a past first date adds the ones already due
            }}
            onRecurringDelete={recurringApi.remove}
            categoryColours={categoryColours}
            onCategoryColoursChange={setCategoryColours}
            homeLayout={homeLayout}
            onHomeLayoutChange={setHomeLayout}
            onArrangeHome={() => {
              setArranging(true);
              setLastMoved(null);
              open("home");
            }}
            onStatementDayChange={(d) => {
              setPeriodKey(null);
              return setStatementDay(d);
            }}
          />
        )}
        {splitSheet}
        {/* Every tab can log an expense: + opens the same quick add as Home. */}
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10">
          <div className="pointer-events-auto mx-auto max-w-lg space-y-2 px-4 pb-[max(env(safe-area-inset-bottom),1rem)] empty:hidden">
            {toastBar}
            {isTab(view) && askPrice}
            {isTab(view) && !adding && answerCard}
            {isTab(view) && adding && (
              <div className="space-y-2">
                <button
                  onClick={() => setAdding(false)}
                  className="mx-auto flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-bold text-bg shadow-lg transition active:scale-95"
                >
                  <Icon name="close" className="size-4" />
                  Close
                </button>
                {quickAdd(() => setAdding(false))}
              </div>
            )}
          </div>
          {isTab(view) && !adding && !askQueue[0] && !answer && (
            <button
              onClick={() => setAdding(true)}
              aria-label="Add an expense"
              className="pointer-events-auto mx-auto mb-[max(env(safe-area-inset-bottom),1rem)] grid size-14 place-items-center rounded-2xl bg-accent text-on-accent shadow-lg transition active:scale-95"
            >
              <Icon name="plus" className="size-6" />
            </button>
          )}
        </div>
      </div>
      </TripsContext.Provider>
      </CadenceContext.Provider>
      </RepeatContext.Provider>
      </SplitContext.Provider>
      </CardsContext.Provider>
      </AddCategoryContext.Provider>
    );
  }

  function arrange(next: HomeLayout, moved: HomeSectionId | null = null) {
    setLastMoved(moved);
    setHomeLayout(next).catch(() => showToast({ text: "Saved on this phone, but couldn't sync your layout" }));
  }

  // Home's sections, placed in the order you choose in Settings → Home layout.
  const homeSections: Record<HomeSectionId, ReactNode> = {
    safe: noBudget ? (
      budgetSetup
    ) : (
      <SafeToSpend
        safe={safe}
        period={homePeriod}
        statementDay={statementDay}
        budget={homeBudget.budget}
        nextBudget={nextBudget}
        onOpenBudget={() => openBudget()}
        onManageBills={() => openSettings("budget", "recurring")}
        recovery={recovery}
        target={{
          value: dailyTargets[homePeriod.key] ?? null,
          onChange: (t) => {
            // Only this period's target matters; older ones are dropped as you save.
            const next = t ? { [homePeriod.key]: t } : {};
            if (t) feedback("keep");
            setDailyTargets(next).catch(() => showToast({ text: "Saved on this phone, but couldn't sync your target" }));
          },
        }}
        statementOut={
          statementDay ? (
            <StatementOut tone="pop" current={homePeriod} next={homeNext} statementDay={statementDay} onConfirm={endPeriodEarly} />
          ) : null
        }
      />
    ),
    pots: (
      <PotsCard
        pots={homePots}
        monthLabel={shortMonth(homePeriod.key)}
        spentByCategory={homeSpentByCategory}
        onAddToPot={(id, amount) => {
          const pot = pots.find((p) => p.id === id);
          feedback(pot && pot.saved < pot.amount && pot.saved + amount >= pot.amount ? "target" : "log");
          void addToPot(id, amount).catch(() =>
            showToast({ text: "Saved on this phone, but couldn't sync your pots" }),
          );
        }}
        onManage={() => openBudget()}
        onEdit={(id) => openBudget(null, id)}
      />
    ),
    insights: (
      <InsightTeaser
        projected={safe?.projected ?? null}
        nextBill={outlook.upcoming[0] ? { name: outlook.upcoming[0].bill.name, amount: outlook.upcoming[0].amount, date: outlook.upcoming[0].date } : null}
        onOpen={() => open("insights")}
      />
    ),
    recent:
      recent.length > 0 || expenses.length === 0 ? (
        <RecentList expenses={recent} onDelete={handleDelete} onUpdate={handleUpdate} limit={80} week={weekTotal} />
      ) : (
        <p className="px-2 py-3 text-sm text-ink-soft">
          Nothing logged today or yesterday{weekTotal > 0 && ` · ${money(weekTotal)} this week`}
        </p>
      ),
  };

  return (
    <AddCategoryContext.Provider value={addCategory}>
      <CardsContext.Provider value={cardSettings.cards}>
      <SplitContext.Provider value={splitActions}>
      <RepeatContext.Provider value={repeatExpense}>
      <CadenceContext.Provider value={cadenceById}>
      <TripsContext.Provider value={tripsApi.trips}>
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col">
      <AppTop
        title={
          <>
            Lazy Ledger<span className="@max-[28rem]:hidden"> 🪙</span>
          </>
        }
        subtitle={greeting}
        extra={
          <>
          <span className="whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold text-ink-soft ring-1 ring-line">
            {daysLogged > 0 ? (
              <>
                🔥 {daysLogged}/7<span className="@max-[26rem]:hidden"> days</span>
              </>
            ) : (
              <>
                🌱<span className="@max-[26rem]:hidden"> Fresh week</span>
              </>
            )}
          </span>
          {/* Always here, so an empty Inbox (and Recently tossed) can still be opened. */}
          <button
            onClick={() => open("inbox")}
            aria-label={pending.length ? `Inbox, ${pending.length} to confirm` : "Inbox"}
            className="relative grid size-10 place-items-center rounded-full text-ink ring-1 ring-line transition active:scale-95"
          >
            <Icon name="inbox" />
            {pending.length > 0 && (
              <span
                aria-hidden
                className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] font-bold text-on-accent tabular-nums"
              >
                {pending.length > 99 ? "99+" : pending.length}
              </span>
            )}
          </button>
          </>
        }
        active="home"
        onTab={switchTab}
        onSettings={() => open("settings")}
      />

      <main className="flex-1 space-y-3 px-4 pb-48">
        {loading ? (
          <div className="h-48 animate-pulse rounded-3xl bg-card" />
        ) : (
          <>
            {notices}
            {/* Pinned: only shows when charges need checking. */}
            {pending.length > 0 && <InboxBanner pending={pending} onOpen={() => open("inbox")} />}
            <OwedBanner splits={splits} onOpen={() => open("owed")} />
            {currentTrip && currentTripExpenses && !arranging && (() => {
              const s = tripStats(currentTrip, currentTripExpenses);
              const used = currentTrip.budget ? Math.min(1, s.spent / currentTrip.budget) : (s.dayOf ?? 0) / s.days;
              return (
                <button
                  onClick={() => {
                    setOpenTripId(currentTrip.id);
                    switchTab("trips");
                  }}
                  className="animate-fade-up flex w-full items-center gap-3 rounded-2xl bg-card px-3 py-2.5 text-left transition active:scale-[0.99]"
                >
                  <span className="relative grid size-10 shrink-0 place-items-center">
                    <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
                      <circle cx="18" cy="18" r="15" fill="none" stroke="var(--color-line)" strokeWidth="4" />
                      <circle cx="18" cy="18" r="15" fill="none" stroke="var(--color-accent)" strokeWidth="4" strokeLinecap="round" strokeDasharray={94.25} strokeDashoffset={94.25 * (1 - used)} />
                    </svg>
                    <span className="text-base">{currentTrip.emoji}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold break-words">
                      {currentTrip.name} · day {s.dayOf} of {s.days}
                    </span>
                    <span className="block text-xs text-ink-soft tabular-nums">
                      {moneyWhole(s.spent)}
                      {currentTrip.budget !== null && ` of ${moneyWhole(currentTrip.budget)}`}
                      {s.perDayLeft !== null && ` · ${moneyWhole(s.perDayLeft)}/day left`}
                    </span>
                  </span>
                  <span className="shrink-0 text-lg font-bold text-accent" aria-hidden>
                    ›
                  </span>
                </button>
              );
            })()}
            {arranging ? (
              <>
                <p className="rounded-2xl bg-card px-4 py-3 text-sm text-ink-soft ring-1 ring-line">
                  <b className="text-ink">Arranging Home.</b> Move sections with ▲ ▼ and hide the ones you don't use. This is
                  your real screen, so what you see is what you get.
                </p>
                {homeLayout.order.map((id, i) => {
                  const hidden = homeLayout.hidden.includes(id);
                  const label = sectionLabel(id);
                  return (
                    <div
                      key={id}
                      ref={(el) => {
                        sectionEls.current[id] = el;
                      }}
                      className={`scroll-my-28 rounded-[1.75rem] p-1.5 ring-2 ring-dashed transition ${
                        lastMoved === id ? "ring-accent" : "ring-line"
                      }`}
                    >
                      <div className="flex items-center gap-2 px-2 pt-0.5 pb-1.5">
                        <span className="min-w-0 flex-1 truncate text-sm font-bold">
                          {label.emoji} {label.label}
                        </span>
                        <button
                          onClick={() => arrange(moveSection(homeLayout, id, -1), id)}
                          disabled={i === 0}
                          aria-label={`Move ${label.label} up`}
                          className="grid size-9 place-items-center rounded-xl bg-card ring-1 ring-line transition active:scale-90 disabled:opacity-30"
                        >
                          ▲
                        </button>
                        <button
                          onClick={() => arrange(moveSection(homeLayout, id, 1), id)}
                          disabled={i === homeLayout.order.length - 1}
                          aria-label={`Move ${label.label} down`}
                          className="grid size-9 place-items-center rounded-xl bg-card ring-1 ring-line transition active:scale-90 disabled:opacity-30"
                        >
                          ▼
                        </button>
                        <button
                          onClick={() => arrange(toggleSection(homeLayout, id))}
                          className={`rounded-xl px-3 py-2 text-xs font-bold ring-1 transition active:scale-95 ${
                            hidden ? "bg-accent text-on-accent ring-accent" : "bg-card ring-line"
                          }`}
                        >
                          {hidden ? "Show" : "Hide"}
                        </button>
                      </div>
                      {hidden ? (
                        <p className="px-2 pb-1 text-xs text-ink-faint">Hidden from Home.</p>
                      ) : (
                        // The real section, look-only while arranging so a tap doesn't log or open anything.
                        <div className="pointer-events-none select-none" aria-hidden>
                          {homeSections[id] ?? <p className="px-2 pb-1 text-xs text-ink-faint">Nothing to show here yet.</p>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            ) : (
              <>
                {/* Everything else in your order, from Settings → Home layout. */}
                {homeLayout.order
                  // With nothing loaded, every total would be a wrong $0. You can still log.
                  .filter((id) => !homeLayout.hidden.includes(id) && !unknown)
                  .map((id, i) => {
                    const section = homeSections[id];
                    return section ? (
                      <div key={id} className="animate-fade-up" style={{ animationDelay: `${Math.min(i, 5) * 40}ms` }}>
                        {section}
                      </div>
                    ) : null;
                  })}
                <div className="flex justify-center gap-4">
                  <button
                    onClick={() => {
                      setArranging(true);
                      setLastMoved(null);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="text-xs font-medium text-ink-faint underline-offset-4 hover:underline"
                  >
                    Customise home
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </main>

      {splitSheet}
      {/* Thumb zone: everything you need to log lives at the bottom. */}
      <div className="fixed inset-x-0 bottom-0 z-10 bg-gradient-to-t from-bg via-bg to-transparent pt-8">
        <div className="mx-auto max-w-lg space-y-2 px-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
          {toastBar}
          {arranging ? (
            <div className="flex gap-2 rounded-3xl bg-card p-2 shadow-lg ring-1 ring-line">
              <button
                onClick={() => arrange(DEFAULT_LAYOUT)}
                className="rounded-2xl px-4 py-3 text-sm font-bold text-ink-soft transition active:scale-95"
              >
                Reset
              </button>
              <button
                onClick={() => {
                  setArranging(false);
                  setLastMoved(null);
                  feedback("keep");
                }}
                className="bg-pop-gradient flex-1 rounded-2xl px-4 py-3 font-bold text-on-pop shadow-md transition active:scale-[0.98]"
              >
                Done
              </button>
            </div>
          ) : (
          <>
          {answerCard}
          {askPrice}
          {quickAdd()}
          </>
          )}
        </div>
      </div>
    </div>
    </TripsContext.Provider>
      </CadenceContext.Provider>
      </RepeatContext.Provider>
      </SplitContext.Provider>
      </CardsContext.Provider>
      </AddCategoryContext.Provider>
  );
}
