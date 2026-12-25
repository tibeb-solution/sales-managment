alter table public.applicants
  alter column email drop not null,
  add column if not exists username text;

comment on column public.applicants.email is
  'Legacy applicant email values are retained for existing records and are not used by the application.';

drop index if exists public.applicants_portal_access_idx;
drop index if exists public.applicants_unlinked_email_idx;

create unique index if not exists applicants_portal_access_hash_unique_idx
  on public.applicants (portal_access_hash)
  where portal_access_hash is not null;

create unique index if not exists applicants_username_unique_idx
  on public.applicants (lower(username))
  where username is not null;

alter table public.applicants
  drop constraint if exists applicants_username_format_check;
alter table public.applicants
  add constraint applicants_username_format_check
  check (username is null or username ~ '^[a-z0-9][a-z0-9._-]{2,31}$');

revoke insert (email) on public.applicants from anon, authenticated;
grant insert (
  id, first_name, last_name, primary_phone, alternate_phone, address,
  occupation, previous_experience, sales_experience, skills, statement,
  documents
) on public.applicants to anon, authenticated;
grant insert (portal_access_hash) on public.applicants to anon, authenticated;

create or replace function public.is_verified_applicant()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users
    where id = (select auth.uid())
      and phone_confirmed_at is not null
      and phone is not null
  );
$$;

revoke all on function public.is_verified_applicant() from public, anon;
grant execute on function public.is_verified_applicant() to authenticated;

create or replace function public.attach_verified_applicant_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.portal_access_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Application access code is invalid';
  end if;

  new.email := null;
  new.username := null;
  new.account_user_id := null;
  new.password_set_at := null;
  new.edit_until := clock_timestamp() + interval '1 hour';
  return new;
end;
$$;

drop function if exists public.get_my_applicant_status();
create function public.get_my_applicant_status()
returns table (
  reference text,
  status text,
  submitted_at timestamptz,
  sales_account_ready boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_verified_applicant() then
    return;
  end if;

  return query
    select
      'TS-' || upper(substr(replace(applicant.id::text, '-', ''), 1, 8)),
      applicant.status,
      applicant.created_at,
      applicant.status = 'Approved'
        and applicant.username is not null
        and applicant.account_user_id = (select auth.uid())
    from public.applicants as applicant
    where applicant.account_user_id = (select auth.uid())
    order by applicant.created_at desc;
end;
$$;

revoke all on function public.get_my_applicant_status() from public, anon;
grant execute on function public.get_my_applicant_status() to authenticated;
