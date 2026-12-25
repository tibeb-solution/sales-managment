alter table public.applicants
  add column if not exists account_user_id uuid references auth.users (id) on delete set null,
  add column if not exists password_set_at timestamptz;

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
      and email is not null
  );
$$;

revoke all on function public.is_verified_applicant() from public;
grant execute on function public.is_verified_applicant() to authenticated;

create or replace function public.attach_verified_applicant_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  verified_email text;
begin
  if auth.uid() is null or not public.is_verified_applicant() then
    raise exception 'A verified applicant email is required';
  end if;

  select lower(email)
    into verified_email
    from auth.users
    where id = auth.uid();

  if verified_email is null or verified_email <> lower(btrim(new.email)) then
    raise exception 'Application email must match the verified email address';
  end if;

  new.email := verified_email;
  new.account_user_id := auth.uid();
  return new;
end;
$$;

revoke all on function public.attach_verified_applicant_account() from public, anon, authenticated;
drop trigger if exists attach_verified_applicant_account on public.applicants;
create trigger attach_verified_applicant_account
  before insert on public.applicants
  for each row execute function public.attach_verified_applicant_account();

drop policy if exists "Public can submit pending applications while open" on public.applicants;
drop policy if exists "Verified applicants can submit pending applications while open" on public.applicants;
create policy "Verified applicants can submit pending applications while open"
  on public.applicants
  for insert
  to authenticated
  with check (
    (select public.is_application_portal_open())
    and (select public.is_verified_applicant())
    and status = 'Pending'
    and internal_notes = ''
  );

drop function if exists public.get_my_applicant_status();
create function public.get_my_applicant_status()
returns table (
  reference text,
  status text,
  submitted_at timestamptz,
  password_setup_complete boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    'TS-' || upper(substr(replace(applicant.id::text, '-', ''), 1, 8)),
    applicant.status,
    applicant.created_at,
    applicant.password_set_at is not null
  from public.applicants as applicant
  where applicant.account_user_id = (select auth.uid())
  order by applicant.created_at desc;
$$;

revoke all on function public.get_my_applicant_status() from public, anon;
grant execute on function public.get_my_applicant_status() to authenticated;

drop policy if exists "Public can upload application documents while open" on storage.objects;
drop policy if exists "Verified applicants can upload their own documents while open" on storage.objects;
create policy "Verified applicants can upload their own documents while open"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'applicant-documents'
    and (select public.is_application_portal_open())
    and (select public.is_verified_applicant())
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and (storage.foldername(name))[3] in ('cv', 'fayda-front', 'fayda-back')
  );

create or replace function public.validate_applicant_document_paths()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  document jsonb;
  document_kind text;
  storage_path text;
  found_cv boolean := false;
  found_front boolean := false;
  found_back boolean := false;
begin
  for document in select value from jsonb_array_elements(new.documents)
  loop
    document_kind := document ->> 'kind';
    storage_path := document ->> 'storagePath';

    if coalesce(document_kind, '') not in ('cv', 'fayda-front', 'fayda-back')
      or coalesce(document ->> 'name', '') = ''
      or coalesce(document ->> 'type', '') = ''
      or coalesce(document ->> 'size', '') = ''
      or coalesce(new.account_user_id::text, '') = ''
      or coalesce(storage_path, '') !~ (
        '^' || new.account_user_id::text || '/' || new.id::text || '/' ||
        document_kind || '/[A-Za-z0-9._-]+$'
      )
      or not exists (
        select 1
        from storage.objects
        where bucket_id = 'applicant-documents'
          and name = storage_path
      )
    then
      raise exception 'Applicant document metadata is invalid';
    end if;

    if document_kind = 'cv' then found_cv := true; end if;
    if document_kind = 'fayda-front' then found_front := true; end if;
    if document_kind = 'fayda-back' then found_back := true; end if;
  end loop;

  if not (found_cv and found_front and found_back) then
    raise exception 'CV and both Fayda sides are required';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_applicant_document_paths() from public, anon, authenticated;

