import { createServer } from 'node:http'
import { Server } from 'socket.io'
import { askAgent, connectModel, testAiSettings, withStatus } from './agent.ts'
import type { AgentInput } from './agent-loop.ts'
import { readAiSettings, saveAiSettings, type AiSettingsInput } from './ai-settings.ts'
import { APP_ORIGINS, isAllowedOrigin } from './origin.ts'
import { getState, setChatLanguage, startChats, stopChats } from './chats.ts'
import { errorText, forwardChatEvents, registerChatHandlers } from './handlers.ts'
import { aiReplies } from './replies.ts'
import { isLang, t } from './i18n.ts'

const PORT = Number(process.env.PORT || 3001)
// Only this computer can connect. There's no login on the socket yet, so listening on every
// network interface would let anyone on the same Wi-Fi read and send your messages.
const HOST = process.env.HOST || '127.0.0.1'

const httpServer = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ ok: true, ...getState() }))
})

const io = new Server(httpServer, {
  cors: {
    origin: APP_ORIGINS,
    methods: ['GET', 'POST'],
  },
  // CORS doesn't cover WebSockets: without this, any open website could read and send your messages.
  allowRequest: (req, callback) => callback(null, isAllowedOrigin(req.headers.origin)),
  maxHttpBufferSize: 4e7,
})

io.on('connection', (socket) => {
  // The app's language (src/api.ts sends it): answers and test chats follow it.
  const lang: unknown = socket.handshake.auth?.lang
  if (isLang(lang)) setChatLanguage(lang)
  registerChatHandlers(socket)

  // The Assistant's AI agent. What it reads is sent as it happens, so the app can show its steps.
  socket.on('agent', async (input: AgentInput, ack) => {
    const result = await askAgent(
      { text: String(input?.text || '').slice(0, 2000), activeId: input?.activeId ?? null, history: Array.isArray(input?.history) ? input.history : [] },
      (step) => socket.emit('agent:step', step),
    )
    ack?.(result)
  })

  // Smart replies written by the AI (the ✨ button above the message box).
  socket.on('suggest-replies', async ({ contactId }: { contactId?: string }, ack) => {
    const model = await connectModel()
    if (!model) return ack?.({ ok: false, missing: true, error: t('Sem modelo configurado') })
    try {
      ack?.({ ok: true, replies: await aiReplies(String(contactId || ''), model.call) })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('O modelo não respondeu')) })
    }
  })

  // Settings screen for the AI. The key is saved in .env and never sent back, only its last 4 characters.
  socket.on('ai-settings:get', async (ack) => {
    ack?.({ ok: true, settings: await withStatus(readAiSettings()) })
  })

  socket.on('ai-settings:save', async (input: AiSettingsInput, ack) => {
    try {
      const result = saveAiSettings(input || {})
      if (!result.ok) {
        ack?.(result)
        return
      }
      const settings = await withStatus(result.settings)
      io.emit('ai-settings', settings)
      ack?.({ ok: true, settings })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Não deu para salvar o arquivo .env')) })
    }
  })

  socket.on('ai-settings:test', async (input: AiSettingsInput, ack) => {
    ack?.(await testAiSettings(input || {}))
  })
})

forwardChatEvents((event, data) => io.emit(event, data))

process.on('unhandledRejection', (error) => {
  console.warn('[arachat] promise sem catch', error)
})

httpServer.listen(PORT, HOST, () => {
  console.log(`Servidor do Arachat em http://${HOST}:${PORT}`)
  void startChats()
})

async function shutdown() {
  await stopChats()
  process.exit(0)
}

process.on('SIGINT', () => {
  void shutdown()
})
process.on('SIGTERM', () => {
  void shutdown()
})
