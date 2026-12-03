// The AI agent behind the Assistant ("Fofa").
//
// The model gets tools instead of a fixed answer format. Reading tools (list the chats, read a
// chat, search messages) run right away, so the model can look before it decides. Tools that
// change something (send, reply, react, poll, group, archive...) never run here: they become a
// plan that the app shows in ONE confirmation, and nothing happens until the person says yes.
// The model has no tool to delete, block, clear or forward at all.
//
// No Node-only code here: the online demo runs this file in the browser too. Only the call to the
// model itself (CallModel) is different on each side.
import { listChats, listMessages, listScheduled, searchMessages } from './chats.ts'
import { serverLanguage, t } from './i18n.ts'
import type { ChatMessage, Contact } from './types.ts'
import { describeWhen, localStamp, MAX_AHEAD, parseStamp } from './when.ts'

/** An OpenAI-style chat message. Assistant messages go back to the model exactly as they came. */
export type ModelMessage = Record<string, unknown> & { role: 'system' | 'user' | 'assistant' | 'tool' }

export type ToolCall = { id: string; name: string; args: Record<string, unknown> }

/**
 * One model turn: its text, the tools it wants to call, the raw message to send back next time,
 * and the tokens it used (when the service says).
 */
export type ModelReply = { text: string; calls: ToolCall[]; message: ModelMessage; usage?: { input: number; output: number } }

