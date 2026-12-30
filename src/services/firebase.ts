import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  QueryConstraint,
  runTransaction,
  setDoc,
  SetOptions,
  Transaction,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfigJson from '../../firebase-applet-config.json';

// ===============================================================
// Firebase Initialization (Real Cloud Firestore & Auth)
// ===============================================================
const app = initializeApp(firebaseConfigJson);
let firestoreInstance;
try {
  firestoreInstance = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager()
      })
    },
    firebaseConfigJson.firestoreDatabaseId
  );
} catch {
  firestoreInstance = getFirestore(app, firebaseConfigJson.firestoreDatabaseId);
}
export const db = firestoreInstance;
export const auth = getAuth(app);

export const FIREBASE_PROJECT_ID = firebaseConfigJson.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfigJson.firestoreDatabaseId;
export const FIREBASE_WEB_API_KEY = firebaseConfigJson.apiKey;
export const FIREBASE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfigJson.projectId}/databases/${encodeURIComponent(
  firebaseConfigJson.firestoreDatabaseId
)}/documents`;

// Startup connection check (runs once on boot per Firebase integration standard)
async function validateInitialConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void validateInitialConnection();

// ===============================================================
// Firebase Auth Helpers (Google Login)
// ===============================================================
export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
  setServerSessionToken('');
}

export function subscribeFirebaseAuthState(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string> {
  try {
    if (!auth.currentUser) return '';
    return await auth.currentUser.getIdToken(forceRefresh);
  } catch {
    return '';
  }
}

// ===============================================================
// Admin Server Session & Static Host Detection
// ===============================================================
let inMemoryServerToken = '';
let knownStaticNoBackendServer = false;

export function markStaticBackendUnavailable(): void {
  knownStaticNoBackendServer = true;
}

export function isStaticDeploymentHost(): boolean {
  if (knownStaticNoBackendServer) return true;
  if (typeof window === 'undefined') return false;
  const host = String(window.location.hostname || '').toLowerCase();
  return (
    host.endsWith('.github.io') ||
    host === 'github.io' ||
    host.endsWith('.netlify.app') ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.vercel.app')
  );
}

export function setServerSessionToken(token: string): void {
  inMemoryServerToken = String(token || '').trim();
}

export function getServerSessionToken(): string {
  return inMemoryServerToken;
}

export async function ensureAdminServerSession(opts?: {
  username?: string;
  secret?: string;
  isAdmin?: boolean;
  forceRefresh?: boolean;
}): Promise<{
  ok: boolean;
  requiresAuth?: boolean;
  notSupported?: boolean;
  error?: string;
  token?: string;
}> {
  if (isStaticDeploymentHost()) {
    return { ok: false, notSupported: true, error: 'Statische hosting zonder lokale backend.' };
  }
  if (inMemoryServerToken && !opts?.forceRefresh) {
    return { ok: true, token: inMemoryServerToken };
  }

  try {
    const firebaseIdToken = await getFirebaseIdToken(Boolean(opts?.forceRefresh));
    const resp = await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(firebaseIdToken ? { firebaseIdToken } : {}),
        ...(opts?.username ? { username: opts.username } : {}),
        ...(opts?.secret ? { secret: opts.secret } : {}),
        ...(opts?.isAdmin !== undefined ? { isAdmin: opts.isAdmin } : {}),
      }),
    });

    const ct = String(resp.headers.get('content-type') || '').toLowerCase();
    if (resp.status === 404 || resp.status === 405 || !ct.includes('application/json')) {
      markStaticBackendUnavailable();
      return { ok: false, notSupported: true, error: 'Backend API niet actief.' };
    }

    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.token) {
      return {
        ok: false,
        requiresAuth: resp.status === 401 || resp.status === 403 || Boolean(data?.requiresAuth),
        error: data?.error || `Sessie fout (${resp.status})`,
      };
    }

    setServerSessionToken(String(data.token));
    return { ok: true, token: String(data.token) };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Kan backend server niet bereiken.',
    };
  }
}

export async function authorizedServerFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  if (inMemoryServerToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryServerToken}`);
  }
  return fetch(url, { ...init, headers });
}

export async function syncTerminalRelayWithServer(
  terminalId: string,
  payload?: Record<string, any>
): Promise<void> {
  if (isStaticDeploymentHost() || !terminalId) return;
  try {
    await authorizedServerFetch('/api/terminal/relay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ terminalId, ...(payload || {}) }),
    });
  } catch {
    // Non-blocking optional server relay
  }
}

// ===============================================================
// Structured Firestore Error Handling & Sanitization
// ===============================================================
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: Array<{
      providerId?: string | null;
      displayName?: string | null;
      email?: string | null;
      photoUrl?: string | null;
    }>;
  };
}

export function isFirestoreQuotaError(err?: unknown): boolean {
  if (!err) return false;
  const code = String((err as any)?.code || '').toLowerCase();
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily read units') ||
    msg.includes('free daily write units') ||
    msg.includes('429')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function sanitizeDocId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || `doc_${Date.now()}`).slice(0, 120);
}

export function sanitizeForFirestore<T>(val: T): T {
  if (val === undefined || val === null) {
    return null as unknown as T;
  }
  if (Array.isArray(val)) {
    return val
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (val instanceof Date) {
    return val.toISOString() as unknown as T;
  }
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, any>)) {
      if (v === undefined) continue;
      out[k] = sanitizeForFirestore(v);
    }
    return out as T;
  }
  if (typeof val === 'number' && !Number.isFinite(val)) {
    return 0 as unknown as T;
  }
  return val;
}

export async function testFirestoreConnection(): Promise<{
  success: boolean;
  latencyMs: number;
  message: string;
}> {
  const started = Date.now();
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    const latencyMs = Date.now() - started;
    return {
      success: true,
      latencyMs,
      message: `Verbonden met Firebase Cloud Firestore (${latencyMs}ms)`,
    };
  } catch (error: any) {
    const latencyMs = Date.now() - started;
    if (isFirestoreQuotaError(error)) {
      return {
        success: false,
        latencyMs,
        message: 'Firestore daglimiet (quota) bereikt. Morgen opnieuw beschikbaar.',
      };
    }
    return {
      success: false,
      latencyMs,
      message: error?.message || 'Firebase Firestore niet bereikbaar.',
    };
  }
}

// ===============================================================
// Generic Firestore CRUD & Realtime Subscriptions
// ===============================================================
export async function fsGetDoc<T = Record<string, any>>(
  collectionName: string,
  docId: string
): Promise<T | null> {
  const safeId = sanitizeDocId(docId);
  const path = `${collectionName}/${safeId}`;
  try {
    const snap = await getDoc(doc(db, collectionName, safeId));
    if (!snap.exists()) return null;
    return { ...(snap.data() as Record<string, any>), _docId: snap.id } as T;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fsGetCollection<T = Record<string, any>>(
  collectionName: string,
  constraints: QueryConstraint[] = []
): Promise<T[]> {
  try {
    const colRef = collection(db, collectionName);
    const q = constraints.length > 0 ? query(colRef, ...constraints) : colRef;
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Record<string, any>), _docId: d.id } as T));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

