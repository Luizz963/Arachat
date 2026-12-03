// Smart replies written by the AI: three short answers to the last messages of a chat.
// The app's own suggestions (src/replies.ts) need no AI; these are asked for with the ✨ button.
// No Node-only code: the online demo runs this with the visitor's own key.
import type { CallModel } from './agent-loop.ts'
import { listChats, listMessages } from './chats.ts'
import { serverLanguage } from './i18n.ts'

const MAX_REPLY = 80

/** Reads the model's answer: a JSON list, or one reply per line if it ignored the format. */
export function readReplies(text: string): string[] {
  const clean = (items: unknown[]) =>
    [...new Set(items.map((item) => String(item ?? '').replace(/^["'“\s-•\d.)]+|["'”\s]+$/g, '').trim()).filter((item) => item && item.length <= MAX_REPLY))].slice(0, 3)
  const json = /\[[\s\S]*\]/.exec(text)?.[0]
  if (json) {
    try {
      const parsed = JSON.parse(json) as unknown
      if (Array.isArray(parsed)) return clean(parsed)
    } catch {
      // Not JSON after all: read the lines below.
    }
  }
  return clean(text.split('\n'))
}

/** Three short replies the user could send next in this chat. */
export async function aiReplies(contactId: string, callModel: CallModel): Promise<string[]> {
  const chat = listChats().find((item) => item.id === contactId)
  if (!chat) throw new Error('Unknown chat')
  const lines = listMessages(contactId)
    .filter((message) => message.text.trim())
    .slice(-10)
    .map((message) => `${message.fromMe ? 'Me' : message.authorName || chat.name}: ${message.text.replace(/\s+/g, ' ').slice(0, 300)}`)
  if (!lines.length) return []
  const english = serverLanguage() === 'en'
  const reply = await callModel(
    [
      {
        role: 'system',
        content: [
          'You suggest replies in a messaging app. Write 3 short replies "Me" could send next in this chat.',
          'Each one at most 8 words, natural like a real chat message, in the same language and tone as the chat.',
          'Make them different: for example one that agrees, one that declines or postpones, one that asks something.',
          `If the chat has no clear language, use ${english ? 'English' : 'Brazilian Portuguese'}.`,
          'Answer ONLY with a JSON array of 3 strings, nothing else.',
        ].join('\n'),
      },
      { role: 'user', content: `Chat with ${chat.name}${chat.isGroup ? ' (group)' : ''}:\n${lines.join('\n')}` },
    ],
    [],
  )
  return readReplies(reply.text)
}
