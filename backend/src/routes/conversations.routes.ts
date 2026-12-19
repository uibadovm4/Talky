import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { randomUUID } from 'node:crypto'
import { and, desc, eq, gt, inArray, isNotNull, lte, ne, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { z } from 'zod'
import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3'
import { requireAuth } from '../auth.js'
import { config } from '../config.js'
import { db } from '../db.js'
import { HttpError } from '../errors.js'
import { getUploadType, sanitizeFileName, validateUploadedBytes } from '../media.js'
import { createUploadPost, getStorageClient } from '../storage.js'
import {
  attachments,
  blockedUsers,
  conversationMembers,
  conversations,
  messages,
  uploadIntents,
  userStatuses,
  users,
} from '../schema.js'

export const conversationsRouter = Router()
const uploadLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false })
const directSchema = z.object({ userId: z.uuid() })
const messageSchema = z.object({ body: z.string().trim().min(1).max(4000) })
const uploadSchema = z.object({
  fileName: z.string().min(1).max(300),
  mimeType: z.string().trim().min(1).max(160).transform((mimeType) => mimeType.toLowerCase()),
  sizeBytes: z.number().int().positive(),
  durationMs: z.number().int().min(0).max(4 * 60 * 60 * 1000).optional(),
})

function routeParam(value: string | string[] | undefined) {
  return typeof value === 'string' ? value : value?.[0] ?? ''
}

function directPairKey(firstId: string, secondId: string) {
  return [firstId, secondId].sort().join(':')
}

async function assertCanMessage(userId: string, peerId: string) {
  if (userId === peerId) throw new HttpError(400, 'Kendinle sohbet başlatamazsın.')
  const [block] = await db.select({ id: blockedUsers.id }).from(blockedUsers)
    .where(or(
      and(eq(blockedUsers.blockerId, userId), eq(blockedUsers.blockedId, peerId)),
      and(eq(blockedUsers.blockerId, peerId), eq(blockedUsers.blockedId, userId)),
    )).limit(1)
  if (block) throw new HttpError(403, 'Bu kullanıcıyla iletişim kuramazsın.')
}

async function assertConversationMember(conversationId: string, userId: string) {
  const [membership] = await db.select({ id: conversationMembers.id })
    .from(conversationMembers)
    .where(and(
      eq(conversationMembers.conversationId, conversationId),
      eq(conversationMembers.userId, userId),
    )).limit(1)
  if (!membership) throw new HttpError(404, 'Sohbet bulunamadı.')
}

async function assertConversationCanSend(conversationId: string, userId: string) {
  await assertConversationMember(conversationId, userId)
  const [peer] = await db.select({ userId: conversationMembers.userId })
    .from(conversationMembers)
    .where(and(
      eq(conversationMembers.conversationId, conversationId),
      ne(conversationMembers.userId, userId),
    )).limit(1)
  if (!peer) throw new HttpError(404, 'Sohbet bulunamadı.')
  await assertCanMessage(userId, peer.userId)
}

async function loadMessages(conversationId: string, userId: string) {
  await assertConversationMember(conversationId, userId)
  const rows = await db.select().from(messages)
    .where(and(eq(messages.conversationId, conversationId), sql`${messages.deletedAt} is null`))
    .orderBy(desc(messages.createdAt))
    .limit(100)
  const orderedRows = rows.reverse()
  const messageIds = orderedRows.map((message) => message.id)
  const attachmentRows = messageIds.length
    ? await db.select({
      id: attachments.id,
      messageId: attachments.messageId,
      fileName: attachments.fileName,
      mimeType: attachments.mimeType,
      mediaType: attachments.mediaType,
      sizeBytes: attachments.sizeBytes,
      durationMs: attachments.durationMs,
      createdAt: attachments.createdAt,
    }).from(attachments).where(inArray(attachments.messageId, messageIds))
    : []
  const attachmentMap = new Map<string, typeof attachmentRows>()
  for (const attachment of attachmentRows) {
    const existing = attachmentMap.get(attachment.messageId) ?? []
    existing.push(attachment)
    attachmentMap.set(attachment.messageId, existing)
  }
  return orderedRows.map((message) => ({
    ...message,
    attachments: attachmentMap.get(message.id) ?? [],
    outgoing: message.senderId === userId,
  }))
}

