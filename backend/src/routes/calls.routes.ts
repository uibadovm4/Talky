import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { requireAuth } from '../auth.js'
import { config } from '../config.js'
import { createIceServers } from '../ice-servers.js'

export const callsRouter = Router()

callsRouter.use(requireAuth)
callsRouter.get('/ice-servers', rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  keyGenerator: (request) => request.user!.id,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
}), (request, response) => {
  response.json({
    iceServers: createIceServers({
      stunUrls: config.STUN_URLS,
      turnUrls: config.TURN_URLS,
      turnSharedSecret: config.TURN_SHARED_SECRET,
      userId: request.user!.id,
      credentialTtlSeconds: config.TURN_CREDENTIAL_TTL_SECONDS,
    }),
  })
})
