import { randomUUID } from 'node:crypto'
import { and, eq, or } from 'drizzle-orm'
import type { Server, Socket } from 'socket.io'
import { z } from 'zod'
import { db } from './db.js'
import { blockedUsers, friendships, users } from './schema.js'
import { canonicalPair } from './friendships.js'

type CallKind = 'audio' | 'video'
type CallEndReason = 'rejected' | 'cancelled' | 'ended' | 'no-answer' | 'connection-lost'

interface CallEntry {
  id: string
  callerId: string
  calleeId: string
  callerSessionId: string
  calleeSessionId: string
  callerSocketId: string
  calleeSocketId: string
  kind: CallKind
  status: 'ringing' | 'active'
  ringTimer: NodeJS.Timeout
  reconnectTimer?: NodeJS.Timeout
}

type Ack = (result: { ok: true; callId?: string } | { ok: false; error: string }) => void

const startSchema = z.object({
  targetUserId: z.string().min(1).max(64),
  kind: z.enum(['audio', 'video']),
}).strict()

const signalSchema = z.discriminatedUnion('type', [
  z.object({
    callId: z.string().uuid(),
    type: z.literal('offer'),
    sdp: z.string().min(1).max(100_000),
  }).strict(),
  z.object({
    callId: z.string().uuid(),
    type: z.literal('answer'),
    sdp: z.string().min(1).max(100_000),
  }).strict(),
  z.object({
    callId: z.string().uuid(),
    type: z.literal('ice'),
    candidate: z.object({
      candidate: z.string().min(1).max(4096),
      sdpMid: z.string().max(256).nullable().optional(),
      sdpMLineIndex: z.number().int().min(0).max(65535).nullable().optional(),
      usernameFragment: z.string().max(256).nullable().optional(),
    }).strict(),
  }).strict(),
])

const callsById = new Map<string, CallEntry>()
const callByUser = new Map<string, string>()
const startLimits = new Map<string, { startedAt: number; count: number }>()

async function mayCall(firstId: string, secondId: string) {
  const pair = canonicalPair(firstId, secondId)
  const [friendship, block] = await Promise.all([
    db.select({ id: friendships.id }).from(friendships).where(and(
      eq(friendships.userOneId, pair.userOneId),
      eq(friendships.userTwoId, pair.userTwoId),
    )).limit(1),
    db.select({ id: blockedUsers.id }).from(blockedUsers).where(or(
      and(eq(blockedUsers.blockerId, firstId), eq(blockedUsers.blockedId, secondId)),
      and(eq(blockedUsers.blockerId, secondId), eq(blockedUsers.blockedId, firstId)),
    )).limit(1),
  ])
  return friendship.length > 0 && block.length === 0
}

function peerSocketId(call: CallEntry, userId: string) {
  return userId === call.callerId ? call.calleeSocketId : call.callerSocketId
}

function clearCall(io: Server, call: CallEntry, reason: CallEndReason) {
  clearTimeout(call.ringTimer)
  if (call.reconnectTimer) clearTimeout(call.reconnectTimer)
  callsById.delete(call.id)
  callByUser.delete(call.callerId)
  callByUser.delete(call.calleeId)
  io.to(call.callerSocketId).emit('call:ended', { callId: call.id, reason })
  io.to(call.calleeSocketId).emit('call:ended', { callId: call.id, reason })
}

function canStart(userId: string) {
  const now = Date.now()
  const current = startLimits.get(userId)
  if (!current || now - current.startedAt >= 60_000) {
    startLimits.set(userId, { startedAt: now, count: 1 })
    return true
  }
  if (current.count >= 5) return false
  current.count += 1
  return true
}

