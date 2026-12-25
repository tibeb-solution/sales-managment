import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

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
    !/^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$/.test(body.username) ||
    typeof body.password !== 'string' || body.password.length < 1 || body.password.length > 128) {
    return respond({ error: 'Username or password did not match.' }, 401)
  }

  const username = body.username.toLowerCase()
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: applicant, error: applicantError } = await adminClient
    .from('applicants')
    .select('id, primary_phone, status, account_user_id')
    .eq('username', username)
    .maybeSingle()
  if (applicantError) return respond({ error: 'Sales sign-in is temporarily unavailable.' }, 500)
  if (!applicant || applicant.status !== 'Approved' || !applicant.account_user_id) {
    return respond({ error: 'Username or password did not match.' }, 401)
  }

  const phone = normalizeEthiopianPhone(applicant.primary_phone)
  if (!phone) return respond({ error: 'Username or password did not match.' }, 401)

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: signIn, error: signInError } = await authClient.auth.signInWithPassword({
    phone,
    password: body.password,
  })
  if (signInError || !signIn.session || signIn.user.id !== applicant.account_user_id) {
    return respond({ error: 'Username or password did not match.' }, 401)
  }

  const { data: currentApplicant, error: currentApplicantError } = await adminClient
    .from('applicants')
    .select('id')
    .eq('id', applicant.id)
    .eq('status', 'Approved')
    .eq('account_user_id', signIn.user.id)
    .eq('username', username)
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