export type ToolSpec = {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

export type CallModel = (messages: ModelMessage[], tools: ToolSpec[]) => Promise<ModelReply>

/** What the agent looked at, shown in the Assistant as it happens ("Li a conversa com Bruno"). */
export type AgentStep = { kind: 'list' | 'read' | 'search'; text: string }

/**
 * Something the agent wants to do. The app runs it only after the person confirms.
 * `action` matches the app's commands; `label` is the line shown in the confirmation.
 */
export type ProposedAction = {
  action: 'send' | 'schedule' | 'reply' | 'react' | 'poll' | 'group' | 'mute' | 'unmute' | 'archive' | 'unarchive' | 'pin' | 'unpin' | 'open'
  contactIds: string[]
  text: string
  label: string
  /** schedule: when it goes out (ms). */
  at?: number
}

export type AgentInput = {
  text: string
  /** The chat open in the app, if any. */
  activeId?: string | null
  /** The last lines of the Assistant conversation, for follow-ups like "and to Bruno too". */
  history?: { role: 'user' | 'assistant'; text: string }[]
}

export type AgentResult = { answer: string; steps: AgentStep[]; actions: ProposedAction[] }

/** How many times the model may be called for one request (each call can use several tools). */
export const MAX_TURNS = 6
const MAX_ACTIONS = 5

const chatArg = { type: 'string', description: 'Chat name exactly as in the chat list (a person or a group).' }

export const TOOLS: ToolSpec[] = [
  {
    type: 'function',
    function: {
      name: 'list_chats',
      description: 'List the chats, most recent first: name, group or not, unread count and the last message.',
      parameters: {
        type: 'object',
        properties: { only: { type: 'string', enum: ['all', 'unread', 'groups', 'archived'], description: 'Filter. Default: all.' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_chat',
      description: 'Read the last messages of one chat, oldest first, with time and who wrote each one.',
      parameters: {
        type: 'object',
        properties: { chat: chatArg, count: { type: 'integer', description: 'How many messages, 1 to 30. Default 15.' } },
        required: ['chat'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_messages',
      description: 'Find messages containing a word or phrase, in every chat.',
      parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_message',
      description: 'Plan a text message to one or more chats. Each chat gets it separately.',
      parameters: {
        type: 'object',
        properties: { to: { type: 'array', items: chatArg }, text: { type: 'string', description: 'The message, written as the user.' } },
        required: ['to', 'text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'schedule_message',
      description: 'Plan a text message to be sent LATER, at a given time, to one or more chats.',
      parameters: {
        type: 'object',
        properties: {
          to: { type: 'array', items: chatArg },
          text: { type: 'string', description: 'The message, written as the user.' },
          at: { type: 'string', description: 'When to send it, local time "YYYY-MM-DD HH:MM". In the future, at most 30 days ahead.' },
        },
        required: ['to', 'text', 'at'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'reply',
      description: 'Plan a reply that quotes the last message the other side sent in a chat.',
      parameters: { type: 'object', properties: { chat: chatArg, text: { type: 'string' } }, required: ['chat', 'text'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'react',
      description: 'Plan an emoji reaction to the last message the other side sent in a chat.',
      parameters: { type: 'object', properties: { chat: chatArg, emoji: { type: 'string', description: 'One emoji.' } }, required: ['chat', 'emoji'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_poll',
      description: 'Plan a poll in a chat.',
      parameters: {
        type: 'object',
        properties: { chat: chatArg, question: { type: 'string' }, options: { type: 'array', items: { type: 'string' }, description: '2 to 12 options.' } },
        required: ['chat', 'question', 'options'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_group',
      description: 'Plan a new group. The user is added automatically.',
      parameters: {
        type: 'object',
        properties: { name: { type: 'string' }, members: { type: 'array', items: { type: 'string', description: 'A person (not a group).' } } },
        required: ['name', 'members'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'change_chat',
      description: 'Plan a change to a chat: mute (8 hours, 1 week or always), unmute, archive, unarchive, add to or remove from favorites.',
      parameters: {
        type: 'object',
        properties: {
          chat: chatArg,
          change: { type: 'string', enum: ['mute_8h', 'mute_1w', 'mute_always', 'unmute', 'archive', 'unarchive', 'favorite', 'unfavorite'] },
        },
        required: ['chat', 'change'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_chat',
      description: 'Open a chat on the screen. Runs right away, no confirmation needed.',
      parameters: { type: 'object', properties: { chat: chatArg }, required: ['chat'] },
    },
  },
]

const READ_TOOLS = new Set(['list_chats', 'read_chat', 'search_messages'])

function sameAction(one: ProposedAction, other: ProposedAction) {
  return one.action === other.action && one.text === other.text && one.contactIds.join() === other.contactIds.join() && one.at === other.at
}

/** Lowercase, no accents, no dots, single spaces: "Mãe " → "mae", "T.I." → "ti". */
export function foldName(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[.'’]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * The chat a name points to. Exact name first, then the first name, then part of the name; only a
 * single match counts, so "Ana" never picks one of two Anas at random.
 */
export function findChat(name: string, chats: Contact[] = listChats()): { chat: Contact } | { error: string } {
  const wanted = foldName(String(name || '').replace(/^@/, ''))
  if (!wanted) return { error: 'Missing chat name.' }
  const tries: ((chat: Contact) => boolean)[] = [
    (chat) => foldName(chat.name) === wanted,
    (chat) => foldName(chat.name).split(' ')[0] === wanted,
    (chat) => foldName(chat.name).includes(wanted) || wanted.includes(foldName(chat.name)),
  ]
  for (const matches of tries) {
    const found = chats.filter(matches)
    if (found.length === 1) return { chat: found[0]! }
    if (found.length > 1) return { error: `"${name}" matches more than one chat: ${found.map((chat) => chat.name).join(', ')}. Use the full name.` }
  }
  return { error: `No chat named "${name}". Call list_chats to see the names.` }
}

function clock(at: number) {
  const date = new Date(at)
  const day = new Date(at)
  day.setHours(0, 0, 0, 0)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const days = Math.round((today.getTime() - day.getTime()) / 86_400_000)
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const when = days === 0 ? 'today' : days === 1 ? 'yesterday' : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  return `${when} ${time}`
}

function describe(message: ChatMessage, chat: Contact) {
  const who = message.fromMe ? 'You' : message.authorName || chat.name
  const media = message.kind && message.kind !== 'text' ? `[${message.kind}${message.filename ? ` ${message.filename}` : ''}] ` : ''
  const poll = message.poll ? ` [poll: ${message.poll.options.map((option) => `${option.name} (${option.votes})`).join(', ')}]` : ''
  const quote = message.quote ? ` (replying to "${message.quote.text.slice(0, 60)}")` : ''
  const reactions = message.reactions?.length ? ` {reactions: ${message.reactions.map((item) => item.emoji).join(' ')}}` : ''
  return `[${clock(message.at)}] ${who}: ${media}${message.text.replace(/\s+/g, ' ').slice(0, 300)}${poll}${quote}${reactions}`
}

const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const list = (value: unknown) => (Array.isArray(value) ? value.map((item) => str(item)).filter(Boolean) : typeof value === 'string' && value.trim() ? [value.trim()] : [])

type Outcome = { content: string; step?: AgentStep; action?: ProposedAction }

const PLANNED = 'Planned. The user will see it in a confirmation and decide; it has NOT happened yet. Never say it is done.'

/** Runs one tool call. Reading tools answer with data; the others only add to the plan. */
export async function runTool(call: ToolCall): Promise<Outcome> {
  const args = call.args
  const named = (value: unknown) => findChat(str(value))
  if (call.name === 'list_chats') {
    const only = str(args.only) || 'all'
    const chats = listChats().filter((chat) =>
      only === 'unread' ? (chat.unread ?? 0) > 0 && !chat.archived : only === 'groups' ? chat.isGroup : only === 'archived' ? chat.archived : !chat.archived,
    )
    const lines = chats.slice(0, 40).map((chat) => {
      const lastMessage = listMessages(chat.id).at(-1)
      const flags = [chat.isGroup ? 'group' : '', chat.unread ? `${chat.unread} unread` : '', chat.muted ? 'muted' : '', chat.pinned ? 'favorite' : '', chat.archived ? 'archived' : '']
        .filter(Boolean)
        .join(', ')
      return `- ${chat.name}${flags ? ` (${flags})` : ''}${lastMessage ? ` — last: ${describe(lastMessage, chat)}` : ''}`
    })
    return {
      content: lines.length ? lines.join('\n') : 'No chats.',
      step: { kind: 'list', text: only === 'unread' ? t('Olhei as conversas não lidas') : t('Olhei a lista de conversas') },
    }
  }
  if (call.name === 'read_chat') {
    const found = named(args.chat)
    if ('error' in found) return { content: found.error }
    const count = Math.min(30, Math.max(1, Math.round(Number(args.count) || 15)))
    const messages = listMessages(found.chat.id).slice(-count)
    const waiting = listScheduled().filter((item) => item.contactId === found.chat.id)
    const later = waiting.length ? `\nScheduled by you, not sent yet:\n${waiting.map((item) => `[${localStamp(new Date(item.at))}] ${item.text}`).join('\n')}` : ''
    return {
      content: `Chat: ${found.chat.name}${found.chat.isGroup ? ' (group)' : ''}\n${messages.map((message) => describe(message, found.chat)).join('\n') || 'No messages.'}${later}`,
      step: { kind: 'read', text: t('Li a conversa com {name}', { name: found.chat.name }) },
    }
  }
  if (call.name === 'search_messages') {
    const query = str(args.query)
    if (query.length < 2) return { content: 'The query needs at least 2 letters.' }
    const hits = (await searchMessages(query)).slice(0, 15)
    return {
      content: hits.length ? hits.map((hit) => `- ${hit.contactName} [${clock(hit.at)}]: ${hit.text}`).join('\n') : `Nothing found for "${query}".`,
      step: { kind: 'search', text: t('Procurei “{query}” nas conversas', { query }) },
    }
  }
  if (call.name === 'send_message' || call.name === 'schedule_message') {
    const text = str(args.text)
    if (!text) return { content: 'Missing text.' }
    let at: number | undefined
    if (call.name === 'schedule_message') {
      at = parseStamp(str(args.at)) ?? undefined
      if (!at) return { content: 'Give "at" as "YYYY-MM-DD HH:MM" (local time).' }
      if (at <= Date.now()) return { content: `That time has passed (now: ${localStamp(new Date())}). Use a future time.` }
      if (at - Date.now() > MAX_AHEAD) return { content: 'At most 30 days ahead.' }
    }
    const chats: Contact[] = []
    for (const name of list(args.to)) {
      const found = named(name)
      if ('error' in found) return { content: found.error }
      if (!chats.some((chat) => chat.id === found.chat.id)) chats.push(found.chat)
    }
    if (!chats.length) return { content: 'Missing "to".' }
    const who = chats.map((chat) => chat.name).join(', ')
    if (at) {
      return {
        content: PLANNED,
        action: { action: 'schedule', contactIds: chats.map((chat) => chat.id), text, at, label: t('Agendar para {who}, {when}: “{text}”', { who, when: describeWhen(at, serverLanguage()), text }) },
      }
    }
    return {
      content: PLANNED,
      action: { action: 'send', contactIds: chats.map((chat) => chat.id), text, label: t('Enviar para {who}: “{text}”', { who, text }) },
    }
  }
  if (call.name === 'reply' || call.name === 'react') {
    const found = named(args.chat)
    if ('error' in found) return { content: found.error }
    const theirs = listMessages(found.chat.id).filter((message) => !message.fromMe)
    if (!theirs.length) return { content: `${found.chat.name} has not sent any message to reply to. Use send_message.` }
    if (call.name === 'reply') {
      const text = str(args.text)
      if (!text) return { content: 'Missing text.' }
      return { content: PLANNED, action: { action: 'reply', contactIds: [found.chat.id], text, label: t('Responder {who}: “{text}”', { who: found.chat.name, text }) } }
    }
    const emoji = str(args.emoji) || '👍'
    if (emoji.length > 16 || /[\p{L}\p{N}]/u.test(emoji)) return { content: 'Use one emoji.' }
    return { content: PLANNED, action: { action: 'react', contactIds: [found.chat.id], text: emoji, label: t('Reagir com {emoji} à última mensagem de {who}', { emoji, who: found.chat.name }) } }
  }
  if (call.name === 'create_poll') {
    const found = named(args.chat)
    if ('error' in found) return { content: found.error }
    const question = str(args.question).replace(/\|/g, '/')
    const options = list(args.options).map((option) => option.replace(/\|/g, '/')).slice(0, 12)
    if (!question || options.length < 2) return { content: 'A poll needs a question and at least 2 options.' }
    return {
      content: PLANNED,
      action: {
        action: 'poll',
        contactIds: [found.chat.id],
        text: [question, ...options].join(' | '),
        label: t('Enquete em {who}: “{question}” ({options})', { who: found.chat.name, question, options: options.join(', ') }),
      },
    }
  }
  if (call.name === 'create_group') {
    const title = str(args.name)
    if (!title) return { content: 'Missing group name.' }
    const people: Contact[] = []
    for (const name of list(args.members)) {
      const found = named(name)
      if ('error' in found) return { content: found.error }
      if (found.chat.isGroup) return { content: `${found.chat.name} is a group; members must be people.` }
      if (!people.some((person) => person.id === found.chat.id)) people.push(found.chat)
    }
    if (!people.length) return { content: 'A group needs at least one member.' }
    return {
      content: PLANNED,
      action: { action: 'group', contactIds: people.map((person) => person.id), text: title, label: t('Criar o grupo “{name}” com {people}', { name: title, people: people.map((person) => person.name).join(', ') }) },
    }
  }
  if (call.name === 'change_chat') {
    const found = named(args.chat)
    if ('error' in found) return { content: found.error }
    const change = str(args.change)
    const who = found.chat.name
    const plans: Record<string, Pick<ProposedAction, 'action' | 'text' | 'label'>> = {
      mute_8h: { action: 'mute', text: '8h', label: t('Silenciar {who} por 8 horas', { who }) },
      mute_1w: { action: 'mute', text: '1w', label: t('Silenciar {who} por 1 semana', { who }) },
      mute_always: { action: 'mute', text: 'forever', label: t('Silenciar {who} para sempre', { who }) },
      unmute: { action: 'unmute', text: '', label: t('Ativar as notificações de {who}', { who }) },
      archive: { action: 'archive', text: '', label: t('Arquivar {who}', { who }) },
      unarchive: { action: 'unarchive', text: '', label: t('Desarquivar {who}', { who }) },
      favorite: { action: 'pin', text: '', label: t('Adicionar {who} aos favoritos', { who }) },
      unfavorite: { action: 'unpin', text: '', label: t('Tirar {who} dos favoritos', { who }) },
    }
    const plan = plans[change]
    if (!plan) return { content: `Unknown change "${change}".` }
    return { content: PLANNED, action: { ...plan, contactIds: [found.chat.id] } }
  }
  if (call.name === 'open_chat') {
    const found = named(args.chat)
    if ('error' in found) return { content: found.error }
    return { content: 'The chat will open on the screen.', action: { action: 'open', contactIds: [found.chat.id], text: '', label: t('Abrir {who}', { who: found.chat.name }) } }
  }
  return { content: `Unknown tool "${call.name}".` }
}

function systemPrompt() {
  const english = serverLanguage() === 'en'
  const now = new Intl.DateTimeFormat(english ? 'en-US' : 'pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date())
  return [
    'You are Fofa, the assistant inside Arachat, a messaging app. You help the user with their chats.',
    `Now: ${now} (${localStamp(new Date())}).`,
    english ? 'Write to the user in English.' : 'Write to the user in Brazilian Portuguese, informal and friendly.',
    'Messages you write for the user to send go in the language the user wrote the request in, in their voice (first person), short and natural like a chat message.',
    'Look before you act: when the request depends on what someone said (a question, a plan, a time, a payment), read that chat first. Never invent what a chat says.',
    'To see what a person or group said, use read_chat with their name. search_messages finds words inside messages; never use it to find a person.',
    'When the user answers something a person asked or said, use reply (it quotes their message). Use send_message for new messages or several chats at once.',
    'Use schedule_message only when the user says WHEN to send it ("amanhã às 8 manda...", "schedule ... for 6pm", "daqui a 2 horas"). A time inside the message itself ("diz pro Bruno que o jogo é sábado às 10") is a message to send now.',
    'Tools that change something only PLAN the change. The user confirms the whole plan in one dialog. Plan each change once.',
    'After planning, your answer is one short sentence saying what you prepared and that it waits for the confirmation (like "Preparei a resposta pro Bruno, é só confirmar."). Never write "pronto", "feito", "done", "criei", "enviei", "sent" or "created": nothing happened yet.',
    'A poll or message in a group you are planning to create is not possible yet: plan the group, and tell the user to ask for the poll after confirming.',
    'You cannot delete, block, clear, forward, edit messages or send files. If asked, say the user can do it in the chat menu.',
    'Use chat names exactly as list_chats shows them. If a name is ambiguous or unknown, look at the list; if it is still unclear, ask the user.',
    'Answers about the chats: short, concrete, with names and times. Plain text, no markdown, no lists unless there are 3 or more items.',
    'Off-topic requests (not about the chats, time, dates or simple math): say briefly that you only help with Arachat.',
  ].join('\n')
}

function contextLine(input: AgentInput) {
  const active = input.activeId ? listChats().find((chat) => chat.id === input.activeId) : undefined
  return active ? `[Open chat on screen: ${active.name}${active.isGroup ? ' (group)' : ''}. "This chat", "here", "him", "her" usually mean it.]` : '[No chat open on screen.]'
}

/**
 * Runs one request: calls the model, runs its reading tools, collects its plan, and stops when the
 * model writes its final answer (or after MAX_TURNS calls).
 */
export async function runAgent(input: AgentInput, callModel: CallModel, onStep?: (step: AgentStep) => void): Promise<AgentResult> {
  const messages: ModelMessage[] = [{ role: 'system', content: systemPrompt() }]
  for (const line of (input.history ?? []).slice(-6)) {
    messages.push({ role: line.role, content: line.text.slice(0, 600) })
  }
  messages.push({ role: 'user', content: `${contextLine(input)}\n${input.text}` })

  const steps: AgentStep[] = []
  const actions: ProposedAction[] = []
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    // The last turn gets no tools, so the model has to answer with what it already has.
    const reply = await callModel(messages, turn === MAX_TURNS - 1 ? [] : TOOLS)
    if (!reply.calls.length) {
      return { answer: reply.text.trim() || (actions.length ? t('Preparei isso para você confirmar.') : t('Não consegui uma resposta. Tente de novo com outras palavras.')), steps, actions }
    }
    messages.push(reply.message)
    for (const call of reply.calls) {
      let outcome: Outcome
      if (!READ_TOOLS.has(call.name) && actions.length >= MAX_ACTIONS) {
        outcome = { content: `At most ${MAX_ACTIONS} changes per request. Tell the user to ask for the rest next.` }
      } else {
        try {
          outcome = await runTool(call)
        } catch (error) {
          outcome = { content: `Error: ${error instanceof Error ? error.message : String(error)}` }
        }
      }
      // Reading the same chat twice shows as one step.
      if (outcome.step && !steps.some((step) => step.text === outcome.step!.text)) {
        steps.push(outcome.step)
        onStep?.(outcome.step)
      }
      // Models sometimes plan the same thing twice; the person should confirm it once.
      if (outcome.action && actions.some((item) => sameAction(item, outcome.action!))) {
        outcome = { content: 'Already planned; not added again.' }
      }
      if (outcome.action) actions.push(outcome.action)
      messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: outcome.content })
    }
  }
  return { answer: actions.length ? t('Preparei isso para você confirmar.') : t('Não consegui uma resposta. Tente de novo com outras palavras.'), steps, actions }
}

/**
 * Reads one reply of an OpenAI-compatible /chat/completions call (Gemini, Ollama, OpenAI...).
 * Used by the Node server and by the online demo.
 */
export function readCompletion(body: unknown): ModelReply {
  const choice = (body as { choices?: { message?: Record<string, unknown> }[] })?.choices?.[0]
  const message = (choice?.message ?? { role: 'assistant', content: '' }) as ModelMessage
  const raw = Array.isArray(message.tool_calls) ? (message.tool_calls as { id?: string; function?: { name?: string; arguments?: unknown } }[]) : []
  const calls: ToolCall[] = raw.map((call, index) => {
    let args: Record<string, unknown> = {}
    const given = call.function?.arguments
    if (typeof given === 'string') {
      try {
        args = given.trim() ? (JSON.parse(given) as Record<string, unknown>) : {}
      } catch {
        args = {}
      }
    } else if (given && typeof given === 'object') {
      args = given as Record<string, unknown>
    }
    return { id: call.id || `call_${index}`, name: call.function?.name || '', args }
  })
  // Some servers leave out the ids; the tool answers must point to the same ids the model sees.
  const fixed = raw.length ? { ...message, role: 'assistant' as const, tool_calls: raw.map((call, index) => ({ ...call, id: calls[index]!.id })) } : { ...message, role: 'assistant' as const }
  const tokens = (body as { usage?: { prompt_tokens?: number; completion_tokens?: number } })?.usage
  const usage = tokens ? { input: tokens.prompt_tokens ?? 0, output: tokens.completion_tokens ?? 0 } : undefined
  return { text: typeof message.content === 'string' ? message.content : '', calls, message: fixed, ...(usage ? { usage } : {}) }
}
