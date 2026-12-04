// The assistant's English commands: "send hi to Ana", "archive the chat", "make Bruno admin"...
//
// The Portuguese rules (commands.ts) can't simply be translated, because each language says
// things its own way. These rules give the same results (ParsedCommand), so everything after
// parsing (confirmations, the server...) is shared. English commands start with the verb, so
// most rules only look at the start of the sentence: "what did Ana send?" is not a send.
import {
  END,
  PHONE,
  byNameLength,
  cutName,
  cutNameList,
  cutter,
  escapeRegExp,
  fold,
  groupsNamed,
  looseContacts,
  mentionedContacts,
  nameForms,
  parseCommand,
  phoneIn,
  tidy,
  words,
  type AssistantGuide,
  type NameList,
  type ParsedCommand,
} from './commands'
import { language } from './i18n'
import type { Contact } from './types'

/** Example requests in English, by topic. Every one must be understood without AI (see the tests). */
export const ASSISTANT_GUIDE_EN: AssistantGuide = [
  {
    title: 'See',
    examples: ['what can you do', 'summarize the chat', "what's pending", 'suggest a reply', 'show unread', 'what came in today', 'who sent me audio today', "where's Pedro's payment", 'who posted a status'],
  },
  {
    title: 'Chats',
    examples: ['open Ana', 'talk to 11999999999', 'mark as read', 'archive the chat', 'mute this group for a week', 'add to favorites', 'list Work'],
  },
  {
    title: 'Messages',
    examples: ["reply I'll be there at 8", 'send hi to Ana', 'react with 👍', 'delete the last one', 'edit to good morning', 'forward to Ana', 'poll Lunch | pizza | sushi'],
  },
  {
    title: 'Group',
    examples: ['add Bruno', 'remove Bruno from the group', 'make Bruno admin', 'demote Bruno', 'get the invite link', 'rename the group to Family', 'group description: notices', 'change the group photo', 'leave the group'],
  },
  {
    title: 'Account',
    examples: ['post a status: good morning', 'lock the app 1234', 'sign out'],
  },
]

/**
 * Reads a request in the app's language. In English, a Portuguese command still works
 * ("manda oi pra Ana"): the Portuguese rules get a turn when the English ones don't match.
 */
export function parseRequest(input: string, contacts: Contact[] = []) {
  if (language() === 'en') return parseEnglish(input, contacts) ?? parseCommand(input, contacts)
  return parseCommand(input, contacts)
}

// Verbs that send a message: "send hi to Ana", "text Ana: on my way", "tell Pedro that...".
const SEND = 'send|text|message|tell|say|write'
const SEND_START = new RegExp(`^(?:${SEND})(?!\\p{L})(?!\\s+me\\b)`, 'u')
const PHONE_EN = /(?:(?<![\p{L}\p{N}_])to\s+)?\+?\d[\d\s()-]{7,}\d/u

const FILLERS = [
  words('(?:an?\\s+)?(?:message|text|msg)'),
  words('saying|asking|telling (?:him|her|them)'),
  words('with (?:the )?caption|caption'),
  words('that'),
]

function stripFillers(text: string) {
  let rest = tidy(text)
  for (let round = 0; round < 4; round++) {
    const before = rest
    for (const filler of FILLERS) {
      const match = filler.exec(fold(rest))
      if (match && match.index === 0) rest = tidy(rest.slice(match[0].length))
    }
    if (rest === before) break
  }
  return rest
}

// "to Ana, Bruno and Pedro"; right after the verb the list needs its "and" ("tell Ana, Pedro arrived").
const LIST_TO: NameList = { and: 'and', needAnd: false }
const LIST_AFTER_VERB: NameList = { and: 'and', needAnd: true }

/**
 * Splits "send hi to Ana" into the message ("hi") and the recipients ([Ana]). Only a name right
 * after the verb ("tell Ana ..."), in a "to Name" phrase, or before a colon is a recipient, and
 * so are the names listed right after it ("to Ana, Bruno and Pedro"); every other word stays in
 * the message as typed ("tell Pedro that Ana arrived").
 */
