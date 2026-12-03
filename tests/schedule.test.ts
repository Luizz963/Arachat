// Scheduled messages and smart replies: the time words, the server's list and timers, the
// Assistant's "agenda ..." rule, the agent's schedule_message tool, and the reply suggestions.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import * as chats from '../server/chats.ts'
import { runAgent, type CallModel, type ModelMessage } from '../server/agent-loop.ts'
import { readReplies } from '../server/replies.ts'
import { describeWhen, findWhen, localStamp, parseStamp, withoutWhen } from '../server/when.ts'
import { setLanguageForTests } from '../src/i18n.ts'
import { smartReplies } from '../src/replies.ts'
import { parseSchedule } from '../src/schedule.ts'
import type { ChatMessage, Contact } from '../src/types.ts'

before(async () => {
  await chats.startChats()
})
after(async () => {
  await chats.stopChats()
})

// Thursday, 3 December 2026, 10:00 (local time).
const NOW = new Date(2026, 11, 3, 10, 0)
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()
const when = (text: string) => findWhen(text, NOW)?.at ?? null

test('time words in Portuguese and English', () => {
  assert.equal(when('agenda bom dia pra Ana amanhã às 8h'), at(4, 8))
  assert.equal(when('amanhã 8h30'), at(4, 8, 30))
  assert.equal(when('hoje às 18:30'), at(3, 18, 30))
  assert.equal(when('daqui a 2 horas'), at(3, 12))
  assert.equal(when('daqui a meia hora'), at(3, 10, 30))
  assert.equal(when('sábado'), at(5, 9))
  assert.equal(when('amanhã de manhã'), at(4, 9))
  assert.equal(when('hoje à noite'), at(3, 20))
  assert.equal(when('ao meio-dia'), at(3, 12))
  assert.equal(when('quinta às 9'), at(10, 9), 'today is Thursday and 9:00 has passed: next week')
  assert.equal(when('às 3 da tarde'), at(3, 15))
  assert.equal(when('às 3'), at(3, 15), '3:00 has passed, 15:00 has not')
  assert.equal(when('às 8'), at(3, 20), '8:00 has passed, 20:00 is still ahead today')
  assert.equal(when('às 9h'), at(3, 21))
  assert.equal(when('tomorrow at 8am'), at(4, 8))
  assert.equal(when('on friday at 6pm'), at(4, 18))
  assert.equal(when('in 30 minutes'), at(3, 10, 30))
  assert.equal(when('in an hour'), at(3, 11))
  assert.equal(when('tonight'), at(3, 20))
  assert.equal(when('at noon'), at(3, 12))
})

test('no time, a wrong time, too far, or a time inside the message itself', () => {
  assert.equal(when('manda oi pra Ana'), null)
  assert.equal(when('às 25h'), null)
  assert.equal(when('daqui a 900 horas'), null)
  assert.equal(when('agenda “te vejo amanhã às 8” pra Ana'), null)
  assert.equal(when('agenda “te vejo amanhã às 8” pra Ana sexta às 9'), at(4, 9))
})

test('the rest of the request without the time words', () => {
  const read = (text: string) => withoutWhen(text, findWhen(text, NOW)!)
  assert.equal(read('agenda bom dia pra Ana amanhã às 8h'), 'agenda bom dia pra Ana')
  assert.equal(read('agenda pra Mãe hoje às 18:30: cheguei'), 'agenda pra Mãe: cheguei')
  assert.equal(read('schedule hi to Bruno in 30 minutes'), 'schedule hi to Bruno')
  assert.equal(read('agenda oi pra Ana ao meio-dia'), 'agenda oi pra Ana')
})

test('stamps for the agent, and the time as people read it', () => {
  assert.equal(localStamp(NOW), '2026-12-03 10:00')
  assert.equal(parseStamp('2026-12-04 08:00'), at(4, 8))
  assert.equal(parseStamp('2026-12-04T08:05:00'), at(4, 8, 5))
  assert.equal(parseStamp('2026-02-30 08:00'), null)
  assert.equal(parseStamp('amanhã'), null)
  assert.equal(describeWhen(at(3, 18), 'pt', NOW), 'hoje às 18:00')
  assert.equal(describeWhen(at(4, 8), 'pt', NOW), 'amanhã às 08:00')
  assert.equal(describeWhen(at(5, 9), 'pt', NOW), 'sábado às 09:00')
  assert.equal(describeWhen(at(4, 8), 'en', NOW), 'tomorrow at 08:00 AM')
  assert.equal(describeWhen(at(20, 9), 'pt', NOW), '20/12 às 09:00')
})

const idOf = (name: string) => chats.listChats().find((chat) => chat.name === name)!.id

