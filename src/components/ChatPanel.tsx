import { useEffect, useMemo, useRef, useState } from 'react'
import { colorFor, initialsOf } from '../format'
import {
  AttachIcon,
  DotsIcon,
  MessageIcon,
  MicIcon,
  SearchIcon,
  SearchSmallIcon,
  SendIcon,
  SmileIcon,
  StatusIcon,
} from '../icons'
import { startOfToday } from '../assist'
import { LOCAL_NOTES } from '../commands'
import { chatExportHtml, downloadBlob } from '../exportChat'
import { fileFromMedia } from '../messageText'
import { isLocalMessage, layoutThread } from '../messages'
import { loadDrafts, saveDrafts, savedPin } from '../local'
import { HangingSpider, WebLoader, shake } from '../Spider'
import { useStore } from '../store'
import { replyPreview } from '../messageActions'
import { Avatar } from './Avatar'
import { ChatRow } from './ChatRow'
import { InfoPanel } from './InfoPanel'
import { MessageBubble } from './MessageBubble'
import { MessageMenu } from './MessageMenu'
import { LockSetupModal, NewChatModal } from './Modals'
import { SelectionBar } from './SelectionBar'
import { StatusPanel } from './StatusPanel'
import { ThreadMenu } from './ThreadMenu'
import type { ChatMessage, ChatProfile, CommandAction, Contact, Participant } from '../types'

const EMOJIS = ['😀', '😁', '😂', '🤣', '😊', '😍', '😘', '😎', '🤔', '😅', '😭', '😡', '👍', '👎', '🙏', '👏', '🔥', '❤️', '💚', '✨', '🎉', '✅', '❌', '💯', '🤝', '😴', '🙄', '🥳', '😢', '🤗', '👀', '💬', '📷', '🎵', '⭐']

