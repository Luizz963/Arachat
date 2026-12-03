import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { request, requestNow, socket } from './api'
import { t } from './i18n'
import { isPhone, type PhoneView } from './layout'
import { clearSession, loadSession, saveSession, type Session } from './session'
import { mediaFields, pendingMessage, replaceLocalMessage, upsertMessage } from './messages'
import type { LocalCommand } from './commands'
import { loadAppLocked, loadAssistantOpen, loadCommandLog, loadLists, loadLocked, loadPins, loadTheme, saveAppLocked, saveAssistantOpen, saveCommandLog, savedPin, saveLists, saveLocked, savePin, savePins, saveTheme, type LocalList, type ThemeId } from './local'
import type {
  BlastProgress,
  ChatMessage,
  CommandAction,
  CommandFile,
  ChatProfile,
  CommandMessage,
  ConnectionState,
  Contact,
  Poll,
  ScheduledMessage,
} from './types'

type Store = {
  status: ConnectionState['status']
  /** Whether the browser is connected to the server right now. `status` is the server's own state. */
  online: boolean
  me: ConnectionState['me']
  contacts: Contact[]
  photos: Record<string, string>
  messagesByContact: Record<string, ChatMessage[]>
  activeContactId: string | null
  commandMessages: CommandMessage[]
  blasting: boolean
  setActiveContactId: (id: string | null) => void
  requestUi: (kind: LocalCommand, contactId: string, detail?: string) => void
  noteCommand: (label: string, note: string, contactIds: string[], steps?: string[]) => void
  uiRequest: { nonce: number; kind: LocalCommand; contactId: string; detail?: string } | null
  browseRequest: { nonce: number; mode: 'unread' | 'today' } | null
  requestBrowse: (mode: 'unread' | 'today') => void
  theme: ThemeId
  setTheme: (theme: ThemeId) => void
  /** Whether the Assistente panel is showing; the left bar opens and closes it. */
  assistantOpen: boolean
  setAssistantOpen: (open: boolean) => void
  /** Phones show one screen at a time: the chat list, an open chat or the Assistente. */
  phoneView: PhoneView
  showPhoneView: (view: PhoneView) => void
  /** The ← in an open chat (and the phone's own back button): back to where the chat was opened from. */
  phoneBack: () => void
  lists: LocalList[]
  addToList: (name: string, contactIds: string[]) => void
  lockedIds: string[]
  lockChat: (contactId: string, pin: string) => boolean
  unlockChat: (contactId: string, pin: string) => boolean
  unlockPin: (pin: string) => boolean
  appLocked: boolean
  lockApp: (pin: string) => boolean
  unlockApp: (pin: string) => boolean
  pinnedByContact: Record<string, string[]>
  reportChat: (contactId: string) => Promise<string>
  openNumber: (phone: string) => Promise<Contact | null>
  fetchMedia: (contactId: string, messageId: string) => Promise<string>
  searchAll: (query: string) => Promise<{ contactId: string; contactName: string; messageId: string; text: string; at: number }[]>
  exportFull: (contactId: string) => Promise<ChatMessage[]>
  readMessageInfo: (messageId: string) => Promise<{ delivered: string[]; read: string[] }>
  votePoll: (contactId: string, messageId: string, optionIds: number[]) => Promise<void>
  loadStatuses: () => Promise<{ id: string; name: string; unread: number; text: string; at: number }[]>
  postStatus: (text: string, file?: CommandFile) => Promise<string>
  placeCall: (contactId: string, video: boolean) => Promise<{ message?: string; link?: string; error?: string }>
  groupAction: (input: {
    contactId: string
    action: 'add' | 'remove' | 'promote' | 'demote' | 'leave' | 'subject' | 'description' | 'picture' | 'invite'
    participantId?: string
    text?: string
    file?: CommandFile
  }) => Promise<string>
  sendTyping: (contactId: string, on: boolean) => void
  loadProfile: (id: string) => Promise<ChatProfile>
  sendInChat: (text: string, mentions?: string[]) => Promise<void>
  sendBlast: (contactIds: string[], template: string) => Promise<void>
  /** Messages waiting to go out, soonest first. */
  scheduled: ScheduledMessage[]
  /** Throws with the server's reason when it can't be scheduled. */
  scheduleMessage: (contactIds: string[], text: string, at: number) => Promise<void>
  cancelScheduled: (id: string) => Promise<void>
  pickedIds: string[]
  setPickedIds: (ids: string[] | ((current: string[]) => string[])) => void
  replyTo: { id: string; preview: string } | null
  setReplyTo: (message: { id: string; preview: string } | null) => void
  sendFile: (
    file: CommandFile,
    kind: 'photo' | 'audio' | 'video' | 'document' | 'sticker' | 'gif',
    caption?: string,
  ) => Promise<void>
  /** `danger`: the action can't be undone; its text goes on a red button ("Apagar para todos"). */
  pendingCommand: { label: string; danger?: string; input: {
    type: CommandAction
    contactIds: string[]
    text?: string
    file?: CommandFile
    messageIds?: string[]
    said?: string
    quiet?: boolean
  }; task?: () => Promise<void> } | null
  askConfirm: (label: string, task: () => Promise<void>, danger?: string) => void
  confirmPending: () => void
  cancelPending: () => void
  loadEarlier: (contactId: string, before: number) => Promise<number>
  ensureThread: (contactId: string) => Promise<ChatMessage[]>
  runCommand: (input: {
    type: CommandAction
    contactIds: string[]
    text?: string
    file?: CommandFile
    messageIds?: string[]
    said?: string
    quiet?: boolean
    /** Already confirmed (e.g. the AI agent's plan): run it without asking again. */
    confirmed?: boolean
  }) => Promise<void>
  logout: () => void
  /** Who signed in on this browser; null shows the sign-in screens. */
  session: Session | null
  /** Called when the sign-in screens finish. */
  signIn: (session: Session, remember: boolean) => void
}

