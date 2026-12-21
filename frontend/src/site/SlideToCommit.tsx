import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'

// "Slide to register": drag the handle all the way to the right to confirm.
// A slide is harder to do by accident than a click, which suits an action that
// writes to the blockchain for good.
//
// Keyboard users press Enter or Space on the handle instead of sliding.

interface SlideToCommitProps {
  label: string
  busyLabel: string
  disabled?: boolean
  busy?: boolean
  onCommit: () => void
}

const DONE_AT = 0.9 // how far (0 to 1) you must slide for it to count

export default function SlideToCommit({ label, busyLabel, disabled, busy, onCommit }: SlideToCommitProps) {
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<{ startX: number; room: number } | null>(null)
  const [p, setP] = useState(0) // how far the handle is, from 0 (left) to 1 (right)
  const [dragging, setDragging] = useState(false)
  const locked = Boolean(disabled || busy)
  const shown = busy ? 1 : p

  function onPointerDown(e: PointerEvent<HTMLButtonElement>) {
    if (locked || !track.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const room = track.current.clientWidth - 60 // the space the handle can travel
    drag.current = { startX: e.clientX - p * room, room }
    setDragging(true)
  }

  function onPointerMove(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d) return
    setP(Math.min(1, Math.max(0, (e.clientX - d.startX) / d.room)))
  }

  function onPointerUp() {
    const d = drag.current
    drag.current = null
    setDragging(false)
    if (!d) return
    const done = p >= DONE_AT
    setP(0) // while "busy" the handle stays at the end; if refused it springs back
    if (done) onCommit()
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    if (!locked) onCommit()
  }

  return (
    <div
      ref={track}
      className={`slide${locked ? ' locked' : ''}${dragging ? ' dragging' : ''}${busy ? ' busy' : ''}`}
      style={{ '--p': shown } as CSSProperties}
    >
      <span className="slide-fill" aria-hidden="true" />
      <span className="slide-label">{busy ? busyLabel : label}</span>
      <button
        type="button"
        className="slide-handle"
        aria-label={`${label}. Slide to the right, or press Enter.`}
        disabled={disabled}
        aria-busy={busy}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onClick={e => e.preventDefault()}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12h13M13 6l6 6-6 6" />
        </svg>
      </button>
    </div>
  )
}
