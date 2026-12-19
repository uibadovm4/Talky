import assert from 'node:assert/strict'
import test from 'node:test'
import { registerSchema, loginSchema } from '../src/validation.js'
import { createOpaqueToken, hashToken, isStrongPassword } from '../src/security.js'

test('registration normalizes account identifiers', () => {
  const result = registerSchema.parse({
    email: 'Talky.User@Example.com',
    username: 'Talky_User7',
    password: 'StrongPass123',
    passwordConfirmation: 'StrongPass123',
  })

  assert.equal(result.email, 'talky.user@example.com')
  assert.equal(result.username, 'talky_user7')
})

test('registration rejects mismatched and weak passwords', () => {
  assert.equal(registerSchema.safeParse({
    email: 'person@example.com',
    username: 'person_1',
    password: 'StrongPass123',
    passwordConfirmation: 'DifferentPass123',
  }).success, false)
  assert.equal(registerSchema.safeParse({
    email: 'person@example.com',
    username: 'person_1',
    password: 'weak',
    passwordConfirmation: 'weak',
  }).success, false)
  const tooManyBytes = `Abc1${'😊'.repeat(18)}`
  assert.equal(registerSchema.safeParse({
    email: 'person@example.com',
    username: 'person_1',
    password: tooManyBytes,
    passwordConfirmation: tooManyBytes,
  }).success, false)
})

test('login defaults remember-me to false and rejects malformed addresses', () => {
  assert.equal(loginSchema.parse({ email: 'USER@example.com', password: 'x' }).remember, false)
  assert.equal(loginSchema.safeParse({ email: 'not-an-email', password: 'x' }).success, false)
})

test('opaque tokens are random URL-safe values stored as one-way hashes', () => {
  const first = createOpaqueToken()
  const second = createOpaqueToken()
  assert.equal(first.length, 43)
  assert.notEqual(first, second)
  assert.equal(hashToken(first), hashToken(first))
  assert.notEqual(hashToken(first), first)
})

test('password policy requires length, mixed case and a number', () => {
  assert.equal(isStrongPassword('TalkySecure2026'), true)
  assert.equal(isStrongPassword('short1A'), false)
  assert.equal(isStrongPassword('lowercaseonly1'), false)
  assert.equal(isStrongPassword(`Abc1${'😊'.repeat(18)}`), false)
})
