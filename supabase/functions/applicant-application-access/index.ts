import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const bucket = 'applicant-documents'
const maxRequestBytes = 100_000
const maxUploadRequestBytes = 5 * 1024 * 1024 + 64 * 1024
const documentKinds = ['cv', 'fayda-front', 'fayda-back'] as const
type ApplicantDocumentKind = typeof documentKinds[number]

interface ApplicantRecord {
  id: string
  first_name: string
  last_name: string
  email: string
  primary_phone: string
  alternate_phone: string | null
  address: string
  occupation: string
  previous_experience: string
  sales_experience: string
  skills: string
  statement: string
  documents: unknown
  status: 'Pending' | 'Approved' | 'Rejected'
  created_at: string
  edit_until: string | null
  password_set_at: string | null
}

interface ApplicantDocumentRecord {
  name: string
  type: string
  size: string
  kind: ApplicantDocumentKind
  storagePath: string
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405)
  const isMultipart = request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;') ?? false
  const maxBytes = isMultipart ? maxUploadRequestBytes : maxRequestBytes
  if (Number(request.headers.get('content-length') ?? 0) > maxBytes) {
    return respond({ error: 'The application update is too large.' }, 413)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) return respond({ error: 'Application access is not configured.' }, 500)

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  if (isMultipart) return uploadApplicantDocument(request, adminClient)

  const parsedBody = await readRequestBody(request)
  if (!parsedBody.ok) {
    return parsedBody.error === 'too-large'
      ? respond({ error: 'The application update is too large.' }, 413)
      : respond({ error: 'Enter your email and private access code.' }, 400)
  }
  const body = parsedBody.body
  if (!isRecord(body) || typeof body.action !== 'string') {
    return respond({ error: 'Choose an application action.' }, 400)
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const accessCode = typeof body.accessCode === 'string' ? normalizeAccessCode(body.accessCode) : ''
  if (!isValidEmail(email) || !isValidAccessCode(accessCode)) {
    return respond({ error: 'Enter the email and private access code from your application.' }, 400)
  }

  const accessHash = await hashAccessCode(accessCode)
  if (body.action === 'cleanup' && body.newApplication === true) {
    return cleanupUnsubmittedUploads(adminClient, body)
  }

  const { data: applicant, error: applicantError } = await adminClient
    .from('applicants')
    .select('id, first_name, last_name, email, primary_phone, alternate_phone, address, occupation, previous_experience, sales_experience, skills, statement, documents, status, created_at, edit_until, password_set_at')
    .eq('email', email)
    .eq('portal_access_hash', accessHash)
    .maybeSingle()

  if (applicantError) return respond({ error: 'Could not open this application. Try again.' }, 500)
  if (!applicant) return respond({ error: 'The email or private access code did not match an application.' }, 404)

  const currentDocuments = parseDocuments(applicant.documents, applicant.id)
  if (!currentDocuments) return respond({ error: 'Application documents could not be verified.' }, 500)

  if (body.action === 'read') {
    return respond({ application: toPublicApplication(applicant, currentDocuments) })
  }

  if (body.action === 'cleanup') {
    if (!Array.isArray(body.storagePaths) || body.storagePaths.length > 3 ||
      !body.storagePaths.every((path) => typeof path === 'string')) {
      return respond({ error: 'The temporary upload list is invalid.' }, 400)
    }
    const currentPaths = new Set(currentDocuments.map((document) => document.storagePath))
    const removablePaths = body.storagePaths.filter((path: string) =>
      isApplicantDocumentPath(path, applicant.id) && !currentPaths.has(path)
    )
    if (removablePaths.length) {
      const { error } = await adminClient.storage.from(bucket).remove(removablePaths)
      if (error) return respond({ error: 'Some temporary uploads could not be removed.' }, 500)
    }
    return respond({ cleaned: true })
  }

  if (body.action !== 'update') return respond({ error: 'That application action is not available.' }, 400)
  if (applicant.status !== 'Pending' || !applicant.edit_until || new Date(applicant.edit_until).getTime() <= Date.now()) {
    return respond({ error: 'The one-hour edit window has ended or the application is no longer pending.' }, 409)
  }

  const changes = parseChanges(body.application, applicant.id)
  if (!changes) return respond({ error: 'Check the application details and document files, then try again.' }, 400)
  if (changes.email !== applicant.email) {
    return respond({ error: 'The application email cannot be changed here. Contact Tibeb Solutions for help.' }, 400)
  }

  const previousPaths = new Set(currentDocuments.map((document) => document.storagePath))
  const updatedPaths = new Set(changes.documents.map((document) => document.storagePath))
  const newPaths = [...updatedPaths].filter((path) => !previousPaths.has(path))
  const updateValues = {
    first_name: changes.firstName,
    last_name: changes.lastName,
    email: changes.email,
    primary_phone: changes.primaryPhone,
    alternate_phone: changes.alternatePhone || null,
    address: changes.address,
    occupation: changes.occupation,
    previous_experience: changes.previousExperience,
    sales_experience: changes.salesExperience,
    skills: changes.skills,
    statement: changes.statement,
    documents: changes.documents,
  }

  const { data: updatedApplicant, error: updateError } = await adminClient
    .from('applicants')
    .update(updateValues)
    .eq('id', applicant.id)
    .eq('email', email)
    .eq('portal_access_hash', accessHash)
    .eq('status', 'Pending')
    .gt('edit_until', new Date().toISOString())
    .select('id, first_name, last_name, email, primary_phone, alternate_phone, address, occupation, previous_experience, sales_experience, skills, statement, documents, status, created_at, edit_until, password_set_at')
    .maybeSingle()

  if (updateError || !updatedApplicant) {
    if (newPaths.length) {
      const { error: cleanupError } = await adminClient.storage.from(bucket).remove(newPaths)
      if (cleanupError) {
        return respond({ error: 'The changes could not be saved, and temporary files could not be removed. Contact Tibeb Solutions.' }, 500)
      }
    }
    return respond({ error: 'The changes could not be saved. The edit window may have ended.' }, 409)
  }

  const obsoletePaths = [...previousPaths].filter((path) => !updatedPaths.has(path))
  let cleanupWarning = false
  if (obsoletePaths.length) {
    const { error } = await adminClient.storage.from(bucket).remove(obsoletePaths)
    cleanupWarning = Boolean(error)
  }

  const updatedDocuments = parseDocuments(updatedApplicant.documents, updatedApplicant.id)
  if (!updatedDocuments) return respond({ error: 'Your application was saved, but its documents could not be loaded.' }, 500)
  return respond({
    application: toPublicApplication(updatedApplicant, updatedDocuments),
    cleanupWarning,
  })
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

type BoundedBody = { ok: true; bytes: Uint8Array } | { ok: false; error: 'invalid' | 'too-large' }

async function readBoundedBody(request: Request, maxBytes: number): Promise<BoundedBody> {
  const reader = request.body?.getReader()
  if (!reader) return { ok: false, error: 'invalid' }
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    totalBytes += value.byteLength
    if (totalBytes > maxBytes) {
      await reader.cancel()
      return { ok: false, error: 'too-large' }
    }
    chunks.push(value)
  }
  const buffer = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    buffer.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, bytes: buffer }
}

