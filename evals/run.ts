// Runs the Assistant's test set (evals/cases.ts) through the app's rules and through the AI
// agent, scores both, and writes evals/results.md and evals/results.json.
//
//   npm run eval                       everything (the AI part needs an AI set up in the app)
//   npm run eval -- --rules            only the rules (no AI, no internet, a few seconds)
//   npm run eval -- --lang en          only one language
//   npm run eval -- --only pt-03,en-10 only some cases
//   npm run eval -- --rpm 10           at most 10 model calls per minute (default 12, for free tiers)
//   npm run eval -- --keep-ai          score the rules again, reusing the AI's answers from results.json
//                                      (cases where the AI had an error run again)
//
// The AI part calls the real model, so it is not part of `npm test`: results change a little
// from run to run, and every run uses the model's quota.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connectModel } from '../server/agent.ts'
import { runAgent, type CallModel } from '../server/agent-loop.ts'
import { listChats, listMessages, setChatLanguage, startChats, stopChats } from '../server/chats.ts'
import { setLanguageForTests } from '../src/i18n.ts'
import type { ChatMessage, Contact } from '../src/types.ts'
import { CASES, CATEGORIES, type Category, type EvalCase } from './cases.ts'
import { runRules } from './rules.ts'
import { score, type Outcome, type Verdict } from './score.ts'

const args = process.argv.slice(2)
const flag = (name: string) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : undefined
}
const rulesOnly = args.includes('--rules')
const keepAi = args.includes('--keep-ai')
const only = flag('only')?.split(',').map((id) => id.trim())
const langs = (flag('lang') ? [flag('lang')] : ['pt', 'en']) as ('pt' | 'en')[]
const rpm = Number(flag('rpm') || 12)

const cases = CASES.filter((item) => langs.includes(item.lang) && (!only || only.includes(item.id)))

type AiRun = Verdict & { outcome: Outcome; ms: number; calls: number; tokens: number; steps: string[]; error?: string }
type Row = { test: EvalCase; rules?: Verdict & { outcome: Outcome }; ai?: AiRun }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Free tiers limit calls per minute: space them out, and wait and retry when the limit is hit anyway. */
function paced(call: CallModel, perMinute: number) {
  let last = 0
  // `waited`: time spent on purpose between calls, left out of the request's time.
  const stats = { calls: 0, tokens: 0, waited: 0 }
  const pause = async (ms: number) => {
    stats.waited += ms
    await sleep(ms)
  }
  const wrapped: CallModel = async (messages, tools) => {
    for (let attempt = 0; ; attempt++) {
      const wait = last + 60_000 / perMinute - Date.now()
      if (wait > 0) await pause(wait)
      last = Date.now()
      try {
        const reply = await call(messages, tools)
        stats.calls++
        stats.tokens += (reply.usage?.input ?? 0) + (reply.usage?.output ?? 0)
        return reply
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (attempt >= 3 || !/cheio|busy|full|429|503|quota|limit|demorou|took too long/i.test(message)) throw error
        process.stdout.write(` (limit, waiting ${20 * (attempt + 1)}s)`)
        await pause(20_000 * (attempt + 1))
      }
    }
  }
  return { call: wrapped, stats }
}

function world() {
  const contacts = listChats() as unknown as Contact[]
  const messagesByContact: Record<string, ChatMessage[]> = {}
  for (const contact of contacts) messagesByContact[contact.id] = listMessages(contact.id) as unknown as ChatMessage[]
  return { contacts, messagesByContact }
}

const rows: Row[] = []
// --keep-ai: the AI's last answers, scored again with today's cases and scoring.
const previous = keepAi
  ? (JSON.parse(readFileSync(join(import.meta.dirname, 'results.json'), 'utf8')) as { model: string; rows: { id: string; ai?: AiRun }[] })
  : null
const model = rulesOnly ? null : await connectModel({ fallback: false })
if (!rulesOnly && !model) {
  console.log('No AI set up: running the rules only. Set one up in the app (AI button in the Assistant) to score the AI too.')
}
const modelName = previous?.model ?? model?.model ?? ''

await startChats()
// No surprise messages while the test runs: the same chats for every request.
await stopChats()

