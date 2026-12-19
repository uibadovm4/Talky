import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { createIceServers } from '../src/ice-servers.js'

test('ICE configuration issues expiring TURN credentials without exposing the shared secret', () => {
  const secret = 'turn-shared-secret'
  const now = 1_800_000_000
  const servers = createIceServers({
    stunUrls: 'stun:stun.example.test:3478',
    turnUrls: 'turn:turn.example.test:3478,turns:turn.example.test:5349',
    turnSharedSecret: secret,
    userId: 'user-id',
    credentialTtlSeconds: 900,
    now,
  })

  assert.deepEqual(servers[0], { urls: ['stun:stun.example.test:3478'] })
  assert.equal(servers[1]?.username, `${now + 900}:user-id`)
  assert.equal(
    servers[1]?.credential,
    createHmac('sha1', secret).update(`${now + 900}:user-id`).digest('base64'),
  )
  assert.equal(JSON.stringify(servers).includes(secret), false)
})

test('STUN-only configuration does not add a TURN server', () => {
  assert.deepEqual(createIceServers({
    stunUrls: 'stun:stun.example.test:3478',
    userId: 'user-id',
    credentialTtlSeconds: 900,
    now: 1_800_000_000,
  }), [{ urls: ['stun:stun.example.test:3478'] }])
})
