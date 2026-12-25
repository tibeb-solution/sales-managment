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
8. `supabase/migrations/20261225220000_code_only_applicant_access_and_sales_accounts.sql`
9. `supabase/migrations/20261225230000_generated_sales_login_credentials.sql`
10. `supabase/migrations/20261225240000_sales_usernames_and_encrypted_credentials.sql`

Migration 1800 creates the `private` schema required by migration 1900. Do not
skip it or run migrations out of order. Do not rerun an already applied
migration.

The migrations create the applicant and administrator tables, private document
bucket, RLS policies, portal-availability controls, and status/deletion RPCs.
The access-code migration adds access-code hashes and server-set edit deadlines.
Migration 2100 grants the server-only `service_role` the applicant table
permissions and availability-function access required by the Edge Functions.
Migration 2400 adds the username field, encrypted password store, and
admin-only credential-linking RPC.
Anonymous applicants cannot select applicant rows or read files from Storage.
The public access Edge Function returns the matching applicant's information
only after checking the private access code. Document upload requests go
through that function, which checks the code and edit deadline before storing
a file. Direct anonymous Storage inserts are disabled.

Applications submitted before this change have no access-code hash, so they
cannot use the new applicant review page until an administrator issues a code.
The migration preserves historic email values but makes them optional and
removes email from applicant submission and access.

## 3. Deploy the Edge Functions

An Edge Function is a small server-side endpoint hosted by Supabase. This app
uses them to check applicants' private access codes and handle protected file
uploads, create approved applicants' sales accounts, and securely sign them
in. The SQL Editor is for database migrations; do not paste these TypeScript
files there.

If you're using GitHub Codespaces, open the repository and choose Terminal →
New Terminal. Make sure the terminal is at the repository root, where the
`supabase/` folder is visible. You can also use a local VS Code terminal.

Get the project reference from the Supabase Dashboard URL:
`https://supabase.com/dashboard/project/YOUR_PROJECT_REF`. Then run:

```sh
npx --yes supabase@latest login
npx --yes supabase@latest link --project-ref YOUR_PROJECT_REF
npx --yes supabase@latest functions deploy applicant-application-access
npx --yes supabase@latest functions deploy reissue-applicant-access-code
npx --yes supabase@latest functions deploy create-applicant-sales-account
npx --yes supabase@latest functions deploy sales-login
```

If the email password-setup functions were previously deployed, remove
`send-applicant-password-setup` and `complete-applicant-password-setup` from
the Supabase Dashboard → Edge Functions after deploying the replacements.

Replace `YOUR_PROJECT_REF` with the value from your dashboard URL. The CLI may
ask you to authenticate or enter your database password; enter secrets only
into the trusted prompt, not in chat or source files. Supabase provides the
project URL and function keys. Keep `SUPABASE_SERVICE_ROLE_KEY` inside the
function environment only; never expose it to the browser.

`applicant-application-access` and `sales-login` are intentionally configured
with `verify_jwt = false`: applicants use a private access code for status and
the username/password flow for sales sign-in. The access function checks the
high-entropy private code on every request; the sales-login function checks
that the username belongs to an approved applicant before returning a session.
`create-applicant-sales-account` and `reissue-applicant-access-code` require a
valid administrator JWT and also check `recruitment_admins`. Access-code
replacement stores only the new code hash and does not extend the application
edit deadline. The replacement code is returned once to the admin browser so
it can be downloaded as a PDF and shared with the applicant.

The `applicant_sales_credentials` table stores only AES-GCM-encrypted sales
passwords and is inaccessible to browser roles. The admin-only Edge Function
decrypts the current password only when generating credentials or preparing a
PDF. The PDF itself is generated in the browser and is never stored.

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

## 5. Configure password sign-in and credential encryption

Enable the Email provider and password sign-in in Supabase Auth. No SMTP
provider or applicant email delivery is required: Supabase Auth uses an
internal, non-deliverable address, but the applicant signs in with a random
username and password. The admin-only function creates the Auth user as
already confirmed. Administrator sign-in continues to use the administrator's
own Auth email and password.

Set `SALES_CREDENTIALS_ENCRYPTION_KEY` in Supabase Dashboard → Edge Functions
→ Secrets. Use a cryptographically random 64-character
hexadecimal value (32 random bytes), for example from `openssl rand -hex 32`.
Keep a secure backup, and never commit or share the key. Do not rotate it
unless you first re-encrypt saved credentials; losing it means admins must
generate new passwords before downloading PDFs.

Sales accounts created before this migration do not have an encrypted
password copy. After applying the migration and setting the secret, open each
existing approved applicant and generate a new username and password once.
After that, the current credentials PDF can be downloaded repeatedly.

## 6. Verify the applicant flow

- Submit a test application without entering an email or signing in. Download
  the confirmation PDF and confirm it contains the reference and 12-character
  access code, but no password.
- At `/applicant`, enter the access code alone. Confirm the status and submitted
  details are shown.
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
- Try a wrong access code and confirm no applicant details are returned.
- Approve a test applicant. Confirm credentials are generated automatically
  in the admin detail view. Download the PDF more than once and confirm it
  contains the current username and password each time. Share it privately,
  then confirm the approved applicant can sign in at `/sales` using the
  username field. Verify that no email is sent.
- Confirm pending and rejected applicants cannot access the sales portal.
- Confirm administrators can preview documents, but anonymous users cannot
  read documents or applicant rows.
- Delete a synthetic application from its detail view and confirm its private
  files are removed. Deleting the application does not delete its Auth user.
- Toggle application availability and confirm the public form follows the
  setting while existing applicants can still review status.

## 7. Before production

- Add CAPTCHA and server-side rate limits to public submissions, access-code
  checks, sales login, and document uploads. The private code is unguessable,
  but rate limiting is still needed to deter automated traffic.
- Set upload limits at the edge and validate file contents by signature, not
  only by filename extension or browser MIME type.
- Decide application and identity-document retention, deletion, and consent
  rules. Enable MFA for administrators and restrict who can grant admin access.
- Review backups, audit retention, project region, and incident response before
  uploading real identity documents.

The frontend and migrations have not been applied to or deployed to your
Supabase project by this repository setup. Apply and verify them in your own
project before accepting applications.
