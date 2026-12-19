import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { rateLimit } from 'express-rate-limit'
import { randomUUID } from 'node:crypto'
import { and, eq, gt, isNull, ne } from 'drizzle-orm'
import { db } from '../db.js'
import { passwordResetTokens, sessions, users } from '../schema.js'
import { HttpError } from '../errors.js'
import { clearSessionCookie, requireAuth, setSessionCookie } from '../auth.js'
import { config } from '../config.js'
import { sendPasswordResetEmail } from '../mail.js'
import { createOpaqueToken, hashToken } from '../security.js'
import { forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from '../validation.js'

export const authRouter = Router()
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false })
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false })
const resetLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false })

authRouter.post('/register', registerLimiter, async (request, response, next) => {
  try {
    const input = registerSchema.parse(request.body)
    const passwordHash = await bcrypt.hash(input.password, 12)
    const token = createOpaqueToken()
    const user = await db.transaction(async (transaction) => {
      const [createdUser] = await transaction.insert(users).values({
        id: randomUUID(),
        email: input.email,
        username: input.username,
        passwordHash,
      }).returning()
      if (!createdUser) throw new Error('User creation did not return a row.')
      await transaction.insert(sessions).values({
        id: randomUUID(),
        userId: createdUser.id,
        remember: false,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      })
      return createdUser
    })
    setSessionCookie(response, token, false)
    response.status(201).json({
      user: { id: user.id, email: user.email, username: user.username, avatarUrl: user.avatarUrl, bio: user.bio, createdAt: user.createdAt },
    })
  } catch (error) {
    next(error)
  }
})

authRouter.post('/login', loginLimiter, async (request, response, next) => {
  try {
    const input = loginSchema.parse(request.body)
    const [user] = await db.select().from(users).where(eq(users.email, input.email)).limit(1)
    const passwordMatches = await bcrypt.compare(input.password, user?.passwordHash ?? '$2b$12$R9h/cIPz0gi.URNNX3kh2OW2T9Tkl2P1/1KN.3haPL0n3zQH5t96e')
    if (!user || !passwordMatches) throw new HttpError(401, 'E-posta veya şifre hatalı.')

    const token = createOpaqueToken()
    const previousToken = request.cookies?.[config.SESSION_COOKIE_NAME] as string | undefined
    await db.transaction(async (transaction) => {
      if (previousToken) await transaction.delete(sessions).where(eq(sessions.tokenHash, hashToken(previousToken)))
      await transaction.insert(sessions).values({
        id: randomUUID(),
        userId: user.id,
        remember: input.remember,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + (input.remember ? 30 : 1) * 24 * 60 * 60 * 1000),
      })
    })
    setSessionCookie(response, token, input.remember)
    response.json({
      user: { id: user.id, email: user.email, username: user.username, avatarUrl: user.avatarUrl, bio: user.bio, createdAt: user.createdAt },
    })
  } catch (error) {
    next(error)
  }
})

authRouter.post('/logout', async (request, response, next) => {
  try {
    const token = request.cookies?.[config.SESSION_COOKIE_NAME] as string | undefined
    if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)))
    clearSessionCookie(response)
    response.status(204).end()
  } catch (error) {
    next(error)
  }
})

authRouter.get('/me', requireAuth, (request, response) => {
  response.json({ user: request.user })
})

authRouter.post('/forgot-password', resetLimiter, async (request, response, next) => {
  try {
    if (!config.smtpConfigured) throw new HttpError(503, 'Şifre sıfırlama için SMTP e-posta ayarları yapılandırılmalı.')
    const { email } = forgotPasswordSchema.parse(request.body)
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1)
    if (user) {
      const token = createOpaqueToken()
      await db.transaction(async (transaction) => {
        await transaction.delete(passwordResetTokens)
          .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)))
        await transaction.insert(passwordResetTokens).values({
          id: randomUUID(),
          userId: user.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        })
      })
      try {
        await sendPasswordResetEmail(user.email, token)
      } catch (error) {
        await db.delete(passwordResetTokens).where(eq(passwordResetTokens.tokenHash, hashToken(token)))
        throw error
      }
    }
    response.json({ message: 'Bu e-posta kayıtlıysa şifre sıfırlama bağlantısı gönderildi.' })
  } catch (error) {
    next(error)
  }
})

authRouter.post('/reset-password', resetLimiter, async (request, response, next) => {
  try {
    const input = resetPasswordSchema.parse(request.body)
    const tokenHash = hashToken(input.token)
    const [reset] = await db.select().from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, tokenHash)).limit(1)
    if (!reset || reset.usedAt || reset.expiresAt <= new Date()) {
      throw new HttpError(400, 'Bu şifre sıfırlama bağlantısı geçersiz veya süresi dolmuş.')
    }
    const passwordHash = await bcrypt.hash(input.password, 12)
    await db.transaction(async (transaction) => {
      const claimed = await transaction.update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(and(
          eq(passwordResetTokens.id, reset.id),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, new Date()),
        )).returning({ id: passwordResetTokens.id })
      if (claimed.length !== 1) throw new HttpError(400, 'Bu şifre sıfırlama bağlantısı geçersiz veya süresi dolmuş.')
      await transaction.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, reset.userId))
      await transaction.delete(passwordResetTokens)
        .where(and(eq(passwordResetTokens.userId, reset.userId), ne(passwordResetTokens.id, reset.id)))
      await transaction.delete(sessions).where(eq(sessions.userId, reset.userId))
    })
    clearSessionCookie(response)
    response.json({ message: 'Şifreniz yenilendi. Yeni şifrenizle giriş yapabilirsiniz.' })
  } catch (error) {
    next(error)
  }
})
