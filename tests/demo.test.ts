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

test('scheduling through the socket: the app is told, and can cancel', async () => {
  const told = new Promise<{ id: string; contactId: string; text: string }[]>((resolve) => {
    const listener = (items: { id: string; contactId: string; text: string }[]) => {
      if (!items.length) return
      socket.off('scheduled', listener)
      resolve(items)
    }
    socket.on('scheduled', listener)
  })
  const res = await ask<{ ok: boolean; scheduled: { id: string }[] }>('schedule', { contactIds: [ana], text: 'mais tarde', at: Date.now() + 3_600_000 })
  assert.equal(res.ok, true)
  const items = await told
  assert.deepEqual(items.map((item) => [item.contactId, item.text]), [[ana, 'mais tarde']])
  const past = await ask<{ ok: boolean; error: string }>('schedule', { contactIds: [ana], text: 'ontem', at: Date.now() - 1000 })
  assert.equal(past.ok, false)
  assert.equal((await ask<{ ok: boolean }>('schedule:cancel', { id: items[0]!.id })).ok, true)
  assert.equal((await ask<{ ok: boolean }>('schedule:cancel', { id: items[0]!.id })).ok, false)
})

test('the AI is off, and the app falls back to its own rules', async () => {
  const settings = await ask<{ settings: { provider: string; ready: boolean } }>('ai-settings:get')
  assert.equal(settings.settings.provider, 'off')
  assert.equal(settings.settings.ready, false)
  const decision = await ask<{ ok: boolean; missing?: boolean }>('agent', { text: 'resume a conversa' })
  assert.equal(decision.missing, true)
  const noKey = await ask<{ ok: boolean; error: string }>('ai-settings:save', { provider: 'gemini' })
  assert.equal(noKey.ok, false)
  assert.match(noKey.error, /chave/)
  const ollama = await ask<{ ok: boolean; error: string }>('ai-settings:save', { provider: 'ollama' })
  assert.equal(ollama.ok, false)
  assert.match(ollama.error, /demonstração/)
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

test("with the visitor's own Gemini key, the agent runs in the page and calls Google directly", async () => {
  const sent: { url: string; auth: string; body: { model: string; messages: { role: string; content: unknown }[]; tools?: unknown[] } }[] = []
  let status = 200
  const fetcher = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    sent.push({ url, auth: String((init.headers as Record<string, string>).authorization), body })
    if (status !== 200) return new Response(JSON.stringify([{ error: { message: 'API key not valid' } }]), { status })
    const first = body.tools && !JSON.stringify(body.messages).includes('"role":"tool"')
    const message = first
      ? { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'read_chat', arguments: '{"chat":"Bruno"}' } }] }
      : { role: 'assistant', content: 'O Bruno quer jogar bola sábado.' }
    return new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 })
  }) as unknown as typeof fetch
  const demo = createDemoSocket('pt', { fetcher })
  const askDemo = <T,>(event: string, payload?: unknown) =>
    new Promise<T>((resolve, reject) => {
      const done = (error: Error | null, response: T) => (error ? reject(error) : resolve(response))
      if (payload === undefined) demo.timeout(5000).emit(event, done)
      else demo.timeout(5000).emit(event, payload, done)
    })

  assert.equal((await askDemo<{ missing?: boolean }>('agent', { text: 'oi' })).missing, true)
  const tested = await askDemo<{ ok: boolean }>('ai-settings:test', { provider: 'gemini', key: 'visitor-key-1234' })
  assert.equal(tested.ok, true)
  const saved = await askDemo<{ ok: boolean; settings: { provider: string; ready: boolean; keyHint: string } }>('ai-settings:save', { provider: 'gemini', key: ' visitor-key-1234 ' })
  assert.deepEqual([saved.settings.provider, saved.settings.ready, saved.settings.keyHint], ['gemini', true, '1234'])

  sent.length = 0
  const steps: string[] = []
  demo.on('agent:step', (step: { text: string }) => steps.push(step.text))
  const answer = await askDemo<{ ok: boolean; result: { answer: string } }>('agent', { text: 'o que o Bruno quer?' })
  assert.equal(answer.ok, true)
  assert.equal(answer.result.answer, 'O Bruno quer jogar bola sábado.')
  assert.deepEqual(steps, ['Li a conversa com Bruno'])
  // Straight to Google with the visitor's key; nothing else in between.
  assert.ok(sent.every((call) => call.url.startsWith('https://generativelanguage.googleapis.com/') && call.auth === 'Bearer visitor-key-1234'))
  assert.match(String(sent[0]!.body.messages[0]!.content), /^You are Fofa/)
  assert.match(JSON.stringify(sent[1]!.body.messages), /Bora jogar bola/)

  // Smart replies from the AI go the same way: the visitor's key, straight to Google, no tools.
  sent.length = 0
  const suggested = await askDemo<{ ok: boolean; replies: string[] }>('suggest-replies', { contactId: ana })
  assert.equal(suggested.ok, true)
  assert.deepEqual(suggested.replies, ['O Bruno quer jogar bola sábado.'])
  assert.equal(sent[0]!.auth, 'Bearer visitor-key-1234')
  assert.equal(sent[0]!.body.tools, undefined)

  status = 400
  const bad = await askDemo<{ ok: boolean; error: string }>('agent', { text: 'o que o Bruno quer?' })
  assert.equal(bad.ok, false)
  assert.match(bad.error, /API key not valid/)

  const off = await askDemo<{ settings: { ready: boolean; hasKey: boolean } }>('ai-settings:save', { provider: 'off' })
  assert.deepEqual([off.settings.ready, off.settings.hasKey], [false, true])
  const erased = await askDemo<{ settings: { hasKey: boolean } }>('ai-settings:save', { clearKey: true })
  assert.equal(erased.settings.hasKey, false)
})
