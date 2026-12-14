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
  AlertCircle
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { fsSetDoc, fsSubscribeCollection } from '../../services/firebase';
import { showToast } from '../../services/appToast';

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

type PortoChannelId = 'porto:algemeen' | 'porto:kassa' | 'porto:keuken' | 'porto:manager';

interface PortoPeer {
  id: string;
  name: string;
  role: string;
  channel: PortoChannelId;
  transmitting: boolean;
  lastSeen: number;
}

const PORTO_CHANNELS: Array<{ id: PortoChannelId; label: string; short: string; emoji: string }> = [
  { id: 'porto:algemeen', label: 'Algemeen Team', short: 'Algemeen', emoji: '📻' },
  { id: 'porto:kassa', label: 'Balie & Kassa', short: 'Kassa', emoji: '💳' },
  { id: 'porto:keuken', label: 'Keuken', short: 'Keuken', emoji: '🍔' },
  { id: 'porto:manager', label: 'Managers', short: 'Manager', emoji: '🛡️' }
];

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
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

export const StaffPortoDrawer: React.FC<StaffPortoDrawerProps> = ({
  isOpen,
  onClose,
  onStatusChange
}) => {
  const { currentPosUser, deviceId } = useApp();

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

  const [channel, setChannel] = useState<PortoChannelId>('porto:algemeen');
  const [connected, setConnected] = useState<boolean>(false);
  const [handsfreeOpenMic, setHandsfreeOpenMic] = useState<boolean>(false);
  const [pttHeld, setPttHeld] = useState<boolean>(false);
  const [speakerMuted, setSpeakerMuted] = useState<boolean>(false);
  const [rogerBeepEnabled, setRogerBeepEnabled] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [micLevel, setMicLevel] = useState<number>(0);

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
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const seenSignalsRef = useRef<Set<string>>(new Set());
  const mountTsRef = useRef<number>(Date.now());
  const broadcastChanRef = useRef<BroadcastChannel | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const audioAnalyserCtxRef = useRef<AudioContext | null>(null);

  const isTransmitting = connected && (pttHeld || handsfreeOpenMic);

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

  // Apply selected audio output (oortjes) and mute state to all active peer audio elements
  useEffect(() => {
    audioElsRef.current.forEach(el => {
      el.muted = speakerMuted;
      const anyEl = el as any;
      if (selectedSinkId && typeof anyEl.setSinkId === 'function') {
        anyEl.setSinkId(selectedSinkId).catch(() => {});
      }
    });
  }, [selectedSinkId, speakerMuted, remoteStreamIds]);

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
      type: 'PORTO_HELLO' | 'PORTO_OFFER' | 'PORTO_ANSWER' | 'PORTO_ICE' | 'PORTO_BYE';
      toId?: string;
      targetId?: string;
      text?: string;
      sdp?: { type: string; sdp?: string };
      candidate?: RTCIceCandidateInit;
    }) => {
      if (!currentPosUser) return;
      const sigId = `psig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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
      if (payload.text !== undefined) msg.text = String(payload.text).slice(0, 1800);
      if (payload.sdp) msg.sdp = payload.sdp;
      if (payload.candidate) msg.candidate = payload.candidate;

      try {
        broadcastChanRef.current?.postMessage(msg);
      } catch {}

      fsSetDoc('phone_signals', sigId, msg).catch(() => {});
    },
    [currentPosUser, myPeerId, channel]
  );

  const closePeerConnection = useCallback((peerId: string) => {
    const pc = pcsRef.current.get(peerId);
    if (pc) {
      try {
        pc.close();
      } catch {}
      pcsRef.current.delete(peerId);
    }
    if (remoteStreamsRef.current.has(peerId)) {
      remoteStreamsRef.current.delete(peerId);
      setRemoteStreamIds(Array.from(remoteStreamsRef.current.keys()));
    }
    audioElsRef.current.delete(peerId);
  }, []);

  const stopPorto = useCallback(
    (notifyPeers = true) => {
      if (notifyPeers && connected) {
        sendPortoSignal({ type: 'PORTO_BYE', targetId: channel }).catch(() => {});
      }
      if (analyserRafRef.current) {
        cancelAnimationFrame(analyserRafRef.current);
        analyserRafRef.current = null;
      }
      if (audioAnalyserCtxRef.current) {
        audioAnalyserCtxRef.current.close().catch(() => {});
        audioAnalyserCtxRef.current = null;
      }
      pcsRef.current.forEach((pc, pid) => {
        try {
          pc.close();
        } catch {}
        pcsRef.current.delete(pid);
      });
      remoteStreamsRef.current.clear();
      audioElsRef.current.clear();
      setRemoteStreamIds([]);
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(t => t.stop());
        localStreamRef.current = null;
      }
      setMicLevel(0);
      setPttHeld(false);
      setHandsfreeOpenMic(false);
      setConnected(false);
    },
    [connected, sendPortoSignal, channel]
  );

  const startPorto = async () => {
    setErrorMsg('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Microfoon niet ondersteund in deze browser.');
      return;
    }

    try {
      const audioConstraint: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(selectedMicId ? { deviceId: { exact: selectedMicId } } : {})
      };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
      stream.getAudioTracks().forEach(t => {
        t.enabled = false;
      });
      localStreamRef.current = stream;

      // Setup live mic VU analyser
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioAnalyserCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteFrequencyData(data);
            const avg = data.reduce((a, b) => a + b, 0) / data.length;
            setMicLevel(Math.min(100, Math.round((avg / 140) * 100)));
            analyserRafRef.current = requestAnimationFrame(tick);
          };
          analyserRafRef.current = requestAnimationFrame(tick);
        }
      } catch {}

      await refreshAudioDevices();
      setConnected(true);
      if (rogerBeepEnabled) playPortoTone('tx_start');
      showToast('Medewerker Porto verbonden voor live spraak!', 'success');
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'NotAllowedError'
          ? 'Geef browsertoestemming voor je microfoon om live te praten via de porto.'
          : err?.message || 'Kon microfoon niet starten.'
      );
    }
  };

  // Switch selected mic live when already connected
  const handleSelectMic = async (micId: string) => {
    setSelectedMicId(micId);
    try {
      localStorage.setItem('wd_porto_mic_id', micId);
    } catch {}
    if (connected) {
      stopPorto(false);
      setTimeout(() => {
        startPorto();
      }, 120);
    }
  };

  const handleSelectSink = (sinkId: string) => {
    setSelectedSinkId(sinkId);
    try {
      localStorage.setItem('wd_porto_sink_id', sinkId);
    } catch {}
  };

  const getOrCreatePeerConnection = useCallback(
    (remoteId: string): RTCPeerConnection => {
      const existing = pcsRef.current.get(remoteId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(ICE_SERVERS);
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => {
          pc.addTrack(track, localStreamRef.current!);
        });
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
        const stream = event.streams[0];
        if (!stream) return;
        remoteStreamsRef.current.set(remoteId, stream);
        setRemoteStreamIds(Array.from(remoteStreamsRef.current.keys()));
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeerConnection(remoteId);
        }
      };

      pcsRef.current.set(remoteId, pc);
      return pc;
    },
    [sendPortoSignal, channel, closePeerConnection]
  );

  // Signaling listener (BroadcastChannel + Firestore phone_signals)
  useEffect(() => {
    if (!isStaff) return;

    const handleSignal = async (data: any) => {
      if (!data || typeof data.type !== 'string' || !data.type.startsWith('PORTO_')) return;
      if (data.fromId === myPeerId) return;

      const sigType = data.type;
      const fromId = String(data.fromId || '');
      const sigChannel = String(data.targetId || 'porto:algemeen') as PortoChannelId;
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
          existingPc.connectionState === 'closed';
        if (connected && sigChannel === channel && myPeerId < fromId && needsOffer) {
          if (existingPc && (existingPc.connectionState === 'failed' || existingPc.connectionState === 'closed')) {
            closePeerConnection(fromId);
          }
          try {
            const pc = getOrCreatePeerConnection(fromId);
            const offer = await pc.createOffer();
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
      if (data.toId && data.toId !== myPeerId) return;

      if (sigType === 'PORTO_OFFER' && data.sdp) {
        try {
          const pc = getOrCreatePeerConnection(fromId);
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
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
          }
        } catch {}
      } else if (sigType === 'PORTO_ICE' && data.candidate) {
        try {
          const pc = pcsRef.current.get(fromId);
          if (pc) {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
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

    const unsub = fsSubscribeCollection<any>(
      'phone_signals',
      rows => {
        const sorted = [...rows].sort((a, b) => Number(a.ts || 0) - Number(b.ts || 0));
        for (const row of sorted) {
          if (!String(row.type || '').startsWith('PORTO_')) continue;
          const key = String(row._docId || `${row.type}_${row.fromId}_${row.ts}`);
          if (seenSignalsRef.current.has(key)) continue;
          seenSignalsRef.current.add(key);
          if (Number(row.ts || 0) < mountTsRef.current - 12000) continue;
          handleSignal(row);
        }
      },
      () => {}
    );

    return () => {
      if (bc) bc.close();
      broadcastChanRef.current = null;
      unsub();
    };
  }, [isStaff, myPeerId, connected, channel, rogerBeepEnabled, speakerMuted, getOrCreatePeerConnection, sendPortoSignal, closePeerConnection]);

  // Periodic heartbeat & stale peer cleanup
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

      const cutoff = Date.now() - 25000;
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
    }, 6000);

    return () => clearInterval(hb);
  }, [isStaff, connected, channel, isTransmitting, sendPortoSignal, closePeerConnection]);

  // Reset peer connections when switching channel while connected
  const handleChannelChange = (nextChannel: PortoChannelId) => {
    if (nextChannel === channel) return;
    if (connected) {
      sendPortoSignal({ type: 'PORTO_BYE', targetId: channel }).catch(() => {});
      pcsRef.current.forEach((_, pid) => closePeerConnection(pid));
    }
    setChannel(nextChannel);
  };

  // Global Alt+M PTT shortcut while connected
  useEffect(() => {
    if (!isStaff || !connected) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === 'm' || e.key === 'M') && !e.repeat) {
        e.preventDefault();
        setPttHeld(true);
        if (rogerBeepEnabled) playPortoTone('tx_start');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'm' || e.key === 'M' || !e.altKey) {
        setPttHeld(prev => {
          if (prev && rogerBeepEnabled) playPortoTone('tx_end');
          return false;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [isStaff, connected, rogerBeepEnabled]);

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
  const currentChanMeta = PORTO_CHANNELS.find(c => c.id === channel) || PORTO_CHANNELS[0];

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
      {/* Hidden WebRTC Remote Audio Elements routed to selected earphones (sinkId) */}
      <div className="hidden" aria-hidden="true">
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
              }
              el.muted = speakerMuted;
              const anyEl = el as any;
              if (selectedSinkId && typeof anyEl.setSinkId === 'function') {
                anyEl.setSinkId(selectedSinkId).catch(() => {});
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
            <span>{isTransmitting ? 'ZENDEN LIVE' : 'Houd in: Spreek'}</span>
          </button>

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
        <div className="fixed bottom-4 left-4 z-[96] w-[calc(100vw-2rem)] sm:w-[390px] bg-slate-900 border-2 border-slate-700 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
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
                <h3 className="text-sm font-black text-white flex items-center gap-1.5">
                  <span>Medewerker Porto</span>
                  {connected && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[9px] font-black uppercase">
                      Live Stem
                    </span>
                  )}
                </h3>
                <p className="text-[10px] text-slate-400">
                  Directe spraak voor oortjes &amp; headsets
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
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
            {/* Channel Selector */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                Porto Kanaal
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {PORTO_CHANNELS.map(ch => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => handleChannelChange(ch.id)}
                    className={`p-2 rounded-xl border text-left text-xs font-bold flex items-center gap-2 transition ${
                      channel === ch.id
                        ? 'bg-cyan-500/20 border-cyan-400 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <span>{ch.emoji}</span>
                    <span className="truncate">{ch.label}</span>
                  </button>
                ))}
              </div>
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
                onClick={startPorto}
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
                      : 'Ingedrukt houden om te spreken (of Alt+M)'}
                  </span>
                </button>

                {/* Live VU Bar */}
                <div className="space-y-1">
                  <div className="h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-75 ${
                        isTransmitting ? 'bg-gradient-to-r from-emerald-400 to-rose-500' : 'bg-slate-700'
                      }`}
                      style={{ width: `${isTransmitting ? Math.max(8, micLevel) : 0}%` }}
                    />
                  </div>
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
                  {channelPeers.map(p => (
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
                      {p.transmitting ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 font-black text-[10px] uppercase">
                          Spreekt
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500">Luistert</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
