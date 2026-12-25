import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  completeApplicantPasswordSetup,
  readApplicantApplication,
  type ApplicantApplicationAccess,
} from '../data/applicantAccess'
import { supabase } from '../lib/supabase'
import { ApplicantApplicationEditor } from './ApplicantApplicationEditor'

const applicantPath = '/applicant'

export function ApplicantPortal() {
  const isPasswordSetup = window.location.pathname.replace(/\/+$/, '') === `${applicantPath}/set-password`
  return isPasswordSetup ? <ApplicantPasswordSetup /> : <ApplicantStatusReview />
}

function ApplicantStatusReview() {
  const [email, setEmail] = useState('')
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
      const result = await readApplicantApplication(email, accessCode)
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
          setEmail(updated.email)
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
          {notice && <p className="applicant-email-sent" role="status">{notice}</p>}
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
                <span>{application.passwordSetupComplete
                  ? 'Your account is ready. Sign in to the sales portal with this email and your password.'
                  : `A password setup email will be sent to ${application.email}.`}</span>
                {application.passwordSetupComplete && <a className="secondary-button" href="/sales">Sign in to the sales portal</a>}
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
              <div><dt>Email</dt><dd>{application.email}</dd></div>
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
          <p className="applicant-access-reminder">Keep your private access code safe. You’ll need it with this email to review your application again.</p>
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
        <p>Enter the email address used on your application and the code shown after you submitted it. New codes have 12 characters; you can type them with or without dashes.</p>
        <label>Application email
          <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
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

export function ApplicantSignIn({ initialError = '', salesPortal = false }: { initialError?: string; salesPortal?: boolean }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(initialError)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const { error: passwordError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      })
      if (passwordError) throw new Error('Email or password did not match.')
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
        <p className="apply-kicker">{salesPortal ? 'Representative access' : 'Applicant access'}</p>
        <h1>{salesPortal ? 'Sign in to the sales portal' : 'Sign in'}</h1>
        <p>Use the email address on your approved application and the password you set after approval.</p>
        <label>Email address
          <input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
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

function ApplicantPasswordSetup() {
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    let active = true
    void supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!active) return
        if (error) setAuthError('Could not open the password setup link. Request a new one from Tibeb Solutions.')
        setSession(data.session)
        setAuthReady(true)
      })
      .catch(() => {
        if (active) {
          setAuthError('Could not open the password setup link. Request a new one from Tibeb Solutions.')
          setAuthReady(true)
        }
      })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setAuthReady(true)
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  if (!authReady) return <PortalMessage title="Opening password setup" message="Please wait while we prepare your account." />
  if (authError) {
    return <PortalMessage
      title="Password setup could not be opened"
      message={authError}
      action={<a className="secondary-button" href="/sales">Go to sales sign in</a>}
    />
  }
  return <PasswordSetupPage session={session} onComplete={() => window.location.assign('/sales')} />
}

function PasswordSetupPage({ session, onComplete }: { session: Session | null; onComplete: () => void }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    if (password.length < 12) {
      setError('Use at least 12 characters.')
      return
    }
    if (password !== confirmation) {
      setError('The passwords do not match.')
      return
    }
    setSubmitting(true)
    try {
      await completeApplicantPasswordSetup(password)
      setSaved(true)
    } catch (setupError) {
      setError(setupError instanceof Error ? setupError.message : 'Your password could not be saved.')
    } finally {
      setSubmitting(false)
    }
  }

  if (!session) {
    return <PortalMessage
      title="Open the password setup email"
      message="For your security, use the recent setup link sent to the email address on your approved application."
      action={<a className="secondary-button" href="/sales">Return to sales sign in</a>}
    />
  }

  if (saved) {
    return <PortalMessage
      title="Password saved"
      message="Your account is ready. Sign in to the sales portal with your email and new password."
      action={<button className="primary-button" onClick={onComplete}>Continue to sign in</button>}
    />
  }

  return (
    <main className="applicant-portal-page applicant-auth-page">
      <a className="apply-brand" href="/apply" aria-label="Tibeb Solutions application">
        <span><strong>Tibeb Solutions</strong><em>Applicant portal</em></span>
      </a>
      <form className="applicant-auth-panel" onSubmit={(event) => void submit(event)}>
        <p className="apply-kicker">Approved applicant</p>
        <h1>Set your password</h1>
        <p>Choose a password with at least 12 characters, then enter it again to confirm.</p>
        <label>New password
          <input type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <label>Repeat new password
          <input type="password" autoComplete="new-password" minLength={12} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
        </label>
        {error && <div className="form-alert" role="alert">{error}</div>}
        <button className="primary-button" type="submit" disabled={submitting}>
          {submitting ? 'Saving password…' : 'Save password'}
        </button>
      </form>
    </main>
  )
}

function PortalMessage({ title, message, action }: { title: string; message: string; action?: ReactNode }) {
  return (
    <main className="applicant-portal-page applicant-message-page">
      <a className="apply-brand" href="/apply" aria-label="Tibeb Solutions application">
        <span><strong>Tibeb Solutions</strong><em>Applicant portal</em></span>
      </a>
      <section className="applicant-message-panel" role="status">
        <p className="apply-kicker">Tibeb Solutions</p>
        <h1>{title}</h1>
        <p>{message}</p>
        {action && <div className="applicant-message-actions">{action}</div>}
      </section>
    </main>
  )
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(value))
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}
