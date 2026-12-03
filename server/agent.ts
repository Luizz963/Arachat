import http from 'node:http'
import https from 'node:https'
import tls from 'node:tls'
import { t } from './i18n.ts'
import { readCompletion, runAgent, type AgentInput, type AgentResult, type AgentStep, type CallModel, type ModelMessage, type ToolSpec } from './agent-loop.ts'
import { currentKey, GEMINI_MODEL, GEMINI_URL, loadEnvFile, previewEnv, type AiSettingsInput, type AiSettingsView, type Env } from './ai-settings.ts'

type Target = { url: string; key: string; model: string }

/** Which model to call for these settings, or null when there is no AI (the rules answer instead). */
export async function endpointFor(env: Env): Promise<Target | null> {
  if ((env.CHAT_AI || '').trim().toLowerCase() === 'off') return null
  const key = currentKey(env)
  const configured = env.CHAT_BASE_URL?.trim().replace(/\/+$/, '')
  const model = env.CHAT_MODEL?.trim()
  const gemini = !configured || configured.includes('generativelanguage.googleapis.com')
  if (key) {
    return { url: `${configured || GEMINI_URL}/chat/completions`, key, model: model || (gemini ? GEMINI_MODEL : 'llama3.2') }
  }
  // Gemini chosen (e.g. .env copied from .env.example) but no key yet: no AI, not an error on every request.
  if (configured && gemini) return null
  if (configured) return { url: `${configured}/chat/completions`, key: '', model: model || 'llama3.2' }
  try {
    const probe = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(800) })
    if (!probe.ok) return null
    const body = (await probe.json()) as { models?: { name?: string }[] }
    const found = model || body.models?.find((item) => item.name)?.name || ''
    if (!found) return null
    return { url: 'http://127.0.0.1:11434/v1/chat/completions', key: '', model: found }
  } catch {
    return null
  }
}

async function endpoint() {
  loadEnvFile()
  return endpointFor(process.env)
}

/**
 * Adds `ready`: can the assistant use an AI right now? With nothing set up, the app looks for
 * Ollama, so "ollama" alone doesn't mean there is an AI: only if Ollama actually answers.
 */
export async function withStatus(view: AiSettingsView, env: Env = process.env) {
  const ready =
    view.provider === 'off' ? false : view.provider === 'gemini' ? view.hasKey : view.provider === 'custom' ? true : Boolean(await endpointFor(env))
  return { ...view, ready }
}

/** "Testar" on the settings screen: one tiny request with the settings typed so far, saved or not. */
export async function testAiSettings(input: AiSettingsInput): Promise<{ ok: true; model: string } | { ok: false; error: string }> {
  loadEnvFile()
  const preview = previewEnv(input, process.env)
  if (!preview.env) return { ok: false, error: preview.error || t('Configuração inválida') }
  if (input.provider === 'off') return { ok: false, error: t('A IA está desligada. Os comandos continuam funcionando sem ela.') }
  const target = await endpointFor(preview.env)
  if (!target) {
    return {
      ok: false,
      error:
        input.provider === 'ollama'
          ? t('O Ollama não respondeu neste computador. Abra o Ollama e baixe um modelo (ex.: ollama pull llama3.2).')
          : t('Falta a chave ou o endereço do serviço.'),
    }
  }
  try {
    await complete(target, 'Responda só com a palavra: ok', 'Teste de conexão')
    return { ok: true, model: target.model }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : t('O modelo não respondeu') }
  }
}

/**
 * The Assistant's AI agent (server/agent-loop.ts) with the model set up on this computer.
 * `onStep` reports what the agent reads while it works.
 */
export async function askAgent(
  input: AgentInput,
  onStep?: (step: AgentStep) => void,
): Promise<{ ok: true; result: AgentResult } | { ok: false; missing?: boolean; error: string }> {
  const model = await connectModel()
  if (!model) return { ok: false, missing: true, error: t('Sem modelo configurado') }
  try {
    const result = await runAgent(input, model.call, onStep)
    return { ok: true, result }
  } catch (error) {
    const message = error instanceof Error ? error.message : t('O modelo não respondeu')
    console.error('[arachat] modelo', message)
    return { ok: false, error: message }
  }
}

/**
 * The model set up on this computer, ready for the agent, or null when there is none.
 * `fallback: false` stays on that one model (the evals compare one model at a time).
 */
export async function connectModel(options: { fallback?: boolean } = {}): Promise<{ call: CallModel; model: string } | null> {
  const target = await endpoint()
  if (!target) return null
  return { model: target.model, call: (messages, tools) => chat(target, messages, tools, options.fallback ?? true) }
}

