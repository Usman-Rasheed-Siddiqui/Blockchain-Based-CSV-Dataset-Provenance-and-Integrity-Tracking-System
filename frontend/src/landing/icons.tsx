import type { ReactNode } from 'react'

// Small SVG pieces used by the landing page.

// Arrow inside a circle (used for every "Contact Us" / "Learn more" link).
// The circle is a plain element, the arrow is drawn at 52% of it.
export function ArrowCircle({ className = '' }: { className?: string }) {
  return (
    <span className={`arrow-circle ${className}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12h13M13 6l6 6-6 6" />
      </svg>
    </span>
  )
}

export function Chevron() {
  return (
    <svg className="chev" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 3.5l3 3 3-3" />
    </svg>
  )
}

// The logo mark: a rounded square holding a 4-point star.
export function LogoMark() {
  return (
    <span className="logo-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 1.5c.6 5.6 4.9 9.9 10.5 10.5-5.6.6-9.9 4.9-10.5 10.5C11.4 16.9 7.1 12.6 1.5 12 7.1 11.4 11.4 7.1 12 1.5z" />
      </svg>
    </span>
  )
}

// Three stacked isometric slabs (butter, indigo, lilac) used inside the headline.
export function LayersIcon() {
  const slab = (dy: number, id: string, g1: string, g2: string, side: string) => (
    <g>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={g1} />
          <stop offset="1" stopColor={g2} />
        </linearGradient>
      </defs>
      <polygon
        points={`2,${58 + dy} 37.5,${72 + dy} 73,${58 + dy} 73,${63 + dy} 37.5,${77 + dy} 2,${63 + dy}`}
        fill={side}
      />
      <polygon
        points={`37.5,${44 + dy} 73,${58 + dy} 37.5,${72 + dy} 2,${58 + dy}`}
        fill={`url(#${id})`}
      />
    </g>
  )
  return (
    <svg className="layers-icon" viewBox="0 0 75 80" aria-hidden="true">
      {slab(0, 'ly-b', '#fbf3b8', '#efdc84', '#e2cd6c')}
      {slab(-16, 'ly-m', '#8c87ec', '#6b66d4', '#5b56c2')}
      {slab(-36, 'ly-t', '#c4c1fb', '#9e99f0', '#8a85e6')}
    </svg>
  )
}

// Five generic marks for the "Built with" marquee (shapes only, not real logos).
const C = '#eceaf4'
export const PARTNER_MARKS: Record<string, ReactNode> = {
  bolts: (
    <svg viewBox="0 0 44 44" aria-hidden="true">
      <path d="M16 4 6 24h7l-3 16 14-22h-7z" fill={C} />
      <path d="M16 4 6 24h7l-3 16 14-22h-7z" fill={C} opacity=".75" transform="translate(14 0)" />
    </svg>
  ),
  arcs: (
    <svg viewBox="0 0 44 44" fill="none" stroke={C} strokeWidth="4.5" strokeLinecap="round" aria-hidden="true">
      <path d="M38 22A16 16 0 1 1 22 6" />
      <path d="M30 22A8 8 0 1 1 22 14" />
    </svg>
  ),
  clover: (
    <svg viewBox="0 0 44 44" fill={C} aria-hidden="true">
      <circle cx="22" cy="11" r="8" />
      <circle cx="33" cy="22" r="8" />
      <circle cx="22" cy="33" r="8" />
      <circle cx="11" cy="22" r="8" />
      <rect x="17" y="17" width="10" height="10" />
    </svg>
  ),
  peak: (
    <svg viewBox="0 0 44 44" aria-hidden="true">
      <path d="M22 4 40 40H4z" fill={C} />
      <path d="M22 20 29 34H15z" fill="#100c20" opacity=".7" />
    </svg>
  ),
  hex: (
    <svg viewBox="0 0 44 44" aria-hidden="true">
      <polygon points="22,5 36.7,13.5 36.7,30.5 22,39 7.3,30.5 7.3,13.5" fill="none" stroke={C} strokeWidth="5" strokeLinejoin="round" />
      <circle cx="22" cy="22" r="5" fill={C} />
    </svg>
  ),
}
