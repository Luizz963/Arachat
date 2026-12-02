import { dayKey, dayLabel } from './format'
import type { ChatMessage, CommandFile } from './types'

/**
 * Helpers for the list of messages kept in the browser. They have no React in them, so the
 * tests can check them directly.
 */

export type MessagesByContact = Record<string, ChatMessage[]>

/** Ids that start with this were made in the browser and the server doesn't know them yet. */
const LOCAL_PREFIX = 'local_'

/** The order a sent message moves through. A status never goes back (read stays read). */
const STATUS_RANK: Record<ChatMessage['status'], number> = { pending: 0, sent: 1, delivered: 2, read: 3 }

export function isLocalMessage(message: Pick<ChatMessage, 'id'>) {
  return message.id.startsWith(LOCAL_PREFIX)
}

/**
 * A message of mine that is still on its way to the server. It shows a clock until the
 * server answers, then `replaceLocalMessage` swaps it for the real one.
 */
export function pendingMessage(
  contactId: string,
  fields: Omit<Partial<ChatMessage>, 'id' | 'contactId' | 'fromMe' | 'status'>,
): ChatMessage {
  return {
    text: '',
    at: Date.now(),
    ...fields,
    id: `${LOCAL_PREFIX}${crypto.randomUUID()}`,
    contactId,
    fromMe: true,
    status: 'pending',
  }
}

/** What a file I send turns into inside the thread, so the photo or audio shows up right away. */
export function mediaFields(
  file: CommandFile,
  kind: 'photo' | 'audio' | 'video' | 'document' | 'sticker' | 'gif',
  caption: string,
): Partial<ChatMessage> {
  return {
    text: caption.trim() || (kind === 'document' ? file.name : ''),
    kind: kind === 'photo' ? 'image' : kind === 'gif' ? 'video' : kind,
    gif: kind === 'gif' || undefined,
    media: file.data.startsWith('data:') ? file.data : `data:${file.mimetype || 'application/octet-stream'};base64,${file.data}`,
    filename: kind === 'document' ? file.name : undefined,
  }
}

/** The oldest clock message that `real` (the server's copy of something I sent) stands for. */
function pendingTwin(list: ChatMessage[], real: ChatMessage) {
  if (!real.fromMe || isLocalMessage(real)) return undefined
  return list.find(
    (item) =>
      isLocalMessage(item) &&
      item.status === 'pending' &&
      item.text === real.text &&
      (item.kind ?? 'text') === (real.kind ?? 'text'),
  )
}

/** Adds a new message, or merges what changed into one already on the list. */
export function upsertMessage(prev: MessagesByContact, message: ChatMessage): MessagesByContact {
  const list = prev[message.contactId] ?? []
  const existing = list.find((item) => item.id === message.id)
  if (!existing) {
    // The server's copy of a message still showing a clock takes its place, keeping its
    // `key`, so the bubble doesn't show twice or slide in again.
    const twin = pendingTwin(list, message)
    const rest = twin ? list.filter((item) => item !== twin) : list
    const added = twin ? { ...message, key: twin.key ?? twin.id } : message
    return { ...prev, [message.contactId]: [...rest, added].sort((a, b) => a.at - b.at) }
  }
  // Updates can arrive out of order: a late "delivered" must not undo "read".
  const status = STATUS_RANK[message.status] > STATUS_RANK[existing.status] ? message.status : existing.status
  const changed =
    status !== existing.status ||
    (message.media && message.media !== existing.media) ||
    (message.authorName && message.authorName !== existing.authorName) ||
    (message.duration && message.duration !== existing.duration) ||
    (message.text && message.text !== existing.text) ||
    (message.quote && message.quote.id !== existing.quote?.id) ||
    (message.starred !== undefined && message.starred !== existing.starred) ||
    (message.pinned !== undefined && message.pinned !== existing.pinned) ||
    (message.gif !== undefined && message.gif !== existing.gif) ||
    (message.poll && JSON.stringify(message.poll) !== JSON.stringify(existing.poll)) ||
    (message.reactions && JSON.stringify(message.reactions) !== JSON.stringify(existing.reactions))
  if (!changed) return prev
  const merged: ChatMessage = {
    ...existing,
    ...message,
    status,
    media: message.media || existing.media,
    quote: message.quote || existing.quote,
    pinned: message.pinned ?? existing.pinned,
    gif: message.gif ?? existing.gif,
    poll: message.poll ?? existing.poll,
    reactions: message.reactions ?? existing.reactions,
  }
  return { ...prev, [message.contactId]: list.map((item) => (item === existing ? merged : item)) }
}

export function removeMessage(prev: MessagesByContact, contactId: string, id: string): MessagesByContact {
  const list = prev[contactId]
  if (!list?.some((item) => item.id === id)) return prev
  return { ...prev, [contactId]: list.filter((item) => item.id !== id) }
}

/**
 * The server accepted a message I sent: take out the clock version and keep the server's.
 * The server may have already pushed its copy (through the 'message' event) before answering,
 * so this works whichever arrives first.
 */
export function replaceLocalMessage(prev: MessagesByContact, local: ChatMessage, real: ChatMessage | undefined) {
  const without = removeMessage(prev, local.contactId, local.id)
  if (!real) return without
  const known = without[real.contactId]?.some((item) => item.id === real.id)
  return upsertMessage(without, known ? real : { ...real, key: local.id })
}

export type ThreadItem =
  | { type: 'day'; key: string; label: string }
  | { type: 'message'; message: ChatMessage; groupStart: boolean }

/** Who a bubble belongs to, for grouping: me, or the person who wrote it (in a group, each member). */
function senderOf(message: ChatMessage) {
  return message.fromMe ? 'me' : message.authorId || 'them'
}

/**
 * The thread as it's drawn: a date pill at the start of each day, and messages marked when they
 * start a group (the same sender, in a row, on the same day). A group's first bubble gets more
 * space above it and, in group chats, the sender's name.
 */
export function layoutThread(messages: ChatMessage[], now = Date.now()): ThreadItem[] {
  const items: ThreadItem[] = []
  let previous: ChatMessage | undefined
  for (const message of messages) {
    const newDay = !previous || dayKey(previous.at) !== dayKey(message.at)
    if (newDay) items.push({ type: 'day', key: `day-${dayKey(message.at)}`, label: dayLabel(message.at, now) })
    items.push({ type: 'message', message, groupStart: newDay || senderOf(previous!) !== senderOf(message) })
    previous = message
  }
  return items
}

export type ThreadDay = { key: string; label: string; rows: { message: ChatMessage; groupStart: boolean }[] }

/**
 * The same layout, gathered per day. Each day is drawn as its own section, so its date pill stays
 * at the top only while that day is on screen (one sticky pill at a time, like WhatsApp).
 */
export function threadDays(messages: ChatMessage[], now = Date.now()): ThreadDay[] {
  const days: ThreadDay[] = []
  for (const item of layoutThread(messages, now)) {
    if (item.type === 'day') days.push({ key: item.key, label: item.label, rows: [] })
    else days.at(-1)!.rows.push({ message: item.message, groupStart: item.groupStart })
  }
  return days
}
