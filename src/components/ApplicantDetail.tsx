import { useState, type FormEvent, type ReactNode } from 'react'
import { downloadAccessCodePdf } from '../data/accessCodePdf'
import type { Applicant, ApplicantStatus } from '../types/applicant'
import { Avatar } from './Overview'
import { Icon } from './Icon'

interface ApplicantDetailProps {
  applicant: Applicant
  onClose: () => void
  onStatusChange: (id: string, status: ApplicantStatus) => void
  onSaveNotes: (id: string, notes: string) => void
  onReissueAccessCode: (id: string) => Promise<string>
  onCreateSalesAccount: (id: string, username: string, password: string) => Promise<void>
  onDelete: (id: string) => void
}

export function ApplicantDetail({ applicant, onClose, onStatusChange, onSaveNotes, onReissueAccessCode, onCreateSalesAccount, onDelete }: ApplicantDetailProps) {
  const [notes, setNotes] = useState(applicant.notes ?? '')
  const [saved, setSaved] = useState(false)
  const [accessCode, setAccessCode] = useState('')
  const [accessCodeError, setAccessCodeError] = useState('')
  const [pdfError, setPdfError] = useState('')
  const [reissuing, setReissuing] = useState(false)
  const [downloadingPdf, setDownloadingPdf] = useState(false)
  const [salesUsername, setSalesUsername] = useState(applicant.username ?? '')
  const [salesPassword, setSalesPassword] = useState('')
  const [salesAccountError, setSalesAccountError] = useState('')
  const [salesAccountMessage, setSalesAccountMessage] = useState('')
  const [savingSalesAccount, setSavingSalesAccount] = useState(false)
  const [showSalesPassword, setShowSalesPassword] = useState(false)
  const [copyMessage, setCopyMessage] = useState('')

  const saveNotes = () => {
    onSaveNotes(applicant.id, notes)
    setSaved(true)
  }

  const reissueAccessCode = async () => {
    if (!window.confirm("Issue a replacement access code? The applicant's current code will stop working immediately.")) return
    setReissuing(true)
    setAccessCodeError('')
    setPdfError('')
    setAccessCode('')
    try {
      setAccessCode(await onReissueAccessCode(applicant.id))
    } catch (error) {
      setAccessCodeError(error instanceof Error ? error.message : 'Could not create a replacement access code.')
    } finally {
      setReissuing(false)
    }
  }

  const downloadPdf = async () => {
    setDownloadingPdf(true)
    setPdfError('')
    try {
      await downloadAccessCodePdf({
        reference: applicant.reference ?? applicant.id,
        accessCode,
      })
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : 'The access PDF could not be created. Try again.')
    } finally {
      setDownloadingPdf(false)
    }
  }

  const saveSalesAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSavingSalesAccount(true)
    setSalesAccountError('')
    setSalesAccountMessage('')
    setCopyMessage('')
    try {
      await onCreateSalesAccount(applicant.id, salesUsername.trim().toLowerCase(), salesPassword)
      setSalesAccountMessage('Sales login saved. Share these credentials with the representative using your usual private channel.')
    } catch (error) {
      setSalesAccountError(error instanceof Error ? error.message : 'Could not save the sales login.')
    } finally {
      setSavingSalesAccount(false)
    }
  }

  const copySalesCredentials = async () => {
    try {
      await navigator.clipboard.writeText(
        `Username: ${salesUsername.trim().toLowerCase()}\nPassword: ${salesPassword}\nSales login: ${window.location.origin}/sales`,
      )
      setCopyMessage('Login details copied.')
    } catch {
      setCopyMessage('Copy is unavailable. Show the password and copy the details manually.')
    }
  }

  return (
    <>
      <button className="detail-backdrop" aria-label="Close applicant details" onClick={onClose} />
      <aside className="detail-drawer" aria-label={`Applicant details for ${applicant.name}`}>
        <div className="detail-header">
          <div>
            <p>Application {applicant.reference ?? applicant.id}</p>
            <h2>Applicant profile</h2>
          </div>
          <button className="icon-button" aria-label="Close applicant details" onClick={onClose}><Icon name="close" /></button>
        </div>

        <div className="detail-scroll">
          <section className="profile-summary">
            <Avatar applicant={applicant} size="large" />
            <div>
              <h3>{applicant.name}</h3>
              <p>{applicant.occupation}</p>
              <span className={`status-badge status-${applicant.status.toLowerCase()}`}><span />{applicant.status}</span>
            </div>
          </section>

          <div className="detail-actions">
            <button
              className="reject-button"
              disabled={applicant.status === 'Rejected'}
              onClick={() => onStatusChange(applicant.id, 'Rejected')}
            >
              <Icon name="x" size={17} /> Reject
            </button>
            <button
              className="approve-button"
              disabled={applicant.status === 'Approved'}
              onClick={() => onStatusChange(applicant.id, 'Approved')}
            >
              <Icon name="check" size={17} /> Approve
            </button>
            {applicant.status !== 'Pending' && (
              <button className="return-pending-button" onClick={() => onStatusChange(applicant.id, 'Pending')}>
                Return to pending
              </button>
            )}
            <button className="delete-applicant-button" onClick={() => onDelete(applicant.id)}>
              Delete application
            </button>
          </div>

          <DetailSection title="Applicant access">
            <p className="access-code-admin-note">Create a replacement only if the applicant has lost their code. This immediately disables their previous code.</p>
            <button className="secondary-button access-code-reissue" type="button" onClick={() => void reissueAccessCode()} disabled={reissuing || downloadingPdf}>
              {reissuing ? 'Creating code…' : 'Issue replacement code'}
            </button>
            {accessCode && (
              <div className="admin-access-code">
                <span>New private access code</span>
                <code>{accessCode}</code>
                <button className="secondary-button access-pdf-download" type="button" onClick={() => void downloadPdf()} disabled={downloadingPdf}>
                  {downloadingPdf ? 'Preparing PDF…' : 'Download access PDF'}
                </button>
              </div>
            )}
            {accessCodeError && <p className="access-pdf-error" role="alert">{accessCodeError}</p>}
            {pdfError && <p className="access-pdf-error" role="alert">{pdfError}</p>}
          </DetailSection>

          <DetailSection title="Sales login">
            {applicant.status !== 'Approved' ? (
              <p className="access-code-admin-note">Approve this applicant before creating a sales login.</p>
            ) : (
              <>
                <p className="access-code-admin-note">Set a username and password, then share them with the representative. Nothing is sent by email.</p>
                <form className="sales-login-form" onSubmit={(event) => void saveSalesAccount(event)}>
                  <label className="sales-login-field">
                    Username
                    <input
                      autoComplete="off"
                      required
                      minLength={3}
                      maxLength={32}
                      pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}"
                      value={salesUsername}
                      onChange={(event) => {
                        setSalesUsername(event.target.value)
                        setSalesAccountMessage('')
                        setCopyMessage('')
                      }}
                    />
                  </label>
                  <div className="sales-login-field">
                    <label htmlFor={`sales-password-${applicant.id}`}>Password</label>
                    <span className="sales-password-row">
                      <input
                        id={`sales-password-${applicant.id}`}
                        autoComplete="new-password"
                        required
                        minLength={12}
                        maxLength={128}
                        type={showSalesPassword ? 'text' : 'password'}
                        value={salesPassword}
                        onChange={(event) => {
                          setSalesPassword(event.target.value)
                          setSalesAccountMessage('')
                          setCopyMessage('')
                        }}
                      />
                      <button
                        className="secondary-button"
                        type="button"
                        aria-label={showSalesPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowSalesPassword((visible) => !visible)}
                      >
                        {showSalesPassword ? 'Hide' : 'Show'}
                      </button>
                    </span>
                  </div>
                  <button className="primary-button" type="submit" disabled={savingSalesAccount}>
                    {savingSalesAccount ? 'Saving login…' : applicant.username ? 'Update sales login' : 'Create sales login'}
                  </button>
                </form>
                {salesAccountError && <p className="access-pdf-error" role="alert">{salesAccountError}</p>}
                {salesAccountMessage && (
                  <div className="sales-account-saved" role="status">
                    <p>{salesAccountMessage}</p>
                    <button className="secondary-button" type="button" onClick={() => void copySalesCredentials()}>Copy login details</button>
                    {copyMessage && <span>{copyMessage}</span>}
                  </div>
                )}
              </>
            )}
          </DetailSection>

          <DetailSection title="Personal details">
            <DetailRow label="Full name" value={applicant.name} />
            <DetailRow label="Residential address" value={applicant.location} />
            <DetailRow label="Primary phone" value={applicant.phones[0] ?? 'Not provided'} icon="phone" />
            {applicant.alternatePhone && <DetailRow label="Alternative phone" value={applicant.alternatePhone} icon="phone" />}
            <DetailRow label="Applied on" value={formatDate(applicant.applicationDate)} icon="calendar" />
          </DetailSection>

          <DetailSection title="Professional experience">
            <DetailRow label="Current occupation" value={applicant.occupation} />
            <DetailRow label="Previous work experience" value={applicant.previousExperience ?? applicant.experience} />
            <DetailRow label="Relevant sales experience" value={applicant.relevantSalesExperience || 'Not provided'} />
            <DetailRow label="Skills and qualifications" value={applicant.skills || 'Not provided'} />
          </DetailSection>

          <DetailSection title="Application statement">
            <p className="applicant-statement">{applicant.statement || 'No statement was included with this application.'}</p>
          </DetailSection>

          <DetailSection title="Documents">
            <div className="document-list">
              {applicant.documents.length ? applicant.documents.map((document) => (
                <article className="review-document" key={`${document.kind}-${document.name}`}>
                  <div className="review-document-heading">
                    <div className="document-icon"><Icon name="file" size={18} /></div>
                    <div>
                      <strong>{documentLabel(document.kind)}</strong>
                      <span>{document.name} · {document.type} · {document.size}</span>
                    </div>
                    {document.url ? (
                      <a className="document-open" href={document.url} target="_blank" rel="noreferrer" aria-label={`Open ${document.name}`}>
                        <Icon name="download" size={16} />
                      </a>
                    ) : <span className="document-unavailable">Not stored</span>}
                  </div>
                  {document.url && document.type.toLowerCase() === 'pdf' && (
                    <iframe className="document-pdf-preview" src={document.url} title={`${documentLabel(document.kind)} PDF preview`} />
                  )}
                  {document.url && document.type.toLowerCase() !== 'pdf' && document.kind !== 'cv' && (
                    <img className="document-image-preview" src={document.url} alt={`${documentLabel(document.kind)} preview`} />
                  )}
                </article>
              )) : <p className="detail-empty">No documents attached.</p>}
              <p className="file-storage-note">These documents are available only to authorized reviewers. Preview links expire after a few minutes.</p>
            </div>
          </DetailSection>

          <section className="detail-section notes-section">
            <div className="notes-heading"><h3>Internal notes</h3><span>Private</span></div>
            <textarea
              value={notes}
              onChange={(event) => { setNotes(event.target.value); setSaved(false) }}
              rows={4}
              placeholder="Add review notes. These are not displayed on the public application form."
              aria-label="Internal administrator notes"
            />
            <div className="notes-footer">
              <span>{saved ? 'Notes saved' : 'Not displayed on the application form'}</span>
              <button className="secondary-button" onClick={saveNotes}>Save notes</button>
            </div>
          </section>
        </div>
      </aside>
    </>
  )
}

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="detail-section">
      <h3>{title}</h3>
      <div>{children}</div>
    </section>
  )
}

function DetailRow({ label, value, icon }: { label: string; value: string; icon?: 'phone' | 'calendar' }) {
  return (
    <div className="detail-row">
      {icon && <Icon name={icon} size={16} />}
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  )
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }).format(new Date(`${value}T12:00:00`))
}

function documentLabel(kind: Applicant['documents'][number]['kind']) {
  if (kind === 'fayda-front') return 'Fayda identification · front'
  if (kind === 'fayda-back') return 'Fayda identification · back'
  if (kind === 'cv') return 'Curriculum vitae'
  return 'Other attachment'
}
