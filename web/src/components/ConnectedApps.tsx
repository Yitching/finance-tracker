import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { dayLabel } from "../lib/money";

type Link = { user_id: string; created_at: string; last_used_at: string | null };

const card = "space-y-3 rounded-3xl bg-card p-5 ring-1 ring-line";
const primary = "w-full rounded-2xl bg-accent px-4 py-3 font-semibold text-on-accent active:scale-[0.98] disabled:opacity-60";

/** Settings → Connected apps: the code that links nook, and invites for people who don't have an account. */
export function ConnectedApps() {
  return (
    <div className="space-y-4">
      <NookLink />
      <Invite />
    </div>
  );
}

function Code({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <div className="rounded-xl bg-bg px-3 py-2 font-mono text-sm break-all select-all" aria-label={label}>{value}</div>
      <button
        onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true), () => setCopied(false))}
        className={primary}
      >
        {copied ? "Copied ✓" : "Copy code"}
      </button>
    </div>
  );
}

function NookLink() {
  // undefined while loading, null when there's no code.
  const [link, setLink] = useState<Link | null | undefined>(undefined);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("app_links").select("user_id, created_at, last_used_at").eq("app", "nook").maybeSingle();
    if (error) setError("Couldn't load this. Check your connection.");
    setLink(data ?? null);
  }, []);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function create() {
    if (link && !window.confirm("Make a new code? The old one stops working, so connect again in nook.")) return;
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.rpc("create_app_link", { p_app: "nook" });
    setBusy(false);
    if (error || typeof data !== "string") return setError("Couldn't make a code. Try again?");
    setCode(data);
    await load();
  }

  async function disconnect() {
    if (!link || !window.confirm("Disconnect nook? What it already added stays here.")) return;
    const { error } = await supabase.from("app_links").delete().eq("user_id", link.user_id).eq("app", "nook");
    if (error) return setError("Couldn't disconnect. Try again?");
    setCode(null);
    await load();
  }

  return (
    <section className={card}>
      <h2 className="text-lg font-semibold">🏠 nook</h2>
      <p className="text-sm text-ink-soft">
        Bills and shopping you paid for at home land in your Inbox to confirm. Bills come out of the month; the
        rest counts towards that day. Only what you paid is sent, and nook can't see anything in here.
      </p>
      {link === undefined ? (
        <div className="h-12 animate-pulse rounded-2xl bg-bg" />
      ) : code ? (
        <>
          <Code value={code} label="Connect code" />
          <p className="text-sm text-ink-soft">
            In nook, open Home → Connected apps → Lazy Ledger and paste it. It's only shown this once.
          </p>
        </>
      ) : link ? (
        <>
          <p className="text-sm text-ink-soft">
            {link.last_used_at
              ? `Connected ✓ Last heard from nook: ${dayLabel(link.last_used_at)}.`
              : "You made a code, but nook hasn't used it yet."}
          </p>
          <div className="flex gap-2 text-sm font-medium">
            <button onClick={() => void create()} disabled={busy} className="rounded-xl bg-bg px-3 py-2 ring-1 ring-line">New code</button>
            <button onClick={() => void disconnect()} className="rounded-xl px-3 py-2 text-danger">Disconnect</button>
          </div>
        </>
      ) : (
        <button onClick={() => void create()} disabled={busy} className={primary}>Connect nook</button>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </section>
  );
}

/** Only for the person who set Lazy Ledger up; hidden for everyone else. */
function Invite() {
  const [allowed, setAllowed] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void supabase.rpc("can_invite").then(({ data }) => setAllowed(data === true));
  }, []);
  if (!allowed) return null;

  async function create() {
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.rpc("create_invite");
    setBusy(false);
    if (error || typeof data !== "string") return setError("Couldn't make an invite. Try again?");
    setCode(data);
  }

  return (
    <section className={card}>
      <h2 className="text-lg font-semibold">👋 Invite someone</h2>
      <p className="text-sm text-ink-soft">
        Family can have their own Lazy Ledger. You won't see their spending and they won't see yours, but
        everyone shares the same AI allowance.
      </p>
      {code && (
        <>
          <Code key={code} value={code} label="Invite code" />
          <p className="text-sm text-ink-soft">
            Send it with this link: <span className="font-semibold text-ink break-all">{window.location.origin}</span>. They tap “I have an
            invite code”. It works once, for 7 days.
          </p>
        </>
      )}
      <button onClick={() => void create()} disabled={busy} className={code ? "rounded-xl bg-bg px-3 py-2 text-sm font-medium ring-1 ring-line" : primary}>
        {code ? "Make another" : "Make an invite code"}
      </button>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </section>
  );
}