export async function fsSetDoc(
  collectionName: string,
  docId: string,
  data: Record<string, any>,
  options?: SetOptions
): Promise<void> {
  const safeId = sanitizeDocId(docId);
  const path = `${collectionName}/${safeId}`;
  try {
    const ref = doc(db, collectionName, safeId);
    const clean = sanitizeForFirestore(data);
    if (options) {
      await setDoc(ref, clean, options);
    } else {
      await setDoc(ref, clean);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsUpdateDoc(
  collectionName: string,
  docId: string,
  data: Record<string, any>
): Promise<void> {
  const safeId = sanitizeDocId(docId);
  const path = `${collectionName}/${safeId}`;
  try {
    const ref = doc(db, collectionName, safeId);
    await updateDoc(ref, sanitizeForFirestore(data));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsDeleteDoc(collectionName: string, docId: string): Promise<void> {
  const safeId = sanitizeDocId(docId);
  const path = `${collectionName}/${safeId}`;
  try {
    await deleteDoc(doc(db, collectionName, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function fsSubscribeCollection<T = Record<string, any>>(
  collectionName: string,
  onData: (items: T[]) => void,
  onError?: (err: unknown) => void,
  constraints: QueryConstraint[] = []
): () => void {
  const colRef = collection(db, collectionName);
  const q = constraints.length > 0 ? query(colRef, ...constraints) : colRef;
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map(
        (d) => ({ ...(d.data() as Record<string, any>), _docId: d.id } as T)
      );
      onData(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, collectionName);
      }
    }
  );
}

export function fsSubscribeDoc<T = Record<string, any>>(
  collectionName: string,
  docId: string,
  onData: (item: T | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const safeId = sanitizeDocId(docId);
  const path = `${collectionName}/${safeId}`;
  const ref = doc(db, collectionName, safeId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
      } else {
        onData({ ...(snap.data() as Record<string, any>), _docId: snap.id } as T);
      }
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }
  );
}

export async function fsRunTransaction<T>(
  fn: (tx: Transaction) => Promise<T>,
  path = 'transaction'
): Promise<T> {
  try {
    return await runTransaction(db, fn);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ===============================================================
// Hardware Terminal & Pico W / ESP32 Cloud Relay
// ===============================================================
export const HARDWARE_TERMINAL_EVENT = 'werkpay_hardware_terminal_change';
export const TERMINAL_LOCAL_WAKE_EVENT = 'werkpay_terminal_local_wake_status';

const STORAGE_TERMINALS_KEY = 'werkpay_hardware_terminals_v2';
const STORAGE_ACTIVE_TERMINAL_KEY = 'werkpay_active_terminal_id_v2';
// Heartbeat is sent every 2 min in firmware (8x fewer Firestore writes); allow 5 min grace before offline_stale.
const TERMINAL_HEARTBEAT_STALE_MS = 300_000;
const TERMINAL_LOCK_TIMEOUT_MS = 120_000;

export interface TerminalLocalWakeStatus {
  terminalId: string;
  ok: boolean;
  ip: string;
  at: number;
  latencyMs?: number;
  reason?: 'ok' | 'no_ip' | 'invalid_ip' | 'mixed_content' | 'timeout' | 'unreachable' | 'cooldown' | 'bad_ack';
  detail?: string;
}

const KNOWN_TERMINAL_IPS = new Map<string, string>();
const LAST_LOCAL_WAKE_STATUS = new Map<string, TerminalLocalWakeStatus>();
const LOCAL_WAKE_FAIL_COOLDOWN_MS = 15_000;
const LOCAL_WAKE_MIXED_CONTENT_COOLDOWN_MS = 60_000;

function isPrivateLanIpv4(raw: string): boolean {
  const ip = String(raw || '').trim();
  if (!ip || ip === '192.168.4.1' || ip === '0.0.0.0') return false;
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = nums;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function rememberTerminalIp(terminalId: string, state: HardwareTerminalState | null | undefined) {
  const cleanId = normalizeHardwareTerminalId(terminalId);
  if (!cleanId) return;
  const ip = String(state?.picoIp || '').trim();
  if (isPrivateLanIpv4(ip)) {
    KNOWN_TERMINAL_IPS.set(cleanId, ip);
  }
}

function recordLocalWakeStatus(status: TerminalLocalWakeStatus) {
  LAST_LOCAL_WAKE_STATUS.set(status.terminalId, status);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TERMINAL_LOCAL_WAKE_EVENT, { detail: status }));
  }
}

export function getLastLocalWakeStatus(terminalId?: string): TerminalLocalWakeStatus | null {
  const cleanId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  if (!cleanId) return null;
  return LAST_LOCAL_WAKE_STATUS.get(cleanId) || null;
}

/**
 * Tries sending a direct LAN HTTP wake ping ("seintje") to a hardware terminal so it polls
 * immediately even when idle polling is slowed to 30s. Requires an explicit JSON ACK from
 * the device. Always fails silently/fast so callers rely on Firestore as guaranteed fallback.
 */
export async function pingHardwareTerminalLocalWake(
  terminalId?: string,
  explicitIp?: string,
  opts?: { force?: boolean }
): Promise<TerminalLocalWakeStatus> {
  const cleanId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  const now = Date.now();
  if (!cleanId) {
    return { terminalId: '', ok: false, ip: '', at: now, reason: 'no_ip', detail: 'Geen Terminal-ID' };
  }
  const ip = String(explicitIp || KNOWN_TERMINAL_IPS.get(cleanId) || '').trim();
  if (!ip) {
    const res: TerminalLocalWakeStatus = {
      terminalId: cleanId,
      ok: false,
      ip: '',
      at: now,
      reason: 'no_ip',
      detail: 'Geen lokaal IP bekend',
    };
    recordLocalWakeStatus(res);
    return res;
  }
  if (!isPrivateLanIpv4(ip)) {
    const res: TerminalLocalWakeStatus = {
      terminalId: cleanId,
      ok: false,
      ip,
      at: now,
      reason: 'invalid_ip',
      detail: `Geen geldig LAN-IP (${ip})`,
    };
    recordLocalWakeStatus(res);
    return res;
  }

  // On HTTPS pages (like GitHub Pages), browsers usually block plain http://<lan-ip> as Mixed Content.
  // Check cooldown first; when forced we still attempt in case the user allowed insecure content.
  const prev = LAST_LOCAL_WAKE_STATUS.get(cleanId);
  if (!opts?.force && prev && !prev.ok && prev.ip === ip) {
    const cooldown =
      prev.reason === 'mixed_content' ? LOCAL_WAKE_MIXED_CONTENT_COOLDOWN_MS : LOCAL_WAKE_FAIL_COOLDOWN_MS;
    if (now - prev.at < cooldown) {
      return prev;
    }
  }

  const isHttpsPage = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? window.setTimeout(() => controller.abort(), 1200) : 0;
  const startedAt = now;

  try {
    const url = `http://${ip}/wake?t=${encodeURIComponent(cleanId)}&ts=${now}`;
    const resp = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: controller?.signal,
    });
    const latencyMs = Math.max(1, Date.now() - startedAt);
    if (!resp.ok) {
      const res: TerminalLocalWakeStatus = {
        terminalId: cleanId,
        ok: false,
        ip,
        at: Date.now(),
        latencyMs,
        reason: 'bad_ack',
        detail: `HTTP ${resp.status}`,
      };
      recordLocalWakeStatus(res);
      return res;
    }
    const data = await resp.json().catch(() => null);
    const ackOk = Boolean(data && data.ok === true && data.ack === true);
    const res: TerminalLocalWakeStatus = ackOk
      ? {
          terminalId: cleanId,
          ok: true,
          ip,
          at: Date.now(),
          latencyMs,
          reason: 'ok',
          detail: `ACK van ${ip} (${latencyMs} ms)`,
        }
      : {
          terminalId: cleanId,
          ok: false,
          ip,
          at: Date.now(),
          latencyMs,
          reason: 'bad_ack',
          detail: 'Geen geldig ACK ontvangen (update firmware?)',
        };
    recordLocalWakeStatus(res);
    return res;
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    const res: TerminalLocalWakeStatus = {
      terminalId: cleanId,
      ok: false,
      ip,
      at: Date.now(),
      reason: isAbort ? 'timeout' : isHttpsPage ? 'mixed_content' : 'unreachable',
      detail: isAbort
        ? `Timeout naar ${ip} (ander subnet/AP-isolatie?)`
        : isHttpsPage
        ? 'Geblokkeerd door HTTPS of ander netwerk'
        : `Onbereikbaar (${ip})`,
    };
    recordLocalWakeStatus(res);
    return res;
  } finally {
    if (timeoutId) window.clearTimeout(timeoutId);
  }
}

export type HardwareTerminalStatus =
  | 'IDLE'
  | 'LINK'
  | 'CARD_SCANNED'
  | 'LINKED'
  | 'PAY'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'DECLINED'
  | 'CHECK_CARD'
  | 'CHECK_RESULT';

export type HardwareTerminalKeyAction =
  | 'cancel'
  | 'balance_check'
  | 'receipt'
  | 'clear'
  | 'confirm'
  | 'wifi_info'
  | 'backlight'
  | 'beep'
  | 'custom_msg'
  | 'none';

export type TerminalTextStatusKey =
  | 'idle'
  | 'payCard'
  | 'payPin'
  | 'link'
  | 'check'
  | 'approved'
  | 'declined';

export type TerminalKeyStatusMode = 'idle' | 'scan' | 'pin';

export interface TerminalStatusTextLines {
  line1: string;
  line2: string;
}

export interface HardwareTerminalState {
  status: HardwareTerminalStatus;
  username?: string;
  amount?: number;
  orderNo?: number | string;
  scannedUid?: string;
  enteredPin?: string;
  reason?: string;
  updatedAt: string;
  picoLastSeen?: string;
  picoFw?: string;
  picoIp?: string;
  picoNfcReady?: boolean;
  customLine1?: string;
  customLine2?: string;
  tempLine1?: string;
  tempLine2?: string;
  tempDurationSec?: number;
  tempMsgId?: string;
  nfcEnabled?: boolean;
  keypadEnabled?: boolean;
  backlightEnabled?: boolean;
  screenEnabled?: boolean;
  displayTextEnabled?: boolean;
  keyActionA?: HardwareTerminalKeyAction;
  keyActionB?: HardwareTerminalKeyAction;
  keyActionC?: HardwareTerminalKeyAction;
  keyActionD?: HardwareTerminalKeyAction;
  keyActionStar?: HardwareTerminalKeyAction;
  keyActionHash?: HardwareTerminalKeyAction;
  statusKeyActions?: {
    scan?: Partial<Record<'A' | 'B' | 'C' | 'D', HardwareTerminalKeyAction>>;
    pin?: Partial<Record<'A' | 'B' | 'C' | 'D', HardwareTerminalKeyAction>>;
  };
  statusTexts?: Partial<Record<TerminalTextStatusKey, Partial<TerminalStatusTextLines>>>;
  bellActive?: boolean;
  bellId?: string;
  bellAt?: string;
  bellReplyId?: string;
  bellReplyLine1?: string;
  bellReplyLine2?: string;
  bellReplyDurationSec?: number;
  hwType?: 'v1_picow' | 'v2_esp32_cyd';
  themeColor?: string;
  otaTargetVersion?: string;
  pairingTokenHash?: string;
}

export interface HardwareTerminalProfile {
  id: string;
  label: string;
}

export interface HardwareTerminalConnectionStatus {
  online: boolean;
  statusKind: 'online' | 'offline_stale' | 'no_heartbeat' | 'missing';
  headline: string;
  detail: string;
  lastSeenLabel: string;
  fw: string;
  ip: string;
}

export interface HardwareTerminalProbeResult {
  terminalId: string;
  configured: boolean;
  reachable: boolean;
  exists: boolean;
  busy: boolean;
  busyReason?: string;
  state: HardwareTerminalState | null;
  connection: HardwareTerminalConnectionStatus;
  errorMessage?: string;
}

export const TERMINAL_KEY_ACTION_OPTIONS: Array<{
  value: HardwareTerminalKeyAction;
  label: string;
  description: string;
}> = [
  { value: 'cancel', label: 'Annuleren / Reset', description: 'Breekt huidige betaling/scan af' },
  { value: 'balance_check', label: 'Saldo & WerkCoins check', description: 'Scant NFC-pas en toont saldo' },
  { value: 'receipt', label: 'Laatste bon tonen / printen', description: 'Toont het laatst afgeronde betaalbedrag' },
  { value: 'clear', label: 'Wis cijfer / tijdelijk bericht', description: 'Wist laatste PIN-cijfer' },
  { value: 'confirm', label: 'Bevestigen (# / Enter)', description: 'Verstuurt ingevoerde PIN-code' },
  { value: 'wifi_info', label: 'WiFi & Terminal info', description: 'Toont IP-adres en Terminal-ID' },
  { value: 'backlight', label: 'Schermlicht aan/uit', description: 'Schakelt LCD-achtergrondverlichting om' },
  { value: 'beep', label: 'Balie-bel / piepsignaal', description: 'Stuurt balie-bel signaal naar de kassa' },
  { value: 'custom_msg', label: 'Toon eigen tekstbericht', description: 'Toont ingestelde custom tekst' },
  { value: 'none', label: 'Uitgeschakeld (geen actie)', description: 'Knop doet niets' },
];

export const TERMINAL_TEXT_STATUS_OPTIONS: Array<{
  key: TerminalTextStatusKey;
  label: string;
  defaultLine1: string;
  defaultLine2: string;
  sampleLine1: string;
  sampleLine2: string;
  hint: string;
}> = [
  {
    key: 'idle',
    label: 'Ruststand',
    defaultLine1: 'WerkPay {id}',
    defaultLine2: '{ip}',
    sampleLine1: 'WerkPay pin01',
    sampleLine2: '192.168.1.42',
    hint: 'Standaard scherm wanneer terminal vrij is',
  },
  {
    key: 'payCard',
    label: 'Wacht op pas',
    defaultLine1: 'Te betalen: E{bedrag}',
    defaultLine2: 'Houd pas bij...',
    sampleLine1: 'Te betalen: E12.50',
    sampleLine2: 'Houd pas bij...',
    hint: 'Tijdens betaling voordat de pas is gescand',
  },
  {
    key: 'payPin',
    label: 'PIN invoeren',
    defaultLine1: '#OK *Wis  A=Stop',
    defaultLine2: 'PIN: ',
    sampleLine1: '#OK *Wis  A=Stop',
    sampleLine2: 'PIN: ****',
    hint: 'Tijdens invoeren van de 4-cijferige pincode',
  },
  {
    key: 'link',
    label: 'Koppelen',
    defaultLine1: 'Koppel @{naam}',
    defaultLine2: 'Houd pas bij...',
    sampleLine1: 'Koppel @Joas',
    sampleLine2: 'Houd pas bij...',
    hint: 'Bij koppelen van een nieuwe NFC-pas',
  },
  {
    key: 'check',
    label: 'Saldo check',
    defaultLine1: 'Saldo & Coins',
    defaultLine2: 'Scan NFC-pas...',
    sampleLine1: 'Saldo & Coins',
    sampleLine2: 'Scan NFC-pas...',
    hint: 'Bij opvragen van WerkPay-saldo en Coins',
  },
  {
    key: 'approved',
    label: 'Goedgekeurd',
    defaultLine1: 'AKKOORD!',
    defaultLine2: '{reden}',
    sampleLine1: 'AKKOORD!',
    sampleLine2: 'Bedankt!',
    hint: 'Na geslaagde betaling of inloggen',
  },
  {
    key: 'declined',
    label: 'Geweigerd',
    defaultLine1: 'GEWEIGERD!',
    defaultLine2: '{reden}',
    sampleLine1: 'GEWEIGERD!',
    sampleLine2: 'Te weinig saldo!',
    hint: 'Bij geweigerde pas, pincode of saldo',
  },
];

export const DEFAULT_TERMINAL_KEY_ACTIONS: {
  keyActionA: HardwareTerminalKeyAction;
  keyActionB: HardwareTerminalKeyAction;
  keyActionC: HardwareTerminalKeyAction;
  keyActionD: HardwareTerminalKeyAction;
  keyActionStar: HardwareTerminalKeyAction;
  keyActionHash: HardwareTerminalKeyAction;
} = {
  keyActionA: 'cancel',
  keyActionB: 'balance_check',
  keyActionC: 'receipt',
  keyActionD: 'wifi_info',
  keyActionStar: 'clear',
  keyActionHash: 'confirm',
};

export const DEFAULT_STATUS_KEY_ACTIONS: {
  scan: Record<'A' | 'B' | 'C' | 'D', HardwareTerminalKeyAction>;
  pin: Record<'A' | 'B' | 'C' | 'D', HardwareTerminalKeyAction>;
} = {
  scan: {
    A: 'cancel',
    B: 'balance_check',
    C: 'backlight',
    D: 'wifi_info',
  },
  pin: {
    A: 'cancel',
    B: 'clear',
    C: 'backlight',
    D: 'confirm',
  },
};

const VALID_TERMINAL_KEY_ACTIONS = new Set<HardwareTerminalKeyAction>([
  'cancel',
  'balance_check',
  'receipt',
  'clear',
  'confirm',
  'wifi_info',
  'backlight',
  'beep',
  'custom_msg',
  'none',
]);

const VALID_TERMINAL_STATUSES = new Set<HardwareTerminalStatus>([
  'IDLE',
  'LINK',
  'CARD_SCANNED',
  'LINKED',
  'PAY',
  'SUBMITTED',
  'APPROVED',
  'DECLINED',
  'CHECK_CARD',
  'CHECK_RESULT',
]);

function normalizeKeyAction(val: unknown, fallback: HardwareTerminalKeyAction): HardwareTerminalKeyAction {
  const s = String(val || '') as HardwareTerminalKeyAction;
  return VALID_TERMINAL_KEY_ACTIONS.has(s) ? s : fallback;
}

export function normalizeHardwareTerminalId(raw?: string): string {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 64);
  return clean;
}

function emitHardwareTerminalEvent(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(HARDWARE_TERMINAL_EVENT));
  }
}

