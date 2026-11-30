import { test } from 'node:test'
import assert from 'node:assert/strict'
import { colorFor, dayLabel, formatDuration, initialsOf } from '../src/format.ts'
import { captionOf, fileFromMedia, previewOf, splitLinks } from '../src/messageText.ts'

test('links are found, with or without http, and end punctuation stays outside', () => {
  assert.deepEqual(splitLinks('veja www.site.com.br, e https://a.com/x?y=1!'), [
    { text: 'veja ' },
    { link: 'www.site.com.br', href: 'https://www.site.com.br' },
    { text: ',' },
    { text: ' e ' },
    { link: 'https://a.com/x?y=1', href: 'https://a.com/x?y=1' },
    { text: '!' },
  ])
  assert.deepEqual(splitLinks('sem link'), [{ text: 'sem link' }])
  assert.deepEqual(splitLinks(''), [])
})

test('a word like "Foto" or raw base64 is not a caption', () => {
  assert.equal(captionOf('Foto'), '')
  assert.equal(captionOf('  '), '')
  assert.equal(captionOf(`/9j/${'A'.repeat(80)}`), '')
  assert.equal(captionOf('Na praia'), 'Na praia')
})

test('chat list preview names the media when there is no caption', () => {
  assert.equal(previewOf('', 'image'), 'Foto')
  assert.equal(previewOf('', 'audio'), 'Áudio')
  assert.equal(previewOf('Na praia', 'image'), 'Na praia')
  assert.equal(previewOf('oi'), 'oi')
})

test('a data: URL turns back into a file', () => {
  assert.deepEqual(fileFromMedia({ media: 'data:image/png;base64,QUJD', filename: 'a.png' }), {
    name: 'a.png',
    mimetype: 'image/png',
    data: 'QUJD',
  })
  assert.equal(fileFromMedia({ media: 'https://x.com/a.png' }), null)
  assert.equal(fileFromMedia({}), null)
})

test('durations, initials and avatar colors', () => {
  assert.equal(formatDuration(0), '0:00')
  assert.equal(formatDuration(75.9), '1:15')
  assert.equal(formatDuration(-3), '0:00')
  assert.equal(initialsOf('Ana Souza'), 'AS')
  assert.equal(initialsOf('ana'), 'AN')
  assert.equal(initialsOf('   '), '?')
  assert.equal(colorFor('u_ana'), colorFor('u_ana'), 'same id, same color')
  assert.match(colorFor('g_1'), /^#[0-9a-f]{6}$/)
})

test('date pills: Hoje, Ontem, the weekday this week, else the date', () => {
  const now = new Date(2026, 10, 30, 10, 0).getTime() // Monday 30/11/2026
  const at = (day: number, month = 10, year = 2026) => new Date(year, month, day, 23, 30).getTime()
  assert.equal(dayLabel(at(30), now), 'Hoje')
  assert.equal(dayLabel(new Date(2026, 10, 30, 0, 5).getTime(), now), 'Hoje')
  assert.equal(dayLabel(at(29), now), 'Ontem')
  assert.equal(dayLabel(at(28), now), 'Sábado')
  assert.equal(dayLabel(at(24), now), 'Terça-feira')
  assert.equal(dayLabel(at(23), now), '23/11/2026', 'a week ago or more shows the date')
  assert.equal(dayLabel(at(31, 11, 2025), now), '31/12/2025')
})
