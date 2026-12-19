import type { IncomingMessage, Server as HttpServer } from 'node:http'
import { parseCookie } from 'cookie'
import { Server } from 'socket.io'
import { and, asc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { z } from 'zod'
import { db } from './db.js'
import { attachments, blockedUsers, conversationMembers, conversations, friendships, messages, sessions, userStatuses } from './schema.js'
import { config } from './config.js'
import { hashToken } from './security.js'
import { handleCallSocketDisconnect, rebindCallSocket, registerCallHandlers, shutdownCalls } from './calls.js'

const IDLE_TIMEOUT_MS = 5 * 60 * 1000
const OFFLINE_GRACE_MS = 30 * 1000
const SESSION_CHECK_MS = 5 * 60 * 1000
const messageSendSchema = z.object({ conversationId: z.uuid(), messageId: z.uuid() })
const messageReceiptSchema = z.object({ conversationId: z.uuid(), messageId: z.uuid() })
const messageReadSchema = z.object({
  conversationId: z.uuid(),
  messageIds: z.array(z.uuid()).min(1).max(100),
})
const typingSchema = z.object({ conversationId: z.uuid() })
type SocketAck = (result: { ok: boolean }) => void
const userSockets = new Map<string, Map<string, number>>()
const stateTimers = new Map<string, NodeJS.Timeout>()
const disconnectTimes = new Map<string, Date>()
let shuttingDown = false

function isAllowedSocketOrigin(request: IncomingMessage) {
  const { headers } = request
  if (typeof headers.origin === 'string') return config.allowedOrigins.has(headers.origin)
  if (typeof headers.referer === 'string') {
    try {
      return config.allowedOrigins.has(new URL(headers.referer).origin)
    } catch {
      return false
    }
  }
  const address = request.socket.remoteAddress
  return config.NODE_ENV === 'development'
    && (address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1')
}

declare module 'socket.io' {
  interface SocketData {
    userId: string
    sessionId: string
  }
}

function clearStateTimer(userId: string) {
  const timer = stateTimers.get(userId)
  if (timer) clearTimeout(timer)
  stateTimers.delete(userId)
}

async function emitToFriends(userId: string, payload: { userId: string; status: string; lastSeen: Date | null }) {
  const rows = await db.select({
    userOneId: friendships.userOneId,
    userTwoId: friendships.userTwoId,
  }).from(friendships).where(or(eq(friendships.userOneId, userId), eq(friendships.userTwoId, userId)))
  const friendIds = rows.map((friendship) => friendship.userOneId === userId ? friendship.userTwoId : friendship.userOneId)
  for (const friendId of friendIds) {
    io.to(`user:${friendId}`).emit('presence:update', payload)
  }
}

async function persistPresence(userId: string, status: 'ONLINE' | 'IDLE' | 'OFFLINE', lastSeen?: Date) {
  const [current] = await db.select().from(userStatuses).where(eq(userStatuses.userId, userId)).limit(1)
  if (current?.status === status && !(status === 'OFFLINE' && lastSeen && current.lastSeen?.getTime() !== lastSeen.getTime())) return

  const [saved] = await db.insert(userStatuses).values({
    userId,
    status,
    lastSeen: status === 'OFFLINE' ? lastSeen ?? new Date() : null,
    updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: userStatuses.userId,
    set: {
      status,
      ...(status === 'OFFLINE' ? { lastSeen: lastSeen ?? new Date() } : {}),
      updatedAt: new Date(),
    },
  }).returning()
  if (!saved) throw new Error('Presence status was not persisted.')
  await emitToFriends(userId, { userId, status: saved.status, lastSeen: saved.lastSeen })
}

function scheduleUserState(userId: string) {
  clearStateTimer(userId)
  const sockets = userSockets.get(userId)
  if (!sockets?.size) {
    if (!disconnectTimes.has(userId)) disconnectTimes.set(userId, new Date())
    const disconnectedAt = disconnectTimes.get(userId)!
    const timer = setTimeout(() => {
      stateTimers.delete(userId)
      if (userSockets.get(userId)?.size || shuttingDown) return
      userSockets.delete(userId)
      disconnectTimes.delete(userId)
      void persistPresence(userId, 'OFFLINE', disconnectedAt).catch((error) => {
        console.error('Failed to store offline presence:', error)
      })
    }, OFFLINE_GRACE_MS)
    stateTimers.set(userId, timer)
    return
  }

  disconnectTimes.delete(userId)
  const now = Date.now()
  const activeUntil = [...sockets.values()]
    .map((lastActivity) => lastActivity + IDLE_TIMEOUT_MS)
    .filter((timestamp) => timestamp > now)
  const status = activeUntil.length ? 'ONLINE' : 'IDLE'
  void persistPresence(userId, status).catch((error) => {
    console.error('Failed to store live presence:', error)
  })

  if (activeUntil.length) {
    const timer = setTimeout(() => scheduleUserState(userId), Math.max(1, Math.min(...activeUntil) - now + 5))
    stateTimers.set(userId, timer)
  }
}

async function sendFriendSnapshot(socketId: string, userId: string) {
  const rows = await db.select({
    userOneId: friendships.userOneId,
    userTwoId: friendships.userTwoId,
  }).from(friendships).where(or(eq(friendships.userOneId, userId), eq(friendships.userTwoId, userId)))
  const friendIds = rows.map((friendship) => friendship.userOneId === userId ? friendship.userTwoId : friendship.userOneId)
  const statuses = friendIds.length
    ? await db.select().from(userStatuses).where(inArray(userStatuses.userId, friendIds))
    : []
  const statusMap = new Map(statuses.map((status) => [status.userId, status]))
  io.to(socketId).emit('presence:snapshot', friendIds.map((friendId) => {
    const status = statusMap.get(friendId)
    return {
      userId: friendId,
      status: status?.status ?? 'OFFLINE',
      lastSeen: status?.lastSeen ?? null,
    }
  }))
}

async function getAuthorizedConversationMembers(conversationId: string, userId: string) {
  const members = await db.select({ userId: conversationMembers.userId })
    .from(conversationMembers)
    .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
    .where(and(
      eq(conversationMembers.conversationId, conversationId),
      isNotNull(conversations.directKey),
    ))
  if (members.length !== 2 || !members.some((member) => member.userId === userId)) return null
  const peerId = members.find((member) => member.userId !== userId)?.userId
  if (!peerId) return null
  const [block] = await db.select({ id: blockedUsers.id }).from(blockedUsers)
    .where(or(
      and(eq(blockedUsers.blockerId, userId), eq(blockedUsers.blockedId, peerId)),
      and(eq(blockedUsers.blockerId, peerId), eq(blockedUsers.blockedId, userId)),
    )).limit(1)
  return !block ? members : null
}

async function sendPendingMessages(socketId: string, userId: string) {
  while (true) {
    const ownMember = alias(conversationMembers, 'pending_own_member')
    const peerMember = alias(conversationMembers, 'pending_peer_member')
    const pending = await db.select({
      id: messages.id,
      conversationId: messages.conversationId,
      senderId: messages.senderId,
      body: messages.body,
      createdAt: messages.createdAt,
      deliveredAt: messages.deliveredAt,
      readAt: messages.readAt,
      editedAt: messages.editedAt,
      deletedAt: messages.deletedAt,
      peerId: peerMember.userId,
    }).from(messages)
      .innerJoin(ownMember, and(
        eq(ownMember.conversationId, messages.conversationId),
        eq(ownMember.userId, userId),
      ))
      .innerJoin(peerMember, and(
        eq(peerMember.conversationId, messages.conversationId),
        ne(peerMember.userId, userId),
      ))
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(and(
        isNotNull(conversations.directKey),
        ne(messages.senderId, userId),
        isNull(messages.deletedAt),
        isNull(messages.deliveredAt),
      ))
      .orderBy(asc(messages.createdAt))
      .limit(100)
    if (!pending.length) return

    const peerIds = [...new Set(pending.map((message) => message.peerId))]
    const blockConditions = peerIds.flatMap((peerId) => [
      and(eq(blockedUsers.blockerId, userId), eq(blockedUsers.blockedId, peerId)),
      and(eq(blockedUsers.blockerId, peerId), eq(blockedUsers.blockedId, userId)),
    ])
    const [blockRows] = await Promise.all([
      db.select({ blockerId: blockedUsers.blockerId, blockedId: blockedUsers.blockedId })
        .from(blockedUsers).where(or(...blockConditions)),
    ])
    const blockedPeers = new Set(blockRows.map((block) =>
      block.blockerId === userId ? block.blockedId : block.blockerId))
    const eligible = pending.filter((message) => !blockedPeers.has(message.peerId))
    const messageIds = eligible.map((message) => message.id)
    if (!messageIds.length) return

    const rows = await db.select({
      id: attachments.id,
      messageId: attachments.messageId,
      fileName: attachments.fileName,
      mimeType: attachments.mimeType,
      mediaType: attachments.mediaType,
      sizeBytes: attachments.sizeBytes,
      durationMs: attachments.durationMs,
      createdAt: attachments.createdAt,
    }).from(attachments).where(inArray(attachments.messageId, messageIds))
    const attachmentsByMessage = new Map<string, typeof rows>()
    for (const attachment of rows) {
      const existing = attachmentsByMessage.get(attachment.messageId) ?? []
      existing.push(attachment)
      attachmentsByMessage.set(attachment.messageId, existing)
    }

    const delivered = await Promise.all(eligible.map(async (message) => {
      const { peerId: _peerId, ...payload } = message
      const acknowledged = await new Promise<boolean>((resolve) => {
        io.to(socketId).timeout(5000).emit('message:new', {
          ...payload,
          attachments: attachmentsByMessage.get(message.id) ?? [],
        }, (error: Error | null) => resolve(!error))
      })
      if (!acknowledged) return false
      await markMessageDelivered(message.conversationId, message.id, userId)
      return true
    }))
    if (!delivered.some(Boolean)) return
  }
}

async function sendPersistedMessage(conversationId: string, messageId: string, userId: string, acknowledge?: SocketAck) {
  const [message] = await db.select().from(messages).where(and(
    eq(messages.id, messageId),
    eq(messages.conversationId, conversationId),
    eq(messages.senderId, userId),
    isNull(messages.deletedAt),
  )).limit(1)
  const members = await getAuthorizedConversationMembers(conversationId, userId)
  if (!message || !members) {
    acknowledge?.({ ok: false })
    return
  }
  const messageAttachments = await db.select({
    id: attachments.id,
    messageId: attachments.messageId,
    fileName: attachments.fileName,
    mimeType: attachments.mimeType,
    mediaType: attachments.mediaType,
    sizeBytes: attachments.sizeBytes,
    durationMs: attachments.durationMs,
    createdAt: attachments.createdAt,
  }).from(attachments).where(eq(attachments.messageId, message.id))
  const peerId = members.find((member) => member.userId !== userId)!.userId
  const payload = { ...message, attachments: messageAttachments }
  io.to(`user:${userId}`).emit('message:new', payload)
  const peerSocketIds = [...(userSockets.get(peerId)?.keys() ?? [])]
  if (!peerSocketIds.length) {
    acknowledge?.({ ok: true })
    return
  }
  for (const peerSocketId of peerSocketIds) {
    io.to(peerSocketId).timeout(5000).emit('message:new', payload, (error: Error | null) => {
      if (error) return
      void markMessageDelivered(conversationId, messageId, peerId).catch((deliveryError) => {
        console.error('Failed to persist message delivery after client acknowledgement:', deliveryError)
      })
    })
  }
  acknowledge?.({ ok: true })
}

async function markMessageDelivered(conversationId: string, messageId: string, userId: string, acknowledge?: SocketAck) {
  const [message] = await db.select({
    id: messages.id,
    senderId: messages.senderId,
    deliveredAt: messages.deliveredAt,
  }).from(messages).where(and(
    eq(messages.id, messageId),
    eq(messages.conversationId, conversationId),
    isNull(messages.deletedAt),
  )).limit(1)
  const members = await getAuthorizedConversationMembers(conversationId, userId)
  if (!members || !message || message.senderId === userId) {
    acknowledge?.({ ok: false })
    return
  }
  if (message.deliveredAt) {
    acknowledge?.({ ok: true })
    return
  }
  const deliveredAt = new Date()
  const [updated] = await db.update(messages).set({ deliveredAt })
    .where(and(
      eq(messages.id, messageId),
      eq(messages.conversationId, conversationId),
      ne(messages.senderId, userId),
      isNull(messages.deliveredAt),
    )).returning({ id: messages.id })
  if (updated) io.to(`user:${message.senderId}`).emit('message:delivered', { conversationId, messageId, deliveredAt })
  acknowledge?.({ ok: true })
}

async function markMessagesRead(conversationId: string, messageIds: string[], userId: string, acknowledge?: SocketAck) {
  const members = await getAuthorizedConversationMembers(conversationId, userId)
  if (!members) {
    acknowledge?.({ ok: false })
    return
  }
  const readAt = new Date()
  const updated = await db.update(messages).set({
    deliveredAt: sql`coalesce(${messages.deliveredAt}, ${readAt.getTime()})`,
    readAt,
  }).where(and(
    eq(messages.conversationId, conversationId),
    inArray(messages.id, [...new Set(messageIds)]),
    ne(messages.senderId, userId),
    isNull(messages.deletedAt),
    isNull(messages.readAt),
  )).returning({ id: messages.id, senderId: messages.senderId })
  for (const message of updated) {
    io.to(`user:${message.senderId}`).emit('message:read', { conversationId, messageId: message.id, readAt })
  }
  acknowledge?.({ ok: true })
}

export const io = new Server({
  cors: {
    origin: [...config.allowedOrigins],
    credentials: true,
  },
  allowRequest: (request, callback) => {
    callback(null, isAllowedSocketOrigin(request))
  },
})

io.use((socket, next) => {
  void (async () => {
    if (!isAllowedSocketOrigin(socket.request)) {
      next(new Error('Bağlantı kaynağı doğrulanamadı.'))
      return
    }
    const token = parseCookie(socket.request.headers.cookie ?? '')[config.SESSION_COOKIE_NAME]
    if (!token) {
      next(new Error('Oturum açmanız gerekiyor.'))
      return
    }
    try {
      const [session] = await db.select({
        id: sessions.id,
        expiresAt: sessions.expiresAt,
        userId: sessions.userId,
      }).from(sessions).where(eq(sessions.tokenHash, hashToken(token))).limit(1)
      if (!session || session.expiresAt <= new Date()) {
        next(new Error('Oturumunuz sona erdi.'))
        return
      }
      socket.data.userId = session.userId
      socket.data.sessionId = session.id
      next()
    } catch (error) {
      console.error('Socket authentication failed:', error)
      next(new Error('Oturum doğrulanamadı.'))
    }
  })()
})

io.on('connection', (socket) => {
  const { userId, sessionId } = socket.data
  socket.join(`user:${userId}`)
  void sendPendingMessages(socket.id, userId).catch((error) => {
    console.error('Failed to sync pending messages after socket connection:', error)
  })
  const sockets = userSockets.get(userId) ?? new Map<string, number>()
  sockets.set(socket.id, Date.now())
  userSockets.set(userId, sockets)
  scheduleUserState(userId)
  void sendFriendSnapshot(socket.id, userId).catch((error) => {
    console.error('Failed to load friend presence snapshot:', error)
  })
  rebindCallSocket(io, socket)
  registerCallHandlers(io, socket)

  const sessionCheck = setInterval(() => {
    void db.select({ expiresAt: sessions.expiresAt }).from(sessions).where(eq(sessions.id, sessionId)).limit(1)
      .then(([session]) => {
        if (!session || session.expiresAt <= new Date()) socket.disconnect(true)
      })
      .catch((error) => console.error('Failed to validate a live socket session:', error))
  }, SESSION_CHECK_MS)

  socket.on('presence:activity', () => {
    const activeSockets = userSockets.get(userId)
    if (!activeSockets?.has(socket.id)) return
    activeSockets.set(socket.id, Date.now())
    scheduleUserState(userId)
  })

  for (const eventName of ['message:send', 'message:notify'] as const) {
    socket.on(eventName, (value: unknown, acknowledge?: SocketAck) => {
      const input = messageSendSchema.safeParse(value)
      if (!input.success) {
        acknowledge?.({ ok: false })
        return
      }
      void sendPersistedMessage(input.data.conversationId, input.data.messageId, userId, acknowledge)
        .catch((error) => {
          console.error('Failed to broadcast an authorized message update:', error)
          acknowledge?.({ ok: false })
        })
    })
  }

  socket.on('message:delivered', (value: unknown, acknowledge?: SocketAck) => {
    const input = messageReceiptSchema.safeParse(value)
    if (!input.success) {
      acknowledge?.({ ok: false })
      return
    }
    void markMessageDelivered(input.data.conversationId, input.data.messageId, userId, acknowledge)
      .catch((error) => {
        console.error('Failed to persist message delivery receipt:', error)
        acknowledge?.({ ok: false })
      })
  })

  socket.on('message:read', (value: unknown, acknowledge?: SocketAck) => {
    const input = messageReadSchema.safeParse(value)
    if (!input.success) {
      acknowledge?.({ ok: false })
      return
    }
    void markMessagesRead(input.data.conversationId, input.data.messageIds, userId, acknowledge)
      .catch((error) => {
        console.error('Failed to persist message read receipt:', error)
        acknowledge?.({ ok: false })
      })
  })

  for (const eventName of ['typing:start', 'typing:stop'] as const) {
    socket.on(eventName, (value: unknown) => {
      const input = typingSchema.safeParse(value)
      if (!input.success) return
      void getAuthorizedConversationMembers(input.data.conversationId, userId)
        .then((members) => {
          if (!members) return
          for (const member of members) {
            if (member.userId !== userId) io.to(`user:${member.userId}`).emit(eventName, {
              conversationId: input.data.conversationId,
              userId,
            })
          }
        })
        .catch((error) => console.error(`Failed to relay ${eventName}:`, error))
    })
  }

  socket.on('disconnect', () => {
    clearInterval(sessionCheck)
    handleCallSocketDisconnect(io, socket)
    const activeSockets = userSockets.get(userId)
    activeSockets?.delete(socket.id)
    if (activeSockets && !activeSockets.size) userSockets.delete(userId)
    if (!shuttingDown) scheduleUserState(userId)
  })
})

export function attachPresence(server: HttpServer) {
  io.attach(server)
}

export async function reconcilePresence() {
  await db.update(userStatuses)
    .set({ status: 'OFFLINE', lastSeen: new Date(), updatedAt: new Date() })
    .where(ne(userStatuses.status, 'OFFLINE'))
}

export async function shutdownPresence() {
  shuttingDown = true
  shutdownCalls(io)
  for (const [userId] of userSockets) {
    clearStateTimer(userId)
    await persistPresence(userId, 'OFFLINE', new Date())
  }
  userSockets.clear()
  disconnectTimes.clear()
  for (const socket of io.sockets.sockets.values()) socket.disconnect(true)
}
