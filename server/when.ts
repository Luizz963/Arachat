// "amanhã às 8h", "daqui a 2 horas", "tomorrow at 8am"...: when a scheduled message goes out.
// Nothing here needs Node: the server, the app's Assistant rules and the online demo all use it.
import type { Lang } from './i18n.ts'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
/** A message can be scheduled up to 30 days ahead. */
export const MAX_AHEAD = 30 * DAY

/** Lowercase, no accents, and the same length as the input, so positions still match it. */
function fold(text: string) {
  return [...text].map((ch) => ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().slice(0, ch.length)).join('')
}

/** Quoted parts are the message itself ("manda 'te vejo amanhã às 8'"), not when to send it. */
function hideQuotes(text: string) {
  return text.replace(/“[^”]*”|"[^"]*"|'[^']*'/g, (quoted) => ' '.repeat(quoted.length))
}

const WEEKDAYS: Record<string, number> = {
  domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6,
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
}

const NUMBER_WORDS: Record<string, number> = { um: 1, uma: 1, a: 1, an: 1, meia: 0.5, 'half an': 0.5, 'half a': 0.5 }

type Span = { start: number; end: number }
export type FoundWhen = { at: number; spans: Span[] }

const RELATIVE = [
  /\bdaqui a (\d+|uma|um|meia) ?(minutos?|min|horas?|h)\b/,
  /\bem (\d+) ?(minutos?|min|horas?)\b/,
  /\bin (\d+|an|a|half an|half a) ?(minutes?|mins?|hours?|hrs?|h)\b/,
]
const DAYS = [
  /\b(depois de amanha|day after tomorrow|amanha|tomorrow|hoje a noite|hoje|today|tonight)\b/,
  /\b(?:(?:na|no|nesta|neste|proxima|proximo|on|next|this) )?(segunda|terca|quarta|quinta|sexta|sabado|domingo|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:-feira| feira)?\b/,
]
// Each gives hour, minutes, and a part of the day (am/pm, "da tarde").
const TIMES = [
  /\b(?:as|pelas?|at|around) (\d{1,2})(?:[:h](\d{2}))? ?(?:h\b|horas?\b)?(?: ?(am|pm|a\.m\.|p\.m\.)| (?:da|de) (manha|tarde|noite))?/,
  /\b(\d{1,2})(?:[:h](\d{2})|h)(?: (?:da|de) (manha|tarde|noite))?/,
  /\b(\d{1,2})(?::(\d{2}))? ?(am|pm)\b/,
  /\b(?:ao |a |at )?(meio[- ]dia|meia[- ]noite|noon|midnight)\b/,
]
/** "amanhã de manhã", "tomorrow evening": a part of the day when there's no time. */
const PART_OF_DAY = /\b(?:de|da|a|in the) (manha|tarde|noite|morning|afternoon|evening)\b|\b(morning|afternoon|evening)\b/
const PART_HOURS: Record<string, number> = { manha: 9, morning: 9, tarde: 15, afternoon: 15, noite: 20, evening: 20 }

function firstMatch(text: string, patterns: RegExp[]) {
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match) return match
  }
  return null
}

/**
 * Finds when to send in a request. Returns the time (ms) and where the words are, so the rest of
 * the request can be read without them. Null when there is no time, or it doesn't make sense
 * (25h, 30 days ahead...). A day without a time means 9:00 ("tonight": 20:00).
 */
