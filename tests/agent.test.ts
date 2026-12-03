// The AI agent (server/agent-loop.ts) driven by a scripted fake model: no key, no internet.
// Each script lists what the "model" does on each turn; the tests check what the agent reads,
// what it sends back to the model, and the plan it hands to the app.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import * as chats from '../server/chats.ts'
import { MAX_TURNS, findChat, readCompletion, runAgent, type CallModel, type ModelMessage, type ToolSpec } from '../server/agent-loop.ts'

before(async () => {
  await chats.startChats()
})
after(async () => {
  await chats.stopChats()
})

const idOf = (name: string) => {
  const chat = chats.listChats().find((item) => item.name === name)
  assert.ok(chat, `chat ${name} exists`)
  return chat.id
}

type Turn = { text?: string; calls?: { name: string; args: Record<string, unknown> }[] }

/** A fake model that plays the turns in order and records what it was sent. */
function scripted(turns: Turn[]) {
  const seen: { messages: ModelMessage[]; tools: ToolSpec[] }[] = []
  let index = 0
  const call: CallModel = async (messages, tools) => {
    seen.push({ messages: structuredClone(messages), tools })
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

const toolAnswers = (messages: ModelMessage[]) => messages.filter((item) => item.role === 'tool').map((item) => String(item.content))

test('reads the chat first, then plans a reply that waits for confirmation', async () => {
  const model = scripted([
    { calls: [{ name: 'read_chat', args: { chat: 'Bruno' } }] },
    { calls: [{ name: 'reply', args: { chat: 'Bruno', text: 'Bora! Que horas?' } }] },
    { text: 'Preparei a resposta pro Bruno.' },
  ])
  const live: string[] = []
  const result = await runAgent({ text: 'vê o que o Bruno perguntou e diz que topo' }, model.call, (step) => live.push(step.text))

  assert.equal(result.answer, 'Preparei a resposta pro Bruno.')
  assert.deepEqual(result.steps.map((step) => step.text), ['Li a conversa com Bruno'])
  assert.deepEqual(live, ['Li a conversa com Bruno'])
  assert.equal(result.actions.length, 1)
  assert.deepEqual(result.actions[0], {
    action: 'reply',
    contactIds: [idOf('Bruno')],
    text: 'Bora! Que horas?',
    label: 'Responder Bruno: “Bora! Que horas?”',
  })
  // The model saw Bruno's real messages, and was told the reply has NOT happened yet.
  const answers = toolAnswers(model.seen[2]!.messages)
  assert.match(answers[0]!, /Bora jogar bola sábado\?/)
  assert.match(answers[1]!, /NOT happened yet/)
  // Nothing was sent by the agent itself.
  assert.notEqual(chats.listMessages(idOf('Bruno')).at(-1)?.text, 'Bora! Que horas?')
})

test('the open chat and the earlier conversation reach the model', async () => {
  const model = scripted([{ text: 'ok' }])
  await runAgent(
    { text: 'e pra ele também', activeId: idOf('Pedro Lima'), history: [{ role: 'user', text: 'manda oi pra Ana' }, { role: 'assistant', text: 'Preparei.' }] },
    model.call,
  )
  const sent = model.seen[0]!.messages
  assert.equal(sent[0]!.role, 'system')
  assert.deepEqual(sent.slice(1, 3), [
    { role: 'user', content: 'manda oi pra Ana' },
    { role: 'assistant', content: 'Preparei.' },
  ])
  assert.match(String(sent[3]!.content), /Open chat on screen: Pedro Lima/)
  assert.match(String(sent[3]!.content), /e pra ele também$/)
})

test('several changes become one plan, in order', async () => {
  const model = scripted([
    {
      calls: [
        { name: 'send_message', args: { to: ['ana souza', 'mae'], text: 'Cheguei!' } },
        { name: 'change_chat', args: { chat: 'Trabalho', change: 'mute_8h' } },
        { name: 'create_poll', args: { chat: 'Família', question: 'Churrasco | sábado?', options: ['Sim', 'Não'] } },
      ],
    },
    { text: 'Preparei 3 coisas.' },
  ])
  const result = await runAgent({ text: 'avisa a Ana e a mãe que cheguei, silencia o Trabalho e faz enquete do churrasco na Família' }, model.call)
  assert.deepEqual(
    result.actions.map((item) => [item.action, item.contactIds, item.text]),
    [
      ['send', [idOf('Ana Souza'), idOf('Mãe')], 'Cheguei!'],
      ['mute', [idOf('Trabalho')], '8h'],
      // "|" separates the poll's parts, so it can't appear inside the question.
      ['poll', [idOf('Família')], 'Churrasco / sábado? | Sim | Não'],
    ],
  )
  assert.equal(result.actions[1]!.label, 'Silenciar Trabalho por 8 horas')
})

test('the same change or the same reading counts once', async () => {
  const group = { name: 'create_group', args: { name: 'Futebol', members: ['Bruno', 'José'] } }
  const read = { name: 'read_chat', args: { chat: 'Bruno' } }
  const model = scripted([{ calls: [read, group, read, group] }, { text: 'Preparei o grupo, é só confirmar.' }])
  const result = await runAgent({ text: 'cria o grupo Futebol' }, model.call)
  assert.equal(result.actions.length, 1)
  assert.equal(result.steps.length, 1)
  assert.equal(toolAnswers(model.seen[1]!.messages)[3], 'Already planned; not added again.')
})

test('a wrong name goes back to the model, which can fix it', async () => {
  const model = scripted([
    { calls: [{ name: 'send_message', args: { to: ['Carla'], text: 'oi' } }] },
    { calls: [{ name: 'list_chats', args: {} }] },
    { calls: [{ name: 'send_message', args: { to: ['José'], text: 'oi' } }] },
    { text: 'Não tem Carla; preparei para o José.' },
  ])
  const result = await runAgent({ text: 'manda oi pra Carla' }, model.call)
  const answers = toolAnswers(model.seen[3]!.messages)
  assert.match(answers[0]!, /No chat named "Carla"/)
  assert.match(answers[1]!, /- Bruno/)
  assert.deepEqual(result.actions.map((item) => item.contactIds), [[idOf('José')]])
  assert.deepEqual(result.steps.map((step) => step.text), ['Olhei a lista de conversas'])
})

test('names: accents, first names and partial names, but never a guess between two', () => {
  const list = chats.listChats()
  const name = (value: string) => {
    const found = findChat(value, list)
    return 'chat' in found ? found.chat.name : found.error
  }
  assert.equal(name('mae'), 'Mãe')
  assert.equal(name('@Erica'), 'Érica')
  assert.equal(name('ana'), 'Ana Souza')
  assert.equal(name('familia'), 'Família')
  assert.equal(name('Vagas TI'), 'Vagas T.I. - Todos os Estados')
  assert.match(name('a'), /more than one chat/)
  assert.match(name('Zeca'), /No chat named/)
})

test('it has no way to delete, block or send files, and it checks what it plans', async () => {
  const tools = scripted([{ text: '' }])
  await runAgent({ text: 'oi' }, tools.call)
  const names = tools.seen[0]!.tools.map((tool) => tool.function.name)
  for (const forbidden of ['delete', 'block', 'clear', 'forward', 'edit', 'file', 'photo']) {
    assert.ok(!names.some((name) => name.includes(forbidden)), `no ${forbidden} tool`)
  }

  const model = scripted([
    {
      calls: [
        { name: 'delete_messages', args: { chat: 'Bruno' } },
        { name: 'create_group', args: { name: 'Futebol', members: ['Bruno', 'Família'] } },
        { name: 'react', args: { chat: 'Bruno', emoji: 'legal' } },
        { name: 'create_poll', args: { chat: 'Bruno', question: 'Sábado?', options: ['Sim'] } },
        { name: 'send_message', args: { to: ['Bruno'], text: '   ' } },
      ],
    },
    { text: 'Não deu.' },
  ])
  const result = await runAgent({ text: 'apaga tudo do Bruno' }, model.call)
  assert.deepEqual(result.actions, [])
  assert.deepEqual(toolAnswers(model.seen[1]!.messages), [
    'Unknown tool "delete_messages".',
    'Família is a group; members must be people.',
    'Use one emoji.',
    'A poll needs a question and at least 2 options.',
    'Missing text.',
  ])
})

test('stops after a few turns and at most 5 changes; the last turn has no tools', async () => {
  const send = (n: number) => ({ name: 'send_message', args: { to: ['Bruno'], text: `msg ${n}` } })
  const model = scripted([{ calls: [send(1), send(2), send(3), send(4), send(5), send(6)] }, { calls: [{ name: 'list_chats', args: {} }] }])
  const result = await runAgent({ text: 'spam' }, model.call)
  assert.equal(model.seen.length, MAX_TURNS)
  assert.equal(model.seen.at(-1)!.tools.length, 0)
  assert.equal(result.actions.length, 5)
  assert.match(toolAnswers(model.seen[1]!.messages)[5]!, /At most 5 changes/)
  assert.equal(result.answer, 'Preparei isso para você confirmar.')
})

test('reads OpenAI-style replies: string or object arguments, missing ids, extra fields kept', () => {
  const reply = readCompletion({
    choices: [
      {
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [
            { type: 'function', function: { name: 'read_chat', arguments: '{"chat":"Ana"}' }, extra_content: { google: { thought_signature: 'abc' } } },
            { id: 'x2', type: 'function', function: { name: 'list_chats', arguments: { only: 'unread' } } },
            { id: 'x3', type: 'function', function: { name: 'list_chats', arguments: '{broken' } },
          ],
        },
      },
    ],
  })
  assert.equal(reply.text, '')
  assert.deepEqual(
    reply.calls.map((call) => [call.id, call.name, call.args]),
    [
      ['call_0', 'read_chat', { chat: 'Ana' }],
      ['x2', 'list_chats', { only: 'unread' }],
      ['x3', 'list_chats', {}],
    ],
  )
  // Gemini needs its thought signature back on the next turn, so the message goes back as it came.
  const calls = reply.message.tool_calls as { id: string; extra_content?: unknown }[]
  assert.equal(calls[0]!.id, 'call_0')
  assert.deepEqual(calls[0]!.extra_content, { google: { thought_signature: 'abc' } })

  assert.deepEqual(readCompletion({ choices: [{ message: { role: 'assistant', content: 'Oi!' } }] }).calls, [])
  assert.equal(readCompletion({}).text, '')
})
