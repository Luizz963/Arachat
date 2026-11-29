import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

test('agent talks to a plain-HTTP model (local/Ollama-style endpoint)', async () => {
  let seen: { url?: string; model?: string } = {}
  const fake = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      seen = { url: req.url, model: JSON.parse(body).model }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: '{"kind":"answer","text":"ok local"}' } }] }))
    })
  })
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve))
  const { port } = fake.address() as AddressInfo
  // Set before the agent reads .env, so these win over the real key.
  process.env.CHAT_API_KEY = 'local-test'
  process.env.CHAT_BASE_URL = `http://127.0.0.1:${port}/v1`
  process.env.CHAT_MODEL = 'llama-test'
  try {
    const { decide } = await import('../server/agent.ts')
    const result = await decide({ text: 'que horas são?' })
    assert.deepEqual(result, { ok: true, decision: { kind: 'answer', text: 'ok local' } })
    assert.equal(seen.url, '/v1/chat/completions')
    assert.equal(seen.model, 'llama-test')
  } finally {
    fake.close()
  }
})
