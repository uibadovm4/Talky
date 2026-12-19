import type { NextFunction, Request, Response } from 'express'
import { ZodError } from 'zod'

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message)
    this.name = 'HttpError'
  }
}

export function errorHandler(error: unknown, _request: Request, response: Response, _next: NextFunction) {
  if (error instanceof HttpError) {
    response.status(error.status).json({ error: error.message })
    return
  }
  if (error instanceof ZodError) {
    response.status(400).json({ error: error.issues[0]?.message ?? 'Girilen bilgiler geçersiz.' })
    return
  }
  if (error instanceof SyntaxError && 'status' in error && error.status === 400) {
    response.status(400).json({ error: 'İstek gövdesi geçerli JSON değil.' })
    return
  }
  if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
    const target = error.message.toLowerCase()
    const message = target.includes('username')
      ? 'Bu kullanıcı adı zaten kullanılıyor.'
      : target.includes('email')
        ? 'Bu e-posta adresi zaten kullanılıyor.'
        : target.includes('pair_key')
          ? 'Bu kullanıcı için bekleyen bir arkadaşlık isteği var.'
          : target.includes('user_one_id')
            ? 'Bu kullanıcı zaten arkadaş listende.'
            : target.includes('blocker_id')
              ? 'Bu kullanıcı zaten engellenmiş.'
        : 'Bu bilgi zaten kullanılıyor.'
    response.status(409).json({ error: message })
    return
  }
  if (error instanceof Error && error.name === 'MulterError') {
    response.status(400).json({ error: 'Profil fotoğrafı yüklenemedi veya dosya boyutu sınırı aşıldı.' })
    return
  }
  console.error('Unhandled API error:', error)
  response.status(500).json({ error: 'Beklenmeyen bir sunucu hatası oluştu.' })
}
