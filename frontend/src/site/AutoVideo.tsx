import { useEffect, useRef } from 'react'

// A silent looping video that keeps trying to play (browsers sometimes
// block autoplay until the first click or touch).

interface AutoVideoProps {
  sources: string[]
  className?: string
}

export default function AutoVideo({ sources, className }: AutoVideoProps) {
  const ref = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const v = ref.current
    if (!v) return

    // People who ask for less motion get a still frame.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      v.pause()
      return
    }

    const play = () => {
      v.muted = true
      v.play().catch(() => {})
    }
    play()
    const timer = setInterval(() => {
      if (v.paused) play()
    }, 1000)
    document.addEventListener('click', play, { once: true })
    document.addEventListener('touchstart', play, { once: true })

    return () => {
      clearInterval(timer)
      document.removeEventListener('click', play)
      document.removeEventListener('touchstart', play)
    }
  }, [])

  return (
    <video ref={ref} className={className} autoPlay muted loop playsInline preload="auto" aria-hidden="true">
      {sources.map(src => (
        <source key={src} src={src} type="video/mp4" />
      ))}
    </video>
  )
}
