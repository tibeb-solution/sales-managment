import { useEffect, useMemo, useState, type ChangeEvent, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { applicantService } from '../data/applicants'
import { createApplicantAccessCode } from '../data/applicantAccess'
import { downloadAccessCodePdf } from '../data/accessCodePdf'
import type { ApplicantSubmission, ApplicationUploads } from '../data/applicantRepository'
import { readPortalAvailability } from '../data/portalAvailability'
import type { Applicant } from '../types/applicant'
import { Icon } from './Icon'

interface FormValues {
  firstName: string
  lastName: string
  phone: string
  alternatePhone: string
  email: string
  address: string
  occupation: string
  previousExperience: string
  salesExperience: string
  skills: string
  statement: string
}

type UploadKind = 'cv' | 'faydaFront' | 'faydaBack'
type FieldName = keyof FormValues | UploadKind
type FormErrors = Partial<Record<FieldName, string>>

const initialValues: FormValues = {
  firstName: '',
  lastName: '',
  phone: '',
  alternatePhone: '',
  email: '',
  address: '',
  occupation: '',
  previousExperience: '',
  salesExperience: '',
  skills: '',
  statement: '',
}

export function PublicApplication() {
  const [page, setPage] = useState<'entry' | 'form'>('entry')
  const [values, setValues] = useState(initialValues)
  const [cv, setCv] = useState<File | null>(null)
  const [faydaFront, setFaydaFront] = useState<File | null>(null)
  const [faydaBack, setFaydaBack] = useState<File | null>(null)
  const [faydaFrontPreview, setFaydaFrontPreview] = useState('')
  const [faydaBackPreview, setFaydaBackPreview] = useState('')
  const [errors, setErrors] = useState<FormErrors>({})
  const [attempted, setAttempted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submissionError, setSubmissionError] = useState('')
  const [submitted, setSubmitted] = useState<Applicant | null>(null)
  const [accessCode, setAccessCode] = useState('')
  const [portalEnabled, setPortalEnabled] = useState<boolean | null>(null)
  const [availabilityError, setAvailabilityError] = useState('')

  useEffect(() => () => {
    if (faydaFrontPreview) URL.revokeObjectURL(faydaFrontPreview)
    if (faydaBackPreview) URL.revokeObjectURL(faydaBackPreview)
  }, [faydaFrontPreview, faydaBackPreview])

  useEffect(() => {
    let active = true
    const loadAvailability = async () => {
      try {
        const enabled = await readPortalAvailability()
        if (active) {
          setPortalEnabled(enabled)
          setAvailabilityError('')
        }
      } catch (loadError) {
        if (active) {
          setPortalEnabled(null)
          setAvailabilityError(loadError instanceof Error ? loadError.message : 'Portal availability could not be checked.')
        }
      }
    }
    void loadAvailability()
    const timer = window.setInterval(() => void loadAvailability(), 30000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [])

  const completion = useMemo(() => {
    const required = [
      values.firstName,
      values.lastName,
      values.phone,
      values.email,
      values.address,
      values.occupation,
      values.previousExperience,
      values.statement,
    ]
    return Math.round(((required.filter((value) => value.trim()).length + Number(Boolean(cv)) + Number(Boolean(faydaFront)) + Number(Boolean(faydaBack))) / 11) * 100)
  }, [cv, faydaBack, faydaFront, values])

  const updateValue = (field: keyof FormValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }))
    if (attempted) {
      const next = { ...values, [field]: value }
      setErrors(validate(next, cv, faydaFront, faydaBack))
    }
  }

  const onFileChange = (kind: UploadKind) => (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    if (kind === 'cv') setCv(file)
    if (kind === 'faydaFront') {
      if (faydaFrontPreview) URL.revokeObjectURL(faydaFrontPreview)
      setFaydaFront(file)
      setFaydaFrontPreview(file?.type.startsWith('image/') ? URL.createObjectURL(file) : '')
    }
    if (kind === 'faydaBack') {
      if (faydaBackPreview) URL.revokeObjectURL(faydaBackPreview)
      setFaydaBack(file)
      setFaydaBackPreview(file?.type.startsWith('image/') ? URL.createObjectURL(file) : '')
    }
    if (attempted) {
      setErrors(validate(
        values,
        kind === 'cv' ? file : cv,
        kind === 'faydaFront' ? file : faydaFront,
        kind === 'faydaBack' ? file : faydaBack,
      ))
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAttempted(true)
    const nextErrors = validate(values, cv, faydaFront, faydaBack)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    if (!cv || !faydaFront || !faydaBack) return

    setSubmitting(true)
    setSubmissionError('')
    try {
      if (!await readPortalAvailability()) {
        setPortalEnabled(false)
        return
      }
      const fullName = `${values.firstName.trim()} ${values.lastName.trim()}`
      const id = crypto.randomUUID()
      const newApplicant: ApplicantSubmission = {
        id,
        name: fullName,
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        email: values.email.trim().toLowerCase(),
        phones: [values.phone.trim(), ...(values.alternatePhone.trim() ? [values.alternatePhone.trim()] : [])],
        alternatePhone: values.alternatePhone.trim(),
        applicationDate: localDateString(new Date()),
        status: 'Pending',
        location: values.address.trim(),
        occupation: values.occupation.trim(),
        experience: values.previousExperience.trim(),
        previousExperience: values.previousExperience.trim(),
        relevantSalesExperience: values.salesExperience.trim(),
        skills: values.skills.trim(),
        statement: values.statement.trim(),
        notes: '',
        documents: [
          {
            name: cv.name,
            type: fileType(cv),
            size: formatSize(cv.size),
            kind: 'cv',
          },
          fileRecord(faydaFront, 'fayda-front'),
          fileRecord(faydaBack, 'fayda-back'),
        ],
      }
      const uploads: ApplicationUploads = {
        cv,
        'fayda-front': faydaFront,
        'fayda-back': faydaBack,
      }
      const newAccessCode = await createApplicantAccessCode()
      await applicantService.create(newApplicant, uploads, newAccessCode.hash, newAccessCode.code)
      setAccessCode(newAccessCode.code)
      setSubmitted({ ...newApplicant, reference: `TS-${id.slice(0, 8).toUpperCase()}` })
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message : 'Your application could not be submitted. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) return <SuccessScreen applicant={submitted} accessCode={accessCode} />
  if (portalEnabled === null) {
    return (
      <ApplicationStatusPage
        title={availabilityError ? 'Availability could not be checked' : 'Checking application availability'}
        message={availabilityError || 'Please wait while we check whether applications are open.'}
        error={Boolean(availabilityError)}
      />
    )
  }
  if (!portalEnabled || page === 'entry') {
    return <ApplicationLanding portalOpen={portalEnabled} onStart={() => setPage('form')} />
  }

  return (
    <main className="public-application">
      <aside className="apply-rail">
        <div className="apply-brand" aria-label="Tibeb Solutions">
          <span><strong>Tibeb Solutions</strong><em>Sales representative application</em></span>
        </div>
        <div className="apply-intro">
          <span className="apply-kicker">Join the team</span>
          <h1>Build good work<br />with good people.</h1>
          <p>We’re looking for thoughtful, relationship-led sales representatives to grow with Tibeb Solutions.</p>
        </div>
        <div className="apply-rail-note">
          <div className="progress-ring" style={{ '--progress': `${completion}%` } as CSSProperties}>
            <span>{completion}%</span>
          </div>
          <div><strong>Your application</strong><span>About 5 minutes to complete</span></div>
        </div>
        <p className="privacy-note"><Icon name="approved" size={16} /> Your information is shared only for recruitment review.</p>
        <span className="apply-rail-foot">Tibeb Solutions · Addis Ababa, Ethiopia</span>
      </aside>

      <section className="application-content">
        <header className="apply-header">
          <button type="button" className="application-back-link" onClick={() => setPage('entry')}>Choose another option</button>
          <span>New application · No account required</span>
        </header>

        <div className="application-form-wrap">
          <div className="application-title">
            <p className="apply-kicker">Sales representative</p>
            <h2>Tell us about yourself</h2>
            <p>Complete each section below. After submitting, save your private access code to review your status and edit your application for one hour.</p>
          </div>
          {submissionError && <div className="form-alert" role="alert">{submissionError}</div>}

          <form onSubmit={submit} noValidate>
            <FormSection number="01" title="Personal information" description="How can we reach you?">
              <div className="form-grid">
                <Field label="First name" required error={errors.firstName}>
                  <input required autoComplete="given-name" value={values.firstName} onChange={(event) => updateValue('firstName', event.target.value)} aria-invalid={Boolean(errors.firstName)} />
                </Field>
                <Field label="Last name" required error={errors.lastName}>
                  <input required autoComplete="family-name" value={values.lastName} onChange={(event) => updateValue('lastName', event.target.value)} aria-invalid={Boolean(errors.lastName)} />
                </Field>
                <Field label="Primary phone" required hint="Ethiopian mobile number" error={errors.phone}>
                  <input required type="tel" autoComplete="tel" inputMode="tel" placeholder="+251 9XX XXX XXX" value={values.phone} onChange={(event) => updateValue('phone', event.target.value)} aria-invalid={Boolean(errors.phone)} />
                </Field>
                <Field label="Alternative phone" optional error={errors.alternatePhone}>
                  <input type="tel" inputMode="tel" placeholder="+251 9XX XXX XXX" value={values.alternatePhone} onChange={(event) => updateValue('alternatePhone', event.target.value)} aria-invalid={Boolean(errors.alternatePhone)} />
                </Field>
                <Field label="Email address" required error={errors.email}>
                  <input type="email" autoComplete="email" required placeholder="name@example.com" value={values.email} onChange={(event) => updateValue('email', event.target.value)} aria-invalid={Boolean(errors.email)} />
                </Field>
                <Field label="Residential address / city" required error={errors.address}>
                  <input required autoComplete="address-level2" placeholder="e.g. Bole, Addis Ababa" value={values.address} onChange={(event) => updateValue('address', event.target.value)} aria-invalid={Boolean(errors.address)} />
                </Field>
              </div>
            </FormSection>

            <FormSection number="02" title="Professional information" description="Share your experience and strengths.">
              <div className="form-grid">
                <Field label="Current occupation" required error={errors.occupation}>
                  <input required placeholder="Your current role or occupation" value={values.occupation} onChange={(event) => updateValue('occupation', event.target.value)} aria-invalid={Boolean(errors.occupation)} />
                </Field>
                <Field label="Previous work experience" required hint="Role, organization, and duration" error={errors.previousExperience}>
                  <input required placeholder="e.g. Retail sales, 3 years" value={values.previousExperience} onChange={(event) => updateValue('previousExperience', event.target.value)} aria-invalid={Boolean(errors.previousExperience)} />
                </Field>
                <Field label="Relevant sales experience" optional className="full-span">
                  <textarea rows={3} placeholder="Tell us about any sales, customer service, or business development work." value={values.salesExperience} onChange={(event) => updateValue('salesExperience', event.target.value)} />
                </Field>
                <Field label="Skills and qualifications" optional className="full-span">
                  <textarea rows={3} placeholder="Languages, training, tools, or strengths relevant to the role." value={values.skills} onChange={(event) => updateValue('skills', event.target.value)} />
                </Field>
              </div>
            </FormSection>

            <FormSection number="03" title="Application statement" description="A little more about your application.">
              <div className="form-grid">
                <Field label="What skills, experience, or value can you bring to Tibeb Solutions and its sales team?" required error={errors.statement} className="full-span">
                  <textarea required rows={5} placeholder="Share what you would bring to the role and how you work with customers." value={values.statement} onChange={(event) => updateValue('statement', event.target.value)} aria-invalid={Boolean(errors.statement)} />
                </Field>
              </div>
            </FormSection>

            <FormSection number="04" title="Documents" description="Upload your CV and both sides of your Fayda identification. Files are stored privately for administrator review.">
              <div className="upload-grid">
                <FileUpload
                  label="Curriculum vitae"
                  required
                  description="PDF, DOC, DOCX · Up to 5 MB"
                  accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  file={cv}
                  error={errors.cv}
                  onChange={onFileChange('cv')}
                />
                <FileUpload
                  label="Fayda identification · front"
                  required
                  description="JPG, PNG, WEBP, PDF · Up to 5 MB"
                  accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                  file={faydaFront}
                  preview={faydaFrontPreview}
                  previewAlt="Fayda identification front preview"
                  error={errors.faydaFront}
                  onChange={onFileChange('faydaFront')}
                />
                <FileUpload
                  label="Fayda identification · back"
                  required
                  description="JPG, PNG, WEBP, PDF · Up to 5 MB"
                  accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                  file={faydaBack}
                  preview={faydaBackPreview}
                  previewAlt="Fayda identification back preview"
                  error={errors.faydaBack}
                  onChange={onFileChange('faydaBack')}
                />
              </div>
            </FormSection>

            <div className="form-footer">
              <p>By applying, you confirm that the information provided is accurate.</p>
              <button type="submit" className="submit-application" disabled={submitting}>
                {submitting ? 'Saving application…' : 'Submit application'}
                {!submitting && <Icon name="chevronRight" size={16} />}
              </button>
            </div>
          </form>
          <p className="application-privacy-note">Your details and documents are used by Tibeb Solutions to review your application.</p>
        </div>
      </section>
    </main>
  )
}

function ApplicationLanding({ portalOpen, onStart }: { portalOpen: boolean; onStart: () => void }) {
  return (
    <main className="application-entry-page">
      <div className="apply-brand" aria-label="Tibeb Solutions">
        <span><strong>Tibeb Solutions</strong><em>Sales representative application</em></span>
      </div>
      <section className="application-entry-content">
        <p className="apply-kicker">Tibeb Solutions</p>
        <h1>Your application, your next step.</h1>
        <p className="application-entry-lede">Choose what you’d like to do. You can apply without creating an account.</p>
        <div className="application-entry-options">
          <a className="application-entry-option" href="/applicant">
            <span className="application-entry-icon"><Icon name="approved" size={19} /></span>
            <span className="application-entry-copy">
              <strong>Review application</strong>
              <small>Enter your application email and private access code.</small>
            </span>
            <Icon name="chevronRight" size={17} />
          </a>
          {portalOpen ? (
            <button className="application-entry-option" type="button" onClick={onStart}>
              <span className="application-entry-icon"><Icon name="file" size={19} /></span>
              <span className="application-entry-copy">
                <strong>Send a new application</strong>
                <small>Share your experience and upload the required documents.</small>
              </span>
              <Icon name="chevronRight" size={17} />
            </button>
          ) : (
            <div className="application-entry-option application-entry-option-closed">
              <span className="application-entry-icon"><Icon name="file" size={19} /></span>
              <span className="application-entry-copy">
                <strong>New applications are closed</strong>
                <small>You can still review the status of an existing application.</small>
              </span>
            </div>
          )}
        </div>
        <p className="application-entry-note">
          {portalOpen
            ? 'No account is needed. Save the private access code shown after you submit.'
            : 'Applications are currently closed. Existing applicants can still use their email and private access code to review status.'}
        </p>
      </section>
      <p className="application-entry-footer">Tibeb Solutions · Addis Ababa, Ethiopia</p>
    </main>
  )
}

function ApplicationStatusPage({ title, message, error = false }: { title: string; message: string; error?: boolean }) {
  return (
    <main className="application-status-page">
      <div className="apply-brand" aria-label="Tibeb Solutions">
        <span><strong>Tibeb Solutions</strong><em>Sales representative application</em></span>
      </div>
      <section className="application-status-message" role={error ? 'alert' : 'status'}>
        <span className="apply-kicker">{error ? 'Portal status' : 'Tibeb Solutions'}</span>
        <h1>{title}</h1>
        <p>{message}</p>
        {error && <button className="primary-button" onClick={() => window.location.reload()}>Check again</button>}
        {error && <a className="applicant-back-link" href="/applicant">Check your application status</a>}
      </section>
    </main>
  )
}

function FormSection({ number, title, description, children }: { number: string; title: string; description: string; children: ReactNode }) {
  return (
    <section className="form-section">
      <div className="form-section-head">
        <span>{number}</span>
        <div><h3>{title}</h3><p>{description}</p></div>
      </div>
      {children}
    </section>
  )
}

function Field({ label, required, optional, hint, error, className = '', children }: {
  label: string
  required?: boolean
  optional?: boolean
  hint?: string
  error?: string
  className?: string
  children: ReactNode
}) {
  return (
    <label className={`form-field ${className}`}>
      <span className="field-label">{label}<em>{required ? 'Required' : optional ? 'Optional' : ''}</em></span>
      {children}
      {hint && <small>{hint}</small>}
      {error && <ErrorText>{error}</ErrorText>}
    </label>
  )
}

function ErrorText({ children }: { children: ReactNode }) {
  return <small className="field-error" role="alert">{children}</small>
}

function FileUpload({ label, required, description, accept, file, preview, previewAlt, error, onChange }: {
  label: string
  required: boolean
  description: string
  accept: string
  file: File | null
  preview?: string
  previewAlt?: string
  error?: string
  onChange: (event: ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <div className="file-upload">
      <span className="field-label">{label}<em>{required ? 'Required' : 'Optional'}</em></span>
      <label className={`upload-target ${error ? 'upload-invalid' : ''}`}>
        {preview ? <img className="upload-preview" src={preview} alt={previewAlt ?? 'Selected document preview'} /> : <span className="upload-icon"><Icon name="file" size={20} /></span>}
        <span className="upload-copy">
          <strong>{file ? file.name : 'Choose a file'}</strong>
          <small>{file ? formatSize(file.size) : description}</small>
        </span>
        <span className="upload-action">{file ? 'Change' : 'Browse'}</span>
        <input type="file" required={required} accept={accept} onChange={onChange} aria-label={`Upload ${label}`} aria-invalid={Boolean(error)} />
      </label>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  )
}

function SuccessScreen({ applicant, accessCode }: { applicant: Applicant; accessCode: string }) {
  const [copyMessage, setCopyMessage] = useState('')
  const [pdfError, setPdfError] = useState('')
  const [downloadingPdf, setDownloadingPdf] = useState(false)

  const copyAccessCode = async () => {
    try {
      await navigator.clipboard.writeText(accessCode)
      setCopyMessage('Access code copied.')
    } catch {
      setCopyMessage('Copy is unavailable. Select the code and copy it manually.')
    }
  }

  const downloadPdf = async () => {
    setDownloadingPdf(true)
    setPdfError('')
    try {
      await downloadAccessCodePdf({
        email: applicant.email,
        reference: applicant.reference ?? applicant.id,
        accessCode,
      })
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : 'The access PDF could not be created. Try again.')
    } finally {
      setDownloadingPdf(false)
    }
  }

  return (
    <main className="application-success">
      <div className="apply-brand success-brand">
        <span><strong>Tibeb Solutions</strong><em>Sales representative application</em></span>
      </div>
      <div className="success-content">
        <span className="success-mark"><Icon name="check" size={26} /></span>
        <p className="apply-kicker">Application received</p>
        <h1>Thank you, {applicant.firstName}.</h1>
        <p>Your application has been received for review.</p>
        <div className="success-reference"><span>Application reference</span><strong>{applicant.reference ?? applicant.id}</strong></div>
        <section className="success-access-code" aria-labelledby="access-code-title">
          <div className="success-access-heading">
            <div><span id="access-code-title">Private access code</span><small>Download your access details now. The code will not be shown again after you leave this page.</small></div>
            <button type="button" className="secondary-button" onClick={() => void copyAccessCode()}>Copy code</button>
          </div>
          <code>{accessCode}</code>
          <p>Use this with your application email to review your status and edit your application for one hour. You can enter the code with or without dashes.</p>
          <button type="button" className="secondary-button access-pdf-download" onClick={() => void downloadPdf()} disabled={downloadingPdf}>
            {downloadingPdf ? 'Preparing PDF…' : 'Download access PDF'}
          </button>
          {copyMessage && <span role="status">{copyMessage}</span>}
          {pdfError && <span className="access-pdf-error" role="alert">{pdfError}</span>}
        </section>
        <a className="success-home" href="/applicant">Review application</a>
        <a className="success-home" href="/apply">Submit another application</a>
      </div>
    </main>
  )
}

function validate(values: FormValues, cv: File | null, faydaFront: File | null, faydaBack: File | null): FormErrors {
  const errors: FormErrors = {}
  const phoneDigits = values.phone.replace(/\D/g, '')
  const localPhone = normalizePhone(phoneDigits)
  if (!values.firstName.trim()) errors.firstName = 'Enter your first name.'
  if (!values.lastName.trim()) errors.lastName = 'Enter your last name.'
  if (!/^9\d{8}$/.test(localPhone)) errors.phone = 'Enter an Ethiopian mobile number, such as +251 911 234 567.'
  if (values.alternatePhone.trim()) {
    const digits = values.alternatePhone.replace(/\D/g, '')
    const local = normalizePhone(digits)
    if (!/^9\d{8}$/.test(local)) errors.alternatePhone = 'Enter a valid Ethiopian mobile number.'
  }
  if (!values.email.trim()) errors.email = 'Enter your email address.'
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errors.email = 'Enter a valid email address.'
  else if (values.email.trim().length > 254) errors.email = 'Email addresses must be 254 characters or fewer.'
  if (!values.address.trim()) errors.address = 'Enter your residential address or city.'
  if (!values.occupation.trim()) errors.occupation = 'Enter your current occupation.'
  if (!values.previousExperience.trim()) errors.previousExperience = 'Tell us about your previous work experience.'
  if (values.statement.trim().length < 20) errors.statement = 'Please write at least 20 characters about what you would bring.'
  if (!cv) errors.cv = 'Choose your CV file.'
  else if (!/\.(pdf|doc|docx)$/i.test(cv.name)) errors.cv = 'Upload a PDF, DOC, or DOCX file.'
  else if (cv.type && !['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(cv.type)) errors.cv = 'The selected file type does not match a supported CV format.'
  else if (cv.size > 5 * 1024 * 1024) errors.cv = 'Your CV must be 5 MB or smaller.'
  validateFaydaFile('faydaFront', faydaFront, errors)
  validateFaydaFile('faydaBack', faydaBack, errors)
  return errors
}

function validateFaydaFile(kind: 'faydaFront' | 'faydaBack', file: File | null, errors: FormErrors) {
  const side = kind === 'faydaFront' ? 'front' : 'back'
  if (!file) {
    errors[kind] = `Choose the ${side} of your Fayda identification.`
    return
  }
  const allowedExtension = /\.(pdf|jpe?g|png|webp)$/i.test(file.name)
  const allowedMimeType = !file.type || ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)
  if (!allowedExtension || !allowedMimeType) {
    errors[kind] = 'Upload a JPG, PNG, WEBP, or PDF file.'
  } else if (file.size > 5 * 1024 * 1024) {
    errors[kind] = 'Each Fayda image must be 5 MB or smaller.'
  }
}

function normalizePhone(digits: string) {
  if (digits.startsWith('251')) return digits.slice(3)
  if (digits.startsWith('0')) return digits.slice(1)
  return digits
}

function fileRecord(file: File, kind: 'fayda-front' | 'fayda-back') {
  return {
    name: file.name,
    type: fileType(file),
    size: formatSize(file.size),
    kind,
  } as const
}

function fileType(file: File) {
  return file.name.split('.').pop()?.toUpperCase() ?? 'FILE'
}

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function localDateString(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}
