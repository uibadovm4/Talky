import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { apiRequest } from '../services/api'
import { usePresence } from '../presence/usePresence'
import { useToast } from '../components/useToast'
import { CallContext, type CallContextValue, type CallKind, type CallPeer, type CallSession } from './callStore'
import { CallOverlay } from './CallOverlay'

type ServerAck = { ok: true; callId?: string } | { ok: false; error: string }
type CallSignal =
  | { callId: string; type: 'offer' | 'answer'; sdp: string; fromUserId: string }
  | { callId: string; type: 'ice'; candidate: RTCIceCandidateInit; fromUserId: string }

const endedMessages: Record<string, string> = {
  rejected: 'Araman reddedildi.',
  cancelled: 'Arama iptal edildi.',
  ended: 'Arama sona erdi.',
  'no-answer': 'Yanıt alınamadı.',
  'connection-lost': 'Bağlantı kurulamadı.',
}

function mediaErrorMessage(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      return 'Mikrofon veya kamera izni verilmedi. Tarayıcı ayarlarından izin verip tekrar dene.'
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return 'Kullanılabilir mikrofon veya kamera bulunamadı.'
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return 'Mikrofon veya kamera başka bir uygulama tarafından kullanılıyor.'
    }
  }
  return error instanceof Error ? error.message : 'Arama başlatılamadı.'
}

