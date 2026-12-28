// Supabase Edge Function: parse-expense
// Takes free text like "kopi, chicken rice 5.5 and grab 12 yesterday",
// asks an AI model to split it into expenses, fills missing prices from
// price memory, saves everything and returns the new rows. Safe to repeat with the same `key`.
//
// The AI provider is configured in ../_shared/ai.ts.

import { createClient } from "npm:@supabase/supabase-js@2";
import { aiConfigError, callTool } from "../_shared/ai.ts";
import { categoriesFor, ownCategoriesNote } from "../_shared/categories.ts";
import { cors, json } from "../_shared/http.ts";

type ParsedItem = {
  item: string;
  amount: number | null;
  category: string;
  days_ago: number;
  note?: string | null;
};

type Memory = {
  item_key: string;
  display_name: string;
  last_amount: number;
  category: string;
};

const recordTool = (categories: string[]) => ({
  name: "record_expenses",
  description: "Record every purchase mentioned in the user's message.",
  input_schema: {
    type: "object",
    properties: {
      expenses: {
        type: "array",
        items: {
          type: "object",
          properties: {
            item: {
              type: "string",
              description:
                "Short item name, Title Case. If it matches a known item, use that known item's exact name.",
            },
            amount: {
              type: ["number", "null"],
              description: "Price in SGD. null if the user did not say and it is not a known item.",
            },
            category: { type: "string", enum: categories },
            days_ago: {
              type: "integer",
              minimum: 0,
              description: "0 for today, 1 for yesterday, etc.",
            },
            note: {
              type: ["string", "null"],
              description:
                "Why or who it was for, if the user said so, in their words: \"for Mei and hubby\", \"Mei's birthday\". Not part of item. null otherwise.",
            },
          },
          required: ["item", "amount", "category", "days_ago"],
        },
      },
    },
    required: ["expenses"],
  },
});

function buildSystemPrompt(memory: Memory[], categories: string[]) {
  const known = memory.length
    ? memory
        .map((m) => `- ${m.display_name}: $${Number(m.last_amount).toFixed(2)} (${m.category})`)
        .join("\n")
    : "(none yet)";

  return `You turn casual Singaporean expense notes into structured data.
The user may write in Singlish, shorthand or mixed languages ("kopi c kosong", "cai png 4.5", "grab home 14", "ntuc 37.80").
Currency is SGD. "5.5" or "5.50" or "$5.5" all mean 5.50.
If an item has no price but matches a known item below, use the known price.
If an item has no price and is unknown, set amount to null. Never invent prices.
If the user says why or who a purchase was for ("grab 45 for mei and hubby", "dinner 80 treat parents"), put that in note and keep item short ("Grab", "Dinner"). Otherwise note is null.${ownCategoriesNote(categories)}
Always answer by calling the record_expenses tool.
Known items:
${known}`;
}

async function askAI(text: string, memory: Memory[], categories: string[]): Promise<ParsedItem[]> {
  const out = await callTool<{ expenses?: ParsedItem[] }>(buildSystemPrompt(memory, categories), text, recordTool(categories));
  return out?.expenses ?? [];
}

/**
 * A fixed id for the nth expense of one entry. The app sends the same `key` when it retries (its
 * connection may have dropped after we saved), so a repeat hits the same ids instead of logging twice.
 */
async function rowId(userId: string, key: string, n: number) {
  const bytes = new TextEncoder().encode(`${userId}:${key}:${n}`);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x80; // marks it as a custom (version 8) UUID
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const configError = aiConfigError();
  if (configError) return json({ error: configError }, 500);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Not signed in" }, 401);

  // A client that acts as the signed-in user, so row-level security applies.
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    (Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY"))!,
    { global: { headers: { Authorization: authHeader } } },
  );

  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData.user) return json({ error: "Not signed in" }, 401);

  let text = "";
  let spentAt: string | undefined;
  let key: string | undefined;
  let loggedAt: string | undefined;
  try {
    ({ text, spentAt, key, loggedAt } = await req.json());
  } catch {
    return json({ error: "Body must be JSON: { text, spentAt?, key?, loggedAt? }" }, 400);
  }
  text = (text ?? "").trim();
  if (!text) return json({ error: "Nothing to parse" }, 400);
  if (text.length > 500) return json({ error: "Keep it under 500 characters" }, 400);

  const [{ data: memory }, categories] = await Promise.all([
    supabase
      .from("price_memory")
      .select("item_key, display_name, last_amount, category")
      .order("use_count", { ascending: false })
      .limit(150),
    categoriesFor(supabase, userData.user.id),
  ]);

  let parsed: ParsedItem[];
  try {
    parsed = await askAI(text, (memory ?? []) as Memory[], categories);
  } catch (e) {
    console.error(e);
    return json({ error: "Couldn't understand that, try again?" }, 502);
  }

  const byKey = new Map((memory ?? []).map((m) => [m.item_key, m as Memory]));
  const DAY = 86_400_000;
  // An entry typed offline can arrive days later: "today" and "yesterday" mean when it was typed.
  const typed = loggedAt ? new Date(loggedAt).getTime() : NaN;
  const now = typed > Date.now() - 366 * DAY && typed < Date.now() ? typed : Date.now();

  // A day picked in the app (backfilling a missed day) wins over "yesterday" etc. in the text.
  const picked = spentAt ? new Date(spentAt) : null;
  if (picked && (Number.isNaN(picked.getTime()) || picked.getTime() > now + DAY || now - picked.getTime() > 366 * DAY)) {
    return json({ error: "That date is out of range" }, 400);
  }

  const rows = [];
  const missingPrice: string[] = [];

  for (const p of parsed) {
    const name = p.item.trim();
    const remembered = byKey.get(name.toLowerCase());
    // Some models send "5.50" as a string; treat anything non-numeric as missing.
    const said = p.amount === null || p.amount === undefined ? NaN : Number(p.amount);
    const amount = Number.isFinite(said) && said >= 0
      ? said
      : remembered
        ? Number(remembered.last_amount)
        : null;

    if (amount === null) {
      missingPrice.push(name);
      continue;
    }

    const category = categories.includes(p.category) ? p.category : "Others";
    const daysAgo = Math.max(0, Math.min(60, p.days_ago ?? 0));

    rows.push({
      ...(key ? { id: await rowId(userData.user.id, key, rows.length) } : {}),
      item: name,
      amount,
      category,
      spent_at: picked ? picked.toISOString() : new Date(now - daysAgo * DAY).toISOString(),
      source: "ai",
      raw_input: text,
      note: typeof p.note === "string" && p.note.trim() ? p.note.trim().slice(0, 280) : null,
    });
  }

  if (!rows.length) return json({ saved: [], missingPrice });

  // All or nothing, so a retry never finds half an entry.
  const { data: saved, error } = await supabase.from("expenses").insert(rows).select();
  if (error) {
    if (key && error.code === "23505") {
      // Saved by an earlier try whose answer never reached the app. Look a little past this
      // answer's length, since the AI can split the same text differently.
      const ids = await Promise.all(Array.from({ length: rows.length + 10 }, (_, n) => rowId(userData.user.id, key!, n)));
      const { data: earlier, error: lookup } = await supabase.from("expenses").select().in("id", ids);
      if (!lookup) return json({ saved: earlier, missingPrice });
    }
    console.error(error);
    return json({ error: "Couldn't save that, try again?" }, 500);
  }

  for (const r of rows) {
    await supabase.rpc("remember_item", { p_name: r.item, p_amount: r.amount, p_category: r.category });
  }

  return json({ saved, missingPrice });
});
