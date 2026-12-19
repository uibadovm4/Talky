import { z } from 'zod'

const emailSchema = z.string().trim().email('Geçerli bir e-posta adresi girin.').max(254).transform((value) => value.toLowerCase())
const usernameSchema = z.string().trim().min(3, 'Kullanıcı adı en az 3 karakter olmalı.').max(24, 'Kullanıcı adı en fazla 24 karakter olabilir.').regex(/^[a-zA-Z0-9_]+$/, 'Kullanıcı adı yalnızca harf, rakam ve alt çizgi içerebilir.').transform((value) => value.toLowerCase())
const passwordSchema = z.string().min(10, 'Şifre en az 10 karakter olmalı.').max(128, 'Şifre en fazla 128 karakter olabilir.').refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Şifre bcrypt sınırı olan 72 baytı aşamaz.').regex(/[a-z]/, 'Şifre en az bir küçük harf içermeli.').regex(/[A-Z]/, 'Şifre en az bir büyük harf içermeli.').regex(/\d/, 'Şifre en az bir rakam içermeli.')

export const registerSchema = z.object({
  email: emailSchema,
  username: usernameSchema,
  password: passwordSchema,
  passwordConfirmation: z.string(),
}).refine((value) => value.password === value.passwordConfirmation, {
  path: ['passwordConfirmation'],
  message: 'Şifreler eşleşmiyor.',
})

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Şifrenizi girin.'),
  remember: z.boolean().default(false),
})

export const forgotPasswordSchema = z.object({ email: emailSchema })
export const resetPasswordSchema = z.object({ token: z.string().min(1), password: passwordSchema })
export const updateProfileSchema = z.object({
  username: usernameSchema,
  bio: z.string().trim().max(500, 'Hakkımda alanı en fazla 500 karakter olabilir.'),
})
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Mevcut şifrenizi girin.'),
  newPassword: passwordSchema,
})
export const requestEmailChangeSchema = z.object({
  email: emailSchema,
  currentPassword: z.string().min(1, 'Mevcut şifrenizi girin.'),
})
