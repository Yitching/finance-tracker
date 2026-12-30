-- Splitting an expense: who owes you part of it, e.g. [{"who": "Sis", "amount": 30, "state": "open"}].
-- state: "open" (still owes you), "paid" (paid back) or "lost" (won't be paid back).
-- `amount` is your own share, so every total and budget stays right without knowing about splits.
-- What was charged is `amount` plus the parts that aren't "lost".
alter table public.expenses
  add column split jsonb check (split is null or jsonb_typeof(split) = 'array');

-- "Owed to you" reads every split expense, however old.
create index expenses_split_idx on public.expenses (user_id, spent_at desc) where split is not null;
