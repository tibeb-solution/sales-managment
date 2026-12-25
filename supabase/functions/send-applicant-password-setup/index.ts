import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const appUrl = Deno.env.get('APP_URL')
  const authorization = request.headers.get('Authorization')
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !appUrl || !authorization) {
    return respond({ error: 'Password setup email is not configured.' }, 500)
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: { user }, error: userError } = await userClient.auth.getUser()
  if (userError || !user) return respond({ error: 'Administrator sign-in is required.' }, 401)

  const { data: membership, error: membershipError } = await userClient
    .from('recruitment_admins')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle()
  if (membershipError) return respond({ error: 'Could not verify administrator access.' }, 500)
  if (!membership) return respond({ error: 'Administrator access is required.' }, 403)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return respond({ error: 'A valid applicant ID is required.' }, 400)
  }
  if (typeof body !== 'object' || body === null || !('applicantId' in body)) {
    return respond({ error: 'A valid applicant ID is required.' }, 400)
  }
  const applicantId = body.applicantId
  if (!isUuid(applicantId)) return respond({ error: 'A valid applicant ID is required.' }, 400)

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: applicant, error: applicantError } = await adminClient
    .from('applicants')
    .select('email, status, account_user_id')
    .eq('id', applicantId)
    .maybeSingle()

  if (applicantError) return respond({ error: 'Could not load the applicant account.' }, 500)
  if (!applicant || applicant.status !== 'Approved' || !applicant.email) {
    return respond({ error: 'Only an approved applicant with an email address can receive a setup link.' }, 409)
  }

  const email = applicant.email.trim().toLowerCase()
  let redirectTo: string
  try {
    redirectTo = new URL('/applicant/set-password', appUrl).toString()
  } catch {
    return respond({ error: 'The application URL is not configured correctly.' }, 500)
  }

  const accountUserId = applicant.account_user_id
  if (!accountUserId) {
    let accountUser: User | null
    try {
      accountUser = await findAuthUserByEmail(adminClient, email)
    } catch (error) {
      return respond({ error: error instanceof Error ? error.message : 'Could not locate the applicant sign-in.' }, 500)
    }

    if (!accountUser) {
      const { data, error } = await adminClient.auth.admin.createUser({
        email,
        email_confirm: false,
      })
      if (error || !data.user) {
        return respond({ error: `Could not prepare applicant sign-in: ${error?.message ?? 'No user was returned.'}` }, 500)
      }
      accountUser = data.user
    }

    const { data: linkedApplicant, error: linkError } = await adminClient
      .from('applicants')
      .update({ account_user_id: accountUser.id })
      .eq('id', applicantId)
      .eq('status', 'Approved')
      .is('account_user_id', null)
      .select('id')
      .maybeSingle()
    if (linkError) return respond({ error: 'Could not link the approved application to its email sign-in.' }, 500)

    if (!linkedApplicant) {
      const { data: currentApplicant, error: reloadError } = await adminClient
        .from('applicants')
        .select('account_user_id')
        .eq('id', applicantId)
        .eq('status', 'Approved')
        .maybeSingle()
      if (reloadError || currentApplicant?.account_user_id !== accountUser.id) {
        return respond({ error: 'The application changed while its sign-in was being prepared. Retry the setup email.' }, 409)
      }
    }
  }

  const mailClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { error: mailError } = await mailClient.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: redirectTo,
    },
  })
  if (mailError) return respond({ error: `Could not send the password setup email: ${mailError.message}` }, 502)

  return respond({ sent: true })
})

async function findAuthUserByEmail(adminClient: SupabaseClient, email: string) {
  const perPage = 1000
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage })
    if (error) throw new Error(`Could not search applicant sign-ins: ${error.message}`)
    const user = data.users.find((candidate) => candidate.email?.trim().toLowerCase() === email)
    if (user) return user
    if (data.users.length < perPage) return null
  }
  throw new Error('Could not search applicant sign-ins because the account list exceeded the supported range.')
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function respond(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: corsHeaders })
}