function messageParts(input: string, verb: string, contacts: Contact[], extra: RegExp[] = []) {
  const colon = /:(?!\d)/.exec(input)
  if (colon && words(verb).test(fold(input.slice(0, colon.index)))) {
    return { text: stripFillers(input.slice(colon.index + 1)), recipients: mentionedContacts(input.slice(0, colon.index), contacts) }
  }
  const work = cutter(input)
  const verbHit = work.cut(words(verb))
  const recipients: Contact[] = []
  const ranked = byNameLength(contacts)
  if (verbHit) {
    for (const contact of ranked) {
      const hit = cutName(work, contact, (form) => new RegExp(`^\\s*(?:(to|for)\\s+)?${escapeRegExp(form)}${END}`, 'u'), verbHit.start)
      if (!hit) continue
      recipients.push(contact)
      recipients.push(...cutNameList(work, hit.start, contacts, recipients, hit.match[1] ? LIST_TO : LIST_AFTER_VERB))
      break
    }
  }
  for (const contact of ranked) {
    if (recipients.includes(contact)) continue
    const hit = cutName(work, contact, (form) => words(`(?:to|for)\\s+${escapeRegExp(form)}`))
    if (!hit) continue
    recipients.push(contact)
    recipients.push(...cutNameList(work, hit.start, contacts, recipients, LIST_TO))
  }
  for (const pattern of extra) work.cut(pattern)
  return { text: stripFillers(work.raw), recipients }
}

/** Search keywords only: drops the verb, small words and the people named ("Pedro's" too). */
function searchTerms(input: string, verb: string, people: Contact[]) {
  const work = cutter(input)
  const cutAll = (pattern: RegExp) => {
    while (work.cut(pattern)) {
      /* keep cutting */
    }
  }
  cutAll(words(verb))
  for (const person of people) {
    for (const form of nameForms(person)) cutAll(words(`${escapeRegExp(form)}(?:'s)?`))
  }
  cutAll(words("please|the|an?|my|me|from|of|to|in|on|with|for|by|about|is|are|was|did|i|it|that|chat|conversation|messages?"))
  return tidy(work.raw)
}

