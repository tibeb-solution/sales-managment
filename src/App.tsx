import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AdminLogin } from './components/AdminLogin'
import { ApplicantDetail } from './components/ApplicantDetail'
import { ApplicantPortal } from './components/ApplicantPortal'
import { ApplicantSalesPortal } from './components/ApplicantSalesPortal'
import { ApplicantTable } from './components/ApplicantTable'
import { Icon } from './components/Icon'
import { Overview } from './components/Overview'
import { PublicApplication } from './components/PublicApplication'
import { Sidebar, type NavigationKey } from './components/Sidebar'
import { applicantService } from './data/applicants'
import {
  createApplicantSalesAccount,
  reissueApplicantAccessCode,
} from './data/applicantAccess'
import type { SalesLoginCredentials } from './data/applicantAccess'
import { readPortalSettings, savePortalAvailability, savePortalSchedule } from './data/portalAvailability'
import { supabase } from './lib/supabase'
import type { Applicant, ApplicantStatus } from './types/applicant'
import './App.css'

function App() {
  const currentPath = window.location.pathname.replace(/\/+$/, '')
  const isPublicApplication = currentPath === '' || currentPath === '/apply'
  const isApplicantPortal = currentPath === '/applicant'
  const isApplicantSalesPortal = currentPath === '/sales'
  const isAdminPortal = currentPath === '/admin'
  const [applicants, setApplicants] = useState<Applicant[]>([])
  const [active, setActive] = useState<NavigationKey>('Overview')
  const [selected, setSelected] = useState<Applicant | null>(null)
  const selectedApplicantId = useRef<string | null>(null)
  const [generatedSalesCredentials, setGeneratedSalesCredentials] = useState<{
    applicantId: string
    credentials: SalesLoginCredentials
  } | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [adminVerification, setAdminVerification] = useState<{ userId: string; accessToken: string; allowed: boolean; message?: string } | null>(null)
  const [loadedAdminId, setLoadedAdminId] = useState<string | null>(null)
  const [reloadApplicants, setReloadApplicants] = useState(0)

  useEffect(() => {
    if (!isAdminPortal) return
    let activeEffect = true
    void supabase.auth.getSession()
      .then(({ data, error: sessionError }) => {
        if (sessionError) throw sessionError
        if (activeEffect) setSession(data.session)
      })
      .catch((sessionError: unknown) => {
        if (activeEffect) setError(sessionError instanceof Error ? sessionError.message : 'Could not check the administrator session.')
      })
      .finally(() => {
        if (activeEffect) setAuthReady(true)
      })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!nextSession) {
        selectedApplicantId.current = null
        setSelected(null)
        setGeneratedSalesCredentials(null)
      }
      setSession(nextSession)
      setAuthReady(true)
    })
    return () => {
      activeEffect = false
      subscription.unsubscribe()
    }
  }, [isAdminPortal])

  useEffect(() => {
    if (!isAdminPortal || !authReady) return
    if (!session) return
    let activeEffect = true
    void supabase.from('recruitment_admins')
      .select('user_id')
      .eq('user_id', session.user.id)
      .maybeSingle()
      .then(async ({ data, error: adminError }) => {
        if (!activeEffect) return
        if (adminError) {
          setAdminVerification({ userId: session.user.id, accessToken: session.access_token, allowed: false, message: `Could not verify administrator access: ${adminError.message}` })
          return
        }
        if (!data) {
          setAdminVerification({ userId: session.user.id, accessToken: session.access_token, allowed: false, message: 'This account is not authorized to access the administrator portal.' })
          return
        }
        setError('')
        setAdminVerification({ userId: session.user.id, accessToken: session.access_token, allowed: true })
      })
    return () => { activeEffect = false }
  }, [authReady, isAdminPortal, session])

  const verifiedAdminId = session &&
    adminVerification?.userId === session.user.id &&
    adminVerification.accessToken === session.access_token &&
    adminVerification.allowed
    ? session.user.id
    : null

  useEffect(() => {
    if (!isAdminPortal || !verifiedAdminId) return
    let activeEffect = true
    void applicantService.list()
      .then((records) => { if (activeEffect) setApplicants(records) })
      .catch((loadError: unknown) => {
        if (activeEffect) setError(loadError instanceof Error ? loadError.message : 'Applicants could not be loaded. Try again.')
      })
      .finally(() => { if (activeEffect) setLoadedAdminId(verifiedAdminId) })
    return () => { activeEffect = false }
  }, [isAdminPortal, reloadApplicants, verifiedAdminId])

  const retryApplicants = () => {
    setError('')
    setLoadedAdminId(null)
    setReloadApplicants((current) => current + 1)
  }

  useEffect(() => {
    if (!toast) return
    const timeout = window.setTimeout(() => setToast(''), 2600)
    return () => window.clearTimeout(timeout)
  }, [toast])

  const updateStatus = async (id: string, status: ApplicantStatus) => {
    if (status !== 'Pending') {
      const action = status === 'Approved' ? 'approve' : 'reject'
      if (!window.confirm(`Are you sure you want to ${action} this applicant?`)) return
    }
    try {
      const updated = await applicantService.updateStatus(id, status)
      setApplicants(updated)
      setSelected((current) => current?.id === id ? updated.find((applicant) => applicant.id === id) ?? current : current)
      if (status === 'Approved') {
        try {
          await generateSalesAccount(id)
        } catch (provisionError) {
          setToast(`Applicant approved, but login credentials were not generated: ${provisionError instanceof Error ? provisionError.message : 'Try again from applicant details.'}`)
        }
        return
      }
      setGeneratedSalesCredentials((current) => current?.applicantId === id ? null : current)
      setToast(status === 'Pending' ? 'Applicant returned to pending' : `Applicant ${status.toLowerCase()}`)
    } catch (actionError) {
      setToast(actionError instanceof Error ? actionError.message : 'Could not save this status change.')
    }
  }

  const copyApplicationLink = async () => {
    try {
      const link = `${window.location.origin}/apply`
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link)
      } else {
        const temporaryInput = document.createElement('textarea')
        temporaryInput.value = link
        temporaryInput.setAttribute('readonly', '')
        temporaryInput.style.position = 'fixed'
        temporaryInput.style.opacity = '0'
        document.body.append(temporaryInput)
        let copied = false
        try {
          temporaryInput.select()
          copied = document.execCommand('copy')
        } finally {
          temporaryInput.remove()
        }
        if (!copied) throw new Error('Clipboard access is unavailable.')
      }
      setToast('Application link copied')
    } catch {
      setToast('Could not copy the link. Open /apply and copy its address from the browser.')
    }
  }

  const saveNotes = async (id: string, notes: string) => {
    try {
      const updated = await applicantService.updateNotes(id, notes)
      setApplicants(updated)
      setSelected((current) => current?.id === id ? updated.find((applicant) => applicant.id === id) ?? current : current)
      setToast('Administrator notes saved')
    } catch (actionError) {
      setToast(actionError instanceof Error ? actionError.message : 'Could not save administrator notes.')
    }
  }

  const reissueAccessCode = async (id: string) => {
    const accessCode = await reissueApplicantAccessCode(id)
    setToast('Replacement access code created. The previous code no longer works.')
    return accessCode
  }

  const generateSalesAccount = async (id: string): Promise<SalesLoginCredentials> => {
    const credentials = await createApplicantSalesAccount(id)
    setApplicants((current) => current.map((applicant) =>
      applicant.id === id ? { ...applicant, salesLoginEmail: credentials.loginEmail } : applicant
    ))
    setSelected((current) => current?.id === id ? { ...current, salesLoginEmail: credentials.loginEmail } : current)
    if (selectedApplicantId.current === id) {
      setGeneratedSalesCredentials({ applicantId: id, credentials })
    }
    setToast('Sales credentials generated. Download the PDF and share it privately.')
    return credentials
  }

  const openApplicant = (applicant: Applicant) => {
    selectedApplicantId.current = applicant.id
    setGeneratedSalesCredentials((current) => current?.applicantId === applicant.id ? current : null)
    setSelected(applicant)
  }

  const closeApplicant = () => {
    selectedApplicantId.current = null
    setSelected(null)
    setGeneratedSalesCredentials(null)
  }

  const deleteApplicant = async (id: string) => {
    const applicant = applicants.find((item) => item.id === id)
    const name = applicant?.name ?? 'this applicant'
    if (!window.confirm(`Permanently delete ${name} and all attached documents? This cannot be undone.`)) return
    try {
      await applicantService.delete(id)
      setApplicants((current) => current.filter((item) => item.id !== id))
      if (selectedApplicantId.current === id) selectedApplicantId.current = null
      setSelected((current) => current?.id === id ? null : current)
      setGeneratedSalesCredentials((current) => current?.applicantId === id ? null : current)
      setToast('Applicant and attached documents deleted')
    } catch (deleteError) {
      setToast(deleteError instanceof Error ? deleteError.message : 'Could not delete the applicant.')
    }
  }

  if (isApplicantPortal) return <ApplicantPortal />
  if (isApplicantSalesPortal) return <ApplicantSalesPortal />
  if (isPublicApplication) return <PublicApplication />
  if (!isAdminPortal) return <AccessDeniedPage />
  if (!authReady) return <LoadingState message="Checking administrator access" />
  if (!session) return error ? <AuthError message={error} onRetry={() => window.location.reload()} /> : <AdminLogin />
  if (!adminVerification || adminVerification.userId !== session.user.id || adminVerification.accessToken !== session.access_token) {
    return <LoadingState message="Verifying administrator access" />
  }
  if (!adminVerification.allowed) return <AuthError message={adminVerification.message ?? 'Administrator access is required.'} onRetry={() => void supabase.auth.signOut()} />
  if (loadedAdminId !== session.user.id && !error) return <LoadingState message="Loading applicant records" />

  return (
    <div className="app-shell">
      <Sidebar active={active} onNavigate={setActive} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <main className="main-content">
        <header className="topbar">
          <button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}>
            <Icon name="menu" />
          </button>
          <div className="topbar-context"><span>{active}</span></div>
          <span className="secure-access-label">Administrator access verified</span>
          <div className="topbar-actions">
            <button className="icon-button" aria-label="Notifications"><Icon name="bell" /></button>
            <div className="topbar-divider" />
            <button className="avatar avatar-small signout-avatar" aria-label="Sign out" onClick={() => void supabase.auth.signOut()}>
              {session.user.email?.slice(0, 2).toUpperCase() ?? 'AD'}
            </button>
          </div>
        </header>

        <div className="page-content">
          {error ? (
            <ErrorState message={error} onRetry={retryApplicants} />
          ) : (
            <>
              {active === 'Overview' && (
                <Overview
                  applicants={applicants}
                  onOpenApplicant={openApplicant}
                  onNavigateApplicants={() => setActive('All Applicants')}
                  onCopyApplicationLink={() => void copyApplicationLink()}
                />
              )}
              {active !== 'Overview' && active !== 'Settings' && (
                <ApplicantTable
                  key={active}
                  applicants={applicants}
                  onOpen={openApplicant}
                  initialStatus={active === 'All Applicants' ? 'All' : active}
                />
              )}
              {active === 'Settings' && <SettingsView email={session.user.email ?? ''} />}
            </>
          )}
        </div>
      </main>

      {selected && (
        <ApplicantDetail
          key={selected.id}
          applicant={applicants.find((item) => item.id === selected.id) ?? selected}
          onClose={closeApplicant}
          onStatusChange={updateStatus}
          onSaveNotes={(id, notes) => void saveNotes(id, notes)}
          onReissueAccessCode={reissueAccessCode}
          onGenerateSalesAccount={generateSalesAccount}
          salesCredentials={generatedSalesCredentials?.applicantId === selected.id ? generatedSalesCredentials.credentials : null}
          onDelete={(id) => void deleteApplicant(id)}
        />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}

function LoadingState({ message }: { message: string }) {
  return (
    <div className="loading-state" role="status">
      <div className="loading-mark" />
      <p>{message}</p>
    </div>
  )
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="empty-state error-state">
      <div className="empty-icon"><Icon name="rejected" size={22} /></div>
      <h2>Could not load applicants</h2>
      <p>{message}</p>
      <button className="secondary-button" onClick={onRetry}>Try again</button>
    </div>
  )
}

