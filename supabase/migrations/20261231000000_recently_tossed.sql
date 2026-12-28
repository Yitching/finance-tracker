-- Recently tossed: charges tossed from the Inbox are kept for 30 days so they can be put back.
-- They live outside `expenses`, so no total, chart or duplicate check ever counts them.
create table public.tossed_expenses (
  id           uuid primary key, -- the expense's own id
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  external_id  text,
  expense      jsonb not null,   -- the whole row, so putting it back loses nothing
  tossed_at    timestamptz not null default now()
);

create index tossed_expenses_user_idx on public.tossed_expenses (user_id, tossed_at desc);
-- nook looks these up by its own id, so edits and deletes there still follow.
create index tossed_expenses_external_idx on public.tossed_expenses (user_id, external_id);

alter table public.tossed_expenses enable row level security;

create policy "own tossed: all" on public.tossed_expenses
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Tosses one waiting charge. Also clears out the ones past 30 days.
create or replace function public.toss_expense(p_id uuid) returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.tossed_expenses
  where user_id = auth.uid() and tossed_at < now() - interval '30 days';

  with gone as (
    delete from public.expenses e
    where e.id = p_id and e.user_id = auth.uid() and e.status = 'pending'
    returning e.*
  )
  insert into public.tossed_expenses (id, user_id, external_id, expense)
  select gone.id, gone.user_id, gone.external_id, to_jsonb(gone) from gone
  on conflict (id) do update set
    external_id = excluded.external_id, expense = excluded.expense, tossed_at = now();
end;
$$;

-- Puts one back in the Inbox. Does nothing if it's already back.
create or replace function public.put_back_expense(p_id uuid) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_row public.expenses;
begin
  with back as (
    delete from public.tossed_expenses t
    where t.id = p_id and t.user_id = auth.uid()
    returning t.expense
  )
  select r.* into v_row from back, jsonb_populate_record(null::public.expenses, back.expense) r;
  if not found then return; end if;

  v_row.user_id := auth.uid();
  v_row.status := 'pending';
  -- Its trip or recurring expense may have been deleted meanwhile.
  if not exists (select 1 from public.trips where id = v_row.trip_id) then v_row.trip_id := null; end if;
  if not exists (select 1 from public.recurring_expenses where id = v_row.recurring_id) then
    v_row.recurring_id := null;
    v_row.recurring_on := null;
  end if;
  -- A conflict means the same charge has arrived again since.
  insert into public.expenses select v_row.* on conflict do nothing;
end;
$$;

revoke execute on function public.toss_expense(uuid) from public, anon;
revoke execute on function public.put_back_expense(uuid) from public, anon;
grant execute on function public.toss_expense(uuid) to authenticated;
grant execute on function public.put_back_expense(uuid) to authenticated;
