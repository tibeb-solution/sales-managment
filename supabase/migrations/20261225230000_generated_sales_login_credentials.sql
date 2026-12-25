alter table public.applicants
  add column if not exists sales_login_email text;

comment on column public.applicants.sales_login_email is
  'Generated Supabase Auth login identifier, not a deliverable email address.';

alter table public.applicants
  drop constraint if exists applicants_sales_login_email_format_check;
alter table public.applicants
  add constraint applicants_sales_login_email_format_check
  check (
    sales_login_email is null
    or sales_login_email ~ '^ts-[0-9a-f]{32}@login[.]tibeb[.]invalid$'
  );

create unique index if not exists applicants_sales_login_email_unique_idx
  on public.applicants (sales_login_email)
  where sales_login_email is not null;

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
      and email_confirmed_at is not null
      and email ~* '^ts-[0-9a-f]{32}@login[.]tibeb[.]invalid$'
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
  new.sales_login_email := null;
  new.account_user_id := null;
  new.password_set_at := null;
  new.edit_until := clock_timestamp() + interval '1 hour';
  return new;
end;
$$;

create or replace function public.get_my_applicant_status()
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
        and applicant.sales_login_email is not null
        and applicant.account_user_id = (select auth.uid())
    from public.applicants as applicant
    where applicant.account_user_id = (select auth.uid())
    order by applicant.created_at desc;
end;
$$;

revoke all on function public.get_my_applicant_status() from public, anon;
grant execute on function public.get_my_applicant_status() to authenticated;
