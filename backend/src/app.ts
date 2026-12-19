import express from 'express'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { mkdir } from 'node:fs/promises'
import { config } from './config.js'
import { authRouter } from './routes/auth.routes.js'
import { profileRouter } from './routes/profile.routes.js'
import { friendsRouter } from './routes/friends.routes.js'
import { usersRouter } from './routes/users.routes.js'
import { callsRouter } from './routes/calls.routes.js'
import { conversationsRouter } from './routes/conversations.routes.js'
import { attachmentsRouter } from './routes/attachments.routes.js'
import { errorHandler } from './errors.js'
import { requireSameOrigin } from './auth.js'
import { db } from './db.js'
import { sql } from 'drizzle-orm'

export const app = express()

app.disable('x-powered-by')
app.set('trust proxy', 1)
app.use(helmet())
app.use(express.json({ limit: '32kb' }))
app.use(cookieParser())
app.use(requireSameOrigin)
app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 150,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
}))
if (!process.env.VERCEL) {
  app.use('/uploads/avatars', express.static(config.avatarDirectory, {
    dotfiles: 'deny',
    index: false,
    maxAge: '1d',
    immutable: false,
  }))
  await mkdir(config.avatarDirectory, { recursive: true })
}


app.get('/api/health', async (_request, response, next) => {
  try {
    await db.run(sql`select 1`)
    response.json({ status: 'ok', database: 'ok' })
  } catch (error) {
    next(error)
  }
})
app.use('/api/auth', authRouter)
app.use('/api/profile', profileRouter)
app.use('/api/friends', friendsRouter)
app.use('/api/users', usersRouter)
app.use('/api/calls', callsRouter)
app.use('/api/conversations', conversationsRouter)
app.use('/api/attachments', attachmentsRouter)
app.use((_request, response) => response.status(404).json({ error: 'İstenen API adresi bulunamadı.' }))
app.use(errorHandler)
