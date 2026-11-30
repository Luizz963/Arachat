import { test } from 'node:test'
import assert from 'node:assert/strict'
import { requestCode, verifyCode } from '../server/auth.ts'
import { formatInternational, formatNational, normalizePhone, phoneDigits } from '../server/phone.ts'

test('phone numbers: length rules per country', () => {
  assert.equal(normalizePhone('BR', '(11) 91234-5678'), '+5511912345678')
  assert.equal(normalizePhone('BR', '11 3456-7890'), '+551134567890', 'landline, 10 digits')
  assert.equal(normalizePhone('PT', '912 345 678'), '+351912345678')
  assert.equal(normalizePhone('US', '(555) 123-4567'), '+15551234567')
  assert.throws(() => normalizePhone('BR', '91234-5678'), /10 ou 11 dígitos/)
  assert.throws(() => normalizePhone('PT', '12345'), /9 dígitos/)
  assert.throws(() => normalizePhone('XX', '11912345678'), /país/)
  assert.throws(() => normalizePhone('constructor', '11912345678'), /país/, 'only real countries, not object keys')
})

test('phone numbers: formatted while typing', () => {
  assert.equal(formatNational('BR', '1'), '1')
  assert.equal(formatNational('BR', '119'), '(11) 9')
  assert.equal(formatNational('BR', '1134567890'), '(11) 3456-7890')
  assert.equal(formatNational('BR', '11912345678'), '(11) 91234-5678')
  assert.equal(formatNational('PT', '9123456'), '912 345 6')
  assert.equal(formatNational('US', '5551234567'), '(555) 123-4567')
  assert.equal(phoneDigits('BR', '(11) 91234-56789999'), '11912345678', 'never more digits than the country allows')
  assert.equal(formatInternational('BR', '11912345678'), '+55 11 91234-5678')
})

test('codes: 6 digits, right code signs in once', () => {
  const { phone, code } = requestCode('BR', '11912345678')
  assert.equal(phone, '+5511912345678')
  assert.match(code, /^\d{6}$/)
  assert.deepEqual(verifyCode(phone, code), { phone })
  assert.throws(() => verifyCode(phone, code), /código novo/, 'a used code does not work again')
})

test('codes: a wrong code counts, and 5 wrong tries need a new code', () => {
  const { phone, code } = requestCode('PT', '912345678')
  const wrong = code === '000000' ? '111111' : '000000'
  for (let i = 0; i < 4; i++) assert.throws(() => verifyCode(phone, wrong), /Código errado/)
  assert.throws(() => verifyCode(phone, wrong), /Muitas tentativas/)
  assert.throws(() => verifyCode(phone, code), /código novo/, 'even the right code needs a new request now')
})

test('codes: expire after 10 minutes, and a new request replaces the old code', () => {
  const start = 1_000_000
  const first = requestCode('US', '5551234567', start)
  assert.throws(() => verifyCode(first.phone, first.code, start + 10 * 60_000 + 1), /venceu/)
  const old = requestCode('US', '5551234567', start)
  const fresh = requestCode('US', '5551234567', start)
  if (old.code !== fresh.code) assert.throws(() => verifyCode(fresh.phone, old.code, start), /Código errado/)
  assert.deepEqual(verifyCode(fresh.phone, fresh.code, start), { phone: fresh.phone })
})
