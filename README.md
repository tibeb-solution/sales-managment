# Tibeb Solutions Recruitment Portal

React application for sales representative applications and administrator
review.

## Run locally

```bash
npm install
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`.
Never put a service-role key or database password in frontend environment
variables.

## Supabase setup

Follow [supabase/SETUP.md](./supabase/SETUP.md) to apply migrations in order,
add an administrator, and deploy the Edge Functions.

Applicants submit without an account or email address. After submission, they
can download a PDF containing the application reference and 12-character
private access code, grouped as `XXXX-XXXX-XXXX`. They use that code alone to
review their status. An administrator can issue a replacement code if it is
lost; doing so immediately invalidates the old code. While the application is
pending, they can edit it for one hour from submission; the deadline is
enforced by the database and the access function. Status review remains
available after the edit window ends.

When an administrator approves an applicant, the system automatically creates
a generated login ID and random password. The ID looks like an email address
but uses the reserved `.invalid` domain, so it is not a mailbox and no email is
sent. The administrator can download the credentials as a PDF and share it
privately; generating a new password invalidates the previous one. Anyone can
open the sign-in page at `/sales`, but only approved representatives with valid
credentials can sign in. Applicants can check their status at `/applicant`;
the sales workspace is not implemented yet. Applicant email values from older
records are preserved but are no longer collected or used. Administrator
access remains limited to Auth users listed in `public.recruitment_admins`.

The `applicant-documents` bucket is private. Applicant reads, edits, uploads,
and replacement-file cleanup go through the `applicant-application-access`
Edge Function. Admin document previews use short-lived signed links. Before
accepting real applications, add request rate limits and CAPTCHA protection
for public submissions, access-code checks, and uploads. Review the privacy and
retention checklist in `supabase/SETUP.md`.

## Checks

```bash
npm run lint
npm run build
```
