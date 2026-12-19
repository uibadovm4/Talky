import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { config } from './config.js'
import * as schema from './schema.js'

const globalForDatabase = globalThis as typeof globalThis & {
  talkyDatabase?: ReturnType<typeof createDatabase>
}

function createDatabase() {
  const isRemote = config.DATABASE_URL.startsWith('libsql://') || config.DATABASE_URL.startsWith('https://')
  const client = createClient({
    url: config.DATABASE_URL,
    ...(isRemote && config.TURSO_AUTH_TOKEN ? { authToken: config.TURSO_AUTH_TOKEN } : {}),
  })
  return { client, db: drizzle(client, { schema }) }
}

const database = globalForDatabase.talkyDatabase ?? createDatabase()
if (process.env.NODE_ENV !== 'production') globalForDatabase.talkyDatabase = database

export const { client, db } = database
