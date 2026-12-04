import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { ASSISTANT_GUIDE, parseCommand, type ParsedCommand } from '../src/commands.ts'
import { ASSISTANT_GUIDE_EN, parseEnglish, parseRequest } from '../src/commands-en.ts'
import { instantAnswer, suggestReply, summarizeChat, unreadDigest } from '../src/assist.ts'
import { setLanguageForTests } from '../src/i18n.ts'
import { dayLabel } from '../src/format.ts'
import { listChats, listMessages, loadProfile, runCommand, setChatLanguage, startChats, stopChats } from '../server/chats.ts'
import type { ChatMessage, Contact } from '../src/types.ts'

function contact(id: string, name: string, isGroup = false, phone = ''): Contact {
  return { id, name, isGroup, phone, initials: '', color: '', lastSeen: '', lastAt: 0, unread: 0 } as Contact
}

const contacts = [
  contact('ana', 'Ana Souza', false, '+5511999990001'),
  contact('pedro', 'Pedro Lima', false, '+5511999990002'),
  contact('bruno', 'Bruno', false, '+5511999990003'),
  contact('andre', 'André Costa', false, '+5511999990004'),
  contact('familia', 'Família', true),
]

const parse = (input: string) => parseEnglish(input, contacts)
const names = (ids: string[] = []) => ids.map((id) => contacts.find((item) => item.id === id)?.name)

after(() => stopChats())

test('the English guide has an example for every Portuguese one, and they mean the same', () => {
  assert.equal(ASSISTANT_GUIDE_EN.length, ASSISTANT_GUIDE.length)
  ASSISTANT_GUIDE_EN.forEach((section, index) => {
    const pt = ASSISTANT_GUIDE[index]!
    assert.equal(section.examples.length, pt.examples.length, section.title)
    section.examples.forEach((example, at) => {
      const en = parse(example)
      const same = parseCommand(pt.examples[at]!, contacts)
      assert.ok(en, `not parsed: ${example}`)
      const shape = (parsed: ParsedCommand | null) => ({ type: parsed?.type, assist: parsed?.assist, local: parsed?.local, people: names(parsed?.contactIds), phone: parsed?.phone || '' })
      assert.deepEqual(shape(en), shape(same), `${example} ≠ ${pt.examples[at]}`)
    })
  })
})

test('send: the message and who gets it', () => {
  const cases: [string, string[], string][] = [
    ['send hi to Ana', ['Ana Souza'], 'hi'],
    ['send good morning to Ana Souza', ['Ana Souza'], 'good morning'],
    ['tell Pedro that Ana arrived', ['Pedro Lima'], 'Ana arrived'],
    ['text Ana: running late, sorry', ['Ana Souza'], 'running late, sorry'],
    ['send a message to Ana saying the payment went through', ['Ana Souza'], 'the payment went through'],
    ["send I'm going to the office to Bruno", ['Bruno'], "I'm going to the office"],
    ['say hi to André', ['André Costa'], 'hi'],
    ['send good morning', [], 'good morning'],
    ['can you send hi to Ana?', ['Ana Souza'], 'hi'],
    // Lists of names: all of them get the message.
    ['send happy new year, {name}! to Ana, Bruno and Pedro', ['Ana Souza', 'Bruno', 'Pedro Lima'], 'happy new year, {name}!'],
    ['send hi to Ana and Bruno', ['Ana Souza', 'Bruno'], 'hi'],
    ['send hi to Ana, Bruno, and Pedro', ['Ana Souza', 'Bruno', 'Pedro Lima'], 'hi'],
    ['send hi to Ana, Bruno', ['Ana Souza', 'Bruno'], 'hi'],
    ['tell Ana, Bruno and Pedro that dinner is ready', ['Ana Souza', 'Bruno', 'Pedro Lima'], 'dinner is ready'],
    // Right after the verb, a list needs its "and": here Pedro is part of the message.
    ['tell Ana, Pedro arrived', ['Ana Souza'], 'Pedro arrived'],
    ['send hi to Ana and ask her about Pedro', ['Ana Souza'], 'hi and ask her about Pedro'],
  ]
  for (const [input, people, text] of cases) {
    const parsed = parse(input)
    assert.equal(parsed?.type, 'text', input)
    assert.deepEqual(names(parsed?.contactIds), people, input)
    assert.equal(parsed?.detail, text, input)
  }
})

test('send to a phone number keeps the message', () => {
  const parsed = parse('send hi there to 11 99999-8888')
  assert.equal(parsed?.phone, '5511999998888')
  assert.equal(parsed?.detail, 'hi there')
})

test('questions are not sends', () => {
  assert.equal(parse('what did Ana send?'), null)
  assert.equal(parse('tell me the time'), null)
  assert.equal(parse('send me the time')?.type ?? null, null)
})

test('files, contacts and replies', () => {
  const photo = parse('send photo to André')
  assert.equal(photo?.type, 'photo')
  assert.deepEqual(names(photo?.contactIds), ['André Costa'])
  const card = parse("send Pedro's contact to Ana")
  assert.equal(card?.type, 'contact')
  assert.equal(card?.detail, 'Pedro Lima|+5511999990002')
  assert.deepEqual(names(card?.contactIds), ['Ana Souza'])
  const reply = parse("reply to Ana that I'm late")
  assert.equal(reply?.type, 'reply')
  assert.deepEqual(names(reply?.contactIds), ['Ana Souza'])
  assert.equal(reply?.detail, "I'm late")
})

