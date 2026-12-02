import type { ChatMessage } from '../types'
import { t } from '../i18n'

const LABELS: Record<ChatMessage['status'], string> = {
  pending: t('Enviando'),
  sent: t('Enviada'),
  delivered: t('Entregue'),
  read: t('Lida'),
}

/**
 * The status of a message I sent: a clock while sending, then ✓ sent, ✓✓ delivered and ✓✓ in
 * blue when read. With `draw`, each new check is drawn as it appears.
 */
export function Ticks({ status = 'sent', draw = false }: { status?: ChatMessage['status']; draw?: boolean }) {
  const className = `ticks ${status === 'read' ? 'is-read' : ''} ${draw ? 'is-drawn' : ''}`
  if (status === 'pending') {
    return (
      <span className="ticks is-pending" role="img" aria-label={LABELS.pending}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true">
          <circle cx="6" cy="6" r="4.9" />
          <path className="clock-hand" d="M6 6V3.1" />
          <path d="M6 6 7.9 7.2" />
        </svg>
      </span>
    )
  }
  const one = status === 'sent'
  return (
    <span className={className} role="img" aria-label={LABELS[status]}>
      <svg key={one ? 'one' : 'two'} width="16" height="11" viewBox="0 0 16 11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path pathLength={1} d="M1.5 6 4.2 8.7 9.8 2.3" />
        {one ? null : <path pathLength={1} d="M7.2 8.7 12.8 2.3" />}
      </svg>
    </span>
  )
}
