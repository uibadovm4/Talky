import { Router } from 'express'
import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3'
import { and, eq } from 'drizzle-orm'
import { Readable } from 'node:stream'
import { requireAuth } from '../auth.js'
import { db } from '../db.js'
import { HttpError } from '../errors.js'
import { attachments, conversationMembers, messages } from '../schema.js'
import { getStorageClient } from '../storage.js'

export const attachmentsRouter = Router()
attachmentsRouter.use(requireAuth)

function parseRange(value: string | undefined, size: number) {
  if (!value) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match || (!match[1] && !match[2])) return undefined
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[2] && match[1] ? Number(match[2]) : size - 1
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= size) return undefined
  return { start, end: Math.min(end, size - 1) }
}

function setDownloadHeaders(response: import('express').Response, fileName: string, mimeType: string, mediaType: string, size: number) {
  const fallback = fileName.replace(/[^\x20-\x7e]|["\\;]/g, '_')
  const disposition = ['image', 'video', 'audio'].includes(mediaType) ? 'inline' : 'attachment'
  response.setHeader('Content-Type', mimeType)
  response.setHeader('Content-Disposition', `${disposition}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`)
  response.setHeader('Content-Length', size)
  response.setHeader('Accept-Ranges', 'bytes')
  response.setHeader('Cache-Control', 'private, no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
}

attachmentsRouter.get('/:attachmentId', async (request, response, next) => {
  try {
    const [attachment] = await db.select({
      id: attachments.id,
      fileName: attachments.fileName,
      mimeType: attachments.mimeType,
      mediaType: attachments.mediaType,
      sizeBytes: attachments.sizeBytes,
      storageKey: attachments.storageKey,
      content: attachments.content,
    }).from(attachments)
      .innerJoin(messages, eq(messages.id, attachments.messageId))
      .innerJoin(conversationMembers, and(
        eq(conversationMembers.conversationId, messages.conversationId),
        eq(conversationMembers.userId, request.user!.id),
      ))
      .where(eq(attachments.id, request.params.attachmentId))
      .limit(1)
    if (!attachment) throw new HttpError(404, 'Dosya bulunamadı.')

    const range = parseRange(request.get('range'), attachment.sizeBytes)
    if (range === undefined) {
      response.setHeader('Content-Range', `bytes */${attachment.sizeBytes}`)
      response.status(416).end()
      return
    }

    const start = range?.start ?? 0
    const end = range?.end ?? attachment.sizeBytes - 1
    const contentLength = attachment.sizeBytes === 0 ? 0 : end - start + 1
    setDownloadHeaders(response, attachment.fileName, attachment.mimeType, attachment.mediaType, contentLength)
    if (range) {
      response.status(206)
      response.setHeader('Content-Range', `bytes ${start}-${end}/${attachment.sizeBytes}`)
    }
    if (request.method === 'HEAD') {
      response.end()
      return
    }

    if (attachment.content) {
      if (attachment.content.byteLength !== attachment.sizeBytes) {
        throw new HttpError(502, 'Veritabanındaki dosyanın boyutu doğrulanamadı.')
      }
      response.end(attachment.content.subarray(start, end + 1))
      return
    }

    const { client: storageClient, bucket } = getStorageClient()
    const head = await storageClient.send(new HeadObjectCommand({
      Bucket: bucket,
      Key: attachment.storageKey,
    }))
    if (head.ContentLength !== attachment.sizeBytes) {
      throw new HttpError(502, 'Dosya depolama içeriği doğrulanamadı.')
    }
    const object = await storageClient.send(new GetObjectCommand({
      Bucket: bucket,
      Key: attachment.storageKey,
      ...(range ? { Range: `bytes=${start}-${end}` } : {}),
    }))
    const body = object.Body
    if (!body) throw new HttpError(502, 'Dosya depolama içeriği okunamadı.')
    if (body instanceof Readable) {
      body.on('error', (error) => {
        if (!response.headersSent) next(error)
        else response.destroy(error)
      })
      response.on('close', () => {
        if (!response.writableEnded) body.destroy()
      })
      body.pipe(response)
    } else {
      response.end(Buffer.from(await body.transformToByteArray()))
    }
  } catch (error) {
    next(error)
  }
})
