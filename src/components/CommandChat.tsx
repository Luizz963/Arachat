import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { formatClock } from '../format'
import { AtIcon, AttachIcon, ClockIcon, CloseIcon, GearIcon, ListIcon, MessageIcon, MicIcon, SearchIcon, SendIcon, SparkleIcon, UsersIcon } from '../icons'
import { AiSettingsDialog, aiLabel, useAiSettings } from './AiSettings'
import { answerQuestion, instantAnswer, pendingDigest, suggestReply, summarizeChat, todayDigest, unreadDigest } from '../assist'
import { request, socket } from '../api'
import { LOCAL_NOTES, assistantHelp, fold, looseContacts, messageMentions, type ParsedCommand } from '../commands'
import { parseRequest } from '../commands-en'
import { parseSchedule } from '../schedule'
import { describeWhen } from '../../server/when.ts'
import { language, t } from '../i18n'
import { usePhone } from '../layout'
import { Spider } from '../Spider'
import { useStore } from '../store'
import type { CommandAction, CommandFile, Contact } from '../types'

const MAX_FILE_BYTES = 20 * 1024 * 1024

type Suggestion = { label: string; text: string; Icon: (props: { size?: number }) => ReactNode }

/** One-click requests on the empty Assistente, each sent exactly as if it had been typed. */
const SUGGESTIONS: Suggestion[] =
  language() === 'en'
    ? [
        { label: 'What came in today', text: 'what came in today', Icon: MessageIcon },
        { label: 'Show unread', text: 'show unread', Icon: ListIcon },
        { label: "What's pending", text: "what's pending", Icon: ClockIcon },
        { label: "Where's Pedro's payment", text: "where's Pedro's payment", Icon: SearchIcon },
        { label: 'Say hi to Ana', text: 'send hi to Ana', Icon: SendIcon },
        { label: 'What can you do?', text: 'what can you do', Icon: SparkleIcon },
      ]
    : [
        { label: 'O que chegou hoje', text: 'o que chegou hoje', Icon: MessageIcon },
        { label: 'Mostrar as não lidas', text: 'mostra as não lidas', Icon: ListIcon },
        { label: 'O que ficou pendente', text: 'o que ficou pendente', Icon: ClockIcon },
        { label: 'Cadê o pix do Pedro', text: 'cadê o pix do Pedro', Icon: SearchIcon },
        { label: 'Mandar oi para a Ana', text: 'manda oi pra Ana', Icon: SendIcon },
        { label: 'O que você faz?', text: 'o que você faz', Icon: SparkleIcon },
      ]

const ACTIONS: { id: CommandAction; label: string }[] = [
  { id: 'text', label: t('Texto') },
  { id: 'photo', label: t('Foto') },
  { id: 'audio', label: t('Áudio') },
  { id: 'group', label: t('Grupo') },
]

/** "não lidas" / "unread", but not "marca como não lida" / "mark as unread". */
const ASKS_UNREAD = /n[aã]o lidas|\bunread\b/i
const ASKS_TODAY = /\b(o que chegou hoje|chegou hoje|mensagens de hoje|what came in today|arrived today|today'?s messages|new today)\b/i

function mentionQuery(value: string, caret: number) {
  const before = value.slice(0, caret)
  const match = before.match(/@([^\s@]*)$/)
  if (!match || match.index === undefined) return null
  return { start: match.index, query: match[1] }
}

function readFile(file: File): Promise<CommandFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      resolve({
        name: file.name,
        mimetype: file.type || 'application/octet-stream',
        data: comma >= 0 ? result.slice(comma + 1) : result,
      })
    }
    reader.onerror = () => reject(new Error(t('Falha ao ler o arquivo')))
    reader.readAsDataURL(file)
  })
}

function detectAction(action: CommandAction, input: string, file: CommandFile | null): CommandAction {
    if (file?.mimetype.startsWith('image/')) return 'photo'
    if (file?.mimetype.startsWith('audio/')) return 'audio'
    if (file?.mimetype.startsWith('video/')) return 'video'
  if (/^(criar grupo|novo grupo|create group|new group|\/grupo|\/group)\b/i.test(input.trim())) return 'group'
  return action
}

/** What the AI agent (server/agent-loop.ts) sends back: its answer, what it read, and its plan. */
type AgentStep = { kind: 'list' | 'read' | 'search'; text: string }
type AgentAction = { action: string; contactIds: string[]; text: string; label: string; at?: number }
type AgentReply = { answer: string; steps: AgentStep[]; actions: AgentAction[] }

/** The app command for each change the agent can plan. "open" is not here: it runs without a confirmation. */
const AGENT_COMMANDS: Record<string, CommandAction> = {
  send: 'text',
  reply: 'reply',
  react: 'react',
  poll: 'poll',
  group: 'group',
  mute: 'mute',
  unmute: 'unmute',
  archive: 'archive',
  unarchive: 'unarchive',
  pin: 'pin',
  unpin: 'unpin',
}

function placeholderFor(action: CommandAction, hasContacts: boolean) {
  // Short, so the hint fits on one line of the box.
  if (action === 'group') return hasContacts ? t('Nome do grupo') : t('Marque pessoas com @ e dê um nome')
  if (action === 'photo') return hasContacts ? t('Legenda (opcional)') : t('Marque pessoas com @ e anexe a foto')
  if (action === 'audio') return hasContacts ? t('Recado de voz') : t('Marque pessoas com @ e anexe o áudio')
  return t('Peça algo…')
}

