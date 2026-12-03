// The demo's AI Worker (proxy/worker.ts), run in Node with a fake Gemini on this computer.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import worker, { Limits, SYSTEM_START, TOOL_NAMES, type DurableStorage, type Env } from '../proxy/worker.ts'
import { TOOLS, runAgent } from '../server/agent-loop.ts'

const DEMO = 'https://luizz963.github.io'
let gemini: Server
let geminiUrl = ''
let seen: { auth?: string; body?: Record<string, unknown> }[] = []
let geminiStatus = 200

before(async () => {
  gemini = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      seen.push({ auth: req.headers.authorization, body: JSON.parse(body) })
      res.writeHead(geminiStatus, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ id: 'x', model: 'm', choices: [{ message: { role: 'assistant', content: 'Oi!' } }], usage: { prompt_tokens: 10, completion_tokens: 2 } }))
    })
  })
  await new Promise<void>((resolve) => gemini.listen(0, '127.0.0.1', resolve))
  geminiUrl = `http://127.0.0.1:${(gemini.address() as AddressInfo).port}/v1/chat`
})
after(() => gemini.close())

/** A Durable Object storage kept in a Map. */
function memoryStorage(): DurableStorage & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    get: async <T,>(key: string) => data.get(key) as T | undefined,
    put: async (entries) => {
      for (const [key, value] of Object.entries(entries)) data.set(key, value)
    },
    deleteAll: async () => data.clear(),
  }
}

function env(overrides: Partial<Env> = {}): Env {
  const limits = new Limits({ storage: memoryStorage() })
  return {
    GEMINI_API_KEY: 'test-key',
    ALLOWED_ORIGINS: `${DEMO}, http://localhost:5173`,
    MODEL: 'gemini-test',
    PER_VISITOR: '60',
    PER_DAY: '800',
    GEMINI_URL: geminiUrl,
    LIMITS: { idFromName: (name) => name, get: () => ({ fetch: (url, init) => limits.fetch(new Request(url, init)) }) },
    ...overrides,
  }
}

const agentBody = (extra: Record<string, unknown> = {}) => ({
  messages: [
    { role: 'system', content: `${SYSTEM_START}, a messaging app.` },
    { role: 'user', content: 'manda oi pra Ana' },
  ],
  tools: TOOLS,
  ...extra,
})

function call(body: unknown, options: { origin?: string; ip?: string; method?: string; path?: string } = {}) {
  return new Request(`https://arachat-ai.example.workers.dev${options.path ?? '/chat'}`, {
    method: options.method ?? 'POST',
    headers: { origin: options.origin ?? DEMO, 'cf-connecting-ip': options.ip ?? '203.0.113.7', 'content-type': 'application/json' },
    body: options.method === 'OPTIONS' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })
}

test('the Worker knows the same tools and instructions as the agent', async () => {
  assert.deepEqual(
    TOOLS.map((tool) => tool.function.name),
    TOOL_NAMES,
  )
  let system = ''
  await runAgent({ text: 'oi' }, async (messages) => {
    system = String(messages[0]!.content)
    return { text: 'Oi', calls: [], message: { role: 'assistant', content: 'Oi' } }
  })
  assert.ok(system.startsWith(SYSTEM_START))
})

test('only the demo page may call, and only POST /chat', async () => {
  const other = await worker.fetch(call(agentBody(), { origin: 'https://evil.example' }), env())
  assert.equal(other.status, 403)
  const none = await worker.fetch(call(agentBody(), { origin: '' }), env())
  assert.equal(none.status, 403)
  const preflight = await worker.fetch(call(null, { method: 'OPTIONS' }), env())
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), DEMO)
  const wrongPath = await worker.fetch(call(agentBody(), { path: '/v1/chat/completions' }), env())
  assert.equal(wrongPath.status, 404)
})

