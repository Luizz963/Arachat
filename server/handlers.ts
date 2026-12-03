// The chat side of the server, with nothing that needs Node: the real server (index.ts) runs it
// for each Socket.IO connection, and the browser demo (src/demo/socket.ts) runs it in the page.
import { requestCode, verifyCode } from './auth.ts'
import { t } from './i18n.ts'
import type { CommandAction, CommandFile } from './types.ts'
import {
  cancelScheduled,
  chatEvents,
  exportHistory,
  fetchMessageMedia,
  getState,
  groupAction,
  listChats,
  listMessages,
  listPhotos,
  listScheduled,
  listStatuses,
  loadEarlier,
  loadProfile,
  loadThread,
  logout,
  markRead,
  messageInfo,
  openNumber,
  postStatus,
  reportChat,
  runCommand,
  scheduleMessage,
  searchMessages,
  sendBlast,
  sendChatFile,
  sendText,
  sendTyping,
  setMyProfile,
  startCall,
  votePoll,
} from './chats.ts'

/** The part of a Socket.IO server socket these handlers use. */
export type ClientSocket = {
  on(event: string, handler: (...args: any[]) => void): unknown
  emit(event: string, ...args: unknown[]): unknown
}

/** A user-facing error message: only the first line, without "Error:". */
export function errorText(error: unknown, fallback: string) {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const first = raw.split('\n')[0]?.replace(/^Error:\s*/, '').trim()
  return first || fallback
}

export function snapshot() {
  const chats = listChats()
  const messagesByContact: Record<string, ReturnType<typeof listMessages>> = {}
  for (const chat of chats) messagesByContact[chat.id] = listMessages(chat.id)
  return {
    ...getState(),
    chats,
    messagesByContact,
    scheduled: listScheduled(),
  }
}

