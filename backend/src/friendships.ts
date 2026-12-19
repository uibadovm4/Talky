import { and, eq, or } from 'drizzle-orm'
import { db } from './db.js'
import { blockedUsers, friendRequests, friendships } from './schema.js'

export type FriendRelationship = 'NONE' | 'FRIENDS' | 'REQUEST_SENT' | 'REQUEST_RECEIVED' | 'BLOCKED_BY_YOU' | 'BLOCKED_YOU'

export function canonicalPair(firstId: string, secondId: string) {
  const [userOneId, userTwoId] = [firstId, secondId].sort()
  return { userOneId, userTwoId }
}

export function friendPairKey(firstId: string, secondId: string) {
  const { userOneId, userTwoId } = canonicalPair(firstId, secondId)
  return `${userOneId}:${userTwoId}`
}

export async function getFriendRelationship(viewerId: string, targetId: string) {
  const pair = canonicalPair(viewerId, targetId)
  const pairKey = friendPairKey(viewerId, targetId)
  const [friendship] = await db.select({ id: friendships.id }).from(friendships)
    .where(and(eq(friendships.userOneId, pair.userOneId), eq(friendships.userTwoId, pair.userTwoId))).limit(1)
  const [request] = await db.select({
    id: friendRequests.id,
    senderId: friendRequests.senderId,
    status: friendRequests.status,
  }).from(friendRequests).where(eq(friendRequests.pairKey, pairKey)).limit(1)
  const blocks = await db.select({ blockerId: blockedUsers.blockerId }).from(blockedUsers)
    .where(or(
      and(eq(blockedUsers.blockerId, viewerId), eq(blockedUsers.blockedId, targetId)),
      and(eq(blockedUsers.blockerId, targetId), eq(blockedUsers.blockedId, viewerId)),
    ))
  const blockedByYou = blocks.some((block) => block.blockerId === viewerId)
  const blockedYou = blocks.some((block) => block.blockerId === targetId)
  if (friendship) return { status: 'FRIENDS' as const, requestId: null }
  if (blockedByYou) return { status: 'BLOCKED_BY_YOU' as const, requestId: null }
  if (blockedYou) return { status: 'BLOCKED_YOU' as const, requestId: null }
  if (request?.status === 'PENDING') {
    return {
      status: request.senderId === viewerId ? 'REQUEST_SENT' as const : 'REQUEST_RECEIVED' as const,
      requestId: request.id,
    }
  }
  return { status: 'NONE' as const, requestId: null }
}
