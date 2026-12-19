import assert from 'node:assert/strict'
import test from 'node:test'
import { getUploadType, sanitizeFileName, validateUploadedBytes } from '../src/media.js'
import { HttpError } from '../src/errors.js'

test('upload names are normalized and cannot contain path or control characters', () => {
  assert.equal(sanitizeFileName('..\\reports\\quarterly\r\n.pdf'), '_reports_quarterly__.pdf')
  assert.equal(sanitizeFileName('...'), 'file')
})

test('upload metadata requires an allowed extension and matching MIME type', () => {
  assert.equal(getUploadType('photo.png', 'image/png').mediaType, 'image')
  assert.equal(getUploadType('voice.webm', 'audio/webm').mediaType, 'audio')
  assert.throws(() => getUploadType('photo.png', 'text/plain'), HttpError)
  assert.throws(() => getUploadType('script.svg', 'image/svg+xml'), HttpError)
})

test('uploaded text must be valid UTF-8 and binary files must match their signatures', async () => {
  assert.equal(await validateUploadedBytes('notes.txt', 'text/plain', Buffer.from('Hello Talky\n')), 'document')
  await assert.rejects(
    validateUploadedBytes('notes.txt', 'text/plain', Buffer.from([0xff, 0x00])),
    HttpError,
  )
  await assert.rejects(
    validateUploadedBytes('photo.png', 'image/png', Buffer.from('not a PNG')),
    HttpError,
  )
  assert.equal(
    await validateUploadedBytes('photo.png', 'image/png', Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082', 'hex')),
    'image',
  )
})

test('Word and spreadsheet uploads require their document package entries', async () => {
  const zipHeader = Buffer.from('504b0304140000000000', 'hex')
  await assert.rejects(
    validateUploadedBytes('report.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', Buffer.concat([zipHeader, Buffer.from('not-a-word-file')])),
    HttpError,
  )
})
