import type { NextFunction, Request, Response } from 'express'
import { eq } from 'drizzle-orm'
import { db } from './db.js'
import { sessions, users } from './schema.js'
import { HttpError } from './errors.js'
import { config } from './config.js'
import { hashToken } from './security.js'

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; email: string; username: string; avatarUrl: string | null; bio: string; createdAt: Date }
      sessionId?: string
    }
  }
}

export function setSessionCookie(response: Response, token: string, remember: boolean) {
  response.cookie(config.SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    ...(config.SESSION_COOKIE_DOMAIN ? { domain: config.SESSION_COOKIE_DOMAIN } : {}),
    ...(remember ? { maxAge: 30 * 24 * 60 * 60 * 1000 } : {}),
  })
}

export function clearSessionCookie(response: Response) {
  response.clearCookie(config.SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    ...(config.SESSION_COOKIE_DOMAIN ? { domain: config.SESSION_COOKIE_DOMAIN } : {}),
  })
}

export async function requireAuth(request: Request, response: Response, next: NextFunction) {
  try {
    const token = request.cookies?.[config.SESSION_COOKIE_NAME] as string | undefined
    if (!token) throw new HttpError(401, 'Devam etmek için giriş yapın.')
    const [session] = await db.select({
      id: sessions.id,
      remember: sessions.remember,
      expiresAt: sessions.expiresAt,
      userId: users.id,
      email: users.email,
      username: users.username,
      avatarUrl: users.avatarUrl,
      bio: users.bio,
      createdAt: users.createdAt,
    }).from(sessions).innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.tokenHash, hashToken(token))).limit(1)
    if (!session) {
      throw new HttpError(401, 'Oturumunuz sona erdi. Lütfen yeniden giriş yapın.')
    }
    if (session.expiresAt <= new Date()) {
      await db.delete(sessions).where(eq(sessions.id, session.id))
      throw new HttpError(401, 'Oturumunuz sona erdi. Lütfen yeniden giriş yapın.')
    }
    const expiresAt = new Date(Date.now() + (session.remember ? 30 : 1) * 24 * 60 * 60 * 1000)
    await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, session.id))
    setSessionCookie(response, token, session.remember)
    request.sessionId = session.id
    request.user = {
      id: session.userId,
      email: session.email,
      username: session.username,
      avatarUrl: session.avatarUrl,
      bio: session.bio,
      createdAt: session.createdAt,
    }
    next()
  } catch (error) {
    next(error)
  }
}

export function requireSameOrigin(request: Request, _response: Response, next: NextFunction) {
  if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method)) {
    next()
    return
  }
  const origin = request.get('origin')
  if (!origin || !config.allowedOrigins.has(origin)) {
    next(new HttpError(403, 'İstek kaynağı doğrulanamadı. Sayfayı yenileyip tekrar deneyin.'))
    return
  }
  next()
}