export function getConfiguredHardwareTerminals(): HardwareTerminalProfile[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_TERMINALS_KEY) || localStorage.getItem('werkpay_hardware_terminals');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: HardwareTerminalProfile[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const id = normalizeHardwareTerminalId(item.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      result.push({
        id,
        label: String(item.label || item.name || id).trim().slice(0, 64) || id,
      });
    }
    return result;
  } catch {
    return [];
  }
}

export function getActiveHardwareTerminalId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = normalizeHardwareTerminalId(
      localStorage.getItem(STORAGE_ACTIVE_TERMINAL_KEY) || localStorage.getItem('werkpay_active_terminal_id') || ''
    );
    const list = getConfiguredHardwareTerminals();
    if (saved && list.some((t) => t.id === saved)) return saved;
    if (list.length > 0) return list[0].id;
    return saved;
  } catch {
    return '';
  }
}

export function setActiveHardwareTerminalId(id: string): string {
  const clean = normalizeHardwareTerminalId(id);
  if (typeof window !== 'undefined') {
    try {
      if (clean) {
        localStorage.setItem(STORAGE_ACTIVE_TERMINAL_KEY, clean);
      } else {
        localStorage.removeItem(STORAGE_ACTIVE_TERMINAL_KEY);
      }
    } catch {}
    emitHardwareTerminalEvent();
  }
  return clean;
}

