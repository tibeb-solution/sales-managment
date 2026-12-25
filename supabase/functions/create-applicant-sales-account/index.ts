import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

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
    return respond({ error: 'A valid applicant ID is required.' }, 400)
  }
  if (!isRecord(body) || !isUuid(body.applicantId)) {
    return respond({ error: 'A valid applicant ID is required.' }, 400)
  }
  const action = body.action ?? 'ensure'
  if (action !== 'ensure' && action !== 'rotate' && action !== 'read') {
    return respond({ error: 'A valid credential action is required.' }, 400)
  }

  let encryptionKey: CryptoKey
  try {
    encryptionKey = await loadEncryptionKey()
  } catch {
    return respond({ error: 'Credential encryption is not configured. Set the sales credential encryption secret.' }, 500)
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: applicant, error: applicantError } = await adminClient
    .from('applicants')
    .select('id, status, account_user_id, sales_login_username, sales_login_email')
    .eq('id', body.applicantId)
    .maybeSingle()

  if (applicantError) return respond({ error: 'Could not load this applicant.' }, 500)
  if (!applicant || applicant.status !== 'Approved') {
    return respond({ error: 'Only approved applicants can receive sales credentials.' }, 409)
  }

  const hasLinkedAccount = applicant.account_user_id !== null &&
    applicant.sales_login_username !== null &&
    applicant.sales_login_email === `${applicant.sales_login_username}@login.tibeb.invalid`

  if (action === 'read') {
    if (!hasLinkedAccount) return respond({ error: 'This applicant does not have a sales account yet.' }, 409)
    const { credentials, error } = await readStoredCredentials(adminClient, applicant.id, encryptionKey)
    if (error === 'No saved credential was found.') {
      return respond({ error: 'These credentials predate repeat downloads. Generate a new username and password first.' }, 409)
    }
    if (error) return respond({ error }, 500)
    return respond({ credentials: { username: applicant.sales_login_username, password: credentials } })
  }

  if (action === 'ensure' && hasLinkedAccount) {
    const savedCredentials = await readStoredCredentials(adminClient, applicant.id, encryptionKey)
    if (savedCredentials.error) {
      if (savedCredentials.error !== 'No saved credential was found.') {
        return respond({ error: savedCredentials.error }, 500)
      }
    } else {
      return respond({ username: applicant.sales_login_username })
    }
  }

  const username = `ts-${generateHex(16)}`
  const loginEmail = `${username}@login.tibeb.invalid`
  const password = generateHex(32)
  const { iv, ciphertext } = await encryptPassword(password, encryptionKey)

  const { data: authResult, error: authError } = await adminClient.auth.admin.createUser({
    email: loginEmail,
    email_confirm: true,
    password,
  })
  if (authError || !authResult.user) {
    console.error('Sales Auth account could not be provisioned', {
      applicantId: applicant.id,
      code: authError?.code,
      message: authError?.message,
    })
    return respond({ error: 'Could not create the sales login. Try generating the credentials again.' }, 409)
  }

  const { data: saved, error: saveError } = await adminClient.rpc('save_applicant_sales_credentials', {
    p_applicant_id: applicant.id,
    p_expected_account_user_id: applicant.account_user_id,
    p_account_user_id: authResult.user.id,
    p_username: username,
    p_password_iv: iv,
    p_password_ciphertext: ciphertext,
  })

  if (saveError || saved !== true) {
    console.error('Sales credentials could not be saved', {
      applicantId: applicant.id,
      code: saveError?.code,
      message: saveError?.message,
    })
    const { error: cleanupError } = await adminClient.auth.admin.deleteUser(authResult.user.id)
    if (cleanupError) {
      console.error('Unlinked sales Auth user could not be removed', {
        userId: authResult.user.id,
        message: cleanupError.message,
      })
    }
    return respond({ error: 'Credentials could not be saved securely. Refresh the applicant and try again.' }, 409)
  }

  if (applicant.account_user_id) {
    const { error: oldUserError } = await adminClient.auth.admin.deleteUser(applicant.account_user_id)
    if (oldUserError) {
      console.error('Replaced sales Auth account could not be removed', {
        applicantId: applicant.id,
        userId: applicant.account_user_id,
        message: oldUserError.message,
      })
    }
  }

  return respond({ username })
})

async function readStoredCredentials(
  adminClient: SupabaseClient,
  applicantId: string,
  key: CryptoKey,
): Promise<{ credentials: string; error: null } | { credentials: null; error: string }> {
  const { data, error } = await adminClient
    .from('applicant_sales_credentials')
    .select('password_iv, password_ciphertext')
    .eq('applicant_id', applicantId)
    .maybeSingle()

  if (error) return { credentials: null, error: 'Saved credentials could not be loaded.' }
  if (!data) return { credentials: null, error: 'No saved credential was found.' }

  try {
    const credentials = await decryptPassword(data.password_iv, data.password_ciphertext, key)
    return { credentials, error: null }
  } catch {
    return { credentials: null, error: 'Saved credentials could not be decrypted. Check the encryption secret.' }
  }
}

async function loadEncryptionKey(): Promise<CryptoKey> {
  const keyHex = Deno.env.get('SALES_CREDENTIALS_ENCRYPTION_KEY')
  if (!keyHex || !/^[0-9a-f]{64}$/i.test(keyHex)) {
    throw new Error('Sales credential encryption key is missing or invalid.')
  }
  return crypto.subtle.importKey('raw', fromHex(keyHex), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

async function encryptPassword(password: string, key: CryptoKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(password),
  )
  return { iv: toHex(iv), ciphertext: toHex(new Uint8Array(encrypted)) }
}

async function decryptPassword(ivHex: string, ciphertextHex: string, key: CryptoKey) {
  if (!/^[0-9a-f]{24}$/i.test(ivHex) || !/^[0-9a-f]{160}$/i.test(ciphertextHex)) {
    throw new Error('Stored sales credentials have an invalid format.')
  }
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromHex(ivHex) },
    key,
    fromHex(ciphertextHex),
  )
  const password = new TextDecoder().decode(decrypted)
  if (!/^[0-9a-f]{64}$/.test(password)) throw new Error('Stored sales password has an invalid format.')
  return password
}

function generateHex(byteLength: number) {
  return toHex(crypto.getRandomValues(new Uint8Array(byteLength)))
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function fromHex(hex: string) {
  return Uint8Array.from({ length: hex.length / 2 }, (_, index) =>
    Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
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
