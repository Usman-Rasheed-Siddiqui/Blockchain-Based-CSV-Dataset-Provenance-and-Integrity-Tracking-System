import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { useAlerts } from '../alerts/context'
import { useAuth } from '../auth/context'
import { timeAgo } from './format'
import { useToast } from './Toast'

// The panel that slides in from the right when you press your name in the
// header: View profile, Sign out, and your notifications.
//
// Removing a notification HERE only hides it from this panel. It stays on the
// profile page until you delete it there (that one removes it for good).

interface AccountDrawerProps {
  open: boolean
  onClose: () => void
  onSignOut: () => void
}

export default function AccountDrawer({ open, onClose, onSignOut }: AccountDrawerProps) {
  const { user } = useAuth()
  const { sidebar, hideFromSidebar, refresh } = useAlerts()
  const toast = useToast()
  const closeButton = useRef<HTMLButtonElement>(null)

  // keep the newest onClose in a ref, so the effect below does not restart
  // (and steal focus again) every time the parent re-renders
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  // when it opens: get the latest alerts, focus the close button, lock page scroll
  useEffect(() => {
    if (!open) return
    refresh().catch(() => {})
    closeButton.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current()
    document.addEventListener('keydown', onKey)
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = before
    }
  }, [open, refresh])

  if (!user) return null

  async function remove(id: number) {
    try {
      await hideFromSidebar(id)
    } catch {
      toast('Could not remove it. Please try again.')
    }
  }

  const name = user.full_name || user.email

  return createPortal(
    <>
      <div className={`drawer-backdrop${open ? ' open' : ''}`} onClick={onClose} aria-hidden="true" />
      <aside
        className={`drawer${open ? ' open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Your account"
        aria-hidden={!open}
        inert={!open}
      >
        <div className="drawer-head">
          <div className="drawer-user">
            {user.avatar_url ? (
              <img src={user.avatar_url} alt="" referrerPolicy="no-referrer" />
            ) : (
              <span className="account-initial">{name[0]}</span>
            )}
            <div>
              <strong>{name}</strong>
              <span>{user.email}</span>
            </div>
          </div>
          <button ref={closeButton} type="button" className="drawer-x" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="drawer-actions">
          <Link className="btn btn-dark" to="/profile" onClick={onClose}>
            View profile
          </Link>
          <button type="button" className="btn btn-dark" onClick={onSignOut}>
            Sign out
          </button>
        </div>

        <div className="drawer-notes">
          <h2 className="notes-title">
            Notifications
            {sidebar.length > 0 && <span className="notes-count">{sidebar.length}</span>}
          </h2>

          {sidebar.length === 0 ? (
            <p className="notes-empty">No notifications. We will tell you here if someone registers a new version of your data.</p>
          ) : (
            <ul className="notes">
              {sidebar.map(a => (
                <li key={a.id} className={`note${a.is_read ? '' : ' new'}`}>
                  <div className="note-body">
                    <strong>New version of “{a.original_dataset.name}”</strong>
                    <p>
                      “{a.new_dataset.name}” by {a.new_dataset.owner_name} was registered as a new version of your
                      dataset ({a.overlap_percent}% of the rows are the same).
                    </p>
                    <time dateTime={a.created_at}>{timeAgo(a.created_at)}</time>
                  </div>
                  <button
                    type="button"
                    className="note-x"
                    aria-label="Remove from this panel"
                    title="Remove from this panel"
                    onClick={() => remove(a.id)}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <p className="notes-hint">
            Removing a notification here only clears it from this panel. You can still see it, and delete it for good, on
            your <Link to="/profile" onClick={onClose}>profile</Link>.
          </p>
        </div>
      </aside>
    </>,
    document.body,
  )
}
