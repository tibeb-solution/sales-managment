import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { ReactNode } from 'react'
import { getApplicantStatuses, type ApplicantPortalStatus } from '../data/applicantAccess'
import { supabase } from '../lib/supabase'
import { ApplicantSignIn } from './ApplicantPortal'

export function ApplicantSalesPortal() {
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [statuses, setStatuses] = useState<ApplicantPortalStatus[]>([])
  const [statusLoaded, setStatusLoaded] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void supabase.auth.getSession()
      .then(({ data, error: sessionError }) => {
        if (!active) return
        if (sessionError) setError('Could not check your sign-in. Refresh the page and try again.')
        setSession(data.session)
        setAuthReady(true)
      })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setStatusLoaded(false)
      setError('')
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!authReady || !session) return
    let active = true
    void getApplicantStatuses()
      .then((records) => {
        if (active) setStatuses(records)
      })
      .catch((statusError: unknown) => {
        if (active) setError(statusError instanceof Error ? statusError.message : 'Sales access could not be verified.')
      })
      .finally(() => {
        if (active) setStatusLoaded(true)
      })
    return () => { active = false }
  }, [authReady, session, session?.user.id, session?.access_token])

  if (!authReady) {
    return <SalesPortalMessage title="Checking your sign-in" message="Please wait while we verify your session." />
  }
  if (!session) return <ApplicantSignIn initialError={error} />
  if (!statusLoaded && !error) {
    return <SalesPortalMessage title="Verifying sales access" message="We’re checking your application approval." />
  }
  if (error) {
    return <SalesPortalMessage
      title="Sales access could not be verified"
      message={error}
      action={<button className="secondary-button" onClick={() => window.location.reload()}>Try again</button>}
    />
  }

  const approved = statuses.some((status) => status.status === 'Approved')
  const salesAccountReady = statuses.some((status) => status.status === 'Approved' && status.salesAccountReady)
  if (!salesAccountReady) {
    if (!approved) {
      return <ApplicantSignIn initialNotice="This browser may be signed in to a different account. Use the generated login ID and password shared by Tibeb Solutions." />
    }
    return <SalesPortalMessage
      title="Your sales login is not ready yet"
      message="Your application is approved, but Tibeb Solutions still needs to create and share your generated login ID and password."
      action={<a className="secondary-button" href="/applicant">View application status</a>}
    />
  }

  return (
    <main className="applicant-portal-page applicant-message-page">
      <header className="applicant-portal-header">
        <a className="apply-brand" href="/applicant" aria-label="Tibeb Solutions applicant portal">
          <span><strong>Tibeb Solutions</strong><em>Sales portal access</em></span>
        </a>
        <button className="secondary-button" onClick={() => void supabase.auth.signOut()}>Sign out</button>
      </header>
      <section className="applicant-message-panel" role="status">
        <p className="apply-kicker">Approved representative</p>
        <h1>Access confirmed</h1>
        <p>Your application is approved and your account is ready. Sales tools will appear here when they are available.</p>
        <div className="applicant-message-actions">
          <a className="secondary-button" href="/applicant">Back to application status</a>
        </div>
      </section>
    </main>
  )
}

function SalesPortalMessage({ title, message, action }: {
  title: string
  message: string
  action?: ReactNode
}) {
  return (
    <main className="applicant-portal-page applicant-message-page">
      <a className="apply-brand" href="/apply" aria-label="Tibeb Solutions application">
        <span><strong>Tibeb Solutions</strong><em>Sales portal</em></span>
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
