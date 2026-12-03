import type { Socket } from 'socket.io-client'
import { setChatLanguage, startChats } from '../../server/chats.ts'
import { forwardChatEvents, registerChatHandlers, type ClientSocket } from '../../server/handlers.ts'
import type { Lang } from '../../server/i18n.ts'
import { readCompletion, runAgent, type AgentInput, type CallModel } from '../../server/agent-loop.ts'
import { aiReplies } from '../../server/replies.ts'
import { t } from '../i18n'

/**
 * Demo mode (the GitHub Pages site): the chat server runs inside the page.
 *
 * The app talks to this object exactly as it talks to Socket.IO. Behind it, the same handlers the
 * real server uses (server/handlers.ts) answer with the same invented chats. Every message is
 * copied and arrives a little later, like over a real network, so the app can't tell the
 * difference.
 *
 * The AI: the demo has no key of its own. A visitor can paste THEIR OWN Gemini key in the AI
 * settings: it is kept only in this browser tab (sessionStorage) and the agent
 * (server/agent-loop.ts) runs here, calling Google directly from the visitor's browser.
 */

type Handler = (...args: any[]) => void
type Ack = (response: unknown) => void

/** A short delay, like a fast network. */
const LATENCY_MS = 30

const AI_OFF = { provider: 'off', model: '', baseUrl: '', hasKey: false, keyHint: '', ready: false }
const GEMINI_CHAT = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
/** Same models as the server (server/ai-settings.ts, which can't be loaded in a browser). */
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash']
const KEY_SLOT = 'arachat-demo-gemini-key'

/** Gemini with the visitor's key, straight from the browser. Busy → the next model. */
export function geminiModel(key: string, fetcher: typeof fetch = (...args) => fetch(...args)): CallModel {
  return async (messages, tools) => {
    let last = ''
    for (const model of GEMINI_MODELS) {
      const res = await fetcher(GEMINI_CHAT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, temperature: 0, messages, ...(tools.length ? { tools, tool_choice: 'auto' } : {}) }),
      })
      const body: unknown = await res.json().catch(() => ({}))
      if (res.ok) return readCompletion(body)
      // Google sends errors as { error } or [{ error }].
      const error = (Array.isArray(body) ? body[0] : body) as { error?: { message?: string } } | undefined
      last = error?.error?.message || `HTTP ${res.status}`
      if (res.status !== 429 && res.status !== 503) break
    }
    throw new Error(last)
  }
}

/** The visitor's key lives only in this tab: it goes when the tab is closed. */
const tabStorage = {
  get: () => (typeof sessionStorage === 'undefined' ? '' : sessionStorage.getItem(KEY_SLOT) || ''),
  set: (key: string) => {
    if (typeof sessionStorage === 'undefined') return
    if (key) sessionStorage.setItem(KEY_SLOT, key)
    else sessionStorage.removeItem(KEY_SLOT)
  },
}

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

export type DemoOptions = {
  /** Tests only: instead of the real fetch. */
  fetcher?: typeof fetch
}

export function createDemoSocket(lang: Lang, options: DemoOptions = {}) {
  // Before the chats start, so the invented people talk in the visitor's language.
  setChatLanguage(lang)
  const socket = new DemoSocket()
  registerChatHandlers(socket.server)
  forwardChatEvents((event, data) => socket.deliver(event, data))

  // No AI until the visitor gives their own Gemini key; only Gemini works from a web page.
  let key = tabStorage.get()
  let aiOn = Boolean(key)
  const view = () => (aiOn && key ? { ...AI_OFF, provider: 'gemini', model: GEMINI_MODELS[0], hasKey: true, keyHint: key.slice(-4), ready: true } : { ...AI_OFF, hasKey: Boolean(key), keyHint: key.slice(-4) })
  const onlyGemini = t('Na demonstração online só o Gemini funciona, com a sua própria chave. Para usar Ollama ou outro serviço, rode o Arachat no seu computador.')
  type AiForm = { provider?: string; key?: string; clearKey?: boolean }
  const keyFrom = (input: AiForm | undefined) => (input?.key ?? '').trim() || key

  socket.server.on('agent', async (input: AgentInput, ack?: Ack) => {
    if (!aiOn || !key) return ack?.({ ok: false, missing: true, error: t('Sem modelo configurado') })
    try {
      const result = await runAgent(input, geminiModel(key, options.fetcher), (step) => socket.deliver('agent:step', step))
      ack?.({ ok: true, result })
    } catch (error) {
      ack?.({ ok: false, error: error instanceof Error ? error.message : t('O modelo não respondeu') })
    }
  })
  socket.server.on('suggest-replies', async ({ contactId }: { contactId?: string }, ack?: Ack) => {
    if (!aiOn || !key) return ack?.({ ok: false, missing: true, error: t('Sem modelo configurado') })
    try {
      ack?.({ ok: true, replies: await aiReplies(String(contactId || ''), geminiModel(key, options.fetcher)) })
    } catch (error) {
      ack?.({ ok: false, error: error instanceof Error ? error.message : t('O modelo não respondeu') })
    }
  })
  socket.server.on('ai-settings:get', (ack?: Ack) => ack?.({ ok: true, settings: view() }))
  socket.server.on('ai-settings:save', (input: AiForm | undefined, ack?: Ack) => {
    if (input?.clearKey) {
      key = ''
      aiOn = false
    } else if (input?.provider === 'off') {
      aiOn = false
    } else if (input?.provider === 'gemini') {
      if (!keyFrom(input)) return ack?.({ ok: false, error: t('Cole a sua chave do Gemini.') })
      key = keyFrom(input)
      aiOn = true
    } else {
      return ack?.({ ok: false, error: onlyGemini })
    }
    tabStorage.set(key)
    socket.deliver('ai-settings', view())
    ack?.({ ok: true, settings: view() })
  })
  socket.server.on('ai-settings:test', async (input: AiForm | undefined, ack?: Ack) => {
    if (input?.provider !== 'gemini') return ack?.({ ok: false, error: onlyGemini })
    const testKey = keyFrom(input)
    if (!testKey) return ack?.({ ok: false, error: t('Cole a sua chave do Gemini.') })
    try {
      await geminiModel(testKey, options.fetcher)([{ role: 'user', content: 'Say OK.' }], [])
      ack?.({ ok: true, model: GEMINI_MODELS[0] })
    } catch (error) {
      ack?.({ ok: false, error: error instanceof Error ? error.message : t('O modelo não respondeu') })
    }
  })

  socket.connect()
  void startChats()
  // The app only uses the part of the Socket.IO client that DemoSocket has.
  return socket as unknown as Socket
}
