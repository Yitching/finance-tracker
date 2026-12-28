// Supabase Edge Function: capture
// Your phone (MacroDroid) posts every bank or payment notification here.
// The AI decides whether it's money you spent. If so, it lands in the Inbox
// as a pending expense; OTPs, promos and incoming money are ignored.
// Alerts that don't say how much (common for PayNow) still come in, with no
// amount, and the Inbox asks you for it.
// Foreign-currency charges (YouTrip, Revolut, cards abroad) are converted to SGD at that
// day's rate, keeping the original amount; during a trip they're filed under the trip.
//
// Auth: the phone token from Settings, as "Authorization: Bearer ll_...",
// "x-capture-token: ll_...", or "?token=ll_..." for tools that can't set headers. The app's test button may
// send the signed-in user's session token instead.
//
// Body: plain text (app name, title and text on separate lines), or JSON
// { app?, title?, text, source?, sent_at?, external_id? }.
// The Gmail forwarder sends source "email" with the email's time and Gmail message id,
// so the expense is dated when the email arrived and the same email is never added twice.

import { createClient } from "npm:@supabase/supabase-js@2";
import { aiConfigError, callTool } from "../_shared/ai.ts";
import { categoriesFor, ownCategoriesNote } from "../_shared/categories.ts";
import { cors, json } from "../_shared/http.ts";

// Service role: the phone has no user session, so we look up the user from
// the token and set user_id ourselves. Every query below filters by it.
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const KINDS = ["spend", "otp", "promo", "incoming", "declined", "other"] as const;

type Verdict = {
  kind: (typeof KINDS)[number];
  merchant: string | null;
  item: string | null;
  amount: number | null;
  currency: string | null;
  category: string;
};

const classifyTool = (categories: string[]) => ({
  name: "classify_notification",
  description: "Classify one phone notification and, if it is spending, extract the charge.",
  input_schema: {
    type: "object",
    properties: {
      kind: { type: "string", enum: KINDS },
      merchant: {
        type: ["string", "null"],
        description: "Merchant or recipient exactly as written, e.g. \"GRAB*A-6XYZ\". null unless kind is spend.",
      },
      item: {
        type: ["string", "null"],
        description: "Short friendly name in Title Case, e.g. \"Grab\". null unless kind is spend.",
      },
      amount: {
        type: ["number", "null"],
        description:
          "Amount spent, as a number in the currency it's shown in. null if the notification doesn't show it (common for PayNow), or unless kind is spend. Never guess.",
      },
      currency: {
        type: ["string", "null"],
        description: "ISO 4217 code of that amount, e.g. \"SGD\", \"JPY\", \"THB\". null when amount is null.",
      },
      category: { type: "string", enum: categories },
    },
    required: ["kind", "merchant", "item", "amount", "currency", "category"],
  },
});

const SYSTEM = `You read ONE phone notification or email, usually from a Singapore bank, card, payment, ride-hailing or shopping app, and decide whether it shows money the user just spent.
kind:
- "spend": a card charge, NETS / PayNow / PayLah! / GrabPay / ShopeePay payment, bill payment, or money the user sent to someone.
  Money going OUT counts even when no amount is shown, and even when the recipient is masked. Examples that are all "spend":
  "You've sent money to JOHN TAN via PayNow"
  "UOB - Your PayNow transfer to SEEXXX on 26/10/26 is successful."
  "You have transferred SGD 20.00 to J***N T*N"
- "otp": one-time passwords, verification codes, login or new-device alerts.
- "promo": promotions, offers, cashback adverts, newsletters.
- "incoming": money received, refunds, reversals, salary, interest. Read the direction carefully: "received from X" / "X sent you" is incoming; "sent to X" / "transferred to X" / "paid X" is spend.
- "declined": failed, declined or cancelled transactions.
- "other": anything else, including balance updates, statements, moving money between the user's own accounts or wallets (top-ups), and non-finance apps.
  Travel wallets (YouTrip, Revolut, Wise, Trust): topping up the wallet, exchanging or converting currencies, and moving money between pockets are all "other". Only paying a merchant or sending money to someone is "spend".
Emails:
- A receipt or order/payment confirmation (Grab E-Receipt, GrabFood order, Shopee "order placed" / "payment confirmed", a card alert email) is "spend". Use the TOTAL actually paid, after discounts and vouchers, including delivery fees.
- Shipping, delivery and "order is on the way" updates, rating requests, cancellations and refund emails are not new spending: "other", "declined" or "incoming".
- Newsletters, sales and voucher emails are "promo".
- For Grab, item is "Grab" for rides, "GrabFood" or the restaurant name for food, "GrabMart" for groceries. For Shopee, item is "Shopee" or a short product name.
For "spend":
- merchant: the merchant or recipient exactly as written in the notification, e.g. "GRAB*A-6XYZ" or "NTUC FP-BEDOK".
- item: a short friendly name in Title Case, e.g. "Grab", "NTUC FairPrice", "Shopee". For a transfer to a person, use their name; if the name is masked (e.g. "SEEXXX"), use "PayNow Transfer".
- amount: the amount actually spent, as a number, in the currency shown. If both SGD and a foreign amount are shown (e.g. "JPY 1,200 (SGD 10.85)"), use the SGD one. If no amount is shown at all, null. Never guess.
- currency: the ISO code of that amount. "S$" or "SGD" → "SGD"; "¥" or "JPY" → "JPY" (unless it is clearly Chinese yuan, "CNY"); "฿" → "THB"; "₩" → "KRW"; "RM" → "MYR"; "US$" → "USD"; "€" → "EUR"; "£" → "GBP". A plain "$" in a Singapore bank alert is SGD. null when amount is null.
- category: your best guess.
For any other kind, set merchant, item and amount to null and category to "Others".
Always answer by calling the classify_notification tool.`;

