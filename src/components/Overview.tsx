import type { Applicant } from '../types/applicant'
import { Icon } from './Icon'

interface OverviewProps {
  applicants: Applicant[]
  onOpenApplicant: (applicant: Applicant) => void
  onNavigateApplicants: () => void
  onCopyApplicationLink: () => void
}

function StatusBadge({ status }: { status: Applicant['status'] }) {
  return <span className={`status-badge status-${status.toLowerCase()}`}><span />{status}</span>
}

export function Overview({ applicants, onOpenApplicant, onNavigateApplicants, onCopyApplicationLink }: OverviewProps) {
  const pending = applicants.filter((applicant) => applicant.status === 'Pending').length
  const approved = applicants.filter((applicant) => applicant.status === 'Approved').length
  const rejected = applicants.filter((applicant) => applicant.status === 'Rejected').length
  const recent = [...applicants].sort((a, b) => b.applicationDate.localeCompare(a.applicationDate)).slice(0, 5)

  const stats = [
    { label: 'Total applicants', value: applicants.length, icon: 'users' as const, tone: 'neutral' },
    { label: 'Pending', value: pending, icon: 'calendar' as const, tone: 'amber' },
    { label: 'Approved', value: approved, icon: 'approved' as const, tone: 'sage' },
    { label: 'Rejected', value: rejected, icon: 'rejected' as const, tone: 'terracotta' },
  ]

  return (
    <div className="overview">
      <div className="page-heading">
        <div>
          <p className="page-kicker">Current recruitment activity</p>
          <h1>Recruitment overview</h1>
        </div>
        <div className="overview-actions">
          <button className="secondary-button share-link-button" onClick={onCopyApplicationLink}><Icon name="copy" size={16} />Copy application link</button>
          <button className="primary-button" onClick={onNavigateApplicants}>Review applicants</button>
        </div>
      </div>

      <section className="stat-grid" aria-label="Application summary">
        {stats.map((stat) => (
          <article className="stat-item" key={stat.label}>
            <div className={`stat-icon ${stat.tone}`}><Icon name={stat.icon} size={19} /></div>
            <div>
              <span>{stat.label}</span>
              <strong>{String(stat.value).padStart(2, '0')}</strong>
            </div>
          </article>
        ))}
      </section>

      <div className="overview-columns">
        <section className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <h2>Recent applications</h2>
              <p>Latest submitted applications</p>
            </div>
            <button className="text-button" onClick={onNavigateApplicants}>View all <Icon name="chevronRight" size={15} /></button>
          </div>
          <div className="recent-list">
            {!recent.length && <p className="recent-empty">New applications will appear here.</p>}
            {recent.map((applicant) => (
              <button className="recent-row" key={applicant.id} onClick={() => onOpenApplicant(applicant)}>
                <Avatar applicant={applicant} />
                <div className="recent-person">
                  <strong>{applicant.name}</strong>
                  <span>{applicant.reference ?? applicant.id} · {formatDate(applicant.applicationDate)}</span>
                </div>
                <StatusBadge status={applicant.status} />
                <Icon name="chevronRight" size={16} />
              </button>
            ))}
          </div>
        </section>

        <section className="panel distribution-panel">
          <div className="panel-heading">
            <div>
              <h2>Application status</h2>
              <p>Current distribution</p>
            </div>
            <button className="icon-button" aria-label="More status options"><Icon name="more" /></button>
          </div>
          <StatusDistribution pending={pending} approved={approved} rejected={rejected} total={applicants.length} />
        </section>
      </div>
    </div>
  )
}

export function Avatar({ applicant, size = 'normal' }: { applicant: Applicant; size?: 'small' | 'normal' | 'large' }) {
  return (
    <span className={`avatar avatar-${size}`}>
      <span>{initials(applicant.name)}</span>
    </span>
  )
}

function initials(name: string) {
  return name.split(' ').map((part) => part[0]).slice(0, 2).join('')
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' }).format(new Date(`${value}T12:00:00`))
}

function StatusDistribution({ pending, approved, rejected, total }: { pending: number; approved: number; rejected: number; total: number }) {
  const segments = [
    { label: 'Pending', value: pending, className: 'amber' },
    { label: 'Approved', value: approved, className: 'sage' },
    { label: 'Rejected', value: rejected, className: 'terracotta' },
  ]

  return (
    <div className="distribution">
      <div className="distribution-bar" aria-label={`${pending} pending, ${approved} approved, ${rejected} rejected`}>
        {segments.map((segment) => (
          <span
            key={segment.label}
            className={segment.className}
            style={{ flexBasis: total ? `${(segment.value / total) * 100}%` : '0%' }}
          />
        ))}
      </div>
      <div className="distribution-list">
        {segments.map((segment) => (
          <div key={segment.label}>
            <span className={`legend-dot ${segment.className}`} />
            <span>{segment.label}</span>
            <strong>{segment.value}</strong>
            <em>{total ? Math.round((segment.value / total) * 100) : 0}%</em>
          </div>
        ))}
      </div>
    </div>
  )
}
