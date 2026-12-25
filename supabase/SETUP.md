# Supabase setup

## 1. Configure the app

Copy `.env.example` to `.env.local` and set the project URL and publishable
(or legacy anon) key. These browser values are public; database access must be
restricted with row-level security. Never put a `service_role` key or database
password in `.env.local` or a `VITE_` variable.

Restart Vite after changing environment variables.

## 2. Apply database migrations

In Supabase Dashboard → SQL Editor, run each migration that has not already
been applied, in this order:

1. `supabase/migrations/20261225130000_recruitment_portal_security.sql`
2. `supabase/migrations/20261225160000_applicant_portal_access.sql`
3. `supabase/migrations/20261225170000_admin_applicant_deletion.sql`
4. `supabase/migrations/20261225180000_applicant_deletion_session_reset.sql`
5. `supabase/migrations/20261225190000_applicant_public_submission.sql`
6. `supabase/migrations/20261225200000_applicant_access_codes_and_edits.sql`
7. `supabase/migrations/20261225210000_edge_function_applicant_access_grants.sql`

Migration 1800 creates the `private` schema required by migration 1900. Do not
skip it or run migrations out of order. Do not rerun an already applied
migration.

The migrations create the applicant and administrator tables, private document
bucket, RLS policies, portal-availability controls, and status/deletion RPCs.
The access-code migration adds access-code hashes and server-set edit deadlines.
The final migration grants the server-only `service_role` the applicant table
permissions and availability-function access required by the Edge Functions.
Anonymous applicants cannot select applicant rows or read files from Storage.
The public access Edge Function returns the matching applicant's information
only after checking the email and private access code. Document upload requests
go through that function, which checks the code and edit deadline before
storing a file. Direct anonymous Storage inserts are disabled.

Applications submitted before this change have no access-code hash, so they
cannot use the new applicant review page. Remove test records or arrange a
separate access-code handoff before relying on those legacy applications.

## 3. Deploy the Edge Functions

An Edge Function is a small server-side endpoint hosted by Supabase. This app
uses them to check applicants' private access codes and handle protected file
uploads, and to send and complete approved applicants' password setup. The SQL
Editor is for database migrations; do not paste these TypeScript files there.

If you're using GitHub Codespaces, open the repository and choose Terminal →
New Terminal. Make sure the terminal is at the repository root, where the
`supabase/` folder is visible. You can also use a local VS Code terminal.

Get the project reference from the Supabase Dashboard URL:
`https://supabase.com/dashboard/project/YOUR_PROJECT_REF`. Then run:

```sh
npx --yes supabase@latest login
npx --yes supabase@latest link --project-ref YOUR_PROJECT_REF
npx --yes supabase@latest secrets set APP_URL=https://YOUR_APP_ORIGIN
npx --yes supabase@latest functions deploy applicant-application-access
npx --yes supabase@latest functions deploy reissue-applicant-access-code
npx --yes supabase@latest functions deploy send-applicant-password-setup
npx --yes supabase@latest functions deploy complete-applicant-password-setup
```

Replace `YOUR_PROJECT_REF` with the value from your dashboard URL and
`YOUR_APP_ORIGIN` with the deployed website origin. For local-only testing, use
`http://localhost:5173` as `APP_URL`. The CLI may ask you to authenticate or
enter your database password; enter secrets only into the trusted prompt, not
in chat or source files. Supabase provides the project URL and function keys.
Keep `SUPABASE_SERVICE_ROLE_KEY` inside the function environment only; never
expose it to the browser.

`applicant-application-access` is intentionally configured with
`verify_jwt = false` because applicants are not signed in when reviewing or
editing. The function verifies the high-entropy private code on every request.
The password-setup functions and `reissue-applicant-access-code` remain
protected by JWT verification. Access-code replacement also checks
`recruitment_admins`, stores only the new code hash, and does not extend the
application edit deadline. The replacement code is returned once to the admin
browser so it can be downloaded as a PDF and shared with the applicant.

## 4. Create the first administrator

1. In Supabase Dashboard → Authentication → Users, invite or create the
   administrator account.
2. Copy the Auth user's UUID.
3. Run this SQL after replacing the placeholder:

```sql
insert into public.recruitment_admins (user_id)
values ('REPLACE_WITH_AUTH_USER_UUID')
on conflict (user_id) do nothing;
```

The administrator signs in at `/admin`. A valid Auth user not listed in
`public.recruitment_admins` cannot use the administrator portal.

## 5. Configure Auth email links

Applicants do not verify email before submitting or checking status. Email
sign-in is used only after approval, to set the applicant's password.

- Enable the Email Auth provider.
- Set the Auth Site URL to the deployed app origin.
- Add redirect URLs for `/applicant/set-password` and `/sales`, plus the
  corresponding local development URLs if needed.
- Configure and test the email template and delivery provider. Use custom SMTP
  before launch so approved applicants can reliably receive setup links.

## 6. Verify the applicant flow

- Submit a test application without signing in. Download the confirmation PDF
  and confirm it contains the application email, reference, and 12-character
  access code, but no password. The code is not emailed.
- At `/applicant`, enter the same application email and access code. Confirm
  the status and submitted details are shown.
- In the admin detail view, issue a replacement code and download its PDF.
  Confirm the previous code no longer works, the new code does, and the
  one-hour edit deadline is unchanged.
- Edit the pending application before one hour passes. Confirm text changes
  and replacement files save, and that only replaced files are removed.
- Confirm a wrong code cannot upload a document, and an anonymous direct upload
  to Storage is denied.
- After one hour, confirm status review still works but edits and new uploads
  are rejected. Also confirm an approved or rejected application cannot be
  edited.
- Try a wrong email or code and confirm no applicant details are returned.
- Approve a test applicant. Confirm the setup email opens `/applicant/set-password`,
  the new password is saved, and the applicant can sign in at `/sales`.
- Confirm pending and rejected applicants cannot access the sales portal.
- Confirm administrators can preview documents, but anonymous users cannot
  read documents or applicant rows.
- Delete a synthetic application from its detail view and confirm its private
  files are removed. Deleting the application does not delete its Auth user.
- Toggle application availability and confirm the public form follows the
  setting while existing applicants can still review status.

## 7. Before production

- Add CAPTCHA and server-side rate limits to public application submission,
  email/access-code checks, and document uploads. The private code is
  unguessable, but rate limiting is still needed to deter automated traffic.
- Set upload limits at the edge and validate file contents by signature, not
  only by filename extension or browser MIME type.
- Decide application and identity-document retention, deletion, and consent
  rules. Enable MFA for administrators and restrict who can grant admin access.
- Review backups, audit retention, project region, incident response, and
  email delivery before uploading real identity documents.

The frontend and migrations have not been applied to or deployed to your
Supabase project by this repository setup. Apply and verify them in your own
project before accepting applications.
