import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { randomUUID } from 'node:crypto'
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { z } from 'zod'
import { db } from '../db.js'
import { requireAuth } from '../auth.js'
import { HttpError } from '../errors.js'
import { canonicalPair, friendPairKey } from '../friendships.js'
import { blockedUsers, friendRequests, friendships, userStatuses, users } from '../schema.js'

export const friendsRouter = Router()
const requestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false })
const searchSchema = z.string().trim().min(2).max(24).regex(/^[a-zA-Z0-9_]+$/, 'Kullanıcı adıyla arama yapın.')
const sendRequestSchema = z.object({ userId: z.string().min(1) })

function routeParam(value: string | string[] | undefined) {
  return typeof value === 'string' ? value : value?.[0] ?? ''
}

friendsRouter.use(requireAuth)

friendsRouter.get('/search', async (request, response, next) => {
  try {
    const query = searchSchema.parse(request.query.q)
    const viewerId = request.user!.id
    const matchingUsers = await db.select({
      id: users.id,
      username: users.username,
      avatarUrl: users.avatarUrl,
      bio: users.bio,
      createdAt: users.createdAt,
      presence: userStatuses.status,
      lastSeen: userStatuses.lastSeen,
    }).from(users)
      .leftJoin(userStatuses, eq(userStatuses.userId, users.id))
      .where(and(
        ne(users.id, viewerId),
        sql`instr(lower(${users.username}), ${query.toLowerCase()}) > 0`,
        notExists(db.select({ id: blockedUsers.id }).from(blockedUsers)
          .where(and(eq(blockedUsers.blockerId, users.id), eq(blockedUsers.blockedId, viewerId)))),
      ))
      .orderBy(asc(users.username))
      .limit(20)

    const ids = matchingUsers.map((user) => user.id)
    const pairKeys = ids.map((id) => friendPairKey(viewerId, id))
    const [friendRows, requestRows, blockRows] = ids.length ? await Promise.all([
      db.select().from(friendships).where(or(
        and(eq(friendships.userOneId, viewerId), inArray(friendships.userTwoId, ids)),
        and(eq(friendships.userTwoId, viewerId), inArray(friendships.userOneId, ids)),
      )),
      db.select().from(friendRequests).where(and(
        inArray(friendRequests.pairKey, pairKeys),
        eq(friendRequests.status, 'PENDING'),
      )),
      db.select().from(blockedUsers).where(or(
        and(eq(blockedUsers.blockerId, viewerId), inArray(blockedUsers.blockedId, ids)),
        and(eq(blockedUsers.blockedId, viewerId), inArray(blockedUsers.blockerId, ids)),
      )),
    ]) : [[], [], []]
    const friendIds = new Set(friendRows.map((friendship) => friendship.userOneId === viewerId ? friendship.userTwoId : friendship.userOneId))
    const requestMap = new Map(requestRows.map((friendRequest) => [friendRequest.pairKey, friendRequest]))
    const blockMap = new Map(blockRows.map((block) => [block.blockerId === viewerId ? block.blockedId : block.blockerId, block.blockerId]))

    response.json({
      users: matchingUsers.map((user) => {
        const requestRow = requestMap.get(friendPairKey(viewerId, user.id))
        const blockedBy = blockMap.get(user.id)
        const relationship = friendIds.has(user.id)
          ? 'FRIENDS'
          : blockedBy === viewerId
            ? 'BLOCKED_BY_YOU'
            : blockedBy
              ? 'BLOCKED_YOU'
              : requestRow
                ? requestRow.senderId === viewerId ? 'REQUEST_SENT' : 'REQUEST_RECEIVED'
                : 'NONE'
        return {
          ...user,
          presence: user.presence ?? 'OFFLINE',
          relationship,
          requestId: requestRow?.id ?? null,
        }
      }),
    })
  } catch (error) {
    next(error)
  }
})

