import { useCallback, useEffect, useState, type ReactNode } from "react";
import { supabase } from "../lib/supabase";
import {
  CAPTURE_URL,
  MACRODROID_BODY,
  savedToken,
  saveToken,
  SIMULATIONS,
  simulationRequest,
  type Simulation,
} from "../lib/capture";
import { gmailScript } from "../lib/gmailScript";
import { isInstalledApp, useFrameRate } from "../lib/frameRate";
import { dayLabel, money, moneyWhole, timeLabel } from "../lib/money";
import { applyTheme, savedTheme, type Theme } from "../lib/theme";
import { periodContaining, periodRange, periodTitle, shiftPeriod, type PeriodEnds } from "../lib/period";
import { DEFAULT_BUDGET } from "../lib/settings";
import { emojiForCategory, SAVE_EMOJIS, type Pot, type PotKind } from "../lib/pots";
import type { CardSettings } from "../lib/cards";
import { CardsSettings } from "./CardsSettings";
import { RecurringSettings } from "./RecurringSettings";
import type { RecurringDraft, RecurringExpense } from "../lib/recurringExpenses";
import { FeedbackSettings } from "./FeedbackSettings";
import { CategoryColours } from "./CategoryColours";
import { HomeLayoutSettings } from "./HomeLayoutSettings";
import type { HomeLayout } from "../lib/homeLayout";
import { DEFAULT_COLOURS, type PaletteColour } from "../lib/categoryStyle";
import { Icon } from "./Icons";
import { CATEGORIES, CATEGORY_EMOJI, type MerchantRule } from "../lib/types";
import { ScreenHeader } from "./ScreenHeader";

type TokenInfo = { user_id: string; created_at: string; last_used_at: string | null };
type LogEntry = {
  id: number;
  created_at: string;
  raw_input: string;
  outcome: "pending" | "ignored" | "error";
  detail: string | null;
};

/** "SGD 20.00", "S$5.5", "$1,234.50" → the number, if the alert shows one. */
function amountIn(text: string) {
  const m = text.match(/(?:SGD|S\$|\$)\s?(\d[\d,]*(?:\.\d{1,2})?)/i);
  return m ? Number(m[1].replace(/,/g, "")) : null;
}
type TestResult = { ok: boolean; text: string };

const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "📱 System" },
  { value: "light", label: "☀️ Light" },
  { value: "dark", label: "🌙 Dark" },
];

const when = (iso: string) => `${dayLabel(iso)}, ${timeLabel(iso)}`;

