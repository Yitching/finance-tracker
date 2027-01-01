import { useState } from "react";
import { join } from "../lib/join";
import { supabase } from "../lib/supabase";

/**
 * Email + password sign-in. No emails are sent, so there's no rate limit
 * and nothing to click. Open sign-ups are switched off, so strangers can't use
 * your AI credits: a new account needs an invite code from Settings → Connected apps.
 */
export function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    if (joining) {
      const problem = await join(code, email, password);
      if (problem) {
        setBusy(false);
        setError(problem);
        return;
      }
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      setError(
        error.message === "Invalid login credentials"
          ? "Wrong email or password."
          : error.message,
      );
    }
  }

  return (
    <main className="min-h-dvh grid place-items-center px-6">
      <div className="w-full max-w-sm">
        <div className="text-5xl mb-4">🪙</div>
        <h1 className="text-3xl font-extrabold tracking-tight">Lazy Ledger</h1>
        <p className="mt-2 text-ink-soft">
          Type what you bought. That's it. You'll stay signed in on this device.
        </p>

        <form onSubmit={submit} className="mt-8 space-y-3 rounded-3xl bg-card p-4 shadow-lg shadow-orange-200/50 ring-1 ring-line dark:shadow-none">
          {joining && (
            <input
              required
              autoComplete="off"
              autoCapitalize="characters"
              aria-label="Invite code"
              placeholder="Invite code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full rounded-2xl bg-card px-4 py-4 text-lg uppercase shadow-sm outline-none ring-accent placeholder:normal-case focus:ring-2"
            />
          )}
          <input
            type="email"
            required
            autoComplete="email"
            inputMode="email"
            placeholder="you@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-2xl bg-card px-4 py-4 text-lg shadow-sm outline-none ring-accent focus:ring-2"
          />
          <input
            type="password"
            required
            autoComplete={joining ? "new-password" : "current-password"}
            minLength={joining ? 8 : undefined}
            placeholder={joining ? "Pick a password (8 or more characters)" : "Password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-2xl bg-card px-4 py-4 text-lg shadow-sm outline-none ring-accent focus:ring-2"
          />
          <button
            disabled={busy}
            className="bg-pop-gradient w-full rounded-2xl px-4 py-4 text-lg font-bold text-on-pop shadow-md shadow-pink-200/70 active:scale-[0.98] disabled:opacity-60 dark:shadow-none"
          >
            {joining ? (busy ? "Setting up…" : "Create my account") : busy ? "Signing in…" : "Sign in"}
          </button>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button
            type="button"
            onClick={() => {
              setJoining(!joining);
              setError(null);
            }}
            className="w-full py-2 text-sm font-semibold text-accent"
          >
            {joining ? "I already have an account" : "I have an invite code"}
          </button>
        </form>
      </div>
    </main>
  );
}