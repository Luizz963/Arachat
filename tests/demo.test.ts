import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { stopChats } from '../server/chats.ts'
import { createDemoSocket } from '../src/demo/socket.ts'

// The online demo runs the chat server inside the page. This drives it the way the app does.
const socket = createDemoSocket('pt')

after(() => stopChats())

type Snapshot = { status: string; chats: { id: string; name: string }[]; messagesByContact: Record<string, { id: string; text: string }[]> }

function nextSnapshot(ready = true) {
  return new Promise<Snapshot>((resolve) => {
    const listener = (snapshot: Snapshot) => {
      if (ready && snapshot.status !== 'ready') return
      socket.off('snapshot', listener)
      resolve(snapshot)
    }
    socket.on('snapshot', listener)
  })
}

function ask<T>(event: string, payload?: unknown) {
  return new Promise<T>((resolve, reject) => {
    const done = (error: Error | null, response: T) => (error ? reject(error) : resolve(response))
    if (payload === undefined) socket.timeout(5000).emit(event, done)
    else socket.timeout(5000).emit(event, payload, done)
  })
}

let ana = ''

test('connects and loads the invented chats', async () => {
  const snapshot = await nextSnapshot()
  assert.ok(socket.connected)
  assert.ok(snapshot.chats.length >= 10)
  ana = snapshot.chats.find((chat) => chat.name === 'Ana Souza')!.id
  assert.ok(ana)
})

test('sending a message answers like the real server and pushes it to the app', async () => {
  const pushed = new Promise<{ id: string; text: string }>((resolve) => {
    const listener = (message: { id: string; text: string }) => {
      if (message.text !== 'oi da demo') return
      socket.off('message', listener)
      resolve(message)
    }
    socket.on('message', listener)
  })
  const res = await ask<{ ok: boolean; message: { id: string; text: string; fromMe: boolean } }>('send', { contactId: ana, text: 'oi da demo' })
  assert.equal(res.ok, true)
  assert.equal(res.message.fromMe, true)
  assert.equal((await pushed).id, res.message.id)
})

test('what the app gets is a copy: changing it does not change the "server"', async () => {
  const first = await ask<{ messages: { text: string }[] }>('peek-thread', { contactId: ana })
  first.messages[0]!.text = 'mudado no navegador'
  const again = await ask<{ messages: { text: string }[] }>('peek-thread', { contactId: ana })
  assert.notEqual(again.messages[0]!.text, 'mudado no navegador')
})

test('a message in the chat open on screen does not stay unread', async () => {
  await ask('command', { type: 'unread', contactIds: [ana] })
  const read = new Promise<{ id: string; unread?: number }[]>((resolve) => {
    const listener = (chats: { id: string; unread?: number }[]) => {
      if (chats.find((chat) => chat.id === ana)?.unread) return
      socket.off('chats', listener)
      resolve(chats)
    }
    socket.on('chats', listener)
  })
  socket.emit('read-chat', { contactId: ana })
  assert.equal((await read).find((chat) => chat.id === ana)?.unread, 0)
})

test('the AI is off, and the app falls back to its own rules', async () => {
  const settings = await ask<{ settings: { provider: string; ready: boolean } }>('ai-settings:get')
  assert.equal(settings.settings.provider, 'off')
  assert.equal(settings.settings.ready, false)
  const decision = await ask<{ ok: boolean; missing?: boolean }>('agent', { text: 'resume a conversa' })
  assert.equal(decision.missing, true)
  const save = await ask<{ ok: boolean; error: string }>('ai-settings:save', { provider: 'gemini' })
  assert.equal(save.ok, false)
  assert.match(save.error, /demonstração/)
})

