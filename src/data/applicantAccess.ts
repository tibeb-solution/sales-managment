import { supabase } from '../lib/supabase'
import type { ApplicantDocument, ApplicantStatus } from '../types/applicant'

export interface ApplicantPortalStatus {
  reference: string
  status: 'Pending' | 'Approved' | 'Rejected'
  submittedAt: string
  salesAccountReady: boolean
}

export interface ApplicantApplicationAccess {
  id: string
  reference: string
  status: ApplicantStatus
  salesAccountReady: boolean
  salesUsername: string | null
  submittedAt: string
  editUntil: string
  firstName: string
  lastName: string
  primaryPhone: string
  alternatePhone: string
  address: string
  occupation: string
  previousExperience: string
  salesExperience: string
  skills: string
  statement: string
  documents: Array<ApplicantDocument & { kind: 'cv' | 'fayda-front' | 'fayda-back'; storagePath: string }>
}

export interface SalesLoginCredentials {
  username: string
  password: string
}

export type ApplicantApplicationChanges = Omit<
  ApplicantApplicationAccess,
  | 'id'
  | 'reference'
  | 'status'
  | 'salesAccountReady'
  | 'salesUsername'
  | 'submittedAt'
  | 'editUntil'
>

export async function getApplicantStatuses(): Promise<ApplicantPortalStatus[]> {
  const { data, error } = await supabase.rpc('get_my_applicant_status')
  if (error) throw new Error('Could not verify your application status. Try again in a moment.')
  return data.map((item) => ({
    reference: item.reference,
    status: item.status,
    submittedAt: item.submitted_at,
    salesAccountReady: item.sales_account_ready,
  }))
}

export async function createApplicantAccessCode(): Promise<{ code: string; hash: string }> {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  const rawCode = Array.from(bytes, (byte) => alphabet.charAt(byte % alphabet.length)).join('')
  const code = `${rawCode.slice(0, 4)}-${rawCode.slice(4, 8)}-${rawCode.slice(8)}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawCode))
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return { code, hash }
}

export async function uploadApplicantDocument(
  applicantId: string,
  accessCode: string,
  kind: 'cv' | 'fayda-front' | 'fayda-back',
  storagePath: string,
  file: File,
  newApplication = false,
): Promise<void> {
  const body = new FormData()
  body.set('action', 'upload-document')
  body.set('applicantId', applicantId)
  body.set('accessCode', accessCode.trim().toLowerCase())
  body.set('kind', kind)
  body.set('storagePath', storagePath)
  body.set('newApplication', String(newApplication))
  body.set('file', file)

  const { data, error } = await supabase.functions.invoke<{ path: string }>('applicant-application-access', { body })
  if (error) throw new Error(await functionError(error, 'Could not upload this document. Try again.'))
  if (data?.path !== storagePath) throw new Error('Could not confirm the document upload. Try again.')
}

export async function readApplicantApplication(accessCode: string): Promise<ApplicantApplicationAccess> {
  const { data, error } = await supabase.functions.invoke<{ application: ApplicantApplicationAccess }>('applicant-application-access', {
    body: { action: 'read', accessCode: accessCode.trim().toLowerCase() },
  })
  if (error) throw new Error(await functionError(error, 'Could not find an application with that access code.'))
  if (!data?.application) throw new Error('Could not find an application with that access code.')
  return data.application
}

export async function saveApplicantApplication(
  accessCode: string,
  application: ApplicantApplicationChanges,
): Promise<{ application: ApplicantApplicationAccess; cleanupWarning: boolean }> {
  const { data, error } = await supabase.functions.invoke<{
    application: ApplicantApplicationAccess
    cleanupWarning?: boolean
  }>('applicant-application-access', {
    body: { action: 'update', accessCode: accessCode.trim().toLowerCase(), application },
  })
  if (error) throw new Error(await functionError(error, 'Could not save your changes. The edit window may have ended.'))
  if (!data?.application) throw new Error('Could not save your changes. Try again.')
  return { application: data.application, cleanupWarning: data.cleanupWarning ?? false }
}

export async function cleanupApplicantUploads(
  accessCode: string,
  storagePaths: string[],
  options?: { applicantId: string; newApplication: boolean },
): Promise<void> {
  if (!storagePaths.length) return
  const { error } = await supabase.functions.invoke('applicant-application-access', {
    body: {
      action: 'cleanup',
      accessCode: accessCode.trim().toLowerCase(),
      storagePaths,
      ...(options ?? {}),
    },
  })
  if (error) throw new Error(await functionError(error, 'Some temporary uploads could not be removed.'))
}

export async function reissueApplicantAccessCode(applicantId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{ accessCode: string }>('reissue-applicant-access-code', {
    body: { applicantId },
  })
  if (error) throw new Error(await functionError(error, 'Could not create a replacement access code.'))
  if (!data?.accessCode || !/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/.test(data.accessCode)) {
    throw new Error('The replacement access code could not be confirmed. Try again.')
  }
  return data.accessCode
}

export async function createApplicantSalesAccount(applicantId: string, rotate = false): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{ username: string }>('create-applicant-sales-account', {
    body: { action: rotate ? 'rotate' : 'ensure', applicantId },
  })
  if (error) throw new Error(await functionError(error, 'Could not save the sales login.'))
  if (!data?.username || !/^ts-[0-9a-f]{32}$/.test(data.username)) {
    throw new Error('The generated username could not be confirmed. Try again.')
  }
  return data.username
}

export async function getApplicantSalesCredentials(applicantId: string): Promise<SalesLoginCredentials> {
  const { data, error } = await supabase.functions.invoke<{ credentials: SalesLoginCredentials }>('create-applicant-sales-account', {
    body: { action: 'read', applicantId },
  })
  if (error) throw new Error(await functionError(error, 'Could not retrieve the current sales credentials.'))
  if (!data?.credentials ||
    !/^ts-[0-9a-f]{32}$/.test(data.credentials.username) ||
    !/^[0-9a-f]{64}$/.test(data.credentials.password)) {
    throw new Error('Current credentials are not available. Generate a new password once to enable PDF downloads.')
  }
  return data.credentials
}

export async function signInApplicantSalesAccount(username: string, password: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke<{
    session: { access_token: string; refresh_token: string }
  }>('sales-login', {
    body: { username: username.trim().toLowerCase(), password },
  })
  if (error) throw new Error(await functionError(error, 'Username or password did not match.'))
  if (!data?.session?.access_token || !data.session.refresh_token) {
    throw new Error('Could not verify the sales login. Try again.')
  }
  const { error: sessionError } = await supabase.auth.setSession(data.session)
  if (sessionError) throw new Error('The sales login was verified, but your session could not be started.')
}

async function functionError(error: { context?: unknown }, fallback: string): Promise<string> {
  if (error.context instanceof Response) {
    try {
      const body: unknown = await error.context.clone().json()
      if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
        return body.error
      }
    } catch {
      return fallback
    }
  }
  return fallback
}