conversationsRouter.use(requireAuth)

conversationsRouter.get('/', async (request, response, next) => {
  try {
    const userId = request.user!.id
    const ownMember = alias(conversationMembers, 'own_member')
    const peerMember = alias(conversationMembers, 'peer_member')
    const peerUser = alias(users, 'peer_user')
    const peerStatus = alias(userStatuses, 'peer_status')
    const rows = await db.select({
      id: conversations.id,
      updatedAt: conversations.updatedAt,
      peerId: peerUser.id,
      username: peerUser.username,
      avatarUrl: peerUser.avatarUrl,
      presence: peerStatus.status,
      lastSeen: peerStatus.lastSeen,
    }).from(conversations)
      .innerJoin(ownMember, eq(ownMember.conversationId, conversations.id))
      .innerJoin(peerMember, and(
        eq(peerMember.conversationId, conversations.id),
        ne(peerMember.userId, userId),
      ))
      .innerJoin(peerUser, eq(peerUser.id, peerMember.userId))
      .leftJoin(peerStatus, eq(peerStatus.userId, peerUser.id))
      .where(and(eq(ownMember.userId, userId), isNotNull(conversations.directKey)))
      .orderBy(desc(conversations.updatedAt))
      .limit(100)

    const conversationIds = rows.map((row) => row.id)
    const latestMessages = db.select({
      conversationId: messages.conversationId,
      latestCreatedAt: sql<Date>`max(${messages.createdAt})`.as('latest_created_at'),
    }).from(messages)
      .where(and(inArray(messages.conversationId, conversationIds), sql`${messages.deletedAt} is null`))
      .groupBy(messages.conversationId)
      .as('latest_messages')
    const messageRows = conversationIds.length
      ? await db.select({
        conversationId: messages.conversationId,
        body: messages.body,
        createdAt: messages.createdAt,
      }).from(messages)
        .innerJoin(latestMessages, and(
          eq(messages.conversationId, latestMessages.conversationId),
          eq(messages.createdAt, latestMessages.latestCreatedAt),
        ))
        .orderBy(desc(messages.createdAt))
      : []
    const latestByConversation = new Map<string, typeof messageRows[number]>()
    for (const message of messageRows) {
      if (!latestByConversation.has(message.conversationId)) latestByConversation.set(message.conversationId, message)
    }

    response.json({
      conversations: rows.map((row) => {
        const latest = latestByConversation.get(row.id)
        return {
          id: row.id,
          peerId: row.peerId,
          name: row.username,
          initials: row.username.slice(0, 2).toUpperCase(),
          avatarUrl: row.avatarUrl,
          presence: row.presence ?? 'OFFLINE',
          online: row.presence === 'ONLINE',
          color: '#d9c5ff',
          preview: latest?.body || (latest ? 'Dosya eki' : 'Henüz mesaj yok'),
          time: latest?.createdAt ?? row.updatedAt,
          lastSeen: row.lastSeen,
          unread: 0,
        }
      }),
    })
  } catch (error) {
    next(error)
  }
})

conversationsRouter.post('/direct', async (request, response, next) => {
  try {
    const { userId: peerId } = directSchema.parse(request.body)
    const userId = request.user!.id
    await assertCanMessage(userId, peerId)
    const directKey = directPairKey(userId, peerId)

    const conversation = await db.transaction(async (tx) => {
      await tx.insert(conversations).values({
        id: randomUUID(),
        directKey,
      }).onConflictDoNothing({ target: conversations.directKey })

      const [saved] = await tx.select().from(conversations)
        .where(eq(conversations.directKey, directKey)).limit(1)
      if (!saved) throw new Error('Direct conversation could not be created.')

      await tx.insert(conversationMembers).values([
        { id: randomUUID(), conversationId: saved.id, userId },
        { id: randomUUID(), conversationId: saved.id, userId: peerId },
      ]).onConflictDoNothing()
      return saved
    })

    response.json({ conversation })
  } catch (error) {
    next(error)
  }
})

