import type { Socket } from 'socket.io-client'
import { setChatLanguage, startChats } from '../../server/chats.ts'
import { forwardChatEvents, registerChatHandlers, type ClientSocket } from '../../server/handlers.ts'
import type { Lang } from '../../server/i18n.ts'
import { readCompletion, runAgent, type AgentInput, type CallModel } from '../../server/agent-loop.ts'
import { t } from '../i18n'

/**
 * Demo mode (the GitHub Pages site): the chat server runs inside the page.
 *
 * The app talks to this object exactly as it talks to Socket.IO. Behind it, the same handlers the
 * real server uses (server/handlers.ts) answer with the same invented chats. Every message is
 * copied and arrives a little later, like over a real network, so the app can't tell the
 * difference.
 *
 * The AI: GitHub Pages can't keep a key, so when the demo is built with VITE_AI_PROXY_URL the agent
 * asks Gemini through a small Worker (proxy/worker.ts) that holds the key and counts the calls.
 * The agent itself (server/agent-loop.ts) runs here, in the page, on the invented chats. When the
 * Worker says no (limit for today, Gemini busy), the Assistant answers with its own rules.
 */

type Handler = (...args: any[]) => void
type Ack = (response: unknown) => void

/** A short delay, like a fast network. */
const LATENCY_MS = 30

const AI_OFF = { provider: 'off', model: '', baseUrl: '', hasKey: false, keyHint: '', ready: false }
const AI_DEMO = { provider: 'gemini', model: 'gemini-3.5-flash-lite', baseUrl: '', hasKey: true, keyHint: 'demo', ready: true }

/** The model, through the demo's Worker. Its answer is the same format as OpenAI's. */
export function proxyModel(url: string, fetcher: typeof fetch = fetch): CallModel {
  return async (messages, tools) => {
    const res = await fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages, ...(tools.length ? { tools } : {}) }),
    })
    const body = (await res.json().catch(() => ({}))) as { error?: string; limit?: string }
    if (res.status === 429) throw new LimitError(body.limit || 'busy')
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`)
    return readCompletion(body)
  }
}

/** The Worker said no for now: the rules answer instead. */
export class LimitError extends Error {
  readonly limit: string
  constructor(limit: string) {
    super(`AI limit: ${limit}`)
    this.limit = limit
  }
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
  /** The Worker's address (VITE_AI_PROXY_URL). Without it the AI is off. */
  aiProxyUrl?: string
  /** Tests only: instead of the real fetch. */
  fetcher?: typeof fetch
}

export function createDemoSocket(lang: Lang, options: DemoOptions = {}) {
  // Before the chats start, so the invented people talk in the visitor's language.
  setChatLanguage(lang)
  const socket = new DemoSocket()
  const aiOffNote = t('Na demonstração online a IA fica desligada. Rode o Arachat no seu computador para usar Gemini, Ollama ou outro serviço.')
  registerChatHandlers(socket.server)
  forwardChatEvents((event, data) => socket.deliver(event, data))

  // With the Worker, the AI is on (visitors may turn it off and on again); without it, "Sem IA".
  const model = options.aiProxyUrl ? proxyModel(options.aiProxyUrl, options.fetcher) : null
  let aiOn = Boolean(model)
  const view = () => (aiOn ? AI_DEMO : AI_OFF)
  const aiDemoNote = t('Na demonstração online a IA é um Gemini com limite por dia. Para usar a sua própria chave, rode o Arachat no seu computador.')
  const note = model ? aiDemoNote : aiOffNote

  socket.server.on('agent', async (input: AgentInput, ack?: Ack) => {
    if (!model || !aiOn) return ack?.({ ok: false, missing: true, error: t('Sem modelo configurado') })
    try {
      const result = await runAgent(input, model, (step) => socket.deliver('agent:step', step))
      ack?.({ ok: true, result })
    } catch (error) {
      // A limit or a network problem: "missing" makes the Assistant use its rules, without an error.
      console.warn('[arachat demo] IA', error instanceof Error ? error.message : error)
      ack?.({ ok: false, missing: true, error: t('O modelo não respondeu') })
    }
  })
  socket.server.on('ai-settings:get', (ack?: Ack) => ack?.({ ok: true, settings: view() }))
  socket.server.on('ai-settings:save', (input: { provider?: string } | undefined, ack?: Ack) => {
    const wanted = input?.provider
    if (model && (wanted === 'off' || wanted === 'gemini')) {
      aiOn = wanted === 'gemini'
      socket.deliver('ai-settings', view())
      return ack?.({ ok: true, settings: view() })
    }
    ack?.({ ok: false, error: note })
  })
  socket.server.on('ai-settings:test', (_input: unknown, ack?: Ack) => ack?.(model && aiOn ? { ok: true, model: AI_DEMO.model } : { ok: false, error: note }))

  socket.connect()
  void startChats()
  // The app only uses the part of the Socket.IO client that DemoSocket has.
  return socket as unknown as Socket
}
