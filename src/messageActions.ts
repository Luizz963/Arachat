// Small actions on one message, shared by the selection bar and the right-click menu.
import type { useStore } from './store'
import type { ChatMessage } from './types'
import { t } from './i18n'

export type Store = ReturnType<typeof useStore>

/** Downloads a message's file, or asks the server for it when the browser doesn't have it yet. */
export function downloadMessage(message: ChatMessage, fetchMedia: Store['fetchMedia']) {
  if (!message.media) {
    void fetchMedia(message.contactId, message.id)
    return
  }
  const link = document.createElement('a')
  link.href = message.media
  link.download = message.filename || t('arquivo')
  link.click()
}

/** "Lida: Ana · Entregue: Bruno", for the Info button. */
export async function receiptNote(messageId: string, readMessageInfo: Store['readMessageInfo']) {
  try {
    const info = await readMessageInfo(messageId)
    return t('Lida: {read} · Entregue: {delivered}', {
      read: info.read.join(', ') || t('ninguém'),
      delivered: info.delivered.join(', ') || t('ninguém'),
    })
  } catch (error) {
    return error instanceof Error ? error.message : t('Sem informações')
  }
}

export function replyPreview(message: ChatMessage) {
  return (message.text || message.kind || t('mensagem')).slice(0, 80)
}
