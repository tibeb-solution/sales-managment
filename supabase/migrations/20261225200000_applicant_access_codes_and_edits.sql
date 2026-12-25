alter table public.applicants
  add column if not exists portal_access_hash text,
  add column if not exists edit_until timestamptz;

create index if not exists applicants_portal_access_idx
  on public.applicants (lower(email), portal_access_hash)
  where portal_access_hash is not null;

update public.applicants
  set edit_until = null
  where portal_access_hash is null;

comment on column public.applicants.portal_access_hash is
  'SHA-256 hash of the applicant''s private access code. Legacy rows remain null until an administrator establishes a safe access-code handoff.';
comment on column public.applicants.edit_until is
  'Server-set one-hour deadline for code-authorized edits. Legacy rows without an access code remain non-editable.';

create or replace function public.attach_verified_applicant_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  verified_email text;
begin
  new.email := lower(btrim(coalesce(new.email, '')));
  if new.email !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Application email address is invalid';
  end if;
  if coalesce(new.portal_access_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Application access code is invalid';
  end if;

  new.account_user_id := null;
  new.edit_until := clock_timestamp() + interval '1 hour';

  if auth.uid() is null or not public.is_verified_applicant() then
    return new;
  end if;

  select lower(email)
    into verified_email
    from auth.users
    where id = (select auth.uid());

  if verified_email is not null and verified_email = new.email then
    new.account_user_id := (select auth.uid());
  end if;

  return new;
end;
$$;

grant insert (portal_access_hash) on public.applicants to anon, authenticated;

drop policy if exists "Public can upload application documents while open" on storage.objects;
drop policy if exists "Public can upload application documents while open or editable" on storage.objects;
drop policy if exists "Verified applicants can upload their own documents while open" on storage.objects;
drop function if exists public.can_upload_applicant_document(text);
