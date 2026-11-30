import { formatClock } from '../format'
import { captionOf } from '../messageText'
import { Pop } from '../Spider'
import type { ChatMessage, Participant } from '../types'
import { MessageText } from './MessageText'
import { PollBubble } from './PollBubble'
import { Ticks } from './Ticks'
import { VoiceNote } from './VoiceNote'

const FETCH_LABELS: Record<string, string> = {
  audio: 'áudio',
  video: 'vídeo',
  document: 'documento',
  sticker: 'figurinha',
  image: 'foto',
}

/** One message in the thread: text, media, poll, reactions, time and ticks. */
export function MessageBubble({
  message,
  isGroup,
  openedAt,
  picked,
  hit,
  onClick,
  onMenu,
  onOpenAuthor,
  onVote,
  onFetchMedia,
}: {
  message: ChatMessage
  isGroup: boolean
  /** When the chat was opened: messages newer than this slide in. */
  openedAt: number
  picked: boolean
  /** The current match of the search inside the chat. */
  hit: boolean
  onClick: () => void
  onMenu: (x: number, y: number) => void
  onOpenAuthor: (person: Pick<Participant, 'id' | 'name' | 'phone'>) => void
  onVote: (optionIds: number[]) => Promise<void>
  onFetchMedia: () => void
}) {
  const sticker = message.kind === 'sticker' && message.media
  const photo = message.kind === 'image' && message.media
  const audio = message.kind === 'audio' && message.media
  const video = message.kind === 'video' && message.media
  const caption = captionOf(message.text)
  const hasCaption = Boolean(caption) && message.kind !== 'document'
  const fresh = message.at >= openedAt
  const missingMedia = !message.media && Boolean(message.kind && FETCH_LABELS[message.kind])
  const rowClass = ['bubble-row', message.fromMe ? 'is-out' : 'is-in', fresh && 'is-new', picked && 'is-picked', hit && 'is-hit']
  const bubbleClass = [
    'bubble',
    message.fromMe ? 'out' : 'in',
    sticker && 'is-sticker',
    (photo || video) && 'is-media',
    hasCaption && 'has-caption',
    audio && 'is-audio',
    message.kind === 'document' && 'is-doc',
    message.poll && 'is-poll',
  ]
  return (
    <div
      id={`msg-${message.id}`}
      className={rowClass.filter(Boolean).join(' ')}
      onClick={onClick}
      onContextMenu={(event) => {
        event.preventDefault()
        onMenu(event.clientX, event.clientY)
      }}
    >
      <div className={bubbleClass.filter(Boolean).join(' ')}>
        {message.viaBlast ? <em className="blast-tag">via disparo</em> : null}
        {isGroup && message.authorName && !message.fromMe ? (
          <button
            type="button"
            className="bubble-author"
            onClick={() =>
              message.authorId && onOpenAuthor({ id: message.authorId, name: message.authorName || 'Contato', phone: '' })
            }
          >
            {message.authorName}
          </button>
        ) : null}
        {message.quote ? <div className="bubble-quote">{message.quote.text || 'mensagem'}</div> : null}
        {message.starred ? <span className="star-mark">★</span> : null}
        {sticker || photo ? <img src={message.media} alt={sticker ? 'Figurinha' : caption || 'Foto'} /> : null}
        {audio ? <VoiceNote src={message.media || ''} duration={message.duration} /> : null}
        {video ? <video controls preload="metadata" src={message.media} /> : null}
        {message.kind === 'document' ? (
          <a className="doc-link" href={message.media || '#'} download={message.filename || message.text || 'documento'}>
            {message.filename || message.text || 'Documento'}
          </a>
        ) : null}
        {message.poll ? <PollBubble poll={message.poll} onVote={onVote} /> : null}
        {caption && message.kind !== 'document' && !message.poll ? (
          <p>
            <MessageText text={caption} />
          </p>
        ) : null}
        {missingMedia ? (
          <button type="button" className="media-fetch" onClick={onFetchMedia}>
            Baixar {FETCH_LABELS[message.kind!]}
          </button>
        ) : null}
        {message.reactions?.length ? (
          <div className="reactions">
            {message.reactions.map((reaction) => (
              <Pop key={`${reaction.emoji}-${reaction.author || ''}`} animate={Date.now() - openedAt > 800}>
                {reaction.emoji}
              </Pop>
            ))}
          </div>
        ) : null}
        <span className="bubble-meta">
          {formatClock(message.at)}
          {message.fromMe ? <Ticks status={message.status} draw={fresh} /> : null}
        </span>
      </div>
    </div>
  )
}
