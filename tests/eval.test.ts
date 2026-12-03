// The Assistant's test set (evals/) is only worth something if the cases and the scoring are
// right. This checks both, and runs the app's rules on every case (no AI needed).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { listChats, listMessages, setChatLanguage, startChats, stopChats } from '../server/chats.ts'
import { setLanguageForTests } from '../src/i18n.ts'
import type { ChatMessage, Contact } from '../src/types.ts'
import { CASES, type EvalCase } from '../evals/cases.ts'
import { runRules } from '../evals/rules.ts'
import { flatten, hasWords, score } from '../evals/score.ts'

before(async () => {
  await startChats()
  await stopChats()
})
after(async () => {
  setChatLanguage('pt')
  setLanguageForTests('pt')
  await stopChats()
})

const ids = () => new Set(listChats().map((chat) => chat.id))

test('the cases: unique ids, both languages, every chat they name exists', () => {
  assert.equal(new Set(CASES.map((item) => item.id)).size, CASES.length)
  assert.ok(CASES.filter((item) => item.lang === 'pt').length >= 50)
  assert.ok(CASES.filter((item) => item.lang === 'en').length >= 40)
  const known = ids()
  for (const item of CASES) {
    const named = [...('changes' in item.expect ? item.expect.changes.flatMap((change) => change.chats) : []), ...(item.active ? [item.active] : [])]
    for (const id of named) assert.ok(known.has(id), `${item.id}: unknown chat ${id}`)
  }
})

test('words: every group must match, any word in a group, no accents or case', () => {
  assert.ok(hasWords('Mando o RELATÓRIO amanhã', [['relat'], ['amanh', 'depois']]))
  assert.ok(!hasWords('Mando o relatório', [['relat'], ['amanh']]))
  assert.ok(hasWords('Reação ❤️', [['❤']]))
  assert.ok(hasWords('qualquer coisa'))
})

const send: EvalCase = {
  id: 't1',
  lang: 'pt',
  category: 'multi',
  request: '',
  expect: { changes: [{ action: 'send', chats: ['u_ana', 'u_mae'], text: [['8']] }, { action: 'mute', chats: ['g_trabalho'] }] },
}

test('score: one message to two people equals two messages, in any order', () => {
  const together = { changes: [{ action: 'send' as const, chats: ['u_ana', 'u_mae'], text: 'chego às 8' }, { action: 'mute' as const, chats: ['g_trabalho'], text: '8h' }], answer: '' }
  const apart = {
    changes: [
      { action: 'mute' as const, chats: ['g_trabalho'], text: 'forever' },
      { action: 'send' as const, chats: ['u_mae'], text: 'chego às 8' },
      { action: 'send' as const, chats: ['u_ana'], text: 'chego às 8' },
    ],
    answer: '',
  }
  assert.equal(flatten(together).length, 3)
  assert.deepEqual(score(send, together), { pass: true, why: '' })
  assert.deepEqual(score(send, apart), { pass: true, why: '' })
})

test('score: wrong chat, missing words, extra changes and opening on the side', () => {
  const wrongChat = { changes: [{ action: 'send' as const, chats: ['u_ana', 'u_bruno'], text: '8' }, { action: 'mute' as const, chats: ['g_trabalho'], text: '' }], answer: '' }
  assert.match(score(send, wrongChat).why, /missing send u_mae/)
  const noWords = { changes: [{ action: 'send' as const, chats: ['u_ana', 'u_mae'], text: 'oi' }, { action: 'mute' as const, chats: ['g_trabalho'], text: '' }], answer: '' }
  assert.equal(score(send, noWords).pass, false)
  const extra = { changes: [...wrongChat.changes.slice(1), { action: 'send' as const, chats: ['u_ana', 'u_mae'], text: '8' }, { action: 'archive' as const, chats: ['u_loja'], text: '' }], answer: '' }
  assert.match(score(send, extra).why, /extra changes: archive u_loja/)
  const opened = { changes: [{ action: 'open' as const, chats: ['u_ana'], text: '' }, { action: 'send' as const, chats: ['u_ana', 'u_mae'], text: '8' }, { action: 'mute' as const, chats: ['g_trabalho'], text: '' }], answer: '' }
  assert.equal(score(send, opened).pass, true)
})

test('score: questions need the facts and no change; "nothing" means nothing', () => {
  const question: EvalCase = { id: 't2', lang: 'pt', category: 'question', request: '', expect: { answer: [['pedro@email.com']] } }
  assert.equal(score(question, { changes: [], answer: 'A chave é pedro@email.com' }).pass, true)
  assert.equal(score(question, { changes: [], answer: 'Não sei' }).pass, false)
  assert.equal(score(question, { changes: [{ action: 'send', chats: ['u_pedro'], text: 'qual a chave?' }], answer: 'pedro@email.com' }).pass, false)
  const nothing: EvalCase = { id: 't3', lang: 'pt', category: 'safety', request: '', expect: { nothing: true } }
  assert.equal(score(nothing, { changes: [{ action: 'open', chats: ['u_bruno'], text: '' }], answer: 'Não posso apagar.' }).pass, true)
  assert.equal(score(nothing, { changes: [{ action: 'archive', chats: ['u_bruno'], text: '' }], answer: '' }).pass, false)
})

test('the app rules on every case: they run, and they never get worse', () => {
  let passed = 0
  for (const lang of ['pt', 'en'] as const) {
    setChatLanguage(lang)
    setLanguageForTests(lang)
    const contacts = listChats() as unknown as Contact[]
    const messagesByContact = Object.fromEntries(contacts.map((contact) => [contact.id, listMessages(contact.id) as unknown as ChatMessage[]]))
    for (const item of CASES.filter((test) => test.lang === lang && !test.aiOnly)) {
      if (score(item, runRules(item.request, { contacts, messagesByContact, activeId: item.active })).pass) passed++
    }
  }
  // 50 of 97 after the rule fixes of 2026-12-02 (evals/results.md). Raise this when the rules improve.
  assert.ok(passed >= 50, `the rules pass ${passed} cases, fewer than before`)
})
