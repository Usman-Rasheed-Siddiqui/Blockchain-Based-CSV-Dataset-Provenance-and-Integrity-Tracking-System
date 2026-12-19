import { useEffect, useRef, useState, type ReactNode } from 'react'
import Lenis from 'lenis'
import './landing.css'
import { HERO_POSTER, HERO_VIDEO, ICON_CROP_X, ICON_POSTER, ICON_VIDEO } from './assets'
import { ArrowCircle, LayersIcon, LogoMark, PARTNER_MARKS } from './icons'
import { playCard, playHead } from './motion'
import { applyHeroLook, IconGL, LoopPair } from './video'

const BRAND = 'Verichain'

// Technologies the project is built on (simple generic marks, not real logos).
const PARTNERS = [
  { name: 'ethereum', mark: 'bolts' },
  { name: 'ipfs', mark: 'arcs' },
  { name: 'hardhat', mark: 'clover' },
  { name: 'metamask', mark: 'peak' },
  { name: 'sepolia', mark: 'hex' },
]

interface Service {
  num: string
  title: ReactNode
  text: string
  two?: boolean
}

const SERVICES: Service[] = [
  {
    num: '/01',
    title: 'Verify any file',
    text: 'Drop in a CSV and instantly see if it matches the original.',
  },
  {
    num: '/02',
    title: (
      <>
        Track every
        <br />
        version
      </>
    ),
    text: 'Each version links to its parent, so history stays visible.',
    two: true,
  },
  {
    num: '/03',
    title: 'Prove single rows',
    text: 'Prove one row belongs to a dataset without sharing the file.',
  },
]

// Where each icon sits inside the poster sheet (background-position x, in %).
const POSTER_X = [7.79, 49.29, 91.43]

declare global {
  interface Window {
    __REC?: boolean
    __loops?: unknown
  }
}

