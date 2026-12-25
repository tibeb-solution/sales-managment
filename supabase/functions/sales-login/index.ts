import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const usernamePattern = /^ts-[0-9a-f]{32}$/

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return respond({ ok: true })
  if (request.method !== 'POST') return respond({ error: 'Username or password did not match.' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond({ error: 'Sales sign-in is not configured.' }, 500)
  }

  const rawBody = await readBoundedBody(request)
  if (rawBody === null) return respond({ error: 'Username or password did not match.' }, 401)

  let body: unknown
  try {
    body = JSON.parse(rawBody)
  } catch {
    return respond({ error: 'Username or password did not match.' }, 401)
  }
  if (!isRecord(body) || typeof body.username !== 'string' ||
    !usernamePattern.test(body.username.trim().toLowerCase()) ||
    typeof body.password !== 'string' || !/^[0-9a-f]{64}$/.test(body.password)) {
    return respond({ error: 'Username or password did not match.' }, 401)
  }

  const username = body.username.trim().toLowerCase()
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: applicant, error: applicantError } = await adminClient
    .from('applicants')
    .select('id, sales_login_email, sales_login_username, status, account_user_id')
    .eq('sales_login_username', username)
    .maybeSingle()
  if (applicantError) return respond({ error: 'Sales sign-in is temporarily unavailable.' }, 500)
  if (!applicant || applicant.status !== 'Approved' || !applicant.account_user_id ||
    applicant.sales_login_email !== `${username}@login.tibeb.invalid`) {
    return respond({ error: 'Username or password did not match.' }, 401)
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: signIn, error: signInError } = await authClient.auth.signInWithPassword({
    email: applicant.sales_login_email,
    password: body.password,
  })
  if (signInError || !signIn.session || signIn.user.id !== applicant.account_user_id) {
    return respond({ error: 'Login ID or password did not match.' }, 401)
  }

  const { data: currentApplicant, error: currentApplicantError } = await adminClient
    .from('applicants')
    .select('id')
    .eq('id', applicant.id)
    .eq('sales_login_email', applicant.sales_login_email)
    .eq('sales_login_username', username)
    .eq('status', 'Approved')
    .eq('account_user_id', signIn.user.id)
    .maybeSingle()
  if (currentApplicantError) return respond({ error: 'Sales sign-in is temporarily unavailable.' }, 500)
  if (!currentApplicant) return respond({ error: 'Username or password did not match.' }, 401)

  return respond({
    session: {
      access_token: signIn.session.access_token,
      refresh_token: signIn.session.refresh_token,
    },
  })
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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