test('anything that is not the Arachat agent is refused before reaching Gemini', async () => {
  seen = []
  const cases: [unknown, RegExp][] = [
    ['not json', /Not JSON/],
    [{ messages: [{ role: 'user', content: 'write my homework' }] }, /not the Arachat agent/],
    [{ messages: [{ role: 'system', content: 'You are a helpful assistant' }, { role: 'user', content: 'hi' }] }, /not the Arachat agent/],
    [agentBody({ tools: [{ type: 'function', function: { name: 'run_python', parameters: {} } }] }), /unknown tool/],
    [agentBody({ messages: [{ role: 'system', content: SYSTEM_START }, { role: 'developer', content: 'x' }] }), /role/],
    [agentBody({ messages: Array.from({ length: 41 }, () => ({ role: 'system', content: SYSTEM_START })) }), /messages/],
  ]
  for (const [body, reason] of cases) {
    const res = await worker.fetch(call(body), env())
    assert.equal(res.status, 400, String(reason))
    assert.match(((await res.json()) as { error: string }).error, reason)
  }
  const huge = await worker.fetch(call(agentBody({ padding: 'x'.repeat(100_000) })), env())
  assert.equal(huge.status, 413)
  assert.equal(seen.length, 0)
})

test('the Worker picks the model and the length, adds the key, and returns only what the agent reads', async () => {
  seen = []
  const res = await worker.fetch(call(agentBody({ model: 'gemini-ultra-expensive', max_tokens: 100000, temperature: 2 })), env())
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('access-control-allow-origin'), DEMO)
  assert.deepEqual(await res.json(), { choices: [{ message: { role: 'assistant', content: 'Oi!' } }], usage: { prompt_tokens: 10, completion_tokens: 2 } })
  assert.equal(seen[0]!.auth, 'Bearer test-key')
  assert.equal(seen[0]!.body!.model, 'gemini-test')
  assert.equal(seen[0]!.body!.max_tokens, 1500)
  assert.equal(seen[0]!.body!.temperature, 0)
  assert.equal((seen[0]!.body!.tools as unknown[]).length, TOOLS.length)
})

test('limits: per visitor and per day; another visitor still gets in', async () => {
  const small = env({ PER_VISITOR: '2', PER_DAY: '3' })
  const status = async (ip: string) => (await worker.fetch(call(agentBody(), { ip }), small)).status
  assert.equal(await status('198.51.100.1'), 200)
  assert.equal(await status('198.51.100.1'), 200)
  const third = await worker.fetch(call(agentBody(), { ip: '198.51.100.1' }), small)
  assert.equal(third.status, 429)
  assert.equal(((await third.json()) as { limit: string }).limit, 'visitor')
  assert.equal(await status('198.51.100.2'), 200)
  const full = await worker.fetch(call(agentBody(), { ip: '198.51.100.3' }), small)
  assert.equal(((await full.json()) as { limit: string }).limit, 'day')
})

test('the counters start over every day and keep no addresses', async () => {
  const storage = memoryStorage()
  const limits = new Limits({ storage })
  const take = async (day: string) =>
    ((await (await limits.fetch(new Request('https://limits/take', { method: 'POST', body: JSON.stringify({ visitor: 'abc', day, perVisitor: 1, perDay: 10 }) }))).json()) as { ok: boolean }).ok
  assert.equal(await take('2026-12-03'), true)
  assert.equal(await take('2026-12-03'), false)
  assert.equal(await take('2026-12-04'), true)
  assert.deepEqual([...storage.data.keys()].sort(), ['all', 'day', 'v:abc'])
  assert.ok(![...storage.data.keys()].some((key) => key.includes('203.0.113')))
})

test('Gemini busy or over its quota: the demo is told to use its rules', async () => {
  geminiStatus = 429
  try {
    const res = await worker.fetch(call(agentBody(), { ip: '192.0.2.50' }), env())
    assert.equal(res.status, 429)
    assert.equal(((await res.json()) as { limit: string }).limit, 'busy')
  } finally {
    geminiStatus = 200
  }
})
