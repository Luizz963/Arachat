import type { CommandMessage } from './types'

export type ThemeId = 'default' | 'doodle' | 'green' | 'sand'

export type LocalList = {
  id: string
  name: string
  contactIds: string[]
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value))
}

export function loadDrafts() {
  return read<Record<string, string>>('arachat-drafts', {})
}

export function saveDrafts(drafts: Record<string, string>) {
  write('arachat-drafts', drafts)
}

export function loadTheme(): ThemeId {
  const theme = localStorage.getItem('arachat-theme')
  if (theme === 'doodle' || theme === 'green' || theme === 'sand' || theme === 'default') return theme
  return 'default'
}

export function saveTheme(theme: ThemeId) {
  localStorage.setItem('arachat-theme', theme)
}

export function savedPin() {
  return localStorage.getItem('arachat-pin') || ''
}

export function savePin(pin: string) {
  localStorage.setItem('arachat-pin', pin)
}

export function loadLocked() {
  return read<string[]>('arachat-locked', [])
}

export function saveLocked(ids: string[]) {
  write('arachat-locked', ids)
}

export function loadLists() {
  return read<LocalList[]>('arachat-lists', [])
}

export function saveLists(lists: LocalList[]) {
  write('arachat-lists', lists)
}

export function loadAppLocked() {
  return localStorage.getItem('arachat-app-lock') === '1'
}

export function saveAppLocked(locked: boolean) {
  localStorage.setItem('arachat-app-lock', locked ? '1' : '0')
}

/** Whether the Assistente panel is showing (it starts open). */
export function loadAssistantOpen() {
  return localStorage.getItem('arachat-assistant') !== '0'
}

export function saveAssistantOpen(open: boolean) {
  localStorage.setItem('arachat-assistant', open ? '1' : '0')
}

export function loadPins() {
  return read<Record<string, string[]>>('arachat-pins', {})
}

export function savePins(pins: Record<string, string[]>) {
  write('arachat-pins', pins)
}

export function loadCommandLog() {
  return read<CommandMessage[]>('arachat-commands', [])
}

export function saveCommandLog(items: CommandMessage[]) {
  write('arachat-commands', items.slice(-200))
}
