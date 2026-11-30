import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { stopChats } from '../server/chats.ts'
import { createDemoSocket } from '../src/demo/socket.ts'

// The online demo runs the chat server inside the page. This drives it the way the app does.
const socket = createDemoSocket()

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

test('the AI is off, and the app falls back to its own rules', async () => {
  const settings = await ask<{ settings: { provider: string; ready: boolean } }>('ai-settings:get')
  assert.equal(settings.settings.provider, 'off')
  assert.equal(settings.settings.ready, false)
  const decision = await ask<{ ok: boolean; missing?: boolean }>('decide', { text: 'resume a conversa' })
  assert.equal(decision.missing, true)
  const save = await ask<{ ok: boolean; error: string }>('ai-settings:save', { provider: 'gemini' })
  assert.equal(save.ok, false)
  assert.match(save.error, /demonstração/)
})
