import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { t } from './i18n'

/**
 * The Arachat spider ("Fofa") and her animations: blinking, eyes that follow the mouse, a hop,
 * moving legs, a spin, hearts, hanging from a web thread, and the web that draws itself while
 * loading. Everything stays still when the person turns on "reduce motion".
 */

export function stillMotion() {
  return typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function play(el: Element | null | undefined, frames: Keyframe[], options: KeyframeAnimationOptions) {
  if (!el || stillMotion() || typeof el.animate !== 'function') return null
  return el.animate(frames, options)
}

/** Shakes a field sideways, like a wrong PIN or a wrong SMS code. */
export function shake(el: Element | null | undefined) {
  play(
    el,
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-9px)' },
      { transform: 'translateX(8px)' },
      { transform: 'translateX(-6px)' },
      { transform: 'translateX(4px)' },
      { transform: 'translateX(0)' },
    ],
    { duration: 420, easing: 'ease-in-out' },
  )
}

const LEGS_LEFT = ['M42 62 Q26 44 14 56', 'M40 72 Q22 64 12 78', 'M42 82 Q24 86 18 100', 'M46 92 Q36 104 32 116']
const LEGS_RIGHT = ['M86 62 Q102 44 114 56', 'M88 72 Q106 64 116 78', 'M86 82 Q104 86 110 100', 'M82 92 Q92 104 96 116']

// One pointer listener moves the eyes of every spider on screen that looks at the mouse.
const lookers = new Set<SVGSVGElement>()
let pointer: { x: number; y: number } | null = null
let frame = 0
function onPointerMove(event: PointerEvent) {
  pointer = { x: event.clientX, y: event.clientY }
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    if (!pointer) return
    for (const svg of lookers) {
      const box = svg.getBoundingClientRect()
      const dx = pointer.x - (box.left + box.width / 2)
      const dy = pointer.y - (box.top + box.height * 0.52)
      const distance = Math.hypot(dx, dy) || 1
      const reach = Math.min(distance / 120, 1) * 3.6
      svg.querySelector('.pupils')?.setAttribute('transform', `translate(${((dx / distance) * reach).toFixed(2)} ${((dy / distance) * reach).toFixed(2)})`)
    }
  })
}
function watch(svg: SVGSVGElement) {
  if (lookers.size === 0) window.addEventListener('pointermove', onPointerMove)
  lookers.add(svg)
  return () => {
    lookers.delete(svg)
    if (lookers.size === 0) window.removeEventListener('pointermove', onPointerMove)
  }
}

const HEART = 'M12 21 C5 15.5 2 12 2 8.5 C2 5.5 4.5 3.5 7 3.5 C9 3.5 11 4.8 12 6.5 C13 4.8 15 3.5 17 3.5 C19.5 3.5 22 5.5 22 8.5 C22 12 19 15.5 12 21Z'

export type SpiderHandle = {
  hop: (height?: number) => void
  wiggle: (ms?: number) => void
  blink: () => void
  spin: () => void
  hearts: () => void
}

type SpiderProps = {
  size?: number
  /** "tile" is the app icon (rounded square), "round" is a circle like an avatar. */
  shape?: 'tile' | 'round'
  /** The eyes follow the mouse. */
  look?: boolean
  /** The legs tap as if she were typing. */
  typing?: boolean
  label?: string
  ref?: Ref<SpiderHandle>
}

