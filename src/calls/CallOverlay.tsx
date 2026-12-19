import { useEffect, useRef, useState } from 'react'
import { Maximize2, MessageCircle, Mic, MicOff, Minimize2, MonitorUp, Phone, PhoneOff, Search, Video, VideoOff } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useCall } from './useCall'

const statusLabels = {
  ringing: 'Aranıyor',
  connecting: 'Bağlanıyor',
  connected: 'Bağlandı',
  reconnecting: 'Bağlantı yeniden kuruluyor',
  ended: 'Arama sona erdi',
}

export function CallOverlay() {
  const {
    call,
    acceptCall,
    rejectCall,
    endCall,
    toggleMicrophone,
    toggleCamera,
    toggleScreenShare,
  } = useCall()
  const navigate = useNavigate()
  const [minimized, setMinimized] = useState(false)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)
  const remoteAudioRef = useRef<HTMLAudioElement>(null)
  const localRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = call?.remoteStream ?? null
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = call?.remoteStream ?? null
    if (localRef.current) localRef.current.srcObject = call?.localStream ?? null
  }, [call?.localStream, call?.remoteStream])

  if (!call) return null

  const incoming = call.direction === 'incoming' && call.status === 'ringing'
  const ended = call.status === 'ended'
  const initials = call.peer.username.slice(0, 2).toUpperCase()

  if (minimized) {
    return (
      <button
        type="button"
        className={`call-minimized${call.status === 'connected' ? ' call-minimized-connected' : ''}`}
        onClick={() => setMinimized(false)}
        aria-label={`${call.peer.username} aramasını büyüt`}
      >
        <span className="call-minimized-avatar">{call.peer.avatarUrl ? <img src={call.peer.avatarUrl} alt="" /> : initials}</span>
        <span>
          <strong>{call.peer.username}</strong>
          <small>{ended ? call.endReason : statusLabels[call.status]}</small>
        </span>
        <Maximize2 size={18} />
      </button>
    )
  }

  return (
    <div className="call-scrim">
      <section
        className={`call-window${call.kind === 'video' ? ' video-call-window' : ''}${call.status === 'connected' ? ' call-connected' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${call.kind === 'video' ? 'Görüntülü' : 'Sesli'} arama`}
      >
        <button type="button" className="call-minimize-button" onClick={() => setMinimized(true)} aria-label="Arama penceresini küçült">
          <Minimize2 size={20} />
        </button>
        {call.kind === 'video' && call.status === 'connected' ? (
          <div className="call-video-stage">
            {call.remoteStream ? (
              <video ref={remoteVideoRef} autoPlay playsInline aria-label={`${call.peer.username} görüntüsü`} />
            ) : (
              <div className="call-video-placeholder"><span>{initials}</span><strong>Görüntü bekleniyor...</strong></div>
            )}
            {call.localStream && (
              <video ref={localRef} autoPlay muted playsInline className="call-local-video" aria-label="Kendi görüntün" />
            )}
            <div className="call-video-caption">
              <strong>{call.peer.username}</strong>
              <span>{call.screenSharing ? 'Ekranını paylaşıyorsun' : statusLabels[call.status]}</span>
            </div>
          </div>
        ) : (
          <div className="call-summary">
            <div className={`call-avatar${call.status === 'connected' ? ' call-avatar-active' : ''}`}>
              {call.peer.avatarUrl
                ? <img src={call.peer.avatarUrl} alt="" />
                : initials}
            </div>
            <p className="eyebrow">{call.kind === 'video' ? 'Görüntülü arama' : 'Sesli arama'}</p>
            <h2>{call.peer.username}</h2>
            <p className="call-status" role="status">{ended ? call.endReason : incoming ? 'Seni arıyor...' : statusLabels[call.status]}</p>
            {call.remoteStream && call.kind === 'audio' && (
              <audio ref={remoteAudioRef} autoPlay />
            )}
            {call.localStream && call.kind === 'video' && (
              <video ref={localRef} autoPlay muted playsInline className="call-local-video call-local-audio-preview" aria-label="Kendi görüntün" />
            )}
          </div>
        )}

        {!ended && (
          <div className="call-controls">
            {incoming ? (
              <>
                <button type="button" className="call-control reject-call" onClick={rejectCall} aria-label="Aramayı reddet">
                  <PhoneOff size={21} />
                </button>
                <button type="button" className="call-control accept-call" onClick={() => void acceptCall()} aria-label="Aramayı kabul et">
                  {call.kind === 'video' ? <Video size={21} /> : <Phone size={21} />}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={`call-control${call.microphoneEnabled ? '' : ' control-muted'}`}
                  onClick={toggleMicrophone}
                  disabled={!call.localStream}
                  aria-label={call.microphoneEnabled ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
                >
                  {call.microphoneEnabled ? <Mic size={21} /> : <MicOff size={21} />}
                </button>
                {call.kind === 'video' && (
                  <>
                    <button
                      type="button"
                      className={`call-control${call.cameraEnabled ? '' : ' control-muted'}`}
                      onClick={toggleCamera}
                      disabled={!call.localStream}
                      aria-label={call.cameraEnabled ? 'Kamerayı kapat' : 'Kamerayı aç'}
                    >
                      {call.cameraEnabled ? <Video size={21} /> : <VideoOff size={21} />}
                    </button>
                    <button
                      type="button"
                      className={`call-control${call.screenSharing ? ' control-sharing' : ''}`}
                      onClick={() => void toggleScreenShare()}
                      disabled={call.status !== 'connected'}
                      aria-label={call.screenSharing ? 'Ekran paylaşımını durdur' : 'Ekranı paylaş'}
                    >
                      <MonitorUp size={21} />
                    </button>
                  </>
                )}
                <button type="button" className="call-control reject-call" onClick={endCall} aria-label="Aramayı bitir">
                  <PhoneOff size={21} />
                </button>
                <button type="button" className="call-control" onClick={() => navigate('/friends')} aria-label="Arkadaşlarda ara">
                  <Search size={21} />
                </button>
                <button type="button" className="call-control" onClick={() => navigate('/')} aria-label="Mesajlara git">
                  <MessageCircle size={21} />
                </button>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
