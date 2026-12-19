import { ArrowLeft, Check, CheckCheck, FilePlus2, ImagePlus, Info, Mic, MoreVertical, Phone, Send, Smile, StopCircle, Video, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/useAuth'
import type { CallKind } from '../calls/callStore'
import { useToast } from './useToast'
import { MessageAttachment } from './MessageAttachment'
import { apiRequest, jsonBody } from '../services/api'
import { usePresence } from '../presence/usePresence'
import type { ChatMessage, Conversation } from '../types'

interface ChatViewProps {
  conversation: Conversation
  onBack: () => void
  onStartCall: (kind: CallKind) => void
  onMessageSent: () => void
  canCall: boolean
}

interface PendingUpload {
  file: File
  previewUrl: string
  durationMs?: number
}

interface UploadState {
  phase: 'preparing' | 'uploading' | 'finalizing' | 'error'
  progress: number
  error?: string
}

interface UploadIntentResponse {
  uploadId: string
  upload: { url: string; fields: Record<string, string> }
}

const mimeByExtension: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain',
  zip: 'application/zip',
}

function getUploadMimeType(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (extension === 'webm') return file.type.toLowerCase().startsWith('audio/') ? 'audio/webm' : 'video/webm'
  return mimeByExtension[extension] ?? (file.type.split(';')[0] || 'application/octet-stream')
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatTime(value: string | Date) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
}

function mergeMessage(current: ChatMessage[], incoming: ChatMessage) {
  const byId = new Map(current.map((message) => [message.id, message]))
  const previous = byId.get(incoming.id)
  byId.set(incoming.id, {
    ...previous,
    ...incoming,
    deliveredAt: incoming.deliveredAt ?? previous?.deliveredAt,
    readAt: incoming.readAt ?? previous?.readAt,
  })
  return [...byId.values()].sort((first, second) =>
    new Date(first.createdAt).getTime() - new Date(second.createdAt).getTime())
}

