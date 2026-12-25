import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return respond({ ok: true })
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const authorization = request.headers.get('Authorization')
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !authorization) {
    return respond({ error: 'Sales account management is not configured.' }, 500)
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

  const rawBody = await readBoundedBody(request)
  if (rawBody === null) return respond({ error: 'The sales account request is too large.' }, 413)

  let body: unknown
  try {
    body = JSON.parse(rawBody)
  } catch {
    return respond({ error: 'Enter a valid username, password, and applicant ID.' }, 400)
  }
  if (!isRecord(body) || !isUuid(body.applicantId) ||
    typeof body.username !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$/.test(body.username) ||
    typeof body.password !== 'string' || body.password.length < 12 || body.password.length > 128) {
    return respond({ error: 'Use a 3–32 character username and a password between 12 and 128 characters.' }, 400)
  }

  const username = body.username.toLowerCase()
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: applicant, error: applicantError } = await adminClient
    .from('applicants')
    .select('id, primary_phone, status, account_user_id')
    .eq('id', body.applicantId)
    .maybeSingle()

  if (applicantError) return respond({ error: 'Could not load this applicant.' }, 500)
  if (!applicant || applicant.status !== 'Approved') {
    return respond({ error: 'Only approved applicants can receive a sales login.' }, 409)
  }

  const phone = normalizeEthiopianPhone(applicant.primary_phone)
  if (!phone) return respond({ error: 'The applicant phone number is not valid for sales sign-in.' }, 409)

  const { data: usernameOwner, error: usernameError } = await adminClient
    .from('applicants')
    .select('id')
    .eq('username', username)
    .neq('id', applicant.id)
    .maybeSingle()
  if (usernameError) return respond({ error: 'Could not check username availability.' }, 500)
  if (usernameOwner) return respond({ error: 'That username is already in use. Choose another.' }, 409)

  const authResult = applicant.account_user_id
    ? await adminClient.auth.admin.updateUserById(applicant.account_user_id, {
      phone,
      phone_confirm: true,
      password: body.password,
    })
    : await adminClient.auth.admin.createUser({
      phone,
      phone_confirm: true,
      password: body.password,
    })
  if (authResult.error || !authResult.data.user) {
    console.error('Sales Auth account could not be provisioned', {
      applicantId: applicant.id,
      code: authResult.error?.code,
      message: authResult.error?.message,
    })
    return respond({ error: 'Could not create the sales login. Check the applicant phone number and try again.' }, 409)
  }

  let applicantUpdate = adminClient
    .from('applicants')
    .update({
      username,
      account_user_id: authResult.data.user.id,
    })
    .eq('id', applicant.id)
    .eq('status', 'Approved')
  applicantUpdate = applicant.account_user_id
    ? applicantUpdate.eq('account_user_id', applicant.account_user_id)
    : applicantUpdate.is('account_user_id', null)
  const { data: savedApplicant, error: saveError } = await applicantUpdate
    .select('id')
    .maybeSingle()

  if (saveError || !savedApplicant) {
    console.error('Sales account link could not be saved', {
      applicantId: applicant.id,
      code: saveError?.code,
      message: saveError?.message,
    })
    if (!applicant.account_user_id) {
      const { error: cleanupError } = await adminClient.auth.admin.deleteUser(authResult.data.user.id)
      if (cleanupError) {
        console.error('Unlinked sales Auth user could not be removed', {
          userId: authResult.data.user.id,
          message: cleanupError.message,
        })
      }
    }
    return respond({ error: 'The sales login could not be linked. Refresh the applicant and try again.' }, 409)
  }

  return respond({ saved: true })
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function normalizeEthiopianPhone(value: string) {
  const digits = value.replace(/\D/g, '')
  const localNumber = digits.startsWith('251')
    ? digits.slice(3)
    : digits.startsWith('0')
      ? digits.slice(1)
      : digits
  return /^9\d{8}$/.test(localNumber) ? `+251${localNumber}` : null
}

async function readBoundedBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader()
  if (!reader) return null
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    totalBytes += value.byteLength
    if (totalBytes > 16_384) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

function respond(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders, 'Cache-Control': 'no-store' },
  })
}
