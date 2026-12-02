import { useSyncExternalStore } from 'react'

/**
 * Phone screens show one thing at a time (the chat list, an open chat or the Assistente) with a
 * tab bar at the bottom, like WhatsApp on a phone. Keep in step with the @media rules in
 * src/styles/phone.css.
 */
export const PHONE_QUERY = '(max-width: 760px)'

export type PhoneView = 'list' | 'chat' | 'assistant'

export function isPhone() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches
}

function subscribe(onChange: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(PHONE_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** Whether the screen is phone-sized right now; updates when the window is resized or rotated. */
export function usePhone() {
  return useSyncExternalStore(subscribe, isPhone, () => false)
}
