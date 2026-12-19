import { fileTypeFromBuffer } from 'file-type'
import { HttpError } from './errors.js'

const extensionRules: Record<string, {
  mediaType: 'image' | 'video' | 'audio' | 'document'
  mimeTypes: string[]
  signatureTypes: string[]
}> = {
  jpg: { mediaType: 'image', mimeTypes: ['image/jpeg'], signatureTypes: ['image/jpeg'] },
  jpeg: { mediaType: 'image', mimeTypes: ['image/jpeg'], signatureTypes: ['image/jpeg'] },
  png: { mediaType: 'image', mimeTypes: ['image/png'], signatureTypes: ['image/png'] },
  gif: { mediaType: 'image', mimeTypes: ['image/gif'], signatureTypes: ['image/gif'] },
  webp: { mediaType: 'image', mimeTypes: ['image/webp'], signatureTypes: ['image/webp'] },
  mp4: { mediaType: 'video', mimeTypes: ['video/mp4'], signatureTypes: ['video/mp4'] },
  mov: { mediaType: 'video', mimeTypes: ['video/quicktime'], signatureTypes: ['video/quicktime'] },
  webm: { mediaType: 'video', mimeTypes: ['video/webm', 'audio/webm'], signatureTypes: ['video/webm', 'audio/webm'] },
  mp3: { mediaType: 'audio', mimeTypes: ['audio/mpeg'], signatureTypes: ['audio/mpeg'] },
  m4a: { mediaType: 'audio', mimeTypes: ['audio/mp4'], signatureTypes: ['audio/mp4'] },
  ogg: { mediaType: 'audio', mimeTypes: ['audio/ogg'], signatureTypes: ['audio/ogg'] },
  wav: { mediaType: 'audio', mimeTypes: ['audio/wav', 'audio/x-wav'], signatureTypes: ['audio/wav'] },
  pdf: { mediaType: 'document', mimeTypes: ['application/pdf'], signatureTypes: ['application/pdf'] },
  docx: {
    mediaType: 'document',
    mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    signatureTypes: ['application/zip'],
  },
  xlsx: {
    mediaType: 'document',
    mimeTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    signatureTypes: ['application/zip'],
  },
  txt: { mediaType: 'document', mimeTypes: ['text/plain'], signatureTypes: [] },
  zip: { mediaType: 'document', mimeTypes: ['application/zip'], signatureTypes: ['application/zip'] },
}

export function sanitizeFileName(input: string) {
  const safeCharacters = Array.from(input.normalize('NFKC').replace(/[\\/]/g, '_'), (character) => {
    const code = character.charCodeAt(0)
    return code < 32 || code === 127 ? '_' : character
  }).join('')
  const normalized = safeCharacters
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 180)
  return normalized || 'file'
}

export function getUploadType(fileName: string, mimeType: string) {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? ''
  const rule = extensionRules[extension]
  const normalizedMimeType = mimeType.toLowerCase()
  if (!rule || !rule.mimeTypes.includes(normalizedMimeType)) {
    throw new HttpError(415, 'Bu dosya türü desteklenmiyor veya MIME türü uzantıyla eşleşmiyor.')
  }
  const mediaType = extension === 'webm' && normalizedMimeType === 'audio/webm' ? 'audio' : rule.mediaType
  return { extension, ...rule, mediaType }
}

export async function validateUploadedBytes(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
) {
  const type = getUploadType(fileName, mimeType)
  const detected = await fileTypeFromBuffer(bytes)

  if (type.extension === 'txt') {
    try {
      if (bytes.includes(0)) throw new Error('NUL bytes are not valid text.')
      new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      throw new HttpError(415, 'TXT dosyasının içeriği geçerli UTF-8 metni değil.')
    }
  } else if (!detected || !type.signatureTypes.includes(detected.mime)) {
    throw new HttpError(415, 'Dosyanın gerçek içeriği seçilen dosya türüyle eşleşmiyor.')
  }

  if (type.extension === 'docx' && !Buffer.from(bytes).includes(Buffer.from('word/document.xml'))) {
    throw new HttpError(415, 'Dosyanın içinde geçerli bir Word belgesi bulunamadı.')
  }
  if (type.extension === 'xlsx' && !Buffer.from(bytes).includes(Buffer.from('xl/workbook.xml'))) {
    throw new HttpError(415, 'Dosyanın içinde geçerli bir Excel çalışma kitabı bulunamadı.')
  }
  return type.mediaType
}
