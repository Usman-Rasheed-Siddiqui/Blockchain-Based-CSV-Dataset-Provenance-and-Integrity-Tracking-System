import { useEffect, useRef, useState } from 'react'
import { useLocation, useOutlet } from 'react-router'
import SiteHeader from './SiteHeader'
import SiteFooter from './SiteFooter'

// The header and footer live here, once, and never re-render when you change
// pages, so they are always the same. Only the page in the middle fades:
// the old page fades out, then the new one fades in.

const FADE_OUT_MS = 220

export default function Layout() {
  const { pathname, hash } = useLocation()
  const outlet = useOutlet()

  // always remember the newest page, so we can show it after the fade-out
  const latest = useRef(outlet)
  latest.current = outlet

  const [shown, setShown] = useState({ path: pathname, node: outlet })
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    if (pathname === shown.path) {
      setLeaving(false)
      return
    }
    setLeaving(true)
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(
      () => {
        setShown({ path: pathname, node: latest.current })
        setLeaving(false)
        window.scrollTo({ top: 0, behavior: 'instant' })
      },
      calm ? 0 : FADE_OUT_MS,
    )
    return () => window.clearTimeout(timer)
  }, [pathname, shown.path])

  // open a page at its #section if the link has one
  useEffect(() => {
    if (!hash) return
    const el = document.querySelector(hash)
    if (el) requestAnimationFrame(() => el.scrollIntoView())
  }, [shown.path, hash])

  return (
    <div className="page">
      <SiteHeader />
      <main>
        <div key={shown.path} className={`page-fade${leaving ? ' leaving' : ''}`}>
          {shown.node}
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
