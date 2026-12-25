import { useMemo, useState } from 'react'
import type { Applicant, ApplicantStatus } from '../types/applicant'
import { Avatar } from './Overview'
import { Icon } from './Icon'

interface ApplicantTableProps {
  applicants: Applicant[]
  onOpen: (applicant: Applicant) => void
  initialStatus?: 'All' | ApplicantStatus
}

type SortKey = 'newest' | 'oldest'

export function ApplicantTable({ applicants, onOpen, initialStatus = 'All' }: ApplicantTableProps) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'All' | ApplicantStatus>(initialStatus)
  const [sort, setSort] = useState<SortKey>('newest')
  const [page, setPage] = useState(1)
  const pageSize = 7

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return applicants
      .filter((applicant) => status === 'All' || applicant.status === status)
      .filter((applicant) =>
        !query ||
        applicant.name.toLowerCase().includes(query) ||
        applicant.salesLoginEmail?.toLowerCase().includes(query) ||
        applicant.phones.some((phone) => phone.toLowerCase().includes(query)) ||
        applicant.id.toLowerCase().includes(query) ||
        applicant.reference?.toLowerCase().includes(query),
      )
      .sort((a, b) => sort === 'newest'
        ? b.applicationDate.localeCompare(a.applicationDate)
        : a.applicationDate.localeCompare(b.applicationDate))
  }, [applicants, search, sort, status])

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, pageCount)
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)

  const exportList = () => {
    const rows = [
      ['Applicant ID', 'Name', 'Generated login ID', 'Primary phone', 'Alternative phone', 'Application date', 'Status'],
      ...filtered.map((applicant) => [
        applicant.reference ?? applicant.id,
        applicant.name,
        applicant.salesLoginEmail ?? '',
        applicant.phones[0],
        applicant.alternatePhone ?? '',
        applicant.applicationDate,
        applicant.status,
      ]),
    ]
    const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'tibeb-applicant-list.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="applicant-workspace">
      <div className="page-heading compact-heading">
        <div>
          <p className="page-kicker">Applicant management</p>
          <h1>{initialStatus === 'All' ? 'All applicants' : initialStatus}</h1>
        </div>
        <button className="secondary-button" onClick={exportList}><Icon name="download" size={17} /> Export list</button>
      </div>

      <div className="table-toolbar">
        <label className="search-field">
          <Icon name="search" size={17} />
          <span className="sr-only">Search applicants</span>
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
            placeholder="Search name, phone, login ID, or reference"
          />
        </label>
        <label className="select-field">
          <Icon name="filter" size={16} />
          <span className="sr-only">Filter by status</span>
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as 'All' | ApplicantStatus)
              setPage(1)
            }}
          >
            <option value="All">All statuses</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>
          <Icon name="chevronDown" size={14} />
        </label>
        <label className="select-field">
          <Icon name="sort" size={16} />
          <span className="sr-only">Sort applicants</span>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
          <Icon name="chevronDown" size={14} />
        </label>
      </div>

      <div className="table-panel">
        {visible.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Applicant</th>
                  <th>Contact</th>
                  <th>Fayda documents</th>
                  <th>Applied</th>
                  <th>CV</th>
                  <th>Status</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((applicant) => (
                  <tr key={applicant.id}>
                    <td>
                      <button className="applicant-cell" onClick={() => onOpen(applicant)}>
                        <Avatar applicant={applicant} size="small" />
                        <span>
                          <strong>{applicant.name}</strong>
                          <em>{applicant.occupation} · {applicant.experience}</em>
                        </span>
                      </button>
                    </td>
                    <td>
                      <span className="contact-primary">{applicant.phones[0]}</span>
                      {applicant.alternatePhone && <span className="contact-secondary">Alt: {applicant.alternatePhone}</span>}
                      {applicant.salesLoginEmail && <span className="contact-secondary">Login: {applicant.salesLoginEmail}</span>}
                    </td>
                    <td>{faydaDocumentCount(applicant)} of 2 sides</td>
                    <td>{formatDate(applicant.applicationDate)}</td>
                    <td>
                      <span className="cv-cell" title={applicant.documents.find((document) => document.kind === 'cv')?.name ?? 'CV not attached'}>
                        <Icon name="file" size={15} />
                        {applicant.documents.find((document) => document.kind === 'cv')?.name ?? '—'}
                      </span>
                    </td>
                    <td><StatusBadge status={applicant.status} /></td>
                    <td>
                      <button className="row-action" aria-label={`View ${applicant.name}`} onClick={() => onOpen(applicant)}>
                        <Icon name="chevronRight" size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon"><Icon name="users" size={22} /></div>
            <h2>No applicants found</h2>
            <p>Try another name or clear the status filter.</p>
            <button className="secondary-button" onClick={() => { setSearch(''); setStatus(initialStatus) }}>Reset filters</button>
          </div>
        )}

        {visible.length > 0 && (
          <div className="pagination">
            <span>
              Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} of {filtered.length}
            </span>
            <div>
              <button className="icon-button" aria-label="Previous page" disabled={safePage === 1} onClick={() => setPage(safePage - 1)}>
                <Icon name="chevronLeft" size={16} />
              </button>
              {Array.from({ length: pageCount }, (_, index) => index + 1).map((number) => (
                <button
                  key={number}
                  className={`page-number ${safePage === number ? 'active' : ''}`}
                  onClick={() => setPage(number)}
                >
                  {number}
                </button>
              ))}
              <button className="icon-button" aria-label="Next page" disabled={safePage === pageCount} onClick={() => setPage(safePage + 1)}>
                <Icon name="chevronRight" size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function StatusBadge({ status }: { status: ApplicantStatus }) {
  return <span className={`status-badge status-${status.toLowerCase()}`}><span />{status}</span>
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${value}T12:00:00`))
}

function faydaDocumentCount(applicant: Applicant) {
  return ['fayda-front', 'fayda-back'].filter((kind) =>
    applicant.documents.some((document) => document.kind === kind),
  ).length
}
