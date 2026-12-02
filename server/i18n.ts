// The server's languages. Portuguese is the source: every text is written in Portuguese in the
// code, and `t()` swaps it for its English version (server/i18n-en.ts) when the app is in English.
// This is how gettext works too: the original text is the key, so the code stays readable.
//
// The language lives in one variable because the server serves one person for now. With real
// accounts, each connection will carry its own language. No Node-only code here: the online demo
// runs this in the browser too.
import { EN } from './i18n-en.ts'

export const LANGS = ['pt', 'en'] as const
export type Lang = (typeof LANGS)[number]

export function isLang(value: unknown): value is Lang {
  return value === 'pt' || value === 'en'
}

/** Puts values into a text: fill('Oi, {name}', { name: 'Ana' }) → "Oi, Ana". Unknown names stay as they are. */
export function fill(text: string, vars?: Record<string, string | number>) {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole))
}

let current: Lang = 'pt'

export function serverLanguage() {
  return current
}

export function setServerLanguage(next: Lang) {
  current = next
}

/** A server text in the current language. `text` is the Portuguese original. */
export function t(text: string, vars?: Record<string, string | number>) {
  return fill(current === 'en' ? (EN[text] ?? text) : text, vars)
}

/** For invented content written in both languages (the demo chats): picks the current one. */
export function pick<T>(pt: T, en: T): T {
  return current === 'en' ? en : pt
}
