import 'dotenv/config'
import { defineConfig } from 'drizzle-kit'

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL must be set before running Drizzle Kit.')
}

export default defineConfig({
  schema: './backend/src/schema.ts',
  out: './backend/migrations',
  dialect: 'turso',
  dbCredentials: {
    url: process.env.DATABASE_URL,
    ...(
      process.env.DATABASE_URL.startsWith('libsql://') || process.env.DATABASE_URL.startsWith('https://')
        ? process.env.TURSO_AUTH_TOKEN ? { authToken: process.env.TURSO_AUTH_TOKEN } : {}
        : {}
    ),
  },
  strict: true,
  verbose: true,
})
