alter table public.applicants
  add column if not exists sales_login_username text;

update public.applicants
set sales_login_username = split_part(sales_login_email, '@', 1)
where sales_login_username is null
  and sales_login_email is not null;

alter table public.applicants
  drop constraint if exists applicants_sales_login_username_format_check;
alter table public.applicants
  add constraint applicants_sales_login_username_format_check
  check (
    sales_login_username is null
    or sales_login_username ~ '^ts-[0-9a-f]{32}$'
  );

create unique index if not exists applicants_sales_login_username_unique_idx
  on public.applicants (sales_login_username)
  where sales_login_username is not null;

create table if not exists public.applicant_sales_credentials (
  applicant_id uuid primary key references public.applicants(id) on delete cascade,
  password_iv text not null check (password_iv ~ '^[0-9a-f]{24}$'),
  password_ciphertext text not null check (password_ciphertext ~ '^[0-9a-f]{160}$'),
  updated_at timestamptz not null default now()
);

alter table public.applicant_sales_credentials enable row level security;
revoke all on table public.applicant_sales_credentials from public, anon, authenticated;
grant select, insert, update, delete on table public.applicant_sales_credentials to service_role;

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
  new.sales_login_username := null;
  new.account_user_id := null;
  new.password_set_at := null;
  new.edit_until := clock_timestamp() + interval '1 hour';
  return new;
end;
$$;

create or replace function public.save_applicant_sales_credentials(
  p_applicant_id uuid,
  p_expected_account_user_id uuid,
  p_account_user_id uuid,
  p_username text,
  p_password_iv text,
  p_password_ciphertext text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_username !~ '^ts-[0-9a-f]{32}$'
    or p_password_iv !~ '^[0-9a-f]{24}$'
    or p_password_ciphertext !~ '^[0-9a-f]{160}$'
  then
    raise exception 'Sales credentials are invalid';
  end if;

  update public.applicants
  set sales_login_username = p_username,
      sales_login_email = p_username || '@login.tibeb.invalid',
      account_user_id = p_account_user_id
  where id = p_applicant_id
    and status = 'Approved'
    and account_user_id is not distinct from p_expected_account_user_id;

  if not found then
    return false;
  end if;

  insert into public.applicant_sales_credentials (
    applicant_id,
    password_iv,
    password_ciphertext,
    updated_at
  )
  values (
    p_applicant_id,
    p_password_iv,
    p_password_ciphertext,
    now()
  )
  on conflict (applicant_id) do update
    set password_iv = excluded.password_iv,
        password_ciphertext = excluded.password_ciphertext,
        updated_at = excluded.updated_at;

  return true;
end;
$$;

revoke all on function public.save_applicant_sales_credentials(uuid, uuid, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.save_applicant_sales_credentials(uuid, uuid, uuid, text, text, text)
  to service_role;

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
        and applicant.sales_login_username is not null
        and applicant.account_user_id = (select auth.uid())
    from public.applicants as applicant
    where applicant.account_user_id = (select auth.uid())
    order by applicant.created_at desc;
end;
$$;

revoke all on function public.get_my_applicant_status() from public, anon;
grant execute on function public.get_my_applicant_status() to authenticated;
