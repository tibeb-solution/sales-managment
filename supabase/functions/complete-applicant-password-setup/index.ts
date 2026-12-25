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
    return respond({ error: 'Password setup is not configured.' }, 500)
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: { user }, error: userError } = await userClient.auth.getUser()
  if (userError || !user) return respond({ error: 'A valid applicant session is required.' }, 401)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return respond({ error: 'A new password is required.' }, 400)
  }
  if (typeof body !== 'object' || body === null || !('password' in body)) {
    return respond({ error: 'A new password is required.' }, 400)
  }
  const password = body.password
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    return respond({ error: 'Choose a password between 12 and 128 characters.' }, 400)
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: applicant, error: applicantError } = await adminClient
    .from('applicants')
    .select('id')
    .eq('account_user_id', user.id)
    .eq('status', 'Approved')
    .limit(1)
    .maybeSingle()
  if (applicantError) return respond({ error: 'Could not verify applicant access.' }, 500)
  if (!applicant) return respond({ error: 'Password setup is available only to approved applicants.' }, 403)

  const { error: passwordError } = await adminClient.auth.admin.updateUserById(user.id, { password })
  if (passwordError) return respond({ error: `Could not save the new password: ${passwordError.message}` }, 400)

  const { error: updateError } = await adminClient
    .from('applicants')
    .update({ password_set_at: new Date().toISOString() })
    .eq('account_user_id', user.id)
    .eq('status', 'Approved')
  if (updateError) return respond({ error: 'The password was changed, but applicant access could not be updated. Please retry.' }, 500)

  return respond({ updated: true })
})

function respond(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: corsHeaders })
}