export function saveCustomHardwareTerminal(id: string, label?: string): HardwareTerminalProfile[] {
  const cleanId = normalizeHardwareTerminalId(id);
  const existing = getConfiguredHardwareTerminals();
  if (!cleanId) return existing;
  const cleanLabel = String(label || cleanId).trim().slice(0, 64) || cleanId;
  const idx = existing.findIndex((t) => t.id === cleanId);
  const next =
    idx >= 0
      ? existing.map((t, i) => (i === idx ? { id: cleanId, label: cleanLabel } : t))
      : [...existing, { id: cleanId, label: cleanLabel }];
  try {
    localStorage.setItem(STORAGE_TERMINALS_KEY, JSON.stringify(next));
    if (!getActiveHardwareTerminalId()) {
      localStorage.setItem(STORAGE_ACTIVE_TERMINAL_KEY, cleanId);
    }
  } catch {}
  emitHardwareTerminalEvent();
  return next;
}

export function removeCustomHardwareTerminal(id: string): HardwareTerminalProfile[] {
  const cleanId = normalizeHardwareTerminalId(id);
  const next = getConfiguredHardwareTerminals().filter((t) => t.id !== cleanId);
  try {
    localStorage.setItem(STORAGE_TERMINALS_KEY, JSON.stringify(next));
    const currentActive = normalizeHardwareTerminalId(localStorage.getItem(STORAGE_ACTIVE_TERMINAL_KEY) || '');
    if (currentActive === cleanId) {
      if (next[0]) {
        localStorage.setItem(STORAGE_ACTIVE_TERMINAL_KEY, next[0].id);
      } else {
        localStorage.removeItem(STORAGE_ACTIVE_TERMINAL_KEY);
      }
    }
  } catch {}
  emitHardwareTerminalEvent();
  return next;
}

const IN_TAB_CLAIM_TOKENS = new Set<string>();
const STORAGE_TAB_SESSION_KEY = 'wd_hw_terminal_tab_session_id';

export function getTerminalTabSessionId(): string {
  if (typeof window === 'undefined') return 'tab_srv';
  try {
    let existing = sessionStorage.getItem(STORAGE_TAB_SESSION_KEY);
    if (!existing) {
      existing = `t_${Math.random().toString(36).slice(2, 8)}`;
      sessionStorage.setItem(STORAGE_TAB_SESSION_KEY, existing);
    }
    return existing;
  } catch {
    return 'tab_mem';
  }
}

