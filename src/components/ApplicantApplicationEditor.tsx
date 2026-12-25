import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import type { ApplicantApplicationAccess, ApplicantApplicationChanges } from '../data/applicantAccess'
import { applicantService } from '../data/applicants'
import type { ApplicationUploads } from '../data/applicantRepository'

type UploadKind = keyof ApplicationUploads
type Values = Pick<
  ApplicantApplicationChanges,
  'firstName' | 'lastName' | 'email' | 'primaryPhone' | 'alternatePhone' |
  'address' | 'occupation' | 'previousExperience' | 'salesExperience' | 'skills' | 'statement'
>
type Errors = Partial<Record<keyof Values | UploadKind, string>>

export function ApplicantApplicationEditor({
  application,
  accessCode,
  onCancel,
  onSaved,
}: {
  application: ApplicantApplicationAccess
  accessCode: string
  onCancel: () => void
  onSaved: (application: ApplicantApplicationAccess, cleanupWarning: boolean) => void
}) {
  const [values, setValues] = useState<Values>({
    firstName: application.firstName,
    lastName: application.lastName,
    email: application.email,
    primaryPhone: application.primaryPhone,
    alternatePhone: application.alternatePhone,
    address: application.address,
    occupation: application.occupation,
    previousExperience: application.previousExperience,
    salesExperience: application.salesExperience,
    skills: application.skills,
    statement: application.statement,
  })
  const [uploads, setUploads] = useState<ApplicationUploads>({})
  const [errors, setErrors] = useState<Errors>({})
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const updateValue = (field: keyof Values, value: string) => {
    const updated = { ...values, [field]: value }
    setValues(updated)
    if (attempted) setErrors(validate(updated, uploads))
  }

  const updateFile = (kind: UploadKind) => (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const updated = { ...uploads, [kind]: file }
    setUploads(updated)
    if (attempted) setErrors(validate(values, updated))
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAttempted(true)
    const nextErrors = validate(values, uploads)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }

    setSaving(true)
    setSaveError('')
    const changes: ApplicantApplicationChanges = {
      ...values,
      email: values.email.trim().toLowerCase(),
      documents: application.documents,
    }
    try {
      const result = await applicantService.updatePublicApplication(
        application.id,
        application.email,
        accessCode,
        changes,
        uploads,
      )
      onSaved(result.application, result.cleanupWarning)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Your changes could not be saved. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="applicant-portal-page">
      <header className="applicant-portal-header">
        <a className="apply-brand" href="/apply" aria-label="Tibeb Solutions application">
          <span><strong>Tibeb Solutions</strong><em>Applicant portal</em></span>
        </a>
        <button className="secondary-button" type="button" onClick={onCancel}>Back to status</button>
      </header>
      <section className="application-form-wrap applicant-edit-content">
        <div className="application-title">
          <p className="apply-kicker">Application {application.reference}</p>
          <h1>Edit your application</h1>
          <p>You can make changes until {formatDateTime(application.editUntil)}. Your application must still be pending.</p>
        </div>
        {saveError && <div className="form-alert" role="alert">{saveError}</div>}
        <form onSubmit={(event) => void submit(event)} noValidate>
          <EditSection title="Personal information" description="Update your contact details.">
            <div className="form-grid">
              <EditField label="First name" required error={errors.firstName}>
                <input required autoComplete="given-name" value={values.firstName} onChange={(event) => updateValue('firstName', event.target.value)} aria-invalid={Boolean(errors.firstName)} />
              </EditField>
              <EditField label="Last name" required error={errors.lastName}>
                <input required autoComplete="family-name" value={values.lastName} onChange={(event) => updateValue('lastName', event.target.value)} aria-invalid={Boolean(errors.lastName)} />
              </EditField>
              <EditField label="Primary phone" required error={errors.primaryPhone}>
                <input required type="tel" autoComplete="tel" value={values.primaryPhone} onChange={(event) => updateValue('primaryPhone', event.target.value)} aria-invalid={Boolean(errors.primaryPhone)} />
              </EditField>
              <EditField label="Alternative phone" optional error={errors.alternatePhone}>
                <input type="tel" value={values.alternatePhone} onChange={(event) => updateValue('alternatePhone', event.target.value)} aria-invalid={Boolean(errors.alternatePhone)} />
              </EditField>
              <EditField
                label="Email address"
                required
                error={errors.email}
                hint="Email changes require additional verification. Contact Tibeb Solutions if this address is incorrect."
              >
                <input type="email" autoComplete="email" required readOnly value={values.email} aria-invalid={Boolean(errors.email)} />
              </EditField>
              <EditField label="Residential address / city" required error={errors.address}>
                <input required autoComplete="address-level2" value={values.address} onChange={(event) => updateValue('address', event.target.value)} aria-invalid={Boolean(errors.address)} />
              </EditField>
            </div>
          </EditSection>

          <EditSection title="Professional information" description="Update your experience and strengths.">
            <div className="form-grid">
              <EditField label="Current occupation" required error={errors.occupation}>
                <input required value={values.occupation} onChange={(event) => updateValue('occupation', event.target.value)} aria-invalid={Boolean(errors.occupation)} />
              </EditField>
              <EditField label="Previous work experience" required error={errors.previousExperience}>
                <input required value={values.previousExperience} onChange={(event) => updateValue('previousExperience', event.target.value)} aria-invalid={Boolean(errors.previousExperience)} />
              </EditField>
              <EditField label="Relevant sales experience" optional className="full-span">
                <textarea rows={3} value={values.salesExperience} onChange={(event) => updateValue('salesExperience', event.target.value)} />
              </EditField>
              <EditField label="Skills and qualifications" optional className="full-span">
                <textarea rows={3} value={values.skills} onChange={(event) => updateValue('skills', event.target.value)} />
              </EditField>
              <EditField label="Application statement" required error={errors.statement} className="full-span">
                <textarea rows={5} value={values.statement} onChange={(event) => updateValue('statement', event.target.value)} aria-invalid={Boolean(errors.statement)} />
              </EditField>
            </div>
          </EditSection>

          <EditSection title="Documents" description="Choose a replacement only if you need to change a file.">
            <div className="upload-grid">
              {(['cv', 'fayda-front', 'fayda-back'] as const).map((kind) => {
                const current = application.documents.find((document) => document.kind === kind)
                return (
                  <div className="file-upload" key={kind}>
                    <span className="field-label">{documentLabel(kind)}<em>Optional</em></span>
                    <p className="current-document-name">Current: {current?.name ?? 'No file attached'}</p>
                    <label className="upload-target">
                      <span className="upload-copy">
                        <strong>{uploads[kind]?.name ?? 'Choose a replacement file'}</strong>
                        <small>{uploads[kind] ? formatSize(uploads[kind].size) : 'PDF, DOC, DOCX, JPG, PNG, WEBP · Up to 5 MB'}</small>
                      </span>
                      <span className="upload-action">{uploads[kind] ? 'Change' : 'Browse'}</span>
                      <input type="file" accept={acceptedFiles(kind)} onChange={updateFile(kind)} aria-label={`Replace ${documentLabel(kind)}`} aria-invalid={Boolean(errors[kind])} />
                    </label>
                    {errors[kind] && <small className="field-error" role="alert">{errors[kind]}</small>}
                  </div>
                )
              })}
            </div>
          </EditSection>

          <div className="form-footer">
            <p>Your private access code is still required to review this application.</p>
            <button type="submit" className="submit-application" disabled={saving}>
              {saving ? 'Saving changes…' : 'Save changes'}
            </button>
          </div>
        </form>
      </section>
    </main>
  )
}

function EditSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="form-section">
      <div className="form-section-head">
        <div><h2>{title}</h2><p>{description}</p></div>
      </div>
      {children}
    </section>
  )
}

function EditField({ label, required, optional, error, hint, className = '', children }: {
  label: string
  required?: boolean
  optional?: boolean
  error?: string
  hint?: string
  className?: string
  children: ReactNode
}) {
  return (
    <label className={`form-field ${className}`}>
      <span className="field-label">{label}<em>{required ? 'Required' : optional ? 'Optional' : ''}</em></span>
      {children}
      {hint && <small>{hint}</small>}
      {error && <small className="field-error" role="alert">{error}</small>}
    </label>
  )
}

function validate(values: Values, uploads: ApplicationUploads): Errors {
  const errors: Errors = {}
  if (!values.firstName.trim()) errors.firstName = 'Enter your first name.'
  if (!values.lastName.trim()) errors.lastName = 'Enter your last name.'
  if (!/^9\d{8}$/.test(normalizePhone(values.primaryPhone))) errors.primaryPhone = 'Enter a valid Ethiopian mobile number.'
  if (values.alternatePhone.trim() && !/^9\d{8}$/.test(normalizePhone(values.alternatePhone))) errors.alternatePhone = 'Enter a valid Ethiopian mobile number.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()) || values.email.trim().length > 254) errors.email = 'Enter a valid email address.'
  if (!values.address.trim()) errors.address = 'Enter your residential address or city.'
  if (!values.occupation.trim()) errors.occupation = 'Enter your current occupation.'
  if (!values.previousExperience.trim()) errors.previousExperience = 'Enter your previous work experience.'
  if (values.statement.trim().length < 20) errors.statement = 'Write at least 20 characters about what you would bring.'
  for (const kind of ['cv', 'fayda-front', 'fayda-back'] as const) {
    const file = uploads[kind]
    if (file && !isValidFile(kind, file)) errors[kind] = 'Choose a supported file no larger than 5 MB.'
  }
  return errors
}

function normalizePhone(value: string) {
  const digits = value.replace(/\D/g, '')
  if (digits.startsWith('251')) return digits.slice(3)
  if (digits.startsWith('0')) return digits.slice(1)
  return digits
}

function isValidFile(kind: UploadKind, file: File) {
  if (file.size > 5 * 1024 * 1024) return false
  const extension = file.name.split('.').pop()?.toLowerCase()
  const allowed = kind === 'cv' ? ['pdf', 'doc', 'docx'] : ['pdf', 'jpg', 'jpeg', 'png', 'webp']
  return Boolean(extension && allowed.includes(extension))
}

function acceptedFiles(kind: UploadKind) {
  return kind === 'cv'
    ? '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    : '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf'
}

function documentLabel(kind: UploadKind) {
  if (kind === 'fayda-front') return 'Fayda identification · front'
  if (kind === 'fayda-back') return 'Fayda identification · back'
  return 'Curriculum vitae'
}

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}
