import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isLocalMessage,
  layoutThread,
  threadDays,
  mediaFields,
  pendingMessage,
  removeMessage,
  replaceLocalMessage,
  upsertMessage,
  type MessagesByContact,
} from '../src/messages.ts'
import type { ChatMessage } from '../src/types.ts'

const CHAT = 'u_ana'

function serverMessage(fields: Partial<ChatMessage> = {}): ChatMessage {
  return { id: 'm_1', contactId: CHAT, text: 'oi', fromMe: true, at: 1000, status: 'sent', ...fields }
}

const thread = (state: MessagesByContact) => state[CHAT] ?? []

test('a pending message is mine, has a local id and shows a clock', () => {
  const local = pendingMessage(CHAT, { text: 'oi' })
  assert.equal(local.status, 'pending')
  assert.equal(local.fromMe, true)
  assert.equal(local.contactId, CHAT)
  assert.ok(isLocalMessage(local))
  assert.ok(!isLocalMessage(serverMessage()))
  assert.notEqual(pendingMessage(CHAT, { text: 'oi' }).id, local.id, 'each one gets its own id')
})

test('status moves forward: sent, delivered, read', () => {
  let state = upsertMessage({}, serverMessage())
  state = upsertMessage(state, serverMessage({ status: 'delivered' }))
  assert.equal(thread(state)[0]!.status, 'delivered')
  state = upsertMessage(state, serverMessage({ status: 'read' }))
  assert.equal(thread(state)[0]!.status, 'read')
})

test('a late "delivered" does not undo "read"', () => {
  let state = upsertMessage({}, serverMessage({ status: 'read' }))
  const before = state
  state = upsertMessage(state, serverMessage({ status: 'delivered' }))
  assert.equal(thread(state)[0]!.status, 'read')
  assert.equal(state, before, 'nothing changed, so the same object comes back (no new render)')
})

test('messages stay in time order', () => {
  let state = upsertMessage({}, serverMessage({ id: 'm_2', at: 2000 }))
  state = upsertMessage(state, serverMessage({ id: 'm_1', at: 1000 }))
  assert.deepEqual(thread(state).map((item) => item.id), ['m_1', 'm_2'])
})

test('the server answer replaces the clock message and keeps its key', () => {
  const local = pendingMessage(CHAT, { text: 'oi', at: 1000 })
  let state = upsertMessage({}, local)
  state = replaceLocalMessage(state, local, serverMessage({ at: 1005 }))
  assert.equal(thread(state).length, 1)
  assert.equal(thread(state)[0]!.id, 'm_1')
  assert.equal(thread(state)[0]!.status, 'sent')
  assert.equal(thread(state)[0]!.key, local.id, 'same React key, so the bubble is not drawn again')
})

test('no double bubble when the server copy arrives before the answer', () => {
  const local = pendingMessage(CHAT, { text: 'oi', at: 1000 })
  let state = upsertMessage({}, local)
  // The 'message' event comes first...
  state = upsertMessage(state, serverMessage({ at: 1005 }))
  assert.equal(thread(state).length, 1)
  assert.equal(thread(state)[0]!.key, local.id)
  // ...then the answer to 'send'.
  state = replaceLocalMessage(state, local, serverMessage({ at: 1005 }))
  assert.equal(thread(state).length, 1)
  assert.equal(thread(state)[0]!.key, local.id)
})

test('the same text sent twice: each server copy takes the oldest clock message', () => {
  const first = pendingMessage(CHAT, { text: 'oi', at: 1000 })
  const second = pendingMessage(CHAT, { text: 'oi', at: 1001 })
  let state = upsertMessage(upsertMessage({}, first), second)
  state = upsertMessage(state, serverMessage({ id: 'm_1', at: 1002 }))
  assert.equal(thread(state).find((item) => item.id === 'm_1')!.key, first.id)
  assert.ok(thread(state).some((item) => item.id === second.id), 'the second one still shows a clock')
})

