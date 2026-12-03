import { useEffect, useMemo, useRef, useState } from 'react'
import { colorFor, initialsOf } from '../format'
import {
  AttachIcon,
  BackIcon,
  ClockIcon,
  CloseIcon,
  ContactCardIcon,
  DotsIcon,
  ImageIcon,
  ListIcon,
  MicIcon,
  PhoneIcon,
  PlusIcon,
  SearchIcon,
  SearchSmallIcon,
  SendIcon,
  SmileIcon,
  VideoIcon,
} from '../icons'
import { startOfToday } from '../assist'
import { language, t } from '../i18n'
import { describeWhen } from '../../server/when.ts'
import { LOCAL_NOTES } from '../commands'
import { chatExportHtml, downloadBlob } from '../exportChat'
import { fileFromMedia } from '../messageText'
import { isLocalMessage, threadDays } from '../messages'
import { loadDrafts, saveDrafts, savedPin } from '../local'
import { HangingSpider, WebLoader, shake } from '../Spider'
import { useStore } from '../store'
import { replyPreview } from '../messageActions'
import { useAiSettings } from './AiSettings'
import { Avatar } from './Avatar'
import { ScheduledList, SchedulePicker, SmartReplies } from './ComposerExtras'
import { ChatRow } from './ChatRow'
import { InfoPanel } from './InfoPanel'
import { MessageBubble } from './MessageBubble'
import { MessageMenu } from './MessageMenu'
import { LockSetupModal, NewChatModal } from './Modals'
import { SelectionBar } from './SelectionBar'
import { StatusPanel } from './StatusPanel'
import { NavRail } from './NavRail'
import { ThreadMenu } from './ThreadMenu'
import type { ChatMessage, ChatProfile, CommandAction, Contact, Participant } from '../types'

const EMOJIS = ['😀', '😁', '😂', '🤣', '😊', '😍', '😘', '😎', '🤔', '😅', '😭', '😡', '👍', '👎', '🙏', '👏', '🔥', '❤️', '💚', '✨', '🎉', '✅', '❌', '💯', '🤝', '😴', '🙄', '🥳', '😢', '🤗', '👀', '💬', '📷', '🎵', '⭐']

const emptyProfile: ChatProfile = {
  description: '',
  phone: '',
  muted: false,
  disappearing: t('Desligadas'),
  media: 0,
  links: 0,
  docs: 0,
  starred: 0,
  participants: [],
  commonGroups: [],
  mediaItems: [],
  linkItems: [],
  docItems: [],
  starredItems: [],
}

