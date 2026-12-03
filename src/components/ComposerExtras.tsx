// What sits above the message box besides the reply bar: smart replies, the "schedule" menu and
// the messages already scheduled for this chat.
import { useEffect, useMemo, useState } from 'react'
import { DEMO, request } from '../api'
import { language, t } from '../i18n'
import { ClockIcon, CloseIcon, SparkleIcon } from '../icons'
import { smartReplies } from '../replies'
import type { ChatMessage, ScheduledMessage } from '../types'
import { describeWhen, MAX_AHEAD } from '../../server/when.ts'

/** Three replies to what they just said. A click puts the text in the box; it isn't sent yet. */
export function SmartReplies({
  chatId,
  thread,
  aiReady,
  onPick,
}: {
  chatId: string
  thread: ChatMessage[]
  aiReady: boolean
  onPick: (text: string) => void
}) {
  const last = thread.at(-1)
  const rules = useMemo(() => smartReplies(thread), [thread])
  const [ai, setAi] = useState<{ forId: string; replies: string[] } | null>(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')

  // New message, new suggestions.
  useEffect(() => {
    setAi(null)
    setError('')
  }, [last?.id])

  if (!last || !rules.length) return null
  const fromAi = ai?.forId === last.id && ai.replies.length ? ai.replies : null
  const shown = fromAi ?? rules

  async function askAi() {
    if (!last) return
    setAsking(true)
    setError('')
    const res = await request<{ replies?: string[] }>('suggest-replies', { contactId: chatId }, 60_000)
    setAsking(false)
    if (res.ok && res.replies?.length) setAi({ forId: last.id, replies: res.replies })
    else setError(res.error || t('A IA não sugeriu nada agora.'))
  }

  return (
    <div className="smart-replies" role="group" aria-label={t('Respostas sugeridas')}>
      {shown.map((reply) => (
        <button key={reply} type="button" className={fromAi ? 'is-ai' : ''} onClick={() => onPick(reply)}>
          {reply}
        </button>
      ))}
      {aiReady && !fromAi ? (
        <button type="button" className="smart-ai" onClick={() => void askAi()} disabled={asking} title={t('Sugestões da IA para esta conversa')}>
          <SparkleIcon size={14} />
          {asking ? t('Pensando...') : t('IA')}
        </button>
      ) : null}
      {error ? <span className="smart-error">{error}</span> : null}
    </div>
  )
}

const HOUR = 3_600_000

/** Quick times: in 1 hour, tonight at 20:00 (while it's still ahead), tomorrow at 08:00. */
function quickTimes(now = new Date()) {
  const inHour = new Date(now.getTime() + HOUR)
  inHour.setSeconds(0, 0)
  const tonight = new Date(now)
  tonight.setHours(20, 0, 0, 0)
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  tomorrow.setHours(8, 0, 0, 0)
  return [
    { label: t('Daqui a 1 hora'), at: inHour.getTime() },
    ...(tonight.getTime() - now.getTime() > HOUR ? [{ label: describeWhen(tonight.getTime(), language(), now), at: tonight.getTime() }] : []),
    { label: describeWhen(tomorrow.getTime(), language(), now), at: tomorrow.getTime() },
  ]
}

/** "2026-12-04T08:00", what <input type="datetime-local"> uses, in local time. */
function inputValue(at: number) {
  const date = new Date(at)
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`
}

/** The clock menu next to the text: pick when this message goes out. */
export function SchedulePicker({ onPick, onClose }: { onPick: (at: number) => void; onClose: () => void }) {
  const now = Date.now()
  const [custom, setCustom] = useState(() => inputValue(now + HOUR))
  const customAt = new Date(custom).getTime()
  const customOk = Number.isFinite(customAt) && customAt > now && customAt - now <= MAX_AHEAD
  return (
    <div className="schedule-pop" role="dialog" aria-label={t('Agendar mensagem')}>
      <div className="schedule-head">
        <strong>{t('Enviar mais tarde')}</strong>
        <button type="button" className="icon-btn" aria-label={t('Fechar')} onClick={onClose}>
          <CloseIcon size={14} />
        </button>
      </div>
      {quickTimes().map((option) => (
        <button key={option.at} type="button" className="schedule-option" onClick={() => onPick(option.at)}>
          <ClockIcon size={16} />
          {option.label}
        </button>
      ))}
      <label className="schedule-custom">
        <span>{t('Outro horário')}</span>
        <input type="datetime-local" value={custom} min={inputValue(now)} max={inputValue(now + MAX_AHEAD)} onChange={(event) => setCustom(event.target.value)} />
      </label>
      <button type="button" className="confirm-ok schedule-go" disabled={!customOk} onClick={() => onPick(customAt)}>
        {customOk ? t('Agendar para {when}', { when: describeWhen(customAt, language()) }) : t('Escolha um horário no futuro')}
      </button>
      {DEMO ? <p className="schedule-note">{t('Na demonstração, a mensagem só sai se esta aba continuar aberta.')}</p> : null}
    </div>
  )
}

/** The messages scheduled for this chat, each with a way to cancel it. */
export function ScheduledList({ items, onCancel }: { items: ScheduledMessage[]; onCancel: (id: string) => void }) {
  if (!items.length) return null
  return (
    <ul className="scheduled-list" aria-label={t('Mensagens agendadas')}>
      {items.map((item) => (
        <li key={item.id}>
          <ClockIcon size={15} />
          <span className="scheduled-when">{describeWhen(item.at, language())}</span>
          <span className="scheduled-text">{item.text}</span>
          <button type="button" className="icon-btn" aria-label={t('Cancelar a mensagem agendada')} title={t('Cancelar a mensagem agendada')} onClick={() => onCancel(item.id)}>
            <CloseIcon size={13} />
          </button>
        </li>
      ))}
    </ul>
  )
}
