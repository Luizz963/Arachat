// The app's own rules (no AI), run the way the Assistant panel runs them (CommandChat.send),
// minus the screen: what they would change, and what they would answer.
import { answerQuestion, instantAnswer, pendingDigest, suggestReply, summarizeChat, todayDigest, unreadDigest } from '../src/assist.ts'
import { assistantHelp, looseContacts, messageMentions, type ParsedCommand } from '../src/commands.ts'
import { parseRequest } from '../src/commands-en.ts'
import type { ChatMessage, Contact } from '../src/types.ts'
import type { Action } from './cases.ts'
import type { Outcome } from './score.ts'

export type World = { contacts: Contact[]; messagesByContact: Record<string, ChatMessage[]>; activeId?: string }

const SAME: Record<string, Action> = {
  text: 'send',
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

function changed(action: string, chats: string[], text = ''): Outcome {
  // Anything else the rules do (delete, block, forward, a screen…) is still a change: it shows as itself.
  return { changes: [{ action: (SAME[action] ?? action) as Action, chats, text }], answer: '' }
}

export function runRules(request: string, world: World): Outcome {
  const { contacts, messagesByContact } = world
  const active = contacts.find((contact) => contact.id === world.activeId) ?? null
  const template = request.trim()

  const instant = instantAnswer(template)
  if (instant) return { changes: [], answer: instant }

  const mention = messageMentions(template, contacts)
  if (mention.contacts.length && mention.text) return changed('send', mention.contacts.map((contact) => contact.id), mention.text)

  const parsed = parseRequest(template, contacts)
  if (!parsed) {
    const people = looseContacts(template, contacts).slice(0, 2)
    return { changes: [], answer: answerQuestion(template, { contacts, messagesByContact, active, people }).text }
  }
  if (parsed.assist || parsed.phone) return assist(parsed, world, active)
  const ids = parsed.contactIds.length ? parsed.contactIds : active ? [active.id] : []
  if (!ids.length) return { changes: [], answer: '(asks to open a chat or tag someone)' }
  if (parsed.local) return changed(`screen:${parsed.local}`, ids)
  return changed(parsed.type, ids, parsed.detail ?? parsed.label)
}

function assist(parsed: ParsedCommand, world: World, active: Contact | null): Outcome {
  const { contacts, messagesByContact } = world
  const named = contacts.find((contact) => parsed.contactIds.includes(contact.id)) || active
  const answer = (text: string): Outcome => ({ changes: [], answer: text })
  switch (parsed.assist) {
    case 'summary':
      return named ? answer(summarizeChat(named.name, messagesByContact[named.id] ?? [])) : answer('(asks which chat)')
    case 'pending':
      return named ? answer(pendingDigest(named.name, messagesByContact[named.id] ?? [])) : answer('(asks which chat)')
    case 'suggest': {
      const draft = named ? suggestReply(messagesByContact[named.id] ?? []) : ''
      return named && draft ? changed('reply', [named.id], draft) : answer('(no suggestion)')
    }
    case 'unread':
      return answer(unreadDigest(contacts).text)
    case 'today':
    case 'audio-today':
      return answer(todayDigest(contacts, messagesByContact, parsed.assist === 'audio-today').text)
    case 'find': {
      const term = (parsed.detail || '').trim().toLowerCase()
      const hits = Object.entries(messagesByContact).flatMap(([id, list]) =>
        list.filter((message) => term && message.text.toLowerCase().includes(term)).map((message) => `${contacts.find((contact) => contact.id === id)?.name}: ${message.text}`),
      )
      return answer(hits.length ? hits.slice(0, 3).join(' | ') : '(nothing found)')
    }
    case 'open':
    case 'mark-read':
    case 'focus-open': {
      if (!named) return answer('(asks which chat)')
      const opened = changed('open', [named.id])
      if (parsed.thenReply?.trim()) opened.changes.push({ action: 'reply', chats: [named.id], text: parsed.thenReply.trim() })
      return opened
    }
    case 'focus-reply':
      return named ? changed('reply', [named.id], parsed.detail || '') : answer('(asks which chat)')
    case 'group-create':
      return changed('group', parsed.contactIds, parsed.detail || '')
    case 'help':
      return answer(assistantHelp())
    default:
      if (parsed.phone) return changed('send', [`+${parsed.phone}`], parsed.detail || '')
      return changed(parsed.assist || 'unknown', parsed.contactIds, parsed.detail || '')
  }
}