export function unregisterInTabClaimToken(token?: string): void {
  if (token) {
    IN_TAB_CLAIM_TOKENS.delete(token);
  }
}

export function extractTerminalLockOwner(reason?: string): string {
  const raw = String(reason || '');
  const m = raw.match(/\[LOCK:([^\]]+)\]/);
  return m ? m[1] : '';
}

function attachLockOwner(label: string, claimToken: string): string {
  const safeLabel = String(label || 'WerkPay').replace(/\[LOCK:[^\]]+\]/g, '').trim().slice(0, 64);
  return `${safeLabel} [LOCK:${claimToken}]`.slice(0, 128);
}

export function toPicoShortReason(msg: string): string {
  return String(msg || 'Fout')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[^\x20-\x7e]/g, '')
    .trim()
    .slice(0, 16) || 'Fout';
}

export function getTimedMessageRemainingSec(
  msgId?: string,
  durationSec?: number,
  nowMs: number = Date.now()
): { active: boolean; remainingSec: number | null } {
  if (!msgId) return { active: false, remainingSec: null };
  const dur = Number(durationSec ?? 0);
  if (!Number.isFinite(dur) || dur <= 0) {
    return { active: true, remainingSec: null };
  }
  let createdMs = Number.NaN;
  const tsPrefix = String(msgId).match(/^(\d{10,15})/);
  if (tsPrefix) {
    createdMs = Number(tsPrefix[1]);
  } else {
    const parsed = Date.parse(String(msgId));
    if (Number.isFinite(parsed)) createdMs = parsed;
  }
  if (!Number.isFinite(createdMs)) {
    return { active: true, remainingSec: dur };
  }
  const elapsedSec = Math.floor((nowMs - createdMs) / 1000);
  const rem = dur - elapsedSec;
  if (rem <= 0) {
    return { active: false, remainingSec: 0 };
  }
  return { active: true, remainingSec: rem };
}

export function getHardwareTerminalConnectionStatus(
  state: HardwareTerminalState | null,
  nowMs: number = Date.now()
): HardwareTerminalConnectionStatus {
  if (!state) {
    return {
      online: false,
      statusKind: 'missing',
      headline: 'Terminal niet geïnitialiseerd',
      detail: 'Nog geen document gevonden in Firebase Cloud.',
      lastSeenLabel: 'Nooit',
      fw: '',
      ip: '',
    };
  }
  const fw = String(state.picoFw || '').trim();
  const ip = String(state.picoIp || '').trim();
  const rawLastSeen = String(state.picoLastSeen || '').trim();
  if (!rawLastSeen) {
    return {
      online: false,
      statusKind: 'no_heartbeat',
      headline: 'Nog geen hartslag van apparaat',
      detail: 'Schakel de Pico / ESP32 terminal in en verbind met Wi-Fi.',
      lastSeenLabel: 'Geen hartslag',
      fw,
      ip,
    };
  }
  const lastMs = Date.parse(rawLastSeen);
  const diffMs = Number.isFinite(lastMs) ? Math.max(0, nowMs - lastMs) : Number.POSITIVE_INFINITY;
  const diffSec = Math.floor(diffMs / 1000);
  const lastSeenLabel =
    !Number.isFinite(diffMs)
      ? 'Onbekend'
      : diffSec < 5
      ? 'Zojuist'
      : diffSec < 60
      ? `${diffSec}s geleden`
      : diffSec < 3600
      ? `${Math.floor(diffSec / 60)}m geleden`
      : `${Math.floor(diffSec / 3600)}u geleden`;

  if (diffMs <= TERMINAL_HEARTBEAT_STALE_MS) {
    return {
      online: true,
      statusKind: 'online',
      headline: 'Verbonden via Wi-Fi / Cloud',
      detail: ip ? `IP ${ip}${fw ? ` · FW ${fw}` : ''}` : fw ? `FW ${fw}` : 'Klaar voor gebruik',
      lastSeenLabel,
      fw,
      ip,
    };
  }

  return {
    online: false,
    statusKind: 'offline_stale',
    headline: 'Pinapparaat lijkt offline',
    detail: `Laatste hartslag ${lastSeenLabel}. Controleer voeding of Wi-Fi.`,
    lastSeenLabel,
    fw,
    ip,
  };
}

export function getHardwareTerminalEffectiveConfig(state: HardwareTerminalState | null) {
  const s = state || ({} as Partial<HardwareTerminalState>);
  const rawStatusTexts = (s.statusTexts && typeof s.statusTexts === 'object' ? s.statusTexts : {}) as Record<
    string,
    Partial<TerminalStatusTextLines>
  >;
  const statusTexts = {} as Record<TerminalTextStatusKey, TerminalStatusTextLines>;
  for (const opt of TERMINAL_TEXT_STATUS_OPTIONS) {
    const custom = rawStatusTexts[opt.key];
    statusTexts[opt.key] = {
      line1: typeof custom?.line1 === 'string' ? custom.line1.slice(0, 32) : '',
      line2: typeof custom?.line2 === 'string' ? custom.line2.slice(0, 32) : '',
    };
  }

  const rawScanKeys = s.statusKeyActions?.scan || {};
  const rawPinKeys = s.statusKeyActions?.pin || {};

  return {
    customLine1: String(s.customLine1 || '').slice(0, 32),
    customLine2: String(s.customLine2 || '').slice(0, 32),
    tempLine1: String(s.tempLine1 || '').slice(0, 32),
    tempLine2: String(s.tempLine2 || '').slice(0, 32),
    tempDurationSec: Number.isFinite(Number(s.tempDurationSec)) ? Number(s.tempDurationSec) : 30,
    tempMsgId: String(s.tempMsgId || ''),
    nfcEnabled: s.nfcEnabled !== false,
    keypadEnabled: s.keypadEnabled !== false,
    backlightEnabled: s.backlightEnabled !== false,
    screenEnabled: s.screenEnabled !== false,
    displayTextEnabled: s.displayTextEnabled !== false,
    keyActionA: normalizeKeyAction(s.keyActionA, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionA),
    keyActionB: normalizeKeyAction(s.keyActionB, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionB),
    keyActionC: normalizeKeyAction(s.keyActionC, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionC),
    keyActionD: normalizeKeyAction(s.keyActionD, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionD),
    keyActionStar: normalizeKeyAction(s.keyActionStar, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionStar),
    keyActionHash: normalizeKeyAction(s.keyActionHash, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionHash),
    statusKeyActions: {
      scan: {
        A: normalizeKeyAction(rawScanKeys.A, DEFAULT_STATUS_KEY_ACTIONS.scan.A),
        B: normalizeKeyAction(rawScanKeys.B, DEFAULT_STATUS_KEY_ACTIONS.scan.B),
        C: normalizeKeyAction(rawScanKeys.C, DEFAULT_STATUS_KEY_ACTIONS.scan.C),
        D: normalizeKeyAction(rawScanKeys.D, DEFAULT_STATUS_KEY_ACTIONS.scan.D),
      },
      pin: {
        A: normalizeKeyAction(rawPinKeys.A, DEFAULT_STATUS_KEY_ACTIONS.pin.A),
        B: normalizeKeyAction(rawPinKeys.B, DEFAULT_STATUS_KEY_ACTIONS.pin.B),
        C: normalizeKeyAction(rawPinKeys.C, DEFAULT_STATUS_KEY_ACTIONS.pin.C),
        D: normalizeKeyAction(rawPinKeys.D, DEFAULT_STATUS_KEY_ACTIONS.pin.D),
      },
    },
    statusTexts,
    hwType: s.hwType === 'v2_esp32_cyd' ? ('v2_esp32_cyd' as const) : ('v1_picow' as const),
    themeColor: String(s.themeColor || '#22d3ee').slice(0, 24),
    otaTargetVersion: String(s.otaTargetVersion || '').slice(0, 32),
  };
}