async function listRequests(userId: string, direction: 'incoming' | 'outgoing') {
  const counterpart = alias(users, direction === 'incoming' ? 'sender' : 'receiver')
  const senderCondition = direction === 'incoming'
    ? eq(friendRequests.receiverId, userId)
    : eq(friendRequests.senderId, userId)
  const counterpartId = direction === 'incoming' ? friendRequests.senderId : friendRequests.receiverId
  const rows = await db.select({
    id: friendRequests.id,
    createdAt: friendRequests.createdAt,
    user: {
      id: counterpart.id,
      username: counterpart.username,
      avatarUrl: counterpart.avatarUrl,
      bio: counterpart.bio,
      presence: userStatuses.status,
      lastSeen: userStatuses.lastSeen,
    },
  }).from(friendRequests)
    .innerJoin(counterpart, eq(counterpart.id, counterpartId))
    .leftJoin(userStatuses, eq(userStatuses.userId, counterpart.id))
    .where(and(senderCondition, eq(friendRequests.status, 'PENDING')))
    .orderBy(desc(friendRequests.createdAt))
  return rows.map(({ user, ...requestRow }) => ({
    ...requestRow,
    user: { ...user, presence: user.presence ?? 'OFFLINE' },
  }))
}

friendsRouter.get('/requests/incoming', async (request, response, next) => {
  try {
    response.json({ requests: await listRequests(request.user!.id, 'incoming') })
  } catch (error) {
    next(error)
  }
})

friendsRouter.get('/requests/outgoing', async (request, response, next) => {
  try {
    response.json({ requests: await listRequests(request.user!.id, 'outgoing') })
  } catch (error) {
    next(error)
  }
})

friendsRouter.post('/requests', requestLimiter, async (request, response, next) => {
  try {
    const { userId: receiverId } = sendRequestSchema.parse(request.body)
    const senderId = request.user!.id
    if (receiverId === senderId) throw new HttpError(400, 'Kendine arkadaşlık isteği gönderemezsin.')
    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, receiverId)).limit(1)
    if (!target) throw new HttpError(404, 'Kullanıcı bulunamadı.')
    const pair = canonicalPair(senderId, receiverId)
    const pairKey = friendPairKey(senderId, receiverId)

    const friendRequest = await db.transaction(async (transaction) => {
      const [block] = await transaction.select({ id: blockedUsers.id }).from(blockedUsers).where(or(
        and(eq(blockedUsers.blockerId, senderId), eq(blockedUsers.blockedId, receiverId)),
        and(eq(blockedUsers.blockerId, receiverId), eq(blockedUsers.blockedId, senderId)),
      )).limit(1)
      if (block) throw new HttpError(403, 'Bu kullanıcıyla işlem yapılamıyor; taraflardan biri diğerini engellemiş.')
      const [friendship] = await transaction.select({ id: friendships.id }).from(friendships)
        .where(and(eq(friendships.userOneId, pair.userOneId), eq(friendships.userTwoId, pair.userTwoId))).limit(1)
      if (friendship) throw new HttpError(409, 'Bu kullanıcı zaten arkadaş listende.')

      const [existing] = await transaction.select().from(friendRequests)
        .where(eq(friendRequests.pairKey, pairKey)).limit(1)
      if (existing?.status === 'PENDING') {
        throw new HttpError(409, existing.senderId === senderId
          ? 'Arkadaşlık isteği zaten gönderildi.'
          : 'Bu kullanıcıdan gelen isteği önce yanıtlamalısın.')
      }

      if (existing) {
        const [updated] = await transaction.update(friendRequests)
          .set({ senderId, receiverId, status: 'PENDING', createdAt: new Date(), updatedAt: new Date() })
          .where(eq(friendRequests.id, existing.id)).returning()
        return updated
      }
      const [created] = await transaction.insert(friendRequests).values({
        id: randomUUID(), senderId, receiverId, pairKey,
      }).returning()
      return created
    })
    response.status(201).json({ request: friendRequest })
  } catch (error) {
    next(error)
  }
})