async function readRequestBody(request: Request): Promise<
  | { ok: true; body: unknown }
  | { ok: false; error: 'invalid' | 'too-large' }
> {
  const payload = await readBoundedBody(request, maxRequestBytes)
  if (!payload.ok) return payload
  try {
    return { ok: true, body: JSON.parse(new TextDecoder().decode(payload.bytes)) as unknown }
  } catch {
    return { ok: false, error: 'invalid' }
  }
}

function isValidEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function normalizeAccessCode(value: string) {
  const compact = value.replace(/[\s-]/g, '')
  return /^[0-9a-f]{64}$/i.test(compact) ? compact.toLowerCase() : compact.toUpperCase()
}

function isValidAccessCode(value: string) {
  return /^[0-9a-f]{64}$/.test(value) || /^[0-9A-HJKMNP-TV-Z]{12}$/.test(value)
}

async function uploadApplicantDocument(
  request: Request,
  adminClient: ReturnType<typeof createClient>,
) {
  const contentType = request.headers.get('content-type') ?? ''
  const payload = await readBoundedBody(request, maxUploadRequestBytes)
  if (!payload.ok) {
    return payload.error === 'too-large'
      ? respond({ error: 'The document is larger than 5 MB.' }, 413)
      : respond({ error: 'The document upload is invalid.' }, 400)
  }

  let form: FormData
  try {
    const requestBody = new ArrayBuffer(payload.bytes.byteLength)
    new Uint8Array(requestBody).set(payload.bytes)
    form = await new Request(request.url, {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: requestBody,
    }).formData()
  } catch {
    return respond({ error: 'The document upload is invalid.' }, 400)
  }

  const field = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : ''
  }
  if (field('action') !== 'upload-document') return respond({ error: 'Choose a document upload action.' }, 400)
  const applicantId = field('applicantId')
  const email = field('email').trim().toLowerCase()
  const accessCode = normalizeAccessCode(field('accessCode'))
  const rawKind = field('kind')
  const kind = isDocumentKind(rawKind) ? rawKind : null
  const storagePath = field('storagePath')
  const newApplication = field('newApplication') === 'true'
  const file = form.get('file')

  if (!isUuid(applicantId) || !isValidEmail(email) ||
    !isValidAccessCode(accessCode) || !kind ||
    !(file instanceof File) || file.size <= 0 || file.size > 5 * 1024 * 1024 ||
    file.name.length > 255) {
    return respond({ error: 'The document upload details are invalid.' }, 400)
  }

  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const expectedMimeType = allowedMimeType(kind, extension)
  if (!expectedMimeType || (file.type && file.type !== expectedMimeType) ||
    !isApplicantDocumentPath(storagePath, applicantId, kind) ||
    !storagePath.toLowerCase().endsWith(`.${extension}`)) {
    return respond({ error: 'The document type or upload path is not supported.' }, 400)
  }

  const accessHash = await hashAccessCode(accessCode)
  const { data: applicant, error: applicantError } = await adminClient
    .from('applicants')
    .select('id, email, portal_access_hash, status, edit_until')
    .eq('id', applicantId)
    .maybeSingle()
  if (applicantError) {
    console.error('Applicant upload access lookup failed', {
      code: applicantError.code,
      message: applicantError.message,
    })
    return respond({ error: 'Could not verify access to this application.' }, 500)
  }

  if (applicant) {
    if (newApplication || applicant.email !== email || applicant.portal_access_hash !== accessHash) {
      return respond({ error: 'The email or private access code did not match an application.' }, 404)
    }
    if (applicant.status !== 'Pending' || !applicant.edit_until ||
      new Date(applicant.edit_until).getTime() <= Date.now()) {
      return respond({ error: 'The one-hour edit window has ended or the application is no longer pending.' }, 409)
    }
  } else {
    if (!newApplication) return respond({ error: 'The email or private access code did not match an application.' }, 404)
    const { data: portalOpen, error: portalError } = await adminClient.rpc('is_application_portal_open')
    if (portalError || portalOpen !== true) {
      return respond({ error: 'New applications are currently closed.' }, 409)
    }
  }

  const { error: uploadError } = await adminClient.storage.from(bucket).upload(storagePath, file, {
    contentType: expectedMimeType,
    upsert: false,
  })
  if (uploadError) return respond({ error: 'Could not upload this document. Check the file and try again.' }, 400)
  return respond({ path: storagePath })
}

