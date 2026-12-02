import type { Contact } from './types.ts'

const COLORS = [
  '#2e8bff',
  '#53bdeb',
  '#df9d3a',
  '#c486ea',
  '#8b6cff',
  '#ef5d6a',
  '#6aa3f9',
  '#f7a356',
  '#2dd4bf',
  '#8b9cff',
]

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function colorFor(id: string) {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return COLORS[hash % COLORS.length]!
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase()
}

export function renderTemplate(template: string, contact: Pick<Contact, 'name'>) {
  const firstName = contact.name.split(' ')[0] ?? contact.name
  return template
    .replaceAll('{nome_completo}', contact.name)
    .replaceAll('{full_name}', contact.name)
    .replaceAll('{nome}', firstName)
    .replaceAll('{name}', firstName)
}

/** UTF-8 text as base64, in Node and in the browser alike (Buffer only exists in Node). */
export function toBase64(text: string) {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary)
}
