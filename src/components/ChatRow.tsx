import { formatTime } from '../format'
import { previewOf } from '../messageText'
import type { ChatMessage, Contact } from '../types'
import { Avatar } from './Avatar'
import { Ticks } from './Ticks'

/** One chat in the chat list: photo, name, time, last message and unread count. */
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
  return (
    <button type="button" className={`chat-row ${selected ? 'is-selected' : ''}`} onClick={onOpen}>
      <Avatar contact={{ ...contact, photo }} size={36} />
      <div className="chat-row-body">
        <div className="chat-row-top">
          <span className="chat-row-name">
            {contact.pinned ? <em className="row-flag">fixada</em> : null}
            {contact.muted ? <em className="row-flag">silenciada</em> : null}
            {contact.name}
          </span>
          <span className={`chat-row-time ${unread > 0 ? 'is-unread' : ''}`}>{last ? formatTime(last.at) : ''}</span>
        </div>
        <div className="chat-row-preview">
          {last?.fromMe ? <Ticks status={last.status} /> : null}
          <span>
            {last?.authorName && !last.fromMe ? `${last.authorName.split(' ')[0]}: ` : ''}
            {contact.typing || (last ? previewOf(last.text, last.kind) : contact.phone || 'Toque para conversar')}
          </span>
          {unread > 0 ? <b className="unread-badge">{unread}</b> : null}
        </div>
      </div>
    </button>
  )
}
