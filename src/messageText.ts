import type { ChatMessage, CommandFile } from './types'
import { t } from './i18n'

/**
 * Turning message text into what the screen shows: captions, chat list previews and links.
 * No React here, so the tests can check it directly.
 */

/** Words that stand in for a photo, audio... They aren't a caption the person wrote (in either language). */
const MEDIA_LABELS = new Set(['Foto', 'Áudio', 'Vídeo', 'Figurinha', 'Documento', 'Photo', 'Audio', 'Video', 'Sticker', 'Document'])

const LINK_PATTERN = /((?:https?:\/\/|www\.)[^\s]+)/gi

/** A long run of base64 (JPEG, PNG, WebP, GIF), sometimes left in place of a caption. */
export function isRawPreview(text: string) {
  return text.length > 64 && (/^\/9j\//.test(text) || /^iVBOR/.test(text) || /^UklGR/.test(text) || /^R0lGOD/.test(text))
}

/** The caption to show under a photo or video, or '' when there's none. */
export function captionOf(text: string) {
  const value = text.trim()
  if (!value || MEDIA_LABELS.has(value) || isRawPreview(value)) return ''
  return text
}

/** The line under a chat's name in the chat list. */
export function previewOf(text: string, kind?: ChatMessage['kind']) {
  const caption = captionOf(text)
  if (caption) return caption
  if (kind === 'image') return t('Foto')
  if (kind === 'audio') return t('Áudio')
  if (kind === 'video') return t('Vídeo')
  if (kind === 'sticker') return t('Figurinha')
  return text
}

/** Turns a message's data: URL back into a file, to forward it. */
export function fileFromMedia(message: Pick<ChatMessage, 'media' | 'filename'>): CommandFile | null {
  const match = (message.media || '').match(/^data:([^;,]+);base64,(.+)$/)
  if (!match?.[1] || !match[2]) return null
  return { name: message.filename || t('arquivo'), mimetype: match[1], data: match[2] }
}

export type TextPart = { text: string } | { link: string; href: string }

/**
 * Splits text into plain parts and links. Punctuation at the end of a link stays out of it,
 * so "veja site.com." links to "site.com".
 */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = []
  let last = 0
  for (const match of text.matchAll(LINK_PATTERN)) {
    const index = match.index ?? 0
    if (index > last) parts.push({ text: text.slice(last, index) })
    let link = match[1] ?? ''
    const suffix = link.match(/[),.!?;:]+$/)?.[0] ?? ''
    if (suffix) link = link.slice(0, -suffix.length)
    parts.push({ link, href: /^https?:\/\//i.test(link) ? link : `https://${link}` })
    if (suffix) parts.push({ text: suffix })
    last = index + match[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}
