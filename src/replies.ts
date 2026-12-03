// Smart replies without AI: three short answers to what the other side just said.
// They only fill the message box; nothing is sent until you send it. With an AI set up, the ✨
// button asks the model for replies that fit the conversation better (server/replies.ts).
import { fold } from './commands'
import { t } from './i18n'
import type { ChatMessage } from './types'

type Rule = { test: RegExp; replies: () => string[] }

// The first rule that matches wins, so the more specific ones come first.
const RULES: Rule[] = [
  { test: /\b(me liga|liga pra mim|liga aqui|call me|give me a call)\b/, replies: () => [t('Te ligo já já'), t('Agora não posso, te ligo depois'), t('Aconteceu alguma coisa?')] },
  { test: /\b(pix|paguei|pagamento|transferi|paid|payment|transfer)/, replies: () => [t('Recebi, valeu!'), t('Vou conferir aqui'), t('Ainda não caiu')] },
  { test: /\b(bora|vamos|vamo|topa|partiu|let'?s|wanna|want to|are you in)\b.*\?|\?.*\b(bora|topa)\b/, replies: () => [t('Bora!'), t('Não vou conseguir 😕'), t('Que horas?')] },
  { test: /\b(que horas|qual horario|quando|what time|when)\b.*\?/, replies: () => [t('Pode ser às 19h?'), t('Amanhã fica bom?'), t('Te confirmo mais tarde')] },
  { test: /\b(tudo bem|tudo bom|como vai|como voce ta|how are you|how's it going)\b/, replies: () => [t('Tudo ótimo, e você?'), t('Tudo certo por aqui!'), t('Na correria, e você?')] },
  { test: /\b(obrigad|valeu|brigad|thanks|thank you|thx)/, replies: () => [t('De nada! 😊'), t('Imagina!'), t('Precisando, é só falar')] },
  { test: /\b(me manda|manda pra mim|envia|send me|can you send)\b/, replies: () => [t('Mando hoje ainda'), t('Já te envio'), t('Consigo amanhã, pode ser?')] },
  { test: /\b(bom dia|good morning)\b/, replies: () => [t('Bom dia! ☀️'), t('Bom dia, tudo bem?'), '👋'] },
  { test: /\b(boa noite|good night|good evening)\b/, replies: () => [t('Boa noite!'), t('Boa noite, até amanhã'), '😴'] },
  { test: /\b(boa tarde|good afternoon)\b/, replies: () => [t('Boa tarde!'), t('Boa tarde, tudo bem?'), '👋'] },
  { test: /^(oi|ola|opa|e ai|eai|fala|hi|hello|hey)\b/, replies: () => [t('Oi! Tudo bem?'), t('Opa, fala!'), '👋'] },
  { test: /(kk|haha|rsrs|lol|😂|🤣)/, replies: () => ['😂😂', t('Kkkkk demais'), t('Né?!')] },
  { test: /\?/, replies: () => [t('Sim!'), t('Acho que não'), t('Deixa eu ver e te falo')] },
]

/**
 * Three replies to the other side's last message, or none when the last message is mine (there's
 * nothing to answer) or has no text.
 */
export function smartReplies(messages: ChatMessage[]): string[] {
  const last = messages.at(-1)
  if (!last || last.fromMe || !last.text.trim()) return []
  const said = fold(last.text)
  const rule = RULES.find((item) => item.test.test(said))
  return rule ? rule.replies() : ['👍', t('Beleza!'), t('Depois te respondo')]
}