function stopTracks(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop())
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { socket } = usePresence()
  const { showToast } = useToast()
  const [call, setCallState] = useState<CallSession | null>(null)
  const callRef = useRef<CallSession | null>(null)
  const socketRef = useRef(socket)
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const screenStreamRef = useRef<MediaStream | null>(null)
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([])
  const endTimerRef = useRef<number | null>(null)
  const connectionTimerRef = useRef<number | null>(null)
  const restartAttemptedRef = useRef(false)

  useEffect(() => {
    socketRef.current = socket
  }, [socket])

  const updateCall = useCallback((next: CallSession | null) => {
    callRef.current = next
    setCallState(next)
  }, [])

  const clearMedia = useCallback(() => {
    if (endTimerRef.current !== null) window.clearTimeout(endTimerRef.current)
    if (connectionTimerRef.current !== null) window.clearTimeout(connectionTimerRef.current)
    endTimerRef.current = null
    connectionTimerRef.current = null
    peerConnectionRef.current?.close()
    peerConnectionRef.current = null
    stopTracks(localStreamRef.current)
    stopTracks(screenStreamRef.current)
    localStreamRef.current = null
    screenStreamRef.current = null
    pendingCandidatesRef.current = []
    restartAttemptedRef.current = false
  }, [])

  const finishCall = useCallback((reason: string, notify = true) => {
    const current = callRef.current
    if (!current || current.status === 'ended') return
    clearMedia()
    updateCall({
      ...current,
      status: 'ended',
      localStream: null,
      remoteStream: null,
      screenSharing: false,
      endReason: endedMessages[reason] ?? 'Arama sona erdi.',
    })
    if (notify) showToast(endedMessages[reason] ?? 'Arama sona erdi.')
    endTimerRef.current = window.setTimeout(() => {
      if (callRef.current?.status === 'ended') updateCall(null)
    }, 3200)
  }, [clearMedia, showToast, updateCall])

  const emitSignal = useCallback((callId: string, signal: Record<string, unknown>) => {
    const activeSocket = socketRef.current
    if (!activeSocket?.connected) return
    activeSocket.emit('call:signal', { callId, ...signal }, (response: ServerAck) => {
      if (!response.ok) console.error('Call signaling was rejected:', response.error)
    })
  }, [])

  const emitWithAck = useCallback((event: string, payload: unknown) => {
    const activeSocket = socketRef.current
    if (!activeSocket?.connected) {
      return Promise.reject(new Error('Arama sunucusuyla bağlantı kurulamadı.'))
    }
    return new Promise<ServerAck>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Arama sunucusundan yanıt alınamadı.')), 12_000)
      activeSocket.emit(event, payload, (response: ServerAck) => {
        window.clearTimeout(timer)
        resolve(response)
      })
    })
  }, [])

  const restartIce = useCallback(async (connection: RTCPeerConnection, callId: string) => {
    const current = callRef.current
    const activeSocket = socketRef.current
    if (!current || current.callId !== callId || current.direction !== 'outgoing' || !activeSocket?.connected || restartAttemptedRef.current) return
    restartAttemptedRef.current = true
    try {
      connection.restartIce()
      const offer = await connection.createOffer({ iceRestart: true })
      await connection.setLocalDescription(offer)
      emitSignal(callId, { type: 'offer', sdp: offer.sdp })
    } catch (error) {
      console.error('Unable to restart the WebRTC connection:', error)
    }
  }, [emitSignal])

  const createOffer = useCallback(async (connection: RTCPeerConnection, callId: string) => {
    if (connection.localDescription) return
    const offer = await connection.createOffer()
    await connection.setLocalDescription(offer)
    if (offer.sdp) emitSignal(callId, { type: 'offer', sdp: offer.sdp })
  }, [emitSignal])

  const makePeerConnection = useCallback((
    iceServers: RTCIceServer[],
    stream: MediaStream,
    callId: string,
  ) => {
    peerConnectionRef.current?.close()
    const connection = new RTCPeerConnection({ iceServers })
    peerConnectionRef.current = connection
    stream.getTracks().forEach((track) => connection.addTrack(track, stream))
    connection.onicecandidate = (event) => {
      if (event.candidate) emitSignal(callId, { type: 'ice', candidate: event.candidate.toJSON() })
    }
    connection.ontrack = (event) => {
      const current = callRef.current
      if (!current || current.callId !== callId) return
      const remoteStream = event.streams[0] ?? current.remoteStream ?? new MediaStream()
      if (!event.streams[0] && !remoteStream.getTracks().some((track) => track.id === event.track.id)) {
        remoteStream.addTrack(event.track)
      }
      updateCall({ ...current, remoteStream })
    }
    connection.onconnectionstatechange = () => {
      const current = callRef.current
      if (!current || current.callId !== callId) return
      if (connection.connectionState === 'connected') {
        if (connectionTimerRef.current !== null) window.clearTimeout(connectionTimerRef.current)
        connectionTimerRef.current = null
        restartAttemptedRef.current = false
        updateCall({ ...current, status: 'connected' })
        return
      }
      if (connection.connectionState === 'disconnected' || connection.connectionState === 'failed') {
        updateCall({ ...current, status: 'reconnecting' })
        void restartIce(connection, callId)
        if (connectionTimerRef.current === null) {
          connectionTimerRef.current = window.setTimeout(() => {
            if (peerConnectionRef.current?.connectionState !== 'connected') finishCall('connection-lost')
          }, 15_000)
        }
      }
    }
    return connection
  }, [emitSignal, finishCall, restartIce, updateCall])

  const processSignal = useCallback(async (signal: CallSignal) => {
    const current = callRef.current
    const connection = peerConnectionRef.current
    if (!current || current.callId !== signal.callId || current.peer.id !== signal.fromUserId || !connection) return

    if (signal.type === 'ice') {
      if (!connection.remoteDescription) pendingCandidatesRef.current.push(signal.candidate)
      else await connection.addIceCandidate(new RTCIceCandidate(signal.candidate))
      return
    }

    await connection.setRemoteDescription({ type: signal.type, sdp: signal.sdp })
    for (const candidate of pendingCandidatesRef.current.splice(0)) {
      await connection.addIceCandidate(new RTCIceCandidate(candidate))
    }
    if (signal.type === 'offer') {
      const answer = await connection.createAnswer()
      await connection.setLocalDescription(answer)
      emitSignal(signal.callId, { type: 'answer', sdp: answer.sdp })
    }
  }, [emitSignal])

  useEffect(() => {
    if (!socket) return

    const onIncoming = (incoming: {
      callId: string
      kind: CallKind
      from: { id: string; username: string; avatarUrl: string | null }
    }) => {
      if (callRef.current && callRef.current.status !== 'ended') {
        socket.emit('call:reject', { callId: incoming.callId })
        return
      }
      updateCall({
        callId: incoming.callId,
        kind: incoming.kind,
        direction: 'incoming',
        peer: incoming.from,
        status: 'ringing',
        localStream: null,
        remoteStream: null,
        microphoneEnabled: true,
        cameraEnabled: true,
        screenSharing: false,
      })
    }
    const onAccepted = (event: { callId: string }) => {
      const current = callRef.current
      if (!current || current.callId !== event.callId) return
      updateCall({ ...current, status: 'connecting' })
      const connection = peerConnectionRef.current
      if (current.direction !== 'outgoing' || !connection || connection.localDescription) return
      void createOffer(connection, event.callId)
        .catch((error: unknown) => {
          console.error('Unable to create the WebRTC offer:', error)
          finishCall('connection-lost')
        })
    }
    const onSignal = (signal: CallSignal) => {
      void processSignal(signal).catch((error: unknown) => {
        console.error('Unable to process WebRTC signaling data:', error)
        showToast('Arama bağlantısında bir sorun oluştu.', 'error')
      })
    }
    const onEnded = (event: { callId: string; reason: string }) => {
      if (callRef.current?.callId === event.callId) finishCall(event.reason)
    }
    const onDisconnected = () => {
      const current = callRef.current
      if (current && current.status !== 'ended') updateCall({ ...current, status: 'reconnecting' })
    }
    const onConnected = () => {
      const current = callRef.current
      if (current?.status === 'reconnecting') updateCall({ ...current, status: 'connecting' })
    }
    const onResumed = (event: { callId: string }) => {
      const current = callRef.current
      if (current?.callId !== event.callId) {
        socket.emit('call:end', { callId: event.callId })
        return
      }
      updateCall({ ...current, status: 'connecting' })
      restartAttemptedRef.current = false
      if (peerConnectionRef.current) void restartIce(peerConnectionRef.current, event.callId)
    }
    const onPeerReconnected = (event: { callId: string }) => {
      const current = callRef.current
      if (!current || current.callId !== event.callId) return
      updateCall({ ...current, status: 'reconnecting' })
      if (peerConnectionRef.current) void restartIce(peerConnectionRef.current, event.callId)
    }

    socket.on('call:incoming', onIncoming)
    socket.on('call:accepted', onAccepted)
    socket.on('call:signal', onSignal)
    socket.on('call:ended', onEnded)
    socket.on('call:resumed', onResumed)
    socket.on('call:peer-reconnected', onPeerReconnected)
    socket.on('disconnect', onDisconnected)
    socket.on('connect', onConnected)
    return () => {
      socket.off('call:incoming', onIncoming)
      socket.off('call:accepted', onAccepted)
      socket.off('call:signal', onSignal)
      socket.off('call:ended', onEnded)
      socket.off('call:resumed', onResumed)
      socket.off('call:peer-reconnected', onPeerReconnected)
      socket.off('disconnect', onDisconnected)
      socket.off('connect', onConnected)
      const current = callRef.current
      if (current && current.status !== 'ended') socket.emit('call:end', { callId: current.callId })
      clearMedia()
    }
  }, [clearMedia, createOffer, emitSignal, finishCall, processSignal, restartIce, showToast, socket, updateCall])

  useEffect(() => {
    const onPageExit = () => {
      const current = callRef.current
      if (current && current.status !== 'ended') socketRef.current?.emit('call:end', { callId: current.callId })
      clearMedia()
    }
    window.addEventListener('pagehide', onPageExit)
    return () => window.removeEventListener('pagehide', onPageExit)
  }, [clearMedia])

  const startCall = useCallback(async (peer: CallPeer, kind: CallKind) => {
    if (!socketRef.current?.connected) {
      showToast('Arama sunucusuna bağlanılamadı.', 'error')
      return
    }
    if (callRef.current && callRef.current.status !== 'ended') {
      showToast('Önce devam eden aramayı bitir.', 'error')
      return
    }

    let stream: MediaStream | null = null
    let callId: string | null = null
    try {
      const response = await emitWithAck('call:start', { targetUserId: peer.id, kind })
      if (!response.ok || !response.callId) {
        showToast(response.ok ? 'Arama başlatılamadı.' : response.error, 'error')
        return
      }
      callId = response.callId
      updateCall({
        callId,
        peer,
        kind,
        direction: 'outgoing',
        status: 'ringing',
        localStream: null,
        remoteStream: null,
        microphoneEnabled: true,
        cameraEnabled: true,
        screenSharing: false,
      })
      const { iceServers } = await apiRequest<{ iceServers: RTCIceServer[] }>('/calls/ice-servers')
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: kind === 'video',
      })
      if (callRef.current?.callId !== callId) {
        stopTracks(stream)
        return
      }
      localStreamRef.current = stream
      const current = callRef.current
      if (current) updateCall({ ...current, localStream: stream })
      const connection = makePeerConnection(iceServers, stream, callId)
      if (callRef.current?.status === 'connecting') await createOffer(connection, callId)
    } catch (error) {
      stopTracks(stream)
      if (callId) {
        socketRef.current?.emit('call:end', { callId })
        finishCall('cancelled', false)
      }
      showToast(mediaErrorMessage(error), 'error')
    }
  }, [createOffer, emitWithAck, finishCall, makePeerConnection, showToast, updateCall])

  const acceptCall = useCallback(async () => {
    const current = callRef.current
    if (!current || current.direction !== 'incoming' || current.status !== 'ringing') return

    let stream: MediaStream | null = null
    try {
      const { iceServers } = await apiRequest<{ iceServers: RTCIceServer[] }>('/calls/ice-servers')
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: current.kind === 'video',
      })
      localStreamRef.current = stream
      updateCall({ ...current, status: 'connecting', localStream: stream })
      makePeerConnection(iceServers, stream, current.callId)
      const response = await emitWithAck('call:accept', { callId: current.callId })
      if (!response.ok) {
        stopTracks(stream)
        showToast(response.error, 'error')
        finishCall('ended')
      }
    } catch (error) {
      stopTracks(stream)
      showToast(mediaErrorMessage(error), 'error')
      const activeSocket = socketRef.current
      if (activeSocket?.connected) activeSocket.emit('call:reject', { callId: current.callId })
      finishCall('rejected')
    }
  }, [emitWithAck, finishCall, makePeerConnection, showToast, updateCall])

  const rejectCall = useCallback(() => {
    const current = callRef.current
    if (!current) return
    void emitWithAck('call:reject', { callId: current.callId })
      .catch((error: unknown) => console.error('Unable to reject call:', error))
    finishCall('rejected')
  }, [emitWithAck, finishCall])

  const endCall = useCallback(() => {
    const current = callRef.current
    if (!current) return
    void emitWithAck('call:end', { callId: current.callId })
      .catch((error: unknown) => console.error('Unable to end call:', error))
    finishCall('ended')
  }, [emitWithAck, finishCall])

  const toggleMicrophone = useCallback(() => {
    const current = callRef.current
    const track = localStreamRef.current?.getAudioTracks()[0]
    if (!current || !track) return
    track.enabled = !track.enabled
    updateCall({ ...current, microphoneEnabled: track.enabled })
  }, [updateCall])

  const toggleCamera = useCallback(() => {
    const current = callRef.current
    const track = localStreamRef.current?.getVideoTracks()[0]
    if (!current || !track) return
    track.enabled = !track.enabled
    updateCall({ ...current, cameraEnabled: track.enabled })
  }, [updateCall])

  const toggleScreenShare = useCallback(async () => {
    const current = callRef.current
    const connection = peerConnectionRef.current
    if (!current || current.kind !== 'video' || !connection || current.status !== 'connected') return

    if (screenStreamRef.current) {
      const screenStream = screenStreamRef.current
      screenStreamRef.current = null
      const cameraTrack = localStreamRef.current?.getVideoTracks()[0]
      const sender = connection.getSenders().find((item) => item.track?.kind === 'video')
      if (sender && cameraTrack) await sender.replaceTrack(cameraTrack)
      stopTracks(screenStream)
      updateCall({ ...current, screenSharing: false })
      return
    }

    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      const screenTrack = screenStream.getVideoTracks()[0]
      if (!screenTrack) {
        stopTracks(screenStream)
        throw new Error('Paylaşılabilir bir ekran kaynağı bulunamadı.')
      }
      const sender = connection.getSenders().find((item) => item.track?.kind === 'video')
      if (!sender) {
        stopTracks(screenStream)
        throw new Error('Bu bağlantıda görüntü paylaşımı desteklenmiyor.')
      }
      await sender.replaceTrack(screenTrack)
      screenStreamRef.current = screenStream
      screenTrack.onended = () => { void (async () => {
        if (screenStreamRef.current !== screenStream) return
        screenStreamRef.current = null
        const cameraTrack = localStreamRef.current?.getVideoTracks()[0]
        if (cameraTrack) await sender.replaceTrack(cameraTrack)
        updateCall((callRef.current && callRef.current.callId === current.callId)
          ? { ...callRef.current, screenSharing: false }
          : callRef.current)
      })() }
      updateCall({ ...current, screenSharing: true })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotAllowedError') return
      showToast(mediaErrorMessage(error), 'error')
    }
  }, [showToast, updateCall])

  const value = useMemo<CallContextValue>(() => ({
    call,
    startCall,
    acceptCall,
    rejectCall,
    endCall,
    toggleMicrophone,
    toggleCamera,
    toggleScreenShare,
  }), [acceptCall, call, endCall, rejectCall, startCall, toggleCamera, toggleMicrophone, toggleScreenShare])

  return (
    <CallContext.Provider value={value}>
      {children}
      <CallOverlay />
    </CallContext.Provider>
  )
}
