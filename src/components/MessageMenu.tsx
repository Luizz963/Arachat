import { t } from '../i18n'
import { downloadMessage, receiptNote, type Store } from '../messageActions'
import type { ChatMessage } from '../types'

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏']

/** The right-click menu on a message: quick reactions, reply, copy, select, star, download, info. */
export function MessageMenu({
  message,
  x,
  y,
  chatId,
  runCommand,
  fetchMedia,
  readMessageInfo,
  onReply,
  onSelect,
  onNote,
  onClose,
}: {
  message: ChatMessage
  x: number
  y: number
  chatId: string
  runCommand: Store['runCommand']
  fetchMedia: Store['fetchMedia']
  readMessageInfo: Store['readMessageInfo']
  onReply: (message: ChatMessage) => void
  onSelect: (message: ChatMessage) => void
  onNote: (note: string) => void
  onClose: () => void
}) {
  /** Every item closes the menu after doing its job. */
  const item = (label: string, run: () => void) => (
    <button
      type="button"
      onClick={() => {
        run()
        onClose()
      }}
    >
      {label}
    </button>
  )
  return (
    <>
      <button type="button" className="scrim" aria-label={t('Fechar menu')} onClick={onClose} />
      <div className="msg-menu" style={{ top: y, left: x }}>
        <div className="quick-reacts" role="group" aria-label={t('Reagir')}>
          {QUICK_REACTIONS.map((emoji, index) => (
            <button
              key={emoji}
              type="button"
              style={{ animationDelay: `${40 + index * 35}ms` }}
              onClick={() => {
                void runCommand({ type: 'react', contactIds: [chatId], text: emoji, messageIds: [message.id] })
                onClose()
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
        {item(t('Responder'), () => onReply(message))}
        {item(t('Copiar'), () => void navigator.clipboard.writeText(message.text || ''))}
        {item(t('Selecionar'), () => onSelect(message))}
        {item(message.starred ? t('Tirar estrela') : t('Estrela'), () =>
          void runCommand({ type: message.starred ? 'unstar' : 'star', contactIds: [chatId], messageIds: [message.id] }),
        )}
        {item(t('Baixar'), () => downloadMessage(message, fetchMedia))}
        {item(t('Info'), () => void receiptNote(message.id, readMessageInfo).then(onNote))}
      </div>
    </>
  )
}
