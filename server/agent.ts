import http from 'node:http'
import https from 'node:https'
import tls from 'node:tls'
import { serverLanguage, t } from './i18n.ts'
import { currentKey, GEMINI_MODEL, GEMINI_URL, loadEnvFile, previewEnv, type AiSettingsInput, type AiSettingsView, type Env } from './ai-settings.ts'

export type AgentDecision =
  | { kind: 'answer'; text: string }
  | { kind: 'action'; action: string; contacts: string[]; text: string; detail: string }

export type AgentContext = {
  text: string
  active?: { name: string; group: boolean } | null
  recent?: { from: string; text: string }[]
  contacts?: { name: string; group: boolean }[]
}

const ACTIONS = new Set([
  'open',
  'send',
  'reply',
  'create-group',
  'mute',
  'unmute',
  'archive',
  'unarchive',
  'pin',
  'unpin',
  'mark-read',
  'info',
  'close',
  'search',
])


function parseDecision(raw: string): AgentDecision | null {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let data: { kind?: string; text?: unknown; action?: string; contacts?: unknown; detail?: unknown }
  try {
    data = JSON.parse(raw.slice(start, end + 1))
  } catch {
    return null
  }
  if (data.kind === 'answer') {
    const text = String(data.text || '').trim().slice(0, 500)
    return { kind: 'answer', text: text || t('Não posso ajudar com isso.') }
  }
  if (data.kind === 'action' && data.action && ACTIONS.has(data.action)) {
    const contacts = Array.isArray(data.contacts) ? data.contacts.map((item) => String(item)).filter(Boolean).slice(0, 8) : []
    return {
      kind: 'action',
      action: data.action,
      contacts,
      text: String(data.text || '').trim().slice(0, 500),
      detail: String(data.detail || '').trim().slice(0, 40),
    }
  }
  return null
}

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

export async function decide(ctx: AgentContext): Promise<{ ok: true; decision: AgentDecision } | { ok: false; missing?: boolean; error: string }> {
  const target = await endpoint()
  if (!target) return { ok: false, missing: true, error: t('Sem modelo configurado') }
  const names = (ctx.contacts || []).slice(0, 80).map((item) => `${item.name}${item.group ? ' (grupo)' : ''}`)
  const recent = (ctx.recent || [])
    .slice(-6)
    .map((item) => `${item.from}: ${item.text}`)
    .join('\n')
  const system = [
    'Você lê o pedido do usuário e decide. Responda somente um JSON, sem texto fora dele.',
    'Pergunta: {"kind":"answer","text":"a resposta"}. Hora, data e conta simples são pergunta: use a data e a hora informadas e responda. Só use "Não posso ajudar com isso." quando não for sobre as conversas do Arachat, nem hora, data ou conta.',
    'Ação no Arachat: {"kind":"action","action":"...","contacts":["Nome"],"text":"...","detail":""}. Não diga que já fez a ação.',
    'Ações: open, send, reply, create-group, mute, unmute, archive, unarchive, pin, unpin, mark-read, info, close, search.',
    'create-group: text é o nome do grupo e contacts são as outras pessoas. O usuário já entra.',
    'send e reply: text é a mensagem. mute: detail é 8h, 1w ou forever. pin favorita a conversa.',
    'Use só nomes que estejam na lista.',
    // The app can be in English: the request and the answer then are too.
    serverLanguage() === 'en' ? 'O usuário escreve em inglês: o "text" das respostas e das mensagens vai em inglês. Se não puder ajudar, responda "I can\'t help with that.".' : '',
  ]
    .filter(Boolean)
    .join('\n')
  const now = new Intl.DateTimeFormat(serverLanguage() === 'en' ? 'en-US' : 'pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date())
  const user = [
    `Agora: ${now}.`,
    ctx.active ? `Conversa aberta: ${ctx.active.name}${ctx.active.group ? ' (grupo)' : ''}` : 'Nenhuma conversa aberta.',
    recent ? `Últimas mensagens:\n${recent}` : '',
    names.length ? `Contatos: ${names.join(', ')}` : '',
    `Pedido: ${ctx.text}`,
  ]
    .filter(Boolean)
    .join('\n\n')
  try {
    const content = await complete(target, system, user)
    const decision = parseDecision(content)
    if (!decision) return { ok: false, error: t('O modelo não devolveu uma decisão válida') }
    return { ok: true, decision }
  } catch (error) {
    const message = error instanceof Error ? error.message : t('O modelo não respondeu')
    console.error('[arachat] modelo', message)
    return { ok: false, error: message }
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