export function Spider({ size = 40, shape = 'round', look = false, typing = false, label, ref }: SpiderProps) {
  const wrap = useRef<HTMLSpanElement>(null)
  const svg = useRef<SVGSVGElement>(null)

  const part = (name: string) => svg.current?.querySelector(name)
  const handle: SpiderHandle = {
    hop(height = 22) {
      play(
        wrap.current,
        [
          { transform: 'translateY(0) scale(1, 1)' },
          { transform: 'translateY(0) scale(1.1, 0.88)', offset: 0.14 },
          { transform: `translateY(-${height}px) scale(0.94, 1.08)`, offset: 0.45 },
          { transform: 'translateY(0) scale(1.06, 0.94)', offset: 0.78 },
          { transform: 'translateY(0) scale(1, 1)' },
        ],
        { duration: 620, easing: 'ease-out' },
      )
    },
    wiggle(ms = 620) {
      const swing = (sign: number) => [0, -13, 10, -6, 0].map((deg) => ({ transform: `rotate(${deg * sign}deg)` }))
      play(part('.legs-l'), swing(1), { duration: ms, easing: 'ease-in-out' })
      play(part('.legs-r'), swing(-1), { duration: ms, easing: 'ease-in-out' })
    },
    blink() {
      play(part('.eyes'), [{ transform: 'scaleY(1)' }, { transform: 'scaleY(0.1)' }, { transform: 'scaleY(1)' }], { duration: 180 })
    },
    spin() {
      play(part('.spin'), [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 720, easing: 'cubic-bezier(.5,0,.3,1)' })
    },
    hearts() {
      const host = wrap.current
      if (!host || stillMotion()) return
      for (let index = 0; index < 6; index += 1) {
        const heart = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        heart.setAttribute('viewBox', '0 0 24 24')
        heart.setAttribute('class', 'spider-heart')
        heart.innerHTML = `<path d="${HEART}" fill="#7db8ff"/>`
        host.appendChild(heart)
        const dx = (Math.random() * 2 - 1) * 70
        const dy = -40 - Math.random() * 50
        const scale = 0.7 + Math.random() * 0.6
        const flight = heart.animate(
          [
            { transform: 'translate(0, 0) scale(0.3)', opacity: 0 },
            { transform: `translate(${dx * 0.4}px, ${dy * 0.4}px) scale(${scale})`, opacity: 1, offset: 0.3 },
            { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0 },
          ],
          { duration: 900 + Math.random() * 300, delay: index * 50, easing: 'ease-out', fill: 'both' },
        )
        flight.onfinish = () => heart.remove()
      }
    },
  }
  useImperativeHandle(ref, () => handle)

  // Blink by herself every few seconds.
  useEffect(() => {
    if (stillMotion()) return
    let timer = 0
    const next = () => {
      timer = window.setTimeout(() => {
        handle.blink()
        next()
      }, 2500 + Math.random() * 3500)
    }
    next()
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!look || !svg.current) return
    return watch(svg.current)
  }, [look])

  return (
    <span ref={wrap} className={`spider ${typing ? 'is-typing' : ''}`} style={{ width: size, height: size }}>
      <svg ref={svg} width={size} height={size} viewBox="0 0 128 128" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        {shape === 'tile' ? <rect width="128" height="128" rx="30" fill="#2e8bff" /> : <circle cx="64" cy="64" r="64" fill="#2e8bff" />}
        <g className="spin">
          <g className="legs-l" fill="none" stroke="#0a0b0e" strokeWidth="6" strokeLinecap="round">
            {LEGS_LEFT.map((d) => <path key={d} d={d} />)}
          </g>
          <g className="legs-r" fill="none" stroke="#0a0b0e" strokeWidth="6" strokeLinecap="round">
            {LEGS_RIGHT.map((d) => <path key={d} d={d} />)}
          </g>
          <circle cx="64" cy="74" r="30" fill="#0a0b0e" />
          <g className="eyes">
            <circle cx="53" cy="66" r="9" fill="#eef1f6" />
            <circle cx="75" cy="66" r="9" fill="#eef1f6" />
            <g className="pupils" transform="translate(2 2)">
              <circle cx="53" cy="66" r="4.5" fill="#0a0b0e" />
              <circle cx="75" cy="66" r="4.5" fill="#0a0b0e" />
            </g>
          </g>
          <path d="M59 88 H69 L64 94 Z M64 95 L69 101 H59 Z" fill="#e0243a" />
        </g>
      </svg>
    </span>
  )
}

const WORDS = [t('Oi!'), t('Hehe!'), t('Cócegas!'), t('Tô aqui!'), t('De novo!')]

/**
 * A spider you can click. One click: she hops (or bounces on her thread) and says something.
 * Three quick clicks: she spins and gets dizzy.
 */
function usePet(onBounce: () => void) {
  const spider = useRef<SpiderHandle>(null)
  const clicks = useRef<number[]>([])
  const [said, setSaid] = useState<{ text: string; at: number } | null>(null)
  useEffect(() => {
    if (!said) return
    const timer = window.setTimeout(() => setSaid(null), 1500)
    return () => window.clearTimeout(timer)
  }, [said])
  function pet() {
    const now = Date.now()
    clicks.current = [...clicks.current.filter((at) => now - at < 900), now]
    if (clicks.current.length >= 3) {
      clicks.current = []
      spider.current?.spin()
      spider.current?.wiggle(720)
      setSaid({ text: t('Fiquei tonta…'), at: now })
      return
    }
    onBounce()
    spider.current?.wiggle()
    window.setTimeout(() => spider.current?.blink(), 320)
    setSaid({ text: WORDS[Math.floor(Math.random() * WORDS.length)], at: now })
  }
  return { spider, said, pet }
}

function Speech({ said }: { said: { text: string; at: number } | null }) {
  return (
    <span className="spider-say" aria-live="polite">
      {said ? <span key={said.at}>{said.text}</span> : null}
    </span>
  )
}

/** The spider on the app lock and other screens: she hops when clicked. */
export function PetSpider({ size = 96, ref }: { size?: number; ref?: Ref<SpiderHandle> }) {
  const { spider, said, pet } = usePet(() => spider.current?.hop())
  useImperativeHandle(ref, () => ({
    hop: (height) => spider.current?.hop(height),
    wiggle: (ms) => spider.current?.wiggle(ms),
    blink: () => spider.current?.blink(),
    spin: () => spider.current?.spin(),
    hearts: () => spider.current?.hearts(),
  }))
  return (
    <span className="pet-spider">
      <Speech said={said} />
      <button type="button" className="spider-btn" aria-label={t('Aranha do Arachat. Clique para ela se mexer.')} onClick={pet}>
        <Spider ref={spider} size={size} shape="round" look />
      </button>
    </span>
  )
}