async function cleanupUnsubmittedUploads(
  adminClient: ReturnType<typeof createClient>,
  body: Record<string, unknown>,
) {
  const applicantId = typeof body.applicantId === 'string' ? body.applicantId : ''
  if (!isUuid(applicantId) || !Array.isArray(body.storagePaths) ||
    body.storagePaths.length > documentKinds.length ||
    !body.storagePaths.every((path) => typeof path === 'string' && isApplicantDocumentPath(path, applicantId))) {
    return respond({ error: 'The temporary upload list is invalid.' }, 400)
  }
  const { data: applicant, error: applicantError } = await adminClient
    .from('applicants')
    .select('id')
    .eq('id', applicantId)
    .maybeSingle()
  if (applicantError) {
    console.error('Temporary-upload lookup failed', {
      code: applicantError.code,
      message: applicantError.message,
    })
    return respond({ error: 'Temporary uploads could not be removed.' }, 500)
  }
  if (applicant) return respond({ error: 'This application has already been submitted.' }, 409)

  if (body.storagePaths.length) {
    const { error } = await adminClient.storage.from(bucket).remove(body.storagePaths as string[])
    if (error) {
      console.error('Temporary-upload storage cleanup failed', {
        code: error.name,
        message: error.message,
      })
      return respond({ error: 'Temporary uploads could not be removed.' }, 500)
    }
  }
  return respond({ cleaned: true })
}

