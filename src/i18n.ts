// The app's languages: Portuguese (the source) and English.
//
// Every text in the code is written in Portuguese and goes through `t()`, which returns the
// English version from src/i18n-en.ts when the app is in English. It's the gettext way: the
// original text is the key, so the components stay readable and a missing translation just
// shows the Portuguese text. tests/i18n.test.ts checks that every text has its English.
//
// The language is chosen once, when the page loads: the one saved on this browser, otherwise the
// browser's own language (Portuguese for pt-*, English for everything else). Switching reloads
// the page, so every screen, date and demo chat comes back in the new language.
import { fill, isLang, type Lang } from '../server/i18n.ts'
import { EN } from './i18n-en.ts'

export type { Lang }

const STORAGE_KEY = 'arachat-lang'

// The page, when there is one. Typed by hand: the tests type-check this file for Node, without the DOM.
const page = globalThis as { document?: { documentElement: { lang: string } }; location?: { reload(): void } }

function detect(): Lang {
  // Node (the tests) has a `navigator` too, but no page: stay with the source language there.
  if (!page.document) return 'pt'
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (isLang(saved)) return saved
  } catch {
    /* storage blocked: use the browser's language */
  }
  const first = (navigator.languages?.[0] || navigator.language || '').toLowerCase()
  return first.startsWith('pt') ? 'pt' : 'en'
}

let current: Lang = detect()

if (page.document) page.document.documentElement.lang = current === 'en' ? 'en' : 'pt-BR'

export function language() {
  return current
}

/** For dates and numbers: "pt-BR" or "en-US". */
export function locale() {
  return current === 'en' ? 'en-US' : 'pt-BR'
}

/** A text in the app's language. `text` is the Portuguese original; {name} parts are filled from `vars`. */
export function t(text: string, vars?: Record<string, string | number>) {
  return fill(current === 'en' ? (EN[text] ?? text) : text, vars)
}

/** Saves the choice on this browser and reloads the page in the new language. */
export function switchLanguage(next: Lang) {
  if (next === current) return
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    /* can't save: the reload still uses the browser's language */
  }
  page.location?.reload()
}

/** Tests only: run the app's code in another language without a page. */
export function setLanguageForTests(next: Lang) {
  current = next
}
