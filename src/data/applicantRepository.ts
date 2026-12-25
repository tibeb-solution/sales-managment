import type { Applicant, ApplicantStatus } from '../types/applicant'
import type { ApplicantApplicationAccess, ApplicantApplicationChanges } from './applicantAccess'

export type ApplicationUploads = Partial<Record<'cv' | 'fayda-front' | 'fayda-back', File>>
export type ApplicantSubmission = Omit<
  Applicant,
  'firstName' | 'lastName' | 'alternatePhone' | 'previousExperience' |
  'relevantSalesExperience' | 'skills' | 'statement' | 'notes'
> & Required<Pick<
  Applicant,
  'firstName' | 'lastName' | 'alternatePhone' | 'previousExperience' |
  'relevantSalesExperience' | 'skills' | 'statement' | 'notes'
>>

export interface ApplicantRepository {
  list(): Promise<Applicant[]>
  create(applicant: ApplicantSubmission, uploads: ApplicationUploads, accessCodeHash: string, accessCode: string): Promise<void>
  updatePublicApplication(
    applicantId: string,
    email: string,
    accessCode: string,
    application: ApplicantApplicationChanges,
    uploads: ApplicationUploads,
  ): Promise<{ application: ApplicantApplicationAccess; cleanupWarning: boolean }>
  delete(id: string): Promise<void>
  updateStatus(id: string, status: ApplicantStatus): Promise<Applicant[]>
  updateNotes(id: string, notes: string): Promise<Applicant[]>
}
