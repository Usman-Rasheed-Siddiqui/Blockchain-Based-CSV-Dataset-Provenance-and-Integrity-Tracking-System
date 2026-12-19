import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { BRAND } from './config'

// The header is shown on every page, so it is defined once, here.

const LINKS = [
  { label: 'Home', to: '/' },
  { label: 'Verify', to: '/verify' },
  { label: 'Register', to: '/register' },
  { label: 'About', to: '/#about' },
]

export default function SiteHeader() {
  const { pathname, hash } = useLocation()
  const [open, setOpen] = useState(false)

  // close the phone menu after going to another page
  useEffect(() => setOpen(false), [pathname, hash])

  const isCurrent = (to: string) => (to.includes('#') ? pathname === '/' && hash === `#${to.split('#')[1]}` : pathname === to && !hash)

  return (
    <header className={`site-header${open ? ' open' : ''}`}>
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

      {/* Wallet connection is wired up in a later step. */}
      <button type="button" className="btn btn-dark wallet">
        <svg viewBox="0 0 17 13" aria-hidden="true">
          <rect x="0.7" y="1.7" width="15.6" height="10.6" rx="1.6" />
          <path d="M11 7h5.3" />
        </svg>
        Connect Wallet
      </button>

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
        </nav>
      )}
    </header>
  )
}
