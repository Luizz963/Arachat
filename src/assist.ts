import { locale, t } from './i18n'
import type { ChatMessage, Contact } from './types'

// The assistant's own answers (no AI): summaries, what's pending, unread, today, and simple
// questions. Every check knows the Portuguese and the English way to ask; the answers come in
// the app's language.

export function startOfToday() {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

const PENDING_CUE = /(?:\?|amanh[ãa]|hoje|preciso|precisa|me manda|manda o|combina|depois|pendente|n[aã]o esquece|\b[àa]s\s+\d|\btomorrow\b|\btoday\b|\bneed\b|\bsend me\b|\blater\b|\bpending\b|\bdon'?t forget\b|\bat\s+\d)/i

function clip(value: string, size = 120) {
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length <= size) return text
  return `${text.slice(0, size - 1).trim()}…`
}

/** "Ana, Bruno e Pedro" / "Ana, Bruno and Pedro". */
function joinList(items: string[]) {
  const and = t(' e ')
  if (items.length <= 1) return items[0] || ''
  if (items.length === 2) return `${items[0]}${and}${items[1]}`
  return `${items.slice(0, -1).join(', ')}${and}${items.at(-1)}`
}

function said(message: ChatMessage, name: string) {
  const who = message.fromMe ? t('você') : message.authorName || name
  const text = clip(message.text || message.filename || message.kind || t('uma mensagem'))
  return t('{who} disse “{text}”', { who, text })
}

export function pendingDigest(name: string, messages: ChatMessage[]) {
  const rows = messages.filter((item) => PENDING_CUE.test(item.text || '')).slice(-4)
  if (!rows.length) return t('Em {name} não vi nada pendente nas mensagens carregadas.', { name })
  const lines = rows.map((item) => said(item, name))
  return t('Em {name}, o que parece pendente é isto: {items}.', { name, items: joinList(lines) })
}

export function suggestReply(messages: ChatMessage[]) {
  const last = [...messages].reverse().find((item) => !item.fromMe && (item.text || '').trim())
  if (!last) return ''
  const text = last.text.trim()
  if (/\?/.test(text)) return t('Deixa eu ver e te falo.')
  if (/obrigad|\bthanks?\b|\bthank you\b/i.test(text)) return t('Por nada.')
  if (/bom dia|good morning/i.test(text)) return t('Bom dia.')
  if (/boa tarde|good afternoon/i.test(text)) return t('Boa tarde.')
  if (/boa noite|good (?:evening|night)/i.test(text)) return t('Boa noite.')
  if (/^(oi|ol[aá]|e a[ií]|eai|fala|hi|hello|hey)\b/i.test(text)) return t('Oi, tudo bem?')
  return t('Vi aqui. Te retorno em seguida.')
}

export function summarizeChat(name: string, messages: ChatMessage[]) {
  if (!messages.length) return t('{name} ainda não tem mensagens carregadas. Abre a conversa que eu te conto o que está lá.', { name })
  const today = messages.filter((item) => item.at >= startOfToday()).length
  const recent = joinList(messages.slice(-3).map((item) => said(item, name)))
  const count = messages.length
  if (today) {
    return count === 1
      ? t('Com {name} eu vi {count} mensagem, {today} de hoje. No fim, {recent}.', { name, count, today, recent })
      : t('Com {name} eu vi {count} mensagens, {today} de hoje. No fim, {recent}.', { name, count, today, recent })
  }
  return count === 1
    ? t('Com {name} eu vi {count} mensagem. No fim, {recent}.', { name, count, recent })
    : t('Com {name} eu vi {count} mensagens. No fim, {recent}.', { name, count, recent })
}

export function unreadDigest(contacts: Contact[]) {
  const rows = contacts.filter((item) => (item.unread ?? 0) > 0 && !item.archived)
  if (!rows.length) return { text: t('Nenhuma conversa está não lida.'), ids: [] as string[] }
  const shown = rows.slice(0, 6)
  const bits = shown.map((item) => ((item.unread ?? 0) > 1 ? t('{name}, com {count}', { name: item.name, count: item.unread ?? 0 }) : item.name))
  const more = rows.length > shown.length ? t(', e mais {count}', { count: rows.length - shown.length }) : ''
  return {
    text: t('Tem mensagem não lida com {people}{more}.', { people: joinList(bits), more }),
    ids: shown.map((item) => item.id),
  }
}

export function todayDigest(contacts: Contact[], messagesByContact: Record<string, ChatMessage[]>, audioOnly = false) {
  const start = startOfToday()
  const lines: string[] = []
  const ids: string[] = []
  const ranked = [...contacts].sort((a, b) => b.lastAt - a.lastAt)
  for (const contact of ranked) {
    const rows = (messagesByContact[contact.id] ?? []).filter(
      (item) => item.at >= start && (!audioOnly || (item.kind === 'audio' && !item.fromMe)),
    )
    if (!rows.length) {
      if (audioOnly || contact.lastAt < start) continue
      lines.push(contact.name)
      ids.push(contact.id)
    } else {
      const last = rows.at(-1)!
      const who = last.fromMe ? t('você') : last.authorName || contact.name
      const bit = clip(last.text || last.kind || t('uma mensagem'), 80)
      lines.push(
        audioOnly
          ? t('{who} mandou áudio em {chat}', { who, chat: contact.name })
          : t('{chat}, em que {who} disse “{text}”', { chat: contact.name, who, text: bit }),
      )
      ids.push(contact.id)
    }
    if (lines.length >= 6) break
  }
  if (!lines.length) {
    return {
      text: audioOnly ? t('Ninguém te mandou áudio hoje nas conversas já abertas.') : t('Nas conversas carregadas, não chegou nada hoje.'),
      ids,
    }
  }
  return {
    text: audioOnly ? t('Áudio de hoje: {items}.', { items: joinList(lines) }) : t('Hoje passou por {items}.', { items: joinList(lines) }),
    ids,
  }
}

const QUESTION_START =
  /^(o que|oq|qual|quais|quem|como|por\s*que|porque|pq|quando|onde|cad[eê]|ser[aá] que|tem como|d[aá] pra|pode|consegue|voc[eê] sabe|me explica|explica|me fala|me diz|me conta|what'?s|what|which|who|how|why|when|where'?s|where|is|are|do|does|did|can|could|tell me|explain)\b/i

export function isQuestion(input: string) {
  const text = input.trim()
  if (!text) return false
  if (/\?\s*$/.test(text)) return true
  return QUESTION_START.test(text)
}

type AnswerContext = {
  contacts: Contact[]
  messagesByContact: Record<string, ChatMessage[]>
  active: Contact | null
  people: Contact[]
}

function subjectOf(ctx: AnswerContext) {
  return ctx.people[0] || ctx.active
}

function lastFromThem(messages: ChatMessage[]) {
  return [...messages].reverse().find((item) => !item.fromMe && (item.text || '').trim())
}

const ACTION_VERB = /\b(crie|cria|criar|defina|define|manda|envie|envia|abre|abrir|silencia|arquiva|adiciona|remove|apaga|create|set|send|open|mute|archive|add|delete)\b/i

function basicFact(text: string, contact: Contact | null, messages: ChatMessage[]) {
  if (ACTION_VERB.test(text)) return null
  if (/\b(seu nome|voc[eê] se chama|your name|who are you)\b/i.test(text)) return t('Eu sou o assistente.')
  if (/\b(qual o nome|o nome d(ele|ela|o|da|esse|essa)|como se chama|quem se chama|what'?s (?:his|her|their|the) name|what is (?:his|her|their|the) name)\b/i.test(text)) {
    if (!contact) return null
    return t('O nome é {name}.', { name: contact.name })
  }
  if (/\b(telefone|n[uú]mero|celular|phone|number)\b/i.test(text)) {
    if (!contact?.phone) return null
    return t('O número é {phone}.', { phone: contact.phone })
  }
  if ((/\bgrupo\b/i.test(text) && /\b([eé]|isso|ele|ela|esse|essa)\b/i.test(text)) || /\bis (?:it|this|that|he|she) a group\b/i.test(text)) {
    if (!contact) return null
    return contact.isGroup ? t('{name} é um grupo.', { name: contact.name }) : t('{name} não é um grupo.', { name: contact.name })
  }
  if (/\bquem [eé] (ele|ela|esse|essa)\b|\bwho is (?:he|she|this|that)\b/i.test(text)) {
    if (!contact) return null
    return t('É {name}.', { name: contact.name })
  }
  if (/\b(falou|disse|escreveu|mandou|última|ultima|said|say|wrote|sent|last message)\b/i.test(text)) {
    if (!contact) return null
    const last = lastFromThem(messages)
    if (!last?.text) return null
    return t('{name} disse “{text}”.', { name: contact.name, text: clip(last.text) })
  }
  if (/\b(resumo|resumir|resume|summary|summari[sz]e)\b/i.test(text)) {
    if (!contact) return null
    return summarizeChat(contact.name, messages)
  }
  return null
}

function basicWorld(text: string) {
  if (/^(oi|ol[aá]|eai|e a[ií]|bom dia|boa tarde|boa noite|tudo bem|hi|hello|hey|good morning|good afternoon|good evening|how are you)\b/i.test(text)) {
    return t('Oi. Pode perguntar ou pedir uma ação.')
  }
  // Only "what time is it?": "que horas é a reunião?" is about a chat, not the clock.
  if (/^\W*(que horas(?: s[aã]o| [eé] agora)?|horas s[aã]o|que hora [eé] agora|what time is it(?: now)?|what'?s the time(?: now)?)\W*$/i.test(text) || /\b(hora agora|time is it)\b/i.test(text)) {
    const time = new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' }).format(new Date())
    return t('Agora são {time}.', { time })
  }
  if (/\b(que dia|dia [eé] hoje|data de hoje|what day|what'?s the date|what is the date|today'?s date)\b/i.test(text)) {
    const day = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())
    return t('Hoje é {day}.', { day })
  }
  const math = text.replace(/,/g, '.').match(/(-?\d+(?:\.\d+)?)\s*([+\-x×*/])\s*(-?\d+(?:\.\d+)?)/)
  if (math && /\b(quanto|calcula|soma|vezes|how much|what'?s|what is|calculate|plus|times)\b/i.test(text)) {
    const left = Number(math[1])
    const right = Number(math[3])
    const op = math[2]
    const result = op === '+' ? left + right : op === '-' ? left - right : op === '*' || op === 'x' || op === '×' ? left * right : right ? left / right : null
    if (result === null) return null
    return t('Dá {result}.', { result })
  }
  return null
}

export function instantAnswer(text: string) {
  return basicWorld(text) || basicFact(text, null, [])
}

function searchLoaded(query: string, contacts: Contact[], messagesByContact: Record<string, ChatMessage[]>) {
  const needle = query.toLowerCase()
  const hits: { id: string; name: string; text: string }[] = []
  for (const contact of contacts) {
    for (const message of messagesByContact[contact.id] ?? []) {
      const text = message.text || ''
      if (!text || !text.toLowerCase().includes(needle)) continue
      hits.push({ id: contact.id, name: contact.name, text: clip(text) })
      if (hits.length >= 3) return hits
    }
  }
  return hits
}

export function answerQuestion(input: string, ctx: AnswerContext) {
  const text = input.trim()
  const ids = ctx.people.map((person) => person.id)
  const contact = subjectOf(ctx)
  const messages = contact ? ctx.messagesByContact[contact.id] ?? [] : []

  if (/\b(o que voc[eê] faz|o que voc[eê] sabe|como voc[eê] funciona|quem [eé] voc[eê]|quais comandos|o que d[aá] pra|what (?:can|do) you do|who are you|how do you work)\b/i.test(text)) {
    return {
      text: t('Eu sou o assistente do Arachat. Respondo pergunta básica e executo ação na conversa.'),
      ids: [] as string[],
    }
  }

  const world = basicWorld(text)
  if (world) return { text: world, ids: [] as string[] }

  const fact = basicFact(text, contact, messages)
  if (fact) return { text: fact, ids: contact ? [contact.id] : [] }

  if (/n[aã]o lidas|\bunread\b/i.test(text) && !/\b(marca|mark)/i.test(text)) {
    const digest = unreadDigest(ctx.contacts)
    return { text: digest.text, ids: digest.ids }
  }

  if (/\bquem me mandou\b/i.test(text) && /\b(áudio|audio)\b/i.test(text) || /\bwho sent me (?:an? )?(?:audio|voice)/i.test(text)) {
    const digest = todayDigest(ctx.contacts, ctx.messagesByContact, true)
    return { text: digest.text, ids: digest.ids }
  }

  if (/\b(o que chegou hoje|chegou hoje|mensagens de hoje|came in today|arrived today|today'?s messages|new today)\b/i.test(text)) {
    const digest = todayDigest(ctx.contacts, ctx.messagesByContact)
    return { text: digest.text, ids: digest.ids }
  }

  let looked = text.replace(QUESTION_START, ' ')
  for (const person of ctx.people) {
    looked = looked.replace(new RegExp(`${person.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:'s)?`, 'ig'), ' ')
    const first = person.name.split(/\s+/)[0] ?? ''
    if (first.length >= 3) looked = looked.replace(new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:'s)?\\b`, 'ig'), ' ')
  }
  looked = looked
    .replace(/\b(o|a|os|as|de|do|da|no|na|em|um|uma|que|me|pra|pro|para|com|por|favor|pfv|falou|disse|mensagem|conversa|est[aá]|fica|ficou|the|an?|of|from|in|on|to|my|for|with|please|said|say|message|chat|is|was|are|did|it|find|look|search)\b/gi, ' ')
    .replace(/[?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (looked.length >= 3 && /\b(cad[eê]|onde|procura|achar|busca|where|find|look for|search)\b/i.test(text)) {
    const pool = ctx.people.length ? ctx.people : ctx.contacts
    const hits = searchLoaded(looked, pool, ctx.messagesByContact)
    if (!hits.length) return { text: t('Não achei “{term}” nas mensagens carregadas.', { term: looked }), ids }
    const first = hits[0]!
    const extra = hits.length - 1
    const vars = { term: looked, name: first.name, text: first.text, extra }
    return {
      text: extra
        ? extra === 1
          ? t('Achei “{term}” com {name}: “{text}”. Tem mais {extra} ocorrência.', vars)
          : t('Achei “{term}” com {name}: “{text}”. Tem mais {extra} ocorrências.', vars)
        : t('Achei “{term}” com {name}: “{text}”.', vars),
      ids: [...new Set(hits.map((hit) => hit.id))],
    }
  }

  if (ctx.people.length === 1 && contact && isQuestion(text)) {
    const last = lastFromThem(messages)
    return {
      text: last?.text ? t('{name}. A última mensagem dele foi “{text}”.', { name: contact.name, text: clip(last.text) }) : t('O nome é {name}.', { name: contact.name }),
      ids,
    }
  }

  return { text: t('Não posso ajudar com isso.'), ids: [] as string[] }
}
