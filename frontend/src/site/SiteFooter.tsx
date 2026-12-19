import { Link } from 'react-router'
import { BRAND, CREATOR, CREATOR_URL } from './config'

// The footer is shown on every page, so it is defined once, here.

export default function SiteFooter() {
  const year = new Date().getFullYear()

  return (
    <footer className="site-footer" id="contact">
      <div className="ft-top">
        <div className="ft-brand">
          <Link className="logo" to="/" aria-label={`${BRAND} home`}>
            <span className="logo-dot" aria-hidden="true">
              <i />
            </span>
            {BRAND}
          </Link>
          <p className="ft-tag">
            A tamper-proof fingerprint for every CSV dataset, stored on the blockchain so anyone can check it.
          </p>
          <Link className="btn btn-accent" to="/verify">
            Verify a file
            <span className="btn-line" />
          </Link>
        </div>

        <nav className="ft-cols" aria-label="Footer">
          <div className="ft-col">
            <h3>Pages</h3>
            <Link to="/">Home</Link>
            <Link to="/verify">Verify</Link>
            <Link to="/register">Register</Link>
            <Link to="/#about">About</Link>
          </div>
          <div className="ft-col">
            <h3>Creator</h3>
            <a href={CREATOR_URL} target="_blank" rel="noopener noreferrer">
              Portfolio ↗
            </a>
          </div>
        </nav>
      </div>

      <div className="ft-big" aria-hidden="true">
        {BRAND}
      </div>

      <div className="ft-bottom">
        <span>
          © {year} {BRAND}. Blockchain-based CSV dataset provenance.
        </span>
        <span>
          Created by{' '}
          <a href={CREATOR_URL} target="_blank" rel="noopener noreferrer">
            {CREATOR}
          </a>
        </span>
      </div>
    </footer>
  )
}
