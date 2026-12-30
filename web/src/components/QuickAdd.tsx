import { useEffect, useMemo, useRef, useState } from "react";
import { dateValue, dayLabel, onDay } from "../lib/money";
import { looksLikeQuestion } from "../lib/question";
import { CATEGORY_EMOJI, type Remembered } from "../lib/types";
import { Chips } from "./Chips";
import { DayPicker } from "./DayPicker";

// Minimal typing for the browser Speech API (Chrome on Android exposes the webkit one).
type SpeechRec = {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecCtor = new () => SpeechRec;

const SpeechRecognition: SpeechRecCtor | undefined =
  (window as unknown as { SpeechRecognition?: SpeechRecCtor }).SpeechRecognition ??
  (window as unknown as { webkitSpeechRecognition?: SpeechRecCtor }).webkitSpeechRecognition;

type Props = {
  /** Text to put back in the box, e.g. an entry to fix. `n` changes each time. */
  draft: { text: string; n: number } | null;
  /** False = not logged: the text goes back in the box. */
  onSubmit: (text: string) => Promise<boolean>;
  /** Log a remembered item straight away, no AI. */
  onRemembered: (item: string, amount: number, category: string) => Promise<boolean>;
  onPhoto: (file: File) => Promise<void>;
  onStatement: (file: File) => Promise<void>;
  /** Log one of your usuals with one tap. */
  onUsual: (m: Remembered) => void;
  /** Show the usuals straight away, not only once the box is tapped. */
  usualsOpen?: boolean;
  memory: Remembered[];
  busy: boolean;
  /** The day new entries go on, "YYYY-MM-DD"; null means today. */
  day: string | null;
  onDayChange: (day: string | null) => void;
  /** While a trip is on: a pill that files new entries under it (tap to log as everyday). */
  trip?: { emoji: string; name: string; on: boolean; onToggle: () => void } | null;
  /** What new entries are paid with, once you've added cards. `chosen`: a card id, "none", or null = not said. */
  pay?: { cards: { id: string; name: string }[]; chosen: string | null; onChoose: (card: string | null) => void } | null;
};

/**
 * The one remembered item this text means, if it's a single item with no price:
 * "kopi" → Kopi, "chick" → Chicken Rice. Anything with a number, a comma or
 * "and" goes to the AI instead, and so does a question ("what kopi…").
 */
function matchMemory(text: string, memory: Remembered[]) {
  const q = text.trim().toLowerCase();
  if (q.length < 2 || /[\d,]|\band\b/.test(q) || looksLikeQuestion(q)) return null;
  // memory is sorted by use_count, so a prefix match picks the one you buy most
  return memory.find((m) => m.item_key === q) ?? memory.find((m) => m.item_key.startsWith(q)) ?? null;
}

export function QuickAdd({ draft, onSubmit, onRemembered, onPhoto, onStatement, onUsual, usualsOpen = false, memory, busy, day, onDayChange, trip, pay }: Props) {
  const [text, setText] = useState(draft?.text ?? "");
  const [listening, setListening] = useState(false);
  // Opened by a tap, not by focus: the box takes focus by itself when the app opens.
  const [usuals, setUsuals] = useState(usualsOpen);
  const [paying, setPaying] = useState(false);
  // An amount you've edited, tied to the item it was edited for.
  const [edited, setEdited] = useState<{ key: string; value: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const statementRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<SpeechRec | null>(null);

  const match = useMemo(() => matchMemory(text, memory), [text, memory]);
  const amount = match
    ? edited?.key === match.item_key
      ? edited.value
      : match.last_amount.toFixed(2)
    : "";

  const payLabel = pay?.chosen === "none" ? "Cash" : pay?.cards.find((c) => c.id === pay.chosen)?.name;

  // Open straight into typing — no taps needed.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const [seen, setSeen] = useState(draft?.n);
  if (draft && draft.n !== seen) {
    setSeen(draft.n);
    setText(draft.text);
  }

  async function submit(value = text) {
    const v = value.trim();
    if (!v || busy) return;
    if (match && value === text) {
      const n = Number(amount);
      if (!Number.isFinite(n) || n <= 0) return;
      setText("");
      setEdited(null);
      if (!(await onRemembered(match.display_name, n, match.category))) setText((t) => t || v);
    } else {
      setText("");
      if (!(await onSubmit(v))) setText((t) => t || v); // unless you've started another
    }
    inputRef.current?.focus();
  }

  function toggleMic() {
    if (!SpeechRecognition) return;
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new SpeechRecognition();
    rec.lang = "en-SG";
    rec.interimResults = false;
    rec.onresult = (e) => {
      const said = e.results[0]?.[0]?.transcript ?? "";
      setText(said);
      void submit(said);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className={`rounded-3xl bg-card p-2 shadow-[0_10px_40px_-8px_rgba(255,122,89,0.55)] ring-1 ring-line transition-shadow focus-within:shadow-[0_12px_48px_-6px_rgba(255,92,138,0.6)] focus-within:ring-2 focus-within:ring-pop-1 dark:shadow-[0_10px_40px_-10px_rgba(255,122,89,0.3)] ${day ? "ring-2 ring-accent" : ""}`}
    >
      {pay && paying && (
        <div
          role="group"
          aria-label="Paying with"
          // Choosing mustn't take the keyboard away.
          onMouseDown={(e) => e.preventDefault()}
          className="no-scrollbar animate-fade-up -mx-2 flex gap-2 overflow-x-auto px-2.5 pt-0.5 pb-2"
        >
          {[
            ...pay.cards.map((c) => ({ id: c.id, label: `💳 ${c.name}` })),
            { id: "none", label: "💵 Cash or PayNow" },
            { id: null, label: "Not sure" },
          ].map((c) => (
            <button
              key={c.id ?? "unsaid"}
              type="button"
              aria-pressed={pay.chosen === c.id}
              onClick={() => {
                pay.onChoose(c.id);
                setPaying(false);
              }}
              className={`min-h-10 shrink-0 rounded-full px-3.5 text-sm font-semibold ring-1 transition active:scale-95 ${
                pay.chosen === c.id ? "bg-ink text-bg ring-ink" : "bg-bg ring-line"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
      {usuals && !text && !paying && (
        <Chips
          memory={memory}
          onTap={(m) => {
            setUsuals(usualsOpen);
            onUsual(m);
          }}
        />
      )}
      {/* The glow is static, so it costs nothing per frame. Keep it. */}
      {/* Backfilling a missed day: everything you log goes on the picked day until you clear it. */}
      <div className="@container flex items-center gap-1 px-1 pb-1">
        <DayPicker
          value={day ?? dateValue()}
          onChange={(v) => onDayChange(v === dateValue() ? null : v)}
          className={`truncate rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${day ? "min-w-0" : "shrink-0"} ${
            day ? "bg-accent text-on-accent" : "text-ink-soft active:bg-bg"
          }`}
        >
          📅 {day ? `Logging for ${dayLabel(onDay(day).toISOString())}` : "Today"} ▾
        </DayPicker>
        {day && (
          <button
            type="button"
            onClick={() => onDayChange(null)}
            aria-label="Back to today"
            className="shrink-0 rounded-full px-2 py-1 text-xs whitespace-nowrap text-ink-soft active:bg-bg"
          >
            ✕ Today
          </button>
        )}
        {trip && (
          <button
            type="button"
            onClick={trip.onToggle}
            aria-pressed={trip.on}
            aria-label={trip.on ? `Logging to ${trip.name}. Tap to log as everyday spending` : `Logging as everyday spending. Tap to log to ${trip.name}`}
            className={`min-w-0 shrink truncate @max-[20rem]:shrink-0 rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap transition active:scale-95 ${
              trip.on ? "bg-accent/15 text-ink" : "text-ink-soft ring-1 ring-line"
            }`}
          >
            {trip.emoji}{" "}
            {trip.on ? (
              <>
                <span className={pay ? "@max-[20rem]:hidden" : ""}>{trip.name} </span>✓
              </>
            ) : (
              "Everyday"
            )}
          </button>
        )}
        {pay && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setPaying((o) => !o)}
            aria-expanded={paying}
            aria-label={`Paying with: ${payLabel ?? "not chosen"}. Change`}
            className={`min-h-8 min-w-0 shrink truncate rounded-full px-2.5 text-xs font-bold whitespace-nowrap transition active:scale-95 ${
              payLabel ? "bg-accent/15 text-ink" : "text-ink-soft ring-1 ring-line"
            }`}
          >
            {pay.chosen === "none" ? "💵" : "💳"} {payLabel ?? "Card?"} ▾
          </button>
        )}
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          aria-label="Scan a receipt"
          className="flex shrink-0 items-center min-h-8 gap-1 rounded-full bg-amber-100 px-2.5 text-xs font-medium whitespace-nowrap transition active:scale-95 disabled:opacity-40 dark:bg-amber-300 on-pastel"
        >
          📷{!day && !trip && !payLabel && <span className="@max-[20rem]:hidden">Receipt</span>}
        </button>
        <button
          type="button"
          onClick={() => statementRef.current?.click()}
          disabled={busy}
          aria-label="Import a bank statement PDF"
          className="flex shrink-0 items-center min-h-8 gap-1 rounded-full bg-sky-100 px-2.5 text-xs font-medium whitespace-nowrap transition active:scale-95 disabled:opacity-40 dark:bg-sky-300 on-pastel"
        >
          📄{!day && !trip && !pay && <span className="@max-[20rem]:hidden">Statement</span>}
        </button>
      </div>

      {match && (
        <div className="mb-1 flex items-center gap-2 rounded-2xl bg-bg py-1.5 pr-1.5 pl-3 text-sm">
          <span>{CATEGORY_EMOJI[match.category] ?? "📦"}</span>
          <span className="min-w-0 flex-1 truncate font-medium">{match.display_name}</span>
          <span className="text-ink-soft">$</span>
          <input
            value={amount}
            onChange={(e) => setEdited({ key: match.item_key, value: e.target.value })}
            onFocus={(e) => e.target.select()}
            inputMode="decimal"
            enterKeyHint="send"
            aria-label={`Price of ${match.display_name}`}
            className="w-20 rounded-xl bg-card px-2 py-1.5 text-right tabular-nums outline-none ring-1 ring-line focus:ring-accent"
          />
        </div>
      )}

      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onClick={() => setUsuals(true)}
          onBlur={() => setUsuals(usualsOpen)}
          placeholder={busy ? "Got it, sorting…" : "kopi, chicken rice 5.5, grab 12"}
          enterKeyHint="send"
          autoComplete="off"
          autoFocus
          className="min-w-0 flex-1 bg-transparent px-3 py-3 text-lg outline-none placeholder:text-ink-faint"
        />
        <input
          ref={statementRef}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void onStatement(file);
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // so the same photo can be picked again
            if (file) void onPhoto(file);
          }}
        />
        {SpeechRecognition && (
          <button
            type="button"
            onClick={toggleMic}
            aria-label={listening ? "Stop listening" : "Say it instead"}
            className={`grid size-11 shrink-0 place-items-center rounded-2xl text-xl transition ${
              listening ? "animate-pulse bg-danger text-white" : "bg-pink-100 dark:bg-pink-300 on-pastel"
            }`}
          >
            🎙️
          </button>
        )}
        <button
          type="submit"
          disabled={busy || !text.trim()}
          aria-label="Add"
          className="bg-pop-gradient grid size-12 shrink-0 place-items-center rounded-2xl text-xl font-bold text-white shadow-md shadow-pink-200/70 transition active:scale-95 disabled:opacity-40 dark:shadow-none"
        >
          {busy ? <span className="size-5 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : "↑"}
        </button>
      </div>
    </form>
  );
}
