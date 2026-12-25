import { supabase } from '../lib/supabase'
import type { ApplicantDocument, ApplicantStatus } from '../types/applicant'

export interface ApplicantPortalStatus {
  reference: string
  status: 'Pending' | 'Approved' | 'Rejected'
  submittedAt: string
  passwordSetupComplete: boolean
}

export interface ApplicantApplicationAccess {
  id: string
  reference: string
  status: ApplicantStatus
  passwordSetupComplete: boolean
  submittedAt: string
  editUntil: string
  firstName: string
  lastName: string
  email: string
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

export type ApplicantApplicationChanges = Omit<
  ApplicantApplicationAccess,
  'id' | 'reference' | 'status' | 'passwordSetupComplete' | 'submittedAt' | 'editUntil'
>

export async function getApplicantStatuses(): Promise<ApplicantPortalStatus[]> {
  const { data, error } = await supabase.rpc('get_my_applicant_status')
  if (error) throw new Error('Could not verify your application status. Try again in a moment.')
  return data.map((item) => ({
    reference: item.reference,
    status: item.status,
    submittedAt: item.submitted_at,
    passwordSetupComplete: item.password_setup_complete,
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
  email: string,
  accessCode: string,
  kind: 'cv' | 'fayda-front' | 'fayda-back',
  storagePath: string,
  file: File,
  newApplication = false,
): Promise<void> {
  const body = new FormData()
  body.set('action', 'upload-document')
  body.set('applicantId', applicantId)
  body.set('email', email.trim().toLowerCase())
  body.set('accessCode', accessCode.trim().toLowerCase())
  body.set('kind', kind)
  body.set('storagePath', storagePath)
  body.set('newApplication', String(newApplication))
  body.set('file', file)

  const { data, error } = await supabase.functions.invoke<{ path: string }>('applicant-application-access', { body })
  if (error) throw new Error(await functionError(error, 'Could not upload this document. Try again.'))
  if (data?.path !== storagePath) throw new Error('Could not confirm the document upload. Try again.')
}

export async function readApplicantApplication(email: string, accessCode: string): Promise<ApplicantApplicationAccess> {
  const { data, error } = await supabase.functions.invoke<{ application: ApplicantApplicationAccess }>('applicant-application-access', {
    body: { action: 'read', email: email.trim().toLowerCase(), accessCode: accessCode.trim().toLowerCase() },
  })
  if (error) throw new Error(await functionError(error, 'Could not find an application with that email and access code.'))
  if (!data?.application) throw new Error('Could not find an application with that email and access code.')
  return data.application
}

export async function saveApplicantApplication(
  email: string,
  accessCode: string,
  application: ApplicantApplicationChanges,
): Promise<{ application: ApplicantApplicationAccess; cleanupWarning: boolean }> {
  const { data, error } = await supabase.functions.invoke<{
    application: ApplicantApplicationAccess
    cleanupWarning?: boolean
  }>('applicant-application-access', {
    body: { action: 'update', email: email.trim().toLowerCase(), accessCode: accessCode.trim().toLowerCase(), application },
  })
  if (error) throw new Error(await functionError(error, 'Could not save your changes. The edit window may have ended.'))
  if (!data?.application) throw new Error('Could not save your changes. Try again.')
  return { application: data.application, cleanupWarning: data.cleanupWarning ?? false }
}

export async function cleanupApplicantUploads(
  email: string,
  accessCode: string,
  storagePaths: string[],
  options?: { applicantId: string; newApplication: boolean },
): Promise<void> {
  if (!storagePaths.length) return
  const { error } = await supabase.functions.invoke('applicant-application-access', {
    body: {
      action: 'cleanup',
      email: email.trim().toLowerCase(),
      accessCode: accessCode.trim().toLowerCase(),
      storagePaths,
      ...(options ?? {}),
    },
  })
  if (error) throw new Error(await functionError(error, 'Some temporary uploads could not be removed.'))
}

export async function sendApplicantPasswordSetup(applicantId: string): Promise<void> {
  const { error } = await supabase.functions.invoke('send-applicant-password-setup', {
    body: { applicantId },
  })
  if (error) throw new Error(`Could not send the password setup link: ${error.message}`)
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

export async function completeApplicantPasswordSetup(password: string): Promise<void> {
  const { error } = await supabase.functions.invoke('complete-applicant-password-setup', {
    body: { password },
  })
  if (error) throw new Error(`Could not save your password: ${error.message}`)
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
