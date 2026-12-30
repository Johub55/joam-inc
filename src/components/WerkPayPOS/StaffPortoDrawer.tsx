import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Radio,
  Mic,
  MicOff,
  Headphones,
  Volume2,
  VolumeX,
  X,
  Users,
  Power,
  Minimize2,
  Sliders,
  AlertCircle,
  Lock,
  Unlock,
  Plus,
  Trash2,
  Settings,
  AlertTriangle,
  Send,
  KeyRound,
  RotateCcw
} from 'lucide-react';
import { DEFAULT_PORTO_CHANNELS, useApp } from '../../context/AppContext';
import { fsDeleteDoc, fsSetDoc, fsSubscribeCollection } from '../../services/firebase';
import { limit, orderBy } from 'firebase/firestore';
import { showToast } from '../../services/appToast';
import type { PortoChannel } from '../../types';

interface StaffPortoDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onStatusChange?: (status: {
    connected: boolean;
    channelLabel: string;
    transmitting: boolean;
    onlineCount: number;
    anyoneSpeaking: boolean;
  }) => void;
}

interface PortoPeer {
  id: string;
  name: string;
  role: string;
  channel: string;
  transmitting: boolean;
  lastSeen: number;
}

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' }
  ]
};

// Self-contained subtle walkie-talkie chirp using WebAudio (never touches src/services/audio.ts)
function playPortoTone(kind: 'tx_start' | 'tx_end' | 'rx_start') {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (kind === 'tx_start') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.setValueAtTime(1240, now + 0.045);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.start(now);
      osc.stop(now + 0.12);
    } else if (kind === 'tx_end') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, now);
      osc.frequency.setValueAtTime(860, now + 0.05);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.start(now);
      osc.stop(now + 0.13);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(740, now);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.09);
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 250);
  } catch {}
}

// Minimal valid silent PCM WAV data URI (0.25s silence @ 8kHz 8-bit) so MediaSession receives earphone Play/Pause events
const SILENT_MEDIA_WAV_URI =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

