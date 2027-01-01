import { useState, type ReactNode } from "react";
import { money, moneyWhole } from "../lib/money";
import { periodTitle, type Period } from "../lib/period";
import { tomorrowAllowance, type SafeToSpend as Safe } from "../lib/safeToSpend";
import { targetOutlook, type DailyTarget } from "../lib/recovery";

/** "$20" for whole amounts, "$12.50" otherwise. */
const amt = (n: number) => (Number.isInteger(n) ? moneyWhole(n) : money(n));

/**
 * Home hero: one number, what you can still spend today and stay on budget.
 * Money left before today, spread over the days left, minus what you've logged today.
 * Under it: the month at a glance. Tap the number for what's held back, and a "what if"
 * slider that shows how tomorrow's share changes before you buy something.
 */
export function SafeToSpend({
  safe: s,
  period,
  statementDay,
  budget,
  nextBudget,
  onOpenBudget,
  onManageBills,
  statementOut,
  recovery,
  target,
}: {
  safe: Safe | null;
  period: Period;
  statementDay: number | null;
  budget: number;
  /** What the next period starts with; months can differ. */
  nextBudget: number;
  onOpenBudget: () => void;
  /** Where you choose which recurring expenses count in the day. */
  onManageBills: () => void;
  /** "Statement's out" control, shown in the last week of a billing cycle. */
  statementOut?: ReactNode;
  /** Recovery plans: paying an over-budget month back over the next 1–3 months. */
  recovery?: {
    /** Taken off this period's budget by an earlier month's plan. */
    off: number;
    /** This period's own plan, if you've made one. */
    plan: { months: number; perMonth: number } | null;
    /** Choices for a new plan, e.g. 3 months: $58 off each, budget $1,142. */
    options: { months: 1 | 2 | 3; perMonth: number; budgetAfter: number }[];
    /** When the next budget starts, e.g. "January". */
    nextLabel: string;
    onStart: (months: 1 | 2 | 3) => void;
    onCancel: () => void;
  };
  /** Daily targets for the rest of an over-budget month (weekdays / weekends). */
  target?: { value: DailyTarget | null; onChange: (t: DailyTarget | null) => void };
}) {
  const [whatIfOpen, setWhatIfOpen] = useState(false);
  const [extra, setExtra] = useState(0);
  const [planOpen, setPlanOpen] = useState(false);
  const [targetDraft, setTargetDraft] = useState<{ weekday: string; weekend: string } | null>(null);
  if (!s) return null;

  const nextStart = period.to.toLocaleDateString("en-SG", { day: "numeric", month: "short" });
  const used = Math.min(1, budget > 0 ? s.total / budget : 0);
  const over = s.total > budget;
  const tomorrow = tomorrowAllowance(s, budget, extra);
  const sliderMax = Math.max(50, Math.ceil((s.allowance * 3) / 10) * 10);

  // The big number always answers "how much can I spend today?". Over today's share, it's a
  // signed amount ("−$6.29 over today") so it can't be mistaken for money left, and tomorrow's
  // (smaller) share is a line underneath rather than the headline.
  // Over for the whole month beats over for today: once the month's budget is gone, today's
  // share doesn't mean anything any more.
  const overToday = !over && !s.budgetGone && s.safeToday < 0;
  const tomorrowShare = overToday ? tomorrowAllowance(s, budget, 0) : null;
  const [big, suffix] = over
    ? [`−${money(s.total - budget)}`, "over this month"]
    : s.budgetGone
      ? [money(0), "left"]
      : overToday
        ? [`−${money(-s.safeToday)}`, "over today"]
        : [money(s.safeToday), null];
  // On a good day one short phrase beside the number says it all.
  const calm = !over && !s.budgetGone && !overToday;
  const sub = over
    ? `Your next budget starts on ${nextStart}. Until then, every dollar adds to the overspend.`
    : s.budgetGone
      ? `The rest of the budget is held for bills. A fresh ${amt(nextBudget)} starts on ${nextStart}.`
      : overToday
        ? tomorrowShare !== null
          ? `You've spent ${money(s.spentToday)} of today's ${money(s.allowance)}. Tomorrow's share is ${money(tomorrowShare)}.`
          : `You've spent ${money(s.spentToday)} of today's ${money(s.allowance)}. A fresh ${amt(nextBudget)} starts on ${nextStart}.`
        : s.spentToday > 0
          ? `left of today's ${money(s.allowance)}`
          : "nothing logged yet";

  // Over for the month, with a daily target: the headline becomes today's target, since
  // "how much is left this month" no longer helps. The overspend moves to the line below.
  const goal = over && target?.value ? targetOutlook(target.value, period.to) : null;
  let label = "Safe to spend today";
  let headline: [string, string | null] = [big, suffix];
  let line = sub;
  if (goal && target?.value) {
    const left = goal.today - s.spentToday;
    label = `Today's target · ${goal.weekend ? "weekend" : "weekday"}`;
    headline = left >= 0 ? [money(left), "left today"] : [`−${money(-left)}`, "over today's target"];
    const endsOver = s.total + s.committed - budget + Math.max(0, goal.rest - s.spentToday);
    line = `${amt(target.value.weekday)} on weekdays, ${amt(target.value.weekend)} on weekends until ${nextStart}. You're ${money(s.total - budget)} over this month; sticking to it ends the month about ${moneyWhole(endsOver)} over.`;
  }
  const canOpen = !over && !s.budgetGone && tomorrow !== null;
  const open = canOpen && whatIfOpen;
  const Top = canOpen ? "button" : "div";
  const saveTarget = () => {
    if (!targetDraft || !target) return;
    const wd = Number(targetDraft.weekday);
    const we = Number(targetDraft.weekend);
    if (!Number.isFinite(wd) || wd < 0 || !Number.isFinite(we) || we < 0 || targetDraft.weekday === "" || targetDraft.weekend === "") return;
    target.onChange({ weekday: Math.round(wd * 100) / 100, weekend: Math.round(we * 100) / 100 });
    setTargetDraft(null);
  };

  return (
    <section className="bg-pop-gradient animate-fade-up rounded-3xl p-4 text-on-pop shadow-lg shadow-pink-200/60 dark:shadow-none">
      <Top
        {...(canOpen && { onClick: () => setWhatIfOpen((o) => !o), "aria-expanded": open })}
        className="block w-full text-left"
      >
        <span className="flex items-center gap-2">
          <span className="text-sm font-bold text-on-pop">{label}</span>
          <span className="flex-1" />
          <span className="text-xs text-on-pop">
            {s.daysLeft} day{s.daysLeft === 1 ? "" : "s"} left
          </span>
          {canOpen && (
            <svg viewBox="0 0 12 12" className={`size-3 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
              <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </span>
        <span className="animate-pop mt-0.5 flex flex-wrap items-baseline gap-x-2.5">
          <span className="font-display text-[2.5rem] leading-[1.15] font-extrabold tracking-tight tabular-nums">{headline[0]}</span>
          {headline[1] && <span className="text-base font-bold text-on-pop">{headline[1]}</span>}
          {calm && <span className="text-sm text-on-pop tabular-nums">{line}</span>}
        </span>
      </Top>
      {!calm && <p className="mt-1 text-sm text-on-pop">{line}</p>}

      {s.billsToday > 0 && (
        <p className="mt-1 text-xs text-on-pop">
          {money(s.billsToday)} of bills today: counted in your month, not in today.{" "}
          <button onClick={onManageBills} className="font-bold underline underline-offset-4">
            Change
          </button>
        </p>
      )}

      {/* Over for the month: set what you'll spend each day until it ends (weekdays / weekends). */}
      {target && over && (
        <div className="mt-3 rounded-2xl bg-black/15 p-3 text-sm">
          {targetDraft ? (
            <div className="animate-fade-up space-y-2">
              <p>
                <b>Daily target</b> until {nextStart}:
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(["weekday", "weekend"] as const).map((k) => (
                  <label key={k} className="text-xs font-bold">
                    {k === "weekday" ? "Weekdays" : "Weekends (Sat, Sun)"}
                    <span className="mt-1 flex items-center rounded-xl bg-pop-chip px-3 py-2 text-base text-pop-chip-ink">
                      $
                      <input
                        value={targetDraft[k]}
                        onChange={(e) => setTargetDraft({ ...targetDraft, [k]: e.target.value })}
                        inputMode="decimal"
                        placeholder={k === "weekday" ? "20" : "40"}
                        aria-label={k === "weekday" ? "Weekday target" : "Weekend target"}
                        className="w-full bg-transparent pl-1 font-bold tabular-nums outline-none placeholder:text-pop-chip-ink/60"
                      />
                    </span>
                  </label>
                ))}
              </div>
              <div className="flex items-center gap-3">
                {target.value && (
                  <button
                    onClick={() => {
                      target.onChange(null);
                      setTargetDraft(null);
                    }}
                    className="text-xs font-bold underline underline-offset-4"
                  >
                    Remove target
                  </button>
                )}
                <span className="flex-1" />
                <button onClick={() => setTargetDraft(null)} className="text-xs font-bold text-on-pop">
                  Cancel
                </button>
                <button
                  onClick={saveTarget}
                  className="rounded-full bg-pop-chip px-4 py-1.5 text-xs font-bold text-pop-chip-ink transition active:scale-95"
                >
                  Save target
                </button>
              </div>
            </div>
          ) : target.value ? (
            <div className="flex items-center gap-3">
              <p className="min-w-0 flex-1">
                Aiming for <b>{amt(target.value.weekday)}</b> a weekday and <b>{amt(target.value.weekend)}</b> a weekend
                day.
              </p>
              <button
                onClick={() => setTargetDraft({ weekday: String(target.value!.weekday), weekend: String(target.value!.weekend) })}
                className="shrink-0 text-xs font-bold underline underline-offset-4"
              >
                Edit
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <p className="min-w-0 flex-1">Still need to eat. Set what you'll spend each day until {nextStart}?</p>
              <button
                onClick={() => setTargetDraft({ weekday: "", weekend: "" })}
                className="shrink-0 rounded-full bg-pop-chip px-3 py-1.5 text-xs font-bold text-pop-chip-ink transition active:scale-95"
              >
                Set a daily target
              </button>
            </div>
          )}
        </div>
      )}

      {/* Over for the whole month: pay it back over the next 1–3 months instead of just showing red. */}
      {recovery && over && (
        <div className="mt-3 rounded-2xl bg-black/15 p-3 text-sm">
          {recovery.plan ? (
            <div className="flex items-start gap-3">
              <p className="min-w-0 flex-1">
                <b>Recovery plan on.</b> {money(recovery.plan.perMonth)} off each of the next{" "}
                {recovery.plan.months === 1 ? "month" : `${recovery.plan.months} months`}, starting {recovery.nextLabel}. It
                keeps counting until {nextStart}.
              </p>
              <button onClick={recovery.onCancel} className="shrink-0 text-xs font-bold underline underline-offset-4">
                Change
              </button>
            </div>
          ) : planOpen ? (
            <div className="animate-fade-up space-y-2">
              <p>
                <b>Pay {money(s.total - budget)} back</b> by lowering your next budgets a little:
              </p>
              <div className="grid grid-cols-3 gap-2">
                {recovery.options.map((o) => (
                  <button
                    key={o.months}
                    onClick={() => {
                      recovery.onStart(o.months);
                      setPlanOpen(false);
                    }}
                    className="rounded-xl bg-pop-chip px-2 py-2 text-center text-pop-chip-ink transition active:scale-95"
                  >
                    <span className="block text-xs font-bold">
                      {o.months} month{o.months === 1 ? "" : "s"}
                    </span>
                    <span className="block font-display text-lg font-extrabold tabular-nums">−{moneyWhole(o.perMonth)}</span>
                    <span className="block text-[11px] text-pop-chip-ink tabular-nums">budget {moneyWhole(o.budgetAfter)}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-on-pop">Starts {recovery.nextLabel}. Anything else you spend before {nextStart} is added to it.</p>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <p className="min-w-0 flex-1">Spread the overspend over the next few months?</p>
              <button
                onClick={() => setPlanOpen(true)}
                className="shrink-0 rounded-full bg-pop-chip px-3 py-1.5 text-xs font-bold text-pop-chip-ink transition active:scale-95"
              >
                Make a recovery plan
              </button>
            </div>
          )}
        </div>
      )}

      <div className="mt-2 flex flex-col-reverse">
        <div className="mt-1.5 flex items-baseline justify-between gap-2 text-xs text-on-pop">
          <button
            onClick={onOpenBudget}
            aria-label={`${periodTitle(period, statementDay)}: ${moneyWhole(s.total)} of ${moneyWhole(budget)}. Change budget`}
            className="-my-2 min-w-0 truncate py-2 text-left underline decoration-on-pop/40 underline-offset-4"
          >
            {moneyWhole(s.total)} of {moneyWhole(budget)} this {statementDay ? "bill" : "month"}
          </button>
          {s.projected !== null && (
            <span className="shrink-0 tabular-nums">On pace for {moneyWhole(s.projected)}</span>
          )}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-on-pop/30" aria-hidden>
          <div
            className="h-full rounded-full bg-on-pop"
            style={{ width: `${used * 100}%`, transition: "width 0.8s cubic-bezier(0.22, 1, 0.36, 1)" }}
          />
        </div>
      </div>

      {open && (
        <div className="animate-fade-up mt-3 rounded-2xl bg-black/15 p-3">
          <p className="text-sm font-bold">What if I spend more today?</p>
          <input
            type="range"
            min={0}
            max={sliderMax}
            step={5}
            value={extra}
            onChange={(e) => setExtra(Number(e.target.value))}
            aria-label="Extra spend today"
            className="range-on-pop mt-1 w-full"
          />
          <div className="mt-1 flex items-baseline justify-between gap-2 text-sm">
            <span>
              Extra <b className="text-lg tabular-nums">{moneyWhole(extra)}</b>
            </span>
            <span className="text-right">
              Tomorrow's share <b className="text-lg tabular-nums">{money(tomorrow)}</b>
            </span>
          </div>
        </div>
      )}
      {/* What the number already leaves out: with the rest of the detail, or always if there's nothing to open. */}
      {(open || !canOpen) && s.committed > 0 && !s.budgetGone && (
        <p className="mt-2 text-xs text-on-pop">{money(s.committed)} held back for bills due before {nextStart}.</p>
      )}
      {(open || !canOpen) && recovery && recovery.off > 0 && (
        <p className="mt-2 text-xs text-on-pop">
          This month's budget is {moneyWhole(budget)}: {money(recovery.off)} off to pay back an earlier month.
        </p>
      )}
      {statementOut && s.daysLeft <= 7 && <div className="mt-3">{statementOut}</div>}
    </section>
  );
}
