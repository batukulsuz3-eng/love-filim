import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { ConnectionState, WebRTCSignal } from '../types/lovesync';
import { stripUndefinedDeep } from '../utils/firestoreUtils';

export function buildIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];

  const turnUrl = import.meta.env.VITE_TURN_URL;
  const turnUsername = import.meta.env.VITE_TURN_USERNAME;
  const turnCredential = import.meta.env.VITE_TURN_CREDENTIAL;

  if (turnUrl) {
    servers.push({
      urls: turnUrl,
      ...(turnUsername ? { username: turnUsername } : {}),
      ...(turnCredential ? { credential: turnCredential } : {}),
    });
  }

  return servers;
}

export interface WebRTCManagerCallbacks {
  onRemoteStream: (stream: MediaStream | null) => void;
  onConnectionStateChange: (state: ConnectionState) => void;
  onError: (message: string) => void;
}

export class CoupleWebRTCManager {
  private roomId: string;
  private localUid: string;
  private partnerUid: string;
  private callbacks: WebRTCManagerCallbacks;
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream = new MediaStream();
  private signalUnsub: Unsubscribe | null = null;
  private makingOffer = false;
  private ignoreOffer = false;
  private isPolite: boolean;
  private processedSignalIds = new Set<string>();
  private destroyed = false;

  constructor(
    roomId: string,
    localUid: string,
    partnerUid: string,
    callbacks: WebRTCManagerCallbacks
  ) {
    this.roomId = roomId;
    this.localUid = localUid;
    this.partnerUid = partnerUid;
    this.callbacks = callbacks;
    this.isPolite = localUid.localeCompare(partnerUid) > 0;
  }

  public start(): void {
    if (this.destroyed) return;
    this.initPeerConnection();
    this.listenSignals();
  }

