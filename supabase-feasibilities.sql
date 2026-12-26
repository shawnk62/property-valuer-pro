-- Development feasibility studies table for Property Valuer-Pro.
-- Run once in Supabase -> SQL Editor. Safe to re-run.

create table if not exists public.feasibilities (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  linked_inspection_id text null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists feasibilities_user_updated_idx
  on public.feasibilities (user_id, updated_at desc);

alter table public.feasibilities enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'feasibilities'
      and policyname = 'feasibilities_select_own'
  ) then
    create policy feasibilities_select_own
      on public.feasibilities for select
      to authenticated
      using (auth.uid() = user_id);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'feasibilities'
      and policyname = 'feasibilities_insert_own'
  ) then
    create policy feasibilities_insert_own
      on public.feasibilities for insert
      to authenticated
      with check (auth.uid() = user_id);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'feasibilities'
      and policyname = 'feasibilities_update_own'
  ) then
    create policy feasibilities_update_own
      on public.feasibilities for update
      to authenticated
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'feasibilities'
      and policyname = 'feasibilities_delete_own'
  ) then
    create policy feasibilities_delete_own
      on public.feasibilities for delete
      to authenticated
      using (auth.uid() = user_id);
  end if;
end $$;
