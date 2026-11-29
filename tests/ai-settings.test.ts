import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { GEMINI_URL, planAiSettings, readAiSettings, saveAiSettings, type Env } from '../server/ai-settings.ts'
import { endpointFor, withStatus } from '../server/agent.ts'

const KEY = 'AIzaTESTKEY0000000000000006789'

function envFile(content: string) {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'arachat-env-')), '.env')
  writeFileSync(file, content)
  return file
}

const EXAMPLE = `# Gemini, no Google AI Studio.\nPORT=3001\nCHAT_API_KEY=\nCHAT_BASE_URL=${GEMINI_URL}\nCHAT_MODEL=gemini-3.5-flash-lite\n`

test('saving Gemini writes .env, keeps comments and other lines, and never shows the key', () => {
  const file = envFile(EXAMPLE)
  const env: Env = {}
  const result = saveAiSettings({ provider: 'gemini', key: KEY }, env, file)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.settings.provider, 'gemini')
  assert.equal(result.settings.hasKey, true)
  assert.equal(result.settings.keyHint, '…6789')
  assert.ok(!JSON.stringify(result.settings).includes(KEY), 'the key must never go back to the browser')
  const saved = readFileSync(file, 'utf8')
  assert.match(saved, /^# Gemini, no Google AI Studio\./)
  assert.match(saved, /^PORT=3001$/m)
  assert.equal(saved.match(/^CHAT_API_KEY=/gm)?.length, 1)
  assert.match(saved, new RegExp(`^CHAT_API_KEY=${KEY}$`, 'm'))
  assert.equal(env.CHAT_API_KEY, KEY, 'the running server uses the new key right away')
})

test('a line break in a pasted key cannot add other settings to .env', () => {
  const file = envFile(EXAMPLE)
  saveAiSettings({ provider: 'gemini', key: `${KEY}\nHOST=0.0.0.0` }, {}, file)
  assert.doesNotMatch(readFileSync(file, 'utf8'), /^HOST=/m)
})

test('an empty key field keeps the saved key; a Google key is never sent to another service', () => {
  const file = envFile(EXAMPLE)
  const env: Env = {}
  saveAiSettings({ provider: 'gemini', key: KEY }, env, file)
  saveAiSettings({ provider: 'gemini', key: '', model: 'gemini-3.6-flash' }, env, file)
  assert.equal(env.CHAT_API_KEY, KEY)
  assert.equal(env.CHAT_MODEL, 'gemini-3.6-flash')
  saveAiSettings({ provider: 'custom', baseUrl: 'https://api.other.example/v1', model: 'other-model', key: '' }, env, file)
  assert.equal(env.CHAT_API_KEY, '')
  assert.doesNotMatch(readFileSync(file, 'utf8'), new RegExp(KEY))
})

test('"Sem IA" turns the AI off even with a key saved, and turning Gemini back on keeps the key', async () => {
  const file = envFile(EXAMPLE)
  const env: Env = {}
  saveAiSettings({ provider: 'gemini', key: KEY }, env, file)
  saveAiSettings({ provider: 'off' }, env, file)
  assert.equal(readAiSettings(env, file).provider, 'off')
  assert.equal(await endpointFor(env), null)
  saveAiSettings({ provider: 'gemini', key: '' }, env, file)
  assert.equal(env.CHAT_API_KEY, KEY)
  assert.equal((await endpointFor(env))?.key, KEY)
})

test('a .env copied from .env.example (no key yet) means no AI, not an error on every request', async () => {
  assert.equal(await endpointFor({ CHAT_API_KEY: '', CHAT_BASE_URL: GEMINI_URL, CHAT_MODEL: 'gemini-3.5-flash-lite' }), null)
})

test('Ollama clears the key and the address, so the app finds Ollama by itself', () => {
  const { updates } = planAiSettings({ provider: 'ollama' }, { CHAT_API_KEY: KEY, CHAT_BASE_URL: GEMINI_URL })
  assert.equal(updates.CHAT_API_KEY, '')
  assert.equal(updates.CHAT_BASE_URL, '')
})

test('"Apagar chave" erases the key and turns the AI off', () => {
  const file = envFile(EXAMPLE)
  const env: Env = {}
  saveAiSettings({ provider: 'gemini', key: KEY }, env, file)
  const result = saveAiSettings({ clearKey: true }, env, file)
  assert.equal(result.ok && result.settings.hasKey, false)
  assert.equal(result.ok && result.settings.provider, 'off')
  assert.doesNotMatch(readFileSync(file, 'utf8'), new RegExp(KEY))
})

test('clear errors for missing or wrong values', () => {
  assert.equal(planAiSettings({ provider: 'gemini', key: '' }, {}).error, 'Cole a sua chave do Gemini.')
  assert.match(planAiSettings({ provider: 'custom', baseUrl: 'ftp://x', model: 'm' }, {}).error || '', /Endereço inválido/)
  assert.equal(planAiSettings({ provider: 'custom', baseUrl: 'https://api.x.example/v1' }, {}).error, 'Digite o nome do modelo.')
  assert.equal(planAiSettings({ provider: 'hack' }, {}).error, 'Escolha uma opção de IA.')
})

test('the IA button only says an AI is on when it can really answer', async () => {
  const view = { model: '', baseUrl: '', keyHint: '' }
  assert.equal((await withStatus({ ...view, provider: 'off', hasKey: true })).ready, false)
  assert.equal((await withStatus({ ...view, provider: 'gemini', hasKey: false })).ready, false, 'Gemini without a key')
  assert.equal((await withStatus({ ...view, provider: 'gemini', hasKey: true })).ready, true)
  assert.equal((await withStatus({ ...view, provider: 'custom', hasKey: false, baseUrl: 'https://api.x.example/v1' })).ready, true)
})