export function CommandChat() {
  const {
    contacts,
    photos,
    messagesByContact,
    commandMessages,
    runCommand,
    setActiveContactId,
    requestUi,
    requestBrowse,
    noteCommand,
    activeContactId,
    pickedIds,
    status,
    blasting,
    searchAll,
    openNumber,
    groupAction,
    ensureThread,
    askConfirm,
    scheduleMessage,
    loadStatuses,
    postStatus,
    lockApp,
    logout,
    setAssistantOpen,
    showPhoneView,
  } = useStore()
  const phone = usePhone()
  const ready = status === 'ready'
  const [selected, setSelected] = useState<Contact[]>([])
  const [input, setInput] = useState('')
  const [caret, setCaret] = useState(0)
  const [openPicker, setOpenPicker] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const [error, setError] = useState('')
  const [action, setAction] = useState<CommandAction>('text')
  const [file, setFile] = useState<CommandFile | null>(null)
  const [draggingFile, setDraggingFile] = useState(false)
  const [aiSettings, setAiSettings] = useAiSettings()
  const [aiOpen, setAiOpen] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const focusRef = useRef('')
  const fileRef = useRef<HTMLInputElement>(null)
  const logRef = useRef<HTMLDivElement>(null)

  const activeMention = mentionQuery(input, caret)
  const pickerOpen = openPicker || Boolean(activeMention)

  const available = useMemo(() => {
    const taken = new Set(selected.map((contact) => contact.id))
    const needle = (activeMention?.query ?? '').toLowerCase()
    return contacts.filter((contact) => {
      if (taken.has(contact.id)) return false
      if (action === 'group' && contact.isGroup) return false
      if (!needle) return true
      return contact.name.toLowerCase().includes(needle) || contact.phone.includes(needle)
    })
  }, [contacts, selected, activeMention, action])

  useEffect(() => {
    setHighlight(0)
  }, [available.length, pickerOpen, activeMention?.query])

  // What the person asked while the AI is still thinking; the spider "types" under it.
  const [thinking, setThinking] = useState<string | null>(null)
  // What the agent reads while it thinks, shown live under the request.
  const [liveSteps, setLiveSteps] = useState<AgentStep[]>([])

  useEffect(() => {
    if (!thinking) {
      setLiveSteps([])
      return
    }
    const onStep = (step: AgentStep) => setLiveSteps((prev) => [...prev, step])
    socket.on('agent:step', onStep)
    return () => {
      socket.off('agent:step', onStep)
    }
  }, [thinking])

  useEffect(() => {
    const node = logRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [commandMessages.length, thinking, liveSteps.length])

  function addContact(contact: Contact) {
    setSelected((prev) => (prev.some((item) => item.id === contact.id) ? prev : [...prev, contact]))
    if (activeMention) {
      const next = `${input.slice(0, activeMention.start)}${input.slice(caret)}`.replace(/\s+$/, ' ')
      setInput(next.trimStart())
    }
    setOpenPicker(false)
    setError('')
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  function removeContact(id: string) {
    setSelected((prev) => prev.filter((contact) => contact.id !== id))
  }

  async function onPickFile(picked: File | undefined) {
    if (!picked) return
    if (picked.size > MAX_FILE_BYTES) {
      setError(t('Arquivo grande demais (máx. 20 MB)'))
      return
    }
    try {
      const parsed = await readFile(picked)
      setFile(parsed)
      if (parsed.mimetype.startsWith('image/')) setAction('photo')
      if (parsed.mimetype.startsWith('audio/')) setAction('audio')
      setError('')
    } catch {
      setError(t('Não deu pra ler esse arquivo'))
    }
  }

  function remember(id?: string) {
    if (id) focusRef.current = id
  }

  function confirmNote(said: string, question: string, contactIds: string[], task: () => Promise<string>, danger?: string) {
    askConfirm(
      question,
      async () => {
        try {
          noteCommand(said, await task(), contactIds)
        } catch (caught) {
          noteCommand(said, caught instanceof Error ? caught.message : t('Não deu pra fazer isso'), contactIds)
        }
      },
      danger,
    )
  }

  async function runFind(said: string, query: string) {
    const term = query.trim()
    if (term.length < 2) throw new Error(t('Diga o que procurar, tipo: cadê o pix do Pedro'))
    let hits = await searchAll(term)
    if (!hits.length) {
      const needle = term.toLowerCase()
      hits = []
      for (const contact of contacts) {
        const message = (messagesByContact[contact.id] ?? []).find((item) => (item.text || '').toLowerCase().includes(needle))
        if (!message) continue
        hits.push({
          contactId: contact.id,
          contactName: contact.name,
          messageId: message.id,
          text: message.text,
          at: message.at,
        })
      }
    }
    if (!hits.length) {
      noteCommand(said, t('Não achei “{term}” nas mensagens carregadas.', { term }), [])
      return
    }
    const first = hits[0]!
    remember(first.contactId)
    setActiveContactId(first.contactId)
    requestUi('search', first.contactId, term)
    const extra = hits.length - 1
    noteCommand(
      said,
      extra
        ? extra === 1
          ? t('Achei “{term}” com {name}: “{text}”. Tem mais {extra} ocorrência.', { term, name: first.contactName, text: first.text, extra })
          : t('Achei “{term}” com {name}: “{text}”. Tem mais {extra} ocorrências.', { term, name: first.contactName, text: first.text, extra })
        : t('Achei “{term}” com {name}: “{text}”.', { term, name: first.contactName, text: first.text }),
      [...new Set(hits.slice(0, 3).map((hit) => hit.contactId))],
    )
  }

  async function runAssist(parsed: ParsedCommand, attached: CommandFile | null, said: string) {
    const active = contacts.find((contact) => contact.id === activeContactId) ?? null
    const namedGroup = parsed.contactIds
      .map((id) => contacts.find((contact) => contact.id === id))
      .find((contact) => contact?.isGroup)
    const groupId = namedGroup?.id || (active?.isGroup ? active.id : '')
    // Shown in every group confirmation, so a wrong target is obvious before anything changes.
    const groupName = `“${contacts.find((contact) => contact.id === groupId)?.name || t('grupo')}”`

    if (parsed.assist === 'summary' || parsed.assist === 'pending' || parsed.assist === 'suggest') {
      const named = contacts.find((contact) => parsed.contactIds.includes(contact.id))
      if (!named && parsed.detail) throw new Error(t('Não achei {name} na sua lista', { name: parsed.detail }))
      const contact = named || active
      if (!contact) throw new Error(t('Abra a conversa ou diga o nome, tipo: resume a conversa do Kadu'))
      const messages = await ensureThread(contact.id)
      if (parsed.assist === 'summary') {
        noteCommand(said, summarizeChat(contact.name, messages), [contact.id])
        return
      }
      if (parsed.assist === 'pending') {
        noteCommand(said, pendingDigest(contact.name, messages), [contact.id])
        return
      }
      const draft = suggestReply(messages)
      if (!draft) throw new Error(t('Não tem mensagem recebida carregada pra sugerir'))
      await runCommand({ type: 'reply', contactIds: [contact.id], text: draft, said })
      return
    }
    if (parsed.assist === 'focus-open') {
      const id = focusRef.current || activeContactId || ''
      const contact = contacts.find((item) => item.id === id)
      if (!contact) throw new Error(t('Ainda não tem uma conversa recente. Busque ou abra alguém antes.'))
      remember(contact.id)
      setActiveContactId(contact.id)
      noteCommand(said, t('Abri {name}.', { name: contact.name }), [contact.id])
      return
    }
    if (parsed.assist === 'focus-reply') {
      const id = focusRef.current || activeContactId || ''
      const contact = contacts.find((item) => item.id === id)
      if (!contact) throw new Error(t('Diga em qual conversa, ou busque alguém antes.'))
      if (!parsed.detail?.trim()) throw new Error(t('Diga a resposta, tipo: responde nessa que chego às 8'))
      remember(contact.id)
      await runCommand({ type: 'reply', contactIds: [contact.id], text: parsed.detail.trim(), said })
      return
    }
    if (parsed.assist === 'unread') {
      const digest = unreadDigest(contacts)
      requestBrowse('unread')
      remember(digest.ids[0])
      noteCommand(said, digest.text, digest.ids)
      return
    }
    if (parsed.assist === 'today' || parsed.assist === 'audio-today') {
      const digest = todayDigest(contacts, messagesByContact, parsed.assist === 'audio-today')
      if (parsed.assist === 'today') requestBrowse('today')
      remember(digest.ids[0])
      noteCommand(said, digest.text, digest.ids)
      return
    }
    if (parsed.assist === 'find') {
      await runFind(said, parsed.detail?.trim() || '')
      return
    }
    if (parsed.assist === 'open') {
      const contact = contacts.find((item) => item.id === parsed.contactIds[0])
      if (!contact && parsed.detail) throw new Error(t('Não achei {name} na sua lista', { name: parsed.detail }))
      const named = contact || contacts.find((item) => item.id === (focusRef.current || activeContactId || ''))
      if (!named) throw new Error(t('Não achei essa conversa. Diga o nome, tipo: abre a Ana e responde que chego às 8'))
      remember(named.id)
      setActiveContactId(named.id)
      noteCommand(said, t('Abri {name}.', { name: named.name }), [named.id])
      if (parsed.thenReply?.trim()) {
        await runCommand({ type: 'reply', contactIds: [named.id], text: parsed.thenReply.trim(), said, quiet: true })
      }
      return
    }
    if (parsed.phone) {
      const contact = await openNumber(parsed.phone)
      if (!contact) throw new Error(t('Esse número não está no Arachat'))
      if (!parsed.detail?.trim()) {
        noteCommand(said, t('Abri +{phone}.', { phone: parsed.phone }), [contact.id])
        return
      }
      await runCommand({ type: 'text', contactIds: [contact.id], text: parsed.detail, said })
      return
    }
    if (parsed.assist === 'group-link') {
      if (!groupId) throw new Error(t('Abra o grupo ou diga o nome dele'))
      const link = await groupAction({ contactId: groupId, action: 'invite' })
      noteCommand(said, link, [groupId])
      return
    }
    if (parsed.assist === 'group-rename') {
      if (!groupId) throw new Error(t('Abra o grupo'))
      if (!parsed.detail?.trim()) throw new Error(t('Diga o nome, tipo: muda o nome para Família'))
      const name = parsed.detail.trim()
      confirmNote(said, t('Mudar o nome de {group} para “{name}”?', { group: groupName, name: name.slice(0, 100) }), [groupId], () =>
        groupAction({ contactId: groupId, action: 'subject', text: name }),
      )
      return
    }
    if (parsed.assist === 'group-create') {
      const name = parsed.detail?.trim() || ''
      const members = parsed.contactIds
        .map((id) => contacts.find((contact) => contact.id === id))
        .filter((contact): contact is Contact => Boolean(contact))
      if (!name) throw new Error(t('Diga o nome do grupo, tipo: cria um grupo Viagem com a Ana e o Pedro'))
      if (!members.length) throw new Error(t('Diga quem entra, tipo: cria um grupo Viagem com a Ana e o Pedro'))
      askConfirm(t('Criar o grupo “{name}” com {people}?', { name, people: members.map((person) => person.name).join(t(' e ')) }), async () => {
        await runCommand({ type: 'group', contactIds: members.map((person) => person.id), text: name, said, quiet: true })
      })
      return
    }
    if (parsed.assist === 'group-add') {
      const person = contacts.find((contact) => contact.id === parsed.detail && !contact.isGroup)
      if (!groupId) throw new Error(t('Abra o grupo e diga quem entra, tipo: adiciona o Bruno'))
      if (!person) throw new Error(t('Não achei essa pessoa na sua lista'))
      confirmNote(said, t('Adicionar {name} ao grupo {group}?', { name: person.name, group: groupName }), [groupId, person.id], () =>
        groupAction({ contactId: groupId, action: 'add', participantId: person.id }),
      )
      return
    }
    if (parsed.assist === 'help') {
      noteCommand(said, assistantHelp(), [])
      return
    }
    if (parsed.assist === 'statuses') {
      const rows = await loadStatuses()
      const shown = rows.slice(0, 6)
      const bits = shown.map((row) => (row.text ? `${row.name} (“${row.text.slice(0, 80)}”)` : row.name))
      const people = `${bits.slice(0, -1).join(', ')}${bits.length > 1 ? t(' e ') : ''}${bits.at(-1)}`
      noteCommand(said, shown.length ? t('Status de {people}.', { people }) : t('Nenhum status carregado.'), [])
      return
    }
    if (parsed.assist === 'status-post') {
      const text = parsed.detail?.trim() || ''
      if (!text && !attached) throw new Error(t('Diga o texto, tipo: posta um status: bom dia'))
      confirmNote(said, text ? t('Publicar este status? “{text}”', { text: text.slice(0, 140) }) : t('Publicar este status?'), [], () => postStatus(text, attached ?? undefined))
      return
    }
    if (parsed.assist === 'mark-read') {
      const named = contacts.find((item) => item.id === parsed.contactIds[0]) || active
      if (!named) throw new Error(t('Abra a conversa ou diga o nome, tipo: marca a Ana como lida'))
      remember(named.id)
      setActiveContactId(named.id)
      noteCommand(said, t('Marquei {name} como lida.', { name: named.name }), [named.id])
      return
    }
    if (parsed.assist === 'group-leave') {
      if (!groupId) throw new Error(t('Abra o grupo ou diga o nome dele'))
      confirmNote(said, t('Sair do grupo {group}?', { group: groupName }), [groupId], () => groupAction({ contactId: groupId, action: 'leave' }), t('Sair do grupo'))
      return
    }
    if (parsed.assist === 'group-description') {
      if (!groupId) throw new Error(t('Abra o grupo'))
      if (!parsed.detail?.trim()) throw new Error(t('Diga a descrição, tipo: descrição do grupo: avisos da semana'))
      const text = parsed.detail.trim()
      confirmNote(said, t('Mudar a descrição de {group} para “{text}”?', { group: groupName, text: text.slice(0, 140) }), [groupId], () =>
        groupAction({ contactId: groupId, action: 'description', text }),
      )
      return
    }
    if (parsed.assist === 'group-picture') {
      if (!groupId) throw new Error(t('Abra o grupo'))
      if (!attached) throw new Error(t('Anexe a foto e peça de novo: muda a foto do grupo'))
      const photo = attached
      confirmNote(said, t('Trocar a foto do grupo {group}?', { group: groupName }), [groupId], () => groupAction({ contactId: groupId, action: 'picture', file: photo }))
      return
    }
    if (parsed.assist === 'group-remove' || parsed.assist === 'group-promote' || parsed.assist === 'group-demote') {
      const person = contacts.find((contact) => contact.id === parsed.detail && !contact.isGroup)
      const action = parsed.assist === 'group-remove' ? 'remove' : parsed.assist === 'group-promote' ? 'promote' : 'demote'
      if (!groupId) throw new Error(t('Abra o grupo ou diga o nome dele'))
      if (!person) {
        throw new Error(
          action === 'remove'
            ? t('Diga quem, tipo: remove o Bruno do grupo')
            : action === 'promote'
              ? t('Diga quem, tipo: promove o Bruno')
              : t('Diga quem, tipo: rebaixa o Bruno'),
        )
      }
      const vars = { name: person.name, group: groupName }
      confirmNote(
        said,
        action === 'remove'
          ? t('Remover {name} do grupo {group}?', vars)
          : action === 'promote'
            ? t('Promover {name} a admin no grupo {group}?', vars)
            : t('Rebaixar {name} no grupo {group}?', vars),
        [groupId, person.id],
        () => groupAction({ contactId: groupId, action, participantId: person.id }),
        action === 'remove' ? t('Remover do grupo') : undefined,
      )
      return
    }
    if (parsed.assist === 'lock-app') {
      if (!parsed.detail || !/^\d{4}$/.test(parsed.detail)) throw new Error(t('Diga o PIN de 4 dígitos, tipo: trava o app 1234'))
      if (!lockApp(parsed.detail)) throw new Error(t('PIN diferente do que já está salvo neste aparelho'))
      noteCommand(said, t('App travado.'), [])
      return
    }
    if (parsed.assist === 'logout') {
      confirmNote(said, t('Sair da conta neste aparelho?'), [], async () => {
        logout()
        return t('Você saiu. (modo teste: as conversas de teste começam de novo)')
      })
    }
  }

  async function askAgent(template: string) {
    // The last lines of this conversation, so "and to Bruno too" makes sense to the agent.
    const history = commandMessages.slice(-6).map((message) => ({ role: message.role === 'user' ? ('user' as const) : ('assistant' as const), text: message.text }))
    // The server may try a few models, each with its own timeout, so give it room before giving up.
    const result = await request<{ missing?: boolean; result?: AgentReply }>('agent', { text: template, activeId: activeContactId, history }, 300_000)
    if (result.missing) return null
    if (!result.ok || !result.result) throw new Error(result.error || t('O modelo não respondeu'))
    return result.result
  }

  /** Shows the agent's answer and steps; its plan (if any) waits for ONE confirmation. */
  function applyAgent(said: string, reply: AgentReply) {
    const known = (id: string) => contacts.some((contact) => contact.id === id)
    const actions = reply.actions.filter((item) => item.contactIds.length > 0 && item.contactIds.every(known))
    const changes = actions.filter((item) => item.action in AGENT_COMMANDS || (item.action === 'schedule' && Boolean(item.at)))
    const ids = [...new Set(actions.flatMap((item) => item.contactIds))].slice(0, 4)
    noteCommand(said, reply.answer, ids, reply.steps.map((step) => step.text))
    const opened = actions.filter((item) => item.action === 'open').at(-1)?.contactIds[0]
    if (opened) {
      remember(opened)
      setActiveContactId(opened)
    }
    if (!changes.length) return
    const plan = changes.length === 1 ? changes[0]!.label : changes.map((item, index) => `${index + 1}. ${item.label}`).join('\n')
    askConfirm(`${t('A Fofa preparou isto:')}\n${plan}`, async () => {
      for (const item of changes) {
        if (item.action === 'schedule') {
          await scheduleNow(said, item.contactIds, item.text, item.at!)
          continue
        }
        await runCommand({ type: AGENT_COMMANDS[item.action]!, contactIds: item.contactIds, text: item.text, said, quiet: true, confirmed: true })
      }
    })
  }

  /** Schedules after the confirmation, and says how it went in the Assistant. */
  async function scheduleNow(said: string, contactIds: string[], text: string, at: number) {
    try {
      await scheduleMessage(contactIds, text, at)
      noteCommand(said, t('Agendado para {when}. Dá para cancelar na conversa, acima da caixa de mensagem.', { when: describeWhen(at, language()) }), contactIds)
    } catch (caught) {
      noteCommand(said, caught instanceof Error ? caught.message : t('Não deu para agendar'), contactIds)
    }
  }

  async function replyAsChat(template: string) {
    const people = looseContacts(template, contacts).slice(0, 2)
    const loaded = { ...messagesByContact }
    if (ready) {
      for (const person of people) {
        if (loaded[person.id]?.length) continue
        loaded[person.id] = await ensureThread(person.id)
      }
    }
    const active = contacts.find((contact) => contact.id === activeContactId) ?? null
    const answer = answerQuestion(template, { contacts, messagesByContact: loaded, active, people })
    if (ASKS_UNREAD.test(template) && !/\b(marca|mark)/i.test(template)) requestBrowse('unread')
    if (ASKS_TODAY.test(template)) requestBrowse('today')
    noteCommand(template, answer.text, answer.ids)
  }

  /** Runs a request: what's typed in the box, or `text` from a suggestion button. */
  async function send(text = input) {
    const template = text.trim()
    const nextAction = detectAction(action, template, file)
    if (blasting) return
    const instant = instantAnswer(template)
    if (instant && !file && !selected.length && action === 'text') {
      setInput('')
      setError('')
      setOpenPicker(false)
      noteCommand(template, instant, [])
      return
    }
    const mention = messageMentions(template, contacts)
    if (mention.contacts.length || mention.unmatched.length) {
      if (!ready) {
        setError(t('O app ainda está conectando ao servidor. Tente de novo em alguns segundos.'))
        return
      }
      if (mention.unmatched.length) {
        setError(t('Não achei @{name} na sua lista', { name: mention.unmatched[0] ?? '' }))
        return
      }
      if (!mention.text) {
        setError(t('Escreve a mensagem depois do nome, tipo: @kadu boa noite'))
        return
      }
      const ids = [...selected.map((contact) => contact.id), ...mention.contacts.map((contact) => contact.id)]
      const unique = [...new Set(ids)]
      setInput('')
      setSelected([])
      setFile(null)
      setError('')
      setOpenPicker(false)
      await runCommand({
        type: file ? nextAction : 'text',
        contactIds: unique,
        text: mention.text,
        file: file ?? undefined,
        said: template,
      })
      return
    }
    // Sending a location was removed from the app; don't let it fall through and send the words as text.
    if (/\b(manda|envia|compartilha|send|share)\w*\b.*\b(localiza|location)/.test(fold(template))) {
      setError(t('O app não envia localização. Mande pelo celular.'))
      return
    }
    // With an AI set up, the agent goes first: it understands requests with several parts and
    // reads the chats before acting. The app's own rules answer when there is no AI, or when the
    // AI fails (no internet, limit reached), so the Assistant keeps working either way.
    let agentTried = false
    if (aiSettings?.ready && ready && template && action === 'text' && !file && !selected.length) {
      agentTried = true
      setInput('')
      setError('')
      setOpenPicker(false)
      setThinking(template)
      try {
        const reply = await askAgent(template)
        if (reply) {
          applyAgent(template, reply)
          return
        }
      } catch {
        // Falls through to the rules below.
      } finally {
        setThinking(null)
      }
    }
    // "agenda bom dia pra Ana amanhã às 8h": confirmed first, like a message sent now.
    const planned = action === 'text' && !file && !selected.length ? parseSchedule(template, contacts) : null
    if (planned) {
      setInput('')
      setError('')
      setOpenPicker(false)
      if ('error' in planned) {
        noteCommand(template, planned.error, [])
        return
      }
      const who = planned.contactIds.map((id) => contacts.find((contact) => contact.id === id)?.name ?? id).join(', ')
      const when = describeWhen(planned.at, language())
      askConfirm(t('Agendar para {who}, {when}: “{text}”', { who, when, text: planned.text }), () => scheduleNow(template, planned.contactIds, planned.text, planned.at))
      return
    }
    const parsed = parseRequest(template, contacts)
    const unrecognized = Boolean(template) && !parsed && !selected.length
    if (!ready && parsed?.assist !== 'help' && parsed?.assist !== 'lock-app' && !unrecognized) {
      setError(t('O app ainda está conectando ao servidor. Tente de novo em alguns segundos.'))
      return
    }
    if (unrecognized) {
      setInput('')
      setError('')
      setOpenPicker(false)
      if (action === 'text' && !file && !agentTried) {
        setThinking(template)
        try {
          const reply = await askAgent(template)
          setThinking(null)
          if (reply) {
            applyAgent(template, reply)
            return
          }
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : t('O modelo não respondeu'))
          return
        } finally {
          setThinking(null)
        }
      }
      await replyAsChat(template)
      return
    }
    if (parsed?.assist || parsed?.phone) {
      if (parsed.assist === 'status-post' && !parsed.detail?.trim() && !file) {
        setError(t('Diga o texto, tipo: posta um status: bom dia'))
        return
      }
      if (parsed.assist === 'lock-app' && !/^\d{4}$/.test(parsed.detail || '')) {
        setError(t('Diga o PIN de 4 dígitos, tipo: trava o app 1234'))
        return
      }
      if (parsed.assist === 'group-picture' && !file) {
        setError(t('Anexe a foto e peça de novo: muda a foto do grupo'))
        fileRef.current?.click()
        return
      }
      const attached = file
      setInput('')
      setSelected([])
      setFile(null)
      setError('')
      setOpenPicker(false)
      try {
        await runAssist(parsed, attached, template)
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : t('Não deu pra fazer isso'))
      }
      return
    }
    if (parsed) {
      const ids = parsed.contactIds.length
        ? parsed.contactIds
        : selected.length
          ? selected.map((contact) => contact.id)
          : activeContactId
            ? [activeContactId]
            : []
      if (!ids.length) {
        setError(t('Abra uma conversa ou marque um contato com @'))
        return
      }
      remember(ids[0])
      if (['audio', 'photo', 'video', 'document', 'sticker', 'gif'].includes(parsed.type) && !file) {
        setError(t('Anexe o arquivo'))
        fileRef.current?.click()
        return
      }
      if (parsed.type === 'edit' && !parsed.detail) {
        setError(t('Digite o novo texto, tipo: editar para bom dia'))
        return
      }
      if (parsed.type === 'poll' && !(parsed.detail || '').includes('|')) {
        setError(t('Use: enquete Pergunta | opção 1 | opção 2'))
        return
      }
      if (parsed.type === 'contact' && !parsed.detail) {
        setError(t('Diga qual contato, tipo: manda o contato do Pedro'))
        return
      }
      if (parsed.type === 'forward' && !parsed.contactIds.length && !selected.length) {
        setError(t('Diga para quem encaminhar e selecione a mensagem'))
        return
      }
      if (parsed.type === 'label' && !parsed.detail) {
        setError(t('Diga o nome da lista, tipo: lista Trabalho'))
        return
      }
      if (parsed.type === 'reply' && !parsed.detail) {
        setError(t('Digite a resposta, tipo: responde que sim'))
        return
      }
      if (parsed.type === 'text' && parsed.detail === '' && /manda|envia|send|text|message|tell|say|write/i.test(template)) {
        setError(t('Digite o que enviar'))
        return
      }
      setInput('')
      setSelected([])
      setFile(null)
      setError('')
      setOpenPicker(false)
      if (parsed.local) {
        requestUi(parsed.local, ids[0]!, parsed.detail)
        if (parsed.local === 'theme' || parsed.local === 'lock' || parsed.local === 'report') return
        noteCommand(template, LOCAL_NOTES[parsed.local], ids)
        return
      }
      await runCommand({
        type: parsed.type,
        contactIds: ids,
        text: parsed.detail ?? parsed.label,
        file: file ?? undefined,
        messageIds: pickedIds,
        said: template,
      })
      return
    }
    // A photo/file without a caption is normal: only stop when there is neither text nor file.
    if (!template && !file) return
    if (!selected.length) {
      if (file) {
        setError(t('Escolha para quem: toque em Contato ou marque com @'))
        return
      }
      setInput('')
      setError('')
      setOpenPicker(false)
      await replyAsChat(template)
      return
    }
    if (nextAction === 'photo' && !file) {
      setError(t('Anexe uma foto'))
      fileRef.current?.click()
      return
    }
    if (nextAction === 'audio' && !file) {
      setError(t('Anexe um áudio'))
      fileRef.current?.click()
      return
    }
    if (nextAction === 'group' && !template.replace(/^(criar grupo|novo grupo|create group|new group|\/grupo|\/group)\s*/i, '').trim()) {
      setError(t('Digite o nome do grupo'))
      return
    }
    if (nextAction === 'text' && !template) {
      setError(t('Digite a mensagem padrão'))
      return
    }
    const ids = selected.map((contact) => contact.id)
    const payloadFile = file
    setInput('')
    setSelected([])
    setFile(null)
    setError('')
    setOpenPicker(false)
    await runCommand({
      type: nextAction,
      contactIds: ids,
      text: template,
      file: payloadFile ?? undefined,
      said: template,
    })
  }

  // The request box grows with what's typed, up to about 6 lines.
  useEffect(() => {
    const box = inputRef.current
    if (!box) return
    box.style.height = 'auto'
    box.style.height = `${Math.min(box.scrollHeight, 140)}px`
  }, [input])

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (pickerOpen && available.length) {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setHighlight((prev) => (prev + 1) % available.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setHighlight((prev) => (prev - 1 + available.length) % available.length)
        return
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault()
        addContact(available[highlight]!)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpenPicker(false)
        return
      }
    }

    if (event.key === 'Backspace' && input === '' && selected.length) {
      removeContact(selected.at(-1)!.id)
      return
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void send()
    }
  }

  return (
    <aside
      className={`cmd ${draggingFile ? 'is-drag' : ''}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setDraggingFile(true)
      }}
      onDragLeave={() => setDraggingFile(false)}
      onDrop={(event) => {
        event.preventDefault()
        setDraggingFile(false)
        void onPickFile(event.dataTransfer.files[0])
      }}
    >
      <header className="cmd-head">
        <Spider size={40} shape="round" label={t('Fofa, a aranha do Assistente')} />
        <div className="cmd-head-text">
          <strong>{t('Assistente')}</strong>
          <button
            type="button"
            className={`ai-chip ${aiSettings?.ready ? 'is-on' : ''}`}
            onClick={() => setAiOpen(true)}
            title={t('Configurar a inteligência artificial')}
          >
            <GearIcon size={13} />
            <span>{ready ? aiLabel(aiSettings) : t('Conectando ao servidor...')}</span>
          </button>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label={t('Fechar o Assistente')}
          title={t('Fechar o Assistente')}
          // On a phone the Assistente is a screen: closing it goes back to the chat list.
          onClick={() => (phone ? showPhoneView('list') : setAssistantOpen(false))}
        >
          <CloseIcon size={14} />
        </button>
      </header>
      {aiOpen ? <AiSettingsDialog settings={aiSettings} onClose={() => setAiOpen(false)} onSaved={setAiSettings} /> : null}

      <div className="cmd-log" ref={logRef}>
        {commandMessages.length === 0 && !thinking ? (
          <div className="cmd-empty">
            <Spider size={72} shape="round" look label="Fofa" />
            <p>{t('Oi! Eu cuido das suas conversas. Peça em frase normal: o que envia mensagem só sai depois que você confirma.')}</p>
            <h2>{t('Peça para mim')}</h2>
            <div className="cmd-suggestions">
              {SUGGESTIONS.map((item) => (
                <button key={item.text} type="button" disabled={blasting} onClick={() => void send(item.text)}>
                  <item.Icon size={18} />
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          commandMessages.map((message) => {
            const named = (message.contactIds ?? [])
              .map((id) => contacts.find((contact) => contact.id === id)?.name)
              .filter(Boolean)
            return (
              <article key={message.id} className={`cmd-msg ${message.role}`}>
                {message.role === 'user' ? (
                  <>
                    <div className="cmd-chips static">
                      {named.map((name) => (
                        <span key={name} className="chip">
                          {name}
                        </span>
                      ))}
                    </div>
                    <p>{message.text}</p>
                  </>
                ) : (
                  <>
                    {message.steps?.length ? <AgentSteps steps={message.steps} /> : null}
                    <p>{message.text}</p>
                    <div className="cmd-jump">
                      {(message.contactIds ?? []).map((id) => {
                        const contact = contacts.find((item) => item.id === id)
                        if (!contact) return null
                        return (
                          <button key={id} type="button" onClick={() => setActiveContactId(id)}>
                            {t('Ver {name}', { name: contact.name.split(' ')[0] ?? '' })}
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}
                <time>{formatClock(message.at)}</time>
              </article>
            )
          })
        )}
        {thinking ? (
          <>
            <article className="cmd-msg user">
              <p>{thinking}</p>
            </article>
            {liveSteps.length ? <AgentSteps steps={liveSteps.map((step) => step.text)} live /> : null}
            <div className="cmd-typing" role="status">
              <Spider size={36} typing />
              <span className="typing-bubble">
                <i />
                <i />
                <i />
              </span>
              <span className="cmd-typing-label">{t('Assistente está pensando…')}</span>
            </div>
          </>
        ) : null}
      </div>

      <div className="cmd-box">
        <div className="cmd-modes" role="radiogroup" aria-label={t('Tipo de pedido')}>
          {ACTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={action === item.id}
              className={action === item.id ? 'is-on' : ''}
              onClick={() => {
                setAction(item.id)
                if (item.id === 'text' || item.id === 'group') setFile(null)
                setError('')
              }}
            >
              {item.id === 'audio' ? <MicIcon size={14} /> : null}
              {item.id === 'photo' ? <AttachIcon size={14} /> : null}
              {item.id === 'group' ? <UsersIcon size={14} /> : null}
              {item.label}
            </button>
          ))}
        </div>

        {selected.length > 0 ? (
          <div className="cmd-chips">
            {selected.map((contact) => (
              <button
                key={contact.id}
                type="button"
                className="chip"
                onClick={() => removeContact(contact.id)}
              >
                <i style={{ background: contact.color }}>{contact.initials}</i>
                {contact.name}
                <CloseIcon />
              </button>
            ))}
          </div>
        ) : null}

        {file ? (
          <div className="cmd-chips">
            <button type="button" className="chip" onClick={() => setFile(null)}>
              {file.name}
              <CloseIcon />
            </button>
          </div>
        ) : null}

        {pickerOpen ? (
          <div className="mention-list" role="listbox">
            {available.length === 0 ? (
              <div className="mention-empty">{t('Nenhum contato restante')}</div>
            ) : (
              available.map((contact, index) => (
                <button
                  key={contact.id}
                  type="button"
                  className={`mention-item ${index === highlight ? 'is-active' : ''}`}
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => addContact(contact)}
                >
                  {photos[contact.id] ? (
                    <img className="avatar sm" src={photos[contact.id]} alt="" />
                  ) : (
                    <span className="avatar sm" style={{ background: contact.color }}>
                      {contact.initials}
                    </span>
                  )}
                  <span>
                    <strong>{contact.name}</strong>
                    <em>{contact.phone}</em>
                  </span>
                </button>
              ))
            )}
          </div>
        ) : null}

        {error ? <p className="cmd-error">{error}</p> : null}

        <input
          ref={fileRef}
          className="file-input"
          type="file"
          accept="image/*,video/*,audio/*,application/pdf,.png,.jpg,.jpeg,.webp,.gif,.heic,.bmp"
          onChange={(event) => {
            void onPickFile(event.target.files?.[0])
            event.currentTarget.value = ''
          }}
        />

        <div className="cmd-compose">
          <div className="cmd-pill">
            <textarea
              aria-label={t('Pedido para o Assistente')}
              ref={inputRef}
              value={input}
              rows={1}
              title={t('Enter envia · Shift+Enter quebra linha')}
              placeholder={placeholderFor(action, selected.length > 0)}
              onChange={(event) => {
                setInput(event.target.value)
                setCaret(event.target.selectionStart)
                setError('')
              }}
              onClick={(event) => setCaret(event.currentTarget.selectionStart)}
              onKeyUp={(event) => setCaret(event.currentTarget.selectionStart)}
              onKeyDown={onKeyDown}
            />
            <button
              type="button"
              className={`icon-btn ${pickerOpen ? 'is-on' : ''}`}
              aria-label={t('Escolher contatos')}
              title={t('Escolher contatos')}
              onClick={() => {
                setOpenPicker((prev) => !prev)
                inputRef.current?.focus()
              }}
            >
              <AtIcon />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('Anexar um arquivo')}
              title={t('Anexar um arquivo')}
              onClick={() => fileRef.current?.click()}
            >
              <AttachIcon size={20} />
            </button>
          </div>
          <button
            type="button"
            className="round-btn is-accent"
            aria-label={blasting ? t('Enviando...') : action === 'group' ? t('Criar o grupo') : t('Enviar')}
            title={blasting ? t('Enviando...') : action === 'group' ? t('Criar o grupo') : t('Enviar')}
            onClick={() => void send()}
            disabled={blasting}
          >
            <SendIcon size={20} />
          </button>
        </div>
      </div>
    </aside>
  )
}

/** What the agent looked at: small lines above its answer ("🔎 Li a conversa com Bruno"). */
function AgentSteps({ steps, live = false }: { steps: string[]; live?: boolean }) {
  return (
    <ul className={`agent-steps${live ? ' live' : ''}`} aria-label={t('O que a Fofa olhou')}>
      {steps.map((step, index) => (
        <li key={`${index}-${step}`}>
          <SearchIcon />
          <span>{step}</span>
        </li>
      ))}
    </ul>
  )
}
