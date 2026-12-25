create table if not exists public.applicant_deletion_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  deleted_at timestamptz not null default clock_timestamp()
);

alter table public.applicant_deletion_state enable row level security;
revoke all on public.applicant_deletion_state from public, anon, authenticated;
grant select (user_id, deleted_at) on public.applicant_deletion_state to authenticated;

drop policy if exists "Applicants can read their own deletion state" on public.applicant_deletion_state;
create policy "Applicants can read their own deletion state"
  on public.applicant_deletion_state
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create schema if not exists private;

create or replace function private.record_last_applicant_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.account_user_id is not null
    and not exists (
      select 1
      from public.applicants
      where account_user_id = old.account_user_id
    )
  then
    insert into public.applicant_deletion_state (user_id, deleted_at)
    values (old.account_user_id, clock_timestamp())
    on conflict (user_id)
    do update set deleted_at = excluded.deleted_at;
  end if;

  return old;
end;
$$;

revoke all on function private.record_last_applicant_deletion() from public, anon, authenticated;
drop trigger if exists record_last_applicant_deletion on public.applicants;
create trigger record_last_applicant_deletion
  after delete on public.applicants
  for each row execute function private.record_last_applicant_deletion();

create or replace function private.clear_applicant_deletion_state_on_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.account_user_id is not null then
    delete from public.applicant_deletion_state
    where user_id = new.account_user_id;
  end if;
  return new;
end;
$$;

revoke all on function private.clear_applicant_deletion_state_on_insert() from public, anon, authenticated;
drop trigger if exists clear_applicant_deletion_state_on_insert on public.applicants;
create trigger clear_applicant_deletion_state_on_insert
  after insert on public.applicants
  for each row execute function private.clear_applicant_deletion_state_on_insert();

create or replace function public.get_my_applicant_deletion_at()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select deleted_at
  from public.applicant_deletion_state
  where user_id = (select auth.uid());
$$;

revoke all on function public.get_my_applicant_deletion_at() from public, anon;
grant execute on function public.get_my_applicant_deletion_at() to authenticated;
