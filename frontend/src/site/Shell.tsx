import { useEffect, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import SiteHeader from './SiteHeader'
import SiteFooter from './SiteFooter'

// Every page is wrapped in this Shell, so the header and footer are always
// the same. A page only provides what goes between them.

export default function Shell({ children }: { children: ReactNode }) {
  const { pathname, hash } = useLocation()

  // a new page opens at its #section, or at the top
  useEffect(() => {
    if (hash) {
      const el = document.querySelector(hash)
      if (el) {
        requestAnimationFrame(() => el.scrollIntoView())
        return
      }
    }
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname, hash])

  return (
    <div className="page">
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
    </div>
  )
}
