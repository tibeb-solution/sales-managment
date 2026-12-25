import { createClient } from 'npm:@supabase/supabase-js@2'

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
  const authorization = request.headers.get('Authorization')
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !authorization) {
    return respond({ error: 'Access-code replacement is not configured.' }, 500)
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

  const rawCode = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => alphabet.charAt(byte % alphabet.length)).join('')
  const accessCode = `${rawCode.slice(0, 4)}-${rawCode.slice(4, 8)}-${rawCode.slice(8)}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawCode))
  const accessHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: applicant, error: updateError } = await adminClient
    .from('applicants')
    .update({ portal_access_hash: accessHash })
    .eq('id', applicantId)
    .select('id')
    .maybeSingle()

  if (updateError) return respond({ error: 'Could not save the replacement access code.' }, 500)
  if (!applicant) return respond({ error: 'The application could not be found.' }, 404)

  return respond({ accessCode })
})

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

function isUuid(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function respond(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders, 'Cache-Control': 'no-store' },
  })
}
