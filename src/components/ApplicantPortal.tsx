import { useEffect, useState, type FormEvent } from 'react'
import {
  readApplicantApplication,
  signInApplicantSalesAccount,
  type ApplicantApplicationAccess,
} from '../data/applicantAccess'
import { ApplicantApplicationEditor } from './ApplicantApplicationEditor'

export function ApplicantPortal() {
  return <ApplicantStatusReview />
}

function ApplicantStatusReview() {
  const [accessCode, setAccessCode] = useState('')
  const [application, setApplication] = useState<ApplicantApplicationAccess | null>(null)
  const [editing, setEditing] = useState(false)
  const [now, setNow] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const updateTime = () => setNow(Date.now())
    updateTime()
    const timer = window.setInterval(updateTime, 15000)
    return () => window.clearInterval(timer)
  }, [])

  const review = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    setNotice('')
    try {
      const result = await readApplicantApplication(accessCode)
      setApplication(result)
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Could not review this application.')
    } finally {
      setLoading(false)
    }
  }

  if (editing && application) {
    return (
      <ApplicantApplicationEditor
        application={application}
        accessCode={accessCode}
        onCancel={() => { setEditing(false); setError('') }}
        onSaved={(updated, cleanupWarning) => {
          setApplication(updated)
          setEditing(false)
          setNotice(cleanupWarning
            ? 'Your application was updated. An older document could not be removed; contact Tibeb Solutions for help.'
            : 'Your application has been updated.')
        }}
      />
    )
  }

  if (application) {
    const canEdit = application.status === 'Pending' && new Date(application.editUntil).getTime() > now
    return (
      <main className="applicant-portal-page">
        <header className="applicant-portal-header">
          <a className="apply-brand" href="/apply" aria-label="Tibeb Solutions application">
            <span><strong>Tibeb Solutions</strong><em>Applicant portal</em></span>
          </a>
          <button className="secondary-button" type="button" onClick={() => {
            setApplication(null)
            setEditing(false)
            setNotice('')
            setError('')
          }}>Check another application</button>
        </header>
        <section className="applicant-status-content">
          <p className="apply-kicker">Your application</p>
          <h1>Application status</h1>
          {notice && <p className="applicant-status-notice" role="status">{notice}</p>}
          <article className="applicant-status-record">
            <div className="applicant-status-record-heading">
              <div>
                <span>Application reference</span>
                <strong>{application.reference}</strong>
              </div>
              <span className={`status-badge status-${application.status.toLowerCase()}`}><span />{application.status}</span>
            </div>
            <p>Submitted {formatDate(application.submittedAt)}</p>
            {application.status === 'Pending' && (
              <p className="applicant-status-note">
                {canEdit
                  ? `You can edit your application until ${formatDateTime(application.editUntil)}.`
                  : `The edit window ended ${formatDateTime(application.editUntil)}.`}
              </p>
            )}
            {application.status === 'Approved' && (
              <div className="applicant-approved-message" role="status">
                <strong>Your application is approved.</strong>
                <span>{application.salesAccountReady
                  ? 'Use the generated login ID and password provided by Tibeb Solutions.'
                  : 'Tibeb Solutions will share your sales login credentials with you.'}</span>
                {application.salesLoginEmail && <span>Your generated login ID: <strong>{application.salesLoginEmail}</strong></span>}
                <a className="secondary-button" href="/sales">Log in to your account</a>
              </div>
            )}
            {application.status === 'Rejected' && <p className="applicant-status-note">Your application is not moving forward at this time.</p>}
            {canEdit && (
              <button className="primary-button applicant-edit-button" type="button" onClick={() => setEditing(true)}>
                Edit application
              </button>
            )}
          </article>
          <details className="applicant-review-details">
            <summary>Review the information you submitted</summary>
            <dl>
              <div><dt>Name</dt><dd>{application.firstName} {application.lastName}</dd></div>
              <div><dt>Phone</dt><dd>{application.primaryPhone}</dd></div>
              {application.alternatePhone && <div><dt>Alternative phone</dt><dd>{application.alternatePhone}</dd></div>}
              <div><dt>Address</dt><dd>{application.address}</dd></div>
              <div><dt>Occupation</dt><dd>{application.occupation}</dd></div>
              <div><dt>Previous experience</dt><dd>{application.previousExperience}</dd></div>
              {application.salesExperience && <div><dt>Sales experience</dt><dd>{application.salesExperience}</dd></div>}
              {application.skills && <div><dt>Skills</dt><dd>{application.skills}</dd></div>}
              <div><dt>Application statement</dt><dd>{application.statement}</dd></div>
              <div><dt>Documents</dt><dd>{application.documents.map((document) => document.name).join(', ')}</dd></div>
            </dl>
          </details>
          <p className="applicant-access-reminder">Keep your private access code safe. You’ll need it to review your application again.</p>
        </section>
      </main>
    )
  }

  return (
    <main className="applicant-portal-page applicant-auth-page">
      <a className="apply-brand" href="/apply" aria-label="Tibeb Solutions application">
        <span><strong>Tibeb Solutions</strong><em>Applicant portal</em></span>
      </a>
      <form className="applicant-auth-panel" onSubmit={(event) => void review(event)}>
        <p className="apply-kicker">Application access</p>
        <h1>Review your application</h1>
        <p>Enter the private access code shown after you submitted your application. New codes have 12 characters; you can type them with or without dashes.</p>
        <label>Private access code
          <input
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            required
            maxLength={64}
            spellCheck={false}
            placeholder="XXXX-XXXX-XXXX"
            value={accessCode}
            onChange={(event) => setAccessCode(event.target.value)}
          />
        </label>
        {error && <div className="form-alert" role="alert">{error}</div>}
        <button className="primary-button" type="submit" disabled={loading}>
          {loading ? 'Checking…' : 'Review application'}
        </button>
        <p className="applicant-access-reminder">The code is shown only once after submission. If you have not applied, <a href="/apply">start a new application</a>.</p>
      </form>
    </main>
  )
}

export function ApplicantSignIn({ initialError = '', initialNotice = '' }: { initialError?: string; initialNotice?: string }) {
  const [loginEmail, setLoginEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(initialError)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      await signInApplicantSalesAccount(loginEmail, password)
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Sign-in failed. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="applicant-portal-page applicant-auth-page">
      <a className="apply-brand" href="/apply" aria-label="Tibeb Solutions application">
        <span><strong>Tibeb Solutions</strong><em>Sales portal</em></span>
      </a>
      <form className="applicant-auth-panel" onSubmit={(event) => void submit(event)}>
        <p className="apply-kicker">Representative access</p>
        <h1>Sign in to the sales portal</h1>
        <p>Use the generated login ID and password provided by Tibeb Solutions. The login ID is not a mailbox.</p>
        {initialNotice && <div className="applicant-status-notice" role="status">{initialNotice}</div>}
        <label>Generated login ID
          <input type="email" autoComplete="username" required value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} />
        </label>
        <label>Password
          <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        {error && <div className="form-alert" role="alert">{error}</div>}
        <button className="primary-button" type="submit" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
        <a className="applicant-back-link" href="/applicant">Review application status</a>
      </form>
    </main>
  )
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(value))
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}
