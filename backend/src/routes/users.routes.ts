import { Router } from 'express'
import { requireAuth } from '../auth.js'
import { HttpError } from '../errors.js'
import { getFriendRelationship } from '../friendships.js'
import { and, eq } from 'drizzle-orm'
import { db } from '../db.js'
import { blockedUsers, userStatuses, users } from '../schema.js'

export const usersRouter = Router()
usersRouter.use(requireAuth)

usersRouter.get('/:userId', async (request, response, next) => {
  try {
    const userId = typeof request.params.userId === 'string' ? request.params.userId : request.params.userId?.[0] ?? ''
    const [user] = await db.select({
      id: users.id,
      username: users.username,
      avatarUrl: users.avatarUrl,
      bio: users.bio,
      createdAt: users.createdAt,
      presence: userStatuses.status,
      lastSeen: userStatuses.lastSeen,
    }).from(users)
      .leftJoin(userStatuses, eq(userStatuses.userId, users.id))
      .where(eq(users.id, userId)).limit(1)
    if (!user) throw new HttpError(404, 'Kullanıcı bulunamadı.')
    const [blocked] = await db.select({ id: blockedUsers.id }).from(blockedUsers)
      .where(and(eq(blockedUsers.blockerId, user.id), eq(blockedUsers.blockedId, request.user!.id))).limit(1)
    if (blocked) throw new HttpError(404, 'Kullanıcı bulunamadı.')
    const relationship = await getFriendRelationship(request.user!.id, user.id)
    response.json({
      user: {
        id: user.id,
        username: user.username,
        avatarUrl: user.avatarUrl,
        bio: user.bio,
        createdAt: user.createdAt,
        presence: user.presence ?? 'OFFLINE',
        lastSeen: user.lastSeen,
        relationship: relationship.status,
        requestId: relationship.requestId,
      },
    })
  } catch (error) {
    next(error)
  }
})
