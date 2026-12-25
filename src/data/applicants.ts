import { supabase } from '../lib/supabase'
import type { Applicant, ApplicantDocument } from '../types/applicant'
import type { ApplicantRepository, ApplicantSubmission, ApplicationUploads } from './applicantRepository'
import {
  cleanupApplicantUploads,
  saveApplicantApplication,
  uploadApplicantDocument,
  type ApplicantApplicationChanges,
} from './applicantAccess'
import type { Database, Json } from '../lib/database.types'

const DOCUMENT_BUCKET = 'applicant-documents'
const SIGNED_URL_SECONDS = 300

type ApplicantRow = Database['public']['Tables']['applicants']['Row']
type ApplicantAdminRow = Pick<
  ApplicantRow,
  | 'id'
  | 'first_name'
  | 'last_name'
  | 'sales_login_username'
  | 'primary_phone'
  | 'alternate_phone'
  | 'address'
  | 'occupation'
  | 'previous_experience'
  | 'sales_experience'
  | 'skills'
  | 'statement'
  | 'documents'
  | 'status'
  | 'internal_notes'
  | 'created_at'
>
type StoredDocumentKind = 'cv' | 'fayda-front' | 'fayda-back'
type StoredApplicantDocument = ApplicantDocument & { kind: StoredDocumentKind; storagePath: string }

function mapApplicant(row: ApplicantAdminRow): Applicant {
  const firstName = row.first_name
  const lastName = row.last_name
  const documents = parseDocuments(row.documents)
  return {
    id: row.id,
    reference: `TS-${row.id.slice(0, 8).toUpperCase()}`,
    name: `${firstName} ${lastName}`,
    firstName,
    lastName,
    salesUsername: row.sales_login_username ?? undefined,
    phones: [row.primary_phone, ...(row.alternate_phone ? [row.alternate_phone] : [])],
    alternatePhone: row.alternate_phone ?? '',
    applicationDate: row.created_at.slice(0, 10),
    status: row.status,
    location: row.address,
    occupation: row.occupation,
    experience: row.previous_experience,
    previousExperience: row.previous_experience,
    relevantSalesExperience: row.sales_experience,
    skills: row.skills,
    statement: row.statement,
    notes: row.internal_notes,
    documents,
  }
}

function parseDocuments(value: Json): ApplicantDocument[] {
  if (!Array.isArray(value)) throw new Error('Applicant document metadata has an invalid format.')
  return value.map((item) => {
    if (item === null || Array.isArray(item) || typeof item !== 'object') {
      throw new Error('Applicant document metadata has an invalid format.')
    }
    const { name, type, size, kind, storagePath } = item
    if (
      typeof name !== 'string' ||
      typeof type !== 'string' ||
      typeof size !== 'string' ||
      (kind !== 'cv' && kind !== 'fayda-front' && kind !== 'fayda-back') ||
      typeof storagePath !== 'string'
    ) {
      throw new Error('Applicant document metadata has an invalid format.')
    }
    return { name, type, size, kind, storagePath }
  })
}

async function listApplicants(): Promise<Applicant[]> {
  const { data, error } = await supabase
    .from('applicants')
    .select('id, first_name, last_name, sales_login_username, primary_phone, alternate_phone, address, occupation, previous_experience, sales_experience, skills, statement, documents, status, internal_notes, created_at')
    .order('created_at', { ascending: false })

  if (error) throw new Error(`Could not load applicants: ${error.message}`)
  const rows: ApplicantAdminRow[] = data ?? []

  return Promise.all(rows.map(async (row) => {
    const applicant = mapApplicant(row)
    applicant.documents = await Promise.all(applicant.documents.map(async (document) => {
      if (!document.storagePath) return document
      const { data: signed, error: signedUrlError } = await supabase.storage
        .from(DOCUMENT_BUCKET)
        .createSignedUrl(document.storagePath, SIGNED_URL_SECONDS)
      if (signedUrlError) throw new Error(`Could not open ${document.name}: ${signedUrlError.message}`)
      return { ...document, url: signed.signedUrl }
    }))
    return applicant
  }))
}

function fileExtension(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase()
  if (!extension || !/^[a-z0-9]{1,8}$/.test(extension)) {
    throw new Error(`Could not determine a safe file extension for ${file.name}.`)
  }
  return extension
}

function contentType(file: File, extension: string) {
  const allowedTypes: Record<string, string> = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
  }
  const expectedType = allowedTypes[extension]
  if (!expectedType || (file.type && file.type !== expectedType)) {
    throw new Error(`${file.name} does not match an allowed upload type.`)
  }
  return expectedType
}

