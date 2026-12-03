export type ConnectionStatus = 'idle' | 'connecting' | 'ready' | 'offline'

export type MeUser = {
  id: string
  name: string
  initials: string
  /** After sign-in: the number used to sign in, with country code (+5511912345678). */
  phone?: string
  /** After sign-in: the "recado" under the name. */
  about?: string
}

export type Contact = {
  id: string
  name: string
  phone: string
  initials: string
  color: string
  lastSeen: string
  online?: boolean
  lastAt: number
  isGroup: boolean
  unread?: number
  muted?: boolean
  pinned?: boolean
  archived?: boolean
  typing?: string
}

export type PollOption = {
  /** The option's number inside the poll (what a vote refers to). */
  id: number
  name: string
  votes: number
  /** Display names of who picked this option ("Você" for you). */
  voters: string[]
  /** You picked this option. */
  mine: boolean
}

export type Poll = {
  name: string
  /** More than one option can be picked. */
  multi: boolean
  options: PollOption[]
  /** How many people voted (each person counts once, even with several options). */
  voters: number
}

export type ChatMessage = {
  id: string
  contactId: string
  text: string
  fromMe: boolean
  at: number
  viaBlast?: boolean
  /** `pending`: only in the browser, while the server hasn't confirmed it yet (shows a clock). */
  status: 'pending' | 'sent' | 'delivered' | 'read'
  /**
   * Only in the browser: the React key, when it isn't `id`. A message sent from here keeps the
   * key it had while pending, so its bubble isn't drawn again when the server's copy arrives.
   */
  key?: string
  kind?: 'text' | 'sticker' | 'image' | 'audio' | 'video' | 'document'
  media?: string
  authorId?: string
  authorName?: string
  duration?: number
  starred?: boolean
  pinned?: boolean
  gif?: boolean
  quote?: { id: string; text: string }
  reactions?: { emoji: string; fromMe: boolean; author?: string }[]
  poll?: Poll
  filename?: string
}

export type Participant = {
  id: string
  name: string
  phone: string
  isAdmin: boolean
}

export type CommonGroup = {
  id: string
  name: string
  preview: string
}

export type LibraryItem = {
  id: string
  kind: string
  text: string
  at: number
}

export type ChatProfile = {
  description: string
  phone: string
  muted: boolean
  disappearing: string
  media: number
  links: number
  docs: number
  starred: number
  participants: Participant[]
  commonGroups: CommonGroup[]
  mediaItems: LibraryItem[]
  linkItems: LibraryItem[]
  docItems: LibraryItem[]
  starredItems: LibraryItem[]
}

export type CommandAction =
  | 'text'
  | 'photo'
  | 'audio'
  | 'group'
  | 'mute'
  | 'unmute'
  | 'disappearing'
  | 'block'
  | 'unblock'
  | 'archive'
  | 'unarchive'
  | 'pin'
  | 'unpin'
  | 'call'
  | 'reply'
  | 'react'
  | 'delete'
  | 'label'
  | 'forward'
  | 'star'
  | 'unstar'
  | 'edit'
  | 'pinmsg'
  | 'unpinmsg'
  | 'unread'
  | 'clear'
  | 'document'
  | 'contact'
  | 'poll'
  | 'sticker'
  | 'gif'
  | 'video'

export type CommandFile = {
  name: string
  mimetype: string
  data: string
}

export type CommandMessage = {
  id: string
  role: 'user' | 'system'
  text: string
  contactIds?: string[]
  at: number
  /** What the AI agent looked at before answering ("Li a conversa com Bruno"). */
  steps?: string[]
}

export type ConnectionState = {
  status: ConnectionStatus
  me: MeUser | null
}

export type BlastProgress = {
  contactId: string
  name: string
  ok: boolean
  error?: string
  index: number
  total: number
}

/** A message waiting to be sent at `at` (ms). Same as server/types.ts. */
export type ScheduledMessage = {
  id: string
  contactId: string
  text: string
  at: number
}