const emptyProfile: ChatProfile = {
  description: '',
  phone: '',
  muted: false,
  disappearing: 'Desligadas',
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

/** What the dot under my name says: the connection first, then the server's own state. */
function connectionOf(status: string, online: boolean) {
  if (!online) return { key: 'lost', label: 'reconectando...' }
  if (status === 'ready') return { key: 'ready', label: 'conectado' }
  if (status === 'connecting') return { key: 'connecting', label: 'conectando...' }
  if (status === 'offline') return { key: 'offline', label: 'offline' }
  return { key: 'idle', label: 'aguardando' }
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
    me,
    photos,
    logout,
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
  } = useStore()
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
  const connection = connectionOf(status, online)
  const listed = contacts.find((contact) => contact.id === activeContactId) ?? null
  const active = listed ?? (pinned?.id === activeContactId ? pinned : null)
  const thread = active ? (messagesByContact[active.id] ?? []) : []
  const visibleThread = thread
  // Messages that arrive after the chat was opened slide in; the ones already there don't.
  const openedAt = useMemo(() => Date.now(), [active?.id])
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
  }, [newestId, thread.length, activeContactId, threadQuery, active?.typing])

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
      setAttachError('Abra uma conversa antes de soltar a imagem.')
      return
    }
    if (sending) return
    if (picked.size > 20 * 1024 * 1024) {
      setAttachError('Arquivo grande demais. O limite é 20 MB.')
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
      setAttachError('Não deu para ler esse arquivo do notebook.')
      return
    }
    if (!data) {
      setAttachError('O arquivo veio vazio.')
      return
    }
    const kind = fileKind(picked, force)
    const mimetype = picked.type || (kind === 'photo' ? 'image/jpeg' : kind === 'gif' ? 'image/gif' : 'application/octet-stream')
    setSending(true)
    try {
      await sendFile({ name: picked.name, mimetype, data }, kind, draft.trim())
      setDraft('')
    } catch (error) {
      setAttachError(error instanceof Error ? error.message : 'Não deu para enviar a imagem.')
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
          setAttachError(error instanceof Error ? error.message : 'Não deu para enviar o áudio.'),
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
      setAttachError(error instanceof Error ? error.message : 'Não deu para enviar a mensagem.')
      // Give the text back so nothing is lost, unless the person already moved on.
      if (draftContact.current === sentTo) {
        setDraft((current) => current || text)
        setMentions((current) => (current.length ? current : tagged))
      }
    }
  }

  async function downloadFull(contactId: string) {
    const contact = contacts.find((item) => item.id === contactId)
    const rows = await exportFull(contactId)
    downloadBlob(`${contact?.name || 'conversa'}.html`, chatExportHtml(contact?.name || 'Conversa', rows), 'text/html;charset=utf-8')
  }

  function applyTheme(detail?: string) {
    const order = ['default', 'doodle', 'green', 'sand'] as const
    const next = order.includes(detail as (typeof order)[number])
      ? (detail as (typeof order)[number])
      : order[(order.indexOf(theme) + 1) % order.length]!
    setTheme(next)
    if (active) noteCommand('Tema da conversa', `Tema ${next === 'default' ? 'escuro' : next === 'doodle' ? 'desenhado' : next === 'green' ? 'verde' : 'areia'}.`, [active.id])
  }

  async function toggleLock() {
    if (!active) return
    if (lockedIds.includes(active.id)) {
      const pin = window.prompt('PIN de 4 dígitos para destravar') || ''
      if (!unlockChat(active.id, pin)) noteCommand('Travar conversa', 'PIN incorreto.', [active.id])
      else {
        setUnlocked((current) => current.filter((id) => id !== active.id))
        noteCommand('Travar conversa', 'Conversa destravada.', [active.id])
      }
      return
    }
    const pin = window.prompt('Crie um PIN de 4 dígitos para travar esta conversa') || ''
    if (!lockChat(active.id, pin)) noteCommand('Travar conversa', 'Use 4 dígitos. Se já existe um PIN, ele precisa ser o mesmo.', [active.id])
    else noteCommand('Travar conversa', 'Conversa travada neste aparelho.', [active.id])
  }

  async function sendReport() {
    if (!active) return
    try {
      const message = await reportChat(active.id)
      noteCommand('Denunciar', message, [active.id])
    } catch (error) {
      noteCommand('Denunciar', error instanceof Error ? error.message : 'Falha ao denunciar', [active.id])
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
      <aside className="chat-list">
        <header className="chat-list-head">
          {photos[me?.id || ''] ? (
            <img className="avatar me" src={photos[me?.id || '']} alt="" />
          ) : (
            <div className="avatar me">{me?.initials ?? 'AR'}</div>
          )}
          <div className="conn-meta">
            <strong>{me?.name ?? 'Arachat'}</strong>
            <span className={`conn-status is-${connection.key}`} role="status">
              <i />
              {connection.label}
            </span>
          </div>
          <div className="chat-list-actions">
            <button
              type="button"
              className="icon-btn"
              aria-label="Status"
              onClick={() => setStatusOpen(true)}
            >
              <StatusIcon />
            </button>
            <button type="button" className="icon-btn" aria-label="Nova conversa" onClick={() => setNewChatOpen(true)}>
              <MessageIcon />
            </button>
            {ready ? (
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  const existing = savedPin()
                  if (existing) {
                    lockApp(existing)
                    return
                  }
                  setLockSetup(true)
                }}
              >
                Travar
              </button>
            ) : null}
            {ready ? (
              <button type="button" className="text-btn" onClick={logout}>
                Sair
              </button>
            ) : null}
          </div>
        </header>
        <div className="chat-search">
          <label className="chat-search-box">
            <SearchIcon size={16} />
            <input
              ref={listSearchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Pesquisar ou começar uma nova conversa"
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
        <div className="chat-filters">
          {[
            ['all', 'Todas'],
            ['unread', 'Não lidas'],
            ['today', 'Hoje'],
            ['pinned', 'Favoritos'],
            ['groups', 'Grupos'],
          ].map(([id, label]) => (
            <button key={id} type="button" className={listFilter === id && !showArchived ? 'is-on' : ''} onClick={() => { setShowArchived(false); setListFilter(id!) }}>
              {label}
            </button>
          ))}
          {lists.map((list) => (
            <button key={list.id} type="button" className={listFilter === list.id ? 'is-on' : ''} onClick={() => { setShowArchived(false); setListFilter(list.id) }}>
              {list.name}
            </button>
          ))}
          <button type="button" className={showArchived ? 'is-on' : ''} onClick={() => setShowArchived((open) => !open)}>
            Arquivadas
          </button>
        </div>
        <div className="chat-rows">
          {!ready ? (
            <WebLoader label="Conectando ao servidor do Arachat…" />
          ) : contacts.length === 0 ? (
            <WebLoader label="Carregando conversas…" />
          ) : filtered.length === 0 ? (
            <p className="list-hint">Nenhuma conversa aqui.</p>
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
                <strong>{hit.contactName || 'Conversa'}</strong>
                <span>{hit.text}</span>
              </button>
            ))}
          </div>
        ) : null}
      </aside>

      <div
        className={`chat-thread ${dragging ? 'is-drag' : ''}`}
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
            <p>Conectando ao servidor...</p>
          </div>
        ) : active ? (
          <>
            <header className="chat-thread-head">
              <button type="button" className="thread-identity" onClick={() => void openInfo()}>
                <Avatar contact={{ ...active, photo: photos[active.id] }} size={40} />
                <div className="chat-thread-meta">
                  <strong>{active.name}</strong>
                  <span>
                    {active.typing
                      ? active.typing
                      : active.isGroup
                      ? profile.participants.length
                        ? `${profile.participants.length} participantes`
                        : 'ver dados do grupo'
                      : active.online
                        ? 'online'
                        : active.lastSeen || active.phone}
                  </span>
                </div>
              </button>
              <div className="chat-list-actions">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Pesquisar na conversa"
                  onClick={() => setSearchOpen((open) => !open)}
                >
                  <SearchSmallIcon size={20} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Opções da conversa"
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
                  const name = window.prompt('Nome da lista')
                  setMenuOpen(false)
                  if (name?.trim()) void runCommand({ type: 'label', contactIds: [active.id], text: name.trim() })
                }}
                onCall={(video) => {
                  setMenuOpen(false)
                  void placeCall(active.id, video).then((result) =>
                    setCallNote({ message: result.message || result.error || 'Chamada', link: result.link }),
                  )
                }}
              />
            ) : null}
            {pinnedMessage ? (
              <button
                type="button"
                className="pin-banner"
                onClick={() => setJumpId(pinnedMessage.id)}
              >
                <strong>Mensagem fixada</strong>
                <span>{(pinnedMessage.text || pinnedMessage.filename || pinnedMessage.kind || 'mensagem').slice(0, 90)}</span>
              </button>
            ) : null}
            {searchOpen ? (
              <div className="thread-search">
                <SearchIcon size={16} />
                <input
                  ref={threadSearchRef}
                  value={threadQuery}
                  onChange={(event) => setThreadQuery(event.target.value)}
                  placeholder="Pesquisar nesta conversa"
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
                    <button type="button" onClick={() => setMatchAt((index) => (index - 1 + matches.length) % matches.length)}>Anterior</button>
                    <button type="button" onClick={() => setMatchAt((index) => (index + 1) % matches.length)}>Próxima</button>
                  </>
                ) : null}
              </div>
            ) : null}
            <div className={`chat-canvas theme-${theme}`} ref={scroller} onScroll={onCanvasScroll}>
              {lockedIds.includes(active.id) && !unlocked.includes(active.id) ? (
                <form
                  ref={pinGate}
                  className="lock-gate"
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (!unlockPin(pinDraft)) {
                      setPinError('PIN errado. Confira e tente de novo.')
                      shake(pinGate.current?.querySelector('input'))
                      return
                    }
                    setUnlocked((current) => [...current, active.id])
                    setPinError('')
                    setPinDraft('')
                  }}
                >
                  <strong>Conversa travada</strong>
                  <input value={pinDraft} onChange={(event) => setPinDraft(event.target.value)} inputMode="numeric" maxLength={4} placeholder="PIN de 4 dígitos" />
                  {pinError ? <em>{pinError}</em> : null}
                  <button type="submit">Abrir</button>
                </form>
              ) : layoutThread(visibleThread).map((item) =>
                item.type === 'day' ? (
                  <div key={item.key} className="day-pill" role="separator">
                    {item.label}
                  </div>
                ) : (
                  <MessageBubble
                    key={item.message.key ?? item.message.id}
                    message={item.message}
                    groupStart={item.groupStart}
                    avatar={senderAvatar(item.message)}
                    isGroup={Boolean(active.isGroup)}
                    openedAt={openedAt}
                    picked={pickedIds.includes(item.message.id)}
                    hit={matches[matchAt] === item.message.id}
                    onClick={() => togglePicked(item.message)}
                    onMenu={(x, y) => openMessageMenu(item.message, x, y)}
                    onOpenAuthor={openPerson}
                    onVote={(optionIds) => votePoll(active.id, item.message.id, optionIds)}
                    onFetchMedia={() => void fetchMedia(active.id, item.message.id)}
                  />
                ),
              )}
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
                <span>Respondendo: {replyTo.preview}</span>
                <button type="button" onClick={() => setReplyTo(null)}>Cancelar</button>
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
            {emojiOpen ? (
              <div className="emoji-pop">
                {EMOJIS.map((emoji) => (
                  <button key={emoji} type="button" onClick={() => setDraft((current) => `${current}${emoji}`)}>
                    {emoji}
                  </button>
                ))}
              </div>
            ) : null}
            {infoNote ? <p className="list-hint">{infoNote}</p> : null}
            {callNote ? (
              <div className="call-note">
                <span>{callNote.message}</span>
                {callNote.link ? (
                  <button
                    type="button"
                    onClick={() =>
                      sendInChat(callNote.link || '').catch((error: unknown) =>
                        setAttachError(error instanceof Error ? error.message : 'Não deu para enviar o link.'),
                      )
                    }
                  >
                    Enviar link
                  </button>
                ) : null}
                <button type="button" onClick={() => setCallNote(null)}>Fechar</button>
              </div>
            ) : null}
            {attachOpen ? (
              <div className="attach-menu">
                <button type="button" onClick={() => { setAttachOpen(false); openComputerFiles() }}>Foto, vídeo ou documento</button>
                <button
                  type="button"
                  onClick={() => {
                    const text = window.prompt('Enquete: Pergunta | opção 1 | opção 2')
                    setAttachOpen(false)
                    if (text?.includes('|')) void runCommand({ type: 'poll', contactIds: [active.id], text })
                  }}
                >
                  Enquete
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const name = window.prompt('Nome do contato')
                    const phone = window.prompt('Telefone com DDD')
                    setAttachOpen(false)
                    if (name && phone) void runCommand({ type: 'contact', contactIds: [active.id], text: `${name}|${phone}` })
                  }}
                >
                  Contato
                </button>
                <button type="button" onClick={() => { setAttachOpen(false); setMediaGrid('sticker') }}>Figurinha</button>
                <button type="button" onClick={() => { setAttachOpen(false); setMediaGrid('gif') }}>GIF</button>
              </div>
            ) : null}
            {mediaGrid ? (
              <div className="media-grid">
                <header>
                  <strong>{mediaGrid === 'sticker' ? 'Figurinhas' : 'GIFs'}</strong>
                  <button
                    type="button"
                    onClick={() => {
                      attachRef.current?.setAttribute('accept', mediaGrid === 'sticker' ? 'image/webp,image/png' : 'image/gif,video/mp4')
                      attachRef.current?.click()
                    }}
                  >
                    Do arquivo
                  </button>
                  <button type="button" onClick={() => setMediaGrid(null)}>Fechar</button>
                </header>
                {gridItems.length === 0 ? (
                  <p>Nada carregado ainda. Use “Do arquivo” ou abra uma conversa que já tenha {mediaGrid === 'sticker' ? 'figurinha' : 'GIF'}.</p>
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
                              setAttachError(error instanceof Error ? error.message : 'Não deu para enviar o arquivo.'),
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
            {dragging ? <div className="drop-veil">Solte a imagem para enviar</div> : null}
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
              <button type="button" className="icon-btn" aria-label="Emoji" onClick={() => setEmojiOpen((open) => !open)}>
                <SmileIcon />
              </button>
              <button type="button" className="icon-btn" aria-label="Anexar" onClick={() => setAttachOpen((open) => !open)}>
                <AttachIcon />
              </button>
              <button type="button" className="photo-btn" onClick={openComputerFiles}>
                Foto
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
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={replyTo ? `Respondendo: ${replyTo.preview}` : 'Digite uma mensagem'}
              />
              {draft.trim() ? (
                <button type="submit" className="icon-btn send" aria-label="Enviar" disabled={sending}>
                  <SendIcon />
                </button>
              ) : (
                <button
                  type="button"
                  className={`icon-btn ${recording ? 'is-recording' : ''}`}
                  aria-label="Áudio"
                  onClick={() => void toggleMic()}
                >
                  <MicIcon />
                </button>
              )}
            </form>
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
            <p>Selecione uma conversa à esquerda</p>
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
