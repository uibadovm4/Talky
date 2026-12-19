import 'dotenv/config'
import path from 'node:path'
import { z } from 'zod'

const configSchema = z.object({
  DATABASE_URL: z.string().min(1).refine(
    (url) => url.startsWith('file:') || url.startsWith('libsql://') || url.startsWith('https://'),
    'must be a SQLite file or libSQL/Turso URL',
  ),
  TURSO_AUTH_TOKEN: z.string().optional(),
  STUN_URLS: z.string().default('stun:stun.l.google.com:19302'),
  TURN_URLS: z.string().optional().transform((value) => value?.trim() || undefined),
  TURN_SHARED_SECRET: z.string().optional().transform((value) => value?.trim() || undefined),
  TURN_CREDENTIAL_TTL_SECONDS: z.coerce.number().int().min(300).max(86400).default(3600),
  PORT: z.coerce.number().int().positive().default(3001),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ORIGIN: z.string().default('http://localhost:5173'),
  SESSION_COOKIE_NAME: z.string().default('talky.sid'),
  SESSION_COOKIE_DOMAIN: z.string().optional(),
  AVATAR_DIRECTORY: z.string().default('./data/avatars'),
  S3_ENDPOINT: z.preprocess(
    (value) => typeof value === 'string' && !value.trim() ? undefined : value,
    z.string().url().optional(),
  ),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().optional().transform((value) => value?.trim() || undefined),
  S3_ACCESS_KEY_ID: z.string().optional().transform((value) => value?.trim() || undefined),
  S3_SECRET_ACCESS_KEY: z.string().optional().transform((value) => value?.trim() || undefined),
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  STORAGE_PREFIX: z.string().regex(/^[a-zA-Z0-9/_-]*$/).default('talky'),
  UPLOAD_MAX_FILE_BYTES: z.coerce.number().int().min(1024).max(250 * 1024 * 1024).default(25 * 1024 * 1024),
  UPLOAD_USER_QUOTA_BYTES: z.coerce.number().int().min(25 * 1024 * 1024).max(10 * 1024 * 1024 * 1024).default(512 * 1024 * 1024),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().min(1).optional(),
}).superRefine((value, context) => {
  if (Boolean(value.TURN_URLS) !== Boolean(value.TURN_SHARED_SECRET)) {
    context.addIssue({
      code: 'custom',
      message: 'TURN_URLS and TURN_SHARED_SECRET must be configured together.',
      path: ['TURN_SHARED_SECRET'],
    })
  }
  const storageValues = [value.S3_BUCKET, value.S3_ACCESS_KEY_ID, value.S3_SECRET_ACCESS_KEY]
  if (storageValues.some(Boolean) && !storageValues.every(Boolean)) {
    context.addIssue({
      code: 'custom',
      message: 'S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be configured together.',
      path: ['S3_BUCKET'],
    })
  }
})

const parsed = configSchema.safeParse(process.env)
if (!parsed.success) {
  throw new Error(`Invalid environment configuration: ${parsed.error.issues.map((issue) => issue.path.join('.') + ' ' + issue.message).join('; ')}`)
}
if (parsed.data.DATABASE_URL.startsWith('libsql://') && !parsed.data.TURSO_AUTH_TOKEN) {
  throw new Error('TURSO_AUTH_TOKEN is required for a libsql:// database.')
}

export const config = {
  ...parsed.data,
  allowedOrigins: new Set(parsed.data.APP_ORIGIN.split(',').map((origin) => origin.trim())),
  avatarDirectory: path.resolve(parsed.data.AVATAR_DIRECTORY),
  objectStorageConfigured: Boolean(parsed.data.S3_BUCKET && parsed.data.S3_ACCESS_KEY_ID && parsed.data.S3_SECRET_ACCESS_KEY),
  smtpConfigured: Boolean(parsed.data.SMTP_HOST && parsed.data.SMTP_PORT && parsed.data.SMTP_USER && parsed.data.SMTP_PASSWORD && parsed.data.SMTP_FROM),
}
