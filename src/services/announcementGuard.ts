import { AudioFX } from './audio';
import { showToast } from './appToast';

/**
 * Global anti-spam & deduplication guard for spoken announcements (omroepen).
 *
 * Designed to keep `src/services/audio.ts` (including the protected static-host
 * Google Translate TTS engine) and `index.html` completely untouched while preventing:
 *  - Double playback caused by Firestore `audio_events/latest` self-echoes
 *    (both within the same tab AND across multiple tabs on the same browser/device)
 *  - Double playback caused by `audio.onerror` + `audio.play().catch()` both falling
 *    back to `window.speechSynthesis.speak()` on static hosts / Linux codecs
 *  - Double triggers between local actions, BroadcastChannel, and orders snapshots
 *  - Multiple rapid announcements stacking up in `AudioFX`'s or `speechSynthesis`'s queue
 *    (applies globally regardless of who triggers the announcement)
 */

const GLOBAL_COOLDOWN_MS = 5000;
const SAME_CONTENT_COOLDOWN_MS = 12000;
const BUSY_SAFETY_WINDOW_MS = 15000;
const OUTBOUND_COOLDOWN_MS = 4000;
const MAX_RECENT_IDS = 150;
const MAX_RECENT_KEYS = 80;
const SHARED_STATE_KEY = 'wd_omroep_guard_v2';
const FALLBACK_DEVICE_ID_KEY = 'wd_device_id';

interface SharedGuardState {
  lastAcceptedGlobalAt: number;
  lastAcceptedTextNorm: string;
  lastAcceptedOrderNo: string;
  lastOutboundAt: number;
  lastOutboundKey: string;
  recentKeys: Record<string, number>;
  recentEventIds: string[];
}

function emptySharedState(): SharedGuardState {
  return {
    lastAcceptedGlobalAt: 0,
    lastAcceptedTextNorm: '',
    lastAcceptedOrderNo: '',
    lastOutboundAt: 0,
    lastOutboundKey: '',
    recentKeys: {},
    recentEventIds: [],
  };
}

let cachedFallbackDeviceId = '';
const tabSuffix = Math.random().toString(36).slice(2, 10);

/**
 * Returns the browser/device-wide ID lazily (so we pick up `wd_device_id` created
 * by `AppContext` even if this module was imported earlier).
 */
export function getLocalDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    const existing = (localStorage.getItem(FALLBACK_DEVICE_ID_KEY) || '').trim();
    if (existing) return existing;
    if (!cachedFallbackDeviceId) {
      cachedFallbackDeviceId = 'dev_' + Math.random().toString(36).substring(2, 10);
    }
    try {
      localStorage.setItem(FALLBACK_DEVICE_ID_KEY, cachedFallbackDeviceId);
    } catch {}
    return cachedFallbackDeviceId;
  } catch {
    if (!cachedFallbackDeviceId) {
      cachedFallbackDeviceId = 'dev_' + Math.random().toString(36).substring(2, 10);
    }
    return cachedFallbackDeviceId;
  }
}

export function getLocalAudioSenderId(): string {
  return `${getLocalDeviceId()}_${tabSuffix}`;
}

let memState: SharedGuardState = emptySharedState();