export function isHardwareTerminalBusy(
  state: HardwareTerminalState | null,
  ownToken?: string
): { busy: boolean; reason?: string } {
  if (!state) return { busy: false };
  const activeStatuses = new Set<HardwareTerminalStatus>([
    'PAY',
    'SUBMITTED',
    'LINK',
    'CARD_SCANNED',
    'CHECK_CARD',
  ]);
  if (!activeStatuses.has(state.status)) return { busy: false };

  const lockOwner = extractTerminalLockOwner(state.reason);
  if (ownToken && lockOwner && lockOwner === ownToken) {
    return { busy: false };
  }
  if (lockOwner && IN_TAB_CLAIM_TOKENS.has(lockOwner)) {
    // Previous in-tab claim superseded or uncleaned
  }

  const updatedMs = Date.parse(String(state.updatedAt || ''));
  if (Number.isFinite(updatedMs) && Date.now() - updatedMs > TERMINAL_LOCK_TIMEOUT_MS) {
    return { busy: false };
  }

  const label = String(state.reason || state.status)
    .replace(/\[LOCK:[^\]]+\]/g, '')
    .trim();
  return {
    busy: true,
    reason: `Pinapparaat is momenteel bezig (${label || state.status}).`,
  };
}

function buildSanitizedTerminalRelayPayload(
  raw: Record<string, any>
): Partial<HardwareTerminalState> & { status: HardwareTerminalStatus; updatedAt: string } {
  const status: HardwareTerminalStatus = VALID_TERMINAL_STATUSES.has(raw.status)
    ? raw.status
    : 'IDLE';
  const payload: Record<string, any> = {
    status,
    updatedAt: String(raw.updatedAt || new Date().toISOString()).slice(0, 64),
  };
  if (raw.username !== undefined) payload.username = String(raw.username || '').slice(0, 100);
  if (raw.amount !== undefined) payload.amount = Math.max(0, Math.min(100000, Number(raw.amount) || 0));
  if (raw.orderNo !== undefined) {
    payload.orderNo =
      typeof raw.orderNo === 'string'
        ? raw.orderNo.slice(0, 64)
        : Math.max(0, Math.min(99999999, Math.floor(Number(raw.orderNo) || 0)));
  }
  if (raw.scannedUid !== undefined) payload.scannedUid = String(raw.scannedUid || '').slice(0, 64);
  if (raw.enteredPin !== undefined) payload.enteredPin = String(raw.enteredPin || '').slice(0, 16);
  if (raw.reason !== undefined) payload.reason = String(raw.reason || '').slice(0, 128);
  if (raw.hwType === 'v1_picow' || raw.hwType === 'v2_esp32_cyd') payload.hwType = raw.hwType;
  return payload as any;
}

export function subscribeHardwareTerminal(
  onData: (state: HardwareTerminalState | null) => void,
  onError?: (err: unknown) => void,
  terminalId?: string
): () => void {
  const targetId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  if (!targetId) {
    onData(null);
    return () => {};
  }
  return fsSubscribeDoc<HardwareTerminalState>(
    'hardware_terminals',
    targetId,
    (state) => {
      rememberTerminalIp(targetId, state);
      onData(state);
    },
    onError
  );
}

export async function probeHardwareTerminal(
  terminalId: string,
  ownToken?: string
): Promise<HardwareTerminalProbeResult> {
  const cleanId = normalizeHardwareTerminalId(terminalId);
  if (!cleanId) {
    const conn = getHardwareTerminalConnectionStatus(null);
    return {
      terminalId: '',
      configured: false,
      reachable: true,
      exists: false,
      busy: false,
      state: null,
      connection: conn,
      errorMessage: 'Geen Terminal-ID ingesteld.',
    };
  }

  try {
    const state = await fsGetDoc<HardwareTerminalState>('hardware_terminals', cleanId);
    rememberTerminalIp(cleanId, state);
    const connection = getHardwareTerminalConnectionStatus(state);
    const busyInfo = isHardwareTerminalBusy(state, ownToken);
    return {
      terminalId: cleanId,
      configured: true,
      reachable: true,
      exists: Boolean(state),
      busy: busyInfo.busy,
      busyReason: busyInfo.reason,
      state,
      connection,
      errorMessage: state ? undefined : `Pinapparaat "${cleanId}" niet gevonden in Firebase Cloud.`,
    };
  } catch (err: any) {
    const conn = getHardwareTerminalConnectionStatus(null);
    return {
      terminalId: cleanId,
      configured: true,
      reachable: false,
      exists: false,
      busy: false,
      state: null,
      connection: conn,
      errorMessage: err?.message || 'Kan Firebase Cloud niet bereiken.',
    };
  }
}

export async function initHardwareTerminalInCloud(
  terminalId: string,
  hwType: 'v1_picow' | 'v2_esp32_cyd' = 'v1_picow'
): Promise<{ ok: boolean; terminalId: string; message: string }> {
  const cleanId = normalizeHardwareTerminalId(terminalId);
  if (!cleanId) {
    return { ok: false, terminalId: '', message: 'Ongeldige Terminal-ID.' };
  }
  try {
    const existing = await fsGetDoc<HardwareTerminalState>('hardware_terminals', cleanId);
    const nowIso = new Date().toISOString();
    if (!existing) {
      await fsSetDoc('hardware_terminals', cleanId, {
        status: 'IDLE',
        username: '',
        amount: 0,
        orderNo: 0,
        scannedUid: '',
        enteredPin: '',
        reason: 'Klaar',
        hwType,
        updatedAt: nowIso,
      });
    } else {
      await fsUpdateDoc('hardware_terminals', cleanId, {
        status: 'IDLE',
        amount: 0,
        enteredPin: '',
        reason: 'Klaar',
        hwType: existing.hwType || hwType,
        updatedAt: nowIso,
      });
    }
    return {
      ok: true,
      terminalId: cleanId,
      message: `Pinapparaat "${cleanId}" succesvol klaargezet in Firebase Cloud!`,
    };
  } catch (err: any) {
    return {
      ok: false,
      terminalId: cleanId,
      message: err?.message || 'Kon terminal niet klaarzetten in Firebase.',
    };
  }
}

export async function setHardwareTerminalState(
  state: Partial<HardwareTerminalState> & { status: HardwareTerminalStatus },
  terminalId?: string
): Promise<void> {
  const cleanId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  if (!cleanId) return;
  const sanitized = buildSanitizedTerminalRelayPayload(state);
  const existing = await fsGetDoc<HardwareTerminalState>('hardware_terminals', cleanId).catch(() => null);
  if (!existing) {
    await fsSetDoc('hardware_terminals', cleanId, {
      username: '',
      amount: 0,
      orderNo: 0,
      scannedUid: '',
      enteredPin: '',
      reason: '',
      ...sanitized,
    });
  } else {
    await fsUpdateDoc('hardware_terminals', cleanId, sanitized);
  }
  void pingHardwareTerminalLocalWake(cleanId);
}

