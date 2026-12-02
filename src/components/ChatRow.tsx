import { formatTime } from '../format'
import { MutedIcon, PinIcon } from '../icons'
import { previewOf } from '../messageText'
import type { ChatMessage, Contact } from '../types'
import { Avatar } from './Avatar'
import { Ticks } from './Ticks'

/** One chat in the chat list: photo, name, time, last message, and pinned / muted / unread marks. */
export function ChatRow({
  contact,
  photo,
  last,
  selected,
  onOpen,
}: {
  contact: Contact
  photo?: string
  last?: ChatMessage
  selected: boolean
  onOpen: () => void
}) {
  const unread = contact.unread ?? 0
  const author = last?.authorName && !last.fromMe ? `${last.authorName.split(' ')[0]}: ` : ''
  return (
    <button
      type="button"
      className={`chat-row ${selected ? 'is-selected' : ''} ${unread > 0 ? 'is-unread' : ''}`}
      aria-current={selected ? 'true' : undefined}
      onClick={onOpen}
    >
      <Avatar contact={{ ...contact, photo }} size={48} />
      <span className="chat-row-body">
        <span className="chat-row-top">
          <span className="chat-row-name">{contact.name}</span>
          <span className="chat-row-time">{last ? formatTime(last.at) : ''}</span>
        </span>
        <span className="chat-row-preview">
          {contact.typing ? (
            <span className="is-typing">{contact.typing}</span>
          ) : (
            <span>
              {last?.fromMe ? <Ticks status={last.status} /> : null}
              {author ? <b>{author}</b> : null}
              {last ? previewOf(last.text, last.kind) : contact.phone || 'Toque para conversar'}
            </span>
          )}
          <span className="chat-row-marks">
            {contact.muted ? (
              <span className="chat-row-mark" role="img" aria-label="Silenciada" title="Silenciada">
                <MutedIcon size={15} />
              </span>
            ) : null}
            {contact.pinned ? (
              <span className="chat-row-mark" role="img" aria-label="Fixada" title="Fixada">
                <PinIcon size={15} />
              </span>
            ) : null}
            {unread > 0 ? <b className="unread-badge" aria-label={`${unread} não lidas`}>{unread}</b> : null}
          </span>
        </span>
      </span>
    </button>
  )
}