test('sign-in: number → code → profile, and my name reaches the app', async () => {
  const sent = await ask<{ ok: boolean; phone: string; devCode: string }>('auth:request-code', { country: 'BR', phone: '(11) 91234-5678' })
  assert.equal(sent.ok, true)
  assert.equal(sent.phone, '+5511912345678')
  const wrong = await ask<{ ok: boolean; error: string }>('auth:verify', { phone: sent.phone, code: sent.devCode === '000000' ? '111111' : '000000' })
  assert.equal(wrong.ok, false)
  const right = await ask<{ ok: boolean }>('auth:verify', { phone: sent.phone, code: sent.devCode })
  assert.equal(right.ok, true)

  const state = new Promise<{ me: { name: string; about?: string } }>((resolve) => {
    const listener = (next: { me: { name: string } | null }) => {
      if (next.me?.name !== 'Luiz Teste') return
      socket.off('state', listener)
      resolve(next as { me: { name: string; about?: string } })
    }
    socket.on('state', listener)
  })
  const saved = await ask<{ ok: boolean }>('auth:profile', { name: '  Luiz Teste ', about: 'Disponível', phone: sent.phone })
  assert.equal(saved.ok, true)
  const { me } = await state
  assert.equal(me.about, 'Disponível')
  const empty = await ask<{ ok: boolean; error: string }>('auth:profile', { name: '   ' })
  assert.equal(empty.ok, false)
  assert.match(empty.error, /nome/)
})

test('the saved profile is applied even when the app sends it without waiting for an answer', async () => {
  const state = new Promise<{ me: { name: string } }>((resolve) => {
    const listener = (next: { me: { name: string } | null }) => {
      if (next.me?.name !== 'Sem Resposta') return
      socket.off('state', listener)
      resolve(next as { me: { name: string } })
    }
    socket.on('state', listener)
  })
  // This is how the store re-sends the saved sign-in on every connection: no callback.
  socket.emit('auth:profile', { name: 'Sem Resposta' })
  assert.equal((await state).me.name, 'Sem Resposta')
})

test('with the Worker set, the agent runs in the page and a limit falls back to the rules', async () => {
  const sent: { messages: { role: string; content: unknown }[]; tools?: unknown[] }[] = []
  let status = 200
  const fetcher = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    sent.push(body)
    if (status !== 200) return new Response(JSON.stringify({ error: 'limit', limit: 'visitor' }), { status })
    const first = sent.length % 2 === 1
    const message = first
      ? { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'read_chat', arguments: '{"chat":"Bruno"}' } }] }
      : { role: 'assistant', content: 'O Bruno quer jogar bola sábado.' }
    return new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 })
  }) as unknown as typeof fetch
  const withAi = createDemoSocket('pt', { aiProxyUrl: 'https://ai.example/chat', fetcher })
  const askAi = <T,>(event: string, payload?: unknown) =>
    new Promise<T>((resolve, reject) => {
      const done = (error: Error | null, response: T) => (error ? reject(error) : resolve(response))
      if (payload === undefined) withAi.timeout(5000).emit(event, done)
      else withAi.timeout(5000).emit(event, payload, done)
    })

  const settings = await askAi<{ settings: { provider: string; ready: boolean } }>('ai-settings:get')
  assert.deepEqual([settings.settings.provider, settings.settings.ready], ['gemini', true])

  const steps: string[] = []
  withAi.on('agent:step', (step: { text: string }) => steps.push(step.text))
  const answer = await askAi<{ ok: boolean; result: { answer: string; steps: { text: string }[] } }>('agent', { text: 'o que o Bruno quer?' })
  assert.equal(answer.ok, true)
  assert.equal(answer.result.answer, 'O Bruno quer jogar bola sábado.')
  assert.deepEqual(steps, ['Li a conversa com Bruno'])
  // The Worker gets the agent's instructions and tools; the second call carries what was read.
  assert.match(String(sent[0]!.messages[0]!.content), /^You are Fofa/)
  assert.ok(sent[0]!.tools?.length)
  assert.match(JSON.stringify(sent[1]!.messages), /Bora jogar bola/)

  status = 429
  const limited = await askAi<{ ok: boolean; missing?: boolean }>('agent', { text: 'o que o Bruno quer?' })
  assert.equal(limited.missing, true)

  const off = await askAi<{ ok: boolean; settings: { ready: boolean } }>('ai-settings:save', { provider: 'off' })
  assert.equal(off.settings.ready, false)
  assert.equal((await askAi<{ missing?: boolean }>('agent', { text: 'oi' })).missing, true)
})