/** "YYYY-MM-DD" in Singapore time. */
function sgtDay(iso: string) {
  return new Date(new Date(iso).getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * Convert to SGD with the European Central Bank's reference rate for that day (via
 * Frankfurter: free, no key; weekends use the last business day). null if the currency
 * isn't covered or the service can't be reached, so the Inbox asks for the SGD amount.
 */
async function toSgd(amount: number, currency: string, day: string): Promise<number | null> {
  const query = `${day}?from=${currency}&to=SGD&amount=${amount}`;
  // The current address first, then the original one.
  for (const base of ["https://api.frankfurter.dev/v1/", "https://api.frankfurter.app/"]) {
    try {
      const res = await fetch(base + query, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) continue;
      const sgd = Number((await res.json())?.rates?.SGD);
      if (Number.isFinite(sgd) && sgd > 0) return Math.round(sgd * 100) / 100;
    } catch {
      // Try the next address.
    }
  }
  return null;
}

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function userFromRequest(req: Request): Promise<string | null> {
  const bearer = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "").trim();
  const token = bearer ||
    req.headers.get("x-capture-token")?.trim() ||
    new URL(req.url).searchParams.get("token")?.trim();
  if (!token) return null;

  if (token.startsWith("ll_")) {
    const { data } = await admin
      .from("capture_tokens")
      .select("user_id")
      .eq("token_hash", await sha256Hex(token))
      .maybeSingle();
    if (!data) return null;
    await admin
      .from("capture_tokens")
      .update({ last_used_at: new Date().toISOString() })
      .eq("user_id", data.user_id);
    return data.user_id;
  }

  // The app's "Send a test" button on a device that doesn't hold the phone token.
  const { data } = await admin.auth.getUser(token);
  return data.user?.id ?? null;
}

type Incoming = {
  text: string;
  source: "notification" | "email";
  /** When it happened, if the sender knows better than "now" (an email's date). */
  sentAt: string | null;
  /** The sender's own id for it (Gmail message id), for exact de-duplication. */
  externalId: string | null;
};