export function rebindCallSocket(io: Server, socket: Socket) {
  const callId = callByUser.get(socket.data.userId)
  const call = callId ? callsById.get(callId) : undefined
  if (!call) return

  if (call.callerId === socket.data.userId && call.callerSessionId === socket.data.sessionId) {
    call.callerSocketId = socket.id
  } else if (call.calleeId === socket.data.userId && call.calleeSessionId === socket.data.sessionId) {
    call.calleeSocketId = socket.id
  } else {
    return
  }

  const participantsConnected = io.sockets.sockets.has(call.callerSocketId)
    && io.sockets.sockets.has(call.calleeSocketId)
  if (participantsConnected && call.reconnectTimer) {
    clearTimeout(call.reconnectTimer)
    call.reconnectTimer = undefined
  }
  socket.emit('call:resumed', { callId: call.id })
  io.to(peerSocketId(call, socket.data.userId)).emit('call:peer-reconnected', { callId: call.id })
}

export function handleCallSocketDisconnect(io: Server, socket: Socket) {
  const callId = callByUser.get(socket.data.userId)
  const call = callId ? callsById.get(callId) : undefined
  if (!call) return
  const isCurrentSocket = call.callerId === socket.data.userId
    ? call.callerSocketId === socket.id
    : call.calleeSocketId === socket.id
  if (!isCurrentSocket) return

  if (call.reconnectTimer) clearTimeout(call.reconnectTimer)
  call.reconnectTimer = setTimeout(() => {
    if (callsById.get(call.id) === call) clearCall(io, call, 'connection-lost')
  }, 15_000)
}

export function shutdownCalls(io: Server) {
  for (const call of callsById.values()) clearCall(io, call, 'connection-lost')
  startLimits.clear()
}