conversationsRouter.get('/:conversationId/messages', async (request, response, next) => {
  try {
    const conversationId = z.uuid().parse(routeParam(request.params.conversationId))
    response.json({ messages: await loadMessages(conversationId, request.user!.id) })
  } catch (error) {
    next(error)
  }
})

conversationsRouter.post('/:conversationId/messages', async (request, response, next) => {
  try {
    const conversationId = z.uuid().parse(routeParam(request.params.conversationId))
    const { body } = messageSchema.parse(request.body)
    const userId = request.user!.id
    await assertConversationCanSend(conversationId, userId)

    const messageId = randomUUID()
    await db.transaction(async (tx) => {
      await tx.insert(messages).values({ id: messageId, conversationId, senderId: userId, body })
      await tx.update(conversations).set({ updatedAt: new Date() })
        .where(eq(conversations.id, conversationId))
    })
    const [saved] = await loadMessages(conversationId, userId)
      .then((items) => items.filter((item) => item.id === messageId))
    if (!saved) throw new Error('Saved message could not be reloaded.')
    response.status(201).json({ message: saved })
  } catch (error) {
    next(error)
  }
})

conversationsRouter.post('/:conversationId/uploads', uploadLimiter, async (request, response, next) => {
  try {
    const conversationId = z.uuid().parse(routeParam(request.params.conversationId))
    const input = uploadSchema.parse(request.body)
    if (input.sizeBytes > config.UPLOAD_MAX_FILE_BYTES) {
      throw new HttpError(413, `Dosya boyutu en fazla ${Math.floor(config.UPLOAD_MAX_FILE_BYTES / 1024 / 1024)} MB olabilir.`)
    }
    await assertConversationCanSend(conversationId, request.user!.id)

    const fileName = sanitizeFileName(input.fileName)
    const fileType = getUploadType(fileName, input.mimeType)
    const mediaType = fileType.mediaType
    const durationMs = mediaType === 'audio' ? input.durationMs ?? null : null
    const uploadId = randomUUID()
    const storageKey = `${config.STORAGE_PREFIX}/pending/${request.user!.id}/${uploadId}`
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000)
    const upload = await createUploadPost(storageKey, uploadId, input.mimeType, input.sizeBytes)

    await db.transaction(async (tx) => {
      await tx.delete(uploadIntents).where(and(
        eq(uploadIntents.userId, request.user!.id),
        lte(uploadIntents.expiresAt, new Date()),
      ))
      const [storedTotal] = await tx.select({
        total: sql<number>`coalesce(sum(${attachments.sizeBytes}), 0)`,
      }).from(attachments)
        .innerJoin(messages, eq(messages.id, attachments.messageId))
        .innerJoin(conversationMembers, and(
          eq(conversationMembers.conversationId, messages.conversationId),
          eq(conversationMembers.userId, request.user!.id),
        ))
      const [pendingTotal] = await tx.select({
        total: sql<number>`coalesce(sum(${uploadIntents.sizeBytes}), 0)`,
      }).from(uploadIntents).where(and(
        eq(uploadIntents.userId, request.user!.id),
        gt(uploadIntents.expiresAt, new Date()),
      ))
      if ((storedTotal?.total ?? 0) + (pendingTotal?.total ?? 0) + input.sizeBytes > config.UPLOAD_USER_QUOTA_BYTES) {
        throw new HttpError(413, 'Hesabının dosya depolama kotası dolu.')
      }

      await tx.insert(uploadIntents).values({
        id: uploadId,
        userId: request.user!.id,
        conversationId,
        fileName,
        mimeType: input.mimeType,
        mediaType,
        sizeBytes: input.sizeBytes,
        storageKey,
        durationMs,
        expiresAt,
      })
    })

    response.status(201).json({ uploadId, upload, expiresAt, maxFileBytes: config.UPLOAD_MAX_FILE_BYTES })
  } catch (error) {
    next(error)
  }
})

