export type ApplicantStatus = 'Pending' | 'Approved' | 'Rejected'

export interface ApplicantDocument {
  name: string
  type: string
  size: string
  kind?: 'cv' | 'fayda-front' | 'fayda-back' | 'other'
  url?: string
  storagePath?: string
}

export interface Applicant {
  id: string
  reference?: string
  name: string
  salesLoginEmail?: string
  phones: string[]
  applicationDate: string
  status: ApplicantStatus
  location: string
  occupation: string
  experience: string
  documents: ApplicantDocument[]
  firstName?: string
  lastName?: string
  alternatePhone?: string
  previousExperience?: string
  relevantSalesExperience?: string
  skills?: string
  statement?: string
  notes?: string
}
