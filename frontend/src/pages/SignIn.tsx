import { useEffect, useRef, useState, type ReactNode } from 'react'
import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google'
import { Link, useLocation, useNavigate } from 'react-router'
import { errorMessage } from '../api/client'
import { useAuth } from '../auth/context'
import AutoVideo from '../site/AutoVideo'
import { HERO_VIDEO } from '../site/config'
import { useToast } from '../site/Toast'

// This page is a full-screen page of its own (no shared header or footer):
// sign-in on the left, the video and a few words on the right.

// The public "client id" from Google Cloud Console (safe to expose).
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined

// What a signed-in researcher can do (shown in the right-hand panel).
const PERKS = [
  { title: 'Register datasets', text: "Save your CSV's fingerprint on the blockchain so anyone can verify it." },
  { title: 'Track versions', text: 'Link a new version of your data to the original it came from.' },
  { title: 'Get alerts', text: 'We email you if someone registers a near-copy of your dataset.' },
]

function Panel() {
  return (
    <aside className="auth-panel">
      <div className="auth-media">
        <AutoVideo sources={HERO_VIDEO} className="auth-video" />
      </div>
      <div className="auth-panel-body">
        <h2 className="auth-panel-title">
          Your data,
          <span>on record.</span>
        </h2>
        <ol className="auth-perks">
          {PERKS.map((perk, i) => (
            <li key={perk.title}>
              <span className="auth-num">{String(i + 1).padStart(2, '0')}</span>
              <div>
                <strong>{perk.title}</strong>
                <p>{perk.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="auth-fine">No wallet. No coins. No cost.</p>
      </div>
    </aside>
  )
}

// The frame around every state of this page.
function Shell({ children, busy = false }: { children?: ReactNode; busy?: boolean }) {
  // start at the top when arriving from a long page
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [])

  return (
    <section className="auth" aria-busy={busy}>
      <div className="auth-left">
        <div className="auth-main">
          {children}
          <div className="auth-links">
            <Link className="btn btn-dark" to="/">
              Back to home
            </Link>
            <Link className="btn btn-dark" to="/verify">
              Verify a file
            </Link>
          </div>
        </div>
      </div>
      <Panel />
    </section>
  )
}

// Google draws its own sign-in button inside a locked frame, so we cannot change
// its font or colors. Instead we draw OUR button (the face) and place Google's
// real button on top of it, invisible. A click lands on Google's real button,
// so sign-in works exactly the same, but it looks like our theme.
function GoogleButton({
  onCredential,
  onFail,
}: {
  onCredential: (credential: string | undefined) => void
  onFail: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(280)

  // Google's button needs a width in pixels (200 to 400): match our button
  useEffect(() => {
    const el = box.current
    if (!el) return
    const watcher = new ResizeObserver(() => {
      setWidth(Math.round(Math.min(400, Math.max(200, el.getBoundingClientRect().width))))
    })
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [])

  return (
    <div className="gbtn" ref={box}>
      <span className="gbtn-face" aria-hidden="true">
        <span className="gbtn-logo">
          <svg viewBox="0 0 48 48">
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
          </svg>
        </span>
        Sign in with Google
      </span>
      <div className="gbtn-hit">
        <GoogleLogin
          onSuccess={res => onCredential(res.credential)}
          onError={onFail}
          theme="outline"
          size="large"
          shape="rectangular"
          text="signin_with"
          width={width}
        />
      </div>
    </div>
  )
}

export default function SignIn() {
  const { user, loading, signInWithGoogle, signOut } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const [error, setError] = useState('')

  // where to go after signing in (set by RequireLogin), otherwise home
  const goTo = (location.state as { from?: string } | null)?.from ?? '/'

  async function onGoogle(credential: string | undefined) {
    if (!credential) {
      setError('Google did not return a sign-in. Please try again.')
      return
    }
    setError('')
    try {
      const me = await signInWithGoogle(credential)
      toast(`Signed in as ${me.full_name || me.email}`)
      navigate(goTo, { replace: true })
    } catch (e) {
      setError(errorMessage(e, 'Sign-in failed. Please try again.'))
    }
  }

  async function onSignOut() {
    try {
      await signOut()
      toast('Signed out')
    } catch (e) {
      setError(errorMessage(e, 'Could not sign out. Please try again.'))
    }
  }

  if (loading) return <Shell busy />

  // already signed in
  if (user) {
    return (
      <Shell>
        <h1 className="page-h1">
          You are
          <span className="step">signed in</span>
        </h1>
        <p className="page-p">
          Signed in as <strong>{user.full_name || user.email}</strong> ({user.email}).
        </p>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <div className="auth-actions">
          <Link className="btn btn-accent" to="/register">
            Register a dataset
            <span className="btn-line" />
          </Link>
          <button type="button" className="btn btn-dark" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </Shell>
    )
  }

  return (
    <Shell>
      <h1 className="page-h1">
        Sign
        <span className="step">in</span>
      </h1>
      <p className="page-p">Sign in to register your datasets and manage your alerts.</p>

      <div className="auth-card">
        <p className="auth-card-title">Continue with Google</p>
        {CLIENT_ID ? (
          <GoogleOAuthProvider clientId={CLIENT_ID}>
            <GoogleButton
              onCredential={onGoogle}
              onFail={() => setError('Google sign-in was cancelled or failed.')}
            />
          </GoogleOAuthProvider>
        ) : (
          <p className="auth-error" role="alert">
            Google sign-in is not set up yet (missing VITE_GOOGLE_CLIENT_ID).
          </p>
        )}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <p className="auth-card-note">
          We only receive your name, email and photo. No password is created.
        </p>
      </div>
    </Shell>
  )
}
