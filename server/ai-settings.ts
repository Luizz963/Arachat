// AI settings: which model the assistant uses, stored in the project's .env file.
// The settings screen in the app reads and changes them through the server, so people don't
// have to edit .env by hand. The API key never goes back to the browser: only "is there a key"
// and its last 4 characters.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { t } from './i18n.ts'

export const ENV_FILE = fileURLToPath(new URL('../.env', import.meta.url))
export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai'
export const GEMINI_MODEL = 'gemini-3.5-flash-lite'

export type Env = Record<string, string | undefined>
/** off: no AI. gemini: Google, needs a key. ollama: local, found by itself. custom: any OpenAI-compatible URL. */
export type AiProvider = 'off' | 'gemini' | 'ollama' | 'custom'
export type AiSettingsInput = { provider?: string; key?: string; model?: string; baseUrl?: string; clearKey?: boolean }
export type AiSettingsView = { provider: AiProvider; model: string; baseUrl: string; hasKey: boolean; keyHint: string }

const MANAGED = ['CHAT_AI', 'CHAT_API_KEY', 'GEMINI_API_KEY', 'CHAT_BASE_URL', 'CHAT_MODEL'] as const
type Managed = (typeof MANAGED)[number]

const loaded = new Set<string>()

/** Reads KEY=value lines into `env`, without overriding values that are already set. */
export function loadEnvFile(env: Env = process.env, file = ENV_FILE) {
  if (loaded.has(file)) return
  loaded.add(file)
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const cut = trimmed.indexOf('=')
    if (cut < 1) continue
    const key = trimmed.slice(0, cut).trim()
    const value = trimmed.slice(cut + 1).trim().replace(/^["']|["']$/g, '')
    if (!env[key]) env[key] = value
  }
}

export function currentKey(env: Env) {
  return (env.CHAT_API_KEY || env.GEMINI_API_KEY || '').trim()
}

function isGeminiUrl(url: string) {
  return url.includes('generativelanguage.googleapis.com')
}

export function providerOf(env: Env): AiProvider {
  if ((env.CHAT_AI || '').trim().toLowerCase() === 'off') return 'off'
  const base = (env.CHAT_BASE_URL || '').trim()
  if (base) return isGeminiUrl(base) ? 'gemini' : 'custom'
  return currentKey(env) ? 'gemini' : 'ollama'
}

export function viewOf(env: Env): AiSettingsView {
  const key = currentKey(env)
  const provider = providerOf(env)
  return {
    provider,
    model: (env.CHAT_MODEL || '').trim(),
    baseUrl: provider === 'custom' ? (env.CHAT_BASE_URL || '').trim() : '',
    hasKey: Boolean(key),
    keyHint: key.length >= 8 ? `…${key.slice(-4)}` : key ? '…' : '',
  }
}

/** One line of text: no line breaks (they would add other settings to .env), no wrapping quotes. */
function clean(value: unknown, max: number) {
  return String(value ?? '')
    .replace(/[\r\n\0]/g, '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim()
    .slice(0, max)
}

function cleanUrl(value: unknown) {
  const raw = clean(value, 300).replace(/\/+$/, '')
  if (!raw) return { url: '', error: t('Digite o endereço do serviço (URL).') }
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol')
    return { url: raw, error: '' }
  } catch {
    return { url: '', error: t('Endereço inválido. Use algo como https://api.exemplo.com/v1') }
  }
}

/**
 * Works out the .env changes for a request from the settings screen, without saving anything.
 * A key is only kept when it stays with the same service: a Google key is never sent to another URL.
 */
export function planAiSettings(input: AiSettingsInput, env: Env): { updates: Partial<Record<Managed, string>>; error?: string } {
  const provider = clean(input.provider, 20) as AiProvider
  const key = clean(input.key, 400)
  const model = clean(input.model, 120)
  const before = providerOf(env)
  const oldKey = currentKey(env)

  if (input.clearKey) return { updates: { CHAT_AI: 'off', CHAT_API_KEY: '', GEMINI_API_KEY: '' } }

  switch (provider) {
    case 'off':
      return { updates: { CHAT_AI: 'off' } }
    case 'gemini': {
      const baseBefore = clean(env.CHAT_BASE_URL, 300)
      const keyIsGoogles = !baseBefore || isGeminiUrl(baseBefore)
      const keep = (before === 'gemini' || before === 'off') && keyIsGoogles ? oldKey : ''
      const finalKey = key || keep
      if (!finalKey) return { updates: {}, error: t('Cole a sua chave do Gemini.') }
      return {
        updates: { CHAT_AI: '', CHAT_API_KEY: finalKey, GEMINI_API_KEY: '', CHAT_BASE_URL: GEMINI_URL, CHAT_MODEL: model || GEMINI_MODEL },
      }
    }
    case 'ollama':
      return { updates: { CHAT_AI: '', CHAT_API_KEY: '', GEMINI_API_KEY: '', CHAT_BASE_URL: '', CHAT_MODEL: model } }
    case 'custom': {
      const { url, error } = cleanUrl(input.baseUrl)
      if (error) return { updates: {}, error }
      if (!model) return { updates: {}, error: t('Digite o nome do modelo.') }
      const sameService = (before === 'custom' || before === 'off') && clean(env.CHAT_BASE_URL, 300).replace(/\/+$/, '') === url
      return {
        updates: { CHAT_AI: '', CHAT_API_KEY: key || (sameService ? oldKey : ''), GEMINI_API_KEY: '', CHAT_BASE_URL: url, CHAT_MODEL: model },
      }
    }
    default:
      return { updates: {}, error: t('Escolha uma opção de IA.') }
  }
}

/** The env the assistant would use after these changes (for "Testar" before saving). */
export function previewEnv(input: AiSettingsInput, env: Env): { env?: Env; error?: string } {
  const { updates, error } = planAiSettings(input, env)
  if (error) return { error }
  return { env: { ...env, ...updates } }
}

/** Rewrites only the managed lines of .env, keeping comments and every other setting. */
export function writeEnvFile(updates: Partial<Record<Managed, string>>, file = ENV_FILE) {
  const lines = existsSync(file) ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n') : ['# Arachat: configurações da IA. Este arquivo fica só neste computador.']
  const pending = new Map(Object.entries(updates))
  const seen = new Set<string>()
  const out: string[] = []
  for (const line of lines) {
    const match = /^\s*([A-Z_][A-Z0-9_]*)\s*=/.exec(line)
    const name = match?.[1]
    if (name && pending.has(name)) {
      if (seen.has(name)) continue // drop duplicates, so the file can't disagree with itself
      seen.add(name)
      out.push(`${name}=${pending.get(name)}`)
      continue
    }
    out.push(line)
  }
  while (out.length && out[out.length - 1] === '') out.pop()
  for (const [name, value] of pending) {
    if (!seen.has(name) && value) out.push(`${name}=${value}`)
  }
  writeFileSync(file, `${out.join('\n')}\n`, 'utf8')
}

export function saveAiSettings(input: AiSettingsInput, env: Env = process.env, file = ENV_FILE): { ok: true; settings: AiSettingsView } | { ok: false; error: string } {
  loadEnvFile(env, file)
  const { updates, error } = planAiSettings(input, env)
  if (error) return { ok: false, error }
  writeEnvFile(updates, file)
  for (const [name, value] of Object.entries(updates)) env[name] = value
  return { ok: true, settings: viewOf(env) }
}

export function readAiSettings(env: Env = process.env, file = ENV_FILE) {
  loadEnvFile(env, file)
  return viewOf(env)
}
