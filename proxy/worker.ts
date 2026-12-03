// The AI for the online demo: a Cloudflare Worker between the demo page and Google Gemini.
//
// The demo runs on GitHub Pages, which can't keep a secret, so the page asks this Worker and the
// Worker asks Gemini with the key (a Cloudflare secret, never in the code or the browser).
// It only lets through what the Arachat agent sends, and it counts: a few calls per visitor per
// day, and a cap for everyone together, so the free quota can't be used up by one person.
// When it says no, the demo falls back to the app's own rules.
//
// Deploy: see proxy/README.md. Tests: tests/proxy.test.ts.

export type Env = {
  /** Secret: `npx wrangler secret put GEMINI_API_KEY`. Use a key from a Google project WITHOUT billing. */
  GEMINI_API_KEY: string
  /** Pages allowed to call, comma-separated: "https://luizz963.github.io". */
  ALLOWED_ORIGINS: string
  MODEL: string
  /** Model calls per visitor per day (one request to the Assistant is about 2–3 calls). */
  PER_VISITOR: string
  /** Model calls per day for everyone together. */
  PER_DAY: string
  LIMITS: LimitsNamespace
  /** Tests only: where Gemini is. */
  GEMINI_URL?: string
}

/** The parts of Cloudflare's Durable Object API this file uses (no Cloudflare types needed). */
export type LimitsNamespace = { idFromName(name: string): unknown; get(id: unknown): { fetch(url: string, init: RequestInit): Promise<Response> } }
export type DurableStorage = {
  get<T>(key: string): Promise<T | undefined>
  put(entries: Record<string, unknown>): Promise<void>
  deleteAll(): Promise<void>
}

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'

/** The agent's tools (server/agent-loop.ts). Anything else is not Arachat. tests/proxy.test.ts keeps them in step. */
export const TOOL_NAMES = [
  'list_chats',
  'read_chat',
  'search_messages',
  'send_message',
  'reply',
  'react',
  'create_poll',
  'create_group',
  'change_chat',
  'open_chat',
]

/** How the agent's instructions start (server/agent-loop.ts, systemPrompt). */
export const SYSTEM_START = 'You are Fofa, the assistant inside Arachat'

const MAX_BODY = 96_000
const MAX_MESSAGES = 40
const MAX_TOKENS = 1500

function reply(status: number, body: unknown, origin = '') {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...(origin ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {}),
    },
  })
}

/** Is this what the Arachat agent sends? Returns the reason when it isn't. */
export function checkBody(body: unknown): string {
  const data = body as { messages?: unknown; tools?: unknown }
  if (!data || typeof data !== 'object') return 'not json'
  const { messages, tools } = data
  if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES) return 'messages'
  if (tools !== undefined && !Array.isArray(tools)) return 'tools'
  const first = messages[0] as { role?: unknown; content?: unknown }
  if (first?.role !== 'system' || typeof first.content !== 'string' || !first.content.startsWith(SYSTEM_START)) return 'not the Arachat agent'
  for (const message of messages as { role?: unknown }[]) {
    if (!['system', 'user', 'assistant', 'tool'].includes(String(message?.role))) return 'role'
  }
  for (const tool of (tools ?? []) as { type?: unknown; function?: { name?: unknown } }[]) {
    if (tool?.type !== 'function' || !TOOL_NAMES.includes(String(tool.function?.name))) return 'unknown tool'
  }
  return ''
}

/** A visitor, without keeping their address: a hash of it that changes every day. */
async function visitorOf(request: Request, day: string) {
  const address = request.headers.get('cf-connecting-ip') || 'unknown'
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${day}|${address}`))
  return [...new Uint8Array(bytes).slice(0, 12)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('origin') || ''
    const allowed = env.ALLOWED_ORIGINS.split(',').map((item) => item.trim()).filter(Boolean)
    if (!allowed.includes(origin)) return reply(403, { error: 'This page may not use the Arachat AI.' })
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': origin,
          'access-control-allow-methods': 'POST',
          'access-control-allow-headers': 'content-type',
          'access-control-max-age': '86400',
          vary: 'Origin',
        },
      })
    }
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/chat') return reply(404, { error: 'Not found' }, origin)

    const text = await request.text()
    if (text.length > MAX_BODY) return reply(413, { error: 'Too big' }, origin)
    let body: { messages: unknown[]; tools?: unknown[] }
    try {
      body = JSON.parse(text)
    } catch {
      return reply(400, { error: 'Not JSON' }, origin)
    }
    const wrong = checkBody(body)
    if (wrong) return reply(400, { error: `Not accepted: ${wrong}` }, origin)

    const day = new Date().toISOString().slice(0, 10)
    const limits = env.LIMITS.get(env.LIMITS.idFromName('limits'))
    const taken = await limits.fetch('https://limits/take', {
      method: 'POST',
      body: JSON.stringify({ visitor: await visitorOf(request, day), day, perVisitor: Number(env.PER_VISITOR) || 60, perDay: Number(env.PER_DAY) || 800 }),
    })
    const quota = (await taken.json()) as { ok: boolean; reason?: string }
    if (!quota.ok) return reply(429, { error: quota.reason === 'day' ? 'The demo AI reached its limit for today.' : 'You reached the demo AI limit for today.', limit: quota.reason }, origin)

    const upstream = await fetch(env.GEMINI_URL || GEMINI, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env.GEMINI_API_KEY}` },
      // The model, the length and the temperature are decided here, not by the page.
      body: JSON.stringify({
        model: env.MODEL,
        temperature: 0,
        max_tokens: MAX_TOKENS,
        messages: body.messages,
        ...(body.tools?.length ? { tools: body.tools, tool_choice: 'auto' } : {}),
      }),
    })
    if (upstream.status === 429 || upstream.status === 503) return reply(429, { error: 'The AI is busy. Try again in a moment.', limit: 'busy' }, origin)
    if (!upstream.ok) return reply(502, { error: `The AI answered ${upstream.status}` }, origin)
    const answer = (await upstream.json()) as { choices?: unknown; usage?: unknown }
    // Only what the agent reads goes back.
    return reply(200, { choices: answer.choices, usage: answer.usage }, origin)
  },
}

/**
 * The counters, in one Durable Object so every call sees the same numbers (a Worker alone forgets
 * everything between requests). Only today's counts are kept.
 */
export class Limits {
  constructor(
    private state: { storage: DurableStorage },
    _env?: unknown,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const { visitor, day, perVisitor, perDay } = (await request.json()) as { visitor: string; day: string; perVisitor: number; perDay: number }
    const storage = this.state.storage
    if ((await storage.get<string>('day')) !== day) {
      await storage.deleteAll()
      await storage.put({ day })
    }
    const all = (await storage.get<number>('all')) ?? 0
    const mine = (await storage.get<number>(`v:${visitor}`)) ?? 0
    if (all >= perDay) return reply(200, { ok: false, reason: 'day' })
    if (mine >= perVisitor) return reply(200, { ok: false, reason: 'visitor' })
    await storage.put({ all: all + 1, [`v:${visitor}`]: mine + 1 })
    return reply(200, { ok: true })
  }
}
