// Entrance animations. The numbers are the reference's measured per-frame
// steps, turned into running sums so they can be used as linear keyframes.

// Section titles slide in from the left: 491 design-pixels in 17 steps.
const SLIDE_STEPS = [13, 63, 69, 66, 57, 47, 40, 32, 26, 22, 17, 13, 10, 7, 5, 3, 1]
// Cards rise from below: 448 design-pixels in 15 steps.
const RISE_STEPS = [87, 71, 61, 51, 42, 34, 28, 21, 17, 13, 9, 6, 5, 2, 1]

function runningSums(steps: number[]) {
  const sums = [0]
  for (const s of steps) sums.push(sums[sums.length - 1] + s)
  return sums
}

const SLIDE_SUMS = runningSums(SLIDE_STEPS) // 18 points, ends at 491
const RISE_SUMS = runningSums(RISE_STEPS) // 16 points, ends at 448

export function slideKeyframes(u: number): Keyframe[] {
  const last = SLIDE_SUMS.length - 1
  return SLIDE_SUMS.map((sum, i) => ({
    transform: `translateX(${-(491 - sum) * u}px)`,
    offset: i / last,
  }))
}

export function riseKeyframes(u: number, scale = 1): Keyframe[] {
  const last = RISE_SUMS.length - 1
  return RISE_SUMS.map((sum, i) => ({
    transform: `translateY(${(448 - sum) * u * scale}px)`,
    offset: i / last,
  }))
}

const fade: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }]

// Title block slides in, then its paragraph and link fade in after it.
export function playHead(head: Element, text: Element, link: Element, u: number, delay = 0) {
  head.classList.add('in')
  head.animate(slideKeyframes(u), { duration: 530, delay, fill: 'backwards', easing: 'linear' })
  text.animate(fade, { duration: 650, delay: delay + 330, fill: 'both', easing: 'linear' })
  link.animate(fade, { duration: 650, delay: delay + 450, fill: 'both', easing: 'linear' })
}

export function playCard(card: Element, u: number, delay = 0, scale = 1) {
  card.classList.add('in')
  card.animate(riseKeyframes(u, scale), { duration: 550, delay, fill: 'backwards', easing: 'linear' })
}