function readSharedState(): SharedGuardState {
  const now = Date.now();
  let stored: SharedGuardState | null = null;
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(SHARED_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          stored = {
            lastAcceptedGlobalAt: Number(parsed.lastAcceptedGlobalAt) || 0,
            lastAcceptedTextNorm: typeof parsed.lastAcceptedTextNorm === 'string' ? parsed.lastAcceptedTextNorm : '',
            lastAcceptedOrderNo: typeof parsed.lastAcceptedOrderNo === 'string' ? parsed.lastAcceptedOrderNo : '',
            lastOutboundAt: Number(parsed.lastOutboundAt) || 0,
            lastOutboundKey: typeof parsed.lastOutboundKey === 'string' ? parsed.lastOutboundKey : '',
            recentKeys: parsed.recentKeys && typeof parsed.recentKeys === 'object' ? parsed.recentKeys : {},
            recentEventIds: Array.isArray(parsed.recentEventIds) ? parsed.recentEventIds.filter((x: any) => typeof x === 'string') : [],
          };
        }
      }
    } catch {}
  }

  if (!stored) return memState;

  // Merge in-memory and localStorage state so whichever is newer always wins
  const mergedKeys: Record<string, number> = { ...memState.recentKeys };
  for (const [k, ts] of Object.entries(stored.recentKeys)) {
    const numTs = Number(ts) || 0;
    if (now - numTs <= SAME_CONTENT_COOLDOWN_MS * 2) {
      mergedKeys[k] = Math.max(mergedKeys[k] || 0, numTs);
    }
  }
  const keyEntries = Object.entries(mergedKeys)
    .filter(([, ts]) => now - ts <= SAME_CONTENT_COOLDOWN_MS * 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_RECENT_KEYS);
  const prunedKeys: Record<string, number> = {};
  for (const [k, ts] of keyEntries) prunedKeys[k] = ts;

  const idSet = new Set<string>([...memState.recentEventIds, ...stored.recentEventIds]);
  const mergedIds = Array.from(idSet).slice(-MAX_RECENT_IDS);

  const memIsNewerGlobal = memState.lastAcceptedGlobalAt >= stored.lastAcceptedGlobalAt;
  const memIsNewerOutbound = memState.lastOutboundAt >= stored.lastOutboundAt;

  memState = {
    lastAcceptedGlobalAt: Math.max(memState.lastAcceptedGlobalAt, stored.lastAcceptedGlobalAt),
    lastAcceptedTextNorm: memIsNewerGlobal ? memState.lastAcceptedTextNorm : stored.lastAcceptedTextNorm,
    lastAcceptedOrderNo: memIsNewerGlobal ? memState.lastAcceptedOrderNo : stored.lastAcceptedOrderNo,
    lastOutboundAt: Math.max(memState.lastOutboundAt, stored.lastOutboundAt),
    lastOutboundKey: memIsNewerOutbound ? memState.lastOutboundKey : stored.lastOutboundKey,
    recentKeys: prunedKeys,
    recentEventIds: mergedIds,
  };
  return memState;
}

function writeSharedState(next: SharedGuardState) {
  memState = next;
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SHARED_STATE_KEY, JSON.stringify(next));
  } catch {}
}

function rememberEventIdInState(state: SharedGuardState, eventId: string) {
  if (!eventId) return;
  if (!state.recentEventIds.includes(eventId)) {
    state.recentEventIds.push(eventId);
    if (state.recentEventIds.length > MAX_RECENT_IDS) {
      state.recentEventIds = state.recentEventIds.slice(-MAX_RECENT_IDS);
    }
  }
}

function normalizeText(text: string): string {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 240);
}

function isSameDeviceSender(options?: { deviceId?: string; senderId?: string }): boolean {
  const myDeviceId = getLocalDeviceId();
  const mySenderId = getLocalAudioSenderId();

  if (options?.senderId && options.senderId === mySenderId) {
    return true;
  }
  if (options?.deviceId && myDeviceId && options.deviceId === myDeviceId) {
    return true;
  }
  if (options?.senderId && myDeviceId && myDeviceId !== 'server' && options.senderId.startsWith(`${myDeviceId}_`)) {
    return true;
  }
  return false;
}

export function createAudioEventId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// =========================================================================
// Native window.speechSynthesis deduplication shield
// Stops `audio.ts`'s static-host fallback (where both audio.onerror and
// audio.play().catch() invoke playNativeSpeechSynthesis without a guard)
// from speaking the same sentence twice — without touching `src/services/audio.ts`.
// =========================================================================
let nativeGuardInstalled = false;
let lastNativeSpeakAt = 0;
let lastNativeSpeakText = '';

