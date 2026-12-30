// Run with: node --test --experimental-strip-types supabase/functions/_shared/nookSync.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-ignore Node needs the extension
import { charged, handle, shareOf, spentAt, type NewRow, type Row, type Store } from "./nookSync.ts";

const NOW = Date.parse("2026-12-28T01:00:00Z"); // 9am in Singapore

function fake(remembered: { display_name: string; category: string } | null = null) {
  const rows: (Row & NewRow)[] = [];
  const store: Store = {
    find: async (x) => rows.find((r) => r.external_id === x) ?? null,
    insert: async (r) => (rows.push({ ...r, id: `row${rows.length}` }), true),
    update: async ({ id }, patch) => void Object.assign(rows.find((r) => r.id === id)!, patch),
    remove: async ({ id }) => void rows.splice(rows.findIndex((r) => r.id === id), 1),
    remembered: async () => remembered,
  };
  return { rows, store, send: (body: unknown) => handle(body, store, NOW) };
}
const pay = (over = {}) => ({ action: "create", id: "h1_e1", title: "Internet", amount_cents: 4990, paid_on: "2026-12-28", bill: true, ...over });

test("adds a payment once, however often it's sent", async () => {
  const f = fake();
  await f.send(pay());
  await f.send(pay());
  assert.equal(f.rows.length, 1);
  assert.deepEqual([f.rows[0].item, f.rows[0].amount, f.rows[0].category, f.rows[0].source], ["Internet", 49.9, "Bills", "nook_bill"]);
  assert.equal(f.rows[0].spent_at, new Date(NOW).toISOString());
});

test("follows edits, but keeps a name you changed", async () => {
  const f = fake();
  await f.send(pay());
  await f.send(pay({ action: "update", title: "Fibre", amount_cents: 5100, paid_on: "2026-12-20" }));
  assert.deepEqual([f.rows[0].item, f.rows[0].amount, f.rows[0].spent_at], ["Fibre", 51, "2026-12-20T04:00:00.000Z"]);
  f.rows[0].item = "Home wifi";
  await f.send(pay({ action: "update", title: "Internet", paid_on: "2026-12-20" }));
  assert.deepEqual([f.rows[0].item, f.rows[0].amount], ["Home wifi", 49.9]);
});

test("an edit doesn't bring back one you tossed; deleting removes it", async () => {
  const f = fake();
  await f.send(pay());
  await f.send({ action: "delete", id: "h1_e1" });
  assert.equal(f.rows.length, 0);
  assert.equal((await f.send(pay({ action: "update" }))).body.gone, true);
  assert.equal(f.rows.length, 0);
  assert.equal((await f.send({ action: "delete", id: "h1_e1" })).status, 200);
});

test("guesses a category, or uses the one you taught it", async () => {
  const f = fake();
  for (const [i, title] of ["Groceries", "Dinner takeaway", "New kettle", "Business cards"].entries()) await f.send(pay({ id: `e${i}`, title, bill: false }));
  assert.deepEqual(f.rows.map((r) => r.category), ["Groceries", "Food", "Others", "Others"]);
  const known = fake({ display_name: "FairPrice", category: "Food" });
  await known.send(pay({ title: "ntuc", bill: false }));
  assert.deepEqual([known.rows[0].item, known.rows[0].merchant, known.rows[0].category], ["FairPrice", "ntuc", "Food"]);
});

test("refuses anything malformed", async () => {
  const f = fake();
  for (const body of [null, {}, { action: "drop", id: "a" }, pay({ id: "a b" }), pay({ title: " " }), pay({ amount_cents: 0 }), pay({ amount_cents: 1.5 }), pay({ paid_on: "2026-02-31" })]) {
    assert.equal((await f.send(body)).status, 400, JSON.stringify(body));
  }
  assert.equal(f.rows.length, 0);
  assert.equal((await f.send({ action: "check" })).status, 200);
});

test("today means now, in Singapore", () => {
  const lateUtc = Date.parse("2026-12-27T17:00:00Z"); // already the 28th in Singapore
  assert.equal(spentAt("2026-12-28", lateUtc), new Date(lateUtc).toISOString());
});

test("a new amount on something you split changes your share, not theirs", () => {
  const split = [{ amount: 20, state: "open" }, { amount: 10, state: "paid" }, { amount: 5, state: "lost" }];
  assert.equal(charged(30, split), 60);
  assert.deepEqual(shareOf(70.1, split), { amount: 40.1 });
  assert.deepEqual(shareOf(25, split), { amount: 25, split: null });
  assert.deepEqual(shareOf(25, null), { amount: 25 });
});
