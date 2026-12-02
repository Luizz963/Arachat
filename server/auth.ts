// Sign-in with a phone number and a 6-digit code, like WhatsApp.
//
// There is no SMS service yet, so the code is handed back to the app to show on screen (and the
// real server prints it in its terminal). When SMS arrives, `requestCode` sends it instead and
// stops returning it. No Node-only code here: the online demo runs this in the browser too.
import { t } from './i18n.ts'
import { normalizePhone } from './phone.ts'

const CODE_TTL_MS = 10 * 60_000
const MAX_TRIES = 5

type Pending = { code: string; expires: number; tries: number }
const pending = new Map<string, Pending>()

function sixDigits() {
  const [value] = crypto.getRandomValues(new Uint32Array(1))
  return String(value! % 1_000_000).padStart(6, '0')
}

/** Starts a sign-in: makes a new code for this number (a new request replaces the old code). */
export function requestCode(country: string, phone: string, now = Date.now()) {
  const full = normalizePhone(country, phone)
  const code = sixDigits()
  pending.set(full, { code, expires: now + CODE_TTL_MS, tries: 0 })
  return { phone: full, code }
}

/** Checks the code. Each number gets a few tries, then has to ask for a new code. */
export function verifyCode(phone: string, code: string, now = Date.now()) {
  const entry = pending.get(phone)
  if (!entry) throw new Error(t('Peça um código novo'))
  if (now > entry.expires) {
    pending.delete(phone)
    throw new Error(t('O código venceu. Peça um novo'))
  }
  if (code.replace(/\D/g, '') !== entry.code) {
    entry.tries += 1
    if (entry.tries >= MAX_TRIES) {
      pending.delete(phone)
      throw new Error(t('Muitas tentativas. Peça um código novo'))
    }
    throw new Error(t('Código errado. Confira e tente de novo'))
  }
  pending.delete(phone)
  return { phone }
}