function AuthError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="admin-login-page">
      <section className="admin-login-form" role="alert">
        <p className="page-kicker">Tibeb Solutions</p>
        <h1>Administrator access required</h1>
        <p>{message}</p>
        <button className="secondary-button" onClick={onRetry}>Try again / sign out</button>
      </section>
    </main>
  )
}

function AccessDeniedPage() {
  return (
    <main className="admin-login-page">
      <section className="admin-login-form" role="alert">
        <p className="page-kicker">Tibeb Solutions</p>
        <h1>Access denied</h1>
        <p>This page is not available. Use the application link shared by Tibeb Solutions.</p>
        <a className="secondary-button" href="/apply">Open application</a>
      </section>
    </main>
  )
}

function SettingsView({ email }: { email: string }) {
  const [portalEnabled, setPortalEnabled] = useState<boolean | null>(null)
  const [availabilityError, setAvailabilityError] = useState('')
  const [opensAt, setOpensAt] = useState('')
  const [closesAt, setClosesAt] = useState('')
  const [savingSchedule, setSavingSchedule] = useState(false)

  useEffect(() => {
    let active = true
    const loadAvailability = async () => {
      try {
        const settings = await readPortalSettings()
        if (active) {
          setPortalEnabled(settings.isOpen)
          setOpensAt(toLocalDateTime(settings.opensAt))
          setClosesAt(toLocalDateTime(settings.closesAt))
          setAvailabilityError('')
        }
      } catch (loadError) {
        if (active) {
          setPortalEnabled(null)
          setAvailabilityError(loadError instanceof Error ? loadError.message : 'Portal availability could not be loaded.')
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

  const togglePortal = async () => {
    if (portalEnabled === null) return
    try {
      setPortalEnabled(await savePortalAvailability(!portalEnabled))
      setAvailabilityError('')
    } catch (saveError) {
      setAvailabilityError(saveError instanceof Error ? saveError.message : 'Portal availability could not be saved.')
    }
  }

  const saveSchedule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (opensAt && closesAt && new Date(closesAt) <= new Date(opensAt)) {
      setAvailabilityError('The closing time must be later than the opening time.')
      return
    }
    setSavingSchedule(true)
    try {
      await savePortalSchedule(opensAt, closesAt)
      setAvailabilityError('')
    } catch (saveError) {
      setAvailabilityError(saveError instanceof Error ? saveError.message : 'Could not save the schedule.')
    } finally {
      setSavingSchedule(false)
    }
  }

  return (
    <div>
      <div className="page-heading compact-heading">
        <div><p className="page-kicker">Portal administration</p><h1>Settings</h1></div>
      </div>
      <div className="settings-grid">
        <section className="panel settings-panel availability-panel">
          <h2>Application portal</h2>
          <p>Choose whether applicants can currently open and submit the public form.</p>
          <div className="availability-control">
            <div>
              <strong>Public application form</strong>
              <span className={`availability-state ${portalEnabled === false ? 'closed' : ''}`}>
                {portalEnabled === null ? 'Availability unavailable' : portalEnabled ? 'Open for applications' : 'Closed to new applications'}
              </span>
            </div>
            <button
              className={`availability-switch ${portalEnabled ? 'enabled' : ''}`}
              type="button"
              role="switch"
              aria-checked={portalEnabled ?? false}
              aria-label="Public application form availability"
              disabled={portalEnabled === null}
              onClick={() => void togglePortal()}
            ><span /></button>
          </div>
          {availabilityError && <p className="settings-error" role="alert">{availabilityError}</p>}
          <form className="availability-schedule" onSubmit={(event) => void saveSchedule(event)}>
            <label>Open at (optional)<input type="datetime-local" value={opensAt} onChange={(event) => setOpensAt(event.target.value)} /></label>
            <label>Close at (optional)<input type="datetime-local" value={closesAt} onChange={(event) => setClosesAt(event.target.value)} /></label>
            <button className="secondary-button" type="submit" disabled={savingSchedule}>{savingSchedule ? 'Saving…' : 'Save schedule'}</button>
          </form>
          <p className="availability-note">Times follow your device’s timezone. Scheduled hours apply while the application form is open.</p>
        </section>
        <section className="panel settings-panel">
          <h2>Administrator account</h2>
          <p>Signed in as {email}</p>
          <button className="secondary-button" onClick={() => void supabase.auth.signOut()}>Sign out</button>
        </section>
      </div>
    </div>
  )
}

function toLocalDateTime(value: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}

export default App
