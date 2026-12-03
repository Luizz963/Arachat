// The Assistant's rule for scheduled messages, used when there's no AI (with an AI, the agent's
// schedule_message tool does it). It needs a scheduling word, so "diz pro Bruno que o jogo é
// sábado às 10" stays a message sent now: "agenda bom dia pra Ana amanhã às 8h".
import { fold } from './commands'
import { parseRequest } from './commands-en'
import { t } from './i18n'
import type { Contact } from './types'
import { findWhen, withoutWhen } from '../server/when.ts'

const VERB = /^\s*(?:por favor,?\s*|please,?\s*)?(agenda|agende|agendar|programa|programe|programar|schedule)\b\s*(?:(?:uma|a)\s+)?(?:(?:mensagem|msg|message)\s+(?:de\s+|of\s+)?)?/i

export type ScheduleRequest = { contactIds: string[]; text: string; at: number } | { error: string }

/** Null when the request isn't about scheduling. */
export function parseSchedule(input: string, contacts: Contact[], now = new Date()): ScheduleRequest | null {
  const verb = VERB.exec(fold(input))
  if (!verb) return null
  const found = findWhen(input, now)
  if (!found) return { error: t('Diga quando, tipo: agenda bom dia pra Ana amanhã às 8h') }
  // "agenda X pra Ana amanhã às 8h" is read as "manda X pra Ana", once the time is out.
  const rest = withoutWhen(input, found).slice(verb[0].length).trim()
  const english = verb[1] === 'schedule'
  const parsed = rest ? parseRequest(`${english ? 'send' : 'manda'} ${rest}`, contacts) : null
  const text = (parsed?.detail ?? '').trim().replace(/^[“"']+|[”"']+$/g, '').trim()
  if (!parsed || parsed.type !== 'text' || !parsed.contactIds.length || !text) {
    return { error: t('Não entendi o que agendar. Tente: agenda bom dia pra Ana amanhã às 8h') }
  }
  return { contactIds: parsed.contactIds, text, at: found.at }
}