function linearToMulawSample(sampleFloat: number): number {
  let sample = Math.max(-1, Math.min(1, sampleFloat)) * 32767;
  let sign = (sample >> 8) & 0x80;
  if (sign !== 0) sample = -sample;
  if (sample > MULAW_CLIP) sample = MULAW_CLIP;
  sample = sample + MULAW_BIAS;
  let exponent = 7;
  for (let expMask = 0x4000; (sample & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {}
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

function mulawToLinearSample(uVal: number): number {
  const c = (~uVal) & 0xff;
  const sign = c & 0x80;
  const exponent = (c >> 4) & 0x07;
  const mantissa = c & 0x0f;
  let sample = ((mantissa << 3) + MULAW_BIAS) << exponent;
  sample -= MULAW_BIAS;
  const signed = sign !== 0 ? -sample : sample;
  return signed / 32768;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function isTypingInEditable(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (target.closest('[contenteditable="true"]')) return true;
  return false;
}

export const StaffPortoDrawer: React.FC<StaffPortoDrawerProps> = ({
  isOpen,
  onClose,
  onStatusChange
}) => {
  const {
    currentPosUser,
    deviceId,
    portoChannels,
    savePortoChannels,
    portoEmergencyAlert,
    sendPortoEmergencyAlert,
    clearPortoEmergencyAlert
  } = useApp();

  const myPeerId = useMemo(
    () => `p_${(deviceId || 'dev').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14)}_${Math.random().toString(36).slice(2, 6)}`,
    [deviceId]
  );

  const isStaff = Boolean(
    currentPosUser &&
      currentPosUser.username !== 'bestel_kassa' &&
      currentPosUser.username !== 'klant' &&
      currentPosUser.username !== 'rpi' &&
      !currentPosUser.is_terminal_locked
  );

  const isManager = Boolean(
    currentPosUser &&
      (currentPosUser.is_admin ||
        currentPosUser.perms?.includes('manager') ||
        currentPosUser.username?.toLowerCase() === 'joas')
  );

  const channels = portoChannels.length > 0 ? portoChannels : DEFAULT_PORTO_CHANNELS;

  const [channel, setChannel] = useState<string>('porto:algemeen');
  const currentChanMeta = channels.find(c => c.id === channel) || channels[0] || DEFAULT_PORTO_CHANNELS[0];
  const [connected, setConnected] = useState<boolean>(false);
  const [handsfreeOpenMic, setHandsfreeOpenMic] = useState<boolean>(false);
  const [pttHeld, setPttHeld] = useState<boolean>(false);
  const pttHeldRef = useRef<boolean>(false);
  pttHeldRef.current = pttHeld;
  const [speakerMuted, setSpeakerMuted] = useState<boolean>(false);
  const [rogerBeepEnabled, setRogerBeepEnabled] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [audioBlocked, setAudioBlocked] = useState<boolean>(false);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [micActive, setMicActive] = useState<boolean>(false);
  const [lastRxMeta, setLastRxMeta] = useState<{ speaker: string; durationSec: number } | null>(null);
  const [replayingLast, setReplayingLast] = useState<boolean>(false);
  const [relayStatus, setRelayStatus] = useState<{
    active: boolean;
    rateLimited: boolean;
    retryInSec: number;
  }>({ active: false, rateLimited: false, retryInSec: 0 });

  // Channel Password Unlock State
  const [unlockedPasswords, setUnlockedPasswords] = useState<Record<string, string>>(() => {
    try {
      const raw = sessionStorage.getItem('wd_porto_unlocked');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [pendingLockedChannel, setPendingLockedChannel] = useState<PortoChannel | null>(null);
  const [unlockInput, setUnlockInput] = useState<string>('');
  const [unlockError, setUnlockError] = useState<string>('');

  // Manager Channel Admin State
  const [showChannelAdmin, setShowChannelAdmin] = useState<boolean>(false);
  const [newChanEmoji, setNewChanEmoji] = useState<string>('📡');
  const [newChanName, setNewChanName] = useState<string>('');
  const [newChanPassword, setNewChanPassword] = useState<string>('');
  const [editingPassId, setEditingPassId] = useState<string | null>(null);
  const [editingPassValue, setEditingPassValue] = useState<string>('');

  // Emergency Alert Composer State
  const [showEmergencyBox, setShowEmergencyBox] = useState<boolean>(false);
  const [emergencyDraft, setEmergencyDraft] = useState<string>('');
  const [sendingEmergency, setSendingEmergency] = useState<boolean>(false);

  // Audio Devices (Microphones & Earphones / Audio Output)
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>(() => localStorage.getItem('wd_porto_mic_id') || '');
  const [selectedSinkId, setSelectedSinkId] = useState<string>(() => localStorage.getItem('wd_porto_sink_id') || '');
  const [sinkSupported, setSinkSupported] = useState<boolean>(false);

  // Online Peers & Incoming Streams
  const [peers, setPeers] = useState<Record<string, PortoPeer>>({});
  const peersRef = useRef<Record<string, PortoPeer>>({});
  peersRef.current = peers;
  const [remoteStreamIds, setRemoteStreamIds] = useState<string[]>([]);

  const localStreamRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const seenSignalsRef = useRef<Set<string>>(new Set());
  const lastHelloTsRef = useRef<Map<string, number>>(new Map());
  const lastAudioSeqRef = useRef<Map<string, number>>(new Map());
  const mountTsRef = useRef<number>(Date.now());
  const broadcastChanRef = useRef<BroadcastChannel | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const audioAnalyserCtxRef = useRef<AudioContext | null>(null);
  const txProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const txSamplesRef = useRef<number[]>([]);
  const txSeqRef = useRef<number>(0);
  const txDcPrevInRef = useRef<number>(0);
  const txDcPrevOutRef = useRef<number>(0);
  const rxAudioCtxRef = useRef<AudioContext | null>(null);
  const rxGainRef = useRef<GainNode | null>(null);
  const rxIdleSuspendTimerRef = useRef<number | null>(null);
  const rxNextPlayTimeMapRef = useRef<Map<string, number>>(new Map());
  const rxLowPassStateRef = useRef<Map<string, number>>(new Map());
  const lastRxClipRef = useRef<{ fromId: string; speaker: string; sampleRate: number; samples: number[]; updatedAt: number } | null>(null);
  const keepAliveAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastMediaToggleRef = useRef<number>(0);
  const micReleaseTimerRef = useRef<number | null>(null);
  const micAcquiringRef = useRef<boolean>(false);
  const connectedRef = useRef<boolean>(false);
  connectedRef.current = connected;
  const firestoreRateLimitUntilRef = useRef<number>(0);
  const rateLimitBackoffMsRef = useRef<number>(3000);
  const lastAudioFirestoreWriteRef = useRef<number>(0);
  const iceSentCountRef = useRef<Map<string, number>>(new Map());
  const relayNoticeRef = useRef<boolean>(false);

  const isTransmitting = connected && (pttHeld || handsfreeOpenMic);
  const isTransmittingRef = useRef<boolean>(false);
  isTransmittingRef.current = isTransmitting;
  const speakerMutedRef = useRef<boolean>(false);
  speakerMutedRef.current = speakerMuted;

  const isChannelUnlocked = useCallback(
    (ch: PortoChannel): boolean => {
      if (!ch.locked || !ch.password) return true;
      return unlockedPasswords[ch.id] === ch.password;
    },
    [unlockedPasswords]
  );

  // Keep active channel valid if deleted or locked remotely
  useEffect(() => {
    const match = channels.find(c => c.id === channel);
    if (!match) {
      setChannel(channels[0]?.id || 'porto:algemeen');
      return;
    }
    if (!isChannelUnlocked(match)) {
      const openCh = channels.find(c => isChannelUnlocked(c));
      if (openCh) {
        setChannel(openCh.id);
      }
    }
  }, [channels, channel, isChannelUnlocked]);

  const tryPlayAudioElement = useCallback(
    (el: HTMLAudioElement) => {
      el.volume = 1;
      el.muted = speakerMuted;
      const anyEl = el as any;
      if (selectedSinkId && typeof anyEl.setSinkId === 'function') {
        anyEl.setSinkId(selectedSinkId).catch(() => {});
      }
      if (!speakerMuted && el.srcObject) {
        el.play()
          .then(() => setAudioBlocked(false))
          .catch(() => setAudioBlocked(true));
      }
    },
    [speakerMuted, selectedSinkId]
  );

  const ensureRxAudioEngine = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!rxAudioCtxRef.current || rxAudioCtxRef.current.state === 'closed') {
        const ctx = new AudioCtx();
        const gain = ctx.createGain();
        gain.gain.value = speakerMutedRef.current ? 0 : 1.15;
        gain.connect(ctx.destination);
        rxAudioCtxRef.current = ctx;
        rxGainRef.current = gain;
        rxNextPlayTimeMapRef.current.clear();
      }
      if (rxAudioCtxRef.current.state === 'suspended') {
        rxAudioCtxRef.current.resume().catch(() => {});
      }
      if (rxGainRef.current) {
        rxGainRef.current.gain.value = speakerMutedRef.current ? 0 : 1.15;
      }
      if (rxIdleSuspendTimerRef.current !== null) {
        window.clearTimeout(rxIdleSuspendTimerRef.current);
      }
      rxIdleSuspendTimerRef.current = window.setTimeout(() => {
        rxIdleSuspendTimerRef.current = null;
        if (rxAudioCtxRef.current && rxAudioCtxRef.current.state === 'running') {
          rxAudioCtxRef.current.suspend().catch(() => {});
        }
      }, 2500);
      return rxAudioCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  const unlockAllAudioPlayback = useCallback(() => {
    setAudioBlocked(false);
    ensureRxAudioEngine();
    audioElsRef.current.forEach(el => {
      el.volume = 1;
      el.muted = speakerMuted;
      if (!speakerMuted && el.srcObject) {
        el.play()
          .then(() => setAudioBlocked(false))
          .catch(() => setAudioBlocked(true));
      }
    });
    if (isTransmittingRef.current && audioAnalyserCtxRef.current && audioAnalyserCtxRef.current.state === 'suspended') {
      audioAnalyserCtxRef.current.resume().catch(() => {});
    }
  }, [speakerMuted, ensureRxAudioEngine]);

  // Enumerate microphones and earphones
  const refreshAudioDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setInputDevices(list.filter(d => d.kind === 'audioinput'));
      setOutputDevices(list.filter(d => d.kind === 'audiooutput'));
      const testEl = document.createElement('audio') as any;
      setSinkSupported(typeof testEl.setSinkId === 'function');
    } catch {}
  }, []);

  useEffect(() => {
    if (!isStaff) return;
    refreshAudioDevices();
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    if (!md?.addEventListener) return;
    md.addEventListener('devicechange', refreshAudioDevices);
    return () => md.removeEventListener('devicechange', refreshAudioDevices);
  }, [isStaff, refreshAudioDevices]);

  // Sync rxGain volume whenever mute changes
  useEffect(() => {
    if (rxGainRef.current) {
      rxGainRef.current.gain.value = speakerMuted ? 0 : 1.15;
    }
  }, [speakerMuted]);

  // Apply selected audio output (oortjes) and mute state to all active peer audio elements
  useEffect(() => {
    audioElsRef.current.forEach(el => {
      tryPlayAudioElement(el);
    });
  }, [selectedSinkId, speakerMuted, remoteStreamIds, tryPlayAudioElement]);

  // Enable/disable outgoing mic track cleanly based on PTT / Handsfree
  useEffect(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    stream.getAudioTracks().forEach(track => {
      track.enabled = isTransmitting;
    });
  }, [isTransmitting]);

  const sendPortoSignal = useCallback(
    async (payload: {
      type: 'PORTO_HELLO' | 'PORTO_OFFER' | 'PORTO_ANSWER' | 'PORTO_ICE' | 'PORTO_BYE' | 'PORTO_AUDIO';
      toId?: string;
      targetId?: string;
      text?: string;
      sdp?: { type: string; sdp?: string };
      candidate?: RTCIceCandidateInit;
    }) => {
      if (!currentPosUser) return;
      // Use fixed overwriting doc IDs for presence & live audio to prevent Firestore bloat & multi-second lag
      let sigId = `psig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      if (payload.type === 'PORTO_AUDIO') {
        sigId = `porto_tx_${myPeerId}`;
      } else if (payload.type === 'PORTO_HELLO') {
        sigId = `porto_peer_${myPeerId}`;
      } else if (payload.type === 'PORTO_OFFER' && payload.toId) {
        sigId = `porto_offer_${myPeerId}_${payload.toId}`;
      } else if (payload.type === 'PORTO_ANSWER' && payload.toId) {
        sigId = `porto_answer_${myPeerId}_${payload.toId}`;
      }

      const msg: Record<string, any> = {
        type: payload.type,
        fromId: myPeerId,
        senderId: myPeerId,
        fromName: currentPosUser.name || currentPosUser.username,
        senderName: currentPosUser.name || currentPosUser.username,
        fromRole: currentPosUser.is_admin ? 'Manager' : 'Medewerker',
        targetId: payload.targetId || channel,
        ts: Date.now()
      };
      if (payload.toId) msg.toId = payload.toId;
      if (payload.text !== undefined) msg.text = String(payload.text).slice(0, 1950);
      if (payload.sdp) msg.sdp = payload.sdp;
      if (payload.candidate) msg.candidate = payload.candidate;

      try {
        broadcastChanRef.current?.postMessage(msg);
      } catch {}

      const nowMs = Date.now();
      // Respect rate-limit cooldown so we don't keep hammering Firestore with Rate exceeded
      if (nowMs < firestoreRateLimitUntilRef.current) {
        return;
      }

      // Cap ICE candidates per peer to avoid signaling bursts on campus Wi-Fi (e.g. eduroam)
      if (payload.type === 'PORTO_ICE' && payload.toId) {
        const sent = iceSentCountRef.current.get(payload.toId) || 0;
        if (sent >= 10) return;
        iceSentCountRef.current.set(payload.toId, sent + 1);
      }

      // Strict minimum interval for Firestore relay audio writes (~4.5-5 writes/sec max)
      if (payload.type === 'PORTO_AUDIO') {
        if (nowMs - lastAudioFirestoreWriteRef.current < 180) {
          return;
        }
        lastAudioFirestoreWriteRef.current = nowMs;
      }

      fsSetDoc('phone_signals', sigId, msg)
        .then(() => {
          if (rateLimitBackoffMsRef.current > 3000 || firestoreRateLimitUntilRef.current > 0) {
            rateLimitBackoffMsRef.current = 3000;
            firestoreRateLimitUntilRef.current = 0;
            setRelayStatus(prev => (prev.rateLimited ? { ...prev, rateLimited: false, retryInSec: 0 } : prev));
          }
        })
        .catch((err: any) => {
          const errStr = String(err?.code || err?.message || err || '').toLowerCase();
          if (
            errStr.includes('resource-exhausted') ||
            errStr.includes('rate exceeded') ||
            errStr.includes('quota') ||
            errStr.includes('429') ||
            errStr.includes('too many')
          ) {
            const backoff = rateLimitBackoffMsRef.current;
            firestoreRateLimitUntilRef.current = Date.now() + backoff;
            rateLimitBackoffMsRef.current = Math.min(15000, backoff * 2);
            setRelayStatus(prev => ({
              ...prev,
              rateLimited: true,
              retryInSec: Math.ceil(backoff / 1000)
            }));
            window.setTimeout(() => {
              if (Date.now() >= firestoreRateLimitUntilRef.current) {
                setRelayStatus(prev => (prev.rateLimited ? { ...prev, rateLimited: false, retryInSec: 0 } : prev));
              }
            }, backoff + 150);
          }
        });
    },
    [currentPosUser, myPeerId, channel]
  );

  const sendPortoSignalRef = useRef(sendPortoSignal);
  sendPortoSignalRef.current = sendPortoSignal;
  const channelRef = useRef(channel);
  channelRef.current = channel;

  const closePeerConnection = useCallback((peerId: string) => {
    const pc = pcsRef.current.get(peerId);
    if (pc) {
      try {
        pc.close();
      } catch {}
      pcsRef.current.delete(peerId);
    }
    pendingIceRef.current.delete(peerId);
    iceSentCountRef.current.delete(peerId);
    if (remoteStreamsRef.current.has(peerId)) {
      remoteStreamsRef.current.delete(peerId);
      setRemoteStreamIds(Array.from(remoteStreamsRef.current.keys()));
    }
    const audioEl = audioElsRef.current.get(peerId);
    if (audioEl) {
      audioEl.srcObject = null;
      audioElsRef.current.delete(peerId);
    }
  }, []);

  const releaseIdleMic = useCallback(() => {
    if (micReleaseTimerRef.current !== null) {
      window.clearTimeout(micReleaseTimerRef.current);
      micReleaseTimerRef.current = null;
    }
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (txProcessorRef.current) {
      try { txProcessorRef.current.disconnect(); } catch {}
      txProcessorRef.current.onaudioprocess = null;
      txProcessorRef.current = null;
    }
    txSamplesRef.current = [];
    if (audioAnalyserCtxRef.current) {
      audioAnalyserCtxRef.current.close().catch(() => {});
      audioAnalyserCtxRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(t => {
        try { t.stop(); } catch {}
      });
      localStreamRef.current = null;
    }
    pcsRef.current.forEach(pc => {
      try {
        pc.getSenders().forEach(sender => {
          if (sender.track && sender.track.kind === 'audio') {
            sender.replaceTrack(null).catch(() => {});
          }
        });
      } catch {}
    });
    setMicLevel(0);
    setMicActive(false);
  }, []);

  const attachLocalStreamToPipeline = useCallback((stream: MediaStream) => {
    const audioTrack = stream.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = true;
      pcsRef.current.forEach(pc => {
        try {
          const audioSender = pc.getSenders().find(s => !s.track || s.track.kind === 'audio');
          if (audioSender) {
            audioSender.replaceTrack(audioTrack).catch(() => {});
          } else {
            pc.addTrack(audioTrack, stream);
          }
        } catch {}
      });
    }

    // Tear down any previous analyser/encoder before creating fresh ones
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (txProcessorRef.current) {
      try { txProcessorRef.current.disconnect(); } catch {}
      txProcessorRef.current.onaudioprocess = null;
      txProcessorRef.current = null;
    }
    if (audioAnalyserCtxRef.current) {
      audioAnalyserCtxRef.current.close().catch(() => {});
      audioAnalyserCtxRef.current = null;
    }

    // Setup live mic VU analyser + 12kHz G.711 mu-law voice chunk capture relay fallback
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        audioAnalyserCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);

        // Low-latency clean voice encoder (12kHz anti-aliased boxcar downsampling + DC block, 65ms chunks)
        const processor = ctx.createScriptProcessor(1024, 1, 1);
        const muteGain = ctx.createGain();
        muteGain.gain.value = 0;
        src.connect(processor);
        processor.connect(muteGain);
        muteGain.connect(ctx.destination);
        txProcessorRef.current = processor;
        txSamplesRef.current = [];
        txDcPrevInRef.current = 0;
        txDcPrevOutRef.current = 0;

        // Quota-friendly voice relay encoder (6kHz anti-aliased mu-law, 220ms chunks = ~4.5 writes/sec max, fits < 1950 rule limit)
        const TARGET_SR = 6000;
        const CHUNK_SAMPLES = 1320; // 220ms @ 6kHz (~1760 chars base64)
        const ratio = Math.max(1, ctx.sampleRate / TARGET_SR);

        processor.onaudioprocess = (ev) => {
          if (!isTransmittingRef.current) {
            txSamplesRef.current = [];
            return;
          }
          const input = ev.inputBuffer.getChannelData(0);
          const buf = txSamplesRef.current;

          // Anti-aliasing boxcar average downsampler + DC-blocking high-pass filter
          let prevIn = txDcPrevInRef.current;
          let prevOut = txDcPrevOutRef.current;
          const outCount = Math.floor(input.length / ratio);
          for (let k = 0; k < outCount; k++) {
            const start = Math.floor(k * ratio);
            const end = Math.min(input.length, Math.max(start + 1, Math.floor((k + 1) * ratio)));
            let sum = 0;
            for (let idx = start; idx < end; idx++) {
              sum += input[idx];
            }
            const avg = sum / (end - start);
            const hp = avg - prevIn + 0.992 * prevOut;
            prevIn = avg;
            prevOut = hp;
            buf.push(Math.tanh(hp * 1.15));
          }
          txDcPrevInRef.current = prevIn;
          txDcPrevOutRef.current = prevOut;

          if (buf.length >= CHUNK_SAMPLES) {
            if (buf.length > CHUNK_SAMPLES * 2) {
              buf.splice(0, buf.length - CHUNK_SAMPLES);
            }
            const chunk = buf.splice(0, CHUNK_SAMPLES);
            let sumSq = 0;
            for (let j = 0; j < chunk.length; j++) {
              sumSq += chunk[j] * chunk[j];
            }
            const rms = Math.sqrt(sumSq / chunk.length);
            if (rms > 0.005) {
              const activeChan = channelRef.current;
              const peersOnChannel = (Object.values(peersRef.current) as PortoPeer[]).filter(
                p => p.channel === activeChan
              );
              const anyPeerNeedsRelay = peersOnChannel.some(p => {
                const pc = pcsRef.current.get(p.id);
                return !pc || (pc.iceConnectionState !== 'connected' && pc.iceConnectionState !== 'completed');
              });
              if (relayNoticeRef.current !== anyPeerNeedsRelay) {
                relayNoticeRef.current = anyPeerNeedsRelay;
                setRelayStatus(prev => (prev.active === anyPeerNeedsRelay ? prev : { ...prev, active: anyPeerNeedsRelay }));
              }
              const mulaw = new Uint8Array(chunk.length);
              for (let k = 0; k < chunk.length; k++) {
                mulaw[k] = linearToMulawSample(chunk[k]);
              }
              const seq = ++txSeqRef.current;
              const payloadText = `${seq}|${TARGET_SR}|${uint8ToBase64(mulaw)}`;
              if (anyPeerNeedsRelay) {
                sendPortoSignalRef.current({
                  type: 'PORTO_AUDIO',
                  targetId: activeChan,
                  text: payloadText
                }).catch(() => {});
              } else {
                try {
                  broadcastChanRef.current?.postMessage({
                    type: 'PORTO_AUDIO',
                    fromId: myPeerId,
                    targetId: activeChan,
                    text: payloadText,
                    ts: Date.now()
                  });
                } catch {}
              }
            }
          }
        };

        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!audioAnalyserCtxRef.current || !localStreamRef.current) {
            analyserRafRef.current = null;
            setMicLevel(0);
            return;
          }
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((a, b) => a + b, 0) / data.length;
          setMicLevel(Math.min(100, Math.round((avg / 140) * 100)));
          analyserRafRef.current = requestAnimationFrame(tick);
        };
        analyserRafRef.current = requestAnimationFrame(tick);
      }
    } catch {}
  }, [myPeerId]);

  const acquireLiveMic = useCallback(async (micIdOverride?: string, forceKeep = false): Promise<MediaStream | null> => {
    if (micReleaseTimerRef.current !== null) {
      window.clearTimeout(micReleaseTimerRef.current);
      micReleaseTimerRef.current = null;
    }
    const existing = localStreamRef.current;
    const hasLiveTrack = Boolean(existing && existing.getAudioTracks().some(t => t.readyState === 'live'));
    if (existing && hasLiveTrack) {
      existing.getAudioTracks().forEach(t => {
        t.enabled = true;
      });
      if (audioAnalyserCtxRef.current && audioAnalyserCtxRef.current.state === 'suspended') {
        audioAnalyserCtxRef.current.resume().catch(() => {});
      }
      setMicActive(true);
      return existing;
    }
    if (micAcquiringRef.current) return null;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return null;

    micAcquiringRef.current = true;
    const micIdToUse = micIdOverride !== undefined ? micIdOverride : selectedMicId;
    try {
      const audioConstraint: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(micIdToUse ? { deviceId: { exact: micIdToUse } } : {})
      };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
      if (!forceKeep && !connectedRef.current) {
        stream.getTracks().forEach(t => t.stop());
        return null;
      }
      if (!forceKeep && !isTransmittingRef.current) {
        // User already released PTT before mic finished waking up
        stream.getTracks().forEach(t => t.stop());
        return null;
      }
      localStreamRef.current = stream;
      attachLocalStreamToPipeline(stream);
      setMicActive(true);
      setErrorMsg('');
      return stream;
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'NotAllowedError'
          ? 'Geef browsertoestemming voor je microfoon om live te praten via de porto.'
          : err?.message || 'Kon microfoon niet openen.'
      );
      setMicActive(false);
      return null;
    } finally {
      micAcquiringRef.current = false;
    }
  }, [selectedMicId, attachLocalStreamToPipeline]);

  const stopPorto = useCallback(
    (notifyPeers = true) => {
      if (notifyPeers && connected) {
        sendPortoSignal({ type: 'PORTO_BYE', targetId: channel }).catch(() => {});
      }
      fsDeleteDoc('phone_signals', `porto_peer_${myPeerId}`).catch(() => {});
      fsDeleteDoc('phone_signals', `porto_tx_${myPeerId}`).catch(() => {});
      releaseIdleMic();
      rxNextPlayTimeMapRef.current.clear();
      rxLowPassStateRef.current.clear();
      if (rxIdleSuspendTimerRef.current !== null) {
        window.clearTimeout(rxIdleSuspendTimerRef.current);
        rxIdleSuspendTimerRef.current = null;
      }
      if (rxAudioCtxRef.current && rxAudioCtxRef.current.state === 'running') {
        rxAudioCtxRef.current.suspend().catch(() => {});
      }
      if (keepAliveAudioRef.current) {
        try { keepAliveAudioRef.current.pause(); } catch {}
      }
      pcsRef.current.forEach((pc, pid) => {
        try {
          pc.close();
        } catch {}
        pcsRef.current.delete(pid);
      });
      pendingIceRef.current.clear();
      iceSentCountRef.current.clear();
      remoteStreamsRef.current.clear();
      audioElsRef.current.forEach(el => {
        el.srcObject = null;
      });
      audioElsRef.current.clear();
      setRemoteStreamIds([]);
      setPttHeld(false);
      setHandsfreeOpenMic(false);
      setAudioBlocked(false);
      relayNoticeRef.current = false;
      setRelayStatus({ active: false, rateLimited: false, retryInSec: 0 });
      connectedRef.current = false;
      setConnected(false);
    },
    [connected, sendPortoSignal, channel, myPeerId, releaseIdleMic]
  );

  const startPorto = async (overrideMicId?: string, autoStartHandsfree = false) => {
    setErrorMsg('');
    setAudioBlocked(false);
    ensureRxAudioEngine();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Microfoon niet ondersteund in deze browser.');
      return;
    }

    const micIdToUse = overrideMicId !== undefined ? overrideMicId : selectedMicId;

    try {
      const audioConstraint: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(micIdToUse ? { deviceId: { exact: micIdToUse } } : {})
      };
      // Verify mic permission once on connect and enumerate devices
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
      await refreshAudioDevices();

      connectedRef.current = true;
      setConnected(true);

      if (autoStartHandsfree) {
        localStreamRef.current = stream;
        attachLocalStreamToPipeline(stream);
        setMicActive(true);
        setHandsfreeOpenMic(true);
      } else {
        // Release microphone immediately so OS mic indicator and Bluetooth HFP stay asleep until PTT is pressed
        stream.getTracks().forEach(t => {
          try { t.stop(); } catch {}
        });
        setMicActive(false);
        setMicLevel(0);
      }

      if (rogerBeepEnabled) playPortoTone('tx_start');
      showToast(
        autoStartHandsfree
          ? 'Medewerker Porto verbonden (handsfree microfoon actief)!'
          : 'Medewerker Porto verbonden — microfoon slaapt tot je spreekt!',
        'success'
      );
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'NotAllowedError'
          ? 'Geef browsertoestemming voor je microfoon om live te praten via de porto.'
          : err?.message || 'Kon microfoon niet starten.'
      );
    }
  };

  // Switch selected mic cleanly (if currently transmitting, reopen immediately with new mic)
  const handleSelectMic = async (micId: string) => {
    setSelectedMicId(micId);
    try {
      localStorage.setItem('wd_porto_mic_id', micId);
    } catch {}
    if (connected && isTransmittingRef.current) {
      releaseIdleMic();
      setTimeout(() => {
        acquireLiveMic(micId, handsfreeOpenMic);
      }, 120);
    }
  };

  const handleSelectSink = (sinkId: string) => {
    setSelectedSinkId(sinkId);
    try {
      localStorage.setItem('wd_porto_sink_id', sinkId);
    } catch {}
  };

  const flushPendingIceCandidates = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(peerId);
    if (!queued || queued.length === 0) return;
    pendingIceRef.current.delete(peerId);
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {}
    }
  }, []);

  const getOrCreatePeerConnection = useCallback(
    (remoteId: string): RTCPeerConnection => {
      const existing = pcsRef.current.get(remoteId);
      if (existing && existing.connectionState !== 'failed' && existing.connectionState !== 'closed') {
        return existing;
      }
      if (existing) {
        closePeerConnection(remoteId);
      }

      const pc = new RTCPeerConnection(ICE_SERVERS);
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => {
          pc.addTrack(track, localStreamRef.current!);
        });
      } else {
        try {
          pc.addTransceiver('audio', { direction: 'sendrecv' });
        } catch {}
      }

      pc.onicecandidate = event => {
        if (event.candidate) {
          sendPortoSignal({
            type: 'PORTO_ICE',
            toId: remoteId,
            targetId: channel,
            candidate: event.candidate.toJSON()
          });
        }
      };

      pc.ontrack = event => {
        const stream = event.streams?.[0] || new MediaStream([event.track]);
        remoteStreamsRef.current.set(remoteId, stream);
        setRemoteStreamIds(Array.from(remoteStreamsRef.current.keys()));
        const existingAudio = audioElsRef.current.get(remoteId);
        if (existingAudio) {
          if (existingAudio.srcObject !== stream) {
            existingAudio.srcObject = stream;
          }
          tryPlayAudioElement(existingAudio);
        }
        event.track.onunmute = () => {
          const el = audioElsRef.current.get(remoteId);
          if (el) tryPlayAudioElement(el);
        };
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
          closePeerConnection(remoteId);
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeerConnection(remoteId);
        }
      };

      pcsRef.current.set(remoteId, pc);
      return pc;
    },
    [sendPortoSignal, channel, closePeerConnection, tryPlayAudioElement]
  );

  // Signaling listener (BroadcastChannel + Firestore phone_signals)
  useEffect(() => {
    if (!isStaff) return;

    const handleSignal = async (data: any) => {
      if (!data || typeof data.type !== 'string' || !data.type.startsWith('PORTO_')) return;
      if (data.fromId === myPeerId) return;

      const sigType = data.type;
      const fromId = String(data.fromId || '');
      const sigChannel = String(data.targetId || 'porto:algemeen');
      if (!fromId) return;

      if (sigType === 'PORTO_BYE') {
        setPeers(prev => {
          const next = { ...prev };
          delete next[fromId];
          return next;
        });
        closePeerConnection(fromId);
        return;
      }

      if (sigType === 'PORTO_HELLO') {
        const wasTx = Boolean(peersRef.current[fromId]?.transmitting);
        const nowTx = data.text === 'tx';
        if (!wasTx && nowTx && sigChannel === channel && connected && rogerBeepEnabled && !speakerMuted) {
          playPortoTone('rx_start');
        }

        setPeers(prev => ({
          ...prev,
          [fromId]: {
            id: fromId,
            name: String(data.fromName || 'Collega'),
            role: String(data.fromRole || 'Medewerker'),
            channel: sigChannel,
            transmitting: nowTx,
            lastSeen: Date.now()
          }
        }));

        // Initiate WebRTC offer deterministically when both are connected on the same channel
        const existingPc = pcsRef.current.get(fromId);
        const needsOffer =
          !existingPc ||
          existingPc.connectionState === 'failed' ||
          existingPc.connectionState === 'closed' ||
          existingPc.iceConnectionState === 'disconnected';
        if (connected && sigChannel === channel && myPeerId < fromId && needsOffer) {
          if (existingPc) {
            closePeerConnection(fromId);
          }
          try {
            const pc = getOrCreatePeerConnection(fromId);
            const offer = await pc.createOffer({ offerToReceiveAudio: true });
            await pc.setLocalDescription(offer);
            sendPortoSignal({
              type: 'PORTO_OFFER',
              toId: fromId,
              targetId: channel,
              sdp: { type: offer.type, sdp: offer.sdp }
            });
          } catch {}
        }
        return;
      }

      if (!connected || sigChannel !== channel) return;

      if (sigType === 'PORTO_AUDIO' && typeof data.text === 'string' && data.text.length > 0) {
        if (speakerMutedRef.current) return;
        const pc = pcsRef.current.get(fromId);
        const hasLiveWebRtc = Boolean(
          pc &&
            (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') &&
            remoteStreamsRef.current.has(fromId) &&
            !audioBlocked
        );
        if (hasLiveWebRtc) return;

        // Parse "seq|sr|b64" (new quota-friendly relay), "seq|b64" (legacy 12kHz), or plain b64 (8kHz)
        const parts = data.text.split('|');
        let seq = 0;
        let b64Payload = data.text;
        let sampleRate = 8000;
        if (parts.length >= 3) {
          seq = Number(parts[0]) || 0;
          const parsedSr = Number(parts[1]);
          sampleRate = parsedSr >= 4000 && parsedSr <= 24000 ? parsedSr : 6000;
          b64Payload = parts.slice(2).join('|');
          const prevSeq = lastAudioSeqRef.current.get(fromId) || 0;
          if (seq > 0 && seq <= prevSeq) return;
          if (seq > 0) lastAudioSeqRef.current.set(fromId, seq);
        } else if (parts.length === 2) {
          seq = Number(parts[0]) || 0;
          b64Payload = parts[1];
          sampleRate = 12000;
          const prevSeq = lastAudioSeqRef.current.get(fromId) || 0;
          if (seq > 0 && seq <= prevSeq) return;
          if (seq > 0) lastAudioSeqRef.current.set(fromId, seq);
        }

        const ctx = ensureRxAudioEngine();
        const gain = rxGainRef.current;
        if (!ctx || !gain) return;
        try {
          const bytes = base64ToUint8(b64Payload);
          if (bytes.length === 0) return;
          const buf = ctx.createBuffer(1, bytes.length, sampleRate);
          const chData = buf.getChannelData(0);

          const now = ctx.currentTime;
          const prevScheduled = rxNextPlayTimeMapRef.current.get(fromId) || 0;
          const isGap = prevScheduled <= now - 0.02 || prevScheduled === 0;
          let startAt = Math.max(now + 0.02, prevScheduled);
          // Match jitter buffer cap to chunk duration so 220ms relay packets never chop each other off
          const maxJitterAhead = sampleRate <= 8000 ? 0.65 : 0.16;
          if (startAt - now > maxJitterAhead) {
            startAt = now + 0.03;
          }

          // Decode mu-law with gentle 1st-order smoothing to reduce quantization hiss & edge clicks
          let lp = rxLowPassStateRef.current.get(fromId) || 0;
          const fadeSamples = Math.min(36, Math.floor(bytes.length / 4));
          for (let i = 0; i < bytes.length; i++) {
            const raw = mulawToLinearSample(bytes[i]);
            lp = lp + 0.68 * (raw - lp);
            let s = lp;
            if (isGap && i < fadeSamples) {
              s *= i / fadeSamples;
            }
            chData[i] = s;
          }
          rxLowPassStateRef.current.set(fromId, lp);

          // Buffer last received voice message in RAM (max 15s, zero cloud reads) for 1-tap replay
          const nowMs = Date.now();
          const speakerName = String(data.fromName || peersRef.current.get(fromId)?.name || 'Collega');
          const curClip = lastRxClipRef.current;
          const shouldReset =
            !curClip ||
            curClip.fromId !== fromId ||
            curClip.sampleRate !== sampleRate ||
            nowMs - curClip.updatedAt > 1800;
          const maxSamples = sampleRate * 15;
          const target = shouldReset
            ? { fromId, speaker: speakerName, sampleRate, samples: [] as number[], updatedAt: nowMs }
            : curClip;
          target.speaker = speakerName;
          target.updatedAt = nowMs;
          for (let i = 0; i < chData.length; i++) {
            target.samples.push(chData[i]);
          }
          if (target.samples.length > maxSamples) {
            target.samples.splice(0, target.samples.length - maxSamples);
          }
          lastRxClipRef.current = target;
          if (target.samples.length >= sampleRate * 0.25) {
            setLastRxMeta({
              speaker: target.speaker,
              durationSec: Math.max(1, Math.round(target.samples.length / sampleRate))
            });
          }

          const srcNode = ctx.createBufferSource();
          srcNode.buffer = buf;
          srcNode.connect(gain);
          srcNode.start(startAt);
          rxNextPlayTimeMapRef.current.set(fromId, startAt + buf.duration);
        } catch {}
        return;
      }

      if (data.toId && data.toId !== myPeerId) return;

      if (sigType === 'PORTO_OFFER' && data.sdp) {
        try {
          const pc = getOrCreatePeerConnection(fromId);
          if (pc.signalingState !== 'stable') {
            if (myPeerId > fromId) {
              // Polite peer rolls back local offer
              await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
            } else {
              return;
            }
          }
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          await flushPendingIceCandidates(fromId, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendPortoSignal({
            type: 'PORTO_ANSWER',
            toId: fromId,
            targetId: channel,
            sdp: { type: answer.type, sdp: answer.sdp }
          });
        } catch {}
      } else if (sigType === 'PORTO_ANSWER' && data.sdp) {
        try {
          const pc = pcsRef.current.get(fromId);
          if (pc && pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            await flushPendingIceCandidates(fromId, pc);
          }
        } catch {}
      } else if (sigType === 'PORTO_ICE' && data.candidate) {
        try {
          const pc = pcsRef.current.get(fromId);
          if (pc && pc.remoteDescription && pc.remoteDescription.type) {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
          } else {
            const q = pendingIceRef.current.get(fromId) || [];
            if (q.length < 40) {
              q.push(data.candidate);
              pendingIceRef.current.set(fromId, q);
            }
          }
        } catch {}
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel('wd_porto_channel');
      broadcastChanRef.current = bc;
      bc.onmessage = e => handleSignal(e.data);
    } catch {}

    const unsub = (isOpen || connected)
      ? fsSubscribeCollection<any>(
          'phone_signals',
          rows => {
            const now = Date.now();
            const sorted = [...rows].sort((a, b) => Number(a.ts || 0) - Number(b.ts || 0));
            if (seenSignalsRef.current.size > 400) {
              seenSignalsRef.current.clear();
            }
            for (const row of sorted) {
              const sigType = String(row.type || '');
              if (!sigType.startsWith('PORTO_')) continue;
              const docId = String(row._docId || '');
              const fromId = String(row.fromId || '');
              const ts = Number(row.ts || 0);
              if (fromId === myPeerId) continue;

              // Overwriting audio docs (porto_tx_*) must never be permanently blocked in seenSignalsRef
              if (sigType === 'PORTO_AUDIO') {
                if (now - ts > 1400) continue;
                handleSignal(row);
                continue;
              }

              // Overwriting presence docs (porto_peer_*) track latest timestamp per peer
              if (sigType === 'PORTO_HELLO') {
                if (now - ts > 45000) continue;
                const prevTs = lastHelloTsRef.current.get(fromId) || 0;
                if (ts <= prevTs) continue;
                lastHelloTsRef.current.set(fromId, ts);
                handleSignal(row);
                continue;
              }

              const key = `${docId || sigType}_${fromId}_${ts}`;
              if (seenSignalsRef.current.has(key)) continue;
              seenSignalsRef.current.add(key);
              if (ts < mountTsRef.current - 12000) continue;
              handleSignal(row);
            }
          },
          () => {},
          [orderBy('ts', 'desc'), limit(10)]
        )
      : () => {};

    return () => {
      if (bc) bc.close();
      broadcastChanRef.current = null;
      unsub();
    };
  }, [
    isStaff,
    isOpen,
    myPeerId,
    connected,
    channel,
    rogerBeepEnabled,
    speakerMuted,
    audioBlocked,
    ensureRxAudioEngine,
    getOrCreatePeerConnection,
    sendPortoSignal,
    closePeerConnection,
    flushPendingIceCandidates
  ]);

  // Periodic heartbeat & stale peer cleanup (15s interval to stay Firestore quota-friendly)
  useEffect(() => {
    if (!isStaff || !connected) return;
    sendPortoSignal({
      type: 'PORTO_HELLO',
      targetId: channel,
      text: isTransmitting ? 'tx' : 'idle'
    });

    const hb = setInterval(() => {
      sendPortoSignal({
        type: 'PORTO_HELLO',
        targetId: channel,
        text: isTransmitting ? 'tx' : 'idle'
      });

      const cutoff = Date.now() - 75000;
      setPeers(prev => {
        let changed = false;
        const next: Record<string, PortoPeer> = {};
        for (const [k, v] of Object.entries(prev) as [string, PortoPeer][]) {
          if (v && v.lastSeen >= cutoff) {
            next[k] = v;
          } else {
            changed = true;
            closePeerConnection(k);
          }
        }
        return changed ? next : prev;
      });
    }, 30000);

    return () => clearInterval(hb);
  }, [isStaff, connected, channel, isTransmitting, sendPortoSignal, closePeerConnection]);

  const switchChannelDirect = (nextChannelId: string) => {
    if (nextChannelId === channel) return;
    if (connected) {
      sendPortoSignal({ type: 'PORTO_BYE', targetId: channel }).catch(() => {});
      pcsRef.current.forEach((_, pid) => closePeerConnection(pid));
    }
    setChannel(nextChannelId);
  };

  const handleSelectChannelClick = (ch: PortoChannel) => {
    if (ch.id === channel) return;
    if (!isChannelUnlocked(ch)) {
      setPendingLockedChannel(ch);
      setUnlockInput('');
      setUnlockError('');
      return;
    }
    setPendingLockedChannel(null);
    switchChannelDirect(ch.id);
  };

  const handleConfirmUnlockChannel = () => {
    if (!pendingLockedChannel) return;
    if (unlockInput.trim() !== String(pendingLockedChannel.password || '')) {
      setUnlockError('Onjuist kanaalwachtwoord!');
      return;
    }
    const nextUnlocked = {
      ...unlockedPasswords,
      [pendingLockedChannel.id]: String(pendingLockedChannel.password || '')
    };
    setUnlockedPasswords(nextUnlocked);
    try {
      sessionStorage.setItem('wd_porto_unlocked', JSON.stringify(nextUnlocked));
    } catch {}
    const targetId = pendingLockedChannel.id;
    setPendingLockedChannel(null);
    setUnlockInput('');
    setUnlockError('');
    switchChannelDirect(targetId);
    showToast(`Kanaal ontgrendeld!`, 'success');
  };

  const handleCreateChannel = async () => {
    const cleanName = newChanName.trim().slice(0, 48);
    if (!cleanName) {
      showToast('Vul eerst een kanaalnaam in.', 'warning');
      return;
    }
    const pwd = newChanPassword.trim().slice(0, 64);
    const newCh: PortoChannel = {
      id: `porto:c_${Date.now().toString(36)}`,
      label: cleanName,
      short: cleanName.slice(0, 14),
      emoji: (newChanEmoji.trim() || '📻').slice(0, 6),
      ...(pwd ? { password: pwd, locked: true } : { locked: false }),
      isDefault: false
    };
    const next = [...channels, newCh];
    if (pwd) {
      const nextU = { ...unlockedPasswords, [newCh.id]: pwd };
      setUnlockedPasswords(nextU);
      try { sessionStorage.setItem('wd_porto_unlocked', JSON.stringify(nextU)); } catch {}
    }
    setNewChanName('');
    setNewChanPassword('');
    const res = await savePortoChannels(next);
    showToast(res.message, res.success ? 'success' : 'error');
  };

  const handleSaveChannelPassword = async (chId: string, newPass: string) => {
    const cleanPass = newPass.trim().slice(0, 64);
    const next = channels.map(c =>
      c.id === chId
        ? {
            ...c,
            password: cleanPass || undefined,
            locked: Boolean(cleanPass)
          }
        : c
    );
    if (cleanPass) {
      const nextU = { ...unlockedPasswords, [chId]: cleanPass };
      setUnlockedPasswords(nextU);
      try { sessionStorage.setItem('wd_porto_unlocked', JSON.stringify(nextU)); } catch {}
    }
    setEditingPassId(null);
    setEditingPassValue('');
    const res = await savePortoChannels(next);
    showToast(res.message, res.success ? 'success' : 'error');
  };

  const handleDeleteChannel = async (chId: string) => {
    const next = channels.filter(c => c.id !== chId || c.isDefault);
    if (channel === chId) {
      switchChannelDirect(next[0]?.id || 'porto:algemeen');
    }
    const res = await savePortoChannels(next);
    showToast(res.message, res.success ? 'success' : 'error');
  };

  const handleSendEmergencyAlert = async () => {
    setSendingEmergency(true);
    const res = await sendPortoEmergencyAlert(emergencyDraft);
    setSendingEmergency(false);
    if (res.success) {
      setEmergencyDraft('');
      setShowEmergencyBox(false);
      showToast(res.message, 'warning');
    } else {
      showToast(res.message, 'error');
    }
  };

  // Earphone Play/Pause command toggle (MediaSession API + hardware media keys):
  // 1e keer drukken = spraak starten (handsfree AAN), 2e keer drukken = spraak stoppen
  const handleHeadsetPlayPauseToggle = useCallback(() => {
    if (!isStaff) return;
    const now = Date.now();
    if (now - lastMediaToggleRef.current < 280) return;
    lastMediaToggleRef.current = now;

    if (!connected) {
      startPorto(undefined, true);
      return;
    }

    setPttHeld(false);
    setHandsfreeOpenMic(prev => {
      const next = !prev;
      if (rogerBeepEnabled) playPortoTone(next ? 'tx_start' : 'tx_end');
      showToast(next ? '🎧 Oortjes Play/Pause: Spraak AAN' : '🔇 Oortjes Play/Pause: Spraak UIT', 'info');
      return next;
    });
  }, [isStaff, connected, rogerBeepEnabled]);

  useEffect(() => {
    if (!isStaff || typeof window === 'undefined') return;
    const onMediaKey = (e: KeyboardEvent) => {
      if (
        e.key === 'MediaPlayPause' ||
        e.key === 'MediaPlay' ||
        e.key === 'MediaPause' ||
        e.code === 'MediaPlayPause'
      ) {
        e.preventDefault();
        handleHeadsetPlayPauseToggle();
      }
    };
    window.addEventListener('keydown', onMediaKey);

    const anyRemoteSpeaking = (Object.values(peers) as PortoPeer[]).some(
      p => p.channel === channel && p.transmitting
    );
    const hasActiveAudio = connected && (isTransmitting || anyRemoteSpeaking);

    const nav = navigator as any;
    if (nav.mediaSession) {
      try {
        if (hasActiveAudio) {
          if (typeof window !== 'undefined' && 'MediaMetadata' in window) {
            nav.mediaSession.metadata = new (window as any).MediaMetadata({
              title: 'Medewerker Porto',
              artist: currentChanMeta.label,
              album: 'WerkPay Kassa'
            });
          }
          nav.mediaSession.playbackState = 'playing';
          nav.mediaSession.setActionHandler('play', handleHeadsetPlayPauseToggle);
          nav.mediaSession.setActionHandler('pause', handleHeadsetPlayPauseToggle);
          nav.mediaSession.setActionHandler('stop', () => {
            setPttHeld(false);
            setHandsfreeOpenMic(false);
          });
        } else {
          // Idle: release OS media controls so multipoint Bluetooth earphones stay free
          nav.mediaSession.metadata = null;
          nav.mediaSession.playbackState = 'none';
          nav.mediaSession.setActionHandler('play', null);
          nav.mediaSession.setActionHandler('pause', null);
          nav.mediaSession.setActionHandler('stop', null);
        }
      } catch {}
    }

    return () => {
      window.removeEventListener('keydown', onMediaKey);
      if (nav.mediaSession) {
        try {
          nav.mediaSession.metadata = null;
          nav.mediaSession.playbackState = 'none';
          nav.mediaSession.setActionHandler('play', null);
          nav.mediaSession.setActionHandler('pause', null);
          nav.mediaSession.setActionHandler('stop', null);
        } catch {}
      }
    };
  }, [isStaff, connected, isTransmitting, peers, channel, currentChanMeta.label, handleHeadsetPlayPauseToggle]);

  // Open mic tracks strictly on demand while transmitting and release them after a short idle cooldown
  useEffect(() => {
    if (!connected) {
      if (micReleaseTimerRef.current !== null) {
        window.clearTimeout(micReleaseTimerRef.current);
        micReleaseTimerRef.current = null;
      }
      return;
    }

    if (isTransmitting) {
      if (micReleaseTimerRef.current !== null) {
        window.clearTimeout(micReleaseTimerRef.current);
        micReleaseTimerRef.current = null;
      }
      acquireLiveMic();
      return;
    }

    // Brief cooldown (1.2s) avoids thrashing on quick taps while releasing mic & Bluetooth HFP when idle
    if (micReleaseTimerRef.current !== null) {
      window.clearTimeout(micReleaseTimerRef.current);
    }
    micReleaseTimerRef.current = window.setTimeout(() => {
      micReleaseTimerRef.current = null;
      if (!isTransmittingRef.current) {
        releaseIdleMic();
      }
    }, 1200);

    return () => {
      if (micReleaseTimerRef.current !== null) {
        window.clearTimeout(micReleaseTimerRef.current);
        micReleaseTimerRef.current = null;
      }
    };
  }, [connected, isTransmitting, acquireLiveMic, releaseIdleMic]);

  // Global Spacebar Push-To-Talk shortcut while connected (ignored when typing in inputs/textareas/selects)
  useEffect(() => {
    if (!isStaff || !connected) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      if (handsfreeOpenMic || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingInEditable(e.target) || isTypingInEditable(document.activeElement)) return;
      e.preventDefault();
      if (!e.repeat && !pttHeldRef.current) {
        setPttHeld(true);
        if (rogerBeepEnabled) playPortoTone('tx_start');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      if (!pttHeldRef.current) return;
      e.preventDefault();
      setPttHeld(false);
      if (rogerBeepEnabled) playPortoTone('tx_end');
    };
    const onWindowBlur = () => {
      if (pttHeldRef.current) {
        setPttHeld(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [isStaff, connected, handsfreeOpenMic, rogerBeepEnabled]);

  // Cleanup on unmount or logout
  useEffect(() => {
    if (!isStaff && connected) {
      stopPorto(true);
    }
  }, [isStaff, connected, stopPorto]);

  useEffect(() => {
    return () => {
      stopPorto(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const channelPeers = useMemo(
    () => (Object.values(peers) as PortoPeer[]).filter(p => p.channel === channel),
    [peers, channel]
  );
  const activeSpeakers = channelPeers.filter(p => p.transmitting);

  // Inform Header of current Porto state
  useEffect(() => {
    onStatusChange?.({
      connected,
      channelLabel: currentChanMeta.short,
      transmitting: isTransmitting,
      onlineCount: channelPeers.length,
      anyoneSpeaking: activeSpeakers.length > 0
    });
  }, [connected, currentChanMeta.short, isTransmitting, channelPeers.length, activeSpeakers.length, onStatusChange]);

  if (!isStaff) return null;

  return (
    <>
      {/* Offscreen non-display:none Audio Elements so browsers never suspend WebRTC audio playback */}
      <div
        className="fixed -left-[9999px] -top-[9999px] w-px h-px opacity-0 pointer-events-none"
        aria-hidden="true"
      >
        <audio
          ref={keepAliveAudioRef}
          src={SILENT_MEDIA_WAV_URI}
          muted
          playsInline
        />
        {remoteStreamIds.map(pid => (
          <audio
            key={pid}
            autoPlay
            playsInline
            ref={el => {
              if (!el) {
                audioElsRef.current.delete(pid);
                return;
              }
              audioElsRef.current.set(pid, el);
              const stream = remoteStreamsRef.current.get(pid);
              if (stream && el.srcObject !== stream) {
                el.srcObject = stream;
                tryPlayAudioElement(el);
              } else {
                el.muted = speakerMuted;
              }
            }}
          />
        ))}
      </div>

      {/* Persistent Floating Mini Pill when connected & drawer closed */}
      {connected && !isOpen && (
        <div className="fixed bottom-4 left-4 z-[95] flex items-center gap-2 bg-slate-900/95 backdrop-blur-md border-2 border-emerald-500/50 rounded-2xl px-3.5 py-2 shadow-2xl">
          <button
            type="button"
            onPointerDown={() => {
              if (!handsfreeOpenMic) {
                setPttHeld(true);
                if (rogerBeepEnabled) playPortoTone('tx_start');
              }
            }}
            onPointerUp={() => {
              if (!handsfreeOpenMic) {
                setPttHeld(false);
                if (rogerBeepEnabled) playPortoTone('tx_end');
              }
            }}
            onPointerLeave={() => {
              if (pttHeld) setPttHeld(false);
            }}
            className={`px-3 py-1.5 rounded-xl font-black text-xs flex items-center gap-1.5 transition select-none ${
              isTransmitting
                ? 'bg-rose-600 text-white animate-pulse shadow-lg'
                : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            <span>{isTransmitting ? 'ZENDEN LIVE' : 'Spreek (Spatiebalk)'}</span>
          </button>

          {audioBlocked && (
            <button
              type="button"
              onClick={unlockAllAudioPlayback}
              className="px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] animate-pulse"
            >
              🔊 Audio aan
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="text-left text-xs px-1.5"
            title="Open Porto paneel"
          >
            <div className="font-black text-white flex items-center gap-1.5">
              <span>{currentChanMeta.emoji} {currentChanMeta.short}</span>
              {activeSpeakers.length > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[10px] animate-pulse">
                  {activeSpeakers[0].name} spreekt
                </span>
              )}
            </div>
            <div className="text-[10px] text-slate-400">
              {channelPeers.length} collega&apos;s online
            </div>
          </button>
        </div>
      )}

      {/* Main Walkie-Talkie Drawer */}
      {isOpen && (
        <div className="fixed bottom-4 left-4 z-[96] w-[calc(100vw-2rem)] sm:w-[410px] bg-slate-900 border-2 border-slate-700 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
          {/* Header */}
          <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
                connected
                  ? isTransmitting
                    ? 'bg-rose-600/20 border-rose-500 text-rose-400 animate-pulse'
                    : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}>
                <Radio className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-white flex items-center gap-1.5 flex-wrap">
                  <span>Medewerker Porto</span>
                  {connected && (
                    <span className={`px-1.5 py-0.5 rounded border text-[9px] font-black uppercase flex items-center gap-1 ${
                      micActive && isTransmitting
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${micActive && isTransmitting ? 'bg-rose-400' : 'bg-slate-400'}`} />
                      {micActive && isTransmitting ? 'Mic live' : 'Mic slaapt'}
                    </span>
                  )}
                </h3>
                <p className="text-[10px] text-slate-400">
                  {connected
                    ? micActive && isTransmitting
                      ? 'Microfoon actief tijdens spreken'
                      : 'Mic slaapt (opent bij praten)'
                    : 'Directe spraak, kanalen & noodmeldingen'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowEmergencyBox(prev => !prev)}
                className={`p-1.5 rounded-lg border transition ${
                  showEmergencyBox
                    ? 'bg-rose-600 text-white border-rose-400'
                    : 'bg-rose-500/15 hover:bg-rose-500/30 border-rose-500/40 text-rose-300'
                }`}
                title="Stuur tekst-noodmelding"
              >
                <AlertTriangle className="w-4 h-4" />
              </button>
              {connected && (
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                  title="Minimaliseren (blijft verbonden)"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-4 space-y-4 overflow-y-auto custom-scroll">
            {/* Browser Audio Autoplay Unlock Banner */}
            {connected && audioBlocked && (
              <button
                type="button"
                onClick={unlockAllAudioPlayback}
                className="w-full p-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg animate-pulse"
              >
                <Volume2 className="w-4 h-4" />
                <span>🔊 Klik hier om binnenkomende Porto audio af te spelen!</span>
              </button>
            )}

            {/* Eduroam / Relay & Firestore Rate Limit Banner */}
            {connected && (relayStatus.rateLimited || relayStatus.active) && (
              <div className={`p-2.5 rounded-2xl border text-[11px] flex items-center gap-2 ${
                relayStatus.rateLimited
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                  : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-200'
              }`}>
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="leading-snug">
                  {relayStatus.rateLimited
                    ? `Even rustig aan (rate limit) — automatisch pauzeren (~${relayStatus.retryInSec || 3}s) zodat berichten doorkomen.`
                    : 'Relay-modus actief (beperkt netwerk zoals eduroam). Lichte vertraging mogelijk — we sparen automatisch dataverkeer.'}
                </span>
              </div>
            )}

            {/* Emergency Text Alert Composer */}
            {showEmergencyBox && (
              <div className="p-3 rounded-2xl bg-rose-950/60 border-2 border-rose-500/60 space-y-2.5 text-xs">
                <div className="flex items-center justify-between text-rose-300 font-black">
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                    <span>🚨 Noodmelding met Tekst Sturen</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowEmergencyBox(false)}
                    className="text-rose-300/70 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-rose-200/80">
                  Verschijnt direct als opvallende melding met geluidssignaal op alle actieve kassa- en keukenschermen.
                </p>
                <textarea
                  rows={2}
                  value={emergencyDraft}
                  onChange={e => setEmergencyDraft(e.target.value)}
                  placeholder="Typ bijv. Direct hulp nodig bij balie / Voorraad op / Spoedmelding..."
                  className="w-full bg-slate-950 border border-rose-500/50 rounded-xl px-3 py-2 text-white text-xs focus:outline-none focus:border-rose-400"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={sendingEmergency || !emergencyDraft.trim()}
                    onClick={handleSendEmergencyAlert}
                    className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-1.5 transition"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sendingEmergency ? 'Versturen...' : 'Verstuur Noodmelding'}</span>
                  </button>
                  {portoEmergencyAlert && isManager && (
                    <button
                      type="button"
                      onClick={() => clearPortoEmergencyAlert()}
                      className="py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 font-bold text-xs"
                    >
                      Wis actieve
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Channel Selector + Manager Channel Admin Button */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Porto Kanaal
                </label>
                {isManager && (
                  <button
                    type="button"
                    onClick={() => setShowChannelAdmin(prev => !prev)}
                    className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition ${
                      showChannelAdmin
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Settings className="w-3 h-3" />
                    <span>Kanalen &amp; Wachtwoorden</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {channels.map(ch => {
                  const lockedForMe = !isChannelUnlocked(ch);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => handleSelectChannelClick(ch)}
                      className={`p-2 rounded-xl border text-left text-xs font-bold flex items-center justify-between gap-1.5 transition ${
                        channel === ch.id
                          ? 'bg-cyan-500/20 border-cyan-400 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span>{ch.emoji}</span>
                        <span className="truncate">{ch.label}</span>
                      </span>
                      {ch.locked && ch.password && (
                        lockedForMe ? (
                          <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                        ) : (
                          <Unlock className="w-3 h-3 text-emerald-400 shrink-0" />
                        )
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Password Prompt for Locked Channel */}
              {pendingLockedChannel && (
                <div className="p-3 rounded-2xl bg-slate-950 border border-amber-500/50 space-y-2 text-xs mt-2">
                  <div className="flex items-center justify-between text-amber-300 font-black">
                    <span className="flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Wachtwoord vereist: {pendingLockedChannel.emoji} {pendingLockedChannel.label}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setPendingLockedChannel(null)}
                      className="text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={unlockInput}
                      onChange={e => {
                        setUnlockInput(e.target.value);
                        setUnlockError('');
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') handleConfirmUnlockChannel();
                      }}
                      placeholder="Kanaalwachtwoord..."
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={handleConfirmUnlockChannel}
                      className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs"
                    >
                      Open
                    </button>
                  </div>
                  {unlockError && <p className="text-[11px] font-bold text-rose-400">{unlockError}</p>}
                </div>
              )}

              {/* Manager Channel & Password Admin Panel */}
              {showChannelAdmin && isManager && (
                <div className="p-3 rounded-2xl bg-slate-950 border border-cyan-500/40 space-y-3 text-xs mt-2">
                  <div className="text-[11px] font-black text-cyan-300">
                    Porto Kanalen Beheren
                  </div>

                  {/* Create new channel */}
                  <div className="grid grid-cols-12 gap-1.5">
                    <input
                      type="text"
                      maxLength={4}
                      value={newChanEmoji}
                      onChange={e => setNewChanEmoji(e.target.value)}
                      placeholder="📻"
                      className="col-span-2 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5 text-center text-white"
                    />
                    <input
                      type="text"
                      value={newChanName}
                      onChange={e => setNewChanName(e.target.value)}
                      placeholder="Nieuwe kanaalnaam"
                      className="col-span-5 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white"
                    />
                    <input
                      type="text"
                      value={newChanPassword}
                      onChange={e => setNewChanPassword(e.target.value)}
                      placeholder="Wachtwoord (opt.)"
                      className="col-span-3 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5 text-white"
                    />
                    <button
                      type="button"
                      onClick={handleCreateChannel}
                      className="col-span-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black flex items-center justify-center"
                      title="Kanaal toevoegen"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Existing channel security list */}
                  <div className="space-y-1.5 max-h-40 overflow-y-auto custom-scroll pr-1">
                    {channels.map(ch => (
                      <div key={ch.id} className="p-2 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-200 truncate">
                            {ch.emoji} {ch.label}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (editingPassId === ch.id) {
                                  setEditingPassId(null);
                                } else {
                                  setEditingPassId(ch.id);
                                  setEditingPassValue(ch.password || '');
                                }
                              }}
                              className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 ${
                                ch.locked
                                  ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                                  : 'bg-slate-800 border-slate-700 text-slate-300'
                              }`}
                            >
                              {ch.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                              <span>{ch.locked ? 'Slot' : 'Open'}</span>
                            </button>
                            {!ch.isDefault && (
                              <button
                                type="button"
                                onClick={() => handleDeleteChannel(ch.id)}
                                className="p-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300"
                                title="Verwijder kanaal"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        {editingPassId === ch.id && (
                          <div className="flex items-center gap-1.5 pt-1">
                            <input
                              type="text"
                              value={editingPassValue}
                              onChange={e => setEditingPassValue(e.target.value)}
                              placeholder="Leeg laten = geen wachtwoord"
                              className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveChannelPassword(ch.id, editingPassValue)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-black text-[10px]"
                            >
                              Opslaan
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Earphones & Mic Routing */}
            <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
              <div className="flex items-center justify-between text-[11px] font-black text-cyan-300">
                <span className="flex items-center gap-1.5">
                  <Headphones className="w-3.5 h-3.5" />
                  <span>Oortjes &amp; Microfoon Instellingen</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSpeakerMuted(prev => !prev)}
                  className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold flex items-center gap-1 ${
                    speakerMuted
                      ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {speakerMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                  <span>{speakerMuted ? 'Oortjes Uit' : 'Oortjes Aan'}</span>
                </button>
              </div>

              <div className="space-y-2">
                <div>
                  <label className="text-[10px] text-slate-400 font-bold block mb-1">Microfoon</label>
                  <select
                    value={selectedMicId}
                    onChange={e => handleSelectMic(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-[11px] text-white outline-none"
                  >
                    <option value="">Standaard Microfoon</option>
                    {inputDevices.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId}>
                        {d.label || `Microfoon ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 font-bold block mb-1">
                    Uitvoer (Oortjes / Headset)
                  </label>
                  {sinkSupported && outputDevices.length > 0 ? (
                    <select
                      value={selectedSinkId}
                      onChange={e => handleSelectSink(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-[11px] text-white outline-none"
                    >
                      <option value="">Standaard Systeem Oortjes/Speaker</option>
                      {outputDevices.map((d, idx) => (
                        <option key={d.deviceId || idx} value={d.deviceId}>
                          {d.label || `Uitvoer ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-[10px] text-slate-500">
                      Audio speelt automatisch via je verbonden Bluetooth/USB oortjes.
                    </p>
                  )}
                </div>

                <label className="flex items-center justify-between text-[11px] text-slate-300 pt-1 cursor-pointer">
                  <span className="flex items-center gap-1.5">
                    <Sliders className="w-3 h-3 text-amber-400" />
                    <span>Porto piepje bij spreken (Roger Beep)</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={rogerBeepEnabled}
                    onChange={e => setRogerBeepEnabled(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-900 text-cyan-400"
                  />
                </label>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Connect vs Live PTT Controls */}
            {!connected ? (
              <button
                type="button"
                onClick={() => startPorto()}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-xl transition"
              >
                <Headphones className="w-5 h-5" />
                <span>Verbind Oortjes &amp; Start Porto</span>
              </button>
            ) : (
              <div className="space-y-3">
                {/* Push to Talk Big Button */}
                <button
                  type="button"
                  disabled={handsfreeOpenMic}
                  onPointerDown={() => {
                    if (handsfreeOpenMic) return;
                    setPttHeld(true);
                    if (rogerBeepEnabled) playPortoTone('tx_start');
                  }}
                  onPointerUp={() => {
                    if (handsfreeOpenMic) return;
                    setPttHeld(false);
                    if (rogerBeepEnabled) playPortoTone('tx_end');
                  }}
                  onPointerLeave={() => {
                    if (pttHeld) {
                      setPttHeld(false);
                      if (rogerBeepEnabled) playPortoTone('tx_end');
                    }
                  }}
                  className={`w-full py-5 rounded-2xl border-2 font-black text-sm flex flex-col items-center justify-center gap-1.5 transition select-none ${
                    isTransmitting
                      ? 'bg-rose-600 border-rose-300 text-white shadow-[0_0_25px_rgba(225,29,72,0.55)] scale-[0.99]'
                      : 'bg-slate-950 hover:bg-slate-800 border-emerald-500/50 text-emerald-300'
                  } ${handsfreeOpenMic ? 'opacity-80 cursor-default' : 'cursor-pointer'}`}
                >
                  {isTransmitting ? <Mic className="w-7 h-7 animate-pulse" /> : <MicOff className="w-7 h-7" />}
                  <span>
                    {handsfreeOpenMic
                      ? '🎙️ Handsfree Oortjes Open (Live)'
                      : isTransmitting
                      ? '🔴 ZENDEN... (Laat los om te stoppen)'
                      : 'Ingedrukt houden om te spreken (of Spatiebalk)'}
                  </span>
                </button>

                {/* Live VU Bar & On-demand Mic Status */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-bold">
                    <span className={micActive && isTransmitting ? 'text-rose-300 flex items-center gap-1' : 'text-slate-400 flex items-center gap-1'}>
                      <span className={`w-1.5 h-1.5 rounded-full ${micActive && isTransmitting ? 'bg-rose-400 animate-pulse' : 'bg-emerald-500/70'}`} />
                      {micActive && isTransmitting ? 'Mic live' : 'Mic slaapt (opent bij praten)'}
                    </span>
                    <span className="text-slate-500 font-mono tabular-nums">
                      {micActive && isTransmitting ? `${micLevel}%` : '0%'}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-75 ${
                        isTransmitting ? 'bg-gradient-to-r from-emerald-400 to-rose-500' : 'bg-slate-700'
                      }`}
                      style={{ width: `${micActive && isTransmitting ? Math.max(8, micLevel) : 0}%` }}
                    />
                  </div>
                </div>

                <div className="text-[10px] text-slate-400 text-center">
                  Tip: druk 1× op Play/Pause op je Bluetooth-oortjes (of Spatiebalk) om te starten en nog een keer om te stoppen.
                </div>

                {/* Handsfree toggle & Disconnect */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !handsfreeOpenMic;
                      setHandsfreeOpenMic(next);
                      if (rogerBeepEnabled) playPortoTone(next ? 'tx_start' : 'tx_end');
                    }}
                    className={`py-2.5 px-3 rounded-xl border font-black flex items-center justify-center gap-1.5 transition ${
                      handsfreeOpenMic
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>{handsfreeOpenMic ? 'Handsfree Aan' : 'Handsfree Modus'}</span>
                  </button>
                  {lastRxMeta && (
                    <button
                      type="button"
                      disabled={replayingLast}
                      onClick={() => {
                        const clip = lastRxClipRef.current;
                        if (!clip || clip.samples.length === 0) {
                          showToast('Nog geen recent bericht om te herhalen.', 'info');
                          return;
                        }
                        const ctx = ensureRxAudioEngine();
                        const gain = rxGainRef.current;
                        if (!ctx || !gain) return;
                        try {
                          const buf = ctx.createBuffer(1, clip.samples.length, clip.sampleRate);
                          buf.getChannelData(0).set(clip.samples);
                          const src = ctx.createBufferSource();
                          src.buffer = buf;
                          src.connect(gain);
                          setReplayingLast(true);
                          src.onended = () => setReplayingLast(false);
                          src.start();
                          showToast(`Herhaalt bericht van ${clip.speaker} (${lastRxMeta.durationSec}s)`, 'info');
                        } catch {
                          setReplayingLast(false);
                        }
                      }}
                      className="py-2.5 px-3 rounded-xl border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 disabled:opacity-60 text-cyan-200 font-black flex items-center justify-center gap-1.5 transition"
                      title={`Herhaal laatste bericht van ${lastRxMeta.speaker}`}
                    >
                      <RotateCcw className={`w-3.5 h-3.5 ${replayingLast ? 'animate-spin' : ''}`} />
                      <span className="truncate">Herhaal ({lastRxMeta.durationSec}s)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => stopPorto(true)}
                    className="py-2.5 px-3 rounded-xl bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/40 text-rose-300 font-black flex items-center justify-center gap-1.5 transition"
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>Verbreek Porto</span>
                  </button>
                </div>
              </div>
            )}

            {/* Online Colleagues on Channel */}
            <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-black text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Online op {currentChanMeta.label} ({channelPeers.length})</span>
                </span>
                <span className="text-[10px] font-mono text-slate-500">WebRTC Live</span>
              </div>

              {channelPeers.length === 0 ? (
                <p className="text-[11px] text-slate-500 py-1">
                  Nog geen andere collega&apos;s op dit kanaal. Open de Porto op een ander apparaat of tabblad om direct te praten.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1 custom-scroll">
                  {channelPeers.map(p => {
                    const hasAudioStream = remoteStreamIds.includes(p.id);
                    return (
                      <div
                        key={p.id}
                        className={`px-2.5 py-2 rounded-xl border flex items-center justify-between text-xs ${
                          p.transmitting
                            ? 'bg-emerald-950/60 border-emerald-400 text-white'
                            : 'bg-slate-900 border-slate-800 text-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${
                            p.transmitting ? 'bg-emerald-400 animate-ping' : 'bg-emerald-500'
                          }`} />
                          <span className="font-bold truncate">{p.name}</span>
                          <span className="text-[10px] text-slate-500 font-mono">{p.role}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {hasAudioStream && (
                            <span className="text-[9px] text-cyan-300 font-mono" title="Spraakverbinding actief">
                              🔊
                            </span>
                          )}
                          {p.transmitting ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 font-black text-[10px] uppercase">
                              Spreekt
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-500">Luistert</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
