import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { rateLimit } from 'express-rate-limit'
import multer from 'multer'
import sharp from 'sharp'
import { randomUUID } from 'node:crypto'
import { and, eq, isNull, ne, gt } from 'drizzle-orm'
import { db } from '../db.js'
import { emailChangeTokens, sessions, users } from '../schema.js'
import { requireAuth } from '../auth.js'
import { HttpError } from '../errors.js'
import { sendEmailChangeVerification } from '../mail.js'
import { createOpaqueToken, hashToken } from '../security.js'
import { changePasswordSchema, requestEmailChangeSchema, updateProfileSchema } from '../validation.js'

export const profileRouter = Router()
const emailChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
})
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.mimetype)) {
      callback(new HttpError(400, 'Yalnızca JPEG, PNG, WebP veya AVIF görseller yüklenebilir.'))
      return
    }
    callback(null, true)
  },
})

profileRouter.post('/verify-email', async (request, response, next) => {
  try {
    const token = request.body?.token
    if (typeof token !== 'string' || token.length < 20) throw new HttpError(400, 'Doğrulama bağlantısı geçersiz.')
    const tokenHash = hashToken(token)
    const [emailChange] = await db.select().from(emailChangeTokens)
      .where(eq(emailChangeTokens.tokenHash, tokenHash)).limit(1)
    if (!emailChange || emailChange.usedAt || emailChange.expiresAt <= new Date()) {
      throw new HttpError(400, 'Doğrulama bağlantısı geçersiz veya süresi dolmuş.')
    }
    await db.transaction(async (transaction) => {
      const claimed = await transaction.update(emailChangeTokens).set({ usedAt: new Date() })
        .where(and(
          eq(emailChangeTokens.id, emailChange.id),
          isNull(emailChangeTokens.usedAt),
          gt(emailChangeTokens.expiresAt, new Date()),
        )).returning({ id: emailChangeTokens.id })
      if (claimed.length !== 1) throw new HttpError(400, 'Doğrulama bağlantısı geçersiz veya süresi dolmuş.')
      await transaction.update(users).set({ email: emailChange.requestedEmail, updatedAt: new Date() }).where(eq(users.id, emailChange.userId))
      await transaction.delete(emailChangeTokens).where(eq(emailChangeTokens.id, emailChange.id))
    })
    response.json({ message: 'E-posta adresiniz doğrulandı ve güncellendi.' })
  } catch (error) {
    next(error)
  }
})

profileRouter.use(requireAuth)

profileRouter.get('/', (request, response) => response.json({ user: request.user }))

profileRouter.get('/avatar/:userId', async (request, response, next) => {
  try {
    const userId = typeof request.params.userId === 'string' ? request.params.userId : ''
    const [user] = await db.select({ avatarData: users.avatarData }).from(users)
      .where(eq(users.id, userId)).limit(1)
    if (!user?.avatarData) throw new HttpError(404, 'Profil fotoğrafı bulunamadı.')
    response.setHeader('Content-Type', 'image/webp')
    response.setHeader('Cache-Control', 'private, max-age=3600')
    response.end(user.avatarData)
  } catch (error) {
    next(error)
  }
})

profileRouter.patch('/', async (request, response, next) => {
  try {
    const input = updateProfileSchema.parse(request.body)
    const [user] = await db.update(users).set({ ...input, updatedAt: new Date() })
      .where(eq(users.id, request.user!.id))
      .returning({ id: users.id, email: users.email, username: users.username, avatarUrl: users.avatarUrl, bio: users.bio, createdAt: users.createdAt })
    if (!user) throw new HttpError(404, 'Kullanıcı bulunamadı.')
    response.json({ user })
  } catch (error) {
    next(error)
  }
})

profileRouter.post('/avatar', upload.single('avatar'), async (request, response, next) => {
  try {
    if (!request.file) throw new HttpError(400, 'Bir profil fotoğrafı seçin.')
    let image: Buffer
    try {
      image = await sharp(request.file.buffer, { failOn: 'error', limitInputPixels: 20_000_000 })
        .rotate()
        .resize(512, 512, { fit: 'cover', position: 'attention' })
        .webp({ quality: 82 })
        .toBuffer()
    } catch {
      throw new HttpError(400, 'Yüklenen dosya geçerli bir görsel değil.')
    }
    const avatarUrl = `/api/profile/avatar/${request.user!.id}?v=${randomUUID()}`
    const [user] = await db.update(users).set({ avatarUrl, avatarData: image, updatedAt: new Date() })
      .where(eq(users.id, request.user!.id))
      .returning({ id: users.id, email: users.email, username: users.username, avatarUrl: users.avatarUrl, bio: users.bio, createdAt: users.createdAt })
    if (!user) throw new HttpError(404, 'Kullanıcı bulunamadı.')
    response.json({ user })
  } catch (error) {
    next(error)
  }
})

profileRouter.post('/password', async (request, response, next) => {
  try {
    const input = changePasswordSchema.parse(request.body)
    const [user] = await db.select().from(users).where(eq(users.id, request.user!.id)).limit(1)
    if (!user) throw new HttpError(404, 'Kullanıcı bulunamadı.')
    if (!await bcrypt.compare(input.currentPassword, user.passwordHash)) {
      throw new HttpError(400, 'Mevcut şifreniz doğru değil.')
    }
    if (input.currentPassword === input.newPassword) throw new HttpError(400, 'Yeni şifreniz mevcut şifrenizden farklı olmalı.')
    const passwordHash = await bcrypt.hash(input.newPassword, 12)
    await db.transaction(async (transaction) => {
      await transaction.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, user.id))
      await transaction.delete(sessions).where(and(eq(sessions.userId, user.id), ne(sessions.id, request.sessionId ?? '')))
    })
    response.json({ message: 'Şifreniz güncellendi.' })
  } catch (error) {
    next(error)
  }
})

profileRouter.post('/email-change', emailChangeLimiter, async (request, response, next) => {
  try {
    const input = requestEmailChangeSchema.parse(request.body)
    const [user] = await db.select().from(users).where(eq(users.id, request.user!.id)).limit(1)
    if (!user) throw new HttpError(404, 'Kullanıcı bulunamadı.')
    if (!await bcrypt.compare(input.currentPassword, user.passwordHash)) {
      throw new HttpError(400, 'Mevcut şifreniz doğru değil.')
    }
    if (input.email === user.email) throw new HttpError(400, 'Bu e-posta adresi zaten hesabınızda kayıtlı.')
    const [existingUser] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email)).limit(1)
    if (existingUser) throw new HttpError(409, 'Bu e-posta adresi başka bir hesapta kullanılıyor.')
    const token = createOpaqueToken()
    await db.transaction(async (transaction) => {
      await transaction.delete(emailChangeTokens)
        .where(and(eq(emailChangeTokens.userId, user.id), isNull(emailChangeTokens.usedAt)))
      await transaction.insert(emailChangeTokens).values({
        id: randomUUID(),
        userId: user.id,
        requestedEmail: input.email,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      })
    })
    try {
      await sendEmailChangeVerification(input.email, token)
    } catch (error) {
      await db.delete(emailChangeTokens).where(eq(emailChangeTokens.tokenHash, hashToken(token)))
      throw error
    }
    response.json({ message: 'Yeni e-posta adresinize doğrulama bağlantısı gönderildi.' })
  } catch (error) {
    next(error)
  }
})

