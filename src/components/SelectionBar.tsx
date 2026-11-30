import { downloadMessage, receiptNote, type Store } from '../messageActions'
import type { ChatMessage, CommandAction, Contact } from '../types'

const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏']

/** The bar shown while picking messages: react, copy, star, pin, forward, delete... */
export function SelectionBar({
  chatId,
  thread,
  pickedIds,
  contacts,
  runCommand,
  fetchMedia,
  readMessageInfo,
  onReply,
  onNote,
  onDone,
}: {
  chatId: string
  thread: ChatMessage[]
  pickedIds: string[]
  contacts: Contact[]
  runCommand: Store['runCommand']
  fetchMedia: Store['fetchMedia']
  readMessageInfo: Store['readMessageInfo']
  onReply: (message: ChatMessage) => void
  /** Shows a short note under the thread (message info). */
  onNote: (note: string) => void
  /** Leaves selection mode. */
  onDone: () => void
}) {
  const first = thread.find((item) => item.id === pickedIds[0])

  /** Runs an action on the picked messages, then leaves selection mode. */
  function act(type: CommandAction, text?: string, contactId = chatId) {
    void runCommand({ type, contactIds: [contactId], text, messageIds: pickedIds })
    onDone()
  }

  return (
    <div className="select-bar">
      <span>{pickedIds.length} selecionada(s)</span>
      <button
        type="button"
        onClick={() => {
          const message = first ?? thread.at(-1)
          if (message) onReply(message)
          onDone()
        }}
      >
        Responder
      </button>
      {REACTIONS.map((emoji) => (
        <button key={emoji} type="button" onClick={() => act('react', emoji)}>
          {emoji}
        </button>
      ))}
      <button
        type="button"
        onClick={() => {
          const text = thread.filter((item) => pickedIds.includes(item.id)).map((item) => item.text || item.kind || '').join('\n')
          void navigator.clipboard.writeText(text)
        }}
      >
        Copiar
      </button>
      <button type="button" onClick={() => first && downloadMessage(first, fetchMedia)}>
        Baixar
      </button>
      <button type="button" onClick={() => act('unstar')}>
        Tirar estrela
      </button>
      <button type="button" onClick={() => act('unpinmsg')}>
        Desafixar
      </button>
      <button type="button" onClick={() => first && void receiptNote(first.id, readMessageInfo).then(onNote)}>
        Info
      </button>
      <button
        type="button"
        onClick={() => {
          const name = window.prompt('Encaminhar para quem?')?.trim().toLowerCase()
          const found = name ? contacts.find((contact) => contact.name.toLowerCase().includes(name)) : undefined
          if (found) act('forward', undefined, found.id)
          else onDone()
        }}
      >
        Encaminhar
      </button>
      <button type="button" onClick={() => act('star')}>
        Estrela
      </button>
      <button
        type="button"
        onClick={() => {
          const text = window.prompt('Novo texto da mensagem')?.trim()
          if (text) act('edit', text)
          else onDone()
        }}
      >
        Editar
      </button>
      <button type="button" onClick={() => act('pinmsg')}>
        Fixar
      </button>
      <button type="button" onClick={() => act('delete', 'me')}>
        Para mim
      </button>
      <button type="button" onClick={() => act('delete', 'everyone')}>
        Para todos
      </button>
      <button type="button" onClick={onDone}>
        Cancelar
      </button>
    </div>
  )
}
