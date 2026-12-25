grant delete on public.applicants to authenticated;

drop policy if exists "Admins can delete applicants" on public.applicants;
create policy "Admins can delete applicants"
  on public.applicants
  for delete
  to authenticated
  using ((select public.is_recruitment_admin()));
