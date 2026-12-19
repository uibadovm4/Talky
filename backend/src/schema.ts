import { relations, sql } from 'drizzle-orm'
import {
  blob,
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

const createdAt = () => integer('created_at', { mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch() * 1000)`)
const updatedAt = () => integer('updated_at', { mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch() * 1000)`)

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  username: text('username').notNull(),
  passwordHash: text('password_hash').notNull(),
  avatarUrl: text('avatar_url'),
  avatarData: blob('avatar_data', { mode: 'buffer' }),
  bio: text('bio').notNull().default(''),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex('users_email_unique').on(table.email),
  uniqueIndex('users_username_unique').on(table.username),
])

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  remember: integer('remember', { mode: 'boolean' }).notNull().default(false),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('sessions_token_hash_unique').on(table.tokenHash),
  index('sessions_user_id_idx').on(table.userId),
  index('sessions_expires_at_idx').on(table.expiresAt),
])

export const passwordResetTokens = sqliteTable('password_reset_tokens', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  usedAt: integer('used_at', { mode: 'timestamp_ms' }),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('password_reset_tokens_hash_unique').on(table.tokenHash),
  index('password_reset_tokens_user_id_idx').on(table.userId),
  index('password_reset_tokens_expires_at_idx').on(table.expiresAt),
])

export const emailChangeTokens = sqliteTable('email_change_tokens', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  requestedEmail: text('requested_email').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  usedAt: integer('used_at', { mode: 'timestamp_ms' }),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('email_change_tokens_hash_unique').on(table.tokenHash),
  uniqueIndex('email_change_tokens_requested_email_unique').on(table.requestedEmail),
  index('email_change_tokens_user_id_idx').on(table.userId),
  index('email_change_tokens_expires_at_idx').on(table.expiresAt),
])

export const friendRequests = sqliteTable('friend_requests', {
  id: text('id').primaryKey(),
  senderId: text('sender_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  receiverId: text('receiver_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  pairKey: text('pair_key').notNull(),
  status: text('status', { enum: ['PENDING', 'ACCEPTED', 'REJECTED', 'CANCELED'] }).notNull().default('PENDING'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex('friend_requests_pair_key_unique').on(table.pairKey),
  index('friend_requests_sender_status_created_idx').on(table.senderId, table.status, table.createdAt),
  index('friend_requests_receiver_status_created_idx').on(table.receiverId, table.status, table.createdAt),
  check('friend_requests_no_self_check', sql`${table.senderId} <> ${table.receiverId}`),
  check('friend_requests_status_check', sql`${table.status} in ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELED')`),
])

export const friendships = sqliteTable('friendships', {
  id: text('id').primaryKey(),
  userOneId: text('user_one_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  userTwoId: text('user_two_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('friendships_pair_unique').on(table.userOneId, table.userTwoId),
  index('friendships_user_one_idx').on(table.userOneId),
  index('friendships_user_two_idx').on(table.userTwoId),
  check('friendships_canonical_pair_check', sql`${table.userOneId} < ${table.userTwoId}`),
])

export const blockedUsers = sqliteTable('blocked_users', {
  id: text('id').primaryKey(),
  blockerId: text('blocker_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  blockedId: text('blocked_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('blocked_users_pair_unique').on(table.blockerId, table.blockedId),
  index('blocked_users_blocked_id_idx').on(table.blockedId),
  check('blocked_users_no_self_check', sql`${table.blockerId} <> ${table.blockedId}`),
])

export const userStatuses = sqliteTable('user_statuses', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['ONLINE', 'IDLE', 'OFFLINE'] }).notNull().default('OFFLINE'),
  lastSeen: integer('last_seen', { mode: 'timestamp_ms' }),
  updatedAt: updatedAt(),
}, (table) => [
  index('user_statuses_status_idx').on(table.status),
  check('user_statuses_status_check', sql`${table.status} in ('ONLINE', 'IDLE', 'OFFLINE')`),
])

export const conversations = sqliteTable('conversations', {
  id: text('id').primaryKey(),
  directKey: text('direct_key'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex('conversations_direct_key_unique').on(table.directKey),
])

export const conversationMembers = sqliteTable('conversation_members', {
  id: text('id').primaryKey(),
  conversationId: text('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  joinedAt: createdAt(),
}, (table) => [
  uniqueIndex('conversation_members_conversation_user_unique').on(table.conversationId, table.userId),
  index('conversation_members_user_id_idx').on(table.userId),
])

export const messages = sqliteTable('messages', {
  id: text('id').primaryKey(),
  conversationId: text('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  senderId: text('sender_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  createdAt: createdAt(),
  deliveredAt: integer('delivered_at', { mode: 'timestamp_ms' }),
  readAt: integer('read_at', { mode: 'timestamp_ms' }),
  editedAt: integer('edited_at', { mode: 'timestamp_ms' }),
  deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
}, (table) => [
  index('messages_conversation_created_idx').on(table.conversationId, table.createdAt),
  index('messages_sender_id_idx').on(table.senderId),
])

export const attachments = sqliteTable('attachments', {
  id: text('id').primaryKey(),
  messageId: text('message_id').notNull().references(() => messages.id, { onDelete: 'cascade' }),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  mediaType: text('media_type', { enum: ['image', 'video', 'audio', 'document'] }).notNull().default('document'),
  sizeBytes: integer('size_bytes').notNull(),
  storageKey: text('storage_key').notNull(),
  durationMs: integer('duration_ms'),
  content: blob('content', { mode: 'buffer' }),
  createdAt: createdAt(),
}, (table) => [
  index('attachments_message_id_idx').on(table.messageId),
  check('attachments_size_positive_check', sql`${table.sizeBytes} >= 0`),
])

export const uploadIntents = sqliteTable('upload_intents', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  conversationId: text('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  mediaType: text('media_type', { enum: ['image', 'video', 'audio', 'document'] }).notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  storageKey: text('storage_key').notNull(),
  durationMs: integer('duration_ms'),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('upload_intents_storage_key_unique').on(table.storageKey),
  index('upload_intents_user_id_idx').on(table.userId),
  index('upload_intents_expires_at_idx').on(table.expiresAt),
  check('upload_intents_size_positive_check', sql`${table.sizeBytes} > 0`),
])

export const usersRelations = relations(users, ({ many, one }) => ({
  sessions: many(sessions),
  passwordResetTokens: many(passwordResetTokens),
  emailChangeTokens: many(emailChangeTokens),
  outgoingFriendRequests: many(friendRequests, { relationName: 'friendRequestSender' }),
  incomingFriendRequests: many(friendRequests, { relationName: 'friendRequestReceiver' }),
  status: one(userStatuses, { fields: [users.id], references: [userStatuses.userId] }),
}))

export const friendRequestsRelations = relations(friendRequests, ({ one }) => ({
  sender: one(users, { fields: [friendRequests.senderId], references: [users.id], relationName: 'friendRequestSender' }),
  receiver: one(users, { fields: [friendRequests.receiverId], references: [users.id], relationName: 'friendRequestReceiver' }),
}))

export const conversationsRelations = relations(conversations, ({ many }) => ({
  members: many(conversationMembers),
  messages: many(messages),
}))

export const messagesRelations = relations(messages, ({ one, many }) => ({
  conversation: one(conversations, { fields: [messages.conversationId], references: [conversations.id] }),
  sender: one(users, { fields: [messages.senderId], references: [users.id] }),
  attachments: many(attachments),
}))
