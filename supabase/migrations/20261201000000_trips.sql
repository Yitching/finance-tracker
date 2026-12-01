-- Trips: travel spending kept apart from your monthly budget.
-- Expenses in a trip don't count towards monthly totals, Safe to spend, pots or insights;
-- each trip has its own budget and screen instead.
create table public.trips (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  emoji       text not null default '✈️' check (char_length(emoji) <= 16),
  start_date  date not null,
  end_date    date not null check (end_date >= start_date),
  -- Optional trip budget in SGD.
  budget      numeric(10, 2) check (budget is null or budget > 0),
  created_at  timestamptz not null default now()
);

create index trips_user_dates_idx on public.trips (user_id, start_date, end_date);

alter table public.trips enable row level security;

create policy "own trips: all" on public.trips
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.expenses
  -- Which trip this belongs to; null = everyday spending.
  add column trip_id uuid references public.trips (id) on delete set null,
  -- What the charge said before conversion, e.g. 1200 JPY. `amount` is always SGD.
  add column original_amount numeric(14, 2),
  add column original_currency text check (original_currency is null or original_currency ~ '^[A-Z]{3}$');

create index expenses_trip_idx on public.expenses (trip_id) where trip_id is not null;
