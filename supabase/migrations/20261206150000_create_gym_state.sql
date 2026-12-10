create table if not exists public.gym_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.gym_state enable row level security;

drop policy if exists gym_state_select_own on public.gym_state;
create policy gym_state_select_own
  on public.gym_state
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists gym_state_insert_own on public.gym_state;
create policy gym_state_insert_own
  on public.gym_state
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists gym_state_update_own on public.gym_state;
create policy gym_state_update_own
  on public.gym_state
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update on public.gym_state to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.gym_state;
exception
  when duplicate_object then null;
end $$;

notify pgrst, 'reload schema';
