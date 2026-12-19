import { Download, FileText } from 'lucide-react'
import type { ChatAttachment } from '../types'

interface MessageAttachmentProps {
  attachment: ChatAttachment
  onOpenImage: (url: string, fileName: string) => void
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDuration(durationMs: number | null) {
  if (durationMs === null) return null
  const totalSeconds = Math.floor(durationMs / 1000)
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`
}

export function MessageAttachment({ attachment, onOpenImage }: MessageAttachmentProps) {
  const url = `/api/attachments/${encodeURIComponent(attachment.id)}`

  if (attachment.mediaType === 'image') {
    return (
      <button className="message-media-button" type="button" onClick={() => onOpenImage(url, attachment.fileName)} aria-label={`${attachment.fileName} görselini büyüt`}>
        <img className="message-image" src={url} alt={attachment.fileName} loading="lazy" />
      </button>
    )
  }

  if (attachment.mediaType === 'video') {
    return <video className="message-video" src={url} controls preload="metadata" aria-label={attachment.fileName} />
  }

  if (attachment.mediaType === 'audio') {
    return (
      <div className="message-audio">
        <audio src={url} controls preload="metadata" aria-label={attachment.fileName} />
        {attachment.durationMs !== null && <span>{formatDuration(attachment.durationMs)}</span>}
      </div>
    )
  }

  return (
    <a className="message-file" href={url} download={attachment.fileName}>
      <span className="message-file-icon"><FileText size={21} /></span>
      <span className="message-file-copy">
        <strong>{attachment.fileName}</strong>
        <small>{attachment.mimeType} · {formatBytes(attachment.sizeBytes)}</small>
      </span>
      <Download size={18} aria-hidden="true" />
    </a>
  )
}