async function uploadApplicationFiles(
  applicantId: string,
  accessCode: string,
  uploads: ApplicationUploads,
): Promise<StoredApplicantDocument[]> {
  const documents: StoredApplicantDocument[] = []
  const uploadedPaths: string[] = []
  for (const kind of ['cv', 'fayda-front', 'fayda-back'] as const) {
    const file = uploads[kind]
    try {
      if (!file) throw new Error(`The required ${kind} file is missing.`)
      const extension = fileExtension(file)
      contentType(file, extension)
      const storagePath = `${applicantId}/${kind}/${crypto.randomUUID()}.${extension}`
      uploadedPaths.push(storagePath)
      await uploadApplicantDocument(applicantId, accessCode, kind, storagePath, file, true)
      documents.push({
        name: file.name,
        type: extension.toUpperCase(),
        size: formatSize(file.size),
        kind,
        storagePath,
      })
    } catch (uploadError) {
      if (!uploadedPaths.length) throw uploadError
      try {
        await cleanupApplicantUploads(accessCode, uploadedPaths, {
          applicantId,
          newApplication: true,
        })
      } catch {
        throw new Error(`${messageOf(uploadError, 'A document could not be uploaded.')} Contact Tibeb Solutions before trying again.`)
      }
      throw uploadError
    }
  }
  return documents
}

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export const applicantService: ApplicantRepository = {
  list: listApplicants,

  async delete(id) {
    const { data: row, error: loadError } = await supabase
      .from('applicants')
      .select('documents')
      .eq('id', id)
      .single()
    if (loadError) throw new Error(`Could not load applicant documents for deletion: ${loadError.message}`)

    const documents = parseDocuments(row.documents)
    const storagePaths = documents.flatMap((document) => document.storagePath ? [document.storagePath] : [])
    if (storagePaths.length) {
      const { error: storageError } = await supabase.storage.from(DOCUMENT_BUCKET).remove(storagePaths)
      if (storageError) {
        throw new Error(`The application was not deleted because its private documents could not be removed: ${storageError.message}`)
      }
    }

    const { error: deleteError } = await supabase
      .from('applicants')
      .delete()
      .eq('id', id)
    if (deleteError) {
      throw new Error(`Documents were removed, but the application record could not be deleted. You can safely retry: ${deleteError.message}`)
    }
  },

  async create(applicant: ApplicantSubmission, uploads, accessCodeHash, accessCode) {
    const documents = await uploadApplicationFiles(applicant.id, accessCode, uploads)
    const { error } = await supabase.from('applicants').insert({
      id: applicant.id,
      portal_access_hash: accessCodeHash,
      first_name: applicant.firstName,
      last_name: applicant.lastName,
      primary_phone: applicant.phones[0],
      alternate_phone: applicant.alternatePhone || null,
      address: applicant.location,
      occupation: applicant.occupation,
      previous_experience: applicant.previousExperience ?? applicant.experience,
      sales_experience: applicant.relevantSalesExperience ?? '',
      skills: applicant.skills ?? '',
      statement: applicant.statement ?? '',
      documents: documents.map((document) => ({
        name: document.name,
        type: document.type,
        size: document.size,
        kind: document.kind,
        storagePath: document.storagePath,
      })) satisfies Json,
    })
    if (error) {
      try {
        await cleanupApplicantUploads(accessCode, documents.map((document) => document.storagePath), {
          applicantId: applicant.id,
          newApplication: true,
        })
      } catch {
        throw new Error('Your application could not be saved and uploaded files could not be cleared. Contact Tibeb Solutions before trying again.')
      }
      throw new Error('Your application could not be saved. Please contact Tibeb Solutions before trying again.')
    }
  },

  async updatePublicApplication(applicantId, accessCode, application: ApplicantApplicationChanges, uploads) {
    const documents = application.documents.map((document) => ({ ...document }))
    const uploadedPaths: string[] = []

    try {
      for (const kind of ['cv', 'fayda-front', 'fayda-back'] as const) {
        const file = uploads[kind]
        if (!file) continue
        const extension = fileExtension(file)
        contentType(file, extension)
        const storagePath = `${applicantId}/${kind}/${crypto.randomUUID()}.${extension}`
        uploadedPaths.push(storagePath)
        await uploadApplicantDocument(applicantId, accessCode, kind, storagePath, file)

        const documentIndex = documents.findIndex((document) => document.kind === kind)
        if (documentIndex < 0) throw new Error(`The current ${kind} document is missing.`)
        documents[documentIndex] = {
          name: file.name,
          type: file.name.split('.').pop()?.toUpperCase() ?? 'FILE',
          size: formatSize(file.size),
          kind,
          storagePath,
        }
      }
    } catch (uploadError) {
      try {
        await cleanupApplicantUploads(accessCode, uploadedPaths)
      } catch {
        throw new Error(`${messageOf(uploadError, 'A replacement document could not be uploaded.')} Some temporary files may need administrator cleanup.`)
      }
      throw uploadError
    }

    try {
      return await saveApplicantApplication(accessCode, { ...application, documents })
    } catch (saveError) {
      try {
        await cleanupApplicantUploads(accessCode, uploadedPaths)
      } catch {
        throw new Error(`${messageOf(saveError, 'The application could not be updated.')} Some temporary files may need administrator cleanup.`)
      }
      throw saveError
    }
  },

  async updateStatus(id, status) {
    const { error } = await supabase.from('applicants').update({ status }).eq('id', id)
    if (error) throw new Error(`Could not update applicant status: ${error.message}`)
    return listApplicants()
  },

  async updateNotes(id, notes) {
    const { error } = await supabase.from('applicants').update({ internal_notes: notes }).eq('id', id)
    if (error) throw new Error(`Could not save administrator notes: ${error.message}`)
    return listApplicants()
  },
}

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}