conversationsRouter.post('/:conversationId/uploads/:uploadId/complete', async (request, response, next) => {
  try {
    const conversationId = z.uuid().parse(routeParam(request.params.conversationId))
    const uploadId = z.uuid().parse(routeParam(request.params.uploadId))
    const userId = request.user!.id
    await assertConversationCanSend(conversationId, userId)
    const [intent] = await db.select().from(uploadIntents).where(and(
      eq(uploadIntents.id, uploadId),
      eq(uploadIntents.userId, userId),
      eq(uploadIntents.conversationId, conversationId),
    )).limit(1)
    if (!intent || intent.expiresAt <= new Date()) throw new HttpError(410, 'Dosya yükleme oturumu sona erdi. Lütfen yeniden deneyin.')

    const { client: storageClient, bucket } = getStorageClient()
    const head = await storageClient.send(new HeadObjectCommand({ Bucket: bucket, Key: intent.storageKey }))
    if (!head.ContentLength || head.ContentLength !== intent.sizeBytes || head.ContentType !== intent.mimeType) {
      throw new HttpError(400, 'Yüklenen dosyanın boyutu veya türü doğrulanamadı.')
    }
    const object = await storageClient.send(new GetObjectCommand({ Bucket: bucket, Key: intent.storageKey }))
    if (!object.Body) throw new HttpError(400, 'Yüklenen dosyanın içeriği okunamadı.')
    const bytes = await object.Body.transformToByteArray()
    if (bytes.byteLength !== intent.sizeBytes) throw new HttpError(400, 'Yüklenen dosyanın boyutu doğrulanamadı.')
    const actualMediaType = await validateUploadedBytes(intent.fileName, intent.mimeType, bytes)
    if (actualMediaType !== intent.mediaType) throw new HttpError(415, 'Yüklenen dosyanın içerik türü doğrulanamadı.')

    const messageId = randomUUID()
    const attachmentId = randomUUID()
    const permanentKey = `${config.STORAGE_PREFIX}/media/${userId}/${attachmentId}`
    await storageClient.send(new CopyObjectCommand({
      Bucket: bucket,
      CopySource: `${bucket}/${intent.storageKey.split('/').map(encodeURIComponent).join('/')}`,
      Key: permanentKey,
      ContentType: intent.mimeType,
      MetadataDirective: 'REPLACE',
    }))

    try {
      await db.transaction(async (tx) => {
        await tx.insert(messages).values({
          id: messageId,
          conversationId,
          senderId: userId,
          body: '',
        })
        await tx.insert(attachments).values({
          id: attachmentId,
          messageId,
          fileName: intent.fileName,
          mimeType: intent.mimeType,
          mediaType: intent.mediaType,
          sizeBytes: intent.sizeBytes,
          storageKey: permanentKey,
          durationMs: intent.durationMs,
        })
        await tx.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, conversationId))
        await tx.delete(uploadIntents).where(eq(uploadIntents.id, uploadId))
      })
    } catch (error) {
      await storageClient.send(new DeleteObjectCommand({ Bucket: bucket, Key: permanentKey })).catch((cleanupError) => {
        console.error('Failed to remove a file after its message transaction failed:', cleanupError)
      })
      throw error
    }
    await storageClient.send(new DeleteObjectCommand({ Bucket: bucket, Key: intent.storageKey })).catch((error: unknown) => {
      console.error('Failed to remove a completed upload object:', error)
    })

    const [message] = await loadMessages(conversationId, userId)
      .then((items) => items.filter((item) => item.id === messageId))
    if (!message) throw new Error('Saved attachment message could not be reloaded.')
    response.status(201).json({ message })
  } catch (error) {
    next(error)
  }
})

conversationsRouter.delete('/:conversationId/uploads/:uploadId', async (request, response, next) => {
  try {
    const conversationId = z.uuid().parse(routeParam(request.params.conversationId))
    const uploadId = z.uuid().parse(routeParam(request.params.uploadId))
    const [intent] = await db.select().from(uploadIntents).where(and(
      eq(uploadIntents.id, uploadId),
      eq(uploadIntents.userId, request.user!.id),
      eq(uploadIntents.conversationId, conversationId),
    )).limit(1)
    if (!intent) {
      response.status(204).end()
      return
    }
    const { client: storageClient, bucket } = getStorageClient()
    await storageClient.send(new DeleteObjectCommand({ Bucket: bucket, Key: intent.storageKey }))
    await db.delete(uploadIntents).where(eq(uploadIntents.id, intent.id))
    response.status(204).end()
  } catch (error) {
    next(error)
  }
})
