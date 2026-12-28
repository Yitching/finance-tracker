-- Recurring expenses come out of the month, not out of the day they're charged. Turn this on
-- for one that should count as that day's spending instead, e.g. a weekly grocery run.
alter table public.recurring_expenses
  add column in_daily boolean not null default false;
