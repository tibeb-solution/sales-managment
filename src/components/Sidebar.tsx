import { Icon } from './Icon'

export type NavigationKey = 'Overview' | 'All Applicants' | 'Pending' | 'Approved' | 'Rejected' | 'Settings'

interface SidebarProps {
  active: NavigationKey
  onNavigate: (key: NavigationKey) => void
  open: boolean
  onClose: () => void
}

const navItems: Array<{ label: NavigationKey; icon: 'overview' | 'users' | 'calendar' | 'approved' | 'rejected' | 'settings' }> = [
  { label: 'Overview', icon: 'overview' },
  { label: 'All Applicants', icon: 'users' },
  { label: 'Pending', icon: 'calendar' },
  { label: 'Approved', icon: 'approved' },
  { label: 'Rejected', icon: 'rejected' },
  { label: 'Settings', icon: 'settings' },
]

export function Sidebar({ active, onNavigate, open, onClose }: SidebarProps) {
  return (
    <>
      {open && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={onClose} />}
      <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
        <div className="brand" aria-label="Tibeb Solutions">
          <div>
            <strong>Tibeb Solutions</strong>
            <span>Recruitment portal</span>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          <p className="nav-label">Workspace</p>
          {navItems.map((item) => (
            <button
              key={item.label}
              className={`nav-item ${active === item.label ? 'active' : ''}`}
              aria-current={active === item.label ? 'page' : undefined}
              onClick={() => {
                onNavigate(item.label)
                onClose()
              }}
            >
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-user">
          <div className="avatar avatar-small">AM</div>
          <div>
            <strong>Alemu Mekonnen</strong>
            <span>Administrator</span>
          </div>
          <button className="icon-button" aria-label="User options"><Icon name="more" /></button>
        </div>
      </aside>
    </>
  )
}
