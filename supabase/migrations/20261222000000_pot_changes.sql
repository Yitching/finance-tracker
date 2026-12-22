-- Month-by-month pot amounts. Each change is for one period only or from a period onwards,
-- e.g. [{"pot": "fun", "period": "2026-12", "amount": 400, "scope": "only"}]. A pot's own
-- amount is its usual amount; every period works out its amounts from these, so changing
-- one month never rewrites another.
alter table public.user_settings
  add column pot_changes jsonb not null default '[]'::jsonb;
