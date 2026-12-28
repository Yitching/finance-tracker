-- Connected apps: nook (the household app) sends what you paid at home to your Inbox.
-- Each person makes their own code here and pastes it into nook. Only a SHA-256 hash is stored.
create table public.app_links (
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  app           text not null check (app in ('nook')),
  token_hash    text not null unique,
  created_at    timestamptz not null default now(),
  -- When the app last used the code; null until it's pasted in.
  last_used_at  timestamptz,
  primary key (user_id, app)
);

alter table public.app_links enable row level security;

create policy "own app links: all" on public.app_links
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Makes (or replaces) your code for an app and returns it. The old one stops working.
create or replace function public.create_app_link(p_app text) returns text
language plpgsql
security invoker
set search_path = public, extensions
as $$
declare
  v_token text := 'll_app_' || encode(gen_random_bytes(24), 'hex');
begin
  insert into public.app_links (user_id, app, token_hash)
  values (auth.uid(), p_app, encode(digest(v_token, 'sha256'), 'hex'))
  on conflict (user_id, app) do update set
    token_hash   = excluded.token_hash,
    created_at   = now(),
    last_used_at = null;
  return v_token;
end;
$$;

revoke execute on function public.create_app_link(text) from public, anon;
grant execute on function public.create_app_link(text) to authenticated;

-- Invites: open sign-ups stay off, so strangers can't spend the AI credits. The person who set
-- Lazy Ledger up (the first account) makes a code that creates one new account within 7 days.
create table public.invites (
  code_hash   text primary key,
  created_by  uuid not null references auth.users (id) on delete cascade,
  expires_at  timestamptz not null,
  used_at     timestamptz
);

-- No policies: only the functions below and the join function (service role) touch it.
alter table public.invites enable row level security;

create or replace function public.can_invite() returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.uid() = (select u.id from auth.users u order by u.created_at, u.id limit 1), false);
$$;

create or replace function public.create_invite() returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- No 0/O or 1/I/L, which are easy to mix up. 31 letters, so 12 of them are far too many to guess.
  v_letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text := '';
  v_byte int;
begin
  if not public.can_invite() then
    raise exception 'Only the person who set up Lazy Ledger can invite people';
  end if;
  while length(v_code) < 12 loop
    v_byte := get_byte(extensions.gen_random_bytes(1), 0);
    -- Skip the uneven end of the range, so every letter is equally likely.
    if v_byte < 248 then
      v_code := v_code || substr(v_letters, v_byte % 31 + 1, 1);
    end if;
  end loop;
  delete from public.invites where expires_at < now() - interval '30 days';
  insert into public.invites (code_hash, created_by, expires_at)
  values (encode(extensions.digest(v_code, 'sha256'), 'hex'), auth.uid(), now() + interval '7 days');
  return substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-' || substr(v_code, 9, 4);
end;
$$;

revoke execute on function public.can_invite() from public, anon;
revoke execute on function public.create_invite() from public, anon;
grant execute on function public.can_invite() to authenticated;
grant execute on function public.create_invite() to authenticated;