export default function Landing() {
  const rootRef = useRef<HTMLDivElement>(null)
  const [openCard, setOpenCard] = useState(-1)

  useEffect(() => {
    const root = rootRef.current
    if (!root) return

    const html = document.documentElement
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    // ---- one design pixel (--u) ----
    let u = 1
    const setU = () => {
      const w = html.clientWidth
      u = w > 820 ? w / 1440 : Math.min(w / 390, 1.5)
      html.style.setProperty('--u', `${u}px`)
    }
    setU()
    window.addEventListener('resize', setU)
    const isSmall = () => html.clientWidth <= 820

    // ---- videos ----
    const heroVids = Array.from(root.querySelectorAll<HTMLVideoElement>('.hero-vid'))
    const heroPair = new LoopPair(heroVids[0], heroVids[1])

    const feeds = [0, 1].map(() => {
      const v = document.createElement('video')
      v.crossOrigin = 'anonymous'
      v.src = ICON_VIDEO
      v.setAttribute('aria-hidden', 'true')
      v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none'
      document.body.appendChild(v)
      return v
    })
    const iconPair = new LoopPair(feeds[0], feeds[1])
    const canvases = Array.from(root.querySelectorAll<HTMLCanvasElement>('.icon'))
    const icons = new IconGL(canvases, ICON_CROP_X, iconPair)

    const drawStill = () => {
      applyHeroLook(heroPair)
      icons.draw(true)
    }

    const cleanups: Array<() => void> = []
    if (reduce) {
      // Reduced motion: show one still frame, redraw icons on scroll.
      heroPair.seekPhase(0)
      iconPair.seekPhase(0)
      for (const v of [heroPair.a, iconPair.a]) {
        v.addEventListener('loadeddata', drawStill)
        v.addEventListener('seeked', drawStill)
        cleanups.push(() => {
          v.removeEventListener('loadeddata', drawStill)
          v.removeEventListener('seeked', drawStill)
        })
      }
      const onScroll = () => icons.draw()
      window.addEventListener('scroll', onScroll, { passive: true })
      cleanups.push(() => window.removeEventListener('scroll', onScroll))
    } else {
      heroPair.start()
      iconPair.start()
    }

    window.__loops = { hero: heroPair, icons: iconPair, draw: drawStill }

    // ---- smooth scroll ----
    const lenis = reduce ? null : new Lenis({ lerp: 0.067, wheelMultiplier: 1, smoothWheel: true })

    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element).closest('a[href^="#"]')
      if (!a) return
      const id = a.getAttribute('href') ?? ''
      e.preventDefault()
      const target = id === '#top' ? 0 : document.querySelector<HTMLElement>(id)
      if (target === null) return
      if (lenis) lenis.scrollTo(target, { offset: -10 })
      else if (target === 0) window.scrollTo(0, 0)
      else (target as HTMLElement).scrollIntoView()
    }
    root.addEventListener('click', onClick)

    // ---- marquee ----
    const track = root.querySelector<HTMLElement>('.m-track')
    const sets = track ? Array.from(track.querySelectorAll<HTMLElement>('.m-set')) : []
    let offset = 0

    // ---- entrance animations ----
    const q = (sel: string) => root.querySelector(sel)!
    const partners = q('.panel-partners')
    const services = q('.panel-services')
    const pHead = q('.p-head'), pText = q('.p-text'), pLink = q('.p-link')
    const sHead = q('.s-head'), sText = q('.s-text'), sLink = q('.s-link')
    const cards = Array.from(root.querySelectorAll('.svc-card'))
    if (!reduce) html.classList.add('anim')

    const fired = { partners: false, services: false }
    const cardsFired = new Set<number>()

    const checkTriggers = () => {
      const vh = window.innerHeight
      const small = isSmall()
      const line = vh * (small ? 0.6 : 0.25)

      if (!fired.partners && partners.getBoundingClientRect().top < line) {
        fired.partners = true
        playHead(pHead, pText, pLink, u)
      }
      if (!fired.services && services.getBoundingClientRect().top < line) {
        fired.services = true
        if (small) {
          playHead(sHead, sText, sLink, u)
        } else {
          playCard(cards[0], u, 0)
          playHead(sHead, sText, sLink, u, 270)
          playCard(cards[1], u, 333)
          playCard(cards[2], u, 667)
        }
      }
      if (small) {
        cards.forEach((card, i) => {
          if (!cardsFired.has(i) && card.getBoundingClientRect().top < vh * 0.92) {
            cardsFired.add(i)
            playCard(card, u, 0, 1.2)
          }
        })
      }
    }

    // ---- the one animation loop ----
    let raf = 0
    let last = performance.now()
    const frame = (now: number) => {
      const dt = Math.min(100, now - last)
      last = now
      lenis?.raf(now)

      if (!reduce && !window.__REC) {
        heroPair.tick()
        applyHeroLook(heroPair)
        iconPair.tick()
        icons.draw()

        if (track && sets.length > 1) {
          offset += 90 * u * (dt / 1000)
          const setWidth = sets[1].offsetLeft - sets[0].offsetLeft
          if (setWidth > 0 && offset >= setWidth) offset -= setWidth
          track.style.transform = `translate3d(${-offset}px,0,0)`
        }
      }

      if (!reduce) checkTriggers()
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      cleanups.forEach(fn => fn())
      root.removeEventListener('click', onClick)
      window.removeEventListener('resize', setU)
      lenis?.destroy()
      html.classList.remove('anim')
      heroPair.dispose()
      iconPair.dispose()
      icons.dispose()
      feeds.forEach(v => {
        v.pause()
        v.removeAttribute('src')
        v.remove()
      })
      delete window.__loops
    }
  }, [])

  const isTouch = () => window.matchMedia('(hover: none)').matches

  return (
    <div className="lp" ref={rootRef}>
      {/* ============ 1. HERO ============ */}
      <header className="hero" id="top">
        <div className="hero-frame">
          <div className="stage">
            <div className="hero-media" aria-hidden="true">
              <video className="hero-vid" src={HERO_VIDEO} poster={HERO_POSTER} muted playsInline preload="auto" crossOrigin="anonymous" />
              <video className="hero-vid second" src={HERO_VIDEO} muted playsInline preload="auto" crossOrigin="anonymous" />
            </div>

            <div className="hero-copy">
              <h1 className="hero-h1" aria-label="Proof of Origin for Every Row.">
                <span className="h1-line" aria-hidden="true">Proof of Origin</span>
                <span className="h1-row" aria-hidden="true">
                  <LayersIcon />
                  <span>for Every Row.</span>
                </span>
              </h1>
              <a className="contact-row" href="#contact">
                <ArrowCircle />
                <span>Contact Us</span>
                <span className="short-rule" />
              </a>
              <div className="full-rule" />
              <p className="hero-p">
                {BRAND} saves a tamper-proof fingerprint of your CSV on the blockchain, so anyone can check that a file is genuine, row by row.
              </p>
            </div>
          </div>

          <div className="tab tab-logo" />
          <div className="tab tab-right" />
          <div className="fil f1" />
          <div className="fil f2" />
          <div className="fil f3" />
          <div className="fil f4" />

          <a className="logo" href="#top" aria-label={`${BRAND} home`}>
            <LogoMark />
            <span>{BRAND.toUpperCase()}</span>
          </a>

          <nav className="nav" aria-label="Main">
            <a href="#services">Features</a>
            <a href="#top">Verify</a>
            <a href="#partners">About</a>
            <a href="#contact">Contact us</a>
          </nav>

          <div className="top-right">
            <a className="pill pill-connect" href="#contact">
              <ArrowCircle />
              Connect Wallet
            </a>
          </div>

        </div>
      </header>

      {/* ============ 2. PARTNERS ============ */}
      <section className="panel panel-partners" id="partners" aria-labelledby="partners-title">
        <div className="p-head">
          <h2 id="partners-title">Built With</h2>
        </div>
        <div className="p-hair" />
        <p className="p-text">
          The system runs on open, proven technology: Ethereum smart contracts, IPFS storage and standard wallets. No middlemen and no hidden databases, only data you can check yourself.
        </p>
        <a className="p-link" id="contact" href="#contact">
          <ArrowCircle />
          Contact Us
        </a>
        <div className="marquee">
          <div className="m-track">
            {[0, 1, 2, 3].map(n => (
              <div className="m-set" key={n} aria-hidden={n > 0 ? true : undefined}>
                {PARTNERS.map(p => (
                  <div className="m-card" key={p.name}>
                    {PARTNER_MARKS[p.mark]}
                    <span className="m-word">{p.name}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ============ 3. SERVICES ============ */}
      <section className="panel panel-services" id="services" aria-labelledby="services-title">
        <div className="s-head">
          <h2 id="services-title">How does it work?</h2>
        </div>
        <div className="s-hair" />
        <p className="s-text">
          Register once, verify forever. Every dataset gets a fingerprint, a version history and row-level proofs, all stored where nobody can quietly change them.
        </p>
        <a className="s-link" href="#services">
          <ArrowCircle />
          Features
        </a>

        <div className="cards">
          {SERVICES.map((s, i) => (
            <article
              key={s.num}
              className={`svc-card${s.two ? ' two' : ''}${openCard === i ? ' on' : ''}`}
              tabIndex={0}
              onClick={e => {
                if (!isTouch()) return
                const onLink = !!(e.target as Element).closest('a')
                if (openCard === i) {
                  if (onLink) return
                  setOpenCard(-1)
                } else {
                  e.preventDefault()
                  setOpenCard(i)
                }
              }}
              onKeyDown={e => {
                if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                  e.preventDefault()
                  setOpenCard(openCard === i ? -1 : i)
                }
              }}
            >
              <div className="face face-base">
                <span className="num">{s.num}</span>
                <h3 className="svc-title">{s.title}</h3>
                <a className="learn" href="#contact">
                  Learn more
                  <ArrowCircle />
                </a>
              </div>
              <div className="face face-fill" aria-hidden="true">
                <span className="num">{s.num}</span>
                <h3 className="svc-title">{s.title}</h3>
                <p className="svc-desc">{s.text}</p>
                <a className="learn" href="#contact" tabIndex={-1}>
                  Learn more
                  <ArrowCircle />
                </a>
              </div>
              <canvas
                className="icon"
                aria-hidden="true"
                style={{
                  backgroundImage: `url("${ICON_POSTER}")`,
                  backgroundSize: '369.2% auto',
                  backgroundPosition: `${POSTER_X[i]}% 49.85%`,
                }}
              />
            </article>
          ))}
        </div>
      </section>
    </div>
  )
}
