import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useAlerts } from '../alerts/context'
import { useAuth } from '../auth/context'
import AccountDrawer from './AccountDrawer'
import { BRAND } from './config'
import { useToast } from './Toast'

// The header is shown on every page, so it is defined once, here.

const LINKS = [
  { label: 'Home', to: '/' },
  { label: 'Verify', to: '/verify' },
  { label: 'Register', to: '/register' },
  { label: 'About', to: '/about' },
]

export default function SiteHeader() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  // The phone menu. It remembers WHICH page it was opened on, so going to another
  // page closes it by itself (no effect needed).
  const [openOn, setOpenOn] = useState<string | null>(null)
  const open = openOn === pathname
  const setOpen = useCallback((value: boolean | ((was: boolean) => boolean)) => {
    setOpenOn(was => {
      const next = typeof value === 'function' ? value(was === pathname) : value
      return next ? pathname : null
    })
  }, [pathname])
  const [drawer, setDrawer] = useState(false) // the account side panel
  const { user, loading, signOut } = useAuth()
  const { unread, markAllRead } = useAlerts()
  const toast = useToast()

  // closing the panel counts as "seen": the unread badge goes away
  const closeDrawer = useCallback(() => {
    setDrawer(false)
    if (unread > 0) void markAllRead()
  }, [unread, markAllRead])

  async function onSignOut() {
    // on a login-only page, go Home first (otherwise the redirect sends us to /signin)
    if (pathname === '/profile' || pathname === '/register') navigate('/')
    try {
      await signOut()
      setDrawer(false)
      toast('Signed out')
    } catch {
      toast('Could not sign out. Is the backend running?')
    }
  }

  // Esc closes the phone menu
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  const isCurrent = (to: string) => pathname === to

  return (
    <header className={`site-header${open ? ' open' : ''}${pathname === '/' ? ' over-video' : ''}`}>
      <Link className="logo" to="/" aria-label={`${BRAND} home`}>
        <span className="logo-dot" aria-hidden="true">
          <i />
        </span>
        {BRAND}
      </Link>

      <nav className="nav-links" aria-label="Main">
        {LINKS.map(link => (
          <Link key={link.label} to={link.to} aria-current={isCurrent(link.to) ? 'page' : undefined}>
            {link.label}
          </Link>
        ))}
      </nav>

      <div className="header-right">
        {!loading &&
          (user ? (
            <button
              type="button"
              className="account-name"
              title={user.email}
              aria-haspopup="dialog"
              aria-expanded={drawer}
              onClick={() => setDrawer(true)}
            >
              {user.avatar_url ? (
                <img src={user.avatar_url} alt="" referrerPolicy="no-referrer" />
              ) : (
                <span className="account-initial">{(user.full_name || user.email)[0]}</span>
              )}
              {(user.full_name || user.email).split(' ')[0]}
              {unread > 0 && (
                <span className="account-badge" aria-label={`${unread} new notifications`}>
                  {unread}
                </span>
              )}
            </button>
          ) : (
            <Link className="btn btn-dark" to="/signin" aria-current={isCurrent('/signin') ? 'page' : undefined}>
              Sign in
            </Link>
          ))}
        <Link className="btn btn-dark header-cta" to="/verify">
          Verify a file
        </Link>
      </div>

      <button
        type="button"
        className="burger"
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <span />
        <span />
        <span />
      </button>

      {/* Always on the page, so it can slide open and shut. `inert` keeps its links
          out of reach (tab key, screen readers) while it is closed. */}
      <nav className="mobile-menu" aria-label="Mobile" inert={!open}>
        <div className="mobile-menu-clip">
          <div className="mobile-menu-list">
            {LINKS.map(link => (
              <Link key={link.label} to={link.to} aria-current={isCurrent(link.to) ? 'page' : undefined}>
                {link.label}
              </Link>
            ))}
            {!loading &&
              (user ? (
                <button
                  type="button"
                  className="mobile-signout"
                  onClick={() => {
                    setOpen(false)
                    setDrawer(true)
                  }}
                >
                  Account{unread > 0 ? ` (${unread} new)` : ''}
                </button>
              ) : (
                <Link to="/signin" aria-current={isCurrent('/signin') ? 'page' : undefined}>
                  Sign in
                </Link>
              ))}
          </div>
        </div>
      </nav>

      <AccountDrawer open={drawer} onClose={closeDrawer} onSignOut={onSignOut} />
    </header>
  )
}