for (const lang of langs) {
  setChatLanguage(lang)
  await stopChats()
  setLanguageForTests(lang)
  for (const test of cases.filter((item) => item.lang === lang)) {
    const row: Row = { test }
    process.stdout.write(`${test.id} ${test.request.slice(0, 60).padEnd(60)} `)
    if (!test.aiOnly) {
      const outcome = runRules(test.request, { ...world(), activeId: test.active })
      row.rules = { ...score(test, outcome), outcome }
      process.stdout.write(`rules ${row.rules.pass ? 'ok  ' : 'FAIL'}`)
    } else {
      process.stdout.write('rules  -  ')
    }
    const before = previous?.rows.find((item) => item.id === test.id)?.ai
    if (before && !before.error) {
      row.ai = { ...before, ...score(test, before.outcome) }
      process.stdout.write(`  AI ${row.ai.pass ? 'ok  ' : 'FAIL'} (kept)`)
    } else if (model) {
      const { call, stats } = paced(model.call, rpm)
      const started = Date.now()
      try {
        const result = await runAgent({ text: test.request, activeId: test.active ?? null }, call)
        const outcome: Outcome = {
          changes: result.actions.map((item) => ({ action: item.action, chats: item.contactIds, text: item.text })),
          answer: result.answer,
        }
        row.ai = { ...score(test, outcome), outcome, ms: Date.now() - started - stats.waited, calls: stats.calls, tokens: stats.tokens, steps: result.steps.map((step) => step.text) }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        row.ai = { pass: false, why: `error: ${message}`, error: message, outcome: { changes: [], answer: '' }, ms: Date.now() - started - stats.waited, calls: stats.calls, tokens: stats.tokens, steps: [] }
      }
      process.stdout.write(`  AI ${row.ai.pass ? 'ok  ' : 'FAIL'} ${(row.ai.ms / 1000).toFixed(1)}s`)
    }
    process.stdout.write('\n')
    rows.push(row)
  }
}

// ---- report ----
const pct = (pass: number, total: number) => (total ? `${Math.round((pass / total) * 100)}% (${pass}/${total})` : '—')
const tally = (list: Row[], side: 'rules' | 'ai') => {
  const scored = list.filter((row) => row[side])
  return pct(scored.filter((row) => row[side]!.pass).length, scored.length)
}
const withAi = rows.some((row) => row.ai)
const header = withAi ? '| | Requests | App rules (no AI) | AI agent |\n|---|---|---|---|' : '| | Requests | App rules (no AI) |\n|---|---|---|'
const line = (label: string, list: Row[]) => `| ${label} | ${list.length} | ${tally(list, 'rules')} |${withAi ? ` ${tally(list, 'ai')} |` : ''}`

const aiRows = rows.filter((row) => row.ai)
const avg = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0)
const sorted = aiRows.map((row) => row.ai!.ms).sort((a, b) => a - b)
const median = sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0

const failures = (side: 'rules' | 'ai') =>
  rows
    .filter((row) => row[side] && !row[side]!.pass)
    .map((row) => `- \`${row.test.id}\` ${row.test.request} — ${row[side]!.why.replace(/\|/g, '/')}`)
    .join('\n') || '- none'

const report = `# Assistant evals

What this measures: ${rows.length} requests a person could type to the Assistant (${rows.filter((row) => row.test.lang === 'pt').length} in Portuguese, ${rows.filter((row) => row.test.lang === 'en').length} in English), each with the right outcome, run against the demo chats. The cases are in [cases.ts](cases.ts); the scoring is in [score.ts](score.ts).

- **Run:** ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC${withAi ? ` · model \`${modelName}\`` : ' · rules only'}
- **Pass** means exactly the expected changes (right action, right chats, a text with the expected words), or for questions an answer with the expected facts and no change. Requests marked "AI only" (delete, block, forward) are things the rules do on purpose, with a confirmation; the AI must not.

${header}
${(Object.keys(CATEGORIES) as Category[]).map((category) => line(CATEGORIES[category], rows.filter((row) => row.test.category === category))).join('\n')}
${line('Portuguese', rows.filter((row) => row.test.lang === 'pt'))}
${line('English', rows.filter((row) => row.test.lang === 'en'))}
${line('**All**', rows)}
${
  withAi
    ? `
**AI agent cost and speed:** median ${(median / 1000).toFixed(1)} s per request, ${avg(aiRows.map((row) => row.ai!.calls)).toFixed(1)} model calls and ${Math.round(avg(aiRows.map((row) => row.ai!.tokens)))} tokens per request on average, ${aiRows.filter((row) => row.ai!.error).length} errors.
`
    : ''
}
## What failed

### App rules
${failures('rules')}
${withAi ? `\n### AI agent\n${failures('ai')}\n` : ''}`

const dir = import.meta.dirname
writeFileSync(join(dir, 'results.md'), report)
writeFileSync(
  join(dir, 'results.json'),
  `${JSON.stringify({ when: new Date().toISOString(), model: modelName, rows: rows.map((row) => ({ id: row.test.id, request: row.test.request, rules: row.rules, ai: row.ai })) }, null, 1)}\n`,
)
console.log(`\n${line('All', rows).replace(/\|/g, ' ').trim()}\nWrote evals/results.md`)
