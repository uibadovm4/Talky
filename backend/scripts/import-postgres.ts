import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { count } from 'drizzle-orm'
import { config } from '../src/config.js'
import { db } from '../src/db.js'
import {
  blockedUsers,
  emailChangeTokens,
  friendRequests,
  friendships,
  passwordResetTokens,
  sessions,
  userStatuses,
  users,
} from '../src/schema.js'

type ExportedRow = Record<string, unknown>

const sourceUrl = process.env.LEGACY_POSTGRES_URL
if (!sourceUrl) throw new Error('Set LEGACY_POSTGRES_URL to the old PostgreSQL connection string.')

function postgresConnectionEnvironment(connectionString: string) {
  const url = new URL(connectionString)
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('LEGACY_POSTGRES_URL must use the postgres:// or postgresql:// scheme.')
  }
  const database = decodeURIComponent(url.pathname.slice(1))
  if (!url.hostname || !database) throw new Error('LEGACY_POSTGRES_URL must include a host and database name.')
  return {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGDATABASE: database,
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    ...(url.searchParams.get('sslmode') ? { PGSSLMODE: url.searchParams.get('sslmode')! } : {}),
  }
}

function queryPostgres(query: string) {
  return execFileSync('psql', [
    '--no-psqlrc',
    '--quiet',
    '--tuples-only',
    '--no-align',
    '--set',
    'ON_ERROR_STOP=1',
    '--command',
    query,
  ], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: postgresConnectionEnvironment(sourceUrl!),
  }).trim()
}

function exportRows(table: string): ExportedRow[] {
  const exists = queryPostgres(`SELECT to_regclass('public."${table}"') IS NOT NULL;`)
  if (exists !== 't') {
    console.log(`"${table}": source table not present; skipped`)
    return []
  }
  const query = `SELECT coalesce(json_agg(row_to_json(source_row)), '[]'::json)::text FROM (SELECT * FROM public."${table}") source_row;`
  const output = queryPostgres(query)
  const value: unknown = JSON.parse(output)
  if (!Array.isArray(value) || !value.every((row) => row && typeof row === 'object' && !Array.isArray(row))) {
    throw new Error(`PostgreSQL export for "${table}" did not return a row array.`)
  }
  return value as ExportedRow[]
}

function dateFields(row: ExportedRow, fields: string[]) {
  for (const field of fields) {
    const value = row[field]
    if (typeof value === 'string') row[field] = new Date(value)
  }
  return row
}

async function importableUsers() {
  const rows = exportRows('User').map((row) => dateFields(row, ['createdAt', 'updatedAt']))
  const avatarDirectory = path.resolve(process.env.LEGACY_AVATAR_DIRECTORY || config.avatarDirectory)
  for (const row of rows) {
    if (typeof row.avatarUrl !== 'string' || !row.avatarUrl.startsWith('/uploads/avatars/')) continue
    const fileName = path.basename(row.avatarUrl)
    if (!fileName || fileName === '.' || fileName === '..') continue
    try {
      row.avatarData = await readFile(path.join(avatarDirectory, fileName))
      row.avatarUrl = `/api/profile/avatar/${String(row.id)}`
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      console.warn(`Avatar file "${fileName}" was not found and its legacy URL was preserved.`)
    }
  }
  return rows
}

async function insertRows<T extends Record<string, unknown>>(
  tableName: string,
  rows: T[],
  insert: (batch: never[]) => Promise<unknown>,
) {
  if (!rows.length) {
    console.log(`${tableName}: 0 rows`)
    return
  }
  for (let offset = 0; offset < rows.length; offset += 100) {
    await insert(rows.slice(offset, offset + 100) as never[])
  }
  console.log(`${tableName}: ${rows.length} rows imported`)
}

const [usersCount] = await db.select({ value: count() }).from(users)
if ((usersCount?.value ?? 0) > 0) {
  throw new Error('The destination already contains users. Import only into an empty Talky database.')
}

const exported = {
  users: await importableUsers(),
  sessions: exportRows('Session').map((row) => dateFields(row, ['expiresAt', 'createdAt'])),
  passwordResetTokens: exportRows('PasswordResetToken').map((row) => dateFields(row, ['expiresAt', 'usedAt', 'createdAt'])),
  emailChangeTokens: exportRows('EmailChangeToken').map((row) => dateFields(row, ['expiresAt', 'usedAt', 'createdAt'])),
  friendRequests: exportRows('FriendRequest').map((row) => dateFields(row, ['createdAt', 'updatedAt'])),
  friendships: exportRows('Friendship').map((row) => dateFields(row, ['createdAt'])),
  blockedUsers: exportRows('BlockedUser').map((row) => dateFields(row, ['createdAt'])),
  userStatuses: exportRows('UserStatus').map((row) => dateFields(row, ['lastSeen', 'updatedAt'])),
}

await db.transaction(async (transaction) => {
  await insertRows('users', exported.users, (batch) => transaction.insert(users).values(batch))
  await insertRows('sessions', exported.sessions, (batch) => transaction.insert(sessions).values(batch))
  await insertRows('password_reset_tokens', exported.passwordResetTokens, (batch) => transaction.insert(passwordResetTokens).values(batch))
  await insertRows('email_change_tokens', exported.emailChangeTokens, (batch) => transaction.insert(emailChangeTokens).values(batch))
  await insertRows('friend_requests', exported.friendRequests, (batch) => transaction.insert(friendRequests).values(batch))
  await insertRows('friendships', exported.friendships, (batch) => transaction.insert(friendships).values(batch))
  await insertRows('blocked_users', exported.blockedUsers, (batch) => transaction.insert(blockedUsers).values(batch))
  await insertRows('user_statuses', exported.userStatuses, (batch) => transaction.insert(userStatuses).values(batch))
})
