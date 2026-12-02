import { useRef } from 'react'
import { formatClock, nameColorFor } from '../format'
import { t } from '../i18n'
import { captionOf } from '../messageText'
import { Pop } from '../Spider'
import type { ChatMessage, Contact, Participant } from '../types'
import { Avatar } from './Avatar'
import { MessageText } from './MessageText'
import { PollBubble } from './PollBubble'
import { Ticks } from './Ticks'
import { VoiceNote } from './VoiceNote'

const FETCH_LABELS: Record<string, string> = {
  audio: t('Baixar áudio'),
  video: t('Baixar vídeo'),
  document: t('Baixar documento'),
  sticker: t('Baixar figurinha'),
  image: t('Baixar foto'),
}

/** One message in the thread: text, media, poll, reactions, time and ticks. */
export function MessageBubble({
  message,
  isGroup,
  groupStart,
  avatar,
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
  /** The first bubble of a run from the same sender: more space above, and the name in groups. */
  groupStart: boolean
  /** The sender's photo or initials, shown beside the first bubble of their run (incoming only). */
  avatar?: Pick<Contact, 'initials' | 'color'> & { photo?: string }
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
  // A long press opens the menu on phones (iPhones don't send the right-click event Android does).
  const press = useRef<number | undefined>(undefined)
  const longPressed = useRef(false)
  const sticker = message.kind === 'sticker' && message.media
  const photo = message.kind === 'image' && message.media
  const audio = message.kind === 'audio' && message.media
  const video = message.kind === 'video' && message.media
  const caption = captionOf(message.text)
  const hasCaption = Boolean(caption) && message.kind !== 'document'
  const fresh = message.at >= openedAt
  const missingMedia = !message.media && Boolean(message.kind && FETCH_LABELS[message.kind])
  const rowClass = ['bubble-row', message.fromMe ? 'is-out' : 'is-in', groupStart && 'is-first', fresh && 'is-new', picked && 'is-picked', hit && 'is-hit']
  const showCaption = Boolean(caption) && message.kind !== 'document' && !message.poll
  // With text, the time sits at the end of the last line (it floats there, or drops below
  // when the line is full). Photos, audio and polls keep it on its own line.
  const meta = (
    <span className={`bubble-meta ${showCaption ? 'is-inline' : ''}`}>
      {formatClock(message.at)}
      {message.fromMe ? <Ticks status={message.status} draw={fresh} /> : null}
    </span>
  )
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
      onTouchStart={(event) => {
        const touch = event.touches[0]
        window.clearTimeout(press.current)
        longPressed.current = false
        if (touch && event.touches.length === 1) {
          press.current = window.setTimeout(() => {
            longPressed.current = true
            onMenu(touch.clientX, touch.clientY)
          }, 500)
        }
      }}
      onTouchMove={() => window.clearTimeout(press.current)}
      onTouchEnd={(event) => {
        window.clearTimeout(press.current)
        // The tap that ends a long press must not also click (it would close the menu at once).
        if (longPressed.current) event.preventDefault()
      }}
      onTouchCancel={() => window.clearTimeout(press.current)}
    >
      {message.fromMe ? null : (
        // Always there for incoming messages, so a run's bubbles line up; the picture only on the first.
        <span className="bubble-avatar" aria-hidden="true">
          {groupStart && avatar ? <Avatar contact={avatar} size={30} /> : null}
        </span>
      )}
      <div className={bubbleClass.filter(Boolean).join(' ')}>
        {message.viaBlast ? <em className="blast-tag">{t('via disparo')}</em> : null}
        {isGroup && groupStart && message.authorName && !message.fromMe ? (
          <button
            type="button"
            className="bubble-author"
            style={{ color: nameColorFor(message.authorId || message.authorName) }}
            onClick={() =>
              message.authorId && onOpenAuthor({ id: message.authorId, name: message.authorName || t('Contato'), phone: '' })
            }
          >
            {message.authorName}
          </button>
        ) : null}
        {message.quote ? <div className="bubble-quote">{message.quote.text || t('mensagem')}</div> : null}
        {message.starred ? <span className="star-mark">★</span> : null}
        {sticker || photo ? <img src={message.media} alt={sticker ? t('Figurinha') : caption || t('Foto')} /> : null}
        {audio ? <VoiceNote src={message.media || ''} duration={message.duration} /> : null}
        {video ? <video controls preload="metadata" src={message.media} /> : null}
        {message.kind === 'document' ? (
          <a className="doc-link" href={message.media || '#'} download={message.filename || message.text || t('documento')}>
            {message.filename || message.text || t('Documento')}
          </a>
        ) : null}
        {message.poll ? <PollBubble poll={message.poll} onVote={onVote} /> : null}
        {showCaption ? (
          <p>
            <MessageText text={caption} />
            {meta}
          </p>
        ) : null}
        {missingMedia ? (
          <button type="button" className="media-fetch" onClick={onFetchMedia}>
            {FETCH_LABELS[message.kind!]}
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
        {showCaption ? null : meta}
      </div>
    </div>
  )
}
