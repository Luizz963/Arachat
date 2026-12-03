import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

test('agent talks to a plain-HTTP model (local/Ollama-style endpoint)', async () => {
  let seen: { url?: string; model?: string; tools?: number } = {}
  const fake = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      const parsed = JSON.parse(body)
      seen = { url: req.url, model: parsed.model, tools: parsed.tools?.length ?? 0 }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ok local' } }] }))
    })
  })
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve))
  const { port } = fake.address() as AddressInfo
  // Set before the agent reads .env, so these win over the real key.
  process.env.CHAT_API_KEY = 'local-test'
  process.env.CHAT_BASE_URL = `http://127.0.0.1:${port}/v1`
  process.env.CHAT_MODEL = 'llama-test'
  try {
    const { askAgent } = await import('../server/agent.ts')
    const result = await askAgent({ text: 'que horas são?' })
    assert.deepEqual(result, { ok: true, result: { answer: 'ok local', steps: [], actions: [] } })
    assert.ok((seen.tools ?? 0) > 5, 'the model gets the tools')
    assert.equal(seen.url, '/v1/chat/completions')
    assert.equal(seen.model, 'llama-test')
  } finally {
    fake.close()
  }
})