test('a message from the other person never replaces my clock message', () => {
  const local = pendingMessage(CHAT, { text: 'oi', at: 1000 })
  const state = upsertMessage(upsertMessage({}, local), serverMessage({ fromMe: false }))
  assert.equal(thread(state).length, 2)
})

test('when sending fails, the clock message goes away', () => {
  const local = pendingMessage(CHAT, { text: 'oi' })
  const state = replaceLocalMessage(upsertMessage({}, local), local, undefined)
  assert.equal(thread(state).length, 0)
})

test('removing a message that is not there changes nothing', () => {
  const state = upsertMessage({}, serverMessage())
  assert.equal(removeMessage(state, CHAT, 'm_x'), state)
  assert.equal(removeMessage(state, 'u_other', 'm_1'), state)
})

test('a file I send looks like the server copy: same kind and text', () => {
  const file = { name: 'nota.pdf', mimetype: 'application/pdf', data: 'QUJD' }
  assert.deepEqual(mediaFields(file, 'document', ''), {
    text: 'nota.pdf',
    kind: 'document',
    gif: undefined,
    media: 'data:application/pdf;base64,QUJD',
    filename: 'nota.pdf',
  })
  const photo = mediaFields({ name: 'a.jpg', mimetype: 'image/jpeg', data: 'data:image/jpeg;base64,QUJD' }, 'photo', ' praia ')
  assert.equal(photo.kind, 'image')
  assert.equal(photo.text, 'praia')
  assert.equal(photo.media, 'data:image/jpeg;base64,QUJD', 'a data: URL is kept as it is')
  assert.equal(mediaFields(file, 'gif', '').kind, 'video')
  assert.equal(mediaFields(file, 'gif', '').gif, true)
})

test('thread layout: a date pill per day, and groups by sender', () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).getTime()
  const now = at(30, 12)
  const msg = (id: string, time: number, fields: Partial<ChatMessage> = {}) => serverMessage({ id, at: time, fromMe: false, ...fields })
  const items = layoutThread(
    [
      msg('a', at(29, 20)),
      msg('b', at(29, 20, 1)),
      msg('c', at(29, 21), { fromMe: true }),
      msg('d', at(30, 0, 45)), // a new day always starts a new group
      msg('e', at(30, 0, 50)),
      msg('f', at(30, 9), { authorId: 'u_jose' }),
      msg('g', at(30, 9, 1), { authorId: 'u_ana' }),
    ],
    now,
  )
  const shape = items.map((item) => (item.type === 'day' ? `[${item.label}]` : `${item.message.id}${item.groupStart ? '*' : ''}`))
  assert.deepEqual(shape, ['[Ontem]', 'a*', 'b', 'c*', '[Hoje]', 'd*', 'e', 'f*', 'g*'])
})

test('thread layout: the same sender after midnight still starts a new group', () => {
  const day1 = new Date(2026, 10, 29, 23, 59).getTime()
  const day2 = new Date(2026, 10, 30, 0, 1).getTime()
  const items = layoutThread([serverMessage({ id: 'x', at: day1 }), serverMessage({ id: 'y', at: day2 })], day2)
  assert.deepEqual(
    items.map((item) => (item.type === 'day' ? item.label : `${item.message.id}:${item.groupStart}`)),
    ['Ontem', 'x:true', 'Hoje', 'y:true'],
  )
})

test('thread days: each day holds its own messages, for one sticky date pill at a time', () => {
  const at = (day: number, hour: number) => new Date(2026, 10, day, hour).getTime()
  const days = threadDays(
    [
      serverMessage({ id: 'a', at: at(28, 10), fromMe: false }),
      serverMessage({ id: 'b', at: at(28, 11), fromMe: false }),
      serverMessage({ id: 'c', at: at(30, 9) }),
    ],
    at(30, 12),
  )
  assert.deepEqual(
    days.map((day) => [day.label, day.rows.map((row) => `${row.message.id}${row.groupStart ? '*' : ''}`).join(' ')]),
    [['Sábado', 'a* b'], ['Hoje', 'c*']],
  )
  assert.deepEqual(threadDays([]), [])
})
