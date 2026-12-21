import { useState } from 'react'
import { useToast } from './Toast'

// A small icon button that copies the full value to the clipboard.
export default function Copy({ value, label }: { value: string; label: string }) {
  const toast = useToast()
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className="copy"
      aria-label={done ? 'Copied' : `Copy ${label}`}
      title={done ? 'Copied' : 'Copy full value'}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
        } catch {
          // fallback for browsers that block the clipboard API
          const box = document.createElement('textarea')
          box.value = value
          document.body.appendChild(box)
          box.select()
          document.execCommand('copy')
          box.remove()
        }
        setDone(true)
        toast(`${label} copied to clipboard`)
        setTimeout(() => setDone(false), 1500)
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {done ? (
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        ) : (
          <>
            <rect x="8.5" y="8.5" width="11" height="11" rx="1.5" />
            <path d="M15.5 8.5v-2a1.5 1.5 0 0 0-1.5-1.5H6.5A1.5 1.5 0 0 0 5 6.5V14a1.5 1.5 0 0 0 1.5 1.5h2" />
          </>
        )}
      </svg>
    </button>
  )
}
