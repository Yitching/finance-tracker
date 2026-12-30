import { useState } from "react";
import { entryLabel, type OutboxEntry } from "../lib/outbox";
import { dayLabel } from "../lib/money";
import { isOffline } from "../lib/net";
import type { LedgerProblem } from "../lib/useLedger";
import { Icon } from "./Icons";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function when(ms: number) {
  const iso = new Date(ms).toISOString();
  const time = new Date(ms).toLocaleTimeString("en-SG", { hour: "numeric", minute: "2-digit" }).replace(/\s/g, "\u00a0");
  const day = dayLabel(iso);
  return day === "Today" ? time : `${day}, ${time}`;
}

function Retry({ label, onTry }: { label: string; onTry: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void onTry().finally(() => setBusy(false));
      }}
      className="shrink-0 rounded-full px-3 py-2 text-sm font-bold text-accent ring-1 ring-line transition active:scale-95 disabled:opacity-60"
    >
      {busy ? "Trying…" : label}
    </button>
  );
}

/** Says when the numbers on screen are old, or that there are none to show. */
export function LoadNotice({ problem, asOf, onTry }: { problem: LedgerProblem; asOf: number | null; onTry: () => Promise<unknown> }) {
  if (!problem) return null;
  const title = problem === "error" ? "Couldn't load your expenses" : isOffline() ? "You're offline" : "Can't connect right now";
  return (
    <section role="status" className="flex items-center gap-3 rounded-3xl bg-card px-4 py-3">
      <p className="min-w-0 flex-1 text-sm text-ink-soft">
        <b className="block text-base text-ink">{title}</b>
        {asOf === null
          ? "Your totals will show once they load. You can still log expenses."
          : `Showing your expenses from ${when(asOf)}.`}
      </p>
      <Retry label="Try again" onTry={onTry} />
    </section>
  );
}

/** Expenses kept on this phone until they can be sent. They aren't in any total yet, so it says so. */
export function WaitingList({
  entries,
  offline,
  onSend,
  onEdit,
  onRemove,
}: {
  entries: OutboxEntry[];
  offline: boolean;
  onSend: () => Promise<unknown>;
  onEdit: (e: OutboxEntry) => void;
  onRemove: (e: OutboxEntry) => void;
}) {
  if (!entries.length) return null;
  return (
    <section aria-label="Waiting to be added" className="rounded-3xl bg-card px-4 pt-3 pb-1">
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-ink-soft">
          <b className="block text-base text-ink">{plural(entries.length, "entry", "entries")} waiting to be added</b>
          Kept on this phone. Not in your totals yet.
        </p>
        {!offline && <Retry label="Add now" onTry={onSend} />}
      </div>
      <ul className="mt-2 divide-y divide-line">
        {entries.map((e) => (
          <li key={e.id} className="flex items-center gap-1 py-1">
            <button onClick={() => onEdit(e)} className="min-w-0 flex-1 py-1.5 text-left active:opacity-70">
              <span className="block font-medium break-words">{entryLabel(e)}</span>
              <span className={`block text-xs ${e.problem ? "text-danger" : "text-ink-soft"}`}>
                {e.problem ? `${e.problem}. Tap to edit.` : dayLabel(e.spentAt ?? e.at)}
              </span>
            </button>
            <button
              onClick={() => onRemove(e)}
              aria-label={`Remove ${entryLabel(e)}`}
              className="grid size-10 shrink-0 place-items-center rounded-full text-ink-soft active:bg-bg"
            >
              <Icon name="close" className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
