/**
 * Who signed in on this browser. "Continuar conectado neste aparelho" keeps it in localStorage
 * (survives closing the browser); unchecked, it lives in sessionStorage (gone when the tab closes).
 */
export type Session = {
  /** With country code: "+5511912345678". */
  phone: string
  /** As shown on the code screen: "+55 11 91234-5678". */
  phoneLabel: string
  name: string
  about?: string
  /** A small JPEG data URL (the picture is shrunk before it's saved). */
  photo?: string
}

const KEY = 'arachat-session'

function readFrom(storage: Storage): Session | null {
  try {
    const raw = storage.getItem(KEY)
    const value = raw ? (JSON.parse(raw) as Partial<Session>) : null
    return value?.phone && value.name ? (value as Session) : null
  } catch {
    return null
  }
}

export function loadSession(): Session | null {
  return readFrom(localStorage) ?? readFrom(sessionStorage)
}

export function saveSession(session: Session, remember: boolean) {
  clearSession()
  try {
    ;(remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(session))
  } catch {
    // Storage full or blocked: try once more without the photo, else stay signed in for this visit only.
    try {
      ;(remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify({ ...session, photo: undefined }))
    } catch {
      /* this visit only */
    }
  }
}

export function clearSession() {
  localStorage.removeItem(KEY)
  sessionStorage.removeItem(KEY)
}
