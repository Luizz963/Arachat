import { useState } from 'react'
import { t } from '../i18n'
import type { Poll } from '../types'

type Props = {
  poll: Poll
  /** Sends the full set of options you now have picked ([] removes your vote). */
  onVote: (optionIds: number[]) => Promise<void>
}

/** What the poll looks like right after you pick `optionIds`, before the server confirms. */
function withMyVote(poll: Poll, optionIds: number[]): Poll {
  const hadVote = poll.options.some((option) => option.mine)
  const hasVote = optionIds.length > 0
  return {
    ...poll,
    voters: poll.voters + (hasVote && !hadVote ? 1 : 0) - (!hasVote && hadVote ? 1 : 0),
    options: poll.options.map((option) => {
      const mine = optionIds.includes(option.id)
      if (mine === option.mine) return option
      return {
        ...option,
        mine,
        votes: option.votes + (mine ? 1 : -1),
        voters: mine ? [...option.voters, t('Você')] : option.voters.filter((name) => name !== t('Você')),
      }
    }),
  }
}

export function PollBubble({ poll, onVote }: Props) {
  // Optimistic copy while a vote is on its way; cleared once the real poll comes back.
  const [pending, setPending] = useState<Poll | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showVotes, setShowVotes] = useState(false)
  const shown = pending ?? poll
  const top = Math.max(1, ...shown.options.map((option) => option.votes))

  async function pick(optionId: number) {
    if (busy) return
    const current = shown.options.filter((option) => option.mine).map((option) => option.id)
    const next = shown.multi
      ? current.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId]
      : current.includes(optionId)
        ? [] // tapping your own choice again removes the vote
        : [optionId]
    setPending(withMyVote(shown, next))
    setBusy(true)
    setError('')
    try {
      await onVote(next)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Não deu para votar'))
    } finally {
      setPending(null)
      setBusy(false)
    }
  }

  return (
    <div className={`poll ${busy ? 'is-busy' : ''}`}>
      <strong className="poll-title">{shown.name || t('Enquete')}</strong>
      <span className="poll-hint">
        <span className="poll-hint-icon" aria-hidden="true">
          {shown.multi ? '☑' : '◉'}
        </span>
        {shown.multi ? t('Selecione uma ou mais opções') : t('Selecione uma opção')}
      </span>
      <div className="poll-options" role={shown.multi ? 'group' : 'radiogroup'} aria-label={shown.name}>
        {shown.options.map((option) => (
          <button
            key={option.id}
            type="button"
            className={`poll-option ${option.mine ? 'is-mine' : ''}`}
            role={shown.multi ? 'checkbox' : 'radio'}
            aria-checked={option.mine}
            disabled={busy}
            onClick={(event) => {
              event.stopPropagation()
              void pick(option.id)
            }}
          >
            <span className={`poll-mark ${shown.multi ? 'is-square' : 'is-round'}`} aria-hidden="true">
              {option.mine ? '✓' : ''}
            </span>
            <span className="poll-body">
              <span className="poll-line">
                <span className="poll-name">{option.name}</span>
                <span className="poll-count">{option.votes}</span>
              </span>
              <span className="poll-bar">
                <span style={{ width: `${(option.votes / top) * 100}%` }} />
              </span>
            </span>
          </button>
        ))}
      </div>
      {error ? <em className="poll-error">{error}</em> : null}
      <button
        type="button"
        className="poll-votes-toggle"
        disabled={!shown.voters}
        onClick={(event) => {
          event.stopPropagation()
          setShowVotes((open) => !open)
        }}
      >
        {!shown.voters ? t('Nenhum voto ainda') : showVotes ? t('Ocultar votos') : t('Ver votos')}
      </button>
      {showVotes && shown.voters ? (
        <div className="poll-details">
          {shown.options.map((option) => (
            <div key={option.id} className="poll-detail">
              <div className="poll-detail-head">
                <span>{option.name}</span>
                <span>
                  {option.votes === 1 ? t('{count} voto', { count: option.votes }) : t('{count} votos', { count: option.votes })}
                </span>
              </div>
              {option.voters.length ? (
                <ul>
                  {option.voters.map((name, index) => (
                    <li key={`${name}-${index}`}>{name}</li>
                  ))}
                </ul>
              ) : (
                <span className="poll-detail-empty">{t('Ninguém')}</span>
              )}
            </div>
          ))}
          <span className="poll-detail-total">
            {shown.voters === 1 ? t('{count} pessoa votou', { count: shown.voters }) : t('{count} pessoas votaram', { count: shown.voters })}
          </span>
        </div>
      ) : null}
    </div>
  )
}
