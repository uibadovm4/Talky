import { createContext } from 'react'

export type CallKind = 'audio' | 'video'
export type CallDirection = 'incoming' | 'outgoing'
export type CallStatus = 'ringing' | 'connecting' | 'connected' | 'reconnecting' | 'ended'

export interface CallPeer {
  id: string
  username: string
  avatarUrl?: string | null
}

export interface CallSession {
  callId: string
  peer: CallPeer
  kind: CallKind
  direction: CallDirection
  status: CallStatus
  localStream: MediaStream | null
  remoteStream: MediaStream | null
  microphoneEnabled: boolean
  cameraEnabled: boolean
  screenSharing: boolean
  endReason?: string
}

export interface CallContextValue {
  call: CallSession | null
  startCall: (peer: CallPeer, kind: CallKind) => Promise<void>
  acceptCall: () => Promise<void>
  rejectCall: () => void
  endCall: () => void
  toggleMicrophone: () => void
  toggleCamera: () => void
  toggleScreenShare: () => Promise<void>
}

export const CallContext = createContext<CallContextValue | undefined>(undefined)