const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${s}`;
};

export type SettingsGroup = "budget" | "cards" | "alerts" | "look" | "advanced";

const GROUPS: Record<SettingsGroup, { emoji: string; title: string }> = {
  budget: { emoji: "💰", title: "Budget and pots" },
  cards: { emoji: "💳", title: "Cards" },
  alerts: { emoji: "📲", title: "Bank alerts" },
  look: { emoji: "🎨", title: "Look and sound" },
  advanced: { emoji: "🧪", title: "Advanced" },
};

/** One setting: its name and current value, opening in place. The row is the heading, so the section's own is hidden. */
function Fold({
  id,
  title,
  value,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  value: string;
  open: string | null;
  onToggle: (id: string | null) => void;
  children: ReactNode;
}) {
  const on = open === id;
  return (
    <div className="overflow-hidden rounded-3xl bg-card">
      <button
        onClick={() => onToggle(on ? null : id)}
        aria-expanded={on}
        className="flex w-full items-center gap-3 px-5 py-4 text-left transition active:opacity-70"
      >
        <span className="min-w-0 flex-1 font-bold">{title}</span>
        <span className="shrink-0 text-sm text-ink-soft tabular-nums">{value}</span>
        <Icon name="next" className={`size-5 text-ink-faint transition ${on ? "rotate-90" : ""}`} />
      </button>
      {on && <div className="[&_h2]:hidden [&>section]:rounded-none [&>section]:pt-0 [&>section]:ring-0">{children}</div>}
    </div>
  );
}

/**
 * Settings: five groups, each showing what it's set to. A group opens as its own page;
 * inside it, each setting opens in place.
 */
export function Settings({
  group,
  initialFold,
  onOpenGroup,
  onBack,
  onCaptured,
  statementDay,
  periodEnds,
  onPeriodEndsChange,
  statementOut,
  monthlyBudget,
  onMonthlyBudgetChange,
  onStatementDayChange,
  pots,
  onPotsChange,
  cardSettings,
  onCardSettingsChange,
  categoryColours,
  onCategoryColoursChange,
  homeLayout,
  onHomeLayoutChange,
  onArrangeHome,
  recurringExpenses,
  onRecurringSave,
  onRecurringDelete,
}: {
  /** The group being shown; null for the list of groups. */
  group: SettingsGroup | null;
  /** A setting to start open, when another screen links straight to it. */
  initialFold: string | null;
  onOpenGroup: (group: SettingsGroup) => void;
  onBack: () => void;
  onCaptured: () => void;
  statementDay: number | null;
  periodEnds: PeriodEnds;
  onPeriodEndsChange: (ends: PeriodEnds) => Promise<void>;
  /** "Statement's out? Start a new budget", from App. */
  statementOut: ReactNode;
  monthlyBudget: number | null;
  onMonthlyBudgetChange: (budget: number | null) => Promise<void>;
  onStatementDayChange: (day: number | null) => Promise<void>;
  pots: Pot[];
  onPotsChange: (pots: Pot[]) => Promise<void>;
  cardSettings: CardSettings;
  onCardSettingsChange: (next: CardSettings) => Promise<void>;
  categoryColours: Record<string, PaletteColour>;
  onCategoryColoursChange: (next: Record<string, PaletteColour>) => Promise<void>;
  homeLayout: HomeLayout;
  onHomeLayoutChange: (next: HomeLayout) => Promise<void>;
  onArrangeHome: () => void;
  recurringExpenses: RecurringExpense[];
  onRecurringSave: (draft: RecurringDraft) => Promise<void>;
  onRecurringDelete: (id: string) => Promise<void>;
}) {
  const [openFold, setOpenFold] = useState<string | null>(initialFold);
  // Each group starts folded, unless a link asked for one setting.
  const [prevGroup, setPrevGroup] = useState(group);
  if (prevGroup !== group) {
    setPrevGroup(group);
    setOpenFold(initialFold);
  }
  const [info, setInfo] = useState<TokenInfo | null | undefined>(undefined);
  const [token, setToken] = useState<string | null>(() => savedToken());
  const [rules, setRules] = useState<MerchantRule[]>([]);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(() => savedTheme());
  const [log, setLog] = useState<LogEntry[]>([]);
  const [rescued, setRescued] = useState<number[]>([]);
  const [cycleError, setCycleError] = useState<string | null>(null);
  const [budgetText, setBudgetText] = useState(() => String(monthlyBudget ?? DEFAULT_BUDGET));
  const [budgetError, setBudgetError] = useState<string | null>(null);
  // Pots are edited as a draft and saved as one list.
  const [potsDraft, setPotsDraft] = useState<Pot[]>(pots);
  const [potsError, setPotsError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<PotKind>("spend");
  const [newCategory, setNewCategory] = useState<string>("Food");
  const [newEmoji, setNewEmoji] = useState(SAVE_EMOJIS[0]);
  const [newAmount, setNewAmount] = useState("");
  // Keep the draft in step when pots arrive from the server (or change after a save).
  const [prevPots, setPrevPots] = useState(pots);
  if (prevPots !== pots) {
    setPrevPots(pots);
    setPotsDraft(pots);
  }

  function addPot() {
    setPotsError(null);
    const name = newName.trim();
    const amount = Number(newAmount);
    if (!name) {
      setPotsError("Give the pot a name.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setPotsError("Enter an amount over $0.");
      return;
    }
    const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `pot-${Date.now()}`;
    const pot: Pot = {
      id,
      name,
      emoji: newKind === "save" ? newEmoji : emojiForCategory(newCategory),
      kind: newKind,
      category: newKind === "spend" ? newCategory : null,
      amount: Math.round(amount * 100) / 100,
      saved: 0,
    };
    setPotsDraft((d) => [...d, pot]);
    setNewName("");
    setNewAmount("");
  }

  async function savePots() {
    setPotsError(null);
    if (potsDraft.some((p) => !p.name.trim() || !Number.isFinite(p.amount) || p.amount <= 0)) {
      setPotsError("Every pot needs a name and an amount over $0.");
      return;
    }
    if (potsDraft.some((p) => p.kind === "spend" && !p.category)) {
      setPotsError("Every spending pot needs a category.");
      return;
    }
    try {
      await onPotsChange(potsDraft);
    } catch {
      setPotsError("Couldn't save that. Has the latest database migration been pushed?");
    }
  }
  const current = periodContaining(statementDay, periodEnds);
  // The period before this one, if you ended it early: offer to undo.
  const endedEarly = shiftPeriod(current.key, -1, statementDay, periodEnds);

  async function changeMonthlyBudget() {
    setBudgetError(null);
    const next = Number(budgetText);
    if (!Number.isFinite(next) || next <= 0) {
      setBudgetError("Enter a budget over $0.");
      return;
    }
    try {
      await onMonthlyBudgetChange(Math.round(next * 100) / 100);
    } catch {
      setBudgetError("Couldn't save that. Has the latest database migration been pushed?");
    }
  }

  async function changeStatementDay(value: string) {
    setCycleError(null);
    try {
      await onStatementDayChange(value ? Number(value) : null);
    } catch {
      setCycleError("Couldn't save that. Has the latest database migration been pushed?");
    }
  }

  const load = useCallback(async () => {
    const [tok, rul, ses, lg] = await Promise.all([
      supabase.from("capture_tokens").select("user_id, created_at, last_used_at").maybeSingle(),
      supabase
        .from("merchant_rules")
        .select("merchant_key, example, display_name, category")
        .order("display_name"),
      supabase.auth.getSession(),
      supabase
        .from("capture_log")
        .select("id, created_at, raw_input, outcome, detail")
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    if (lg.data) setLog(lg.data);
    setInfo(tok.data ?? null);
    // Turned off (maybe from another device): forget the copy kept here.
    if (!tok.error && !tok.data) {
      setToken(null);
      saveToken(null);
    }
    if (rul.data) setRules(rul.data);
    setEmail(ses.data.session?.user.email ?? "");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      // Clipboard blocked: the text is still selectable.
    }
  }

  async function createToken() {
    if (info && !window.confirm("Make a new token? The old one stops working, so update MacroDroid too.")) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("create_capture_token");
    setBusy(false);
    if (error || typeof data !== "string") {
      setResult({ ok: false, text: "Couldn't create a token. Has the Phase 2 database migration been pushed?" });
      return;
    }
    setToken(data);
    saveToken(data);
    setResult(null);
    await load();
  }

  async function turnOff() {
    if (!info || !window.confirm("Turn off phone capture? MacroDroid's requests will be refused.")) return;
    await supabase.from("capture_tokens").delete().eq("user_id", info.user_id);
    setToken(null);
    saveToken(null);
    setResult(null);
    await load();
  }

  async function sendTest(sim: Simulation) {
    setBusy(true);
    setResult(null);
    try {
      const auth = token ?? (await supabase.auth.getSession()).data.session?.access_token;
      const req = simulationRequest(sim);
      const res = await fetch(CAPTURE_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth}`, "Content-Type": req.contentType },
        body: req.body,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setResult({ ok: false, text: body.error ?? `The capture endpoint answered ${res.status}.` });
        return;
      }

      if (body.status === "pending") {
        onCaptured();
        void load();
      }
      const got =
        body.status !== "pending" ? "ignored" : body.needsAmount ? "pending-no-amount" : "pending";
      const what =
        body.status !== "pending"
          ? `ignored it (${body.reason})`
          : body.needsAmount
            ? `put ${body.expense.item} in your Inbox, asking for the amount`
            : `put ${body.expense.item} ${money(Number(body.expense.amount))} in your Inbox`;
      setResult(
        got === sim.expect
          ? {
              ok: true,
              text: `As expected: it ${what}.${body.status === "pending" ? " Toss it when you're done." : ""}`,
            }
          : { ok: false, text: `Unexpected: it ${what}.` },
      );
    } catch {
      setResult({
        ok: false,
        text: "Couldn't reach the capture endpoint. Is the capture function deployed?",
      });
    } finally {
      setBusy(false);
    }
  }

  /** The AI ignored it but you know it was spending: put it in the Inbox to fix up there. */
  async function addAnyway(entry: LogEntry) {
    const { error } = await supabase.from("expenses").insert({
      item: "Payment",
      amount: amountIn(entry.raw_input),
      category: "Others",
      source: "notification",
      status: "pending",
      raw_input: entry.raw_input,
      spent_at: entry.created_at,
    });
    if (error) return;
    setRescued((r) => [...r, entry.id]);
    onCaptured();
  }

  async function forget(rule: MerchantRule) {
    setRules((prev) => prev.filter((r) => r.merchant_key !== rule.merchant_key));
    await supabase.from("merchant_rules").delete().eq("merchant_key", rule.merchant_key);
  }

  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  // What each group is set to now, so you often don't need to open it.
  const summary: Record<SettingsGroup, string> = {
    budget: `${moneyWhole(monthlyBudget ?? DEFAULT_BUDGET)} a month, ${count(pots.length, "pot")}`,
    cards: cardSettings.cards.length ? cardSettings.cards.map((c) => c.name).join(", ") : "None added yet",
    alerts: info === undefined ? "Phone and email capture" : info ? "Connected" : "Not set up",
    look: "Theme, layout, colours, sounds",
    advanced: "Testing tools",
  };

  const shownToken = token ?? "ll_… (make a new token on this device to see it)";

  return (
    <div className="flex flex-1 flex-col space-y-5 px-4 pb-24">
      <ScreenHeader
        title={group ? GROUPS[group].title : "Settings"}
        subtitle={group ? undefined : email || " "}
        onBack={onBack}
      />

      {!group && (
        <>
          <ul className="divide-y divide-line rounded-3xl bg-card px-4">
            {(Object.keys(GROUPS) as SettingsGroup[]).map((id) => (
              <li key={id}>
                <button onClick={() => onOpenGroup(id)} className="flex w-full items-center gap-3 py-3.5 text-left transition active:opacity-70">
                  <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-bg text-xl" aria-hidden>
                    {GROUPS[id].emoji}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold">{GROUPS[id].title}</span>
                    <span className="block truncate text-sm text-ink-soft">{summary[id]}</span>
                  </span>
                  <Icon name="next" className="size-5 text-ink-faint" />
                </button>
              </li>
            ))}
          </ul>
          <button
            onClick={() => void supabase.auth.signOut()}
            className="w-full rounded-3xl bg-card px-4 py-3.5 text-left font-bold text-danger"
          >
            Sign out
          </button>
        </>
      )}

      {group === "budget" && (
        <div className="space-y-2">
          <Fold id="budget" title="Monthly budget" value={moneyWhole(monthlyBudget ?? DEFAULT_BUDGET)} open={openFold} onToggle={setOpenFold}>
            <section className="space-y-3 rounded-3xl bg-card p-5 ring-1 ring-line">
              <div>
                <h2 className="text-lg font-semibold">💰 Monthly budget</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  One amount for all your everyday spending each month, in SGD. Safe to spend and the Spending screen are
                  worked out from it. Trips don't count.
                </p>
              </div>
              <label className="block text-sm">
                <span className="text-ink-soft">My monthly budget (SGD)</span>
                <div className="mt-1 flex gap-2">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    inputMode="decimal"
                    value={budgetText}
                    onChange={(e) => setBudgetText(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl bg-bg px-3 py-2.5 ring-1 ring-line"
                    aria-label="Monthly budget in SGD"
                  />
                  <button
                    onClick={() => void changeMonthlyBudget()}
                    className="shrink-0 rounded-xl bg-accent px-4 py-2.5 font-semibold text-on-accent active:scale-[0.98]"
                  >
                    Save
                  </button>
                </div>
              </label>
              <p className="rounded-xl bg-bg px-3 py-2 text-sm">
                Current period: <b>{periodTitle(current, statementDay)}</b> · {periodRange(current)} ·{" "}
                {money(monthlyBudget ?? DEFAULT_BUDGET)} for the whole period
              </p>
              {budgetError && <p className="text-sm text-danger">{budgetError}</p>}
            </section>
          </Fold>
          <Fold id="period" title="Statement day" value={statementDay ? `The ${ordinal(statementDay)}` : "Calendar months"} open={openFold} onToggle={setOpenFold}>
            <section className="space-y-3 rounded-3xl bg-card p-5 ring-1 ring-line">
              <div>
                <h2 className="text-lg font-semibold">💳 Spending periods</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  Group your spending by calendar month, or by your credit card's billing cycle so totals match your bill.
                </p>
              </div>
              <label className="block text-sm">
                <span className="text-ink-soft">My statement is issued on</span>
                <select
                  value={statementDay ?? ""}
                  onChange={(e) => void changeStatementDay(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-bg px-3 py-2.5 ring-1 ring-line"
                >
                  <option value="">Calendar months (1st to month end)</option>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      The {ordinal(d)} of each month{d >= 29 ? " (or month end)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <p className="rounded-xl bg-bg px-3 py-2 text-sm">
                Current period: <b>{periodTitle(current, statementDay)}</b> · {periodRange(current)}
              </p>
              <p className="text-xs text-ink-faint">
                Find the statement date on your card bill or in the UOB app. A cycle is named after the month its statement
                comes out, so with the 14th, the “Nov bill” covers 15 Oct – 14 Nov.
              </p>
              {statementDay && (
                <div className="space-y-2 rounded-xl bg-bg px-3 py-3 text-sm">
                  <p className="text-ink-soft">
                    Statement came early? Start the next budget now. If yours moves around, set the statement day to the
                    latest it usually arrives and use this when it comes sooner.
                  </p>
                  {statementOut}
                  {endedEarly.endedEarly && (
                    <p className="flex items-center gap-2 text-ink-soft">
                      <span className="min-w-0 flex-1">
                        {periodTitle(endedEarly, statementDay)} ended early, on{" "}
                        {current.from.toLocaleDateString("en-SG", { day: "numeric", month: "short" })}.
                      </span>
                      <button
                        onClick={() => {
                          const { [endedEarly.key]: _undone, ...rest } = periodEnds;
                          void onPeriodEndsChange(rest).catch(() => setCycleError("Couldn't undo that. Try again?"));
                        }}
                        className="shrink-0 font-bold text-accent"
                      >
                        Undo
                      </button>
                    </p>
                  )}
                </div>
              )}
              {cycleError && <p className="text-sm text-danger">{cycleError}</p>}
            </section>
          </Fold>
          <Fold id="pots" title="Pots" value={count(pots.length, "pot")} open={openFold} onToggle={setOpenFold}>
            <section className="space-y-3 rounded-3xl bg-card p-5 ring-1 ring-line">
              <div>
                <h2 className="text-lg font-semibold">🫙 Pots</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  Smaller budgets inside your monthly one. A spending pot caps one category and fills from your real
                  spending. A saving pot is a target you top up yourself. New amounts apply from this month onwards; to
                  change just one month, use Manage on Home.
                </p>
              </div>

              {potsDraft.length === 0 ? (
                <p className="rounded-xl bg-bg px-3 py-2 text-sm text-ink-soft">No pots yet. Add your first one below.</p>
              ) : (
                <ul className="space-y-3">
                  {potsDraft.map((pot) => (
                    <li key={pot.id} className="space-y-2 rounded-2xl bg-bg p-3 ring-1 ring-line">
                      <div className="flex items-center gap-2">
                        <span className="text-xl">{pot.emoji}</span>
                        <input
                          value={pot.name}
                          onChange={(e) =>
                            setPotsDraft((d) => d.map((p) => (p.id === pot.id ? { ...p, name: e.target.value } : p)))
                          }
                          aria-label={`Name of pot ${pot.name}`}
                          className="min-w-0 flex-1 rounded-lg bg-card px-2 py-1.5 text-sm font-semibold ring-1 ring-line"
                        />
                        <button
                          onClick={() => {
                            if (window.confirm(`Delete the "${pot.name}" pot?`)) {
                              setPotsDraft((d) => d.filter((p) => p.id !== pot.id));
                            }
                          }}
                          aria-label={`Delete pot ${pot.name}`}
                          className="shrink-0 px-1 text-sm text-danger"
                        >
                          Delete
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="rounded-full bg-card px-2 py-1 text-xs font-semibold ring-1 ring-line">
                          {pot.kind === "spend" ? `Spending · ${pot.category}` : "Saving"}
                        </span>
                        <label className="flex items-center gap-1.5">
                          <span className="text-ink-soft">{pot.kind === "spend" ? "Cap" : "Target"} $</span>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            inputMode="decimal"
                            value={pot.amount}
                            onChange={(e) =>
                              setPotsDraft((d) =>
                                d.map((p) => (p.id === pot.id ? { ...p, amount: Number(e.target.value) || 0 } : p)),
                              )
                            }
                            aria-label={`${pot.kind === "spend" ? "Cap" : "Target"} for pot ${pot.name}`}
                            className="w-24 rounded-lg bg-card px-2 py-1.5 ring-1 ring-line"
                          />
                        </label>
                        {pot.kind === "save" && (
                          <label className="flex items-center gap-1.5">
                            <span className="text-ink-soft">Saved $</span>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              inputMode="decimal"
                              value={pot.saved}
                              onChange={(e) =>
                                setPotsDraft((d) =>
                                  d.map((p) => (p.id === pot.id ? { ...p, saved: Math.max(0, Number(e.target.value) || 0) } : p)),
                                )
                              }
                              aria-label={`Saved so far for pot ${pot.name}`}
                              className="w-24 rounded-lg bg-card px-2 py-1.5 ring-1 ring-line"
                            />
                          </label>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="space-y-2 rounded-2xl bg-bg p-3 ring-1 ring-line">
                <h3 className="text-sm font-semibold">Add a pot</h3>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Pot name, e.g. Coffee"
                    aria-label="New pot name"
                    className="min-w-0 flex-1 rounded-xl bg-card px-3 py-2 text-sm ring-1 ring-line"
                  />
                  <select
                    value={newKind}
                    onChange={(e) => setNewKind(e.target.value as PotKind)}
                    aria-label="New pot type"
                    className="rounded-xl bg-card px-2 py-2 text-sm ring-1 ring-line"
                  >
                    <option value="spend">Spending cap</option>
                    <option value="save">Saving target</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-2">
                  {newKind === "spend" ? (
                    <select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      aria-label="Category for the new pot"
                      className="rounded-xl bg-card px-2 py-2 text-sm ring-1 ring-line"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  ) : (
                    <select
                      value={newEmoji}
                      onChange={(e) => setNewEmoji(e.target.value)}
                      aria-label="Emoji for the new pot"
                      className="rounded-xl bg-card px-2 py-2 text-sm ring-1 ring-line"
                    >
                      {SAVE_EMOJIS.map((e) => (
                        <option key={e} value={e}>
                          {e}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="number"
                    min="1"
                    step="1"
                    inputMode="decimal"
                    value={newAmount}
                    onChange={(e) => setNewAmount(e.target.value)}
                    placeholder={newKind === "spend" ? "Cap ($)" : "Target ($)"}
                    aria-label={newKind === "spend" ? "Cap for the new pot" : "Target for the new pot"}
                    className="w-32 min-w-0 flex-1 rounded-xl bg-card px-3 py-2 text-sm ring-1 ring-line"
                  />
                  <button
                    onClick={addPot}
                    className="shrink-0 rounded-xl bg-accent px-4 py-2 font-semibold text-on-accent active:scale-[0.98]"
                  >
                    Add
                  </button>
                </div>
              </div>

              <button
                onClick={() => void savePots()}
                className="w-full rounded-2xl bg-accent px-4 py-3 font-semibold text-on-accent active:scale-[0.98]"
              >
                Save pots
              </button>
              {potsError && <p className="text-sm text-danger">{potsError}</p>}
            </section>
          </Fold>
          <Fold id="recurring" title="Recurring expenses" value={recurringExpenses.length ? String(recurringExpenses.length) : "None yet"} open={openFold} onToggle={setOpenFold}>
            <RecurringSettings rules={recurringExpenses} onSave={onRecurringSave} onDelete={onRecurringDelete} />
          </Fold>
        </div>
      )}

      {group === "cards" && <CardsSettings settings={cardSettings} onSave={onCardSettingsChange} />}

      {group === "alerts" && (
        <div className="space-y-2">
          <Fold id="capture" title="Phone token" value={info === undefined ? "" : info ? "On" : "Not set up"} open={openFold} onToggle={setOpenFold}>
            <section className="space-y-4 rounded-3xl bg-card p-5 ring-1 ring-line">
              <div>
                <h2 className="text-lg font-semibold">📲 Phone capture</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  Your phone forwards bank and payment notifications here. Spending lands in your Inbox to
                  confirm; OTPs, promos and incoming money are ignored.
                </p>
              </div>

              {info === undefined ? (
                <div className="h-12 animate-pulse rounded-2xl bg-bg" />
              ) : info === null ? (
                <button
                  onClick={() => void createToken()}
                  disabled={busy}
                  className="w-full rounded-2xl bg-accent px-4 py-3 font-semibold text-on-accent active:scale-[0.98] disabled:opacity-60"
                >
                  Create phone token
                </button>
              ) : (
                <>
                  <div className="text-sm text-ink-soft">
                    Token made {when(info.created_at)} ·{" "}
                    {info.last_used_at ? `last used ${when(info.last_used_at)}` : "not used yet"}
                  </div>
                  <CopyField label="Token" value={shownToken} canCopy={!!token} copied={copied} onCopy={copy} />
                  <div className="rounded-2xl bg-bg p-4 text-sm text-ink-soft">
                    <h3 className="font-semibold text-ink">If a bank alert says “Sensitive notification hidden”</h3>
                    <p className="mt-1">Android or the banking app redacted the text before MacroDroid could read it. Lazy Ledger cannot recover hidden amounts.</p>
                    <ol className="mt-2 list-decimal space-y-1 pl-5">
                      <li>Allow sensitive notification content on the Android lock screen.</li>
                      <li>Allow transaction details/previews in the bank app’s notification settings.</li>
                      <li>Confirm MacroDroid has Notification Access and battery use set to Unrestricted.</li>
                      <li>If the bank always redacts alerts, use Quick Add or enter the transaction manually.</li>
                    </ol>
                  </div>
                  <div className="flex gap-2 text-sm font-medium">
                    <button
                      onClick={() => void createToken()}
                      disabled={busy}
                      className="rounded-xl bg-bg px-3 py-2 ring-1 ring-line"
                    >
                      New token
                    </button>
                    <button onClick={() => void turnOff()} className="rounded-xl px-3 py-2 text-danger">
                      Turn off
                    </button>
                  </div>
                </>
              )}
            </section>
          </Fold>
          {info && (
            <>
          <Fold id="email" title="Email receipts" value={"Gmail script"} open={openFold} onToggle={setOpenFold}>
              <section className="space-y-4 rounded-3xl bg-card p-5 ring-1 ring-line">
                <div>
                  <h2 className="text-lg font-semibold">✉️ Email receipts (Grab, Shopee, UOB)</h2>
                  <p className="mt-1 text-sm text-ink-soft">
                    A small script in your own Gmail checks for new receipts every 10 minutes and sends them to your Inbox.
                    Free, no app to install, and it keeps running when your phone is off.
                  </p>
                </div>
                {token ? (
                  <CopyField label="Your script (token included)" value={gmailScript(token)} copied={copied} onCopy={copy} preview />
                ) : (
                  <p className="rounded-xl bg-bg px-3 py-2 text-sm">
                    This device doesn't hold your token, so it can't fill in the script. Open Settings on the device where
                    you made it, or tap <b>New token</b> above (MacroDroid would then need the new one too).
                  </p>
                )}
                <ol className="list-decimal space-y-2 pl-5 text-sm">
                  <li>
                    On a computer, open <b>script.google.com</b> signed in to the Gmail that gets your receipts, and click{" "}
                    <b>New project</b>.
                  </li>
                  <li>Delete the sample code, paste the script, and press <b>Save</b> (💾).</li>
                  <li>
                    In the toolbar's function menu pick <b>setup</b>, then <b>Run</b>. Google asks for permission: choose your
                    account → <b>Advanced</b> → <b>Go to … (unsafe)</b> → <b>Allow</b>. It says “unsafe” only because it's your
                    own script, not a published app.
                  </li>
                  <li>That's it. Each email it sends shows up under Recent captures below, with what the app did with it.</li>
                </ol>
                <div className="rounded-2xl bg-bg p-4 text-sm text-ink-soft">
                  <h3 className="font-semibold text-ink">Get UOB card alerts by email too</h3>
                  <p className="mt-1">
                    UOB TMRW → Services → Notification settings (or UOB Personal Internet Banking → Account Services → Manage
                    Notifications): set card transaction alerts to <b>email</b> with a threshold of <b>S$1</b>. Every card
                    charge then reaches your Inbox through this script, no MacroDroid needed.
                  </p>
                </div>
              </section>
          </Fold>
          <Fold id="macrodroid" title="MacroDroid" value={"Optional"} open={openFold} onToggle={setOpenFold}>
              <section className="space-y-4 rounded-3xl bg-card p-5 ring-1 ring-line">
                <h2 className="text-lg font-semibold">🤖 Optional: MacroDroid</h2>
                <ol className="list-decimal space-y-3 pl-5 text-sm">
                  <li>
                    Install <b>MacroDroid</b> from the Play Store and open it.
                  </li>
                  <li>
                    <b>Add Macro</b> → add a <b>Notification</b> trigger (search “Notification”) →{" "}
                    <b>Notification Received</b>. Pick your bank and wallet apps (UOB TMRW, DBS, OCBC, GrabPay,
                    YouTrip, Revolut…), any content. Allow notification access when asked. Travel wallets are fine:
                    foreign charges are converted to SGD and, during a trip, filed under it.
                  </li>
                  <li>
                    Add the <b>HTTP Request</b> action (search “HTTP”) and set:
                    <div className="mt-2 space-y-2">
                      <CopyField label="Method" value="POST" copied={copied} onCopy={copy} />
                      <CopyField label="URL" value={CAPTURE_URL} copied={copied} onCopy={copy} />
                      <CopyField label="Header name" value="Authorization" copied={copied} onCopy={copy} />
                      <CopyField
                        label="Header value"
                        value={`Bearer ${shownToken}`}
                        canCopy={!!token}
                        copied={copied}
                        onCopy={copy}
                      />
                      <CopyField
                        label="Body (content type text/plain)"
                        value={MACRODROID_BODY}
                        copied={copied}
                        onCopy={copy}
                      />
                    </div>
                    <p className="mt-2 text-xs text-ink-soft">
                      The words in curly braces are MacroDroid “magic text”. If pasting doesn't work, insert
                      notification app name, title and text from the magic text (…) button, one per line.
                    </p>
                  </li>
                  <li>
                    Save the macro. In Android settings, set MacroDroid's battery use to <b>Unrestricted</b> so it
                    keeps running in the background.
                  </li>
                  <li>Run a simulation below, then buy something small and watch it arrive 🎯</li>
                </ol>
              </section>
          </Fold>
          <Fold id="log" title="Recent captures" value={log.length ? String(log.length) : "None yet"} open={openFold} onToggle={setOpenFold}>
              <section className="space-y-3 rounded-3xl bg-card p-5 ring-1 ring-line">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold">📜 Recent captures</h2>
                  <button onClick={() => void load()} className="text-sm font-medium text-accent">
                    Refresh
                  </button>
                </div>
                {log.length ? (
                  <ul className="divide-y divide-line">
                    {log.map((l) => (
                      <li key={l.id} className="space-y-1 py-2.5">
                        <div className="flex items-center gap-2 text-xs">
                          <span
                            className={`font-semibold ${
                              l.outcome === "pending" ? "text-good" : l.outcome === "error" ? "text-danger" : "text-ink-soft"
                            }`}
                          >
                            {l.outcome === "pending"
                              ? `✓ Sent to Inbox${l.detail ? ` · ${l.detail}` : ""}`
                              : l.outcome === "error"
                                ? `⚠️ Error · ${l.detail}`
                                : `⏭ Ignored · ${l.detail}`}
                          </span>
                          <span className="flex-1" />
                          <span className="text-ink-faint">{when(l.created_at)}</span>
                        </div>
                        <p className="line-clamp-3 font-mono text-xs whitespace-pre-line text-ink-soft">{l.raw_input}</p>
                        {l.outcome !== "pending" &&
                          l.raw_input !== "(empty)" &&
                          (rescued.includes(l.id) ? (
                            <p className="text-xs font-medium text-good">Added to Inbox ✓</p>
                          ) : (
                            <button
                              onClick={() => void addAnyway(l)}
                              className="rounded-xl bg-bg px-3 py-1.5 text-xs font-semibold ring-1 ring-line"
                            >
                              Add to Inbox anyway
                            </button>
                          ))}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ink-soft">
                    Nothing yet. Every notification your phone sends shows up here with what happened to it, for 14 days.
                  </p>
                )}
              </section>
          </Fold>
            </>
          )}
          <Fold id="merchants" title="Merchants I remember" value={rules.length ? String(rules.length) : "None yet"} open={openFold} onToggle={setOpenFold}>
            <section className="space-y-3 rounded-3xl bg-card p-5 ring-1 ring-line">
              <h2 className="text-lg font-semibold">🏷️ Merchants I remember</h2>
              {rules.length ? (
                <ul className="divide-y divide-line">
                  {rules.map((r) => (
                    <li key={r.merchant_key} className="flex items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate">
                          {CATEGORY_EMOJI[r.category] ?? "📦"} {r.display_name}
                        </div>
                        <div className="truncate font-mono text-xs text-ink-faint">{r.example ?? r.merchant_key}</div>
                      </div>
                      <button
                        onClick={() => void forget(r)}
                        aria-label={`Forget ${r.display_name}`}
                        className="px-2 text-ink-faint"
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-soft">
                  Rename or recategorise a captured charge once (say “GRAB*A-6XYZ” → Grab, Transport) and every
                  future charge from that merchant arrives already sorted.
                </p>
              )}
            </section>
          </Fold>
        </div>
      )}

      {group === "look" && (
        <div className="space-y-2">
          <Fold id="theme" title="Theme" value={{ system: "System", light: "Light", dark: "Dark" }[theme]} open={openFold} onToggle={setOpenFold}>
            <section className="space-y-3 rounded-3xl bg-card p-5 ring-1 ring-line">
              <h2 className="text-lg font-semibold">🎨 Appearance</h2>
              <div className="flex gap-1 rounded-full bg-bg p-1 text-sm">
                {THEMES.map((t) => (
                  <button
                    key={t.value}
                    onClick={() => {
                      applyTheme(t.value);
                      setTheme(t.value);
                    }}
                    className={`flex-1 rounded-full px-3 py-1.5 font-medium transition ${
                      theme === t.value ? "bg-card shadow-sm" : "text-ink-soft"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </section>
          </Fold>
          <Fold id="layout" title="Home layout" value={homeLayout.hidden.length ? `${homeLayout.hidden.length} hidden` : "All showing"} open={openFold} onToggle={setOpenFold}>
            <HomeLayoutSettings layout={homeLayout} onChange={onHomeLayoutChange} onArrange={onArrangeHome} />
          </Fold>
          <Fold id="colours" title="Category colours" value={CATEGORIES.some((c) => categoryColours[c] && categoryColours[c] !== DEFAULT_COLOURS[c]) ? "Custom" : "Default"} open={openFold} onToggle={setOpenFold}>
            <CategoryColours colours={categoryColours} onChange={onCategoryColoursChange} />
          </Fold>
          <Fold id="sound" title="Sounds and vibration" value={""} open={openFold} onToggle={setOpenFold}>
            <FeedbackSettings />
          </Fold>
        </div>
      )}

      {group === "advanced" && (
        <div className="space-y-2">
          <Fold id="simulate" title="Send a test alert" value={""} open={openFold} onToggle={setOpenFold}>
            <section className="space-y-3 rounded-3xl bg-card p-5 ring-1 ring-line">
              <h2 className="text-lg font-semibold">🧪 Simulate a capture</h2>
              <p className="text-sm text-ink-soft">
                Sends a sample alert through the same path as your phone and checks what happens.
                {!token && " This device doesn't hold the phone token, so it signs in with your login instead."}
              </p>
              {SIMULATIONS.map((sim) => (
                <button
                  key={sim.id}
                  onClick={() => void sendTest(sim)}
                  disabled={busy}
                  className="w-full rounded-2xl bg-bg px-4 py-3 text-left text-sm font-semibold ring-1 ring-line active:scale-[0.98] disabled:opacity-60"
                >
                  {sim.label}
                </button>
              ))}
              {busy && <p className="text-sm text-ink-soft">Sending…</p>}
              {result && (
                <p className={`text-sm ${result.ok ? "text-good" : "text-danger"}`}>
                  {result.ok ? "✓ " : "✕ "}
                  {result.text}
                </p>
              )}
            </section>
          </Fold>
          <Fold id="smoothness" title="Screen refresh rate" value={""} open={openFold} onToggle={setOpenFold}>
            <Smoothness />
          </Fold>
        </div>
      )}
    </div>
  );
}

function CopyField({
  label,
  value,
  canCopy = true,
  copied,
  onCopy,
  preview = false,
}: {
  label: string;
  value: string;
  canCopy?: boolean;
  /** Long values (the Gmail script): show a scrollable excerpt, copy the whole thing. */
  preview?: boolean;
  copied: string | null;
  onCopy: (label: string, value: string) => void;
}) {
  return (
    <div className="rounded-xl bg-bg px-3 py-2">
      <div className="flex items-center justify-between text-xs text-ink-faint">
        <span>{label}</span>
        {canCopy && (
          <button type="button" onClick={() => onCopy(label, value)} className="font-semibold text-accent">
            {copied === label ? "Copied ✓" : "Copy"}
          </button>
        )}
      </div>
      {preview ? (
        <pre className="mt-1 max-h-40 overflow-auto font-mono text-[11px] leading-snug whitespace-pre text-ink-soft">
          {value}
        </pre>
      ) : (
        <div className="mt-0.5 font-mono text-xs break-all whitespace-pre-line select-all">{value}</div>
      )}
    </div>
  );
}

/**
 * Shows the frame rate this page actually gets. Some Android skins (ColorOS, OxygenOS)
 * run Chrome at 120 Hz but cap installed web apps at 60 Hz, which makes animations
 * feel less smooth in the app than in the browser.
 */
function Smoothness() {
  const fps = useFrameRate();
  const installed = isInstalledApp();
  const capped = fps !== null && fps <= 65;

  return (
    <section className="space-y-3 rounded-3xl bg-card p-5 ring-1 ring-line">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">📱 Smoothness</h2>
        <span className="shrink-0 rounded-full bg-bg px-3 py-1 text-sm font-bold tabular-nums ring-1 ring-line">
          {fps === null ? "measuring…" : `${fps} fps`}
        </span>
      </div>
      <p className="text-sm text-ink-soft">
        How often your screen redraws in {installed ? "the installed app" : "this browser tab"}. Higher is smoother.
      </p>
      {installed && capped && (
        <div className="space-y-2 rounded-2xl bg-bg p-4 text-sm">
          <p>
            Your phone is running the app at 60 fps. Some phones, including OPPO and OnePlus, cap installed web apps
            lower than Chrome. To get the full rate:
          </p>
          <ul className="list-disc space-y-1 pl-5 text-ink-soft">
            <li>
              Settings → Display &amp; brightness → <b>Screen refresh rate</b> → <b>High</b>, or set Lazy Ledger to the
              highest rate if your phone has per-app options.
            </li>
            <li>
              Long-press the app icon → App info → Battery → <b>Unrestricted</b>. Power saving also caps the rate.
            </li>
            <li>
              Check App info says the app comes from <b>Chrome</b>. If not, uninstall it and reinstall from Chrome
              (⋮ → Install app).
            </li>
          </ul>
        </div>
      )}
      {!installed && (
        <p className="text-xs text-ink-faint">
          Open the installed app and check here again to compare. If the app reads lower, your phone is capping it.
        </p>
      )}
    </section>
  );
}