export function installSpeechSynthesisGuard(): void {
  if (nativeGuardInstalled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  nativeGuardInstalled = true;

  try {
    const synth = window.speechSynthesis;
    const origSpeak = synth.speak.bind(synth);
    const origCancel = synth.cancel.bind(synth);

    const wrappedCancel = function (this: SpeechSynthesis) {
      // Explicit cancel (e.g. phone voicemail greeting or sound-off) resets native dedupe window
      lastNativeSpeakAt = 0;
      lastNativeSpeakText = '';
      return origCancel();
    };

    const wrappedSpeak = function (this: SpeechSynthesis, utterance: SpeechSynthesisUtterance) {
      const now = Date.now();
      const norm = normalizeText(utterance?.text || '');
      const elapsed = now - lastNativeSpeakAt;

      if (norm && norm === lastNativeSpeakText && elapsed < SAME_CONTENT_COOLDOWN_MS) {
        return;
      }
      if ((synth.speaking || synth.pending) && elapsed < BUSY_SAFETY_WINDOW_MS) {
        return;
      }
      if (elapsed < GLOBAL_COOLDOWN_MS) {
        return;
      }

      lastNativeSpeakAt = now;
      lastNativeSpeakText = norm;

      if (utterance && typeof utterance.addEventListener === 'function') {
        const clearOnDone = () => {
          // Keep lastNativeSpeakAt for dedupe cooldown, only let busy check pass naturally
          try {
            utterance.removeEventListener('end', clearOnDone);
            utterance.removeEventListener('error', clearOnDone);
          } catch {}
        };
        utterance.addEventListener('end', clearOnDone);
        utterance.addEventListener('error', clearOnDone);
      }

      return origSpeak(utterance);
    };

    try {
      (synth as any).speak = wrappedSpeak;
      (synth as any).cancel = wrappedCancel;
    } catch {
      // Some engines expose non-writable instance methods; fall back to prototype patch
      const proto = Object.getPrototypeOf(synth);
      if (proto && typeof proto.speak === 'function') {
        const protoSpeak = proto.speak;
        const protoCancel = proto.cancel;
        proto.speak = function (this: SpeechSynthesis, utterance: SpeechSynthesisUtterance) {
          const now = Date.now();
          const norm = normalizeText(utterance?.text || '');
          const elapsed = now - lastNativeSpeakAt;
          if (norm && norm === lastNativeSpeakText && elapsed < SAME_CONTENT_COOLDOWN_MS) return;
          if ((this.speaking || this.pending) && elapsed < BUSY_SAFETY_WINDOW_MS) return;
          if (elapsed < GLOBAL_COOLDOWN_MS) return;
          lastNativeSpeakAt = now;
          lastNativeSpeakText = norm;
          return protoSpeak.call(this, utterance);
        };
        if (typeof protoCancel === 'function') {
          proto.cancel = function (this: SpeechSynthesis) {
            lastNativeSpeakAt = 0;
            lastNativeSpeakText = '';
            return protoCancel.call(this);
          };
        }
      }
    }
  } catch {
    // Non-fatal: outer guard remains active
  }
}

// Install immediately on module load
installSpeechSynthesisGuard();

/**
 * Stamps outgoing Firestore `audio_events/latest` payloads so the sender
 * (and any other tab on the same browser/device) reliably ignores its own echoed
 * event and receivers can deduplicate by eventId.
 */
export function stampOutgoingAudioPayload(event: string, payload: Record<string, any> = {}): {
  allowSend: boolean;
  payload: Record<string, any>;
} {
  const isAnnouncement = event === 'speak_order' || event === 'speak_text';
  if (!isAnnouncement) {
    return { allowSend: true, payload };
  }

  const now = Date.now();
  const state = readSharedState();
  const key =
    event === 'speak_order'
      ? `order:${String(payload.orderNo ?? '').trim()}`
      : `text:${normalizeText(String(payload.text || ''))}`;

  if (
    now - state.lastOutboundAt < OUTBOUND_COOLDOWN_MS ||
    (key === state.lastOutboundKey && now - state.lastOutboundAt < SAME_CONTENT_COOLDOWN_MS)
  ) {
    return { allowSend: false, payload };
  }

  const eventId = typeof payload.eventId === 'string' && payload.eventId ? payload.eventId : createAudioEventId();
  state.lastOutboundAt = now;
  state.lastOutboundKey = key;
  rememberEventIdInState(state, eventId);
  writeSharedState(state);

  return {
    allowSend: true,
    payload: {
      ...payload,
      senderId: getLocalAudioSenderId(),
      deviceId: getLocalDeviceId(),
      eventId,
      sentAt: now,
    },
  };
}

export type AnnouncementBlockReason =
  | 'self_echo'
  | 'duplicate_event'
  | 'busy'
  | 'cooldown'
  | 'duplicate_content';

export type AnnouncementCheckResult = {
  allowed: boolean;
  reason?: AnnouncementBlockReason;
  retryAfterSec?: number;
};

export function checkAndReserveAnnouncement(
  contentKey: string,
  options?: {
    senderId?: string;
    deviceId?: string;
    eventId?: string;
    orderNo?: number | string;
    fromBroadcast?: boolean;
  }
): AnnouncementCheckResult {
  installSpeechSynthesisGuard();

  const now = Date.now();
  const state = readSharedState();

  // 1. Ignore self-echoed broadcasts from this tab OR another tab on the exact same browser/device
  if (options?.fromBroadcast && isSameDeviceSender(options)) {
    return { allowed: false, reason: 'self_echo', retryAfterSec: 0 };
  }

  // 2. Ignore duplicate event IDs (shared across tabs on the same browser)
  if (options?.eventId && state.recentEventIds.includes(options.eventId)) {
    return { allowed: false, reason: 'duplicate_event', retryAfterSec: 0 };
  }

  // 3. Do NOT stack into queue if an announcement is currently playing
  const diag = (() => {
    try {
      return AudioFX.getDiagnostics();
    } catch {
      return null;
    }
  })();

  const nativeSpeaking =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    Boolean(window.speechSynthesis.speaking || window.speechSynthesis.pending);

  const elapsedGlobal = now - state.lastAcceptedGlobalAt;
  if ((diag?.lastStatus === 'playing' || nativeSpeaking) && elapsedGlobal < BUSY_SAFETY_WINDOW_MS) {
    return {
      allowed: false,
      reason: 'busy',
      retryAfterSec: Math.max(1, Math.ceil((BUSY_SAFETY_WINDOW_MS - elapsedGlobal) / 1000)),
    };
  }

  // 4. Global cooldown (regardless of who triggered the announcement, shared across tabs)
  if (elapsedGlobal < GLOBAL_COOLDOWN_MS) {
    return {
      allowed: false,
      reason: 'cooldown',
      retryAfterSec: Math.max(1, Math.ceil((GLOBAL_COOLDOWN_MS - elapsedGlobal) / 1000)),
    };
  }

  // 5. Same-content dedupe (prevents double-speak from echo/orders listener/rapid re-click)
  const lastSame = state.recentKeys[contentKey];
  if (lastSame && now - lastSame < SAME_CONTENT_COOLDOWN_MS) {
    return {
      allowed: false,
      reason: 'duplicate_content',
      retryAfterSec: Math.max(1, Math.ceil((SAME_CONTENT_COOLDOWN_MS - (now - lastSame)) / 1000)),
    };
  }

  // Cross-check speak_order vs speak_text with the same order number
  const cleanOrderNo = options?.orderNo !== undefined && Number(options.orderNo) > 0
    ? String(options.orderNo).trim()
    : '';
  if (cleanOrderNo) {
    const orderKey = `order:${cleanOrderNo}`;
    const lastOrder = state.recentKeys[orderKey];
    if ((lastOrder && now - lastOrder < SAME_CONTENT_COOLDOWN_MS) ||
        (state.lastAcceptedOrderNo === cleanOrderNo && elapsedGlobal < SAME_CONTENT_COOLDOWN_MS)) {
      return {
        allowed: false,
        reason: 'duplicate_content',
        retryAfterSec: Math.max(1, Math.ceil((SAME_CONTENT_COOLDOWN_MS - elapsedGlobal) / 1000)),
      };
    }
  }

  if (contentKey.startsWith('text:') && state.lastAcceptedTextNorm === contentKey && elapsedGlobal < SAME_CONTENT_COOLDOWN_MS) {
    return {
      allowed: false,
      reason: 'duplicate_content',
      retryAfterSec: Math.max(1, Math.ceil((SAME_CONTENT_COOLDOWN_MS - elapsedGlobal) / 1000)),
    };
  }

  // Reserve slot immediately in both memory and localStorage so simultaneous calls/tabs cannot slip through
  state.lastAcceptedGlobalAt = now;
  state.recentKeys[contentKey] = now;
  if (cleanOrderNo) {
    state.lastAcceptedOrderNo = cleanOrderNo;
    state.recentKeys[`order:${cleanOrderNo}`] = now;
  }
  if (contentKey.startsWith('text:')) {
    state.lastAcceptedTextNorm = contentKey;
  }
  if (options?.eventId) {
    rememberEventIdInState(state, options.eventId);
  }
  writeSharedState(state);

  return { allowed: true };
}

function notifyBlockedIfManual(res: AnnouncementCheckResult, notifyUser?: boolean) {
  if (!notifyUser || res.allowed) return;
  const waitSec = res.retryAfterSec ?? 1;
  if (res.reason === 'busy') {
    showToast(`Er speelt al een omroep (wacht ${waitSec}s — geen wachtrij).`, 'warning');
  } else if (res.reason === 'cooldown') {
    showToast(`Omroep anti-spam: wacht nog ${waitSec}s.`, 'warning');
  } else if (res.reason === 'duplicate_content') {
    showToast(`Deze omroep is net al gedaan (wacht ${waitSec}s).`, 'warning');
  }
}

export function guardedSpeakOrder(
  orderNo: number | string,
  identifier?: string,
  orderType?: string,
  options?: {
    fromBroadcast?: boolean;
    senderId?: string;
    deviceId?: string;
    eventId?: string;
    notifyOnBlock?: boolean;
  }
): boolean {
  if (orderType === 'delivery' || (identifier && identifier.toLowerCase().includes('bezorg'))) {
    return false;
  }

  const key = `order:${String(orderNo ?? '').trim()}`;
  const res = checkAndReserveAnnouncement(key, { ...options, orderNo });
  if (!res.allowed) {
    notifyBlockedIfManual(res, options?.notifyOnBlock);
    return false;
  }

  // Pass force = false so AudioFX never bypasses its own rapid dedupe either.
  AudioFX.speakOrder(orderNo, identifier, orderType, false, Boolean(options?.fromBroadcast));
  return true;
}

export function guardedPlaySpeech(
  text: string,
  orderNo: number | string = 1001,
  target: string = 'Tafel 4',
  options?: {
    fromBroadcast?: boolean;
    senderId?: string;
    deviceId?: string;
    eventId?: string;
    notifyOnBlock?: boolean;
  }
): boolean {
  const cleanText = String(text || '').trim();
  if (!cleanText) return false;

  const key = `text:${normalizeText(cleanText)}`;
  const res = checkAndReserveAnnouncement(key, { ...options, orderNo });
  if (!res.allowed) {
    notifyBlockedIfManual(res, options?.notifyOnBlock);
    return false;
  }

  AudioFX.playSpeech(cleanText, orderNo, target, Boolean(options?.fromBroadcast));
  return true;
}