friendsRouter.post('/requests/:requestId/accept', async (request, response, next) => {
  try {
    const receiverId = request.user!.id
    const [friendRequest] = await db.select().from(friendRequests).where(and(
      eq(friendRequests.id, routeParam(request.params.requestId)),
      eq(friendRequests.receiverId, receiverId),
      eq(friendRequests.status, 'PENDING'),
    )).limit(1)
    if (!friendRequest) throw new HttpError(404, 'Bekleyen arkadaşlık isteği bulunamadı.')
    const pair = canonicalPair(friendRequest.senderId, friendRequest.receiverId)
    const friendship = await db.transaction(async (transaction) => {
      const [block] = await transaction.select({ id: blockedUsers.id }).from(blockedUsers).where(or(
        and(eq(blockedUsers.blockerId, friendRequest.senderId), eq(blockedUsers.blockedId, receiverId)),
        and(eq(blockedUsers.blockerId, receiverId), eq(blockedUsers.blockedId, friendRequest.senderId)),
      )).limit(1)
      if (block) throw new HttpError(403, 'Bu kullanıcıyla işlem yapılamıyor; taraflardan biri diğerini engellemiş.')
      const claimed = await transaction.update(friendRequests).set({ status: 'ACCEPTED', updatedAt: new Date() })
        .where(and(
          eq(friendRequests.id, friendRequest.id),
          eq(friendRequests.receiverId, receiverId),
          eq(friendRequests.status, 'PENDING'),
        )).returning({ id: friendRequests.id })
      if (claimed.length !== 1) throw new HttpError(409, 'Bu arkadaşlık isteği artık beklemede değil.')
      const [created] = await transaction.insert(friendships).values({
        id: randomUUID(), ...pair,
      }).returning()
      return created
    })
    response.json({ friendship })
  } catch (error) {
    next(error)
  }
})

friendsRouter.post('/requests/:requestId/reject', async (request, response, next) => {
  try {
    const result = await db.update(friendRequests).set({ status: 'REJECTED', updatedAt: new Date() }).where(and(
      eq(friendRequests.id, routeParam(request.params.requestId)),
      eq(friendRequests.receiverId, request.user!.id),
      eq(friendRequests.status, 'PENDING'),
    )).returning({ id: friendRequests.id })
    if (!result.length) throw new HttpError(404, 'Bekleyen arkadaşlık isteği bulunamadı.')
    response.json({ message: 'Arkadaşlık isteği reddedildi.' })
  } catch (error) {
    next(error)
  }
})

friendsRouter.delete('/requests/:requestId', async (request, response, next) => {
  try {
    const result = await db.update(friendRequests).set({ status: 'CANCELED', updatedAt: new Date() }).where(and(
      eq(friendRequests.id, routeParam(request.params.requestId)),
      eq(friendRequests.senderId, request.user!.id),
      eq(friendRequests.status, 'PENDING'),
    )).returning({ id: friendRequests.id })
    if (!result.length) throw new HttpError(404, 'İptal edilebilecek gönderilmiş istek bulunamadı.')
    response.status(204).end()
  } catch (error) {
    next(error)
  }
})

friendsRouter.get('/', async (request, response, next) => {
  try {
    const query = typeof request.query.q === 'string' ? request.query.q.trim() : ''
    if (query.length > 24) throw new HttpError(400, 'Arkadaş araması en fazla 24 karakter olabilir.')
    const userId = request.user!.id
    const firstUser = alias(users, 'friend_user_one')
    const secondUser = alias(users, 'friend_user_two')
    const firstStatus = alias(userStatuses, 'friend_status_one')
    const secondStatus = alias(userStatuses, 'friend_status_two')
    const rows = await db.select({
      userOneId: friendships.userOneId,
      userTwoId: friendships.userTwoId,
      userOne: {
        id: firstUser.id, username: firstUser.username, avatarUrl: firstUser.avatarUrl,
        bio: firstUser.bio, createdAt: firstUser.createdAt, presence: firstStatus.status, lastSeen: firstStatus.lastSeen,
      },
      userTwo: {
        id: secondUser.id, username: secondUser.username, avatarUrl: secondUser.avatarUrl,
        bio: secondUser.bio, createdAt: secondUser.createdAt, presence: secondStatus.status, lastSeen: secondStatus.lastSeen,
      },
    }).from(friendships)
      .innerJoin(firstUser, eq(firstUser.id, friendships.userOneId))
      .innerJoin(secondUser, eq(secondUser.id, friendships.userTwoId))
      .leftJoin(firstStatus, eq(firstStatus.userId, firstUser.id))
      .leftJoin(secondStatus, eq(secondStatus.userId, secondUser.id))
      .where(and(
        or(eq(friendships.userOneId, userId), eq(friendships.userTwoId, userId)),
        query ? sql`instr(lower(case when ${friendships.userOneId} = ${userId} then ${secondUser.username} else ${firstUser.username} end), ${query.toLowerCase()}) > 0` : undefined,
      ))
    const friends = rows.map((row) => row.userOneId === userId ? row.userTwo : row.userOne)
      .sort((first, second) => first.username.localeCompare(second.username, 'tr', { sensitivity: 'base' }))
      .map((user) => ({ ...user, presence: user.presence ?? 'OFFLINE' }))
    response.json({ friends })
  } catch (error) {
    next(error)
  }
})

