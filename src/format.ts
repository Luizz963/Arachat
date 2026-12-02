import { locale, t } from './i18n'

export function formatTime(at: number) {
  const date = new Date(at)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  if (sameDay) {
    return date.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  }
  return date.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' })
}

export function formatClock(at: number) {
  return new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
}

/** Seconds as m:ss, for audio: 75 → "1:15". */
export function formatDuration(seconds: number) {
  const total = Math.max(0, Math.floor(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** "Ana Souza" → "AS", "Ana" → "AN". */
export function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase()
}

const AVATAR_COLORS = ['#2e8bff', '#53bdeb', '#df9d3a', '#c486ea', '#8b6cff', '#ef5d6a', '#6aa3f9']

/** The same id always gets the same avatar color. */
export function colorFor(id: string) {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]!
}

function startOfDay(at: number) {
  const day = new Date(at)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

/** The same value for every moment of one calendar day (local time). */
export function dayKey(at: number) {
  return startOfDay(at)
}

/** The date pill above a day's messages: "Hoje", "Ontem", the weekday for this week, else the date. */
export function dayLabel(at: number, now = Date.now()) {
  // Rounded, so a daylight-saving day (23 or 25 hours) still counts as one day.
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000)
  if (days === 0) return t('Hoje')
  if (days === 1) return t('Ontem')
  if (days > 1 && days < 7) {
    const weekday = new Date(at).toLocaleDateString(locale(), { weekday: 'long' })
    return weekday.charAt(0).toUpperCase() + weekday.slice(1)
  }
  return new Date(at).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric' })
}

/** Light colors for names on dark bubbles, one per person in group chats (WhatsApp and Telegram do this too). */
const NAME_COLORS = ['#ff8fab', '#ffb86b', '#f5d76e', '#7ee0a1', '#6fd1ff', '#a9a4ff', '#ff9de6', '#5fe0d1', '#ffa07a', '#b8e986']

/** The same person always gets the same name color. */
export function nameColorFor(id: string) {
  let hash = 7
  for (const char of id) hash = (hash * 33 + char.charCodeAt(0)) >>> 0
  return NAME_COLORS[hash % NAME_COLORS.length]!
}