test('chat actions and their details', () => {
  assert.deepEqual([parse('mute for 8 hours')?.type, parse('mute for 8 hours')?.detail], ['mute', '8h'])
  assert.equal(parse('unmute the chat')?.type, 'unmute')
  assert.equal(parse('disappearing messages 7 days')?.detail, '604800')
  assert.equal(parse('turn off disappearing messages')?.detail, '0')
  assert.equal(parse('delete for me')?.detail, 'me')
  assert.equal(parse('please archive this chat')?.type, 'archive')
  assert.equal(parse('unarchive the chat')?.type, 'unarchive')
  assert.equal(parse('mark as unread')?.type, 'unread')
  assert.deepEqual(names(parse('mark Ana as read')?.contactIds), ['Ana Souza'])
  assert.equal(parse('lock the app 1234')?.detail, '1234')
  assert.equal(parse('change the theme to green')?.detail, 'green')
})

test('assistant requests: who and what', () => {
  const summary = parse("summarize Bruno's chat")
  assert.equal(summary?.assist, 'summary')
  assert.deepEqual(names(summary?.contactIds), ['Bruno'])
  const unknown = parse("summarize Kadu's chat")
  assert.deepEqual(unknown?.contactIds, [])
  assert.equal(unknown?.detail, 'Kadu')
  const find = parse('find the report from Ana')
  assert.equal(find?.assist, 'find')
  assert.equal(find?.detail, 'report')
  assert.deepEqual(names(find?.contactIds), ['Ana Souza'])
  const group = parse('create a group Trip with Ana and Pedro')
  assert.equal(group?.detail, 'Trip')
  assert.deepEqual(names(group?.contactIds).sort(), ['Ana Souza', 'Pedro Lima'])
  const openReply = parse("open Ana and reply I'll be there at 8")
  assert.equal(openReply?.assist, 'open')
  assert.equal(openReply?.thenReply, "I'll be there at 8")
  assert.equal(parse('rename the group Família to Trip to Bahia')?.detail, 'Trip to Bahia')
  assert.deepEqual(names(parse('rename the group Família to Trip to Bahia')?.contactIds), ['Família'])
})

test('in English, Portuguese commands still work', () => {
  setLanguageForTests('en')
  try {
    const parsed = parseRequest('manda oi pra Ana', contacts)
    assert.equal(parsed?.detail, 'oi')
    assert.equal(parsed?.label, 'Send: oi', 'the label follows the app language')
    assert.equal(parseRequest('send hi to Ana', contacts)?.detail, 'hi')
  } finally {
    setLanguageForTests('pt')
  }
  assert.equal(parseRequest('send hi to Ana', contacts), null, 'in Portuguese, only Portuguese commands')
})

test("the assistant's own answers in English", () => {
  setLanguageForTests('en')
  try {
    const message = (text: string, fromMe = false): ChatMessage => ({ id: text, contactId: 'ana', text, fromMe, at: 0, status: 'read' }) as ChatMessage
    assert.equal(suggestReply([message('Thanks!')]), "You're welcome.")
    assert.equal(suggestReply([message('Can you call me?')]), "Let me check and I'll get back to you.")
    assert.match(summarizeChat('Ana', [message('hi'), message('hello', true)]), /^With Ana I saw 2 messages\. At the end, Ana said “hi” and you said “hello”\.$/)
    assert.equal(instantAnswer('what is 2 + 3'), "That's 5.")
    assert.match(instantAnswer('what time is it') ?? '', /^It's .+ now\.$/)
    assert.equal(unreadDigest([{ ...contacts[0]!, unread: 2 }, { ...contacts[2]!, unread: 1 }]).text, 'You have unread messages from Ana Souza, with 2 and Bruno.')
    assert.equal(dayLabel(Date.now()), 'Today')
  } finally {
    setLanguageForTests('pt')
  }
})

test('the test chats in English', async () => {
  setChatLanguage('en')
  await startChats()
  const chats = listChats()
  assert.ok(chats.some((chat) => chat.name === 'Mom'))
  assert.ok(chats.some((chat) => chat.name === 'Family' && chat.isGroup))
  const pedro = listMessages('u_pedro').map((message) => message.text)
  assert.ok(pedro.some((text) => text.includes('payment')), 'the "where\'s Pedro\'s payment" suggestion finds something')
  const archived = await runCommand({ type: 'archive', contactIds: ['u_ana'] })
  assert.equal('message' in archived ? archived.message : '', 'Chat archived.')
  assert.equal((await loadProfile('u_ana')).disappearing, 'Off')

  // Switching back makes them again in Portuguese.
  setChatLanguage('pt')
  assert.ok(listChats().some((chat) => chat.name === 'Mãe'))
  assert.equal(listChats().find((chat) => chat.id === 'u_ana')?.archived, false, 'made again from zero')
})