export function ChatView({ conversation, onBack, onStartCall, onMessageSent, canCall }: ChatViewProps) {
  const { user } = useAuth()
  const { socket } = usePresence()
  const { showToast } = useToast()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [loadingMessages, setLoadingMessages] = useState(true)
  const [sending, setSending] = useState(false)
  const [pendingUpload, setPendingUpload] = useState<PendingUpload | null>(null)
  const [uploadState, setUploadState] = useState<UploadState | null>(null)
  const [isRecording, setIsRecording] = useState(false)
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const [lightbox, setLightbox] = useState<{ url: string; fileName: string } | null>(null)
  const [remoteTyping, setRemoteTyping] = useState(false)
  const historyRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const xhrRef = useRef<XMLHttpRequest | null>(null)
  const uploadAbortRef = useRef<AbortController | null>(null)
  const uploadIntentRef = useRef<string | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const recordingStartedAtRef = useRef(0)
  const discardRecordingRef = useRef(false)
  const typingTimerRef = useRef<number | null>(null)
  const remoteTypingTimerRef = useRef<number | null>(null)
  const typingActiveRef = useRef(false)
  const messagesPath = `/conversations/${encodeURIComponent(conversation.id)}/messages`

  const markMessagesRead = useCallback((incoming: ChatMessage[]) => {
    if (!socket?.connected || document.visibilityState !== 'visible') return
    const messageIds = incoming
      .filter((message) => message.senderId !== user?.id && !message.readAt)
      .map((message) => message.id)
    if (messageIds.length) socket.emit('message:read', { conversationId: conversation.id, messageIds })
  }, [conversation.id, socket, user?.id])

  const loadMessages = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await apiRequest<{ messages: ChatMessage[] }>(
        messagesPath,
        { signal },
      )
      setMessages((current) => result.messages.reduce(mergeMessage, current))
      markMessagesRead(result.messages)
      setLoadingMessages(false)
    } catch (error) {
      if (signal?.aborted) return
      setLoadingMessages(false)
      showToast(error instanceof Error ? error.message : 'Mesajlar yüklenemedi.', 'error')
    }
  }, [markMessagesRead, messagesPath, showToast])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    apiRequest<{ messages: ChatMessage[] }>(messagesPath, { signal: controller.signal })
      .then((result) => {
        if (!active) return
        setMessages((current) => result.messages.reduce(mergeMessage, current))
        markMessagesRead(result.messages)
        setLoadingMessages(false)
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return
        setLoadingMessages(false)
        showToast(error instanceof Error ? error.message : 'Mesajlar yüklenemedi.', 'error')
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [markMessagesRead, messagesPath, showToast])

  useEffect(() => {
    if (!socket) return
    const onMessage = (message: Omit<ChatMessage, 'outgoing'> & { outgoing?: boolean }) => {
      if (message.conversationId !== conversation.id) return
      const received: ChatMessage = {
        ...message,
        createdAt: new Date(message.createdAt),
        outgoing: message.senderId === user?.id,
      }
      setMessages((current) => mergeMessage(current, received))
      if (!received.outgoing) markMessagesRead([received])
    }
    const onDelivered = (receipt: { conversationId: string; messageId: string; deliveredAt: string | Date }) => {
      if (receipt.conversationId !== conversation.id) return
      setMessages((current) => current.map((message) => message.id === receipt.messageId
        ? { ...message, deliveredAt: receipt.deliveredAt }
        : message))
    }
    const onRead = (receipt: { conversationId: string; messageId: string; readAt: string | Date }) => {
      if (receipt.conversationId !== conversation.id) return
      setMessages((current) => current.map((message) => message.id === receipt.messageId
        ? { ...message, deliveredAt: message.deliveredAt ?? receipt.readAt, readAt: receipt.readAt }
        : message))
    }
    const onTypingStart = (event: { conversationId: string; userId: string }) => {
      if (event.conversationId !== conversation.id || event.userId === user?.id) return
      setRemoteTyping(true)
      if (remoteTypingTimerRef.current !== null) window.clearTimeout(remoteTypingTimerRef.current)
      remoteTypingTimerRef.current = window.setTimeout(() => setRemoteTyping(false), 3500)
    }
    const onTypingStop = (event: { conversationId: string; userId: string }) => {
      if (event.conversationId !== conversation.id || event.userId === user?.id) return
      setRemoteTyping(false)
      if (remoteTypingTimerRef.current !== null) window.clearTimeout(remoteTypingTimerRef.current)
    }
    const onConnect = () => { void loadMessages() }
    socket.on('message:new', onMessage)
    socket.on('message:delivered', onDelivered)
    socket.on('message:read', onRead)
    socket.on('typing:start', onTypingStart)
    socket.on('typing:stop', onTypingStop)
    socket.on('connect', onConnect)
    return () => {
      socket.off('message:new', onMessage)
      socket.off('message:delivered', onDelivered)
      socket.off('message:read', onRead)
      socket.off('typing:start', onTypingStart)
      socket.off('typing:stop', onTypingStop)
      socket.off('connect', onConnect)
      if (remoteTypingTimerRef.current !== null) window.clearTimeout(remoteTypingTimerRef.current)
    }
  }, [conversation.id, loadMessages, markMessagesRead, socket, user?.id])

  const stopTyping = useCallback(() => {
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current)
      typingTimerRef.current = null
    }
    if (typingActiveRef.current) {
      socket?.emit('typing:stop', { conversationId: conversation.id })
      typingActiveRef.current = false
    }
  }, [conversation.id, socket])

  const changeDraft = (value: string) => {
    setDraft(value)
    if (!value.trim() || !socket?.connected) {
      stopTyping()
      return
    }
    if (!typingActiveRef.current) {
      socket.emit('typing:start', { conversationId: conversation.id })
      typingActiveRef.current = true
    }
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current)
    typingTimerRef.current = window.setTimeout(stopTyping, 1800)
  }

  useEffect(() => {
    historyRef.current?.scrollTo({ top: historyRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages.length])

  useEffect(() => {
    if (!pendingUpload) return
    return () => URL.revokeObjectURL(pendingUpload.previewUrl)
  }, [pendingUpload])

  useEffect(() => {
    if (!isRecording) return
    const timer = window.setInterval(() => {
      setRecordingSeconds(Math.floor((Date.now() - recordingStartedAtRef.current) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [isRecording])

  useEffect(() => () => {
    xhrRef.current?.abort()
    uploadAbortRef.current?.abort()
    if (uploadIntentRef.current) {
      void apiRequest(
        `/conversations/${encodeURIComponent(conversation.id)}/uploads/${encodeURIComponent(uploadIntentRef.current)}`,
        { method: 'DELETE' },
      ).catch((error: unknown) => console.error('Failed to clean up a cancelled upload:', error))
    }
    if (typingActiveRef.current) socket?.emit('typing:stop', { conversationId: conversation.id })
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current)
    if (remoteTypingTimerRef.current !== null) window.clearTimeout(remoteTypingTimerRef.current)
    if (recorderRef.current) {
      recorderRef.current.onstop = null
      if (recorderRef.current.state !== 'inactive') recorderRef.current.stop()
    }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
  }, [conversation.id, socket])

  const notifyMessage = (message: ChatMessage) => {
    socket?.emit('message:send', {
      conversationId: message.conversationId,
      messageId: message.id,
    }, (result: { ok: boolean }) => {
      if (!result.ok) showToast('Mesaj kaydedildi ancak anlık iletim doğrulanamadı.', 'error')
    })
    onMessageSent()
  }

  const submitMessage = async (event: FormEvent) => {
    event.preventDefault()
    const body = draft.trim()
    if (!body || sending) return
    setSending(true)
    try {
      const result = await apiRequest<{ message: ChatMessage }>(
        `/conversations/${encodeURIComponent(conversation.id)}/messages`,
        { method: 'POST', body: jsonBody({ body }) },
      )
      setMessages((current) => mergeMessage(current, result.message))
      changeDraft('')
      notifyMessage(result.message)
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Mesaj gönderilemedi.', 'error')
    } finally {
      setSending(false)
    }
  }

  const selectFile = (file?: File) => {
    if (!file) return
    if (pendingUpload) URL.revokeObjectURL(pendingUpload.previewUrl)
    setUploadState(null)
    setPendingUpload({ file, previewUrl: URL.createObjectURL(file) })
  }

  const uploadFile = async () => {
    if (!pendingUpload || uploadState?.phase === 'uploading' || uploadState?.phase === 'finalizing') return
    setUploadState({ phase: 'preparing', progress: 0 })
    const controller = new AbortController()
    uploadAbortRef.current = controller
    try {
      if (uploadIntentRef.current) {
        await apiRequest(
          `/conversations/${encodeURIComponent(conversation.id)}/uploads/${encodeURIComponent(uploadIntentRef.current)}`,
          { method: 'DELETE', signal: controller.signal },
        )
        uploadIntentRef.current = null
      }

      const intent = await apiRequest<UploadIntentResponse>(
        `/conversations/${encodeURIComponent(conversation.id)}/uploads`,
        {
          method: 'POST',
          body: jsonBody({
            fileName: pendingUpload.file.name,
            mimeType: getUploadMimeType(pendingUpload.file),
            sizeBytes: pendingUpload.file.size,
            ...(pendingUpload.durationMs !== undefined ? { durationMs: pendingUpload.durationMs } : {}),
          }),
          signal: controller.signal,
        },
      )
      uploadIntentRef.current = intent.uploadId
      const form = new FormData()
      for (const [key, value] of Object.entries(intent.upload.fields)) form.append(key, value)
      form.append('file', pendingUpload.file)

      setUploadState({ phase: 'uploading', progress: 0 })
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhrRef.current = xhr
        xhr.open('POST', intent.upload.url)
        xhr.withCredentials = false
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) setUploadState({ phase: 'uploading', progress: Math.round(event.loaded / event.total * 100) })
        }
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve()
          else reject(new Error('Dosya depolama hizmeti yüklemeyi kabul etmedi.'))
        }
        xhr.onerror = () => reject(new Error('Dosya yüklenirken ağ bağlantısı kesildi.'))
        xhr.onabort = () => reject(new DOMException('Upload cancelled.', 'AbortError'))
        xhr.send(form)
      })
      xhrRef.current = null

      setUploadState({ phase: 'finalizing', progress: 100 })
      const result = await apiRequest<{ message: ChatMessage }>(
        `/conversations/${encodeURIComponent(conversation.id)}/uploads/${encodeURIComponent(intent.uploadId)}/complete`,
        { method: 'POST', body: jsonBody({}), signal: controller.signal },
      )
      uploadIntentRef.current = null
      setMessages((current) => mergeMessage(current, result.message))
      setPendingUpload(null)
      setUploadState(null)
      showToast('Dosya sohbete gönderildi.')
      notifyMessage(result.message)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      const message = error instanceof Error ? error.message : 'Dosya yüklenemedi.'
      setUploadState({ phase: 'error', progress: 0, error: message })
      showToast(message, 'error')
    } finally {
      xhrRef.current = null
      uploadAbortRef.current = null
    }
  }

  const cancelUpload = () => {
    xhrRef.current?.abort()
    uploadAbortRef.current?.abort()
    const intentId = uploadIntentRef.current
    uploadIntentRef.current = null
    setUploadState(null)
    setPendingUpload(null)
    if (intentId) {
      void apiRequest(
        `/conversations/${encodeURIComponent(conversation.id)}/uploads/${encodeURIComponent(intentId)}`,
        { method: 'DELETE' },
      ).catch((error: unknown) => showToast(error instanceof Error ? error.message : 'Yükleme iptal edilemedi.', 'error'))
    }
  }

  const startRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Bu tarayıcı ses kaydını desteklemiyor.')
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      mediaStreamRef.current = stream
      const supportedMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
        .find((mimeType) => MediaRecorder.isTypeSupported(mimeType))
      const recorder = new MediaRecorder(stream, supportedMime ? { mimeType: supportedMime } : undefined)
      const chunks: BlobPart[] = []
      recorderRef.current = recorder
      discardRecordingRef.current = false
      recordingStartedAtRef.current = Date.now()
      setRecordingSeconds(0)
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        mediaStreamRef.current = null
        setIsRecording(false)
        if (discardRecordingRef.current || chunks.length === 0) {
          discardRecordingRef.current = false
          return
        }
        const rawType = recorder.mimeType.split(';')[0] || 'audio/webm'
        const extension = rawType === 'audio/ogg' ? 'ogg' : rawType === 'audio/mp4' ? 'm4a' : 'webm'
        const file = new File(chunks, `talky-voice-${Date.now()}.${extension}`, { type: rawType })
        setPendingUpload({ file, previewUrl: URL.createObjectURL(file), durationMs: Date.now() - recordingStartedAtRef.current })
        setUploadState(null)
      }
      recorder.onerror = () => {
        showToast('Ses kaydı sırasında bir hata oluştu.', 'error')
        stream.getTracks().forEach((track) => track.stop())
        mediaStreamRef.current = null
        setIsRecording(false)
      }
      recorder.start()
      setIsRecording(true)
    } catch (error) {
      const errorName = error instanceof DOMException ? error.name : ''
      const message = errorName === 'NotAllowedError' || errorName === 'SecurityError'
        ? 'Sesli mesaj kaydetmek için mikrofon izni verin.'
        : errorName === 'NotFoundError' || errorName === 'NotReadableError'
          ? 'Kullanılabilir bir mikrofon bulunamadı.'
          : error instanceof Error ? error.message : 'Mikrofon kullanılamıyor.'
      showToast(message, 'error')
    }
  }

  const stopRecording = (discard = false) => {
    const recorder = recorderRef.current
    if (!recorder || recorder.state === 'inactive') return
    discardRecordingRef.current = discard
    recorder.stop()
  }

  const formatRecordingTime = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

  const previewMimeType = pendingUpload ? getUploadMimeType(pendingUpload.file) : ''
  const previewVideo = previewMimeType.startsWith('video/')

  return (
    <section className="chat-view" aria-label={`${conversation.name} sohbeti`}>
      <header className="chat-header">
        <button type="button" className="icon-button back-button" onClick={onBack} aria-label="Konuşmalara dön">
          <ArrowLeft size={22} />
        </button>
        <div className="avatar chat-avatar" style={{ backgroundColor: conversation.color }}>
          {conversation.avatarUrl
            ? <img src={conversation.avatarUrl} alt="" />
            : conversation.initials}
          {conversation.online && <span className="presence-dot" />}
        </div>
        <div className="chat-contact">
          <strong>{conversation.name}</strong>
          <span>
            {remoteTyping ? 'Yazıyor…' : conversation.presence === 'ONLINE'
              ? 'Çevrimiçi'
              : conversation.presence === 'IDLE'
                ? 'Boşta'
                : 'Çevrimdışı'}
          </span>
        </div>
        <div className="chat-actions">
          <button type="button" className="icon-button" aria-label="Sesli arama" title={canCall ? 'Sesli arama' : 'Bu sohbet birebir bir arkadaş sohbeti değil'} disabled={!canCall} onClick={() => onStartCall('audio')}><Phone size={20} /></button>
          <button type="button" className="icon-button" aria-label="Görüntülü arama" title={canCall ? 'Görüntülü arama' : 'Bu sohbet birebir bir arkadaş sohbeti değil'} disabled={!canCall} onClick={() => onStartCall('video')}><Video size={20} /></button>
          <button type="button" className="icon-button desktop-only" aria-label="Bilgi"><Info size={20} /></button>
          <button type="button" className="icon-button" aria-label="Diğer seçenekler"><MoreVertical size={20} /></button>
        </div>
      </header>

      <div className="message-history" ref={historyRef} aria-live="polite">
        {loadingMessages && <p className="message-list-status">Mesajlar yükleniyor…</p>}
        {!loadingMessages && messages.length === 0 && <p className="message-list-status">Henüz mesaj yok. İlk mesajı sen gönder.</p>}
        {messages.map((message) => (
          <div key={message.id} className={`message-row${message.outgoing ? ' outgoing' : ' incoming'}`}>
            <div className="message-bubble">
              {message.body && <p>{message.body}</p>}
              {message.attachments.map((attachment) => (
                <MessageAttachment
                  key={attachment.id}
                  attachment={attachment}
                  onOpenImage={(url, fileName) => setLightbox({ url, fileName })}
                />
              ))}
              <div className="message-meta">
                <time dateTime={new Date(message.createdAt).toISOString()}>{formatTime(message.createdAt)}</time>
                {message.outgoing && (
                  <span
                    className={`message-receipt${message.readAt ? ' read' : ''}`}
                    title={message.readAt ? 'Okundu' : message.deliveredAt ? 'İletildi' : 'Gönderildi'}
                    aria-label={message.readAt ? 'Okundu' : message.deliveredAt ? 'İletildi' : 'Gönderildi'}
                  >
                    {message.deliveredAt ? <CheckCheck size={14} /> : <Check size={14} />}
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {isRecording && (
        <div className="recording-status" role="status">
          <span className="recording-indicator" />
          <span>Ses kaydediliyor · {formatRecordingTime(recordingSeconds)}</span>
          <button type="button" className="icon-button" aria-label="Kaydı sil" onClick={() => stopRecording(true)}><X size={18} /></button>
        </div>
      )}
      {uploadState && (
        <div className={`upload-status ${uploadState.phase}`} role={uploadState.phase === 'error' ? 'alert' : 'status'}>
          <span>
            {uploadState.phase === 'preparing' ? 'Yükleme hazırlanıyor…'
              : uploadState.phase === 'uploading' ? `Dosya yükleniyor · %${uploadState.progress}`
                : uploadState.phase === 'finalizing' ? 'Dosya doğrulanıyor…'
                  : uploadState.error}
          </span>
          {uploadState.phase === 'uploading' && (
            <progress max={100} value={uploadState.progress} aria-label="Dosya yükleme ilerlemesi" />
          )}
        </div>
      )}

      <form className="composer" onSubmit={(event) => void submitMessage(event)}>
        <button type="button" className="icon-button" aria-label="Emoji ekle" onClick={() => setDraft((current) => `${current}🙂`)}><Smile size={21} /></button>
        <input
          value={draft}
          onChange={(event) => changeDraft(event.target.value)}
          placeholder="Bir mesaj yaz..."
          aria-label="Mesaj"
          maxLength={4000}
          disabled={sending}
        />
        <input
          ref={fileInputRef}
          className="upload-file-input"
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime,audio/webm,audio/ogg,audio/wav,audio/mpeg,audio/mp4,application/pdf,application/zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain"
          onChange={(event) => {
            selectFile(event.target.files?.[0])
            event.target.value = ''
          }}
        />
        <button type="button" className="icon-button" aria-label="Fotoğraf, video veya dosya ekle" onClick={() => fileInputRef.current?.click()} disabled={isRecording || Boolean(pendingUpload)}>
          <ImagePlus size={20} />
        </button>
        <button type="button" className={`icon-button${isRecording ? ' recording-button' : ''}`} aria-label={isRecording ? 'Kaydı durdur' : 'Sesli mesaj kaydet'} onClick={() => isRecording ? stopRecording() : void startRecording()} disabled={Boolean(pendingUpload)}>
          {isRecording ? <StopCircle size={21} /> : <Mic size={21} />}
        </button>
        <button type="submit" className="send-button" aria-label="Gönder" disabled={!draft.trim() || sending}>
          {sending ? <span className="spinner" /> : <Send size={20} />}
        </button>
      </form>

      {pendingUpload && (
        <div className="dialog-scrim" onMouseDown={(event) => {
          if (event.target === event.currentTarget) cancelUpload()
        }}>
          <section className="md-dialog upload-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="upload-preview-title">
            <button type="button" className="icon-button dialog-close" aria-label="Kapat" onClick={cancelUpload}><X size={20} /></button>
            <h2 id="upload-preview-title">Dosyayı gönder</h2>
            <div className="upload-preview">
              {previewMimeType.startsWith('image/')
                ? <img src={pendingUpload.previewUrl} alt="Gönderilecek görselin önizlemesi" />
                : previewVideo
                  ? <video src={pendingUpload.previewUrl} controls />
                  : previewMimeType.startsWith('audio/')
                    ? <audio src={pendingUpload.previewUrl} controls />
                    : <FilePlus2 size={32} />}
            </div>
            <p className="upload-preview-name">{pendingUpload.file.name} · {formatBytes(pendingUpload.file.size)}</p>
            {uploadState?.phase === 'error' && <p className="upload-error" role="alert">{uploadState.error}</p>}
            {uploadState?.phase === 'uploading' && (
              <progress max={100} value={uploadState.progress} aria-label="Dosya yükleme ilerlemesi" />
            )}
            {uploadState?.phase === 'finalizing' && <p className="upload-finalizing">Dosya güvenlik kontrolünden geçiriliyor…</p>}
            <div className="dialog-actions">
              <button type="button" className="text-button" onClick={cancelUpload}>
                {uploadState?.phase === 'uploading' || uploadState?.phase === 'preparing' ? 'Yüklemeyi iptal et' : 'Vazgeç'}
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={() => void uploadFile()}
                disabled={uploadState?.phase === 'preparing' || uploadState?.phase === 'uploading' || uploadState?.phase === 'finalizing'}
              >
                {uploadState?.phase === 'error' ? 'Tekrar dene' : 'Gönder'}
              </button>
            </div>
          </section>
        </div>
      )}

      {lightbox && (
        <div className="dialog-scrim media-lightbox-scrim" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setLightbox(null)
        }}>
          <section className="media-lightbox" role="dialog" aria-modal="true" aria-label={lightbox.fileName}>
            <button type="button" className="icon-button lightbox-close" aria-label="Görseli kapat" onClick={() => setLightbox(null)}><X size={22} /></button>
            <img src={lightbox.url} alt={lightbox.fileName} />
            <p>{lightbox.fileName}</p>
          </section>
        </div>
      )}
    </section>
  )
}
