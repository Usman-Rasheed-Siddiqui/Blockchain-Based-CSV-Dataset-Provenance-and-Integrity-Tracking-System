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
  const [open, setOpen] = useState(false) // the phone menu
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

  // close the phone menu after going to another page
  useEffect(() => setOpen(false), [pathname])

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
        aria-label="Menu"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <span />
        <span />
        <span />
      </button>

      {open && (
        <nav className="mobile-menu" aria-label="Mobile">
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
        </nav>
      )}

      <AccountDrawer open={drawer} onClose={closeDrawer} onSignOut={onSignOut} />
    </header>
  )
}
