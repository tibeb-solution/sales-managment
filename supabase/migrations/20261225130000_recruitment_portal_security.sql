create table if not exists public.recruitment_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.recruitment_admins enable row level security;
revoke all on public.recruitment_admins from public, anon, authenticated;
grant select on public.recruitment_admins to authenticated;

drop policy if exists "Admins can read their own membership" on public.recruitment_admins;
create policy "Admins can read their own membership"
  on public.recruitment_admins
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.is_recruitment_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.recruitment_admins
    where user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_recruitment_admin() from public;
grant execute on function public.is_recruitment_admin() to anon, authenticated;

create table if not exists public.portal_settings (
  id text primary key check (id = 'main'),
  is_open boolean not null default true,
  opens_at timestamptz,
  closes_at timestamptz,
  updated_at timestamptz not null default now(),
  check (opens_at is null or closes_at is null or closes_at > opens_at)
);

insert into public.portal_settings (id, is_open)
values ('main', true)
on conflict (id) do nothing;

alter table public.portal_settings enable row level security;
revoke all on public.portal_settings from public, anon, authenticated;
grant select on public.portal_settings to authenticated;
grant update (is_open, opens_at, closes_at, updated_at) on public.portal_settings to authenticated;

drop policy if exists "Admins can manage portal settings" on public.portal_settings;
create policy "Admins can manage portal settings"
  on public.portal_settings
  for all
  to authenticated
  using ((select public.is_recruitment_admin()))
  with check ((select public.is_recruitment_admin()));

create or replace function public.is_application_portal_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select is_open
        and (opens_at is null or opens_at <= now())
        and (closes_at is null or closes_at > now())
      from public.portal_settings
      where id = 'main'
    ),
    false
  );
$$;

revoke all on function public.is_application_portal_open() from public;
grant execute on function public.is_application_portal_open() to anon, authenticated;

create or replace function public.touch_portal_settings_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.touch_portal_settings_updated_at() from public, anon, authenticated;
drop trigger if exists touch_portal_settings_updated_at on public.portal_settings;
create trigger touch_portal_settings_updated_at
  before update on public.portal_settings
  for each row execute function public.touch_portal_settings_updated_at();

create table if not exists public.applicants (
  id uuid primary key default gen_random_uuid(),
  first_name text not null check (length(btrim(first_name)) between 1 and 100),
  last_name text not null check (length(btrim(last_name)) between 1 and 100),
  email text not null default '' check (length(email) <= 254),
  primary_phone text not null check (length(btrim(primary_phone)) between 7 and 40),
  alternate_phone text check (alternate_phone is null or length(alternate_phone) <= 40),
  address text not null check (length(btrim(address)) between 1 and 500),
  occupation text not null check (length(btrim(occupation)) between 1 and 200),
  previous_experience text not null check (length(btrim(previous_experience)) between 1 and 5000),
  sales_experience text not null default '' check (length(sales_experience) <= 5000),
  skills text not null default '' check (length(skills) <= 5000),
  statement text not null check (length(btrim(statement)) between 20 and 10000),
  documents jsonb not null,
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected')),
  internal_notes text not null default '',
  created_at timestamptz not null default now(),
  check (
    case
      when jsonb_typeof(documents) = 'array' then
        jsonb_array_length(documents) = 3
        and documents @> '[{"kind":"cv"},{"kind":"fayda-front"},{"kind":"fayda-back"}]'::jsonb
      else false
    end
  )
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
      or coalesce(storage_path, '') !~ ('^' || new.id::text || '/' || document_kind || '/[A-Za-z0-9._-]+$')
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
drop trigger if exists validate_applicant_document_paths on public.applicants;
create trigger validate_applicant_document_paths
  before insert or update of documents on public.applicants
  for each row execute function public.validate_applicant_document_paths();

alter table public.applicants enable row level security;
revoke all on public.applicants from public, anon, authenticated;
grant insert (
  id, first_name, last_name, email, primary_phone, alternate_phone, address,
  occupation, previous_experience, sales_experience, skills, statement, documents
) on public.applicants to anon, authenticated;
grant select on public.applicants to authenticated;
grant update (status, internal_notes) on public.applicants to authenticated;

drop policy if exists "Public can submit pending applications while open" on public.applicants;
create policy "Public can submit pending applications while open"
  on public.applicants
  for insert
  to anon, authenticated
  with check (
    (select public.is_application_portal_open())
    and status = 'Pending'
    and internal_notes = ''
  );

drop policy if exists "Admins can read applicants" on public.applicants;
create policy "Admins can read applicants"
  on public.applicants
  for select
  to authenticated
  using ((select public.is_recruitment_admin()));

drop policy if exists "Admins can update applicant review fields" on public.applicants;
create policy "Admins can update applicant review fields"
  on public.applicants
  for update
  to authenticated
  using ((select public.is_recruitment_admin()))
  with check ((select public.is_recruitment_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'applicant-documents',
  'applicant-documents',
  false,
  5242880,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
    'image/webp'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can upload application documents while open" on storage.objects;
create policy "Public can upload application documents while open"
  on storage.objects
  for insert
  to anon, authenticated
  with check (
    bucket_id = 'applicant-documents'
    and (select public.is_application_portal_open())
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and (storage.foldername(name))[2] in ('cv', 'fayda-front', 'fayda-back')
  );

drop policy if exists "Admins can read application documents" on storage.objects;
create policy "Admins can read application documents"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'applicant-documents'
    and (select public.is_recruitment_admin())
  );

drop policy if exists "Admins can delete application documents" on storage.objects;
create policy "Admins can delete application documents"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'applicant-documents'
    and (select public.is_recruitment_admin())
  );
