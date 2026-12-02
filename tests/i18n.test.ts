import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EN as APP_EN } from '../src/i18n-en.ts'
import { EN as SERVER_EN } from '../server/i18n-en.ts'
import { fill, pick, setServerLanguage, t } from '../server/i18n.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
// Every t('texto') call: the Portuguese text is the key of its English version.
const CALL = /(?<![\w.])t\(\s*'((?:[^'\\]|\\.)*)'/g

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

/** The texts passed to t() in a folder, with a file each one is in. */
function textsIn(dir: string) {
  const found = new Map<string, string>()
  for (const file of sourceFiles(join(ROOT, dir))) {
    for (const match of readFileSync(file, 'utf8').matchAll(CALL)) {
      const text = match[1]!.replace(/\\'/g, "'")
      if (!found.has(text)) found.set(text, file.slice(ROOT.length))
    }
  }
  return found
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()

for (const [side, dir, catalog] of [
  ['app', 'src', APP_EN],
  ['server', 'server', SERVER_EN],
] as const) {
  const texts = textsIn(dir)

  test(`${side}: every text has an English version`, () => {
    const missing = [...texts].filter(([text]) => !(text in catalog)).map(([text, file]) => `${file}: ${text}`)
    assert.deepEqual(missing, [])
  })

  test(`${side}: every English version is still used`, () => {
    assert.deepEqual(
      Object.keys(catalog).filter((text) => !texts.has(text)),
      [],
    )
  })

  test(`${side}: English keeps the same {names} as the Portuguese`, () => {
    const wrong = Object.entries(catalog).filter(([pt, en]) => placeholders(pt).join() !== placeholders(en).join())
    assert.deepEqual(wrong, [])
  })
}

test('fill puts values in and leaves unknown names alone', () => {
  assert.equal(fill('Oi, {name}! {count} novas', { name: 'Ana', count: 3 }), 'Oi, Ana! 3 novas')
  assert.equal(fill('Oi, {who}', { name: 'Ana' }), 'Oi, {who}')
  assert.equal(fill('Sem nada'), 'Sem nada')
})

test('the server answers in the language it was given', () => {
  try {
    assert.equal(t('Conversa arquivada.'), 'Conversa arquivada.')
    setServerLanguage('en')
    assert.equal(t('Conversa arquivada.'), 'Chat archived.')
    assert.equal(t('Você adicionou {name}', { name: 'Ana' }), 'You added Ana')
    assert.equal(pick('Mãe', 'Mom'), 'Mom')
    assert.equal(t('a text with no English'), 'a text with no English', 'a missing translation shows the original')
  } finally {
    setServerLanguage('pt')
  }
})