export async function claimHardwareTerminalPayMode(
  amount: number,
  orderNo: number,
  claimToken: string,
  label: string = 'Betaling',
  terminalId?: string,
  opts?: { requireExisting?: boolean; allowOffline?: boolean }
): Promise<{ acquired: boolean; notFound?: boolean; offline?: boolean; busyMessage?: string }> {
  const cleanId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  if (!cleanId) {
    return { acquired: false, notFound: true, busyMessage: 'Geen Terminal-ID gekozen.' };
  }

  IN_TAB_CLAIM_TOKENS.add(claimToken);
  const ref = doc(db, 'hardware_terminals', cleanId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const nowIso = new Date().toISOString();
      if (!snap.exists()) {
        if (opts?.requireExisting) {
          return {
            acquired: false,
            notFound: true,
            busyMessage: `Pinapparaat "${cleanId}" niet gevonden in Firebase Cloud.`,
          };
        }
        tx.set(ref, {
          status: 'PAY',
          username: '',
          amount: Math.max(0, Math.min(100000, Number(amount) || 0)),
          orderNo: Math.max(0, Math.min(99999999, Math.floor(Number(orderNo) || 0))),
          scannedUid: '',
          enteredPin: '',
          reason: attachLockOwner(label, claimToken),
          updatedAt: nowIso,
        });
        return { acquired: true };
      }

      const data = snap.data() as HardwareTerminalState;
      const busyCheck = isHardwareTerminalBusy(data, claimToken);
      if (busyCheck.busy) {
        return { acquired: false, busyMessage: busyCheck.reason };
      }

      const conn = getHardwareTerminalConnectionStatus(data);
      if (!opts?.allowOffline && conn.statusKind === 'offline_stale') {
        return {
          acquired: false,
          offline: true,
          busyMessage: `${conn.headline} (${conn.lastSeenLabel}).`,
        };
      }

      tx.update(ref, {
        status: 'PAY',
        username: '',
        amount: Math.max(0, Math.min(100000, Number(amount) || 0)),
        orderNo: Math.max(0, Math.min(99999999, Math.floor(Number(orderNo) || 0))),
        scannedUid: '',
        enteredPin: '',
        reason: attachLockOwner(label, claimToken),
        updatedAt: nowIso,
      });
      return { acquired: true };
    });

    if (!result.acquired) {
      IN_TAB_CLAIM_TOKENS.delete(claimToken);
    } else {
      void pingHardwareTerminalLocalWake(cleanId);
    }
    return result;
  } catch (err: any) {
    IN_TAB_CLAIM_TOKENS.delete(claimToken);
    return {
      acquired: false,
      busyMessage: err?.message || 'Kon pinapparaat niet claimen.',
    };
  }
}

export async function claimHardwareTerminalLinkMode(
  username: string,
  claimToken: string,
  terminalId?: string,
  opts?: { requireExisting?: boolean; allowOffline?: boolean }
): Promise<{ acquired: boolean; notFound?: boolean; offline?: boolean; busyMessage?: string }> {
  const cleanId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  if (!cleanId) {
    return { acquired: false, notFound: true, busyMessage: 'Geen Terminal-ID gekozen.' };
  }

  IN_TAB_CLAIM_TOKENS.add(claimToken);
  const ref = doc(db, 'hardware_terminals', cleanId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const nowIso = new Date().toISOString();
      if (!snap.exists()) {
        if (opts?.requireExisting) {
          return {
            acquired: false,
            notFound: true,
            busyMessage: `Pinapparaat "${cleanId}" niet gevonden in Firebase Cloud.`,
          };
        }
        tx.set(ref, {
          status: 'LINK',
          username: String(username || '').slice(0, 100),
          amount: 0,
          orderNo: 0,
          scannedUid: '',
          enteredPin: '',
          reason: attachLockOwner(`Koppelen ${username}`, claimToken),
          updatedAt: nowIso,
        });
        return { acquired: true };
      }

      const data = snap.data() as HardwareTerminalState;
      const busyCheck = isHardwareTerminalBusy(data, claimToken);
      if (busyCheck.busy) {
        return { acquired: false, busyMessage: busyCheck.reason };
      }

      const conn = getHardwareTerminalConnectionStatus(data);
      if (!opts?.allowOffline && conn.statusKind === 'offline_stale') {
        return {
          acquired: false,
          offline: true,
          busyMessage: `${conn.headline} (${conn.lastSeenLabel}).`,
        };
      }

      tx.update(ref, {
        status: 'LINK',
        username: String(username || '').slice(0, 100),
        amount: 0,
        orderNo: 0,
        scannedUid: '',
        enteredPin: '',
        reason: attachLockOwner(`Koppelen ${username}`, claimToken),
        updatedAt: nowIso,
      });
      return { acquired: true };
    });

    if (!result.acquired) {
      IN_TAB_CLAIM_TOKENS.delete(claimToken);
    } else {
      void pingHardwareTerminalLocalWake(cleanId);
    }
    return result;
  } catch (err: any) {
    IN_TAB_CLAIM_TOKENS.delete(claimToken);
    return {
      acquired: false,
      busyMessage: err?.message || 'Kon pinapparaat niet claimen.',
    };
  }
}

export async function releaseHardwareTerminalIfOwned(
  claimToken: string,
  terminalId?: string
): Promise<void> {
  IN_TAB_CLAIM_TOKENS.delete(claimToken);
  const cleanId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  if (!cleanId) return;
  const ref = doc(db, 'hardware_terminals', cleanId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const data = snap.data() as HardwareTerminalState;
      const owner = extractTerminalLockOwner(data.reason);
      if (owner && owner !== claimToken) return;
      if (data.status === 'IDLE') return;
      tx.update(ref, {
        status: 'IDLE',
        amount: 0,
        enteredPin: '',
        scannedUid: '',
        reason: 'Geannuleerd',
        updatedAt: new Date().toISOString(),
      });
    });
  } catch {
    // Silent cleanup
  }
}

export async function setHardwareTerminalResult(
  status: 'APPROVED' | 'DECLINED' | string,
  reason: string,
  terminalId?: string
): Promise<void> {
  const cleanId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  if (!cleanId) return;
  const safeStatus: HardwareTerminalStatus =
    status === 'APPROVED' ? 'APPROVED' : status === 'DECLINED' ? 'DECLINED' : 'IDLE';
  await fsUpdateDoc('hardware_terminals', cleanId, {
    status: safeStatus,
    enteredPin: '',
    reason: String(reason || '').slice(0, 128),
    updatedAt: new Date().toISOString(),
  });
  void pingHardwareTerminalLocalWake(cleanId);
}

export async function setHardwareTerminalLinked(
  username: string,
  uid?: string,
  terminalId?: string
): Promise<void> {
  const cleanId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  if (!cleanId) return;
  await fsUpdateDoc('hardware_terminals', cleanId, {
    status: 'LINKED',
    username: String(username || '').slice(0, 100),
    ...(uid ? { scannedUid: String(uid).slice(0, 64) } : {}),
    reason: 'Gekoppeld!',
    updatedAt: new Date().toISOString(),
  });
  void pingHardwareTerminalLocalWake(cleanId);
}

