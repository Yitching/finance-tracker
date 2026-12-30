// Supabase Edge Function: nook
// nook's server sends what you paid for your home here. It waits in your Inbox as a
// pending expense, like a bank alert, and follows later edits and deletes in nook.
//
// Auth: your connect code from Settings → Connected apps, as "Authorization: Bearer ll_app_...".
// The code only reaches this function: it can't read anything, or touch other expenses.

import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, json } from "../_shared/http.ts";
import { charged, handle, shareOf, type Store } from "../_shared/nookSync.ts";

// Service role: nook has no user session, so every query filters by the code's user.
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

function storeFor(userId: string): Store {
  const table = () => admin.from("expenses");
  const tossed = () => admin.from("tossed_expenses");
  return {
    async find(externalId) {
      const { data, error } = await table()
        .select("id, item, merchant, amount, spent_at, split")
        .eq("user_id", userId).eq("external_id", externalId).maybeSingle();
      check(error);
      if (data) {
        // nook only knows the full charge, so that's what it compares with.
        const { split, ...row } = data;
        return { ...row, amount: row.amount === null ? null : charged(Number(row.amount), split) };
      }
      const old = await tossed().select("expense").eq("user_id", userId).eq("external_id", externalId).limit(1).maybeSingle();
      check(old.error);
      return old.data ? { ...old.data.expense, tossed: true } : null;
    },
    async insert(row) {
      const { error } = await table().insert({ ...row, user_id: userId, status: "pending", raw_input: `nook: ${row.merchant}` });
      if (error?.code === "23505") return false; // sent twice at once: the first one won
      check(error);
      return true;
    },
    async update({ id, tossed: isTossed, ...expense }, patch) {
      if (isTossed) {
        check((await tossed().update({ expense: { id, ...expense, ...patch } }).eq("user_id", userId).eq("id", id)).error);
        return;
      }
      let change: Record<string, unknown> = patch;
      if (typeof patch.amount === "number") {
        const { data, error } = await table().select("split").eq("user_id", userId).eq("id", id).maybeSingle();
        check(error);
        change = { ...patch, ...shareOf(patch.amount, data?.split ?? null) };
      }
      check((await table().update(change).eq("user_id", userId).eq("id", id)).error);
    },
    async remove({ id, tossed: isTossed }) {
      check((await (isTossed ? tossed() : table()).delete().eq("user_id", userId).eq("id", id)).error);
    },
    async remembered(title) {
      const { data } = await admin.rpc("lookup_merchant", { p_user_id: userId, p_merchant: title }).maybeSingle();
      return data as { display_name: string; category: string } | null;
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!token.startsWith("ll_app_")) return json({ error: "Unknown code" }, 401);
  try {
    const { data: link, error } = await admin
      .from("app_links").select("user_id")
      .eq("token_hash", await sha256Hex(token)).eq("app", "nook").maybeSingle();
    check(error);
    if (!link) return json({ error: "Unknown code" }, 401);

    const result = await handle(await req.json().catch(() => null), storeFor(link.user_id));
    if (result.status === 200) {
      await admin.from("app_links").update({ last_used_at: new Date().toISOString() }).eq("user_id", link.user_id).eq("app", "nook");
    }
    return json(result.body, result.status);
  } catch (e) {
    console.error(e);
    return json({ error: "Couldn't save it" }, 500);
  }
});