  private initPeerConnection(): void {
    if (this.pc) {
      this.pc.close();
    }
    this.callbacks.onConnectionStateChange('connecting');

    const pc = new RTCPeerConnection({
      iceServers: buildIceServers(),
      iceCandidatePoolSize: 6,
    });
    this.pc = pc;

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        this.remoteStream = event.streams[0];
      } else {
        this.remoteStream.addTrack(event.track);
      }
      this.callbacks.onRemoteStream(this.remoteStream);
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.sendSignal({
          type: 'ice-candidate',
          candidate: {
            candidate: event.candidate.candidate,
            sdpMid: event.candidate.sdpMid ?? null,
            sdpMLineIndex: event.candidate.sdpMLineIndex ?? null,
            usernameFragment: event.candidate.usernameFragment ?? null,
          },
        }).catch(() => {});
      }
    };

    pc.onnegotiationneeded = async () => {
      try {
        this.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) {
          await this.sendSignal({
            type: 'offer',
            sdp: pc.localDescription.sdp || '',
            sdpType: pc.localDescription.type,
          });
        }
      } catch (err) {
        console.warn('WebRTC negotiation error:', err);
      } finally {
        this.makingOffer = false;
      }
    };

    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState;
      if (state === 'connected' || state === 'completed') {
        this.callbacks.onConnectionStateChange('connected');
      } else if (state === 'checking') {
        this.callbacks.onConnectionStateChange('connecting');
      } else if (state === 'disconnected') {
        this.callbacks.onConnectionStateChange('reconnecting');
      } else if (state === 'failed') {
        this.callbacks.onConnectionStateChange('weak');
        if (!this.isPolite && pc.restartIce) {
          pc.restartIce();
        }
      } else if (state === 'closed') {
        this.callbacks.onConnectionStateChange('disconnected');
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === 'connected') {
        this.callbacks.onConnectionStateChange('connected');
      } else if (state === 'connecting') {
        this.callbacks.onConnectionStateChange('connecting');
      } else if (state === 'disconnected') {
        this.callbacks.onConnectionStateChange('reconnecting');
      } else if (state === 'failed') {
        this.callbacks.onConnectionStateChange('disconnected');
        this.callbacks.onError(
          'Görüntülü/sesli WebRTC bağlantısı ağ kısıtlaması nedeniyle zayıfladı. TURN sunucusu gerekebilir.'
        );
      }
    };
  }

  public async attachLocalStream(stream: MediaStream): Promise<void> {
    this.localStream = stream;
    if (!this.pc) {
      this.initPeerConnection();
      return;
    }

    const senders = this.pc.getSenders();
    for (const track of stream.getTracks()) {
      const existingSender = senders.find((s) => s.track?.kind === track.kind);
      if (existingSender) {
        await existingSender.replaceTrack(track);
      } else {
        this.pc.addTrack(track, stream);
      }
    }
  }

  public async replaceVideoTrack(newTrack: MediaStreamTrack | null): Promise<void> {
    if (!this.pc) return;
    const videoSender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
    if (videoSender) {
      await videoSender.replaceTrack(newTrack);
    } else if (newTrack && this.localStream) {
      this.pc.addTrack(newTrack, this.localStream);
    }
  }

  private async sendSignal(
    partial: Omit<WebRTCSignal, 'id' | 'roomId' | 'senderId' | 'targetId' | 'createdAt'>
  ): Promise<void> {
    const id = `sig_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const sigRef = doc(db, 'rooms', this.roomId, 'signals', id);
    await setDoc(
      sigRef,
      stripUndefinedDeep({
        id,
        roomId: this.roomId,
        senderId: this.localUid,
        targetId: this.partnerUid,
        ...partial,
        createdAt: serverTimestamp(),
      })
    );
  }

  private listenSignals(): void {
    const q = query(
      collection(db, 'rooms', this.roomId, 'signals'),
      orderBy('createdAt', 'asc')
    );
    this.signalUnsub = onSnapshot(
      q,
      async (snapshot) => {
        for (const change of snapshot.docChanges()) {
          if (change.type !== 'added') continue;
          const sig = change.doc.data() as WebRTCSignal;
          if (sig.targetId !== this.localUid || sig.senderId !== this.partnerUid) continue;
          if (this.processedSignalIds.has(sig.id)) continue;
          this.processedSignalIds.add(sig.id);

          await this.handleIncomingSignal(sig);
          deleteDoc(change.doc.ref).catch(() => {});
        }
      },
      (err) => {
        console.warn('Signal listener error:', err);
      }
    );
  }

  private async handleIncomingSignal(sig: WebRTCSignal): Promise<void> {
    if (!this.pc) return;

    try {
      if (sig.type === 'offer' || sig.type === 'answer') {
        const description: RTCSessionDescriptionInit = {
          type: (sig.sdpType as RTCSdpType) || (sig.type as RTCSdpType),
          sdp: sig.sdp || '',
        };
        const offerCollision =
          description.type === 'offer' &&
          (this.makingOffer || this.pc.signalingState !== 'stable');

        this.ignoreOffer = !this.isPolite && offerCollision;
        if (this.ignoreOffer) return;

        await this.pc.setRemoteDescription(description);
        if (description.type === 'offer') {
          await this.pc.setLocalDescription();
          if (this.pc.localDescription) {
            await this.sendSignal({
              type: 'answer',
              sdp: this.pc.localDescription.sdp || '',
              sdpType: this.pc.localDescription.type,
            });
          }
        }
      } else if (sig.type === 'ice-candidate' && sig.candidate) {
        try {
          await this.pc.addIceCandidate(sig.candidate);
        } catch (err) {
          if (!this.ignoreOffer) {
            console.warn('ICE add error:', err);
          }
        }
      }
    } catch (err) {
      console.warn('WebRTC signaling error:', err);
    }
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.signalUnsub) {
      this.signalUnsub();
      this.signalUnsub = null;
    }
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    this.callbacks.onRemoteStream(null);
  }
}

export interface ConnectionDiagnosticsResult {
  iceGatheringOk: boolean;
  srflxFound: boolean;
  relayFound: boolean;
  turnConfigured: boolean;
  cameraSupported: boolean;
  micSupported: boolean;
}

export async function runConnectionDiagnostics(): Promise<ConnectionDiagnosticsResult> {
  const turnConfigured = Boolean(import.meta.env.VITE_TURN_URL);
  const mediaDevicesAvailable =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  let srflxFound = false;
  let relayFound = false;
  let iceGatheringOk = false;

  if (typeof RTCPeerConnection !== 'undefined') {
    await new Promise<void>((resolve) => {
      const testPc = new RTCPeerConnection({ iceServers: buildIceServers() });
      testPc.createDataChannel('diag');
      const timeout = setTimeout(() => {
        testPc.close();
        resolve();
      }, 3200);

      testPc.onicecandidate = (e) => {
        if (!e.candidate) {
          clearTimeout(timeout);
          testPc.close();
          resolve();
          return;
        }
        iceGatheringOk = true;
        if (e.candidate.candidate.includes('typ srflx')) srflxFound = true;
        if (e.candidate.candidate.includes('typ relay')) relayFound = true;
      };

      testPc
        .createOffer()
        .then((offer) => testPc.setLocalDescription(offer))
        .catch(() => {
          clearTimeout(timeout);
          testPc.close();
          resolve();
        });
    });
  }

  return {
    iceGatheringOk,
    srflxFound,
    relayFound,
    turnConfigured,
    cameraSupported: mediaDevicesAvailable,
    micSupported: mediaDevicesAvailable,
  };
}
