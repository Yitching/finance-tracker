// Supabase Edge Function: join
// Makes an account for someone with an invite code. Open sign-ups stay off.

import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, json } from "../_shared/http.ts";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const body = await req.json().catch(() => null);
  const code = typeof body?.code === "string" ? body.code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (code.length !== 12) return json({ error: "That invite code isn't right. It looks like ABCD-EFGH-JKMN." }, 400);
  if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: "That email address doesn't look right." }, 400);
  if (password.length < 8) return json({ error: "Use a password with at least 8 characters." }, 400);

  // Claim the code first, in one step, so two people can't both use it.
  const code_hash = await sha256Hex(code);
  const { data: claimed, error } = await admin
    .from("invites").update({ used_at: new Date().toISOString() })
    .eq("code_hash", code_hash).is("used_at", null).gt("expires_at", new Date().toISOString())
    .select("code_hash");
  if (error) {
    console.error(error);
    return json({ error: "Couldn't check the code. Try again?" }, 500);
  }
  if (!claimed?.length) return json({ error: "That invite code is wrong, used or older than 7 days. Ask for a new one." }, 400);

  const { error: failed } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (failed) {
    // Nobody joined, so the code can be used again.
    await admin.from("invites").update({ used_at: null }).eq("code_hash", code_hash);
    if (failed.code === "email_exists") return json({ error: "There's already an account with that email. Sign in instead." }, 409);
    if (failed.code === "weak_password") return json({ error: "That password is too easy to guess. Try a longer one." }, 400);
    console.error(failed);
    return json({ error: "Couldn't make the account. Try again?" }, 500);
  }
  return json({ ok: true });
});