friendsRouter.delete('/:friendId', async (request, response, next) => {
  try {
    const userId = request.user!.id
    const friendId = routeParam(request.params.friendId)
    if (userId === friendId) throw new HttpError(400, 'Bu işlem geçersiz.')
    const pair = canonicalPair(userId, friendId)
    await db.transaction(async (transaction) => {
      const removed = await transaction.delete(friendships).where(and(
        eq(friendships.userOneId, pair.userOneId),
        eq(friendships.userTwoId, pair.userTwoId),
      )).returning({ id: friendships.id })
      if (!removed.length) throw new HttpError(404, 'Arkadaşlık bulunamadı.')
      await transaction.update(friendRequests).set({ status: 'CANCELED', updatedAt: new Date() }).where(and(
        eq(friendRequests.pairKey, friendPairKey(userId, friendId)),
        eq(friendRequests.status, 'ACCEPTED'),
      ))
    })
    response.status(204).end()
  } catch (error) {
    next(error)
  }
})

friendsRouter.get('/blocked', async (request, response, next) => {
  try {
    const rows = await db.select({
      id: users.id,
      username: users.username,
      avatarUrl: users.avatarUrl,
      bio: users.bio,
      presence: userStatuses.status,
      lastSeen: userStatuses.lastSeen,
    }).from(blockedUsers)
      .innerJoin(users, eq(users.id, blockedUsers.blockedId))
      .leftJoin(userStatuses, eq(userStatuses.userId, users.id))
      .where(eq(blockedUsers.blockerId, request.user!.id))
      .orderBy(desc(blockedUsers.createdAt))
    response.json({ users: rows.map((user) => ({ ...user, presence: user.presence ?? 'OFFLINE' })) })
  } catch (error) {
    next(error)
  }
})

friendsRouter.post('/blocked/:userId', requestLimiter, async (request, response, next) => {
  try {
    const blockerId = request.user!.id
    const blockedId = routeParam(request.params.userId)
    if (blockerId === blockedId) throw new HttpError(400, 'Kendini engelleyemezsin.')
    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, blockedId)).limit(1)
    if (!target) throw new HttpError(404, 'Kullanıcı bulunamadı.')
    const pair = canonicalPair(blockerId, blockedId)
    await db.transaction(async (transaction) => {
      const [existingBlock] = await transaction.select({ id: blockedUsers.id }).from(blockedUsers)
        .where(and(eq(blockedUsers.blockerId, blockerId), eq(blockedUsers.blockedId, blockedId))).limit(1)
      if (!existingBlock) await transaction.insert(blockedUsers).values({
        id: randomUUID(), blockerId, blockedId,
      })
      await transaction.delete(friendships).where(and(
        eq(friendships.userOneId, pair.userOneId),
        eq(friendships.userTwoId, pair.userTwoId),
      ))
      await transaction.update(friendRequests).set({ status: 'CANCELED', updatedAt: new Date() }).where(and(
        eq(friendRequests.pairKey, friendPairKey(blockerId, blockedId)),
        eq(friendRequests.status, 'PENDING'),
      ))
    })
    response.json({ message: 'Kullanıcı engellendi.' })
  } catch (error) {
    next(error)
  }
})

friendsRouter.delete('/blocked/:userId', async (request, response, next) => {
  try {
    const result = await db.delete(blockedUsers).where(and(
      eq(blockedUsers.blockerId, request.user!.id),
      eq(blockedUsers.blockedId, routeParam(request.params.userId)),
    )).returning({ id: blockedUsers.id })
    if (!result.length) throw new HttpError(404, 'Engellenen kullanıcı bulunamadı.')
    response.status(204).end()
  } catch (error) {
    next(error)
  }
})