/** The name in "summarize Bruno's chat", "what's pending with Ana": the sentence minus the request words. */
function askedName(input: string) {
  return input
    .replace(words("summary|summari[sz]e|sum up|recap|what'?s pending|what is pending|anything pending|pending|what did we agree(?: on)?|suggest (?:a |an )?(?:reply|response|answer)|what should i (?:reply|answer|say)", 'gi'), ' ')
    .replace(/'s(?![\p{L}\p{N}_])/gu, ' ')
    .replace(words('the|an?|of|with|for|from|to|in|on|chat|conversation|my|me|please|is|what|whats', 'gi'), ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function peopleAsked(input: string, contacts: Contact[]) {
  const hint = askedName(input)
  return { who: hint ? looseContacts(hint, contacts) : [], hint }
}

/** What comes after a colon, or else after the verb: "post a status: good morning" → "good morning". */
function textAfter(input: string, verb: RegExp) {
  const colon = input.split(':').slice(1).join(':').trim()
  if (colon) return colon
  return input.replace(verb, ' ').replace(/^\s*(?:to|as)\s+/i, '').replace(/\s+/g, ' ').trim()
}

/** Group + person for add / remove / promote / demote ("remove Bruno from the group Family"). */
function memberCommand(original: string, contacts: Contact[], loose: Contact[]) {
  const group = groupsNamed(original, contacts)[0]
  const person = loose.find((contact) => !contact.isGroup)
  return { person, contactIds: [group?.id, person?.id].filter((id): id is string => Boolean(id)) }
}

function sendCommand(original: string, text: string, contacts: Contact[], base: { contactIds: string[] }): ParsedCommand {
  if (/\b(?:document|file|pdf)\b/.test(text)) return { ...base, type: 'document', label: 'Send document' }
  if (/\bsticker\b/.test(text)) return { ...base, type: 'sticker', label: 'Send sticker' }
  if (/\bgif\b/.test(text)) return { ...base, type: 'gif', label: 'Send GIF' }
  if (/\bcontact\b/.test(text)) {
    // "send Pedro's contact to Ana": the card is named before "to", who gets it after.
    const parts = original.split(/\bto\b/i)
    const card = mentionedContacts(parts[0] || '', contacts)[0]
    const dest = parts.length > 1 ? mentionedContacts(parts.slice(1).join(' '), contacts) : []
    return {
      type: 'contact',
      contactIds: dest.map((person) => person.id),
      detail: card ? `${card.name}|${card.phone}` : '',
      label: card ? `Send contact ${card.name}` : 'Send contact',
    }
  }
  if (/\b(?:audio|voice (?:note|message))\b/.test(text)) return { ...base, type: 'audio', label: 'Send audio' }
  if (/\bvideo\b/.test(text)) return { ...base, type: 'video', label: 'Send video' }
  if (/\b(?:photo|picture|pic|image)\b/.test(text)) {
    const { text: detail, recipients } = messageParts(original, SEND, contacts, [words('(?:(?:the|a|an|this|that)\\s+)?(?:photo|picture|pic|image)')])
    return { type: 'photo', detail, contactIds: recipients.map((contact) => contact.id), label: 'Send photo' }
  }
  let parts = messageParts(original, SEND, contacts)
  const phone = parts.recipients.length ? '' : phoneIn(original)
  if (phone) parts = messageParts(original, SEND, [], [PHONE_EN, PHONE])
  return {
    type: 'text',
    phone,
    detail: parts.text,
    contactIds: parts.recipients.map((contact) => contact.id),
    label: parts.text ? `Send: ${parts.text}` : 'Send message',
  }
}

export function parseEnglish(input: string, contacts: Contact[] = []): ParsedCommand | null {
  let original = input.trim().replace(/[’‘]/g, "'")
  // "can you archive this chat?" is the same as "archive this chat".
  const polite = /^(?:can|could|would|will) you\b/i.test(original)
  original = original
    .replace(/^(?:(?:please|pls|plz|ok|okay)[,\s]+)+/i, '')
    .replace(/^(?:can|could|would|will) you\s+(?:please\s+)?/i, '')
    .replace(/^(?:i want to|i'd like to|i would like to|let's|lets|go ahead and)\s+/i, '')
    .trim()
  if (polite) original = original.replace(/\s*\?\s*$/, '')
  const text = fold(original)
  if (!text || text.length > 500) return null

  const people = mentionedContacts(original, contacts)
  const base = { contactIds: people.map((contact) => contact.id) }
  const loose = looseContacts(original, contacts)
  const groupIds = (part: string) => groupsNamed(part, contacts).map((group) => group.id)

  // Open someone and answer in one go: "open Ana and reply that I'm on my way".
  if (/^(?:open|go to)\b/.test(text) && /\band\s+(?:reply|answer|say)\b/.test(text)) {
    const [left = '', right = ''] = original.split(/\band\s+(?:reply|answer|say)\b/i)
    const who = looseContacts(left, contacts)
    const detail = right.replace(/^\s*(?:that\s+)?/i, '').trim()
    const leftover = left.replace(/\b(?:open|go to|the|chat|conversation|with)\b/gi, '').trim()
    return {
      type: 'text',
      assist: 'open',
      contactIds: who.map((contact) => contact.id),
      detail: who.length ? '' : leftover,
      thenReply: detail,
      label: detail ? `Open and reply: ${detail}` : 'Open and reply',
    }
  }
  if (/^open (?:that|this|it)(?: one| chat)?$/.test(text)) {
    return { type: 'text', assist: 'focus-open', contactIds: [], label: 'Open that one' }
  }
  if (/^(?:reply|answer) (?:there|in there|in that one|to that one|in that chat)\b/.test(text)) {
    const detail = original.replace(/^\S+\s+(?:there|in there|in that one|to that one|in that chat)\s*/i, '').replace(/^that\s+/i, '').trim()
    return { type: 'reply', assist: 'focus-reply', detail, contactIds: [], label: detail ? `Reply: ${detail}` : 'Reply there' }
  }

  // Group name and description come before everything else: the new name is free text.
  if (/^(?:rename|change the (?:group )?name|set the group name)\b/.test(text)) {
    const cut = /:|\s(?:to|as)\s/i.exec(original)
    const target = cut ? original.slice(0, cut.index) : original
    const detail = cut ? original.slice(cut.index + cut[0].length).trim() : ''
    return { type: 'text', assist: 'group-rename', detail, contactIds: groupIds(target), label: detail ? `Name: ${detail}` : 'Rename the group' }
  }
  if (/^(?:create|make|start|set up|new)\s+(?:a\s+)?(?:new\s+)?group\b/.test(text)) {
    const match = /group\s+(.*?)(?:\s+with\s+(.+))?$/iu.exec(original)
    const name = (match?.[1] ?? '')
      .replace(/^(?:called|named)\s+/i, '')
      .replace(/^["“”']|["“”']$/g, '')
      .trim()
    const members = mentionedContacts(match?.[2] ?? '', contacts).filter((contact) => !contact.isGroup)
    return { type: 'group', assist: 'group-create', detail: name, contactIds: members.map((contact) => contact.id), label: name ? `Create group: ${name}` : 'Create group' }
  }
  if (/^(?:group description|description of the group|(?:change|set|update) the (?:group )?description)\b/.test(text)) {
    const verb = /^(?:group description|description of the group|(?:change|set|update) the (?:group )?description(?: of the group)?)/i
    const detail = textAfter(original, verb)
    const colon = original.indexOf(':')
    return {
      type: 'text',
      assist: 'group-description',
      detail,
      contactIds: colon >= 0 ? groupIds(original.slice(0, colon)) : [],
      label: detail ? `Description: ${detail}` : 'Group description',
    }
  }

  // Messages, first word first: "send ...", "reply ...", "react ...".
  if (SEND_START.test(text)) return sendCommand(original, text, contacts, base)
  if (/^(?:reply|answer|respond)\b/.test(text)) {
    const { text: detail, recipients } = messageParts(original, 'reply|answer|respond', contacts)
    return { type: 'reply', detail, contactIds: recipients.map((contact) => contact.id), label: detail ? `Reply: ${detail}` : 'Reply' }
  }
  if (/^react\b/.test(text)) {
    const emoji = original.match(/\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*/u)?.[0] || '👍'
    return { ...base, type: 'react', detail: emoji, label: `React ${emoji}` }
  }
  if (/^edit\b/.test(text)) {
    const work = cutter(original)
    const verb = work.cut(words('edit'))
    if (verb) work.cut(new RegExp(`^\\s*(?:(?:the\\s+)?(?:last\\s+)?(?:message|one)${END}\\s*)?(?:to${END})?`, 'u'), verb.start)
    const detail = tidy(work.raw)
    return { ...base, type: 'edit', detail, label: detail ? `Edit: ${detail}` : 'Edit message' }
  }
  if (/^forward\b/.test(text)) return { ...base, type: 'forward', label: 'Forward' }
  if (/^(?:delete|erase|unsend)\b|^remove (?:the |my )?(?:last |latest )?(?:message|one)\b/.test(text)) {
    const detail = /\b(?:for me|just for me|only for me)\b/.test(text) ? 'me' : 'everyone'
    return { ...base, type: 'delete', detail, label: detail === 'me' ? 'Delete for me' : 'Delete for everyone' }
  }

  if (/^(?:help|what (?:can|do) you do|what do you know|(?:list|show)(?: me)? (?:the |your )?commands)\b/.test(text)) {
    return { type: 'text', assist: 'help', contactIds: [], label: 'What I do' }
  }
  if (/\b(?:who posted (?:a )?status(?:es)?|show(?: me)? (?:the )?status(?:es)?|see (?:the )?status(?:es)?|status updates)\b/.test(text)) {
    return { type: 'text', assist: 'statuses', contactIds: [], label: 'Status' }
  }
  if (/^(?:post|publish|set|update) (?:a |my )?status\b|^my status\b/.test(text)) {
    const detail = textAfter(original, /^(?:(?:post|publish|set|update) (?:a |my )?status|my status)/i)
    return { type: 'text', assist: 'status-post', detail, contactIds: [], label: detail ? `Status: ${detail}` : 'Post status' }
  }
  if (/\bleave (?:the |this )?group\b/.test(text) || (/^leave\b/.test(text) && groupIds(original).length)) {
    return { type: 'text', assist: 'group-leave', contactIds: groupIds(original), label: 'Leave the group' }
  }
  if (/\bdemote\b|\bremove\b.+\bas (?:an )?admin\b|\b(?:remove|take away|revoke) (?:the )?admin\b/.test(text)) {
    const { person, contactIds } = memberCommand(original, contacts, loose)
    return { type: 'text', assist: 'group-demote', contactIds, detail: person?.id || '', label: person ? `Demote ${person.name}` : 'Demote admin' }
  }
  if (/\bpromote\b|\bmake\b.+\badmins?\b/.test(text)) {
    const { person, contactIds } = memberCommand(original, contacts, loose)
    return { type: 'text', assist: 'group-promote', contactIds, detail: person?.id || '', label: person ? `Promote ${person.name}` : 'Promote to admin' }
  }
  if (/^(?:remove|kick)\b/.test(text) && !/\bfavou?rites?\b|\bstar\b/.test(text) && (/\bgroup\b/.test(text) || /^kick\b/.test(text) || groupIds(original).length)) {
    const { person, contactIds } = memberCommand(original, contacts, loose)
    return { type: 'text', assist: 'group-remove', contactIds, detail: person?.id || '', label: person ? `Remove ${person.name}` : 'Remove from the group' }
  }
  if (/\b(?:group (?:photo|picture|pic|icon)|change the (?:photo|picture|icon)|(?:photo|picture) of the group)\b/.test(text)) {
    return { type: 'text', assist: 'group-picture', contactIds: groupIds(original), label: 'Group photo' }
  }
  if (/\bmark\b.*\bread\b/.test(text) || /^i(?:'ve| have)? read\b/.test(text)) {
    return { type: 'text', assist: 'mark-read', contactIds: loose.map((contact) => contact.id), label: 'Mark as read' }
  }
  if (/\bmark\b.*\bunread\b/.test(text)) return { ...base, type: 'unread', label: 'Mark as unread' }
  if (/^(?:talk to|chat with|open (?:the )?number)\b/.test(text)) {
    const phone = phoneIn(original)
    if (phone) {
      const detail = messageParts(original, 'talk to|chat with|open (?:the )?number', [], [PHONE_EN]).text
      return { type: 'text', phone, detail, contactIds: [], label: `Talk to +${phone}` }
    }
    if (loose.length) return { type: 'text', assist: 'open', contactIds: loose.map((contact) => contact.id), label: `Open ${loose[0]!.name}` }
  }
  if (/\block (?:the )?(?:app|arachat)\b/.test(text)) {
    const pin = original.match(/\b(\d{4})\b/)?.[1] || ''
    return { type: 'text', assist: 'lock-app', detail: pin, contactIds: [], label: 'Lock the app' }
  }
  if (/\b(?:log ?out|sign ?out|log me out|sign me out|exit arachat)\b/.test(text)) {
    return { type: 'text', assist: 'logout', contactIds: [], label: 'Sign out' }
  }
  if (/\b(?:what'?s pending|what is pending|anything pending|pending|what did we agree|open items)\b/.test(text)) {
    const { who, hint } = peopleAsked(original, contacts)
    return { type: 'text', assist: 'pending', contactIds: who.map((contact) => contact.id), detail: who.length ? '' : hint, label: who[0] ? `Pending with ${who[0].name}` : 'Pending' }
  }
  if (/\bsuggest (?:a |an )?(?:reply|response|answer)\b|\bwhat should i (?:reply|answer|say)\b/.test(text)) {
    const { who, hint } = peopleAsked(original, contacts)
    return { type: 'text', assist: 'suggest', contactIds: who.map((contact) => contact.id), detail: who.length ? '' : hint, label: who[0] ? `Suggestion for ${who[0].name}` : 'Suggested reply' }
  }
  if (/\b(?:summary|summari[sz]e|sum up|recap)\b/.test(text)) {
    const { who, hint } = peopleAsked(original, contacts)
    return { type: 'text', assist: 'summary', contactIds: who.map((contact) => contact.id), detail: who.length ? '' : hint, label: who[0] ? `Summary of ${who[0].name}` : 'Chat summary' }
  }
  if (/\bunread\b/.test(text)) return { type: 'text', assist: 'unread', contactIds: [], label: 'Unread' }
  if (/\bwho sent me (?:an? )?(?:audio|voice)|\b(?:audios?|voice (?:notes?|messages?)) (?:from |of )?today\b|\btoday'?s (?:audios?|voice notes?)\b/.test(text)) {
    return { type: 'text', assist: 'audio-today', contactIds: [], label: "Today's audio" }
  }
  if (/\b(?:what (?:came in|arrived|came|did i get) today|today'?s messages|messages (?:from |of )?today|(?:what'?s|anything) new today)\b/.test(text)) {
    return { type: 'text', assist: 'today', contactIds: [], label: 'What came in today' }
  }
  if (/\b(?:find|look for|look up|search for|where'?s|where is|where are)\b/.test(text)) {
    const detail = searchTerms(original, "find|look for|look up|search for|where'?s|where is|where are", loose)
    return { ...base, type: 'text', assist: 'find', detail, label: detail ? `Find: ${detail}` : 'Find', contactIds: loose.map((contact) => contact.id) }
  }
  if (/^(?:open|go to|switch to|jump to|show)\b/.test(text) && (/\b(?:chat|conversation)\b/.test(text) || loose.length)) {
    return { type: 'text', assist: 'open', contactIds: loose.map((contact) => contact.id), label: 'Open chat' }
  }
  if (/\b(?:invite link|group link|link to the group|get the link|generate (?:the |a )?link|create (?:an? )?invite)\b/.test(text)) {
    return { type: 'text', assist: 'group-link', contactIds: groupIds(original), label: 'Group link' }
  }
  if (/^add\b/.test(text) && !/\bfavou?rites?\b|\blist\b/.test(text)) {
    const { person, contactIds } = memberCommand(original, contacts, loose)
    return { type: 'text', assist: 'group-add', contactIds, detail: person?.id || '', label: person ? `Add ${person.name}` : 'Add to the group' }
  }
  // "remove Family from favorites": the chat's name can come between the words.
  if (/\b(?:remove\b.*\bfrom (?:the |my )?favou?rites|unfavou?rite)\b/.test(text)) return { ...base, type: 'unpin', label: 'Remove from favorites' }
  if (/\bpin (?:the )?(?:last |latest )?message\b/.test(text)) return { ...base, type: 'pinmsg', label: 'Pin the last message' }

  if (!/\b(?:unmute|mute|silence|notifications?|disappearing|temporary|vanishing|unblock|block|unarchive|archive|unpin|pin|favou?rites?|unstar|star|highlight|list|unread|clear|poll|call|info|details|search|select|export|close|theme|lock|report)\b/.test(text)) {
    return null
  }

  if (/\b(?:unmute|turn on (?:the )?notifications|enable notifications|notifications on)\b/.test(text)) return { ...base, type: 'unmute', label: 'Turn on notifications' }
  if (/\b(?:mute|silence)\b/.test(text)) {
    const detail = /\b8\s*h|\b8\s*hours?\b/.test(text) ? '8h' : /\bweek\b|\b7\s*days?\b/.test(text) ? '1w' : 'forever'
    const label = detail === '8h' ? 'Mute for 8 hours' : detail === '1w' ? 'Mute for 1 week' : 'Mute notifications'
    return { ...base, type: 'mute', detail, label }
  }
  if (/\b(?:disappearing|temporary messages|vanishing)\b/.test(text)) {
    const detail = /90/.test(text) ? '7776000' : /\b7\b|\bweek\b/.test(text) ? '604800' : /24|\bday\b/.test(text) ? '86400' : '0'
    const label =
      detail === '86400'
        ? 'Disappearing messages: 24 hours'
        : detail === '604800'
          ? 'Disappearing messages: 7 days'
          : detail === '7776000'
            ? 'Disappearing messages: 90 days'
            : 'Turn off disappearing messages'
    return { ...base, type: 'disappearing', detail, label }
  }
  if (/\bunblock\b/.test(text)) return { ...base, type: 'unblock', label: 'Unblock contact' }
  if (/\bblock\b/.test(text)) return { ...base, type: 'block', label: 'Block contact' }
  if (/\bunarchive\b/.test(text)) return { ...base, type: 'unarchive', label: 'Unarchive chat' }
  if (/\barchive\b/.test(text)) return { ...base, type: 'archive', label: 'Archive chat' }
  if (/\bunpin (?:the )?(?:last )?message\b/.test(text)) return { ...base, type: 'unpinmsg', label: 'Unpin message' }
  if (/\bunpin\b/.test(text)) return { ...base, type: 'unpin', label: 'Unpin chat' }
  if (/\b(?:unstar|remove (?:the )?star)\b/.test(text)) return { ...base, type: 'unstar', label: 'Remove star' }
  if (/\b(?:star|highlight)\b/.test(text)) return { ...base, type: 'star', label: 'Star message' }
  if (/\b(?:pin|favou?rites?)\b/.test(text)) return { ...base, type: 'pin', label: 'Add to favorites' }
  if (/\blist\b/.test(text)) {
    const name = original.replace(/^.*\blist\b\s*(?:(?:called|named)\s+)?/i, '').trim()
    return { ...base, type: 'label', detail: name, label: name ? `List ${name}` : 'List' }
  }
  if (/\bclear (?:the |this )?(?:chat|conversation)\b/.test(text)) return { ...base, type: 'clear', label: 'Clear chat' }
  if (/\bpoll\b/.test(text)) {
    const detail = original.replace(/^.*\bpoll\b\s*:?\s*/i, '').trim()
    return { ...base, type: 'poll', detail, label: 'Poll' }
  }
  if (/\b(?:call link|voice call)\b/.test(text)) return { ...base, type: 'call', detail: 'voice', label: 'Send call link' }
  if (/\b(?:video call|group call|new call|start a call)\b/.test(text)) return { ...base, type: 'call', detail: 'video', label: 'New call' }
  if (/\b(?:contact|group|chat) (?:info|details)\b|^(?:show )?(?:the )?info\b/.test(text)) {
    const rest = original.replace(/\b(?:show|the|contact|group|chat|info|details|of|for)\b/gi, ' ')
    return { type: 'text', local: 'info', contactIds: mentionedContacts(rest, contacts).map((contact) => contact.id), label: 'Contact info' }
  }
  if (/\bsearch\b/.test(text)) return { ...base, type: 'text', local: 'search', label: 'Search' }
  if (/\bselect (?:the )?messages?\b/.test(text)) return { ...base, type: 'text', local: 'select', label: 'Select messages' }
  if (/\bexport\b/.test(text)) return { ...base, type: 'text', local: 'export', label: 'Export chat' }
  if (/\bclose (?:the |this )?(?:chat|conversation)\b/.test(text)) return { ...base, type: 'text', local: 'close', label: 'Close chat' }
  if (/\btheme\b/.test(text)) {
    const detail = /\bgreen\b/.test(text) ? 'green' : /\b(?:sand|light)\b/.test(text) ? 'sand' : /\b(?:doodle|drawing)\b/.test(text) ? 'doodle' : /\b(?:dark|default)\b/.test(text) ? 'default' : ''
    return { ...base, type: 'text', local: 'theme', detail, label: 'Chat theme' }
  }
  if (/\block\b/.test(text)) return { ...base, type: 'text', local: 'lock', label: 'Lock chat' }
  if (/\breport\b/.test(text)) return { ...base, type: 'text', local: 'report', label: 'Report' }
  return null
}