/** The welcome spider: she comes down a web thread, swings, and bounces like a yo-yo when clicked. */
export function HangingSpider({ size = 96 }: { size?: number }) {
  const thread = useRef<HTMLSpanElement>(null)
  const { spider, said, pet } = usePet(() => {
    play(
      thread.current,
      [{ height: '58px' }, { height: '92px', offset: 0.3 }, { height: '44px', offset: 0.6 }, { height: '68px', offset: 0.8 }, { height: '58px' }],
      { duration: 950, easing: 'ease-in-out' },
    )
  })
  useEffect(() => {
    play(thread.current, [{ height: '0px' }, { height: '74px', offset: 0.7 }, { height: '52px', offset: 0.86 }, { height: '58px' }], {
      duration: 1200,
      easing: 'ease-out',
    })
    const timer = window.setTimeout(() => spider.current?.wiggle(500), 1000)
    return () => window.clearTimeout(timer)
  }, [spider])
  return (
    <div className="hanging-spider" style={{ height: size + 100 }}>
      <div className="hang">
        <span ref={thread} className="hang-thread" />
        <button type="button" className="spider-btn" aria-label={t('Aranha do Arachat. Clique para ela quicar no fio.')} onClick={pet}>
          <Spider ref={spider} size={size} shape="round" look />
        </button>
        <Speech said={said} />
      </div>
    </div>
  )
}

// The web: 8 spokes, then 3 rings, drawn one after the other, then it fades and starts again.
const SPOKES = ['146 80', '126.7 126.7', '80 146', '33.3 126.7', '14 80', '33.3 33.3', '80 14', '126.7 33.3']
const RINGS: [string, number, number][] = [
  ['M100 80 L94.1 94.1 L80 100 L65.9 94.1 L60 80 L65.9 65.9 L80 60 L94.1 65.9 Z', 0.28, 0.45],
  ['M120 80 L108.3 108.3 L80 120 L51.7 108.3 L40 80 L51.7 51.7 L80 40 L108.3 51.7 Z', 0.42, 0.6],
  ['M140 80 L122.4 122.4 L80 140 L37.6 122.4 L20 80 L37.6 37.6 L80 20 L122.4 37.6 Z', 0.56, 0.76],
]
const WEB_MS = 3200

/** Shown instead of a spinning circle while something loads. */
export function WebLoader({ label, size = 96 }: { label: string; size?: number }) {
  const lines = useRef<SVGGElement>(null)
  useEffect(() => {
    const group = lines.current
    if (!group) return
    const running: (Animation | null)[] = []
    group.querySelectorAll<SVGPathElement>('path').forEach((path) => {
      const start = Number(path.dataset.start)
      const end = Number(path.dataset.end)
      running.push(
        play(
          path,
          [
            { strokeDashoffset: 1, offset: 0 },
            { strokeDashoffset: 1, offset: start },
            { strokeDashoffset: 0, offset: end },
            { strokeDashoffset: 0, offset: 1 },
          ],
          { duration: WEB_MS, iterations: Infinity, easing: 'ease-out' },
        ),
      )
    })
    running.push(
      play(group, [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.86 }, { opacity: 0, offset: 0.97 }, { opacity: 0, offset: 1 }], {
        duration: WEB_MS,
        iterations: Infinity,
      }),
    )
    return () => running.forEach((animation) => animation?.cancel())
  }, [])
  return (
    <div className="web-loader" role="status">
      <svg width={size} height={size} viewBox="0 0 160 160" aria-hidden="true">
        <g ref={lines}>
          {SPOKES.map((end) => (
            <path key={end} pathLength={1} data-start="0" data-end="0.3" d={`M80 80 L${end}`} />
          ))}
          {RINGS.map(([d, start, end]) => (
            <path key={d} pathLength={1} data-start={start} data-end={end} d={d} />
          ))}
        </g>
        <circle className="web-hub" cx="80" cy="80" r="5" />
      </svg>
      <span>{label}</span>
    </div>
  )
}

/** Plays a small "pop" when it appears, but only if `animate` was true when it first appeared. */
export function Pop({ animate, children }: { animate: boolean; children: ReactNode }) {
  const el = useRef<HTMLSpanElement>(null)
  const first = useRef(animate)
  useEffect(() => {
    if (!first.current) return
    play(el.current, [{ transform: 'scale(0)' }, { transform: 'scale(1.4)', offset: 0.6 }, { transform: 'scale(1)' }], { duration: 340, easing: 'ease-out' })
  }, [])
  return (
    <span ref={el} className="pop">
      {children}
    </span>
  )
}