/** Answers everything one connected browser can ask about chats and messages. */
export function registerChatHandlers(socket: ClientSocket) {
  socket.emit('snapshot', snapshot())
  const cachedPhotos = listPhotos()
  if (cachedPhotos.length) socket.emit('photos', cachedPhotos)

  socket.on(
    'send',
    async (
      {
        contactId,
        text,
        quotedMessageId,
        quoteText,
        mentions,
      }: { contactId?: string; text?: string; quotedMessageId?: string; quoteText?: string; mentions?: string[] },
      ack,
    ) => {
      try {
        if (!contactId || !text?.trim()) throw new Error(t('Mensagem vazia'))
        const message = await sendText(
          contactId,
          text.trim(),
          false,
          quotedMessageId ? { id: quotedMessageId, text: quoteText || t('mensagem') } : undefined,
          mentions ?? [],
        )
        ack?.({ ok: true, message })
      } catch (error) {
        ack?.({ ok: false, error: errorText(error, t('Falha ao enviar')) })
      }
    },
  )

  socket.on(
    'send-media',
    async (
      payload: {
        contactId?: string
        file?: CommandFile
        kind?: 'photo' | 'audio' | 'video' | 'document' | 'sticker' | 'gif'
        caption?: string
      },
      ack,
    ) => {
      try {
        if (!payload?.contactId || !payload.file || !payload.kind) throw new Error(t('Arquivo inválido'))
        const message = await sendChatFile(payload.contactId, payload.file, payload.kind, payload.caption || '')
        ack?.({ ok: true, message })
      } catch (error) {
        console.error('[arachat] falha ao enviar arquivo', error)
        ack?.({ ok: false, error: errorText(error, t('Falha ao enviar arquivo')) })
      }
    },
  )

  socket.on('load-earlier', async ({ contactId, before }: { contactId?: string; before?: number }, ack) => {
    try {
      if (!contactId || !before) throw new Error(t('Nada para carregar'))
      const messages = await loadEarlier(contactId, before)
      socket.emit('thread', { contactId, messages })
      ack?.({ ok: true, messages })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Falha ao carregar')) })
    }
  })

  socket.on(
    'blast',
    async ({ contactIds, template }: { contactIds?: string[]; template?: string }, ack) => {
      try {
        if (!contactIds?.length) throw new Error(t('Selecione pelo menos um contato'))
        if (!template?.trim()) throw new Error(t('Digite a mensagem padrão'))
        const result = await sendBlast(contactIds, template.trim())
        ack?.({ ok: true, ...result })
      } catch (error) {
        ack?.({ ok: false, error: errorText(error, t('Falha no disparo')) })
      }
    },
  )

  socket.on(
    'command',
    async (
      payload: {
        type?: CommandAction
        contactIds?: string[]
        text?: string
        file?: CommandFile
        messageIds?: string[]
      },
      ack,
    ) => {
      try {
        if (!payload?.type) throw new Error(t('Escolha uma ação'))
        const result = await runCommand({
          type: payload.type,
          contactIds: payload.contactIds ?? [],
          text: payload.text,
          file: payload.file,
          messageIds: payload.messageIds,
        })
        ack?.({ ok: true, ...result })
      } catch (error) {
        console.error('[arachat] ação', error instanceof Error ? error.message : error)
        ack?.({ ok: false, error: errorText(error, t('Falha na ação')) })
      }
    },
  )

  socket.on('profile', async ({ contactId }: { contactId?: string }, ack) => {
    try {
      if (!contactId) throw new Error(t('Conversa inválida'))
      const info = await loadProfile(contactId)
      ack?.({ ok: true, ...info })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Falha ao abrir os dados')) })
    }
  })

  socket.on('peek-thread', async ({ contactId }: { contactId?: string }, ack) => {
    if (!contactId) {
      ack?.({ ok: false, messages: [] })
      return
    }
    const messages = await loadThread(contactId)
    ack?.({ ok: true, messages })
  })

  socket.on('open-chat', async ({ contactId }: { contactId?: string }, ack) => {
    if (!contactId) {
      ack?.({ ok: false })
      return
    }
    const messages = await loadThread(contactId)
    socket.emit('thread', { contactId, messages })
    void markRead(contactId)
    ack?.({ ok: true, messages })
  })

  // A message arrived in the chat that is open on the screen: it's read, not unread.
  socket.on('schedule', async ({ contactIds, text, at }: { contactIds?: string[]; text?: string; at?: number }, ack) => {
    try {
      const items = await scheduleMessage(contactIds ?? [], text ?? '', Number(at))
      ack?.({ ok: true, scheduled: items })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Não deu para agendar')) })
    }
  })

  socket.on('schedule:cancel', async ({ id }: { id?: string }, ack) => {
    try {
      await cancelScheduled(id ?? '')
      ack?.({ ok: true })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Não deu para cancelar')) })
    }
  })

  socket.on('read-chat', ({ contactId }: { contactId?: string }) => {
    if (contactId) void markRead(contactId)
  })

  // Sign-in. No SMS service yet: the code comes back to the app to show on screen (it's also
  // printed here). Real accounts will also need a session token; for now there's one profile.
  socket.on('auth:request-code', ({ country, phone }: { country?: string; phone?: string }, ack) => {
    try {
      const request = requestCode(country || '', phone || '')
      console.log(`[arachat] Código para ${request.phone}: ${request.code}`)
      ack?.({ ok: true, phone: request.phone, devCode: request.code })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Número inválido')) })
    }
  })

  socket.on('auth:verify', ({ phone, code }: { phone?: string; code?: string }, ack) => {
    try {
      const verified = verifyCode(phone || '', code || '')
      ack?.({ ok: true, ...verified })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Código errado')) })
    }
  })

  socket.on('auth:profile', (input: { name?: string; about?: string; photo?: string; phone?: string }, ack) => {
    try {
      // Saved first: with `ack?.(f())`, f would not even run when the app sends no callback.
      const me = setMyProfile(input || {})
      ack?.({ ok: true, me })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Não deu para salvar o perfil')) })
    }
  })

  socket.on('logout', async (ack) => {
    await logout()
    ack?.({ ok: true })
  })

  socket.on('typing', async ({ contactId, on }: { contactId?: string; on?: boolean }) => {
    if (!contactId) return
    try {
      await sendTyping(contactId, Boolean(on))
    } catch {
      /* ignore */
    }
  })

  socket.on('open-number', async ({ phone }: { phone?: string }, ack) => {
    try {
      const contact = await openNumber(phone || '')
      ack?.({ ok: true, contact })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Falha ao abrir o número')) })
    }
  })

  socket.on('fetch-media', async ({ contactId, messageId }: { contactId?: string; messageId?: string }, ack) => {
    try {
      if (!contactId || !messageId) throw new Error(t('Mensagem inválida'))
      const media = await fetchMessageMedia(contactId, messageId)
      ack?.({ ok: true, media })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Falha ao baixar')) })
    }
  })

  socket.on('search-all', async ({ query }: { query?: string }, ack) => {
    try {
      const hits = await searchMessages(query || '')
      ack?.({ ok: true, hits })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Falha na pesquisa')), hits: [] })
    }
  })

  socket.on('export-full', async ({ contactId }: { contactId?: string }, ack) => {
    try {
      if (!contactId) throw new Error(t('Conversa inválida'))
      const messages = await exportHistory(contactId)
      ack?.({ ok: true, messages })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Falha ao exportar')) })
    }
  })

  socket.on('message-info', async ({ messageId }: { messageId?: string }, ack) => {
    try {
      if (!messageId) throw new Error(t('Mensagem inválida'))
      ack?.({ ok: true, ...(await messageInfo(messageId)) })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Falha ao abrir as informações')) })
    }
  })

  socket.on(
    'poll-vote',
    async ({ contactId, messageId, optionIds }: { contactId?: string; messageId?: string; optionIds?: number[] }, ack) => {
      try {
        if (!contactId || !messageId || !Array.isArray(optionIds)) throw new Error(t('Voto inválido'))
        ack?.({ ok: true, poll: await votePoll(contactId, messageId, optionIds.map(Number)) })
      } catch (error) {
        ack?.({ ok: false, error: errorText(error, t('Não deu para votar')) })
      }
    },
  )

  socket.on('report', async ({ contactId }: { contactId?: string }, ack) => {
    try {
      if (!contactId) throw new Error(t('Conversa inválida'))
      ack?.({ ok: true, message: await reportChat(contactId) })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Falha ao denunciar')) })
    }
  })

  socket.on('statuses', async (ack) => {
    try {
      ack?.({ ok: true, items: await listStatuses() })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Falha ao carregar status')), items: [] })
    }
  })

  socket.on(
    'post-status',
    async ({ text, file }: { text?: string; file?: CommandFile }, ack) => {
      try {
        ack?.({ ok: true, message: await postStatus(text || '', file) })
      } catch (error) {
        ack?.({ ok: false, error: errorText(error, t('Falha ao publicar')) })
      }
    },
  )

  socket.on('call', async ({ contactId, video }: { contactId?: string; video?: boolean }, ack) => {
    try {
      if (!contactId) throw new Error(t('Escolha a conversa'))
      const call = await startCall(contactId, Boolean(video))
      ack?.({ ok: true, ...call })
    } catch (error) {
      ack?.({ ok: false, error: errorText(error, t('Falha na chamada')) })
    }
  })

  socket.on(
    'group-action',
    async (
      payload: {
        contactId?: string
        action?: 'add' | 'remove' | 'promote' | 'demote' | 'leave' | 'subject' | 'description' | 'picture' | 'invite'
        participantId?: string
        text?: string
        file?: CommandFile
      },
      ack,
    ) => {
      try {
        if (!payload?.contactId || !payload.action) throw new Error(t('Ação inválida'))
        const message = await groupAction({
          contactId: payload.contactId,
          action: payload.action,
          participantId: payload.participantId,
          text: payload.text,
          file: payload.file,
        })
        ack?.({ ok: true, message })
      } catch (error) {
        ack?.({ ok: false, error: errorText(error, t('Falha no grupo')) })
      }
    },
  )
}

/** Sends every chat change (new message, ticks, typing...) to all connected browsers. */
export function forwardChatEvents(broadcast: (event: string, data?: unknown) => void) {
  chatEvents.on('state', (state) => broadcast('state', state))
  chatEvents.on('chats', (chats) => broadcast('chats', chats))
  chatEvents.on('photos', (rows) => broadcast('photos', rows))
  chatEvents.on('message', (message) => broadcast('message', message))
  chatEvents.on('messages-sync', () => broadcast('snapshot', snapshot()))
  chatEvents.on('blast:progress', (progress) => broadcast('blast:progress', progress))
  chatEvents.on('scheduled', (items) => broadcast('scheduled', items))
}
