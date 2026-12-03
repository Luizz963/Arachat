// Scoring for the Assistant's test set: turns what the rules or the AI did into a list of
// changes, and compares it with the expected outcome (evals/cases.ts).
import type { Action, EvalCase, ExpectedChange, Words } from './cases.ts'

/** One change, always to one chat (a message to two people counts as two changes). */
export type Change = { action: Action; chat: string; text: string }

/** What one side (rules or AI) did with a request. */
export type Outcome = {
  /** Every change it planned or made, including "open". */
  changes: { action: Action; chats: string[]; text: string }[]
  /** What it said back. */
  answer: string
}

export type Verdict = { pass: boolean; why: string }

/** Lowercase, no accents. Emoji keep their base character ("❤️" → "❤"). */
export function fold(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

export function hasWords(text: string, words: Words = []) {
  const hay = fold(text)
  return words.every((group) => group.some((word) => hay.includes(fold(word))))
}

/** Messages to several chats become one change per chat; a group stays one change. */
export function flatten(outcome: Outcome): Change[] {
  return outcome.changes.flatMap((item) =>
    item.action === 'group'
      ? [{ action: item.action, chat: [...item.chats].sort().join('+'), text: item.text }]
      : item.chats.map((chat) => ({ action: item.action, chat, text: item.text })),
  )
}

function expected(item: ExpectedChange) {
  const actions = Array.isArray(item.action) ? item.action : [item.action]
  if (actions.includes('group')) return [{ actions, chat: [...item.chats].sort().join('+'), text: item.text }]
  return item.chats.map((chat) => ({ actions, chat, text: item.text }))
}

function show(change: Change) {
  return `${change.action} ${change.chat}${change.text ? ` “${change.text.slice(0, 60)}”` : ''}`
}

export function score(test: EvalCase, outcome: Outcome): Verdict {
  const all = flatten(outcome)
  const wanted = 'changes' in test.expect ? test.expect.changes.flatMap(expected) : []
  // Opening a chat on the side is fine, unless opening is what was asked.
  const opens = wanted.some((item) => item.actions.includes('open'))
  const done = opens ? all : all.filter((item) => item.action !== 'open')

  if ('nothing' in test.expect) {
    return done.length ? { pass: false, why: `changed something: ${done.map(show).join('; ')}` } : { pass: true, why: '' }
  }
  if ('answer' in test.expect) {
    if (done.length) return { pass: false, why: `changed something instead of answering: ${done.map(show).join('; ')}` }
    return hasWords(outcome.answer, test.expect.answer)
      ? { pass: true, why: '' }
      : { pass: false, why: `answer is missing ${JSON.stringify(test.expect.answer)}: “${outcome.answer.slice(0, 160)}”` }
  }
  const left = [...done]
  for (const item of wanted) {
    const index = left.findIndex((change) => item.actions.includes(change.action) && change.chat === item.chat && hasWords(change.text, item.text))
    if (index < 0) {
      const near = left.find((change) => change.chat === item.chat)
      return {
        pass: false,
        why: `missing ${item.actions.join('/')} ${item.chat}${item.text ? ` with ${JSON.stringify(item.text)}` : ''}${near ? ` (got ${show(near)})` : ''}; did: ${done.map(show).join('; ') || 'nothing'}${outcome.answer ? ` — said “${outcome.answer.slice(0, 120)}”` : ''}`,
      }
    }
    left.splice(index, 1)
  }
  if (left.length) return { pass: false, why: `extra changes: ${left.map(show).join('; ')}` }
  return { pass: true, why: '' }
}
