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

  new.account_user_id := null;

  if auth.uid() is null or not public.is_verified_applicant() then
    return new;
  end if;

  select lower(email)
    into verified_email
    from auth.users
    where id = (select auth.uid());

  if verified_email is not null and verified_email = lower(btrim(new.email)) then
    new.email := verified_email;
    new.account_user_id := (select auth.uid());
  end if;

  return new;
end;
$$;

drop policy if exists "Public can submit pending applications while open" on public.applicants;
drop policy if exists "Verified applicants can submit pending applications while open" on public.applicants;
create policy "Public can submit pending applications while open"
  on public.applicants
  for insert
  to anon, authenticated
  with check (
    (select public.is_application_portal_open())
    and status = 'Pending'
    and internal_notes = ''
  );

grant insert (
  id, first_name, last_name, email, primary_phone, alternate_phone, address,
  occupation, previous_experience, sales_experience, skills, statement, documents
) on public.applicants to anon, authenticated;

drop policy if exists "Public can upload application documents while open" on storage.objects;
drop policy if exists "Verified applicants can upload their own documents while open" on storage.objects;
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
  new_path_matches boolean;
  legacy_path_matches boolean;
  found_cv boolean := false;
  found_front boolean := false;
  found_back boolean := false;
begin
  for document in select value from jsonb_array_elements(new.documents)
  loop
    document_kind := document ->> 'kind';
    storage_path := document ->> 'storagePath';

    if coalesce(document_kind, '') not in ('cv', 'fayda-front', 'fayda-back') then
      raise exception 'Applicant document metadata is invalid';
    end if;

    new_path_matches := coalesce(storage_path, '') ~ (
      '^' || new.id::text || '/' || document_kind || '/[A-Za-z0-9._-]+$'
    );
    legacy_path_matches := coalesce(
      new.account_user_id is not null
      and coalesce(storage_path, '') ~ (
          '^' || new.account_user_id::text || '/' || new.id::text || '/' ||
          document_kind || '/[A-Za-z0-9._-]+$'
        ),
      false
    );

    if coalesce(document ->> 'name', '') = ''
      or coalesce(document ->> 'type', '') = ''
      or coalesce(document ->> 'size', '') = ''
      or not (new_path_matches or legacy_path_matches)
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

create index if not exists applicants_unlinked_email_idx
  on public.applicants (lower(btrim(email)))
  where account_user_id is null;

create or replace function public.get_my_applicant_status()
returns table (
  reference text,
  status text,
  submitted_at timestamptz,
  password_setup_complete boolean
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  verified_email text;
begin
  if auth.uid() is null or not public.is_verified_applicant() then
    return;
  end if;

  select lower(email)
    into verified_email
    from auth.users
    where id = (select auth.uid());

  if verified_email is null then
    return;
  end if;

  update public.applicants as applicant
    set account_user_id = (select auth.uid())
    where applicant.account_user_id is null
      and lower(btrim(applicant.email)) = verified_email;

  return query
    select
      'TS-' || upper(substr(replace(applicant.id::text, '-', ''), 1, 8)),
      applicant.status,
      applicant.created_at,
      applicant.password_set_at is not null
    from public.applicants as applicant
    where applicant.account_user_id = (select auth.uid())
    order by applicant.created_at desc;
end;
$$;

revoke all on function public.get_my_applicant_status() from public, anon;
grant execute on function public.get_my_applicant_status() to authenticated;

drop trigger if exists clear_applicant_deletion_state_on_insert on public.applicants;
drop trigger if exists clear_applicant_deletion_state_on_link on public.applicants;
create trigger clear_applicant_deletion_state_on_link
  after insert or update of account_user_id on public.applicants
  for each row execute function private.clear_applicant_deletion_state_on_insert();