export async function setHardwareTerminalIdle(terminalId?: string, reason = 'Klaar'): Promise<void> {
  const cleanId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  if (!cleanId) return;
  await setHardwareTerminalState(
    {
      status: 'IDLE',
      username: '',
      amount: 0,
      orderNo: 0,
      scannedUid: '',
      enteredPin: '',
      reason: String(reason || 'Klaar').slice(0, 128),
      updatedAt: new Date().toISOString(),
    },
    cleanId
  );
}

export async function triggerHardwareTerminalCheckCard(
  scannedUid?: string,
  terminalId?: string
): Promise<void> {
  const cleanId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  if (!cleanId) return;
  await setHardwareTerminalState(
    {
      status: 'CHECK_CARD',
      scannedUid: String(scannedUid || '').slice(0, 64),
      reason: 'Saldo check...',
      updatedAt: new Date().toISOString(),
    },
    cleanId
  );
}

export async function setHardwareTerminalCheckResult(
  result: {
    found: boolean;
    accountHolder?: string;
    balance?: number;
    coins?: number;
    tier?: string;
    scannedUid?: string;
    reason?: string;
  },
  terminalId?: string
): Promise<void> {
  const cleanId = normalizeHardwareTerminalId(terminalId || getActiveHardwareTerminalId());
  if (!cleanId) return;
  await fsUpdateDoc('hardware_terminals', cleanId, {
    status: 'CHECK_RESULT',
    username: String(result.accountHolder || '').slice(0, 100),
    amount: Math.max(0, Math.min(100000, Number(result.balance || 0))),
    orderNo: Math.max(0, Math.min(99999999, Math.floor(Number(result.coins || 0)))),
    scannedUid: String(result.scannedUid || '').slice(0, 64),
    reason: (result.found
      ? `OK|${String(result.tier || 'Brons')}`
      : String(result.reason || 'Pas onbekend!')
    ).slice(0, 128),
    updatedAt: new Date().toISOString(),
  });
  void pingHardwareTerminalLocalWake(cleanId);
}

export async function saveHardwareTerminalConfig(
  terminalId: string,
  patch: Record<string, any>
): Promise<void> {
  const cleanId = normalizeHardwareTerminalId(terminalId);
  if (!cleanId || !patch || typeof patch !== 'object') return;

  const existing = await fsGetDoc<HardwareTerminalState>('hardware_terminals', cleanId);
  const nowIso = new Date().toISOString();

  const allowedKeys = new Set([
    'customLine1',
    'customLine2',
    'tempLine1',
    'tempLine2',
    'tempDurationSec',
    'tempMsgId',
    'nfcEnabled',
    'keypadEnabled',
    'backlightEnabled',
    'screenEnabled',
    'displayTextEnabled',
    'keyActionA',
    'keyActionB',
    'keyActionC',
    'keyActionD',
    'keyActionStar',
    'keyActionHash',
    'statusKeyActions',
    'statusTexts',
    'hwType',
    'themeColor',
    'otaTargetVersion',
    'pairingTokenHash',
  ]);

  const mergedPatch: Record<string, any> = { updatedAt: nowIso };
  for (const [k, v] of Object.entries(patch)) {
    if (!allowedKeys.has(k) || v === undefined) continue;
    if (k === 'statusTexts' && v && typeof v === 'object') {
      const prevTexts =
        existing?.statusTexts && typeof existing.statusTexts === 'object' ? existing.statusTexts : {};
      mergedPatch.statusTexts = sanitizeForFirestore({ ...prevTexts, ...v });
    } else if (k === 'statusKeyActions' && v && typeof v === 'object') {
      const prevKeys =
        existing?.statusKeyActions && typeof existing.statusKeyActions === 'object'
          ? existing.statusKeyActions
          : {};
      mergedPatch.statusKeyActions = sanitizeForFirestore({ ...prevKeys, ...v });
    } else {
      mergedPatch[k] = sanitizeForFirestore(v);
    }
  }

  if (!existing) {
    await fsSetDoc('hardware_terminals', cleanId, {
      status: 'IDLE',
      ...mergedPatch,
    });
  } else {
    await fsUpdateDoc('hardware_terminals', cleanId, mergedPatch);
  }
  void pingHardwareTerminalLocalWake(cleanId);
}

export async function sendTemporaryTerminalMessage(
  terminalId: string,
  line1: string,
  line2: string,
  durationSec: number = 30
): Promise<void> {
  const safeDur = Math.max(0, Math.min(86400, Math.floor(Number(durationSec) || 0)));
  await saveHardwareTerminalConfig(terminalId, {
    tempLine1: String(line1 || '').slice(0, 32),
    tempLine2: String(line2 || '').slice(0, 32),
    tempDurationSec: safeDur,
    tempMsgId: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  });
}

export async function clearTemporaryTerminalMessage(terminalId: string): Promise<void> {
  await saveHardwareTerminalConfig(terminalId, {
    tempLine1: '',
    tempLine2: '',
    tempDurationSec: 0,
    tempMsgId: '',
  });
}

export async function triggerHardwareTerminalBell(terminalId: string): Promise<void> {
  const cleanId = normalizeHardwareTerminalId(terminalId);
  if (!cleanId) return;
  const nowIso = new Date().toISOString();
  const payload = {
    bellActive: true,
    bellId: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    bellAt: nowIso,
    updatedAt: nowIso,
  };
  const existing = await fsGetDoc<HardwareTerminalState>('hardware_terminals', cleanId);
  if (!existing) {
    await fsSetDoc('hardware_terminals', cleanId, { status: 'IDLE', ...payload });
  } else {
    await fsUpdateDoc('hardware_terminals', cleanId, payload);
  }
}

export async function replyToHardwareTerminalBell(
  terminalId: string,
  line1: string,
  line2: string,
  durationSec: number = 8
): Promise<void> {
  const cleanId = normalizeHardwareTerminalId(terminalId);
  if (!cleanId) return;
  const nowIso = new Date().toISOString();
  const payload = {
    bellActive: false,
    bellReplyId: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    bellReplyLine1: String(line1 || '').slice(0, 32),
    bellReplyLine2: String(line2 || '').slice(0, 32),
    bellReplyDurationSec: Math.max(0, Math.min(86400, Math.floor(Number(durationSec) || 8))),
    updatedAt: nowIso,
  };
  const existing = await fsGetDoc<HardwareTerminalState>('hardware_terminals', cleanId);
  if (!existing) {
    await fsSetDoc('hardware_terminals', cleanId, { status: 'IDLE', ...payload });
  } else {
    await fsUpdateDoc('hardware_terminals', cleanId, payload);
  }
}

export async function dismissHardwareTerminalBell(terminalId: string): Promise<void> {
  const cleanId = normalizeHardwareTerminalId(terminalId);
  if (!cleanId) return;
  const existing = await fsGetDoc<HardwareTerminalState>('hardware_terminals', cleanId);
  if (!existing) return;
  await fsUpdateDoc('hardware_terminals', cleanId, {
    bellActive: false,
    updatedAt: new Date().toISOString(),
  });
}
