-- zer0bot accounts + end-to-end encrypted sync.
-- The server only ever stores ciphertext: records are encrypted on the device with a key derived
-- from the user's sync passphrase, which never leaves the device.

-- Per-user key material: a random salt and an encrypted check value (lets another device verify
-- the passphrase). Neither reveals the key.
create table public.sync_keys (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  salt text not null,
  "check" text not null,
  created_at timestamptz not null default now()
);

create table public.sync_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('bot', 'conversation', 'project', 'prompt', 'memory')),
  id text not null check (length(id) <= 64),
  updated_at bigint not null,          -- device clock of the change (ms); newest wins
  deleted boolean not null default false,
  ciphertext text check (ciphertext is null or length(ciphertext) <= 20000000),
  version bigint not null,             -- server-assigned, monotonic: the pull cursor
  primary key (user_id, kind, id)
);
create index sync_records_user_version_idx on public.sync_records (user_id, version);

create sequence public.sync_records_version_seq;

-- Every write gets a fresh version; an older change never replaces a newer one.
create function public.sync_records_before_write() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return old; -- keep the newer version (no-op update)
  end if;
  new.version := nextval('public.sync_records_version_seq');
  return new;
end $$;

create trigger sync_records_before_write before insert or update on public.sync_records
for each row execute function public.sync_records_before_write();

alter table public.sync_keys enable row level security;
alter table public.sync_records enable row level security;

-- Each signed-in user can only see and change their own rows.
create policy "own keys" on public.sync_keys for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own records" on public.sync_records for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant usage on sequence public.sync_records_version_seq to authenticated;

-- Newer projects don't grant table access to the API roles automatically.
-- Signed-in users may use the sync tables (RLS above limits them to their own rows); anon gets nothing.
grant select, insert, update, delete on public.sync_records to authenticated;
grant select, insert, update, delete on public.sync_keys to authenticated;
revoke all on public.sync_records, public.sync_keys from anon;