export function registerCallHandlers(io: Server, socket: Socket) {
  socket.on('call:start', (input: unknown, acknowledge?: Ack) => {
    void (async () => {
      if (typeof acknowledge !== 'function') return
      const parsed = startSchema.safeParse(input)
      if (!parsed.success) {
        acknowledge({ ok: false, error: 'Arama isteği geçersiz.' })
        return
      }
      const { targetUserId, kind } = parsed.data
      const callerId = socket.data.userId
      if (targetUserId === callerId) {
        acknowledge({ ok: false, error: 'Kendini arayamazsın.' })
        return
      }
      if (!canStart(callerId)) {
        acknowledge({ ok: false, error: 'Çok sık arama başlattın. Biraz bekleyip tekrar dene.' })
        return
      }
      if (callByUser.has(callerId)) {
        acknowledge({ ok: false, error: 'Zaten devam eden bir araman var.' })
        return
      }
      if (!(await mayCall(callerId, targetUserId))) {
        acknowledge({ ok: false, error: 'Arama yalnızca arkadaşların arasında yapılabilir.' })
        return
      }
      const recipientSockets = await io.in(`user:${targetUserId}`).fetchSockets()
      if (callByUser.has(targetUserId)) {
        acknowledge({ ok: false, error: 'Bu kullanıcının başka bir araması devam ediyor.' })
        return
      }
      const recipientSocket = recipientSockets[0]
      if (!recipientSocket) {
        acknowledge({ ok: false, error: 'Bu kullanıcı şu anda çevrimdışı.' })
        return
      }
      const [caller] = await db.select({
        id: users.id,
        username: users.username,
        avatarUrl: users.avatarUrl,
      }).from(users).where(eq(users.id, callerId)).limit(1)
      if (!caller) {
        acknowledge({ ok: false, error: 'Arayan kullanıcı bulunamadı.' })
        return
      }

      const id = randomUUID()
      const ringTimer = setTimeout(() => {
        const activeCall = callsById.get(id)
        if (activeCall) clearCall(io, activeCall, 'no-answer')
      }, 45_000)
      const call: CallEntry = {
        id,
        callerId,
        calleeId: targetUserId,
        callerSessionId: socket.data.sessionId,
        calleeSessionId: recipientSocket.data.sessionId,
        callerSocketId: socket.id,
        calleeSocketId: recipientSocket.id,
        kind,
        status: 'ringing',
        ringTimer,
      }
      callsById.set(id, call)
      callByUser.set(callerId, id)
      callByUser.set(targetUserId, id)
      recipientSocket.emit('call:incoming', {
        callId: id,
        kind,
        from: caller,
      })
      acknowledge({ ok: true, callId: id })
    })().catch((error: unknown) => {
      console.error('Unable to start a call:', error)
      acknowledge?.({ ok: false, error: 'Arama başlatılamadı. Lütfen tekrar dene.' })
    })
  })

  socket.on('call:accept', (input: unknown, acknowledge?: Ack) => {
    void (async () => {
      const callId = typeof input === 'object' && input !== null && 'callId' in input
        ? (input as { callId?: unknown }).callId
        : undefined
      const call = typeof callId === 'string' ? callsById.get(callId) : undefined
      if (!call || call.calleeId !== socket.data.userId || call.calleeSocketId !== socket.id || call.status !== 'ringing') {
        acknowledge?.({ ok: false, error: 'Bu arama artık kullanılamıyor.' })
        return
      }
      if (!(await mayCall(call.callerId, call.calleeId))) {
        clearCall(io, call, 'ended')
        acknowledge?.({ ok: false, error: 'Arkadaşlık bağlantısı olmadığı için arama kabul edilemedi.' })
        return
      }
      call.status = 'active'
      clearTimeout(call.ringTimer)
      socket.emit('call:accepted', { callId: call.id })
      io.to(call.callerSocketId).emit('call:accepted', { callId: call.id })
      acknowledge?.({ ok: true, callId: call.id })
    })().catch((error: unknown) => {
      console.error('Unable to accept a call:', error)
      acknowledge?.({ ok: false, error: 'Arama kabul edilemedi. Lütfen tekrar dene.' })
    })
  })

  socket.on('call:reject', (input: unknown, acknowledge?: Ack) => {
    const callId = typeof input === 'object' && input !== null && 'callId' in input
      ? (input as { callId?: unknown }).callId
      : undefined
    const call = typeof callId === 'string' ? callsById.get(callId) : undefined
    if (!call || call.calleeId !== socket.data.userId || call.calleeSocketId !== socket.id || call.status !== 'ringing') {
      acknowledge?.({ ok: false, error: 'Bu arama artık kullanılamıyor.' })
      return
    }
    clearCall(io, call, 'rejected')
    acknowledge?.({ ok: true, callId: call.id })
  })

  socket.on('call:end', (input: unknown, acknowledge?: Ack) => {
    const callId = typeof input === 'object' && input !== null && 'callId' in input
      ? (input as { callId?: unknown }).callId
      : undefined
    const call = typeof callId === 'string' ? callsById.get(callId) : undefined
    if (!call || ![call.callerId, call.calleeId].includes(socket.data.userId)) {
      acknowledge?.({ ok: false, error: 'Bu arama artık kullanılamıyor.' })
      return
    }
    const reason: CallEndReason = call.status === 'ringing' && call.callerId === socket.data.userId
      ? 'cancelled'
      : 'ended'
    clearCall(io, call, reason)
    acknowledge?.({ ok: true, callId: call.id })
  })

  socket.on('call:signal', (input: unknown, acknowledge?: Ack) => {
    const parsed = signalSchema.safeParse(input)
    if (!parsed.success) {
      acknowledge?.({ ok: false, error: 'Arama sinyali geçersiz.' })
      return
    }
    const signal = parsed.data
    const call = callsById.get(signal.callId)
    const pinnedSocket = call && (call.callerId === socket.data.userId
      ? call.callerSocketId === socket.id
      : call.calleeId === socket.data.userId && call.calleeSocketId === socket.id)
    if (!call || call.status !== 'active' || !pinnedSocket) {
      acknowledge?.({ ok: false, error: 'Bu aramaya sinyal gönderme yetkin yok.' })
      return
    }
    io.to(peerSocketId(call, socket.data.userId)).emit('call:signal', {
      ...signal,
      fromUserId: socket.data.userId,
    })
    acknowledge?.({ ok: true, callId: call.id })
  })
}