export function findWhen(input: string, now = new Date()): FoundWhen | null {
  const text = hideQuotes(fold(input))
  const relative = firstMatch(text, RELATIVE)
  if (relative) {
    const amount = /^\d+$/.test(relative[1]!) ? Number(relative[1]) : (NUMBER_WORDS[relative[1]!] ?? 1)
    const unit = /^h|^hora|^hour|^hr/.test(relative[2]!) ? HOUR : MIN
    const at = now.getTime() + amount * unit
    if (amount <= 0 || at - now.getTime() > MAX_AHEAD) return null
    return { at, spans: [{ start: relative.index, end: relative.index + relative[0].length }] }
  }

  const day = firstMatch(text, DAYS)
  const time = firstMatch(text, TIMES)
  if (!day && !time) return null
  const part = day && !time ? PART_OF_DAY.exec(text) : null

  let hour = 9
  let minute = 0
  if (day?.[1] === 'tonight' || day?.[1] === 'hoje a noite') hour = 20
  if (part) hour = PART_HOURS[part[1] || part[2] || ''] ?? hour
  let pmGuess = false
  if (time) {
    const word = time[1]!
    if (/meio|noon/.test(word)) hour = 12
    else if (/meia|midnight/.test(word)) hour = 0
    else {
      hour = Number(word)
      minute = Number(time[2] || 0)
      const part = (time[3] || time[4] || '').replace(/\./g, '')
      if (hour > 23 || minute > 59) return null
      if ((part === 'pm' || part === 'tarde' || part === 'noite') && hour < 12) hour += 12
      if (part === 'am' && hour === 12) hour = 0
      // "às 3" with no day part: if 3:00 already passed today, 15:00 is the likely meaning.
      pmGuess = !part && hour >= 1 && hour <= 11
    }
  }

  const date = new Date(now)
  date.setSeconds(0, 0)
  date.setHours(hour, minute)
  const name = day?.[2] ?? day?.[1] ?? ''
  if (name in WEEKDAYS) {
    let ahead = (WEEKDAYS[name]! - date.getDay() + 7) % 7
    if (ahead === 0 && date.getTime() <= now.getTime()) ahead = 7
    date.setDate(date.getDate() + ahead)
  } else if (/depois de amanha|day after/.test(name)) {
    date.setDate(date.getDate() + 2)
  } else if (/amanha|tomorrow/.test(name)) {
    date.setDate(date.getDate() + 1)
  } else if (!name && date.getTime() <= now.getTime()) {
    // Only a time: today if it's still ahead, else 12 hours later or tomorrow.
    if (pmGuess && date.getTime() + 12 * HOUR > now.getTime()) date.setHours(hour + 12)
    else date.setDate(date.getDate() + 1)
  }
  const at = date.getTime()
  if (at <= now.getTime() || at - now.getTime() > MAX_AHEAD) return null
  const spans = [day, time, part].filter((match): match is RegExpExecArray => Boolean(match)).map((match) => ({ start: match.index, end: match.index + match[0].length }))
  return { at, spans }
}

/** The request without the time words (and the "às"/"at" or comma left around them). */
export function withoutWhen(input: string, found: FoundWhen) {
  let text = input
  for (const span of [...found.spans].sort((a, b) => b.start - a.start)) {
    text = `${text.slice(0, span.start)} ${text.slice(span.end)}`
  }
  return text
    .replace(/\s+([,.!?:])/g, '$1')
    .replace(/(^|\s)(?:de|para|pra|on|for)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,]+|[\s,]+$/g, '')
}

/** "2026-12-04 08:00" in local time (what the agent gets and gives back). */
export function localStamp(date: Date) {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`
}

/** Reads "2026-12-04 08:00" or "2026-12-04T08:00" as local time. */
export function parseStamp(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/.exec(value.trim())
  if (!match) return null
  const [, y, mo, d, h, mi] = match.map(Number) as number[]
  const date = new Date(y!, mo! - 1, d!, h!, mi!)
  if (date.getMonth() !== mo! - 1 || h! > 23 || mi! > 59) return null
  return date.getTime()
}

/** "hoje às 18:00", "amanhã às 08:00", "sexta às 09:00", "12/12 às 10:00" (or in English). */
export function describeWhen(at: number, lang: Lang, now = new Date()) {
  const date = new Date(at)
  const locale = lang === 'en' ? 'en-US' : 'pt-BR'
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: lang === 'en' }).format(date)
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const days = Math.floor((at - start.getTime()) / DAY)
  const en = lang === 'en'
  if (days === 0) return en ? `today at ${time}` : `hoje às ${time}`
  if (days === 1) return en ? `tomorrow at ${time}` : `amanhã às ${time}`
  if (days > 1 && days < 7) {
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date).replace(/-feira$/, '')
    return en ? `${weekday} at ${time}` : `${weekday} às ${time}`
  }
  const dayMonth = new Intl.DateTimeFormat(locale, { day: '2-digit', month: en ? 'short' : '2-digit' }).format(date)
  return en ? `${dayMonth} at ${time}` : `${dayMonth} às ${time}`
}
