import type { Socket } from 'socket.io-client'
import { setChatLanguage, startChats } from '../../server/chats.ts'
import { forwardChatEvents, registerChatHandlers, type ClientSocket } from '../../server/handlers.ts'
import type { Lang } from '../../server/i18n.ts'
import { t } from '../i18n'

/**
 * Demo mode (the GitHub Pages site): the chat server runs inside the page.
 *
 * The app talks to this object exactly as it talks to Socket.IO. Behind it, the same handlers the
 * real server uses (server/handlers.ts) answer with the same invented chats. Every message is
 * copied and arrives a little later, like over a real network, so the app can't tell the
 * difference. The AI stays off: it needs a key and a server.
 */

type Handler = (...args: any[]) => void
type Ack = (response: unknown) => void

/** A short delay, like a fast network. */
const LATENCY_MS = 30

const AI_OFF = { provider: 'off', model: '', baseUrl: '', hasKey: false, keyHint: '', ready: false }

/** What the network does to data: a deep copy, so the page and the "server" never share objects. */
function wire<T>(value: T): T {
  return value === undefined ? value : structuredClone(value)
}

class DemoSocket {
  connected = false
  readonly id = 'demo'
  /** Listeners the app registered with socket.on(). */
  private appListeners = new Map<string, Set<Handler>>()
  /** Handlers the "server" registered for events the app emits. */
  private serverHandlers = new Map<string, Handler>()

  /** The server side of the connection, handed to registerChatHandlers. */
  readonly server: ClientSocket = {
    on: (event, handler) => this.serverHandlers.set(event, handler),
    emit: (event, ...args) => this.deliver(event, ...args),
  }

  // ---- the app's side, the part of Socket.IO's client API the app uses ----

  on(event: string, listener: Handler) {
    let set = this.appListeners.get(event)
    if (!set) this.appListeners.set(event, (set = new Set()))
    set.add(listener)
    return this
  }

  off(event: string, listener?: Handler) {
    if (listener) this.appListeners.get(event)?.delete(listener)
    else this.appListeners.delete(event)
    return this
  }

  /** Sends an event to the server; a function as the last argument receives the answer. */
  emit(event: string, ...args: unknown[]) {
    const ack = typeof args.at(-1) === 'function' ? (args.pop() as Ack) : undefined
    const payload = wire(args)
    setTimeout(() => {
      const handler = this.serverHandlers.get(event)
      if (!handler) {
        console.warn(`[arachat demo] nobody answers "${event}"`)
        return
      }
      const reply = ack ? (response: unknown) => setTimeout(() => ack(wire(response)), LATENCY_MS) : undefined
      handler(...payload, reply)
    }, LATENCY_MS)
    return this
  }

  /** socket.timeout(ms).emit(...): the callback gets (error) when no answer comes in time. */
  timeout(ms: number) {
    return {
      emit: (event: string, ...args: unknown[]) => {
        const callback = args.pop() as (error: Error | null, response?: unknown) => void
        let settled = false
        const timer = setTimeout(() => {
          settled = true
          callback(new Error('operation has timed out'))
        }, ms)
        this.emit(event, ...args, (response: unknown) => {
          if (settled) return
          clearTimeout(timer)
          callback(null, response)
        })
      },
    }
  }

  // ---- the server's side ----

  /** Server → app: calls the app's listeners after the network delay. */
  deliver(event: string, ...args: unknown[]) {
    const payload = wire(args)
    setTimeout(() => {
      for (const listener of [...(this.appListeners.get(event) ?? [])]) listener(...payload)
    }, LATENCY_MS)
    return true
  }

  connect() {
    this.connected = true
    this.deliver('connect')
  }
}

export function createDemoSocket(lang: Lang) {
  // Before the chats start, so the invented people talk in the visitor's language.
  setChatLanguage(lang)
  const socket = new DemoSocket()
  const aiOffNote = t('Na demonstração online a IA fica desligada. Rode o Arachat no seu computador para usar Gemini, Ollama ou outro serviço.')
  registerChatHandlers(socket.server)
  forwardChatEvents((event, data) => socket.deliver(event, data))

  // The AI needs a key and a server, so the demo answers as "Sem IA".
  socket.server.on('decide', (_context: unknown, ack?: Ack) => ack?.({ ok: false, missing: true, error: t('Sem modelo configurado') }))
  socket.server.on('ai-settings:get', (ack?: Ack) => ack?.({ ok: true, settings: AI_OFF }))
  socket.server.on('ai-settings:save', (_input: unknown, ack?: Ack) => ack?.({ ok: false, error: aiOffNote }))
  socket.server.on('ai-settings:test', (_input: unknown, ack?: Ack) => ack?.({ ok: false, error: aiOffNote }))

  socket.connect()
  void startChats()
  // The app only uses the part of the Socket.IO client that DemoSocket has.
  return socket as unknown as Socket
}