test('the server keeps the scheduled message, sends it on time, and can cancel one', async () => {
  const ana = idOf('Ana Souza')
  const bruno = idOf('Bruno')
  const seen: { id: string }[][] = []
  const listener = (items: { id: string }[]) => seen.push(items)
  chats.chatEvents.on('scheduled', listener)
  try {
    const [soon] = await chats.scheduleMessage([ana], '  agendada de teste  ', Date.now() + 150)
    const [later] = await chats.scheduleMessage([bruno], 'não vai sair', Date.now() + 60_000)
    assert.equal(soon!.text, 'agendada de teste')
    assert.deepEqual(chats.listScheduled().map((item) => item.id), [soon!.id, later!.id])
    assert.ok(!chats.listMessages(ana).some((message) => message.text === 'agendada de teste'), 'not sent yet')

    await chats.cancelScheduled(later!.id)
    await new Promise((resolve) => setTimeout(resolve, 400))
    const sent = chats.listMessages(ana).at(-1)!
    assert.equal(sent.text, 'agendada de teste')
    assert.equal(sent.fromMe, true)
    assert.deepEqual(chats.listScheduled(), [])
    assert.ok(seen.length >= 3, 'the app is told on every change')
    await assert.rejects(chats.cancelScheduled(later!.id), /não existe/)
  } finally {
    chats.chatEvents.off('scheduled', listener)
  }
})

test('the server refuses empty, past, too far and unknown chats', async () => {
  const ana = idOf('Ana Souza')
  await assert.rejects(chats.scheduleMessage([ana], '   ', Date.now() + 60_000), /vazia/)
  await assert.rejects(chats.scheduleMessage([ana], 'oi', Date.now() - 1000), /futuro/)
  await assert.rejects(chats.scheduleMessage([ana], 'oi', Date.now() + 31 * 86_400_000), /30 dias/)
  await assert.rejects(chats.scheduleMessage(['u_nobody'], 'oi', Date.now() + 60_000), /inválido/)
  await assert.rejects(chats.scheduleMessage([], 'oi', Date.now() + 60_000), /para quem/)
  assert.deepEqual(chats.listScheduled(), [])
})

function contact(id: string, name: string, isGroup = false): Contact {
  return { id, name, isGroup, phone: '', initials: '', color: '', lastSeen: '', lastAt: 0 } as Contact
}
const people = [contact('ana', 'Ana Souza'), contact('mae', 'Mãe'), contact('bruno', 'Bruno'), contact('familia', 'Família', true)]

test('the Assistant rule: "agenda ..." with a time, and nothing else', () => {
  setLanguageForTests('pt')
  assert.deepEqual(parseSchedule('agenda bom dia pra Ana amanhã às 8h', people, NOW), { contactIds: ['ana'], text: 'bom dia', at: at(4, 8) })
  assert.deepEqual(parseSchedule('agenda pra Mãe hoje às 18:30: cheguei', people, NOW), { contactIds: ['mae'], text: 'cheguei', at: at(3, 18, 30) })
  assert.deepEqual(parseSchedule('agenda “te vejo às 8” pra Bruno sexta às 9', people, NOW), { contactIds: ['bruno'], text: 'te vejo às 8', at: at(4, 9) })
  assert.deepEqual(parseSchedule('programa uma mensagem de parabéns pra Família sábado às 10', people, NOW), { contactIds: ['familia'], text: 'parabéns', at: at(5, 10) })
  // No scheduling word: a message about a time, sent now.
  assert.equal(parseSchedule('diz pro Bruno que o jogo é sábado às 10', people, NOW), null)
  assert.match((parseSchedule('agenda bom dia pra Ana', people, NOW) as { error: string }).error, /Diga quando/)
  assert.match((parseSchedule('agenda amanhã às 8h', people, NOW) as { error: string }).error, /Não entendi/)

  setLanguageForTests('en')
  assert.deepEqual(parseSchedule('schedule good morning to Ana tomorrow at 8am', people, NOW), { contactIds: ['ana'], text: 'good morning', at: at(4, 8) })
  assert.deepEqual(parseSchedule('schedule "see you" to Bruno in 30 minutes', people, NOW), { contactIds: ['bruno'], text: 'see you', at: at(3, 10, 30) })
  setLanguageForTests('pt')
})

/** A fake model that plays the given turns in order. */
function scripted(turns: { text?: string; calls?: { name: string; args: Record<string, unknown> }[] }[]) {
  const seen: ModelMessage[][] = []
  let index = 0
  const call: CallModel = async (messages) => {
    seen.push(structuredClone(messages))
    const turn = turns[Math.min(index++, turns.length - 1)]!
    const calls = (turn.calls ?? []).map((item, n) => ({ id: `c${index}_${n}`, name: item.name, args: item.args }))
    const message: ModelMessage = {
      role: 'assistant',
      content: turn.text ?? null,
      ...(calls.length ? { tool_calls: calls.map((item) => ({ id: item.id, type: 'function', function: { name: item.name, arguments: JSON.stringify(item.args) } })) } : {}),
    }
    return { text: turn.text ?? '', calls, message }
  }
  return { call, seen }
}