const StoreContext = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ConnectionState['status']>('idle')
  const [online, setOnline] = useState(socket.connected)
  const [session, setSession] = useState<Session | null>(() => loadSession())
  const sessionRef = useRef(session)
  sessionRef.current = session
  const [me, setMe] = useState<ConnectionState['me']>(null)
  const [contacts, setContacts] = useState<Contact[]>([])
  const [photos, setPhotos] = useState<Record<string, string>>({})
  const [messagesByContact, setMessagesByContact] = useState<Record<string, ChatMessage[]>>({})
  const [activeContactId, setActiveContactIdState] = useState<string | null>(null)
  const activeIdRef = useRef(activeContactId)
  activeIdRef.current = activeContactId
  const [commandMessages, setCommandMessages] = useState<CommandMessage[]>(() => loadCommandLog())
  const [blasting, setBlasting] = useState(false)
  const [scheduled, setScheduled] = useState<ScheduledMessage[]>([])
  const [uiRequest, setUiRequest] = useState<Store['uiRequest']>(null)
  const [browseRequest, setBrowseRequest] = useState<Store['browseRequest']>(null)
  const [pickedIds, setPickedIds] = useState<string[]>([])
  const [replyTo, setReplyTo] = useState<{ id: string; preview: string } | null>(null)
  const [pendingCommand, setPendingCommand] = useState<Store['pendingCommand']>(null)
  const [theme, setThemeState] = useState<ThemeId>(() => loadTheme())
  const [assistantOpen, setAssistantOpenState] = useState(() => loadAssistantOpen())
  const [phoneView, setPhoneView] = useState<PhoneView>('list')
  const phoneViewRef = useRef(phoneView)
  phoneViewRef.current = phoneView
  const [lists, setLists] = useState<LocalList[]>(() => loadLists())
  const [lockedIds, setLockedIds] = useState<string[]>(() => loadLocked())
  const [appLocked, setAppLocked] = useState(() => loadAppLocked())
  const [pinnedByContact, setPinnedByContact] = useState<Record<string, string[]>>(() => loadPins())
  const messagesRef = useRef(messagesByContact)
  messagesRef.current = messagesByContact
  const contactsRef = useRef<Contact[]>([])
  contactsRef.current = contacts

  useEffect(() => {
    function applyState(state: ConnectionState) {
      setStatus(state.status)
      setMe(state.me)
      if (state.status === 'idle') setPhotos({})
    }

    function onPhotos(rows: { id?: string; photo?: string }[]) {
      if (!rows?.length) return
      setPhotos((prev) => {
        const next = { ...prev }
        for (const row of rows) {
          if (row?.id && row.photo) next[row.id] = row.photo
        }
        return next
      })
    }

    function onSnapshot(payload: {
      status: ConnectionState['status']
      me: ConnectionState['me']
      chats: Contact[]
      messagesByContact: Record<string, ChatMessage[]>
      scheduled?: ScheduledMessage[]
    }) {
      applyState(payload)
      setContacts(payload.chats)
      setMessagesByContact(payload.messagesByContact)
      setScheduled(payload.scheduled ?? [])
      setActiveContactIdState((current) => current ?? payload.chats[0]?.id ?? null)
    }

    // The server forgets my profile when it restarts (and the demo restarts on every visit),
    // so the saved sign-in is sent again on each connection.
    const applySession = () => {
      const current = sessionRef.current
      if (current) socket.emit('auth:profile', { name: current.name, about: current.about, photo: current.photo, phone: current.phone })
    }
    const onConnect = () => {
      setOnline(true)
      applySession()
    }
    const onDisconnect = () => setOnline(false)
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    // It may have connected between the first render and now.
    setOnline(socket.connected)
    if (socket.connected) applySession()
    socket.on('snapshot', onSnapshot)
    socket.on('state', applyState)
    socket.on('photos', onPhotos)
    socket.on('chats', (next: Contact[]) => {
      setContacts(next)
      setActiveContactIdState((current) => {
        if (current && next.some((contact) => contact.id === current)) return current
        return next[0]?.id ?? null
      })
    })
    socket.on('message', (message: ChatMessage) => {
      setMessagesByContact((prev) => upsertMessage(prev, message))
      // A new message in the chat you're looking at is read right away (no unread badge on it).
      const onScreen = message.contactId === activeIdRef.current && !document.hidden && (!isPhone() || phoneViewRef.current === 'chat')
      if (!message.fromMe && onScreen) socket.emit('read-chat', { contactId: message.contactId })
      if (!message.fromMe && Date.now() - message.at < 20_000) {
        const name = contactsRef.current.find((contact) => contact.id === message.contactId)?.name || 'Arachat'
        if (typeof Notification !== 'undefined') {
          if (Notification.permission === 'default') void Notification.requestPermission()
          if (Notification.permission === 'granted' && document.hidden) {
            new Notification(name, { body: message.text || t('Nova mensagem') })
          }
        }
        if (document.hidden) {
          try {
            const audio = new AudioContext()
            const osc = audio.createOscillator()
            const gain = audio.createGain()
            osc.frequency.value = 880
            gain.gain.value = 0.05
            osc.connect(gain)
            gain.connect(audio.destination)
            osc.start()
            osc.stop(audio.currentTime + 0.12)
          } catch {
            /* ignore */
          }
        }
      }
    })
    socket.on('thread', ({ messages }: { contactId: string; messages: ChatMessage[] }) => {
      setMessagesByContact((prev) => {
        const next = { ...prev }
        for (const message of messages) {
          const merged = upsertMessage(next, message)
          Object.assign(next, merged)
        }
        return next
      })
    })
    socket.on('scheduled', (items: ScheduledMessage[]) => setScheduled(items ?? []))
    socket.on('blast:progress', (progress: BlastProgress) => {
      setCommandMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'system',
          text: progress.ok
            ? t('({index}/{total}) Enviado para {name}', { index: progress.index, total: progress.total, name: progress.name })
            : t('({index}/{total}) Falhou em {name}: {error}', { index: progress.index, total: progress.total, name: progress.name, error: progress.error || '' }),
          contactIds: [progress.contactId],
          at: Date.now(),
        },
      ])
    })

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('snapshot', onSnapshot)
      socket.off('state', applyState)
      socket.off('photos', onPhotos)
      socket.off('chats')
      socket.off('message')
      socket.off('thread')
      socket.off('blast:progress')
      socket.off('scheduled')
    }
  }, [])

  useEffect(() => {
    saveCommandLog(commandMessages)
  }, [commandMessages])

  useEffect(() => {
    savePins(pinnedByContact)
  }, [pinnedByContact])

  useEffect(() => {
    saveLists(lists)
  }, [lists])

  useEffect(() => {
    saveLocked(lockedIds)
  }, [lockedIds])

  const sendInChat = useCallback(async (text: string, mentions: string[] = []) => {
    const trimmed = text.trim()
    if (!trimmed || !activeContactId) return
    const quotedMessageId = replyTo?.id
    const quoteText = replyTo?.preview
    // Show the message right away with a clock; the server's answer replaces it.
    const local = pendingMessage(activeContactId, {
      text: trimmed,
      quote: replyTo ? { id: replyTo.id, text: replyTo.preview } : undefined,
    })
    setMessagesByContact((prev) => upsertMessage(prev, local))
    setReplyTo(null)
    const res = await requestNow<{ message?: ChatMessage }>('send', { contactId: activeContactId, text: trimmed, quotedMessageId, quoteText, mentions })
    setMessagesByContact((prev) => replaceLocalMessage(prev, local, res.ok ? res.message : undefined))
    if (!res.ok) throw new Error(res.error || t('Falha ao enviar'))
  }, [activeContactId, replyTo])

  const sendFile = useCallback(async (
    file: CommandFile,
    kind: 'photo' | 'audio' | 'video' | 'document' | 'sticker' | 'gif',
    caption = '',
  ) => {
    if (!activeContactId) return
    const local = pendingMessage(activeContactId, mediaFields(file, kind, caption))
    setMessagesByContact((prev) => upsertMessage(prev, local))
    const res = await requestNow<{ message?: ChatMessage }>('send-media', { contactId: activeContactId, file, kind, caption }, 180_000)
    setMessagesByContact((prev) => replaceLocalMessage(prev, local, res.ok ? res.message : undefined))
    if (!res.ok) throw new Error(res.error || t('Falha ao enviar arquivo'))
  }, [activeContactId])

  const loadEarlier = useCallback(async (contactId: string, before: number) => {
    const res = await request<{ messages?: unknown[] }>('load-earlier', { contactId, before })
    return res.messages?.length ?? 0
  }, [])

  const runCommand = useCallback(async (input: {
    type: CommandAction
    contactIds: string[]
    text?: string
    file?: CommandFile
    messageIds?: string[]
    said?: string
    quiet?: boolean
    confirmed?: boolean
  }) => {
    const many = input.contactIds.length > 1
    // Never send an empty message (no text and no file): it used to go out as a blank bubble.
    if ((input.type === 'text' || input.type === 'reply') && !input.text?.trim() && !input.file) {
      setCommandMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'system',
          text: t('Não mandei nada: a mensagem estava vazia. Para mandar foto, anexe o arquivo (📎) e escreva, tipo: manda foto pro André.'),
          contactIds: input.contactIds,
          at: Date.now(),
        },
      ])
      return
    }
    const draft = (input.type === 'text' || input.type === 'reply') && Boolean(input.text?.trim())
    const media = ['photo', 'audio', 'video', 'document', 'sticker', 'gif'].includes(input.type)
    const dangerous =
      !input.confirmed &&
      (input.type === 'delete' ||
        input.type === 'clear' ||
        input.type === 'block' ||
        input.type === 'forward' ||
        draft ||
        // Files are confirmed too (to one person or many), naming who gets them.
        (media && Boolean(input.file)) ||
        (many && ['contact', 'poll'].includes(input.type)))
    if (dangerous) {
      const preview = (input.text || '').trim().slice(0, 180)
      // Always say who is affected, so a message can't go to the wrong chat unnoticed.
      const nameOf = (id: string) => {
        const found = contactsRef.current.find((contact) => contact.id === id)
        return found?.name || found?.phone || id.split('@')[0] || t('contato')
      }
      const shown = input.contactIds.slice(0, 3).map(nameOf).join(', ')
      const who = many
        ? t('{count} contatos ({names})', { count: input.contactIds.length, names: `${shown}${input.contactIds.length > 3 ? '…' : ''}` })
        : input.contactIds[0]
          ? nameOf(input.contactIds[0])
          : t('a conversa aberta')
      const what =
        input.type === 'photo' ? t('a foto') : input.type === 'audio' ? t('o áudio') : input.type === 'video' ? t('o vídeo') : input.type === 'sticker' ? t('a figurinha') : input.type === 'gif' ? t('o GIF') : t('o arquivo')
      const label =
        input.type === 'reply'
          ? t('Responder {who}? “{text}”', { who, text: preview })
          : input.type === 'text' && preview
            ? t('Enviar para {who}? “{text}”', { who, text: preview })
          : input.type === 'block'
          ? t('Bloquear {who}?', { who })
          : input.type === 'clear'
            ? t('Limpar a conversa com {who}?', { who })
            : input.type === 'forward'
              ? t('Encaminhar a mensagem selecionada para {who}?', { who })
              : input.type === 'delete'
                ? input.text === 'me'
                  ? t('Apagar esta mensagem só para você (conversa com {who})?', { who })
                  : t('Apagar esta mensagem para todos (conversa com {who})?', { who })
                : media
                  ? `${t('Enviar {what}{file} para {who}?', { what, file: input.file?.name ? ` “${input.file.name}”` : '', who })}${preview ? ` ${t('Legenda: “{text}”', { text: preview })}` : ''}`
                  : t('Enviar para {who}?', { who })
      const danger =
        input.type === 'delete'
          ? input.text === 'me'
            ? t('Apagar para mim')
            : t('Apagar para todos')
          : input.type === 'clear'
            ? t('Limpar conversa')
            : input.type === 'block'
              ? t('Bloquear')
              : undefined
      setPendingCommand({
        label,
        danger,
        input: {
          type: input.type,
          contactIds: input.contactIds,
          text: input.text,
          file: input.file,
          messageIds: input.messageIds,
          said: input.said,
          quiet: input.quiet,
        },
      })
      return
    }
    const label =
      input.type === 'group'
        ? t('Criar grupo: {name}', { name: input.text?.trim() || '' })
        : input.type === 'photo'
          ? `${t('Foto')}${input.file?.name ? `: ${input.file.name}` : ''}${input.text?.trim() ? ` — ${input.text.trim()}` : ''}`
          : input.type === 'audio'
            ? `${t('Áudio')}${input.file?.name ? `: ${input.file.name}` : ''}`
            : input.text?.trim() || ''
    if (input.type === 'label' && input.text?.trim()) {
      const name = input.text.trim()
      setLists((current) => {
        const found = current.find((list) => list.name.toLowerCase() === name.toLowerCase())
        if (found) {
          return current.map((list) =>
            list.id === found.id
              ? { ...list, contactIds: [...new Set([...list.contactIds, ...input.contactIds])] }
              : list,
          )
        }
        return [...current, { id: crypto.randomUUID(), name, contactIds: input.contactIds }]
      })
    }
    setBlasting(true)
    if (!input.quiet) {
      setCommandMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'user',
          text: input.said?.trim() || label,
          contactIds: input.contactIds,
          at: Date.now(),
        },
      ])
    }
    if (input.contactIds[0] && input.type !== 'forward') setActiveContactIdState(input.contactIds[0])
    try {
      // Bulk sends wait 2s between contacts on the server, so allow time per contact.
      const result = await request<{
        sent?: number
        failed?: number
        title?: string
        groupId?: string
        message?: string
        removedIds?: string[]
        cleared?: boolean
      }>(
        'command',
        {
          type: input.type,
          contactIds: input.contactIds,
          text: input.text,
          file: input.file,
          messageIds: input.messageIds,
        },
        120_000 + input.contactIds.length * 20_000,
      )
      // Reflect archive / mute / favorite right away (the chat moves to "Arquivadas", gets the mute icon…).
      const chatPatch: Partial<Contact> | null = !result.ok
        ? null
        : input.type === 'archive'
          ? { archived: true }
          : input.type === 'unarchive'
            ? { archived: false }
            : input.type === 'mute'
              ? { muted: true }
              : input.type === 'unmute'
                ? { muted: false }
                : input.type === 'pin'
                  ? { pinned: true }
                  : input.type === 'unpin'
                    ? { pinned: false }
                    : null
      if (chatPatch) {
        setContacts((prev) => prev.map((contact) => (input.contactIds.includes(contact.id) ? { ...contact, ...chatPatch } : contact)))
      }
      if (result.cleared && input.contactIds[0]) {
        setMessagesByContact((prev) => ({ ...prev, [input.contactIds[0]!]: [] }))
      }
      if (result.removedIds?.length && input.contactIds[0]) {
        const contactId = input.contactIds[0]
        setMessagesByContact((prev) => ({
          ...prev,
          [contactId]: (prev[contactId] ?? []).filter((item) => !result.removedIds?.includes(item.id)),
        }))
      }
      const okText = result.message
        ? result.ok
          ? result.message
          : result.error || result.message
        : input.type === 'group'
          ? result.ok
            ? t('Grupo criado: {name}. {count} pessoa(s) adicionada(s).', { name: result.title || input.text || '', count: result.sent ?? 0 })
            : result.error || t('Falha ao criar o grupo')
          : result.ok
            ? result.failed
              ? t('Pronto: {sent} enviada(s), {failed} falha(s).', { sent: result.sent ?? 0, failed: result.failed })
              : t('Pronto: {sent} enviada(s).', { sent: result.sent ?? 0 })
            : result.error || t('Falha na ação')
      const contactId = input.contactIds[0]
      if (result.ok && contactId && (input.type === 'pinmsg' || input.type === 'unpinmsg')) {
        let ids = input.messageIds?.filter(Boolean) ?? []
        if (!ids.length) {
          const last = messagesRef.current[contactId]?.at(-1)
          if (last) ids = [last.id]
        }
        if (ids.length) {
          setPinnedByContact((prev) => {
            const next = new Set(prev[contactId] ?? [])
            for (const id of ids) {
              if (input.type === 'pinmsg') next.add(id)
              else next.delete(id)
            }
            return { ...prev, [contactId]: [...next] }
          })
          setMessagesByContact((prev) => ({
            ...prev,
            [contactId]: (prev[contactId] ?? []).map((item) =>
              ids.includes(item.id) ? { ...item, pinned: input.type === 'pinmsg' } : item,
            ),
          }))
        }
      }
      setCommandMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'system',
          text: okText,
          contactIds: result.groupId ? [...input.contactIds, result.groupId] : input.contactIds,
          at: Date.now(),
        },
      ])
    } finally {
      setBlasting(false)
    }
  }, [])

  const sendBlast = useCallback(
    async (contactIds: string[], template: string) => {
      await runCommand({ type: 'text', contactIds, text: template })
    },
    [runCommand],
  )

  const loadProfile = useCallback(async (id: string) => {
    const res = await request<Partial<ChatProfile>>('profile', { contactId: id })
    return {
      description: res.description || '',
      phone: res.phone || '',
      muted: Boolean(res.muted),
      disappearing: res.disappearing || t('Desligadas'),
      media: res.media || 0,
      links: res.links || 0,
      docs: res.docs || 0,
      starred: res.starred || 0,
      participants: res.participants ?? [],
      commonGroups: res.commonGroups ?? [],
      mediaItems: res.mediaItems ?? [],
      linkItems: res.linkItems ?? [],
      docItems: res.docItems ?? [],
      starredItems: res.starredItems ?? [],
    } satisfies ChatProfile
  }, [])

  const mergeThread = useCallback((messages: ChatMessage[]) => {
    setMessagesByContact((prev) => {
      const next = { ...prev }
      for (const message of messages) Object.assign(next, upsertMessage(next, message))
      return next
    })
  }, [])

  // On a phone, each screen after the chat list is a step in the browser's history, so the
  // phone's back button goes back inside the app instead of leaving it.
  useEffect(() => {
    if (window.history.state?.arachatView) window.history.replaceState(null, '')
    const onPop = (event: PopStateEvent) => {
      const view = event.state?.arachatView
      setPhoneView(view === 'chat' || view === 'assistant' ? view : 'list')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const phoneBack = useCallback(() => {
    if (isPhone() && window.history.state?.arachatView) window.history.back()
    else setPhoneView('list')
  }, [])

  const showPhoneView = useCallback((next: PhoneView) => {
    const current = phoneViewRef.current
    if (next === current) return
    if (!isPhone()) {
      setPhoneView(next)
      return
    }
    if (next === 'list') {
      phoneBack()
      return
    }
    // list → chat, list → assistant and assistant → chat are steps forward; anything else swaps.
    if (current === 'list' || next === 'chat') window.history.pushState({ arachatView: next }, '')
    else window.history.replaceState({ arachatView: next }, '')
    phoneViewRef.current = next
    setPhoneView(next)
  }, [phoneBack])

  const setActiveContactId = useCallback((id: string | null) => {
    setActiveContactIdState(id)
    if (id) showPhoneView('chat')
    else if (phoneViewRef.current === 'chat') phoneBack()
    if (!id) return
    socket.emit('open-chat', { contactId: id }, (res: { ok?: boolean; messages?: ChatMessage[] }) => {
      if (!res?.messages) return
      mergeThread(res.messages)
    })
  }, [mergeThread, showPhoneView, phoneBack])

  const ensureThread = useCallback(async (contactId: string) => {
    const res = await request<{ messages?: ChatMessage[] }>('peek-thread', { contactId })
    const messages = res.messages ?? []
    mergeThread(messages)
    return messages
  }, [mergeThread])

  const requestUi = useCallback((kind: LocalCommand, contactId: string, detail?: string) => {
    setUiRequest({ nonce: Date.now(), kind, contactId, detail })
  }, [])

  const requestBrowse = useCallback((mode: 'unread' | 'today') => {
    setBrowseRequest({ nonce: Date.now(), mode })
  }, [])

  const setAssistantOpen = useCallback((open: boolean) => {
    saveAssistantOpen(open)
    setAssistantOpenState(open)
  }, [])

  const setTheme = useCallback((next: ThemeId) => {
    setThemeState(next)
    saveTheme(next)
  }, [])

  const addToList = useCallback((name: string, contactIds: string[]) => {
    const label = name.trim()
    if (!label) return
    setLists((current) => {
      const found = current.find((list) => list.name.toLowerCase() === label.toLowerCase())
      if (found) {
        return current.map((list) =>
          list.id === found.id ? { ...list, contactIds: [...new Set([...list.contactIds, ...contactIds])] } : list,
        )
      }
      return [...current, { id: crypto.randomUUID(), name: label, contactIds }]
    })
  }, [])

  const lockChat = useCallback((contactId: string, pin: string) => {
    if (!/^\d{4}$/.test(pin)) return false
    const current = savedPin()
    if (current && current !== pin) return false
    if (!current) savePin(pin)
    setLockedIds((ids) => (ids.includes(contactId) ? ids : [...ids, contactId]))
    return true
  }, [])

  const unlockPin = useCallback((pin: string) => savedPin() === pin, [])

  const unlockChat = useCallback((contactId: string, pin: string) => {
    if (savedPin() !== pin) return false
    setLockedIds((ids) => ids.filter((id) => id !== contactId))
    return true
  }, [])

  const lockApp = useCallback((pin: string) => {
    if (!/^\d{4}$/.test(pin)) return false
    const current = savedPin()
    if (current && current !== pin) return false
    if (!current) savePin(pin)
    setAppLocked(true)
    saveAppLocked(true)
    return true
  }, [])

  const unlockApp = useCallback((pin: string) => {
    if (savedPin() !== pin) return false
    setAppLocked(false)
    saveAppLocked(false)
    return true
  }, [])

  const reportChat = useCallback(async (contactId: string) => {
    const res = await request<{ ok?: boolean; message?: string; error?: string }>('report', { contactId })
    if (!res.ok) throw new Error(res.error || t('Falha ao denunciar'))
    return res.message || t('Denúncia enviada.')
  }, [])

  const openNumber = useCallback(async (phone: string) => {
    const res = await request<{ ok?: boolean; contact?: Contact; error?: string }>('open-number', { phone })
    if (!res.ok || !res.contact) throw new Error(res.error || t('Falha ao abrir o número'))
    setActiveContactIdState(res.contact.id)
    return res.contact
  }, [])

  const fetchMedia = useCallback(async (contactId: string, messageId: string) => {
    const res = await request<{ ok?: boolean; media?: string; error?: string }>('fetch-media', { contactId, messageId })
    if (!res.ok || !res.media) throw new Error(res.error || t('Falha ao baixar'))
    setMessagesByContact((prev) => {
      const list = prev[contactId] ?? []
      return {
        ...prev,
        [contactId]: list.map((item) => (item.id === messageId ? { ...item, media: res.media } : item)),
      }
    })
    return res.media
  }, [])

  const searchAll = useCallback(async (query: string) => {
    const res = await request<{ hits?: { contactId: string; contactName: string; messageId: string; text: string; at: number }[] }>('search-all', { query })
    return res.hits ?? []
  }, [])

  const exportFull = useCallback(async (contactId: string) => {
    const res = await request<{ ok?: boolean; messages?: ChatMessage[]; error?: string }>('export-full', { contactId }, 600000)
    if (!res.ok) throw new Error(res.error || t('Falha ao exportar'))
    return res.messages ?? []
  }, [])

  const votePoll = useCallback(async (contactId: string, messageId: string, optionIds: number[]) => {
    const res = await request<{ poll?: Poll }>('poll-vote', { contactId, messageId, optionIds })
    if (!res.ok) throw new Error(res.error || t('Não deu para votar'))
    const poll = res.poll
    if (!poll) return
    setMessagesByContact((prev) => ({
      ...prev,
      [contactId]: (prev[contactId] ?? []).map((item) => (item.id === messageId ? { ...item, poll } : item)),
    }))
  }, [])

  const readMessageInfo = useCallback(async (messageId: string) => {
    const res = await request<{ ok?: boolean; delivered?: string[]; read?: string[]; error?: string }>('message-info', { messageId })
    if (!res.ok) throw new Error(res.error || t('Falha ao abrir as informações'))
    return { delivered: res.delivered ?? [], read: res.read ?? [] }
  }, [])

  const loadStatuses = useCallback(async () => {
    const res = await request<{ items?: { id: string; name: string; unread: number; text: string; at: number }[] }>('statuses')
    return res.items ?? []
  }, [])

  const postStatus = useCallback(async (text: string, file?: CommandFile) => {
    const res = await request<{ ok?: boolean; message?: string; error?: string }>('post-status', { text, file }, 180000)
    if (!res.ok) throw new Error(res.error || t('Falha ao publicar'))
    return res.message || t('Status publicado.')
  }, [])

  const placeCall = useCallback(async (contactId: string, video: boolean) => {
    return request<{ message?: string; link?: string; error?: string; ok?: boolean }>('call', { contactId, video })
  }, [])

  const groupAction = useCallback(async (input: Parameters<Store['groupAction']>[0]) => {
    const res = await request<{ ok?: boolean; message?: string; error?: string }>('group-action', input)
    if (!res.ok) throw new Error(res.error || t('Falha no grupo'))
    return res.message || t('Pronto.')
  }, [])

  const sendTyping = useCallback((contactId: string, on: boolean) => {
    socket.emit('typing', { contactId, on })
  }, [])

  const noteCommand = useCallback((label: string, note: string, contactIds: string[], steps?: string[]) => {
    const at = Date.now()
    setCommandMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: 'user', text: label, contactIds, at },
      { id: crypto.randomUUID(), role: 'system', text: note, contactIds, at: at + 1, ...(steps?.length ? { steps } : {}) },
    ])
  }, [])

  const pendingRef = useRef(pendingCommand)
  pendingRef.current = pendingCommand
  const askConfirm = useCallback((label: string, task: () => Promise<void>, danger?: string) => {
    setPendingCommand({
      label,
      danger,
      input: { type: 'text', contactIds: [] },
      task,
    })
  }, [])
  const confirmPending = useCallback(() => {
    const pending = pendingRef.current
    setPendingCommand(null)
    if (!pending) return
    if (pending.task) {
      void pending.task()
      return
    }
    void runCommand({ ...pending.input, confirmed: true })
  }, [runCommand])
  const cancelPending = useCallback(() => setPendingCommand(null), [])

  const signIn = useCallback((next: Session, remember: boolean) => {
    saveSession(next, remember)
    setSession(next)
  }, [])

  const scheduleMessage = useCallback(async (contactIds: string[], text: string, at: number) => {
    const res = await request<{ ok?: boolean }>('schedule', { contactIds, text, at }, 15_000)
    if (!res.ok) throw new Error(res.error || t('Não deu para agendar'))
  }, [])

  const cancelScheduled = useCallback(async (id: string) => {
    const res = await request<{ ok?: boolean }>('schedule:cancel', { id }, 15_000)
    if (!res.ok) throw new Error(res.error || t('Não deu para cancelar'))
  }, [])

  const logout = useCallback(() => {
    socket.emit('logout')
    clearSession()
    setSession(null)
    setContacts([])
    setPhotos({})
    setMessagesByContact({})
    setActiveContactIdState(null)
    setCommandMessages([])
    setPhoneView('list')
  }, [])

  const value = useMemo<Store>(
    () => ({
      status,
      online,
      me,
      contacts,
      photos,
      messagesByContact,
      activeContactId,
      commandMessages,
      blasting,
      pickedIds,
      setPickedIds,
      replyTo,
      setReplyTo,
      sendFile,
      loadEarlier,
      ensureThread,
      pendingCommand,
      askConfirm,
      confirmPending,
      cancelPending,
      setActiveContactId,
      requestUi,
      noteCommand,
      uiRequest,
      browseRequest,
      requestBrowse,
      theme,
      setTheme,
      assistantOpen,
      setAssistantOpen,
      phoneView,
      showPhoneView,
      phoneBack,
      lists,
      addToList,
      lockedIds,
      lockChat,
      unlockChat,
      unlockPin,
      appLocked,
      lockApp,
      unlockApp,
      pinnedByContact,
      reportChat,
      openNumber,
      fetchMedia,
      searchAll,
      exportFull,
      readMessageInfo,
      votePoll,
      loadStatuses,
      postStatus,
      placeCall,
      groupAction,
      sendTyping,
      loadProfile,
      sendInChat,
      sendBlast,
      scheduled,
      scheduleMessage,
      cancelScheduled,
      runCommand,
      logout,
      session,
      signIn,
    }),
    [
      status,
      online,
      me,
      contacts,
      photos,
      messagesByContact,
      activeContactId,
      commandMessages,
      blasting,
      pickedIds,
      setPickedIds,
      replyTo,
      setReplyTo,
      sendFile,
      loadEarlier,
      ensureThread,
      pendingCommand,
      askConfirm,
      confirmPending,
      cancelPending,
      setActiveContactId,
      requestUi,
      noteCommand,
      uiRequest,
      browseRequest,
      requestBrowse,
      theme,
      setTheme,
      assistantOpen,
      setAssistantOpen,
      phoneView,
      showPhoneView,
      phoneBack,
      lists,
      addToList,
      lockedIds,
      lockChat,
      unlockChat,
      unlockPin,
      appLocked,
      lockApp,
      unlockApp,
      pinnedByContact,
      reportChat,
      openNumber,
      fetchMedia,
      searchAll,
      exportFull,
      readMessageInfo,
      votePoll,
      loadStatuses,
      postStatus,
      placeCall,
      groupAction,
      sendTyping,
      loadProfile,
      sendInChat,
      sendBlast,
      scheduled,
      scheduleMessage,
      cancelScheduled,
      runCommand,
      logout,
      session,
      signIn,
    ],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStore precisa estar dentro de StoreProvider')
  return store
}