/** One OpenAI-style /chat/completions call with tools. Gemini, Ollama and OpenAI all speak it. */
async function chat(target: Target, messages: ModelMessage[], tools: ToolSpec[], fallback = true) {
  const gemini = target.url.includes('generativelanguage.googleapis.com')
  const models = gemini && fallback ? [...new Set([target.model, GEMINI_MODEL, 'gemini-3.6-flash'])] : [target.model]
  let last = t('O modelo não respondeu')
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let response: { status: number; text: string }
      try {
        response = await postJson(
          target.url,
          { 'content-type': 'application/json', ...(target.key ? { authorization: `Bearer ${target.key}` } : {}) },
          JSON.stringify({ model, temperature: 0, messages, ...(tools.length ? { tools, tool_choice: 'auto' } : {}) }),
        )
      } catch (error) {
        last = error instanceof Error ? error.message : last
        continue
      }
      if (response.status === 429 || response.status === 503) {
        last = t('O modelo está cheio. Tente de novo em alguns segundos.')
        await sleep(1200)
        continue
      }
      if (response.status < 200 || response.status >= 300) {
        const detail = errorDetail(response.text)
        const message = detail ? t('O modelo recusou: {detail}', { detail: detail.slice(0, 180) }) : t('O modelo não respondeu')
        if (/no longer available|not found|is not supported/i.test(detail)) {
          last = message
          break
        }
        throw new Error(message)
      }
      return readCompletion(JSON.parse(response.text))
    }
  }
  throw new Error(last)
}

function errorDetail(raw: string) {
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } } | { error?: { message?: string } }[]
    return (Array.isArray(parsed) ? parsed[0]?.error?.message : parsed.error?.message) || ''
  } catch {
    return ''
  }
}

function postJson(url: string, headers: Record<string, string>, body: string) {
  // Local models (Ollama at http://127.0.0.1:11434) speak plain HTTP; https.request would refuse them.
  const secure = new URL(url).protocol === 'https:'
  const send = secure ? https.request : http.request
  return new Promise<{ status: number; text: string }>((resolve, reject) => {
    const req = send(
      url,
      {
        method: 'POST',
        headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) },
        ...(secure ? { ca: tls.getCACertificates('system') } : {}),
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode || 0, text: Buffer.concat(chunks).toString('utf8') }))
      },
    )
    req.setTimeout(45000, () => req.destroy(new Error(t('O modelo demorou demais'))))
    req.on('error', reject)
    req.end(body)
  })
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function complete(target: { url: string; key: string; model: string }, system: string, user: string) {
  const gemini = target.key.startsWith('AQ.') || target.url.includes('generativelanguage.googleapis.com')
  const models = gemini ? [...new Set([target.model, 'gemini-3.5-flash-lite', 'gemini-3.6-flash'])] : [target.model]
  let last = t('O modelo não respondeu')
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = gemini
          ? await postJson(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
              { 'content-type': 'application/json', 'x-goog-api-key': target.key },
              JSON.stringify({
                systemInstruction: { parts: [{ text: system }] },
                contents: [{ role: 'user', parts: [{ text: user }] }],
                generationConfig: {
                  temperature: 0,
                  ...(model.includes('flash-lite') ? {} : { thinkingConfig: { thinkingLevel: 'low' } }),
                },
              }),
            )
          : await postJson(
              target.url,
              { 'content-type': 'application/json', ...(target.key ? { authorization: `Bearer ${target.key}` } : {}) },
              JSON.stringify({
                model,
                temperature: 0,
                messages: [
                  { role: 'system', content: system },
                  { role: 'user', content: user },
                ],
              }),
            )
        const raw = response.text
        if (response.status === 429 || response.status === 503) {
          last = t('O modelo está cheio. Tente de novo em alguns segundos.')
          await sleep(1200)
          continue
        }
        if (response.status < 200 || response.status >= 300) {
          let detail = ''
          try {
            const parsed = JSON.parse(raw) as { error?: { message?: string } }
            detail = parsed.error?.message || ''
          } catch {
            detail = ''
          }
          const message = detail ? t('O modelo recusou: {detail}', { detail: detail.slice(0, 180) }) : t('O modelo não respondeu')
          if (/no longer available|not found|is not supported/i.test(detail)) {
            last = message
            break
          }
          throw new Error(message)
        }
        if (!gemini) {
          const body = JSON.parse(raw) as { choices?: { message?: { content?: string } }[] }
          return body.choices?.[0]?.message?.content || ''
        }
        const body = JSON.parse(raw) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
        return body.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('') || ''
      } catch (error) {
        const message = error instanceof Error ? error.message : t('O modelo não respondeu')
        if (message !== 'O modelo demorou demais') throw error
        last = message
      }
    }
  }
  throw new Error(last)
}