export function ChatPanel() {
  const {
    contacts,
    messagesByContact,
    activeContactId,
    setActiveContactId,
    loadProfile,
    sendInChat,
    sendFile,
    loadEarlier,
    pickedIds,
    setPickedIds,
    replyTo,
    setReplyTo,
    runCommand,
    requestUi,
    noteCommand,
    uiRequest,
    browseRequest,
    status,
    online,
    photos,
    theme,
    setTheme,
    lists,
    lockedIds,
    lockChat,
    unlockChat,
    unlockPin,
    lockApp,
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
    phoneView,
    phoneBack,
    scheduled,
    scheduleMessage,
    cancelScheduled,
  } = useStore()
  const [aiSettings] = useAiSettings()
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const composerInput = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const [profile, setProfile] = useState<ChatProfile>(emptyProfile)
  const [infoLoading, setInfoLoading] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [threadQuery, setThreadQuery] = useState('')
  const [pinned, setPinned] = useState<Contact | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [recording, setRecording] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [mentions, setMentions] = useState<string[]>([])
  const [listFilter, setListFilter] = useState('all')
  const [showArchived, setShowArchived] = useState(false)
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [statusOpen, setStatusOpen] = useState(false)
  const [attachOpen, setAttachOpen] = useState(false)
  const [callNote, setCallNote] = useState<{ message: string; link?: string } | null>(null)
  const [menuMessage, setMenuMessage] = useState<ChatMessage | null>(null)
  const [menuPos, setMenuPos] = useState({ x: 0, y: 0 })
  const [infoNote, setInfoNote] = useState('')
  const [jumpId, setJumpId] = useState<string | null>(null)
  const [matchAt, setMatchAt] = useState(0)
  const [hits, setHits] = useState<{ contactId: string; contactName: string; messageId: string; text: string; at: number }[]>([])
  const [unlocked, setUnlocked] = useState<string[]>([])
  const [pinDraft, setPinDraft] = useState('')
  const [pinError, setPinError] = useState('')
  const [lockSetup, setLockSetup] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [attachError, setAttachError] = useState('')
  const dragDepth = useRef(0)
  const [mediaGrid, setMediaGrid] = useState<'sticker' | 'gif' | null>(null)
  const [hitAt, setHitAt] = useState(0)
  const listSearchRef = useRef<HTMLInputElement>(null)
  const threadSearchRef = useRef<HTMLInputElement>(null)
  const drafts = useRef(loadDrafts())
  const draftRef = useRef('')
  const scroller = useRef<HTMLDivElement>(null)
  const attachRef = useRef<HTMLInputElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const recordChunks = useRef<Blob[]>([])
  const loadingOlder = useRef(false)
  const pendingOlder = useRef(false)
  const olderHeight = useRef(0)
  const noMore = useRef(false)
  const ready = status === 'ready'
  const listed = contacts.find((contact) => contact.id === activeContactId) ?? null
  const active = listed ?? (pinned?.id === activeContactId ? pinned : null)
  const thread = active ? (messagesByContact[active.id] ?? []) : []
  const visibleThread = thread
  // Messages that arrive after the chat was opened slide in; the ones already there don't.
  const openedAt = useMemo(() => Date.now(), [active?.id])
  // A note about one chat (scheduled, copied, canceled) does not follow you to the next chat.
  useEffect(() => {
    setScheduleOpen(false)
    setInfoNote('')
  }, [active?.id])
  const pinGate = useRef<HTMLFormElement>(null)
  const matches = useMemo(() => {
    const needle = threadQuery.trim().toLowerCase()
    if (!needle) return [] as string[]
    return thread.filter((message) => (message.text || message.filename || '').toLowerCase().includes(needle)).map((message) => message.id)
  }, [thread, threadQuery])

  const gridItems = useMemo(() => {
    if (!mediaGrid) return [] as ChatMessage[]
    const seen = new Set<string>()
    const items: ChatMessage[] = []
    for (const rows of Object.values(messagesByContact)) {
      for (const message of rows) {
        if (!message.media || seen.has(message.media)) continue
        const gif =
          Boolean(message.gif) ||
          message.media.startsWith('data:image/gif') ||
          (message.filename || '').toLowerCase().endsWith('.gif')
        const keep = mediaGrid === 'sticker' ? message.kind === 'sticker' : gif
        if (!keep) continue
        seen.add(message.media)
        items.push(message)
      }
    }
    return items.slice(-24).reverse()
  }, [mediaGrid, messagesByContact])

  const pinnedMessage = [...thread].reverse().find((message) => message.pinned || (pinnedByContact[active?.id || ''] ?? []).includes(message.id))

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const list = lists.find((item) => item.id === listFilter)
    return contacts
      .filter((contact) => (showArchived ? contact.archived : !contact.archived))
      .filter((contact) => {
        if (list) return list.contactIds.includes(contact.id)
        if (listFilter === 'unread') return (contact.unread ?? 0) > 0
        if (listFilter === 'today') return contact.lastAt >= startOfToday()
        if (listFilter === 'pinned') return Boolean(contact.pinned)
        if (listFilter === 'groups') return contact.isGroup
        return true
      })
      .filter((contact) => !needle || contact.name.toLowerCase().includes(needle) || contact.phone.includes(needle))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastAt - a.lastAt)
  }, [contacts, query, listFilter, lists, showArchived])

  // Counts for the filter pills and the left bar (archived chats don't count, like WhatsApp).
  const unreadChats = contacts.filter((contact) => !contact.archived && (contact.unread ?? 0) > 0).length
  const groupChats = contacts.filter((contact) => !contact.archived && contact.isGroup).length

  const newestId = thread.at(-1)?.id
  useEffect(() => {
    const node = scroller.current
    if (!node) return
    if (pendingOlder.current) {
      node.scrollTop = Math.max(0, node.scrollHeight - olderHeight.current)
      pendingOlder.current = false
      loadingOlder.current = false
      return
    }
    if (!threadQuery && !jumpId) node.scrollTop = node.scrollHeight
    // phoneView: on a phone the chat was hidden while the list showed, so it needs scrolling down again.
  }, [newestId, thread.length, activeContactId, threadQuery, active?.typing, phoneView])

  const draftContact = useRef<string | null>(null)
  useEffect(() => {
    if (draftContact.current) {
      drafts.current[draftContact.current] = draftRef.current
      saveDrafts(drafts.current)
    }
    draftContact.current = activeContactId
    const saved = activeContactId ? drafts.current[activeContactId] || '' : ''
    draftRef.current = saved
    setDraft(saved)
    setInfoOpen(false)
    setSearchOpen(false)
    setThreadQuery('')
    setProfile(emptyProfile)
    setMenuOpen(false)
    setSelecting(false)
    setPickedIds([])
    setReplyTo(null)
    setMentions([])
    setEmojiOpen(false)
    setMenuMessage(null)
    setCallNote(null)
    setPinDraft('')
    setPinError('')
    noMore.current = false
  }, [activeContactId, setPickedIds, setReplyTo])

  useEffect(() => {
    if (!activeContactId || draftContact.current !== activeContactId) return
    draftRef.current = draft
    drafts.current[activeContactId] = draft
    saveDrafts(drafts.current)
  }, [draft, activeContactId])

  useEffect(() => {
    if (!activeContactId || !draft.trim()) return
    sendTyping(activeContactId, true)
    const timer = window.setTimeout(() => sendTyping(activeContactId, false), 1600)
    return () => window.clearTimeout(timer)
  }, [draft, activeContactId, sendTyping])

  useEffect(() => {
    const needle = query.trim()
    if (needle.length < 2) {
      setHits([])
      return
    }
    const timer = window.setTimeout(() => {
      void searchAll(needle).then(setHits)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [query, searchAll])

  useEffect(() => {
    setMatchAt(0)
  }, [threadQuery, activeContactId])

  useEffect(() => {
    const id = jumpId || matches[matchAt]
    if (!id || !threadQuery && !jumpId) return
    document.getElementById(`msg-${id}`)?.scrollIntoView({ block: 'center' })
    if (jumpId) setJumpId(null)
  }, [jumpId, matchAt, matches, thread, threadQuery])

  const mentionMatch = draft.match(/(^|\s)@([^\n@]*)$/)
  const mentionQuery = mentionMatch ? mentionMatch[2] ?? '' : null
  useEffect(() => {
    if (mentionQuery === null || !active?.isGroup || profile.participants.length) return
    void loadProfile(active.id).then(setProfile)
  }, [mentionQuery, active?.id, active?.isGroup, loadProfile, profile.participants.length])

  useEffect(() => {
    if (!browseRequest) return
    setShowArchived(false)
    setListFilter(browseRequest.mode)
  }, [browseRequest])

  useEffect(() => {
    setHitAt(0)
  }, [query])

  useEffect(() => {
    function allowFileDrop(event: DragEvent) {
      if (![...(event.dataTransfer?.types || [])].includes('Files')) return
      event.preventDefault()
    }
    window.addEventListener('dragover', allowFileDrop)
    window.addEventListener('drop', allowFileDrop)
    return () => {
      window.removeEventListener('dragover', allowFileDrop)
      window.removeEventListener('drop', allowFileDrop)
    }
  }, [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        listSearchRef.current?.focus()
        listSearchRef.current?.select()
        return
      }
      if (event.key !== 'Escape') return
      if (lockSetup) setLockSetup(false)
      else if (mediaGrid) setMediaGrid(null)
      else if (statusOpen) setStatusOpen(false)
      else if (newChatOpen) setNewChatOpen(false)
      else if (menuMessage) setMenuMessage(null)
      else if (attachOpen) setAttachOpen(false)
      else if (emojiOpen) setEmojiOpen(false)
      else if (menuOpen) setMenuOpen(false)
      else if (infoOpen) setInfoOpen(false)
      else if (searchOpen) {
        setSearchOpen(false)
        setThreadQuery('')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [attachOpen, emojiOpen, infoOpen, lockSetup, mediaGrid, menuMessage, menuOpen, newChatOpen, searchOpen, statusOpen])

  useEffect(() => {
    if (!uiRequest) return
    if (uiRequest.kind === 'close') {
      setActiveContactId(null)
      return
    }
    if (uiRequest.contactId !== activeContactId) setActiveContactId(uiRequest.contactId)
    if (uiRequest.kind === 'search') {
      setSearchOpen(true)
      if (uiRequest.detail) setThreadQuery(uiRequest.detail)
    }
    if (uiRequest.kind === 'select') setSelecting(true)
    if (uiRequest.kind === 'export') void downloadFull(uiRequest.contactId)
    if (uiRequest.kind === 'theme') applyTheme(uiRequest.detail)
    if (uiRequest.kind === 'lock') void toggleLock()
    if (uiRequest.kind === 'report') void sendReport()
    if (uiRequest.kind === 'info') {
      setInfoOpen(true)
      setInfoLoading(true)
      void loadProfile(uiRequest.contactId)
        .then(setProfile)
        .finally(() => setInfoLoading(false))
    }
  }, [uiRequest])

  function onCanvasScroll() {
    const node = scroller.current
    if (!node || !active || loadingOlder.current || threadQuery) return
    if (noMore.current || node.scrollHeight <= node.clientHeight + 8 || node.scrollTop > 48) return
    const oldest = thread[0]
    if (!oldest) return
    loadingOlder.current = true
    olderHeight.current = node.scrollHeight
    pendingOlder.current = true
    const known = thread.length
    void loadEarlier(active.id, oldest.at)
      .then((total) => {
        if (total <= known) {
          noMore.current = true
          pendingOlder.current = false
          loadingOlder.current = false
        }
      })
      .catch(() => {
        pendingOlder.current = false
        loadingOlder.current = false
      })
  }

  function fileKind(picked: File, force?: 'sticker' | 'gif') {
    if (force) return force
    const name = picked.name.toLowerCase()
    const type = picked.type.toLowerCase()
    if (type === 'image/gif' || name.endsWith('.gif')) return 'gif' as const
    if (type.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/.test(name)) return 'video' as const
    if (type.startsWith('audio/') || /\.(mp3|ogg|wav|m4a|opus)$/.test(name)) return 'audio' as const
    if (type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|heic|heif)$/.test(name)) return 'photo' as const
    return 'document' as const
  }

  function openComputerFiles() {
    const input = attachRef.current
    if (!input) return
    input.accept = 'image/*,video/*,audio/*,application/pdf,.png,.jpg,.jpeg,.webp,.gif,.heic,.bmp,.mp4,.mov,.pdf,.doc,.docx,.txt'
    input.click()
  }

  async function onAttach(picked: File | undefined, force?: 'sticker' | 'gif') {
    if (!picked) return
    if (!active) {
      setAttachError(t('Abra uma conversa antes de soltar a imagem.'))
      return
    }
    if (sending) return
    if (picked.size > 20 * 1024 * 1024) {
      setAttachError(t('Arquivo grande demais. O limite é 20 MB.'))
      return
    }
    setAttachError('')
    let data = ''
    try {
      data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(picked)
      })
    } catch {
      setAttachError(t('Não deu para ler esse arquivo do notebook.'))
      return
    }
    if (!data) {
      setAttachError(t('O arquivo veio vazio.'))
      return
    }
    const kind = fileKind(picked, force)
    const mimetype = picked.type || (kind === 'photo' ? 'image/jpeg' : kind === 'gif' ? 'image/gif' : 'application/octet-stream')
    setSending(true)
    try {
      await sendFile({ name: picked.name, mimetype, data }, kind, draft.trim())
      setDraft('')
    } catch (error) {
      setAttachError(error instanceof Error ? error.message : t('Não deu para enviar a imagem.'))
    } finally {
      setSending(false)
    }
  }

  async function toggleMic() {
    if (!active || sending) return
    if (recording && recorder.current) {
      recorder.current.stop()
      setRecording(false)
      return
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (error) {
      console.error(error)
      return
    }
    const media = new MediaRecorder(stream)
    recordChunks.current = []
    media.ondataavailable = (event) => {
      if (event.data.size) recordChunks.current.push(event.data)
    }
    media.onstop = () => {
      stream.getTracks().forEach((track) => track.stop())
      const blob = new Blob(recordChunks.current, { type: media.mimeType || 'audio/webm' })
      const reader = new FileReader()
      reader.onload = () => {
        const data = String(reader.result || '').split(',')[1] || ''
        sendFile({ name: 'audio.webm', mimetype: blob.type || 'audio/webm', data }, 'audio').catch((error: unknown) =>
          setAttachError(error instanceof Error ? error.message : t('Não deu para enviar o áudio.')),
        )
      }
      reader.readAsDataURL(blob)
    }
    recorder.current = media
    media.start()
    setRecording(true)
  }

  async function handleSend() {
    if (!draft.trim() || sending) return
    // The message shows in the thread at once with a clock, so the box is free for the next one.
    const text = draft
    const tagged = mentions
    const sentTo = activeContactId
    setDraft('')
    setMentions([])
    setEmojiOpen(false)
    setAttachError('')
    try {
      await sendInChat(text, tagged)
    } catch (error) {
      setAttachError(error instanceof Error ? error.message : t('Não deu para enviar a mensagem.'))
      // Give the text back so nothing is lost, unless the person already moved on.
      if (draftContact.current === sentTo) {
        setDraft((current) => current || text)
        setMentions((current) => (current.length ? current : tagged))
      }
    }
  }

  /** The clock menu: the text in the box goes out at `at` instead of now. */
  async function scheduleDraft(at: number) {
    if (!active || !draft.trim()) return
    setScheduleOpen(false)
    setAttachError('')
    try {
      await scheduleMessage([active.id], draft.trim(), at)
      setDraft('')
      setMentions([])
      setInfoNote(t('Mensagem agendada para {when}.', { when: describeWhen(at, language()) }))
    } catch (error) {
      setAttachError(error instanceof Error ? error.message : t('Não deu para agendar'))
    }
  }

  async function downloadFull(contactId: string) {
    const contact = contacts.find((item) => item.id === contactId)
    const rows = await exportFull(contactId)
    downloadBlob(`${contact?.name || t('conversa')}.html`, chatExportHtml(contact?.name || t('Conversa'), rows), 'text/html;charset=utf-8')
  }

  function applyTheme(detail?: string) {
    const order = ['default', 'doodle', 'green', 'sand'] as const
    const next = order.includes(detail as (typeof order)[number])
      ? (detail as (typeof order)[number])
      : order[(order.indexOf(theme) + 1) % order.length]!
    setTheme(next)
    const names = { default: t('Tema escuro.'), doodle: t('Tema desenhado.'), green: t('Tema verde.'), sand: t('Tema areia.') }
    if (active) noteCommand(t('Tema da conversa'), names[next], [active.id])
  }

  async function toggleLock() {
    if (!active) return
    if (lockedIds.includes(active.id)) {
      const pin = window.prompt(t('PIN de 4 dígitos para destravar')) || ''
      if (!unlockChat(active.id, pin)) noteCommand(t('Travar conversa'), t('PIN incorreto.'), [active.id])
      else {
        setUnlocked((current) => current.filter((id) => id !== active.id))
        noteCommand(t('Travar conversa'), t('Conversa destravada.'), [active.id])
      }
      return
    }
    const pin = window.prompt(t('Crie um PIN de 4 dígitos para travar esta conversa')) || ''
    if (!lockChat(active.id, pin)) noteCommand(t('Travar conversa'), t('Use 4 dígitos. Se já existe um PIN, ele precisa ser o mesmo.'), [active.id])
    else noteCommand(t('Travar conversa'), t('Conversa travada neste aparelho.'), [active.id])
  }

  async function sendReport() {
    if (!active) return
    try {
      const message = await reportChat(active.id)
      noteCommand(t('Denunciar'), message, [active.id])
    } catch (error) {
      noteCommand(t('Denunciar'), error instanceof Error ? error.message : t('Falha ao denunciar'), [active.id])
    }
  }

  function runMenu(label: string, action: CommandAction | 'local', detail?: string, local?: keyof typeof LOCAL_NOTES) {
    if (!active) return
    setMenuOpen(false)
    if (local === 'theme') {
      applyTheme(detail)
      return
    }
    if (local === 'lock') {
      void toggleLock()
      return
    }
    if (local === 'report') {
      void sendReport()
      return
    }
    if (local) {
      if (local === 'info' || local === 'search' || local === 'close' || local === 'export' || local === 'select') {
        requestUi(local, active.id)
      }
      noteCommand(label, LOCAL_NOTES[local], [active.id])
      return
    }
    void runCommand({ type: action as CommandAction, contactIds: [active.id], text: detail })
  }

  async function openInfo() {
    if (!active) return
    setInfoOpen(true)
    setInfoLoading(true)
    try {
      setProfile(await loadProfile(active.id))
    } finally {
      setInfoLoading(false)
    }
  }

  /** Calls aren't real yet: the server makes a test link, shown in a note above the message box. */
  async function startCall(video: boolean) {
    if (!active) return
    const result = await placeCall(active.id, video)
    setCallNote({ message: result.message || result.error || t('Chamada'), link: result.link })
  }

  /** Locks the app with the saved PIN, or asks for a new PIN the first time. */
  function lockNow() {
    const existing = savedPin()
    if (existing) {
      lockApp(existing)
      return
    }
    setLockSetup(true)
  }

  /** In selection mode, a click picks or unpicks a message. A message still sending can't be picked. */
  function togglePicked(message: ChatMessage) {
    if (!selecting || isLocalMessage(message)) return
    setPickedIds((current) =>
      current.includes(message.id) ? current.filter((id) => id !== message.id) : [...current, message.id],
    )
  }

  /** Who wrote an incoming message, as a picture: the contact in a chat, each member in a group. */
  function senderAvatar(message: ChatMessage) {
    if (message.fromMe || !active) return undefined
    if (!active.isGroup) return { initials: active.initials, color: active.color, photo: photos[active.id] }
    const id = message.authorId
    if (!id) return undefined
    const known = contacts.find((contact) => contact.id === id)
    return {
      initials: known?.initials ?? initialsOf(message.authorName || known?.name || '?'),
      color: known?.color ?? colorFor(id),
      photo: photos[id],
    }
  }

  function openMessageMenu(message: ChatMessage, x: number, y: number) {
    // Still sending: the server doesn't know this message yet, so there's nothing to reply, react or delete.
    if (isLocalMessage(message)) return
    setMenuMessage(message)
    setMenuPos({ x, y })
  }

  function openPerson(person: Pick<Participant, 'id' | 'name' | 'phone'>, isGroup = false) {
    const known = contacts.find((contact) => contact.id === person.id)
    const next: Contact = known ?? {
      id: person.id,
      name: person.name,
      phone: person.phone,
      initials: initialsOf(person.name),
      color: colorFor(person.id),
      lastSeen: '',
      lastAt: 0,
      isGroup,
    }
    setPinned(next)
    setActiveContactId(person.id)
    setInfoOpen(false)
  }

  const mentionPeople = (active?.isGroup && profile.participants.length ? profile.participants : contacts)
    .filter((person) => mentionQuery === null || person.name.toLowerCase().includes(mentionQuery.toLowerCase()))
    .slice(0, 6)

  function pickMention(person: { id: string; name: string }) {
    if (!mentionMatch) return
    const start = draft.lastIndexOf('@')
    setDraft(`${draft.slice(0, start)}@${person.name} `)
    setMentions((current) => (current.includes(person.id) ? current : [...current, person.id]))
  }

  return (
    <section className="chat">
      <NavRail
        unreadChats={unreadChats}
        onChats={() => {
          setShowArchived(false)
          setListFilter('all')
          setQuery('')
        }}
        onStatus={() => setStatusOpen(true)}
        onLock={lockNow}
      />
      <aside className="chat-list">
        <header className="list-head">
          <h1>Arachat</h1>
          <button
            type="button"
            className="round-btn is-accent"
            aria-label={t('Nova conversa')}
            title={t('Nova conversa')}
            onClick={() => setNewChatOpen(true)}
          >
            <PlusIcon size={22} />
          </button>
        </header>
        {!online ? (
          <p className="offline-banner" role="status">
            {t('Sem conexão com o servidor. Tentando reconectar…')}
          </p>
        ) : null}
        <div className="chat-search">
          <label className="chat-search-box">
            <SearchIcon size={16} />
            <input
              ref={listSearchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('Pesquisar conversas e mensagens')}
              onKeyDown={(event) => {
                if (!hits.length) return
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  setHitAt((index) => (index + 1) % hits.length)
                }
                if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  setHitAt((index) => (index - 1 + hits.length) % hits.length)
                }
                if (event.key === 'Enter') {
                  const hit = hits[hitAt]
                  if (!hit) return
                  event.preventDefault()
                  setActiveContactId(hit.contactId)
                  setSearchOpen(true)
                  setThreadQuery(hit.text.slice(0, 40))
                  setJumpId(hit.messageId)
                }
              }}
            />
          </label>
        </div>
        <div className="chat-filters" role="toolbar" aria-label={t('Filtrar conversas')}>
          {(
            [
              ['all', t('Todas'), 0],
              ['unread', t('Não lidas'), unreadChats],
              ['pinned', t('Favoritos'), 0],
              ['groups', t('Grupos'), groupChats],
              ['today', t('Hoje'), 0],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              className={listFilter === id && !showArchived ? 'is-on' : ''}
              aria-pressed={listFilter === id && !showArchived}
              onClick={() => {
                setShowArchived(false)
                setListFilter(id)
              }}
            >
              {label}
              {count ? <em>{count}</em> : null}
            </button>
          ))}
          {lists.map((list) => (
            <button
              key={list.id}
              type="button"
              className={listFilter === list.id && !showArchived ? 'is-on' : ''}
              aria-pressed={listFilter === list.id && !showArchived}
              onClick={() => {
                setShowArchived(false)
                setListFilter(list.id)
              }}
            >
              {list.name}
            </button>
          ))}
          <button type="button" className={showArchived ? 'is-on' : ''} aria-pressed={showArchived} onClick={() => setShowArchived((open) => !open)}>
            {t('Arquivadas')}
          </button>
        </div>
        <div className="chat-rows">
          {!ready ? (
            <WebLoader label={t('Conectando ao servidor do Arachat…')} />
          ) : contacts.length === 0 ? (
            <WebLoader label={t('Carregando conversas…')} />
          ) : filtered.length === 0 ? (
            <p className="list-hint">{t('Nenhuma conversa aqui.')}</p>
          ) : (
            filtered.map((contact) => (
              <ChatRow
                key={contact.id}
                contact={contact}
                photo={photos[contact.id]}
                last={messagesByContact[contact.id]?.at(-1)}
                selected={contact.id === activeContactId}
                onOpen={() => setActiveContactId(contact.id)}
              />
            ))
          )}
        </div>
        {hits.length ? (
          <div className="search-hits">
            {hits.map((hit, index) => (
              <button
                key={`${hit.contactId}-${hit.messageId}`}
                type="button"
                className={index === hitAt ? 'is-active' : ''}
                onMouseEnter={() => setHitAt(index)}
                onClick={() => {
                  setActiveContactId(hit.contactId)
                  setSearchOpen(true)
                  setThreadQuery(hit.text.slice(0, 40))
                  setJumpId(hit.messageId)
                }}
              >
                <strong>{hit.contactName || t('Conversa')}</strong>
                <span>{hit.text}</span>
              </button>
            ))}
          </div>
        ) : null}
      </aside>

      <div
        className={`chat-thread theme-${theme} ${dragging ? 'is-drag' : ''}`}
        onDragEnter={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          dragDepth.current += 1
          setDragging(true)
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          setDragging(true)
        }}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1)
          if (dragDepth.current === 0) setDragging(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          dragDepth.current = 0
          setDragging(false)
          void onAttach(event.dataTransfer.files[0])
        }}
      >
        {!ready ? (
          <div className="connect-screen">
            <HangingSpider size={96} />
            <h1>Arachat</h1>
            <p>{t('Conectando ao servidor...')}</p>
          </div>
        ) : active ? (
          <>
            <header className="chat-thread-head">
              {/* Only on phones (phone.css): back to the chat list or the Assistente. */}
              <button type="button" className="icon-btn thread-back" aria-label={t('Voltar')} title={t('Voltar')} onClick={phoneBack}>
                <BackIcon />
              </button>
              <button type="button" className="thread-identity" onClick={() => void openInfo()}>
                <Avatar contact={{ ...active, photo: photos[active.id] }} size={40} />
                <div className="chat-thread-meta">
                  <strong>{active.name}</strong>
                  <span className={active.typing || active.online ? 'is-live' : ''}>
                    {active.typing
                      ? active.typing
                      : active.isGroup
                      ? profile.participants.length
                        ? t('{count} participantes', { count: profile.participants.length })
                        : t('toque para ver os dados do grupo')
                      : active.online
                        ? t('online')
                        : active.lastSeen || active.phone}
                  </span>
                </div>
              </button>
              <div className="thread-actions">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('Chamada de vídeo')}
                  title={t('Chamada de vídeo')}
                  onClick={() => void startCall(true)}
                >
                  <VideoIcon />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('Chamada de voz')}
                  title={t('Chamada de voz')}
                  onClick={() => void startCall(false)}
                >
                  <PhoneIcon />
                </button>
                <span className="thread-actions-gap" aria-hidden="true" />
                <button
                  type="button"
                  className={`icon-btn thread-search-btn ${searchOpen ? 'is-on' : ''}`}
                  aria-label={t('Pesquisar na conversa')}
                  title={t('Pesquisar na conversa')}
                  aria-pressed={searchOpen}
                  onClick={() => setSearchOpen((open) => !open)}
                >
                  <SearchSmallIcon size={20} />
                </button>
                <button
                  type="button"
                  className={`icon-btn ${menuOpen ? 'is-on' : ''}`}
                  aria-label={t('Opções da conversa')}
                  title={t('Opções da conversa')}
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((open) => !open)}
                >
                  <DotsIcon />
                </button>
              </div>
            </header>
            {menuOpen ? (
              <ThreadMenu
                locked={lockedIds.includes(active.id)}
                onRun={runMenu}
                onAddToList={() => {
                  const name = window.prompt(t('Nome da lista'))
                  setMenuOpen(false)
                  if (name?.trim()) void runCommand({ type: 'label', contactIds: [active.id], text: name.trim() })
                }}
                onCall={(video) => {
                  setMenuOpen(false)
                  void startCall(video)
                }}
              />
            ) : null}
            {pinnedMessage ? (
              <button
                type="button"
                className="pin-banner"
                onClick={() => setJumpId(pinnedMessage.id)}
              >
                <strong>{t('Mensagem fixada')}</strong>
                <span>{(pinnedMessage.text || pinnedMessage.filename || pinnedMessage.kind || t('mensagem')).slice(0, 90)}</span>
              </button>
            ) : null}
            {searchOpen ? (
              <div className="thread-search">
                <SearchIcon size={16} />
                <input
                  ref={threadSearchRef}
                  value={threadQuery}
                  onChange={(event) => setThreadQuery(event.target.value)}
                  placeholder={t('Pesquisar nesta conversa')}
                  autoFocus
                  onKeyDown={(event) => {
                    if (!matches.length) return
                    if (event.key === 'ArrowDown') {
                      event.preventDefault()
                      setMatchAt((index) => (index + 1) % matches.length)
                    }
                    if (event.key === 'ArrowUp') {
                      event.preventDefault()
                      setMatchAt((index) => (index - 1 + matches.length) % matches.length)
                    }
                  }}
                />
                {matches.length ? (
                  <>
                    <span>{matchAt + 1}/{matches.length}</span>
                    <button type="button" onClick={() => setMatchAt((index) => (index - 1 + matches.length) % matches.length)}>{t('Anterior')}</button>
                    <button type="button" onClick={() => setMatchAt((index) => (index + 1) % matches.length)}>{t('Próxima')}</button>
                  </>
                ) : null}
              </div>
            ) : null}
            <div className="chat-canvas" ref={scroller} onScroll={onCanvasScroll}>
              {lockedIds.includes(active.id) && !unlocked.includes(active.id) ? (
                <form
                  ref={pinGate}
                  className="lock-gate"
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (!unlockPin(pinDraft)) {
                      setPinError(t('PIN errado. Confira e tente de novo.'))
                      shake(pinGate.current?.querySelector('input'))
                      return
                    }
                    setUnlocked((current) => [...current, active.id])
                    setPinError('')
                    setPinDraft('')
                  }}
                >
                  <strong>{t('Conversa travada')}</strong>
                  <input value={pinDraft} onChange={(event) => setPinDraft(event.target.value)} inputMode="numeric" maxLength={4} placeholder={t('PIN de 4 dígitos')} />
                  {pinError ? <em>{pinError}</em> : null}
                  <button type="submit">{t('Abrir')}</button>
                </form>
              ) : threadDays(visibleThread).map((day) => (
                <section key={day.key} className="day-group">
                  <div className="day-pill" role="separator">
                    {day.label}
                  </div>
                  {day.rows.map(({ message, groupStart }) => (
                    <MessageBubble
                      key={message.key ?? message.id}
                      message={message}
                      groupStart={groupStart}
                      avatar={senderAvatar(message)}
                      isGroup={Boolean(active.isGroup)}
                      openedAt={openedAt}
                      picked={pickedIds.includes(message.id)}
                      hit={matches[matchAt] === message.id}
                      onClick={() => togglePicked(message)}
                      onMenu={(x, y) => openMessageMenu(message, x, y)}
                      onOpenAuthor={openPerson}
                      onVote={(optionIds) => votePoll(active.id, message.id, optionIds)}
                      onFetchMedia={() => void fetchMedia(active.id, message.id)}
                    />
                  ))}
                </section>
              ))}
              {active.typing && !(lockedIds.includes(active.id) && !unlocked.includes(active.id)) ? (
                <div className="bubble-row is-in is-first is-new" aria-label={active.typing}>
                  <span className="bubble-avatar" aria-hidden="true">
                    {active.isGroup ? null : <Avatar contact={{ ...active, photo: photos[active.id] }} size={30} />}
                  </span>
                  <div className="bubble in typing-bubble">
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
              ) : null}
            </div>
            {dragging ? <div className="drop-veil">{t('Solte a imagem para enviar')}</div> : null}
            <div className="composer-area">
              {selecting ? (
                <SelectionBar
                  chatId={active.id}
                  thread={thread}
                  pickedIds={pickedIds}
                  contacts={contacts}
                  runCommand={runCommand}
                  fetchMedia={fetchMedia}
                  readMessageInfo={readMessageInfo}
                  onReply={(message) => setReplyTo({ id: message.id, preview: replyPreview(message) })}
                  onNote={setInfoNote}
                  onDone={() => {
                    setSelecting(false)
                    setPickedIds([])
                  }}
                />
              ) : null}
              {replyTo ? (
                <div className="reply-bar">
                  <div>
                    <strong>{t('Respondendo')}</strong>
                    <span>{replyTo.preview}</span>
                  </div>
                  <button type="button" className="icon-btn" aria-label={t('Cancelar a resposta')} title={t('Cancelar a resposta')} onClick={() => setReplyTo(null)}>
                    <CloseIcon size={14} />
                  </button>
                </div>
              ) : null}
              {mentionQuery !== null && mentionPeople.length ? (
                <div className="mention-list">
                  {mentionPeople.map((person) => (
                    <button key={person.id} type="button" onClick={() => pickMention(person)}>
                      {person.name}
                    </button>
                  ))}
                </div>
              ) : null}
              {attachOpen || emojiOpen ? (
                // A click anywhere else closes the 📎 menu and the emoji box, like WhatsApp.
                <button
                  type="button"
                  className="scrim"
                  aria-label={t('Fechar')}
                  onClick={() => {
                    setAttachOpen(false)
                    setEmojiOpen(false)
                  }}
                />
              ) : null}
              {emojiOpen ? (
                <div className="emoji-pop" role="dialog" aria-label={t('Emojis')}>
                  {EMOJIS.map((emoji) => (
                    <button key={emoji} type="button" onClick={() => setDraft((current) => `${current}${emoji}`)}>
                      {emoji}
                    </button>
                  ))}
                </div>
              ) : null}
              <ScheduledList
                items={scheduled.filter((item) => item.contactId === active.id)}
                onCancel={(id) =>
                  void cancelScheduled(id)
                    .then(() => setInfoNote(t('Mensagem agendada cancelada.')))
                    .catch((error: unknown) => setAttachError(error instanceof Error ? error.message : t('Não deu para cancelar')))
                }
              />
              {!draft.trim() && !replyTo && !selecting ? (
                <SmartReplies
                  chatId={active.id}
                  thread={thread}
                  aiReady={Boolean(aiSettings?.ready)}
                  onPick={(text) => {
                    setDraft(text)
                    composerInput.current?.focus()
                  }}
                />
              ) : null}
              {scheduleOpen && draft.trim() ? <SchedulePicker onPick={(at) => void scheduleDraft(at)} onClose={() => setScheduleOpen(false)} /> : null}
              {infoNote ? <p className="composer-note">{infoNote}</p> : null}
              {callNote ? (
                <div className="call-note">
                  <span>{callNote.message}</span>
                  {callNote.link ? (
                    <button
                      type="button"
                      onClick={() =>
                        sendInChat(callNote.link || '').catch((error: unknown) =>
                          setAttachError(error instanceof Error ? error.message : t('Não deu para enviar o link.')),
                        )
                      }
                    >
                      {t('Enviar link')}
                    </button>
                  ) : null}
                  <button type="button" onClick={() => setCallNote(null)}>{t('Fechar')}</button>
                </div>
              ) : null}
              {attachOpen ? (
                <div className="attach-menu" role="menu" aria-label={t('O que anexar')}>
                  <button type="button" role="menuitem" onClick={() => { setAttachOpen(false); openComputerFiles() }}>
                    <i className="is-photo"><ImageIcon size={18} /></i>
                    {t('Foto, vídeo ou documento')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const text = window.prompt(t('Enquete: Pergunta | opção 1 | opção 2'))
                      setAttachOpen(false)
                      if (text?.includes('|')) void runCommand({ type: 'poll', contactIds: [active.id], text })
                    }}
                  >
                    <i className="is-poll"><ListIcon size={18} /></i>
                    {t('Enquete')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const name = window.prompt(t('Nome do contato'))
                      const phone = window.prompt(t('Telefone com DDD'))
                      setAttachOpen(false)
                      if (name && phone) void runCommand({ type: 'contact', contactIds: [active.id], text: `${name}|${phone}` })
                    }}
                  >
                    <i className="is-contact"><ContactCardIcon size={18} /></i>
                    {t('Contato')}
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setAttachOpen(false); setMediaGrid('sticker') }}>
                    <i className="is-sticker"><SmileIcon size={18} /></i>
                    {t('Figurinha')}
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setAttachOpen(false); setMediaGrid('gif') }}>
                    <i className="is-gif">GIF</i>
                    GIF
                  </button>
                </div>
              ) : null}
              {mediaGrid ? (
                <div className="media-grid">
                  <header>
                    <strong>{mediaGrid === 'sticker' ? t('Figurinhas') : 'GIFs'}</strong>
                    <button
                      type="button"
                      onClick={() => {
                        attachRef.current?.setAttribute('accept', mediaGrid === 'sticker' ? 'image/webp,image/png' : 'image/gif,video/mp4')
                        attachRef.current?.click()
                      }}
                    >
                      {t('Do arquivo')}
                    </button>
                    <button type="button" onClick={() => setMediaGrid(null)}>{t('Fechar')}</button>
                  </header>
                  {gridItems.length === 0 ? (
                    <p>
                      {mediaGrid === 'sticker'
                        ? t('Nada carregado ainda. Use “Do arquivo” ou abra uma conversa que já tenha figurinha.')
                        : t('Nada carregado ainda. Use “Do arquivo” ou abra uma conversa que já tenha GIF.')}
                    </p>
                  ) : (
                    <div>
                      {gridItems.map((message) => (
                        <button
                          key={message.id}
                          type="button"
                          onClick={() => {
                            const file = fileFromMedia(message)
                            if (!file || !active) return
                            setMediaGrid(null)
                            setSending(true)
                            void sendFile(file, mediaGrid, draft.trim())
                              .then(() => setDraft(''))
                              .catch((error: unknown) =>
                                setAttachError(error instanceof Error ? error.message : t('Não deu para enviar o arquivo.')),
                              )
                              .finally(() => setSending(false))
                          }}
                        >
                          <img src={message.media} alt="" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
              {attachError ? <p className="attach-error">{attachError}</p> : null}
              <form
                className="chat-composer"
                onSubmit={(event) => {
                  event.preventDefault()
                  void handleSend()
                }}
                onPaste={(event) => {
                  const pasted = event.clipboardData.files[0]
                  if (pasted) {
                    event.preventDefault()
                    void onAttach(pasted)
                    return
                  }
                  const image = [...event.clipboardData.items].find((item) => item.type.startsWith('image/'))?.getAsFile()
                  if (!image) return
                  event.preventDefault()
                  void onAttach(image)
                }}
              >
                <div className="composer-pill">
                  <button
                    type="button"
                    className={`icon-btn ${attachOpen ? 'is-on' : ''}`}
                    aria-label={t('Anexar')}
                    title={t('Anexar')}
                    aria-expanded={attachOpen}
                    onClick={() => {
                      setEmojiOpen(false)
                      setAttachOpen((open) => !open)
                    }}
                  >
                    <AttachIcon />
                  </button>
                  <input
                    ref={attachRef}
                    className="file-input"
                    type="file"
                    accept="image/*,video/*,audio/*,application/pdf,.png,.jpg,.jpeg,.webp,.gif,.heic,.bmp"
                    onChange={(event) => {
                      const picked = event.target.files?.[0]
                      event.target.value = ''
                      const force = mediaGrid
                      setMediaGrid(null)
                      void onAttach(picked, force ?? undefined)
                    }}
                  />
                  <input
                    ref={composerInput}
                    className="composer-input"
                    aria-label={t('Mensagem')}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder={replyTo ? t('Escreva a resposta') : t('Mensagem')}
                  />
                  {draft.trim() && !replyTo ? (
                    <button
                      type="button"
                      className={`icon-btn ${scheduleOpen ? 'is-on' : ''}`}
                      aria-label={t('Agendar mensagem')}
                      title={t('Agendar mensagem')}
                      aria-expanded={scheduleOpen}
                      onClick={() => {
                        setAttachOpen(false)
                        setEmojiOpen(false)
                        setScheduleOpen((open) => !open)
                      }}
                    >
                      <ClockIcon />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={`icon-btn ${emojiOpen ? 'is-on' : ''}`}
                    aria-label="Emoji"
                    title="Emoji"
                    aria-expanded={emojiOpen}
                    onClick={() => {
                      setAttachOpen(false)
                      setEmojiOpen((open) => !open)
                    }}
                  >
                    <SmileIcon />
                  </button>
                </div>
                {draft.trim() ? (
                  <button type="submit" className="round-btn is-accent is-big" aria-label={t('Enviar')} title={t('Enviar')} disabled={sending}>
                    <SendIcon size={22} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`round-btn is-accent is-big ${recording ? 'is-recording' : ''}`}
                    aria-label={recording ? t('Parar e enviar o áudio') : t('Gravar áudio')}
                    title={recording ? t('Parar e enviar o áudio') : t('Gravar áudio')}
                    onClick={() => void toggleMic()}
                  >
                    <MicIcon />
                  </button>
                )}
              </form>
            </div>
            {infoOpen ? (
              <InfoPanel
                active={active}
                profile={profile}
                loading={infoLoading}
                photos={photos}
                contacts={contacts}
                groupAction={groupAction}
                onClose={() => setInfoOpen(false)}
                onSearch={() => {
                  setInfoOpen(false)
                  setSearchOpen(true)
                }}
                onJump={(messageId, text) => {
                  setJumpId(messageId)
                  setInfoOpen(false)
                  if (text !== undefined) setThreadQuery(text)
                }}
                onOpenPerson={openPerson}
              />
            ) : null}
          </>
        ) : (
          <div className="chat-empty">
            <HangingSpider size={96} />
            <h2>{t('Suas conversas')}</h2>
            <p>{t('Escolha uma conversa à esquerda, ou peça algo ao Assistente.')}</p>
          </div>
        )}
      </div>
      {menuMessage ? (
        <MessageMenu
          message={menuMessage}
          x={menuPos.x}
          y={menuPos.y}
          chatId={active?.id || menuMessage.contactId}
          runCommand={runCommand}
          fetchMedia={fetchMedia}
          readMessageInfo={readMessageInfo}
          onReply={(message) => setReplyTo({ id: message.id, preview: replyPreview(message) })}
          onSelect={(message) => {
            setPickedIds([message.id])
            setSelecting(true)
          }}
          onNote={setInfoNote}
          onClose={() => setMenuMessage(null)}
        />
      ) : null}
      {newChatOpen ? <NewChatModal openNumber={openNumber} onClose={() => setNewChatOpen(false)} /> : null}
      {lockSetup ? <LockSetupModal lockApp={lockApp} onClose={() => setLockSetup(false)} /> : null}
      {statusOpen ? <StatusPanel loadStatuses={loadStatuses} postStatus={postStatus} onClose={() => setStatusOpen(false)} /> : null}
    </section>
  )
}
