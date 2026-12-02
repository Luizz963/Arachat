// Phone numbers for sign-in, shared by the server and the app (no Node-only code).
import { t } from './i18n.ts'

export const COUNTRIES = {
  BR: { name: 'Brasil', dial: '55', digits: [10, 11], example: '(11) 91234-5678' },
  PT: { name: 'Portugal', dial: '351', digits: [9, 9], example: '912 345 678' },
  US: { name: 'Estados Unidos', dial: '1', digits: [10, 10], example: '(555) 123-4567' },
} as const

export type CountryCode = keyof typeof COUNTRIES

export function isCountry(code: string): code is CountryCode {
  return Object.hasOwn(COUNTRIES, code)
}

/** Only the digits, at most as many as the country's longest number. */
export function phoneDigits(country: CountryCode, text: string) {
  return text.replace(/\D/g, '').slice(0, COUNTRIES[country].digits[1])
}

/** Checks the length and returns the full number: "+5511912345678". */
export function normalizePhone(country: string, phone: string) {
  if (!isCountry(country)) throw new Error(t('Escolha um país da lista'))
  const digits = phone.replace(/\D/g, '')
  const [min, max] = COUNTRIES[country].digits
  if (digits.length < min || digits.length > max) {
    throw new Error(min === max ? t('O número precisa ter {count} dígitos', { count: min }) : t('O número precisa ter {min} ou {max} dígitos, com o DDD', { min, max }))
  }
  return `+${COUNTRIES[country].dial}${digits}`
}

/** The number as people write it, while typing: "(11) 91234-5678", "912 345 678". */
export function formatNational(country: CountryCode, text: string) {
  const d = phoneDigits(country, text)
  if (country === 'PT') return [d.slice(0, 3), d.slice(3, 6), d.slice(6)].filter(Boolean).join(' ')
  if (country === 'US') {
    if (d.length <= 3) return d
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}${d.length > 6 ? `-${d.slice(6)}` : ''}`
  }
  // Brazil: (DDD) then 4 or 5 digits, a dash, and the last 4.
  if (d.length <= 2) return d
  const rest = d.slice(2)
  const cut = rest.length > 8 ? 5 : 4
  return `(${d.slice(0, 2)}) ${rest.slice(0, cut)}${rest.length > cut ? `-${rest.slice(cut)}` : ''}`
}

/** The full number for a title: "+55 11 91234-5678". */
export function formatInternational(country: CountryCode, text: string) {
  const national = formatNational(country, text).replace(/[()]/g, '')
  return `+${COUNTRIES[country].dial} ${national}`
}
