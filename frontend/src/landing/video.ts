// Seamless video loops and the live WebGL service icons.
//
// Both clips use the same still as first and last frame, so frame 100 equals
// frame 0. Two <video> elements play the same file; near the end the idle one
// starts from 0 and is cross-faded in, so the seam never shows.

const E = 4.0 // loop point in seconds (frame 100)
const X = 0.2 // cross-fade length in seconds
const RATE = 1.04 // playback speed

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

export class LoopPair {
  a: HTMLVideoElement
  b: HTMLVideoElement
  active: HTMLVideoElement
  idle: HTMLVideoElement
  fading = false
  w = 0 // 0..1, how much of the idle video is blended in

  constructor(a: HTMLVideoElement, b: HTMLVideoElement) {
    this.a = a
    this.b = b
    this.active = a
    this.idle = b
    for (const v of [a, b]) {
      v.muted = true
      v.playsInline = true
      v.loop = false
      v.preload = 'auto'
      v.defaultPlaybackRate = RATE
      v.addEventListener('loadedmetadata', () => {
        v.playbackRate = RATE
      })
    }
  }

  start() {
    this.a.currentTime = 0
    this.b.currentTime = 0
    this.a.playbackRate = RATE
    void this.a.play().catch(() => {})
  }

  // Called on every animation frame.
  tick() {
    const A = this.active
    const B = this.idle

    if (!this.fading) {
      if (A.paused && !A.ended) void A.play().catch(() => {})
      if (A.currentTime >= E || A.ended) {
        B.currentTime = 0
        B.playbackRate = RATE
        void B.play().catch(() => {})
        this.fading = true
      }
    }

    if (this.fading) {
      this.w = clamp01(B.currentTime / X)
      if (B.currentTime >= X || A.ended) {
        A.pause()
        A.currentTime = 0
        this.active = B
        this.idle = A
        this.fading = false
        this.w = 0
      }
    }
  }

  // Jump to an exact moment (media seconds). Used for reduced motion and recordings.
  seekPhase(p: number) {
    this.a.pause()
    this.b.pause()
    this.fading = false
    const ph = p % E
    const pass = Math.floor(p / E)
    this.active = this.a
    this.idle = this.b
    if (pass >= 1 && ph < X) {
      this.a.currentTime = E + ph
      this.b.currentTime = ph
      this.w = ph / X
    } else {
      this.a.currentTime = ph
      this.w = 0
    }
  }

  dispose() {
    this.a.pause()
    this.b.pause()
  }
}

// Show the pair as a stack: active on the bottom, idle fading in on top.
export function applyHeroLook(pair: LoopPair) {
  pair.active.style.opacity = '1'
  pair.active.style.zIndex = '1'
  pair.idle.style.zIndex = '2'
  pair.idle.style.opacity = String(pair.w)
}

// ---------------------------------------------------------------------
// Live icons: each card has a canvas that draws the same video through a
// small shader which cuts out the dark background colour.
// ---------------------------------------------------------------------

const VERT = `
attribute vec2 p;
varying vec2 uv;
void main() {
  uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}`

const FRAG = `
precision mediump float;
varying vec2 uv;
uniform sampler2D tA;
uniform sampler2D tB;
uniform vec4 crop;
uniform float w;
void main() {
  vec2 t = crop.xy + uv * crop.zw;
  vec3 c = mix(texture2D(tA, t).rgb, texture2D(tB, t).rgb, w);
  vec3 bg = vec3(0.059, 0.045, 0.118);
  float a = smoothstep(0.03, 0.15, distance(c, bg));
  vec3 f = clamp((c - bg * (1.0 - a)) / max(a, 0.0001), 0.0, 1.0);
  gl_FragColor = vec4(f * a, a);
}`

interface IconItem {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  prog: WebGLProgram
  texA: WebGLTexture
  texB: WebGLTexture
  crop: [number, number, number, number]
  srcA: HTMLVideoElement | null
  timeA: number
  srcB: HTMLVideoElement | null
  timeB: number
  drawn: boolean
}

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!
  gl.shaderSource(s, src)
  gl.compileShader(s)
  return s
}

function makeTexture(gl: WebGLRenderingContext) {
  const t = gl.createTexture()!
  gl.bindTexture(gl.TEXTURE_2D, t)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  return t
}

export class IconGL {
  items: IconItem[] = []
  pair: LoopPair

  constructor(canvases: HTMLCanvasElement[], cropXs: number[], pair: LoopPair) {
    this.pair = pair
    canvases.forEach((canvas, i) => {
      const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false })
      if (!gl) return
      const prog = gl.createProgram()!
      gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT))
      gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG))
      gl.linkProgram(prog)
      gl.useProgram(prog)

      const buf = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buf)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
      const loc = gl.getAttribLocation(prog, 'p')
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)

      gl.activeTexture(gl.TEXTURE0)
      const texA = makeTexture(gl)
      gl.activeTexture(gl.TEXTURE1)
      const texB = makeTexture(gl)
      gl.uniform1i(gl.getUniformLocation(prog, 'tA'), 0)
      gl.uniform1i(gl.getUniformLocation(prog, 'tB'), 1)
      gl.uniform4f(gl.getUniformLocation(prog, 'crop'), cropXs[i] / 1920, 282 / 1080, 520 / 1920, 520 / 1080)

      this.items.push({
        canvas,
        gl,
        prog,
        texA,
        texB,
        crop: [cropXs[i] / 1920, 282 / 1080, 520 / 1920, 520 / 1080],
        srcA: null,
        timeA: -1,
        srcB: null,
        timeB: -1,
        drawn: false,
      })
    })
  }

  // Draw every icon that is on screen (or all of them when force is true).
  draw(force = false) {
    const { active, idle, w } = this.pair
    if (active.readyState < 2) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)

    for (const it of this.items) {
      const r = it.canvas.getBoundingClientRect()
      if (!force && (r.bottom < -50 || r.top > window.innerHeight + 50)) continue

      const cw = Math.round(it.canvas.clientWidth * dpr)
      if (cw < 2) continue
      if (it.canvas.width !== cw || it.canvas.height !== cw) {
        it.canvas.width = cw
        it.canvas.height = cw
      }

      const gl = it.gl
      gl.useProgram(it.prog)
      gl.viewport(0, 0, cw, cw)

      // texture 0: the active video
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, it.texA)
      if (it.srcA !== active || it.timeA !== active.currentTime) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, active)
        it.srcA = active
        it.timeA = active.currentTime
      }

      // texture 1: the idle video while cross-fading, otherwise the same frame
      gl.activeTexture(gl.TEXTURE1)
      if (w > 0 && idle.readyState >= 2) {
        gl.bindTexture(gl.TEXTURE_2D, it.texB)
        if (it.srcB !== idle || it.timeB !== idle.currentTime) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, idle)
          it.srcB = idle
          it.timeB = idle.currentTime
        }
        gl.uniform1f(gl.getUniformLocation(it.prog, 'w'), w)
      } else {
        gl.bindTexture(gl.TEXTURE_2D, it.texA)
        gl.uniform1f(gl.getUniformLocation(it.prog, 'w'), 0)
      }

      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

      if (!it.drawn) {
        it.drawn = true
        it.canvas.classList.add('live')
      }
    }
  }

  dispose() {
    // The canvas keeps its WebGL context (React may reuse it), so we only
    // forget our references here.
    this.items = []
  }
}