function isDocumentKind(value: string): value is ApplicantDocumentKind {
  return (documentKinds as readonly string[]).includes(value)
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function isAllowedExtension(kind: ApplicantDocumentKind, extension: string) {
  const allowed = kind === 'cv' ? ['pdf', 'doc', 'docx'] : ['pdf', 'jpg', 'jpeg', 'png', 'webp']
  return allowed.includes(extension)
}

function allowedMimeType(kind: ApplicantDocumentKind, extension: string) {
  if (!isAllowedExtension(kind, extension)) return null
  const mimeTypes: Record<string, string> = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
  }
  return mimeTypes[extension] ?? null
}

async function hashAccessCode(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function parseDocuments(value: unknown, applicantId: string): ApplicantDocumentRecord[] | null {
  if (!Array.isArray(value) || value.length !== documentKinds.length) return null
  const documents: ApplicantDocumentRecord[] = []
  for (const item of value) {
    if (!isRecord(item) ||
      typeof item.name !== 'string' ||
      item.name.length > 255 ||
      typeof item.type !== 'string' ||
      item.type.length > 10 ||
      typeof item.size !== 'string' ||
      item.size.length > 20 ||
      typeof item.kind !== 'string' ||
      !isDocumentKind(item.kind) ||
      typeof item.storagePath !== 'string' ||
      !isApplicantDocumentPath(item.storagePath, applicantId, item.kind)
    ) return null
    documents.push({
      name: item.name,
      type: item.type,
      size: item.size,
      kind: item.kind,
      storagePath: item.storagePath,
    })
  }
  if (new Set(documents.map((document) => document.kind)).size !== documentKinds.length) return null
  return documents
}

function isApplicantDocumentPath(path: string, applicantId: string, kind?: string) {
  return documentKinds.some((expectedKind) =>
    (!kind || expectedKind === kind) &&
    new RegExp(`^${applicantId}/${expectedKind}/[A-Za-z0-9._-]+$`).test(path)
  )
}

function parseChanges(value: unknown, applicantId: string) {
  if (!isRecord(value)) return null
  const stringKeys = [
    'firstName', 'lastName', 'email', 'primaryPhone', 'alternatePhone',
    'address', 'occupation', 'previousExperience', 'salesExperience', 'skills', 'statement',
  ] as const
  if (!stringKeys.every((key) => typeof value[key] === 'string')) return null

  const application = Object.fromEntries(stringKeys.map((key) => [key, (value[key] as string).trim()])) as Record<typeof stringKeys[number], string>
  application.email = application.email.toLowerCase()
  if (
    application.firstName.length < 1 || application.firstName.length > 100 ||
    application.lastName.length < 1 || application.lastName.length > 100 ||
    !isValidEmail(application.email) ||
    application.primaryPhone.length < 7 || application.primaryPhone.length > 40 ||
    application.alternatePhone.length > 40 ||
    application.address.length < 1 || application.address.length > 500 ||
    application.occupation.length < 1 || application.occupation.length > 200 ||
    application.previousExperience.length < 1 || application.previousExperience.length > 5000 ||
    application.salesExperience.length > 5000 ||
    application.skills.length > 5000 ||
    application.statement.length < 20 || application.statement.length > 10000
  ) return null

  const documents = parseDocuments(value.documents, applicantId)
  if (!documents) return null
  return { ...application, documents }
}

function toPublicApplication(row: ApplicantRecord, documents: NonNullable<ReturnType<typeof parseDocuments>>) {
  return {
    id: row.id,
    reference: `TS-${String(row.id).replaceAll('-', '').slice(0, 8).toUpperCase()}`,
    status: row.status,
    passwordSetupComplete: row.password_set_at !== null,
    submittedAt: row.created_at,
    editUntil: row.edit_until,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    primaryPhone: row.primary_phone,
    alternatePhone: row.alternate_phone ?? '',
    address: row.address,
    occupation: row.occupation,
    previousExperience: row.previous_experience,
    salesExperience: row.sales_experience,
    skills: row.skills,
    statement: row.statement,
    documents,
  }
}

function respond(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: corsHeaders })
}
