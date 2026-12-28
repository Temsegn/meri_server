import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emailSchema } from '../../../src/common/validation/email'
import { newPinSchema } from '../../../src/common/validation/pin'
import { normalizePhone, phoneSchema } from '../../../src/common/validation/phone'

test('phone: every common spelling becomes +251…', () => {
  for (const input of ['0911223344', '911223344', '+251911223344', '251911223344', '0911 22 33 44', '+251-911-223344', '(0711) 223344']) {
    assert.match(normalizePhone(input) ?? '', /^\+251[79]11223344$/, input)
  }
})

test('phone: landlines, foreign and short numbers are refused', () => {
  for (const input of ['0111223344', '+1911223344', '091122334', '09112233445', 'abc', '']) assert.equal(normalizePhone(input), null, input)
  assert.equal(phoneSchema.safeParse('0111223344').error?.issues[0].message, 'Enter an Ethiopian mobile number, like 0911 223344.')
})

test('PIN: exactly 6 digits, any digits', () => {
  for (const pin of ['111111', '123456', '000000', '258036']) assert.ok(newPinSchema.safeParse(pin).success, pin)
  for (const pin of ['12345', '1234567', '12a456', '']) assert.equal(newPinSchema.safeParse(pin).success, false, pin)
})

test('email: trimmed and lower-cased; bad addresses refused', () => {
  assert.equal(emailSchema.parse('  Abebe@Example.COM '), 'abebe@example.com')
  for (const input of ['abebe', 'abebe@', '@example.com', 'a b@example.com', '']) assert.equal(emailSchema.safeParse(input).success, false, input)
})