async function readBody(req: Request): Promise<Incoming> {
  const raw = await req.text();
  try {
    const body = JSON.parse(raw);
    if (body && typeof body === "object") {
      const email = body.source === "email";
      const sent = typeof body.sent_at === "string" ? new Date(body.sent_at) : null;
      const now = Date.now();
      // Only trust a date that's real, not in the future, and within the last 60 days.
      const sentOk = sent && !isNaN(+sent) && +sent <= now + 5 * 60_000 && +sent > now - 60 * 86_400_000;
      return {
        text: [body.app, body.title, body.text]
          .filter((s) => typeof s === "string" && s.trim())
          .join("\n"),
        source: email ? "email" : "notification",
        sentAt: sentOk ? sent!.toISOString() : null,
        externalId: typeof body.external_id === "string" && body.external_id.trim()
          ? body.external_id.trim().slice(0, 200)
          : null,
      };
    }
  } catch {
    // Not JSON: plain text is the normal MacroDroid body.
  }
  return { text: raw, source: "notification", sentAt: null, externalId: null };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const configError = aiConfigError();
  if (configError) return json({ error: configError }, 500);

  const userId = await userFromRequest(req);
  if (!userId) return json({ error: "Unknown phone token. Make a new one in Settings." }, 401);

  const incoming = await readBody(req);
  // Receipts are long and put the total near the bottom, so emails get more room.
  const maxChars = incoming.source === "email" ? 6000 : 1000;
  const text = incoming.text.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim().slice(0, maxChars);

  // Every request lands in capture_log, so Settings can show why something didn't arrive.
  const log = async (outcome: "pending" | "ignored" | "error", detail: string | null, expenseId?: string) => {
    await admin.from("capture_log").insert({
      user_id: userId,
      raw_input: (text || "(empty)").slice(0, 2000),
      outcome,
      detail,
      expense_id: expenseId ?? null,
    });
    await admin
      .from("capture_log")
      .delete()
      .eq("user_id", userId)
      .lt("created_at", new Date(Date.now() - 14 * 86_400_000).toISOString());
  };

  if (!text) {
    await log("error", "empty notification: check the MacroDroid body");
    return json({ error: "Empty notification" }, 400);
  }

  // Android or the banking app may redact notification content before MacroDroid can read it.
  if (/sensitive notification hidden|content hidden|notification hidden|hidden notification/i.test(text)) {
    await log("error", "Android redacted the notification. Allow sensitive notification content for the banking app and MacroDroid, then retry.");
    return json({ status: "ignored", reason: "redacted_notification", message: "Android hid this notification before capture." });
  }

  // Android sometimes posts the same notification twice (or updates it in place);
  // the Gmail forwarder may re-send an email. Check before spending an AI call.
  const { data: repeat } = incoming.externalId
    ? await admin
      .from("expenses")
      .select("id")
      .eq("user_id", userId)
      .eq("external_id", incoming.externalId)
      .limit(1)
    : await admin
      .from("expenses")
      .select("id")
      .eq("user_id", userId)
      .eq("raw_input", text)
      .gte("created_at", new Date(Date.now() - 2 * 60_000).toISOString())
      .limit(1);
  if (repeat?.length) {
    await log("ignored", "repeat");
    return json({ status: "ignored", reason: "repeat" });
  }

  const categories = await categoriesFor(admin, userId);
  let verdict: Verdict | null;
  try {
    verdict = await callTool<Verdict>(SYSTEM + ownCategoriesNote(categories), text, classifyTool(categories));
  } catch (e) {
    console.error(e);
    await log("error", `AI: ${String(e).slice(0, 300)}`);
    return json({ error: "Couldn't reach the AI, try again" }, 502);
  }
  if (!verdict || verdict.kind !== "spend") {
    const reason = verdict?.kind ?? "other";
    await log("ignored", reason);
    return json({ status: "ignored", reason });
  }

  // No amount (e.g. "You've sent money to JOHN TAN via PayNow"): keep it anyway, the Inbox asks for it.
  const said = verdict.amount === null || verdict.amount === undefined ? NaN : Number(verdict.amount);
  const shown = Number.isFinite(said) && said > 0 ? Math.round(said * 100) / 100 : null;
  const currency = /^[A-Z]{3}$/.test(verdict.currency ?? "") ? verdict.currency! : "SGD";
  const spentAt = incoming.sentAt ?? new Date().toISOString();
  const spentDay = sgtDay(spentAt);

  // Foreign currency: convert to SGD at that day's rate. If the rate can't be found, the
  // amount stays empty and the Inbox asks for it in SGD; the original is kept either way.
  let amount = shown;
  if (shown !== null && currency !== "SGD") amount = await toSgd(shown, currency, spentDay);

  // During a trip, foreign-currency charges belong to it (SGD ones stay everyday spending).
  let tripId: string | null = null;
  if (currency !== "SGD") {
    const { data: trip } = await admin
      .from("trips")
      .select("id")
      .eq("user_id", userId)
      .lte("start_date", spentDay)
      .gte("end_date", spentDay)
      .order("start_date", { ascending: false })
      .limit(1)
      .maybeSingle();
    tripId = trip?.id ?? null;
  }

  const merchant = verdict.merchant?.trim() || null;
  let item = verdict.item?.trim() || merchant || "Card payment";
  let category: string = categories.includes(verdict.category) ? verdict.category : "Others";

  // Merchant memory: you renamed this merchant before, so use your name for it.
  if (merchant) {
    const { data: rule } = await admin
      .rpc("lookup_merchant", { p_user_id: userId, p_merchant: merchant })
      .maybeSingle();
    const r = rule as { display_name: string; category: string } | null;
    if (r) {
      item = r.display_name;
      category = r.category;
    }
  }

  const { data: row, error } = await admin
    .from("expenses")
    .insert({
      user_id: userId,
      item,
      amount,
      category,
      merchant,
      source: incoming.source,
      status: "pending",
      raw_input: text,
      external_id: incoming.externalId,
      ...(incoming.sentAt ? { spent_at: incoming.sentAt } : {}),
      ...(currency !== "SGD" && shown !== null ? { original_amount: shown, original_currency: currency } : {}),
      ...(tripId ? { trip_id: tripId } : {}),
    })
    .select()
    .single();

  if (error?.code === "23505") {
    // Two copies of the same email raced each other: the first one won.
    await log("ignored", "repeat");
    return json({ status: "ignored", reason: "repeat" });
  }
  if (error) {
    console.error(error);
    await log("error", `save: ${error.message}`);
    return json({ error: "Couldn't save it" }, 500);
  }
  await log(
    "pending",
    amount === null
      ? shown !== null ? `no SGD rate for ${currency}` : "no amount"
      : currency !== "SGD" ? `${currency} ${shown} → SGD ${amount}${tripId ? " · trip" : ""}` : null,
    row.id,
  );
  return json({ status: "pending", expense: row, needsAmount: amount === null });
});