test('the agent plans a scheduled message, and checks the time it gives', async () => {
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  tomorrow.setHours(8, 0, 0, 0)
  const model = scripted([
    {
      calls: [
        { name: 'schedule_message', args: { to: ['Ana'], text: 'Bom dia!', at: '2020-01-01 08:00' } },
        { name: 'schedule_message', args: { to: ['Ana'], text: 'Bom dia!', at: 'amanhã cedo' } },
        { name: 'schedule_message', args: { to: ['Ana'], text: 'Bom dia!', at: localStamp(tomorrow) } },
      ],
    },
    { text: 'Agendei pra amanhã, é só confirmar.' },
  ])
  const result = await runAgent({ text: 'manda bom dia pra Ana amanhã às 8' }, model.call)
  assert.match(String(model.seen[0]![0]!.content), /Now: .*\(\d{4}-\d{2}-\d{2} \d{2}:\d{2}\)/)
  const answers = model.seen[1]!.filter((item) => item.role === 'tool').map((item) => String(item.content))
  assert.match(answers[0]!, /has passed/)
  assert.match(answers[1]!, /YYYY-MM-DD HH:MM/)
  assert.match(answers[2]!, /NOT happened yet/)
  assert.deepEqual(result.actions, [
    { action: 'schedule', contactIds: [idOf('Ana Souza')], text: 'Bom dia!', at: tomorrow.getTime(), label: 'Agendar para Ana Souza, amanhã às 08:00: “Bom dia!”' },
  ])
})

test('read_chat shows what is already scheduled in that chat', async () => {
  const bruno = idOf('Bruno')
  const [item] = await chats.scheduleMessage([bruno], 'lembrete do jogo', Date.now() + 3_600_000)
  try {
    const model = scripted([{ calls: [{ name: 'read_chat', args: { chat: 'Bruno' } }] }, { text: 'ok' }])
    await runAgent({ text: 'o que tem com o Bruno?' }, model.call)
    const read = String(model.seen[1]!.find((message) => message.role === 'tool')!.content)
    assert.match(read, /Scheduled by you, not sent yet:\n\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}\] lembrete do jogo/)
  } finally {
    await chats.cancelScheduled(item!.id)
  }
})

const message = (text: string, fromMe = false) => ({ id: text, contactId: 'x', text, fromMe, at: 0, status: 'read' }) as ChatMessage

test('smart replies without AI: three that fit what they said, none after my own message', () => {
  setLanguageForTests('pt')
  assert.deepEqual(smartReplies([message('Bora jogar bola sábado?')]), ['Bora!', 'Não vou conseguir 😕', 'Que horas?'])
  assert.deepEqual(smartReplies([message('Me liga quando puder')]), ['Te ligo já já', 'Agora não posso, te ligo depois', 'Aconteceu alguma coisa?'])
  assert.deepEqual(smartReplies([message('Mandei o pix agora!')]), ['Recebi, valeu!', 'Vou conferir aqui', 'Ainda não caiu'])
  assert.deepEqual(smartReplies([message('Obrigada pela ajuda')]), ['De nada! 😊', 'Imagina!', 'Precisando, é só falar'])
  assert.equal(smartReplies([message('Você vem amanhã?')])[0], 'Sim!')
  assert.equal(smartReplies([message('Ok')])[0], '👍')
  assert.deepEqual(smartReplies([message('Bora?'), message('Bora!', true)]), [])
  assert.deepEqual(smartReplies([]), [])
  setLanguageForTests('en')
  assert.deepEqual(smartReplies([message('Wanna grab lunch tomorrow?')]), ["I'm in!", "I can't make it 😕", 'What time?'])
  setLanguageForTests('pt')
})

test("the AI's smart replies: a JSON list, or lines when it ignores the format", () => {
  assert.deepEqual(readReplies('["Bora!", "Que horas?", "Não dá 😕"]'), ['Bora!', 'Que horas?', 'Não dá 😕'])
  assert.deepEqual(readReplies('Here:\n```json\n["Sim", "Não", "Talvez", "Quarta"]\n```'), ['Sim', 'Não', 'Talvez'])
  assert.deepEqual(readReplies('1. Bora!\n2. "Que horas?"\n- Não dá'), ['Bora!', 'Que horas?', 'Não dá'])
  assert.deepEqual(readReplies('["ok", "ok", ""]'), ['ok'])
  assert.deepEqual(readReplies(''), [])
})
