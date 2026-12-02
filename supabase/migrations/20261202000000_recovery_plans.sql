-- Recovery plans: an over-budget period paid back by lowering the next 1-3 periods'
-- budgets, e.g. [{"period": "2026-12", "months": 3, "amount": null, "created_at": "..."}].
-- amount stays null while the over-budget period is still running (the app keeps counting),
-- then the app fixes the final overspend there.
alter table public.user_settings
  add column recovery_plans jsonb not null default '[]'::jsonb;

-- Daily targets for the rest of an over-budget period, e.g.
-- {"2026-12": {"weekday": 20, "weekend": 40}}: what you aim to spend each day until it ends.
alter table public.user_settings
  add column daily_targets jsonb not null default '{}'::jsonb;
