import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isGuessablePin, newPinSchema } from '../../../src/common/validation/pin'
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

test('PIN: guessable ones are refused when choosing', () => {
  for (const pin of ['1111', '0000', '1234', '6789', '9876', '3210']) assert.ok(isGuessablePin(pin), pin)
  for (const pin of ['2580', '1357', '4071', '1123', '9087']) assert.ok(!isGuessablePin(pin), pin)
  assert.equal(newPinSchema.safeParse('12a4').success, false)
  assert.equal(newPinSchema.safeParse('2580').success, true)
})
