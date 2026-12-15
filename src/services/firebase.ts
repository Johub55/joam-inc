import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User as FirebaseUser
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  collection,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  runTransaction,
  Unsubscribe,
  SetOptions,
  Transaction
} from 'firebase/firestore';
import bundledFirebaseConfig from '../../firebase-applet-config.json';

function resolveFirebaseConfig() {
  try {
    const envRaw = (import.meta as any)?.env?.VITE_FIREBASE_CONFIG;
    if (typeof envRaw === 'string' && envRaw.trim().startsWith('{')) {
      return { ...bundledFirebaseConfig, ...JSON.parse(envRaw) };
    }
  } catch {}
  return bundledFirebaseConfig;
}

const firebaseConfig = resolveFirebaseConfig();

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const FIREBASE_WEB_API_KEY = String(firebaseConfig.apiKey || '');
export const FIREBASE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

export async function signInWithGoogle(): Promise<FirebaseUser> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeFirebaseAuthState(cb: (user: FirebaseUser | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

// In-memory Server Session Bearer Token (nooit in localStorage opgeslagen)
let inMemoryServerToken = '';
let knownStaticNoBackendServer = false;

export function markStaticBackendUnavailable(): void {
  knownStaticNoBackendServer = true;
}

export function isStaticDeploymentHost(): boolean {
  if (knownStaticNoBackendServer) return true;
  if (typeof window === 'undefined') return false;
  const host = String(window.location.hostname || '').toLowerCase();
  const proto = String(window.location.protocol || '').toLowerCase();
  if (proto === 'file:' || host.endsWith('.github.io') || host.endsWith('.pages.dev') || host.endsWith('.netlify.app')) {
    return true;
  }
  return false;
}

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code = String((error as any)?.code || '').toLowerCase();
  const msg = String((error as any)?.message || error || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    code.includes('resource-exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('resource exhausted') ||
    msg.includes('quota exceeded') ||
    msg.includes('daily limit') ||
    msg.includes('429')
  );
}

export function setServerSessionToken(token: string) {
  inMemoryServerToken = String(token || '').trim();
}

export function getServerSessionToken(): string {
  return inMemoryServerToken;
}

export async function getFirebaseIdToken(): Promise<string> {
  try {
    if (auth.currentUser) {
      return await auth.currentUser.getIdToken();
    }
  } catch {}
  return '';
}

export async function ensureAdminServerSession(options?: {
  username?: string;
  isAdmin?: boolean;
  secret?: string;
  forceRefresh?: boolean;
}): Promise<{ ok: boolean; requiresAuth?: boolean; notSupported?: boolean; error?: string }> {
  if (isStaticDeploymentHost()) {
    return {
      ok: false,
      notSupported: true,
      error: 'GitHub Pages / statische hosting draait direct via Firebase Cloud (zonder losse server).',
    };
  }
  const secret = String(options?.secret || '');
  if (inMemoryServerToken && !options?.forceRefresh && !secret) {
    return { ok: true };
  }

  const firebaseIdToken = await getFirebaseIdToken();
  const cleanUsername = String(options?.username || '').trim().replace(/^@+/, '').toLowerCase();
  const isAdmin = Boolean(options?.isAdmin || cleanUsername === 'joas');

  if (secret) {
    try {
      const resp = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: cleanUsername,
          secret,
          ...(firebaseIdToken ? { firebaseIdToken } : {}),
        }),
      });
      const ct = String(resp.headers.get('content-type') || '').toLowerCase();
      if (resp.status === 404 || !ct.includes('application/json')) {
        markStaticBackendUnavailable();
        return {
          ok: false,
          notSupported: true,
          error: 'Geen WerkPay-server bereikbaar op dit adres. Gebruik Direct Firebase Cloud (GitHub Pages modus).',
        };
      }
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.token) {
        setServerSessionToken(data.token);
        return { ok: true };
      }
      return {
        ok: false,
        requiresAuth: true,
        error: data?.error || 'Ongeldig wachtwoord, pincode of admin-code.',
      };
    } catch {
      return { ok: false, error: 'Kan geen verbinding maken met de WerkPay-server.' };
    }
  }

  try {
    const resp = await fetch('/api/auth/staff-bridge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: cleanUsername,
        isAdmin,
        ...(firebaseIdToken ? { firebaseIdToken } : {}),
      }),
    });
    const ct = String(resp.headers.get('content-type') || '').toLowerCase();
    if (resp.status === 404 || !ct.includes('application/json')) {
      markStaticBackendUnavailable();
      return {
        ok: false,
        notSupported: true,
        error: 'Geen WerkPay-server bereikbaar op dit adres. Gebruik Direct Firebase Cloud (GitHub Pages modus).',
      };
    }
    const data = await resp.json().catch(() => null);
    if (resp.ok && data?.token) {
      setServerSessionToken(data.token);
      return { ok: true };
    }
    return {
      ok: false,
      requiresAuth: Boolean(data?.requiresAuth ?? resp.status === 401),
      error: data?.error || 'Beheerder-verificatie vereist.',
    };
  } catch {
    return { ok: false, error: 'Kan geen verbinding maken met de WerkPay-server.' };
  }
}

export async function authorizedServerFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  if (inMemoryServerToken) {
    headers.set('Authorization', `Bearer ${inMemoryServerToken}`);
  }
  return fetch(url, { ...init, headers });
}

export async function syncTerminalRelayWithServer(
  terminalId: string,
  statePatch: Record<string, unknown>
): Promise<void> {
  const safeId = terminalId.trim();
  if (!safeId || !inMemoryServerToken) return;
  try {
    await authorizedServerFetch('/api/terminal/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ terminalId: safeId, state: statePatch }),
    });
  } catch {}
}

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
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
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
          email: provider.email,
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

/**
 * Recursively strips `undefined` and non-finite numbers so Firestore never throws
 * on unsupported field values. Preserves arrays and plain objects.
 */
export function sanitizeForFirestore<T>(val: T): T {
  if (val === null || val === undefined) return val;
  if (typeof val === 'number') {
    return (Number.isFinite(val) ? val : 0) as unknown as T;
  }
  if (Array.isArray(val)) {
    return val
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, any>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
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
    await getDocFromServer(doc(db, 'pos_settings', 'default'));
    const latencyMs = Date.now() - started;
    return {
      success: true,
      latencyMs,
      message: `Verbonden met Firebase Cloud Firestore (${latencyMs}ms)`
    };
  } catch (error: any) {
    const latencyMs = Date.now() - started;
    const msg = error?.message || 'Kan geen verbinding maken met Firebase Firestore.';
    return {
      success: false,
      latencyMs,
      message: msg
    };
  }
}

// --- START OPTIMALISATIE VOOR LAGE READS & WRITES ---
const REALTIME_COLLECTIONS = new Set([
  'orders',
  'cash_requests',
  'hardware_terminals',
  'print_jobs',
  'printer_hosts',
  'audio_broadcasts'
]);

const collectionCache = new Map<string, { ts: number; data: any[] }>();
const docCache = new Map<string, { ts: number; data: any }>();
const lastWriteTimestamp = new Map<string, number>();

const POLL_INTERVAL_MS = 45_000; // Statische lijsten max 1x per 45 sec verversen
const SESSION_WRITE_COOLDOWN_MS = 45_000; // Hartslag/sessie-updates max 1x per 45 sec schrijven

export async function fsGetDoc<T = Record<string, any>>(
  collectionName: string,
  docId: string
): Promise<T | null> {
  const safeId = sanitizeDocId(docId);
  const path = `${collectionName}/${safeId}`;
  const cached = docCache.get(path);
  if (cached && Date.now() - cached.ts < 15_000) {
    return cached.data as T | null;
  }
  try {
    const snap = await getDoc(doc(db, collectionName, safeId));
    const val = snap.exists() ? (snap.data() as T) : null;
    docCache.set(path, { ts: Date.now(), data: val });
    return val;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fsGetCollection<T = Record<string, any>>(
  collectionName: string
): Promise<T[]> {
  const cached = collectionCache.get(collectionName);
  if (cached && Date.now() - cached.ts < 15_000) {
    return cached.data as T[];
  }
  try {
    const snap = await getDocs(collection(db, collectionName));
    const items = snap.docs.map((d) => ({ ...d.data(), _docId: d.id } as T));
    collectionCache.set(collectionName, { ts: Date.now(), data: items });
    return items;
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

  // Rem op frequente sessie-heartbeats (pos_sessions), tenzij er een remote_command of pairing_request in zit
  if (collectionName === 'pos_sessions' && !data?.remote_command && !data?.pairing_request && !data?.special_screen) {
    const last = lastWriteTimestamp.get(path) || 0;
    if (Date.now() - last < SESSION_WRITE_COOLDOWN_MS) {
      return; // Sla overbodige heartbeat-write over
    }
  }
  lastWriteTimestamp.set(path, Date.now());
  collectionCache.delete(collectionName);
  docCache.delete(path);

  const clean = sanitizeForFirestore(data);
  try {
    if (options) {
      await setDoc(doc(db, collectionName, safeId), clean, options);
    } else {
      await setDoc(doc(db, collectionName, safeId), clean);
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

  if (collectionName === 'pos_sessions' && !data?.remote_command && !data?.pairing_request && !data?.special_screen) {
    const last = lastWriteTimestamp.get(path) || 0;
    if (Date.now() - last < SESSION_WRITE_COOLDOWN_MS) {
      return;
    }
  }
  lastWriteTimestamp.set(path, Date.now());
  collectionCache.delete(collectionName);
  docCache.delete(path);

  const clean = sanitizeForFirestore(data);
  try {
    await updateDoc(doc(db, collectionName, safeId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsDeleteDoc(
  collectionName: string,
  docId: string
): Promise<void> {
  const safeId = sanitizeDocId(docId);
  const path = `${collectionName}/${safeId}`;
  collectionCache.delete(collectionName);
  docCache.delete(path);
  try {
    await deleteDoc(doc(db, collectionName, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function fsSubscribeCollection<T = Record<string, any>>(
  collectionName: string,
  onData: (items: T[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  // Alleen echte live-collecties krijgen een open onSnapshot listener
  if (REALTIME_COLLECTIONS.has(collectionName)) {
    return onSnapshot(
      collection(db, collectionName),
      (snap) => {
        const items = snap.docs.map((d) => ({ ...d.data(), _docId: d.id } as T));
        collectionCache.set(collectionName, { ts: Date.now(), data: items });
        onData(items);
      },
      (error) => {
        if (onError) onError(error);
        else handleFirestoreError(error, OperationType.LIST, collectionName);
      }
    );
  }

  // Alle andere collecties (producten, users, bankrekeningen, sessies, voorraad) halen 1x op en daarna rustig elke 45s
  let stopped = false;
  const fetchOnce = async () => {
    if (stopped) return;
    try {
      const snap = await getDocs(collection(db, collectionName));
      if (stopped) return;
      const items = snap.docs.map((d) => ({ ...d.data(), _docId: d.id } as T));
      collectionCache.set(collectionName, { ts: Date.now(), data: items });
      onData(items);
    } catch (error) {
      if (!stopped) {
        if (onError) onError(error);
        else console.warn(`Fout bij ophalen ${collectionName}:`, error);
      }
    }
  };

  fetchOnce();
  const timer = setInterval(fetchOnce, POLL_INTERVAL_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

export function fsSubscribeDoc<T = Record<string, any>>(
  collectionName: string,
  docId: string,
  onData: (item: T | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const safeId = sanitizeDocId(docId);
  const path = `${collectionName}/${safeId}`;

  if (REALTIME_COLLECTIONS.has(collectionName)) {
    return onSnapshot(
      doc(db, collectionName, safeId),
      (snap) => {
        const val = snap.exists() ? (snap.data() as T) : null;
        docCache.set(path, { ts: Date.now(), data: val });
        onData(val);
      },
      (error) => {
        if (onError) onError(error);
        else handleFirestoreError(error, OperationType.GET, path);
      }
    );
  }

  let stopped = false;
  const fetchOnce = async () => {
    if (stopped) return;
    try {
      const snap = await getDoc(doc(db, collectionName, safeId));
      if (stopped) return;
      const val = snap.exists() ? (snap.data() as T) : null;
      docCache.set(path, { ts: Date.now(), data: val });
      onData(val);
    } catch (error) {
      if (!stopped) {
        if (onError) onError(error);
        else console.warn(`Fout bij ophalen ${path}:`, error);
      }
    }
  };

  fetchOnce();
  const timer = setInterval(fetchOnce, POLL_INTERVAL_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

export async function fsRunTransaction<T>(
  fn: (transaction: Transaction) => Promise<T>,
  path: string
): Promise<T> {
  try {
    return await runTransaction(db, fn);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
// --- EINDE OPTIMALISATIE ---

// Hardware Terminal (Raspberry Pi Pico W PIN Pad) State Management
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

export const TERMINAL_KEY_ACTION_OPTIONS: Array<{
  value: HardwareTerminalKeyAction;
  label: string;
  description: string;
}> = [
  { value: 'cancel', label: 'Annuleren / Reset', description: 'Breekt huidige betaling/scan af en gaat terug naar ruststand' },
  { value: 'balance_check', label: 'Saldo & WerkCoins check', description: 'Scant NFC-pas en toont direct saldo, WerkCoins en rang' },
  { value: 'receipt', label: 'Laatste bon printen / tonen', description: 'Toont het laatst afgeronde betaalbedrag en bonnummer' },
  { value: 'clear', label: 'Wis cijfer / tijdelijk bericht', description: 'Wist laatste PIN-cijfer of verwijdert tijdelijk bericht in rust' },
  { value: 'confirm', label: 'Bevestigen (# / Enter)', description: 'Verstuurt ingevoerde PIN-code of bevestigt net als #' },
  { value: 'wifi_info', label: 'WiFi & Terminal info', description: 'Toont IP-adres, Terminal-ID en firmware 3,5 sec op scherm' },
  { value: 'backlight', label: 'Schermlicht aan/uit', description: 'Schakelt LCD-achtergrondverlichting direct aan of uit' },
  { value: 'beep', label: 'Balie-bel / piepsignaal', description: 'Geeft dubbel piepsignaal en korte melding op scherm' },
  { value: 'custom_msg', label: 'Toon eigen tekstbericht', description: 'Toont ingestelde custom tekst of begroeting 3 sec op scherm' },
  { value: 'none', label: 'Uitgeschakeld (geen actie)', description: 'Knop doet niets wanneer ingedrukt' },
];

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
    label: 'Ruststand (IDLE)',
    defaultLine1: 'WerkPay {id}',
    defaultLine2: '{ip}',
    sampleLine1: 'WerkPay pin01',
    sampleLine2: '192.168.1.42',
    hint: 'Wordt altijd getoond wanneer de terminal klaarstaat. Leeg = standaard Terminal-ID & IP.',
  },
  {
    key: 'payCard',
    label: 'Betalen (Wacht op pas)',
    defaultLine1: 'EUR {bedrag} #{order}',
    defaultLine2: 'Houd pas  A=Stop',
    sampleLine1: 'EUR 12.50 #42',
    sampleLine2: 'Houd pas  A=Stop',
    hint: 'Tokens: {bedrag} en {order}. Wordt getoond zodra de kassa een bedrag doorstuurt.',
  },
  {
    key: 'payPin',
    label: 'Pincode invoeren',
    defaultLine1: '#OK *Wis  A=Stop',
    defaultLine2: 'PIN: ',
    sampleLine1: '#OK *Wis  A=Stop',
    sampleLine2: 'PIN: ****',
    hint: 'Regel 2 is de tekst vóór de PIN-sterretjes (max 10 tekens, bijv. "PIN: " of "Code: ").',
  },
  {
    key: 'link',
    label: 'Koppelen / Pas-Login',
    defaultLine1: 'Koppel: {naam}',
    defaultLine2: 'Houd pas  A=Stop',
    sampleLine1: 'Koppel: Joas',
    sampleLine2: 'Houd pas  A=Stop',
    hint: 'Token: {naam} voor de gebruiker/actie. Wordt getoond bij pas koppelen of login.',
  },
  {
    key: 'check',
    label: 'Saldo & Coins Check',
    defaultLine1: 'Scan pas: Saldo',
    defaultLine2: 'Houd pas  A=Stop',
    sampleLine1: 'Scan pas: Saldo',
    sampleLine2: 'Houd pas  A=Stop',
    hint: 'Getoond wanneer iemand op de terminal een snelle saldo- & WerkCoins-check start.',
  },
  {
    key: 'approved',
    label: 'Betaling Geslaagd',
    defaultLine1: 'Betaald! Bedankt',
    defaultLine2: 'EUR {bedrag} OK',
    sampleLine1: 'Betaald! Bedankt',
    sampleLine2: 'EUR 12.50 OK',
    hint: 'Token: {bedrag}. Wordt na akkoord kort getoond op het LCD-scherm.',
  },
  {
    key: 'declined',
    label: 'Geweigerd / Fout',
    defaultLine1: 'Geweigerd!',
    defaultLine2: '{reden}',
    sampleLine1: 'Geweigerd!',
    sampleLine2: 'Te weinig saldo!',
    hint: 'Token: {reden} (bijv. "Te weinig saldo!"). Leeg regel 2 = toont automatisch de foutreden.',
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
  keyActionC: 'clear',
  keyActionD: 'beep',
  keyActionStar: 'clear',
  keyActionHash: 'none',
};

export const DEFAULT_STATUS_KEY_ACTIONS: {
  scan: Record<'A' | 'B' | 'C' | 'D', HardwareTerminalKeyAction>;
  pin: Record<'A' | 'B' | 'C' | 'D', HardwareTerminalKeyAction>;
} = {
  scan: {
    A: 'cancel',
    B: 'none',
    C: 'none',
    D: 'none',
  },
  pin: {
    A: 'cancel',
    B: 'none',
    C: 'clear',
    D: 'confirm',
  },
};

export interface HardwareTerminalConfig {
  hwType?: 'v1_picow' | 'v2_esp32_cyd';
  themeColor?: string;
  otaTargetVersion?: string;
  pairingTokenHash?: string;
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
}

export interface HardwareTerminalEffectiveConfig {
  hwType: 'v1_picow' | 'v2_esp32_cyd';
  themeColor: string;
  otaTargetVersion: string;
  customLine1: string;
  customLine2: string;
  tempLine1: string;
  tempLine2: string;
  tempDurationSec: number;
  tempMsgId: string;
  nfcEnabled: boolean;
  keypadEnabled: boolean;
  backlightEnabled: boolean;
  screenEnabled: boolean;
  displayTextEnabled: boolean;
  keyActionA: HardwareTerminalKeyAction;
  keyActionB: HardwareTerminalKeyAction;
  keyActionC: HardwareTerminalKeyAction;
  keyActionD: HardwareTerminalKeyAction;
  keyActionStar: HardwareTerminalKeyAction;
  keyActionHash: HardwareTerminalKeyAction;
  statusKeyActions: {
    scan: Record<'A' | 'B' | 'C' | 'D', HardwareTerminalKeyAction>;
    pin: Record<'A' | 'B' | 'C' | 'D', HardwareTerminalKeyAction>;
  };
  statusTexts: Record<TerminalTextStatusKey, TerminalStatusTextLines>;
}

export interface HardwareTerminalState extends HardwareTerminalConfig {
  status: HardwareTerminalStatus;
  username?: string;
  amount?: number;
  orderNo?: number;
  scannedUid?: string;
  enteredPin?: string;
  reason?: string;
  updatedAt: string;
  picoLastSeen?: string;
  picoFw?: string;
  picoIp?: string;
  picoNfcReady?: boolean;
  bellActive?: boolean;
  bellId?: string;
  bellAt?: string;
  bellReplyId?: string;
  bellReplyLine1?: string;
  bellReplyLine2?: string;
  bellReplyDurationSec?: number;
}

export const HARDWARE_TERMINAL_HEARTBEAT_STALE_MS = 45000;

export function getTimedMessageRemainingSec(
  msgId?: string,
  durationSec?: number,
  nowMs: number = Date.now()
): { active: boolean; remainingSec: number | null } {
  const cleanId = String(msgId || '').trim();
  if (!cleanId) return { active: false, remainingSec: null };
  const dur = Number(durationSec);
  const safeDur = Number.isFinite(dur) ? Math.max(0, Math.floor(dur)) : 0;
  if (safeDur <= 0) return { active: true, remainingSec: null };

  const underscoreIdx = cleanId.indexOf('_');
  if (underscoreIdx >= 0) {
    const sentMs = Number(cleanId.slice(underscoreIdx + 1));
    if (Number.isFinite(sentMs) && sentMs > 1700000000000) {
      const expiresAt = sentMs + safeDur * 1000;
      const diffMs = expiresAt - nowMs;
      if (diffMs <= 0) {
        return { active: false, remainingSec: 0 };
      }
      return { active: true, remainingSec: Math.ceil(diffMs / 1000) };
    }
  }
  return { active: true, remainingSec: safeDur };
}

export function getHardwareTerminalEffectiveConfig(
  state?: Partial<HardwareTerminalState> | null
): HardwareTerminalEffectiveConfig {
  const validKey = (v: unknown, fallback: HardwareTerminalKeyAction): HardwareTerminalKeyAction => {
    if (typeof v === 'string' && TERMINAL_KEY_ACTION_OPTIONS.some((o) => o.value === v)) {
      return v as HardwareTerminalKeyAction;
    }
    return fallback;
  };
  const dur = Number(state?.tempDurationSec);
  const rawIdle1 = typeof state?.customLine1 === 'string' ? state.customLine1.slice(0, 32) : '';
  const rawIdle2 = typeof state?.customLine2 === 'string' ? state.customLine2.slice(0, 32) : '';
  const rawSt = state?.statusTexts || {};
  const readLine = (key: TerminalTextStatusKey, field: 'line1' | 'line2', fallback: string = '') => {
    const entry = rawSt[key];
    if (entry && typeof entry[field] === 'string') {
      return String(entry[field]).slice(0, 32);
    }
    return fallback;
  };
  const idle1 = readLine('idle', 'line1', rawIdle1) || rawIdle1;
  const idle2 = readLine('idle', 'line2', rawIdle2) || rawIdle2;

  return {
    hwType: state?.hwType === 'v2_esp32_cyd' ? 'v2_esp32_cyd' : 'v1_picow',
    themeColor: typeof state?.themeColor === 'string' && state.themeColor.trim() ? state.themeColor.trim().slice(0, 24) : 'cyan',
    otaTargetVersion: typeof state?.otaTargetVersion === 'string' ? state.otaTargetVersion.trim().slice(0, 32) : '',
    customLine1: idle1,
    customLine2: idle2,
    tempLine1: typeof state?.tempLine1 === 'string' ? state.tempLine1.slice(0, 32) : '',
    tempLine2: typeof state?.tempLine2 === 'string' ? state.tempLine2.slice(0, 32) : '',
    tempDurationSec: Number.isFinite(dur) ? Math.max(0, Math.min(86400, Math.floor(dur))) : 0,
    tempMsgId: typeof state?.tempMsgId === 'string' ? state.tempMsgId.slice(0, 64) : '',
    nfcEnabled: state?.nfcEnabled !== false,
    keypadEnabled: state?.keypadEnabled !== false,
    backlightEnabled: state?.backlightEnabled !== false,
    screenEnabled: state?.screenEnabled !== false,
    displayTextEnabled: state?.displayTextEnabled !== false,
    keyActionA: validKey(state?.keyActionA, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionA),
    keyActionB: validKey(state?.keyActionB, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionB),
    keyActionC: validKey(state?.keyActionC, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionC),
    keyActionD: validKey(state?.keyActionD, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionD),
    keyActionStar: validKey(state?.keyActionStar, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionStar),
    keyActionHash: validKey(state?.keyActionHash, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionHash),
    statusKeyActions: {
      scan: {
        A: validKey(state?.statusKeyActions?.scan?.A, DEFAULT_STATUS_KEY_ACTIONS.scan.A),
        B: validKey(state?.statusKeyActions?.scan?.B, DEFAULT_STATUS_KEY_ACTIONS.scan.B),
        C: validKey(state?.statusKeyActions?.scan?.C, DEFAULT_STATUS_KEY_ACTIONS.scan.C),
        D: validKey(state?.statusKeyActions?.scan?.D, DEFAULT_STATUS_KEY_ACTIONS.scan.D),
      },
      pin: {
        A: validKey(state?.statusKeyActions?.pin?.A, DEFAULT_STATUS_KEY_ACTIONS.pin.A),
        B: validKey(state?.statusKeyActions?.pin?.B, DEFAULT_STATUS_KEY_ACTIONS.pin.B),
        C: validKey(state?.statusKeyActions?.pin?.C, DEFAULT_STATUS_KEY_ACTIONS.pin.C),
        D: validKey(state?.statusKeyActions?.pin?.D, DEFAULT_STATUS_KEY_ACTIONS.pin.D),
      },
    },
    statusTexts: {
      idle: { line1: idle1, line2: idle2 },
      payCard: { line1: readLine('payCard', 'line1'), line2: readLine('payCard', 'line2') },
      payPin: { line1: readLine('payPin', 'line1'), line2: readLine('payPin', 'line2') },
      link: { line1: readLine('link', 'line1'), line2: readLine('link', 'line2') },
      check: { line1: readLine('check', 'line1'), line2: readLine('check', 'line2') },
      approved: { line1: readLine('approved', 'line1'), line2: readLine('approved', 'line2') },
      declined: { line1: readLine('declined', 'line1'), line2: readLine('declined', 'line2') },
    },
  };
}

export type HardwareTerminalConnectionKind = 'missing' | 'online' | 'offline_stale' | 'no_heartbeat';

export interface HardwareTerminalConnectionStatus {
  statusKind: HardwareTerminalConnectionKind;
  online: boolean;
  hasHeartbeat: boolean;
  ageMs: number | null;
  lastSeenLabel: string;
  fw: string;
  ip: string;
  nfcReady: boolean | null;
  headline: string;
  detail: string;
}

export function formatRelativeDutchTime(msAgo: number): string {
  const sec = Math.max(0, Math.floor(msAgo / 1000));
  if (sec < 5) return 'zojuist';
  if (sec < 60) return `${sec} sec geleden`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min geleden`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs} uur geleden`;
  const days = Math.floor(hrs / 24);
  return `${days} dgn geleden`;
}

export function getHardwareTerminalConnectionStatus(
  state?: HardwareTerminalState | null,
  nowMs: number = Date.now()
): HardwareTerminalConnectionStatus {
  if (!state) {
    return {
      statusKind: 'missing',
      online: false,
      hasHeartbeat: false,
      ageMs: null,
      lastSeenLabel: 'Nooit',
      fw: '',
      ip: '',
      nfcReady: null,
      headline: 'Niet gevonden in Cloud',
      detail: 'Controleer stroom, wifi en Terminal-ID op de Pico W.',
    };
  }

  const fw = typeof state.picoFw === 'string' ? state.picoFw.trim() : '';
  const ip = typeof state.picoIp === 'string' ? state.picoIp.trim() : '';
  const nfcReady = typeof state.picoNfcReady === 'boolean' ? state.picoNfcReady : null;
  const rawLastSeen = typeof state.picoLastSeen === 'string' ? state.picoLastSeen.trim() : '';
  const parsedLastSeen = rawLastSeen ? Date.parse(rawLastSeen) : NaN;

  if (!rawLastSeen || !Number.isFinite(parsedLastSeen)) {
    return {
      statusKind: 'no_heartbeat',
      online: false,
      hasHeartbeat: false,
      ageMs: null,
      lastSeenLabel: 'Geen hartslag',
      fw,
      ip,
      nfcReady,
      headline: 'Geen live hartslag',
      detail: 'Apparaat staat mogelijk uit of draait nog firmware voor v3.6.',
    };
  }

  const ageMs = Math.max(0, nowMs - parsedLastSeen);
  const rel = formatRelativeDutchTime(ageMs);

  if (ageMs <= HARDWARE_TERMINAL_HEARTBEAT_STALE_MS) {
    return {
      statusKind: 'online',
      online: true,
      hasHeartbeat: true,
      ageMs,
      lastSeenLabel: rel,
      fw,
      ip,
      nfcReady,
      headline: 'Online · Stroom & WiFi actief',
      detail: `Hartslag ${rel}${fw ? ` · ${fw}` : ''}${ip ? ` · ${ip}` : ''}`,
    };
  }

  return {
    statusKind: 'offline_stale',
    online: false,
    hasHeartbeat: true,
    ageMs,
    lastSeenLabel: rel,
    fw,
    ip,
    nfcReady,
    headline: 'Offline · Geen stroom of WiFi',
    detail: `Laatst online ${rel}. Controleer voeding of wifi.`,
  };
}

export interface HardwareTerminalProfile {
  id: string;
  label: string;
}

export const HARDWARE_TERMINAL_COLLECTION = 'hardware_terminals';
export const HARDWARE_TERMINAL_DOC_ID = '';

export const DEFAULT_HARDWARE_TERMINALS: HardwareTerminalProfile[] = [];

const TERMINALS_LIST_STORAGE_KEY = 'wd_hardware_terminals_list';
const ACTIVE_TERMINAL_STORAGE_KEY = 'wd_active_hardware_terminal';
export const HARDWARE_TERMINAL_EVENT = 'wd_hardware_terminal_changed';

export function normalizeHardwareTerminalId(raw?: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

export function getConfiguredHardwareTerminals(): HardwareTerminalProfile[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(TERMINALS_LIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const merged = new Map<string, HardwareTerminalProfile>();
    for (const item of parsed) {
      if (item && typeof item.id === 'string') {
        const normId = normalizeHardwareTerminalId(item.id);
        if (!normId) continue;
        merged.set(normId, {
          id: normId,
          label: String(item.label || normId).trim() || normId
        });
      }
    }
    return Array.from(merged.values());
  } catch {
    return [];
  }
}

export function saveCustomHardwareTerminal(id: string, label?: string): HardwareTerminalProfile[] {
  const normId = normalizeHardwareTerminalId(id);
  const existing = getConfiguredHardwareTerminals();
  if (!normId) return existing;
  const cleanLabel = (label || '').trim() || normId;
  const filtered = existing.filter(t => t.id !== normId);
  const next: HardwareTerminalProfile[] = [
    ...filtered,
    {
      id: normId,
      label: cleanLabel
    }
  ];
  try {
    localStorage.setItem(TERMINALS_LIST_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(HARDWARE_TERMINAL_EVENT));
  } catch {}
  return next;
}

export function removeCustomHardwareTerminal(id: string): HardwareTerminalProfile[] {
  const normId = normalizeHardwareTerminalId(id);
  const existing = getConfiguredHardwareTerminals().filter(t => t.id !== normId);
  try {
    localStorage.setItem(TERMINALS_LIST_STORAGE_KEY, JSON.stringify(existing));
    if (getActiveHardwareTerminalId() === normId || !existing.some(t => t.id === getActiveHardwareTerminalId())) {
      setActiveHardwareTerminalId(existing[0]?.id || '');
    } else {
      window.dispatchEvent(new Event(HARDWARE_TERMINAL_EVENT));
    }
  } catch {}
  return existing;
}

export function getActiveHardwareTerminalId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const configured = getConfiguredHardwareTerminals();
    if (configured.length === 0) return '';
    const stored = normalizeHardwareTerminalId(localStorage.getItem(ACTIVE_TERMINAL_STORAGE_KEY) || '');
    if (stored && configured.some(t => t.id === stored)) {
      return stored;
    }
    return configured[0].id;
  } catch {
    return '';
  }
}

export function setActiveHardwareTerminalId(id: string): string {
  const normId = normalizeHardwareTerminalId(id);
  try {
    if (normId) {
      localStorage.setItem(ACTIVE_TERMINAL_STORAGE_KEY, normId);
    } else {
      localStorage.removeItem(ACTIVE_TERMINAL_STORAGE_KEY);
    }
    window.dispatchEvent(new Event(HARDWARE_TERMINAL_EVENT));
  } catch {}
  return normId;
}

const TERMINAL_BUSY_STATUSES: HardwareTerminalStatus[] = ['PAY', 'SUBMITTED', 'LINK', 'CARD_SCANNED', 'CHECK_CARD'];
const TERMINAL_LOCK_TIMEOUT_MS = 45000;
const TERMINAL_SUBMIT_STALE_MS = 25000;
const TERMINAL_RESULT_HOLD_MS = 1200;
const picoNonIsoFirstSeenAt = new Map<string, number>();

export function toPicoShortReason(message?: string): string {
  const raw = String(message || '').trim();
  const low = raw.toLowerCase();
  if (!raw) return 'Geweigerd!';
  if (low.includes('onbekend') || low.includes('niet gekoppeld') || low.includes('niet gevonden')) {
    return 'Pas onbekend!';
  }
  if (low.includes('pincode') || low.includes('wachtwoord')) {
    return 'Foute pincode!';
  }
  if (low.includes('saldo')) {
    return 'Te weinig saldo';
  }
  if (low.includes('geblokkeerd')) {
    return 'Pas geblokkeerd';
  }
  if (low.includes('systeemfout') || low.includes('time-out')) {
    return 'Systeemfout';
  }
  return raw.slice(0, 16);
}

export function getTerminalTabSessionId(): string {
  if (typeof window === 'undefined') return `srv_${Date.now()}`;
  try {
    const key = 'wp_terminal_tab_session_id';
    let id = sessionStorage.getItem(key);
    if (!id) {
      id = `tab_${Math.random().toString(36).slice(2, 8)}_${Date.now().toString(36).slice(-4)}`;
      sessionStorage.setItem(key, id);
    }
    return id;
  } catch {
    return `tab_${Math.random().toString(36).slice(2, 8)}`;
  }
}

const activeInTabClaimTokens = new Set<string>();

export function registerInTabClaimToken(token?: string): void {
  const clean = String(token || '').trim();
  if (clean) activeInTabClaimTokens.add(clean);
}

export function unregisterInTabClaimToken(token?: string): void {
  const clean = String(token || '').trim();
  if (clean) activeInTabClaimTokens.delete(clean);
}

export function extractTerminalLockOwner(reason?: string): string | null {
  if (!reason || !reason.startsWith('LOCK:')) return null;
  return reason.slice(5).trim() || null;
}

export function isHardwareTerminalBusy(
  state: HardwareTerminalState | null | undefined,
  myClaimToken?: string
): { busy: boolean; reason?: string } {
  if (!state || state.status === 'IDLE') return { busy: false };

  // Als het apparaat aantoonbaar offline is (> 45s geen hartslag), is een oude actieve status niet meer live bezet
  const conn = getHardwareTerminalConnectionStatus(state);
  if (conn.statusKind === 'offline_stale') {
    return { busy: false };
  }

  const owner = extractTerminalLockOwner(state.reason);
  if (myClaimToken && owner && owner === myClaimToken) {
    return { busy: false };
  }

  // Als de lock uit ditzelfde tabblad komt, maar hier niet meer actief geregistreerd staat
  // (bijv. verouderde lock na snelle UI-wissel), mag ditzelfde tabblad zichzelf niet blokkeren.
  const currentTabPrefix = `${getTerminalTabSessionId()}_`;
  const isWaitingActiveAction =
    state.status === 'SUBMITTED' ||
    state.status === 'CARD_SCANNED' ||
    state.status === 'CHECK_CARD';
  if (
    owner &&
    owner.startsWith(currentTabPrefix) &&
    !activeInTabClaimTokens.has(owner) &&
    !isWaitingActiveAction
  ) {
    return { busy: false };
  }

  const parsedTs = Date.parse(state.updatedAt || '');
  const hasIsoAge = Number.isFinite(parsedTs);
  let ageMs = hasIsoAge ? Math.max(0, Date.now() - parsedTs) : 0;

  if (!hasIsoAge) {
    const sig = `${state.status}|${state.updatedAt || ''}|${state.scannedUid || ''}|${state.reason || ''}`;
    let firstSeen = picoNonIsoFirstSeenAt.get(sig);
    if (firstSeen === undefined) {
      if (picoNonIsoFirstSeenAt.size > 50) {
        picoNonIsoFirstSeenAt.clear();
      }
      firstSeen = Date.now();
      picoNonIsoFirstSeenAt.set(sig, firstSeen);
    }
    ageMs = Math.max(0, Date.now() - firstSeen);
  }

  if (TERMINAL_BUSY_STATUSES.includes(state.status)) {
    const isPicoWaitResult =
      state.status === 'SUBMITTED' ||
      state.status === 'CARD_SCANNED' ||
      state.status === 'CHECK_CARD';
    const maxTimeout = isPicoWaitResult ? TERMINAL_SUBMIT_STALE_MS : TERMINAL_LOCK_TIMEOUT_MS;

    // Als een sessie te lang stilstaat (bijv. tabblad gesloten of Pico timeout gemist), mag hij overgenomen worden
    if (ageMs > maxTimeout) {
      return { busy: false };
    }
    const orderInfo = state.orderNo ? ` (Bon #${state.orderNo})` : '';
    const actionLabel =
      state.status === 'CHECK_CARD'
        ? 'een snelle saldo/WerkCoins pascheck'
        : state.status === 'LINK' || state.status === 'CARD_SCANNED'
        ? 'een NFC-pas scan/koppeling'
        : `een betaling${orderInfo}`;
    return {
      busy: true,
      reason: `Dit pinapparaat is momenteel bezig met ${actionLabel}. Rond die eerst af of wacht even.`
    };
  }

  if (
    (state.status === 'APPROVED' || state.status === 'DECLINED' || state.status === 'CHECK_RESULT') &&
    ageMs < TERMINAL_RESULT_HOLD_MS
  ) {
    return {
      busy: true,
      reason: 'Het pinapparaat rondt nog heel even de vorige transactie op het scherm af...'
    };
  }

  return { busy: false };
}

export interface HardwareTerminalProbeResult {
  terminalId: string;
  configured: boolean;
  reachable: boolean;
  exists: boolean;
  busy: boolean;
  busyReason?: string;
  state: HardwareTerminalState | null;
  errorMessage?: string;
  connection?: HardwareTerminalConnectionStatus;
}

export async function probeHardwareTerminal(
  terminalId: string = getActiveHardwareTerminalId(),
  myClaimToken?: string
): Promise<HardwareTerminalProbeResult> {
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) {
    return {
      terminalId: '',
      configured: false,
      reachable: true,
      exists: false,
      busy: false,
      state: null,
      errorMessage: 'Nog geen pinapparaat ingesteld. Voeg eerst zelf een Terminal-ID toe.'
    };
  }

  try {
    const snap = await getDocFromServer(doc(db, HARDWARE_TERMINAL_COLLECTION, safeId));
    if (!snap.exists()) {
      return {
        terminalId: safeId,
        configured: true,
        reachable: true,
        exists: false,
        busy: false,
        state: null,
        connection: getHardwareTerminalConnectionStatus(null),
        errorMessage: `Pinapparaat "${safeId}" niet gevonden in Firebase Cloud. Controleer of het apparaat aan staat, wifi heeft en dezelfde Terminal-ID gebruikt.`
      };
    }

    const state = snap.data() as HardwareTerminalState;
    const busyCheck = isHardwareTerminalBusy(state, myClaimToken);
    const connection = getHardwareTerminalConnectionStatus(state);
    return {
      terminalId: safeId,
      configured: true,
      reachable: true,
      exists: true,
      busy: busyCheck.busy,
      busyReason: busyCheck.reason,
      state,
      connection,
    };
  } catch {
    return {
      terminalId: safeId,
      configured: true,
      reachable: false,
      exists: false,
      busy: false,
      state: null,
      errorMessage: 'Kan Firebase Cloud niet bereiken om het pinapparaat te controleren.'
    };
  }
}

async function testConnection() {
  try {
    const testId = getActiveHardwareTerminalId();
    if (!testId) {
      await getDocFromServer(doc(db, 'app_data', 'pos_state'));
      return;
    }
    await getDocFromServer(doc(db, HARDWARE_TERMINAL_COLLECTION, testId));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export async function setHardwareTerminalState(
  payload: HardwareTerminalState,
  terminalId: string = getActiveHardwareTerminalId()
): Promise<void> {
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) return;
  const path = `${HARDWARE_TERMINAL_COLLECTION}/${safeId}`;
  try {
    await setDoc(
      doc(db, HARDWARE_TERMINAL_COLLECTION, safeId),
      {
        ...sanitizeForFirestore(payload),
        updatedAt: payload.updatedAt || new Date().toISOString(),
      },
      { merge: true }
    );
    syncTerminalRelayWithServer(safeId, {
      ...payload,
      updatedAt: payload.updatedAt || new Date().toISOString(),
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function claimHardwareTerminalPayMode(
  amount: number,
  orderNo: number,
  claimToken: string,
  usernameLabel?: string,
  terminalId: string = getActiveHardwareTerminalId(),
  options?: { requireExisting?: boolean; allowOffline?: boolean }
): Promise<{ acquired: boolean; busyMessage?: string; notFound?: boolean; offline?: boolean }> {
  const numAmount = Number(amount);
  const numOrderNo = Number(orderNo);
  const safeAmount = Number.isFinite(numAmount) ? Math.max(0, Math.min(100000, Math.round(numAmount * 100) / 100)) : 0;
  const safeOrderNo = Number.isFinite(numOrderNo) ? Math.max(0, Math.min(99999999, Math.floor(numOrderNo))) : 0;
  const safeToken = claimToken.trim().slice(0, 110);
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) {
    return {
      acquired: false,
      busyMessage: 'Nog geen pinapparaat ingesteld. Voeg eerst zelf een pinapparaat toe.'
    };
  }
  const docRef = doc(db, HARDWARE_TERMINAL_COLLECTION, safeId);
  const path = `${HARDWARE_TERMINAL_COLLECTION}/${safeId}`;

  const tryClaimOnce = async () =>
    fsRunTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (options?.requireExisting && !snap.exists()) {
        return {
          acquired: false,
          notFound: true,
          offline: false,
          busyMessage: `Pinapparaat "${safeId}" niet gevonden in Firebase Cloud. Controleer of het apparaat aan staat en dezelfde Terminal-ID gebruikt.`,
          isResultHold: false
        };
      }

      const current = snap.exists() ? (snap.data() as HardwareTerminalState) : null;
      if (current && !options?.allowOffline) {
        const conn = getHardwareTerminalConnectionStatus(current);
        if (conn.statusKind === 'offline_stale') {
          return {
            acquired: false,
            notFound: false,
            offline: true,
            busyMessage: `Pinapparaat "${safeId}" is offline (geen stroom of WiFi · laatst actief ${conn.lastSeenLabel}). Zet het apparaat aan voordat je afrekent.`,
            isResultHold: false
          };
        }
      }

      const busyCheck = isHardwareTerminalBusy(current, safeToken);
      if (busyCheck.busy) {
        return {
          acquired: false,
          notFound: false,
          offline: false,
          busyMessage: busyCheck.reason,
          isResultHold: current?.status === 'APPROVED' || current?.status === 'DECLINED' || current?.status === 'CHECK_RESULT'
        };
      }

      tx.set(
        docRef,
        sanitizeForFirestore({
          status: 'PAY' as HardwareTerminalStatus,
          username: (usernameLabel || '').trim().slice(0, 100),
          amount: safeAmount,
          orderNo: safeOrderNo,
          scannedUid: '',
          enteredPin: '',
          reason: `LOCK:${safeToken}`.slice(0, 128),
          updatedAt: new Date().toISOString(),
        }),
        { merge: true }
      );
      return { acquired: true, notFound: false, offline: false, isResultHold: false };
    }, path);

  let attempt = await tryClaimOnce();
  // Als de vorige transactie nog heel even "Betaald!" op het LCD toont, wacht kort en probeer 1x opnieuw
  if (!attempt.acquired && attempt.isResultHold) {
    await new Promise((r) => setTimeout(r, 1600));
    attempt = await tryClaimOnce();
  }

  if (attempt.acquired) {
    registerInTabClaimToken(safeToken);
    syncTerminalRelayWithServer(safeId, {
      status: 'PAY',
      username: (usernameLabel || '').trim().slice(0, 100),
      amount: safeAmount,
      orderNo: safeOrderNo,
      scannedUid: '',
      enteredPin: '',
      reason: `LOCK:${safeToken}`.slice(0, 128),
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  }

  return {
    acquired: attempt.acquired,
    busyMessage: attempt.busyMessage,
    notFound: attempt.notFound,
    offline: attempt.offline,
  };
}

export async function claimHardwareTerminalLinkMode(
  username: string,
  claimToken: string,
  terminalId: string = getActiveHardwareTerminalId(),
  options?: { requireExisting?: boolean; allowOffline?: boolean }
): Promise<{ acquired: boolean; busyMessage?: string; notFound?: boolean; offline?: boolean }> {
  const safeToken = claimToken.trim().slice(0, 110);
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) {
    return {
      acquired: false,
      busyMessage: 'Nog geen pinapparaat ingesteld. Voeg eerst zelf een pinapparaat toe.'
    };
  }
  const docRef = doc(db, HARDWARE_TERMINAL_COLLECTION, safeId);
  const path = `${HARDWARE_TERMINAL_COLLECTION}/${safeId}`;

  const tryClaimOnce = async () =>
    fsRunTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (options?.requireExisting && !snap.exists()) {
        return {
          acquired: false,
          notFound: true,
          offline: false,
          busyMessage: `Pinapparaat "${safeId}" niet gevonden in Firebase Cloud. Controleer of het apparaat aan staat en dezelfde Terminal-ID gebruikt.`,
          isResultHold: false
        };
      }

      const current = snap.exists() ? (snap.data() as HardwareTerminalState) : null;
      if (current && !options?.allowOffline) {
        const conn = getHardwareTerminalConnectionStatus(current);
        if (conn.statusKind === 'offline_stale') {
          return {
            acquired: false,
            notFound: false,
            offline: true,
            busyMessage: `Pinapparaat "${safeId}" is offline (geen stroom of WiFi · laatst actief ${conn.lastSeenLabel}). Zet het apparaat eerst aan.`,
            isResultHold: false
          };
        }
      }

      const busyCheck = isHardwareTerminalBusy(current, safeToken);
      if (busyCheck.busy) {
        return {
          acquired: false,
          notFound: false,
          offline: false,
          busyMessage: busyCheck.reason,
          isResultHold: current?.status === 'APPROVED' || current?.status === 'DECLINED' || current?.status === 'CHECK_RESULT'
        };
      }

      tx.set(
        docRef,
        sanitizeForFirestore({
          status: 'LINK' as HardwareTerminalStatus,
          username: username.trim().slice(0, 100),
          amount: 0,
          orderNo: 0,
          scannedUid: '',
          enteredPin: '',
          reason: `LOCK:${safeToken}`.slice(0, 128),
          updatedAt: new Date().toISOString(),
        }),
        { merge: true }
      );
      return { acquired: true, notFound: false, offline: false, isResultHold: false };
    }, path);

  let attempt = await tryClaimOnce();
  if (!attempt.acquired && attempt.isResultHold) {
    await new Promise((r) => setTimeout(r, 1600));
    attempt = await tryClaimOnce();
  }

  if (attempt.acquired) {
    registerInTabClaimToken(safeToken);
    syncTerminalRelayWithServer(safeId, {
      status: 'LINK',
      username: username.trim().slice(0, 100),
      amount: 0,
      orderNo: 0,
      scannedUid: '',
      enteredPin: '',
      reason: `LOCK:${safeToken}`.slice(0, 128),
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  }

  return {
    acquired: attempt.acquired,
    busyMessage: attempt.busyMessage,
    notFound: attempt.notFound,
    offline: attempt.offline,
  };
}

export async function releaseHardwareTerminalIfOwned(
  claimToken: string,
  terminalId: string = getActiveHardwareTerminalId()
): Promise<void> {
  const safeToken = claimToken.trim().slice(0, 110);
  unregisterInTabClaimToken(safeToken);
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) return;
  const docRef = doc(db, HARDWARE_TERMINAL_COLLECTION, safeId);
  const path = `${HARDWARE_TERMINAL_COLLECTION}/${safeId}`;

  const released = await fsRunTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists()) return false;
    const current = snap.data() as HardwareTerminalState;
    const owner = extractTerminalLockOwner(current.reason);
    // Reset alleen naar IDLE als deze sessie de lock nog bezit
    if (
      owner === safeToken &&
      current.status !== 'APPROVED' &&
      current.status !== 'DECLINED' &&
      current.status !== 'CHECK_RESULT'
    ) {
      tx.set(
        docRef,
        sanitizeForFirestore({
          status: 'IDLE' as HardwareTerminalStatus,
          username: '',
          amount: 0,
          orderNo: 0,
          scannedUid: '',
          enteredPin: '',
          reason: '',
          updatedAt: new Date().toISOString(),
        }),
        { merge: true }
      );
      return true;
    }
    return false;
  }, path);
  if (released) {
    syncTerminalRelayWithServer(safeId, {
      status: 'IDLE',
      username: '',
      amount: 0,
      orderNo: 0,
      scannedUid: '',
      enteredPin: '',
      reason: '',
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  }
}

export async function saveHardwareTerminalConfig(
  terminalId: string,
  partial: Partial<HardwareTerminalConfig>
): Promise<void> {
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) return;
  const docRef = doc(db, HARDWARE_TERMINAL_COLLECTION, safeId);
  const path = `${HARDWARE_TERMINAL_COLLECTION}/${safeId}`;

  const cleanPayload: Record<string, unknown> = {};
  if (partial.hwType !== undefined) cleanPayload.hwType = partial.hwType === 'v2_esp32_cyd' ? 'v2_esp32_cyd' : 'v1_picow';
  if (partial.themeColor !== undefined) cleanPayload.themeColor = String(partial.themeColor).slice(0, 24);
  if (partial.otaTargetVersion !== undefined) cleanPayload.otaTargetVersion = String(partial.otaTargetVersion).slice(0, 32);
  if (partial.pairingTokenHash !== undefined) cleanPayload.pairingTokenHash = String(partial.pairingTokenHash).slice(0, 128);
  if (partial.customLine1 !== undefined) cleanPayload.customLine1 = String(partial.customLine1).slice(0, 32);
  if (partial.customLine2 !== undefined) cleanPayload.customLine2 = String(partial.customLine2).slice(0, 32);
  if (partial.tempLine1 !== undefined) cleanPayload.tempLine1 = String(partial.tempLine1).slice(0, 32);
  if (partial.tempLine2 !== undefined) cleanPayload.tempLine2 = String(partial.tempLine2).slice(0, 32);
  if (partial.tempDurationSec !== undefined) {
    const num = Number(partial.tempDurationSec);
    cleanPayload.tempDurationSec = Number.isFinite(num) ? Math.max(0, Math.min(86400, Math.floor(num))) : 0;
  }
  if (partial.tempMsgId !== undefined) cleanPayload.tempMsgId = String(partial.tempMsgId).slice(0, 64);
  if (partial.nfcEnabled !== undefined) cleanPayload.nfcEnabled = Boolean(partial.nfcEnabled);
  if (partial.keypadEnabled !== undefined) cleanPayload.keypadEnabled = Boolean(partial.keypadEnabled);
  if (partial.backlightEnabled !== undefined) cleanPayload.backlightEnabled = Boolean(partial.backlightEnabled);
  if (partial.screenEnabled !== undefined) cleanPayload.screenEnabled = Boolean(partial.screenEnabled);
  if (partial.displayTextEnabled !== undefined) cleanPayload.displayTextEnabled = Boolean(partial.displayTextEnabled);

  const validActionOrDefault = (val: unknown, fallback: HardwareTerminalKeyAction): HardwareTerminalKeyAction => {
    if (typeof val === 'string' && TERMINAL_KEY_ACTION_OPTIONS.some((o) => o.value === val)) {
      return val as HardwareTerminalKeyAction;
    }
    return fallback;
  };
  if (partial.keyActionA !== undefined) cleanPayload.keyActionA = validActionOrDefault(partial.keyActionA, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionA);
  if (partial.keyActionB !== undefined) cleanPayload.keyActionB = validActionOrDefault(partial.keyActionB, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionB);
  if (partial.keyActionC !== undefined) cleanPayload.keyActionC = validActionOrDefault(partial.keyActionC, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionC);
  if (partial.keyActionD !== undefined) cleanPayload.keyActionD = validActionOrDefault(partial.keyActionD, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionD);
  if (partial.keyActionStar !== undefined) cleanPayload.keyActionStar = validActionOrDefault(partial.keyActionStar, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionStar);
  if (partial.keyActionHash !== undefined) cleanPayload.keyActionHash = validActionOrDefault(partial.keyActionHash, DEFAULT_TERMINAL_KEY_ACTIONS.keyActionHash);

  if (Object.keys(cleanPayload).length === 0 && !partial.statusKeyActions && !partial.statusTexts) return;

  const syncedPayload = await fsRunTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    const existing = snap.exists() ? (snap.data() as HardwareTerminalState) : null;
    const prevEff = getHardwareTerminalEffectiveConfig(existing);

    const txPayload: Record<string, unknown> = {
      ...cleanPayload,
      updatedAt: new Date().toISOString(),
    };

    if (partial.statusKeyActions) {
      txPayload.statusKeyActions = {
        scan: {
          A: validActionOrDefault(partial.statusKeyActions.scan?.A, prevEff.statusKeyActions.scan.A),
          B: validActionOrDefault(partial.statusKeyActions.scan?.B, prevEff.statusKeyActions.scan.B),
          C: validActionOrDefault(partial.statusKeyActions.scan?.C, prevEff.statusKeyActions.scan.C),
          D: validActionOrDefault(partial.statusKeyActions.scan?.D, prevEff.statusKeyActions.scan.D),
        },
        pin: {
          A: validActionOrDefault(partial.statusKeyActions.pin?.A, prevEff.statusKeyActions.pin.A),
          B: validActionOrDefault(partial.statusKeyActions.pin?.B, prevEff.statusKeyActions.pin.B),
          C: validActionOrDefault(partial.statusKeyActions.pin?.C, prevEff.statusKeyActions.pin.C),
          D: validActionOrDefault(partial.statusKeyActions.pin?.D, prevEff.statusKeyActions.pin.D),
        },
      };
    }

    if (partial.statusTexts) {
      const mergedTexts = { ...prevEff.statusTexts };
      for (const opt of TERMINAL_TEXT_STATUS_OPTIONS) {
        const incomingEntry = partial.statusTexts[opt.key];
        if (incomingEntry) {
          mergedTexts[opt.key] = {
            line1: String(incomingEntry.line1 ?? prevEff.statusTexts[opt.key].line1).slice(0, 32),
            line2: String(incomingEntry.line2 ?? prevEff.statusTexts[opt.key].line2).slice(0, 32),
          };
        }
      }
      if (partial.statusTexts.idle) {
        txPayload.customLine1 = mergedTexts.idle.line1;
        txPayload.customLine2 = mergedTexts.idle.line2;
      }
      txPayload.statusTexts = mergedTexts;
    } else if (partial.customLine1 !== undefined || partial.customLine2 !== undefined) {
      txPayload.statusTexts = {
        ...prevEff.statusTexts,
        idle: {
          line1: partial.customLine1 !== undefined ? String(partial.customLine1).slice(0, 32) : prevEff.statusTexts.idle.line1,
          line2: partial.customLine2 !== undefined ? String(partial.customLine2).slice(0, 32) : prevEff.statusTexts.idle.line2,
        },
      };
    }

    if (!snap.exists()) {
      tx.set(docRef, sanitizeForFirestore({
        status: 'IDLE' as HardwareTerminalStatus,
        ...txPayload,
      }));
    } else {
      tx.set(docRef, sanitizeForFirestore(txPayload), { merge: true });
    }
    return txPayload;
  }, path);
  syncTerminalRelayWithServer(safeId, syncedPayload).catch(() => {});
}

export async function triggerHardwareTerminalBell(
  terminalId: string = getActiveHardwareTerminalId()
): Promise<string> {
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) return '';
  const docRef = doc(db, HARDWARE_TERMINAL_COLLECTION, safeId);
  const path = `${HARDWARE_TERMINAL_COLLECTION}/${safeId}`;
  const bellId = `bell_${Date.now()}`;
  const nowIso = new Date().toISOString();

  await fsRunTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    const payload = sanitizeForFirestore({
      bellActive: true,
      bellId,
      bellAt: nowIso,
      updatedAt: nowIso,
    });
    if (!snap.exists()) {
      tx.set(docRef, { status: 'IDLE' as HardwareTerminalStatus, ...payload });
    } else {
      tx.set(docRef, payload, { merge: true });
    }
  }, path);
  syncTerminalRelayWithServer(safeId, {
    bellActive: true,
    bellId,
    bellAt: nowIso,
    updatedAt: nowIso,
  }).catch(() => {});
  return bellId;
}

export async function replyToHardwareTerminalBell(
  terminalId: string,
  line1: string,
  line2: string = '',
  durationSec: number = 8
): Promise<string> {
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) return '';
  const docRef = doc(db, HARDWARE_TERMINAL_COLLECTION, safeId);
  const path = `${HARDWARE_TERMINAL_COLLECTION}/${safeId}`;
  const replyId = `br_${Date.now()}`;
  const cleanDur = Number.isFinite(Number(durationSec))
    ? Math.max(0, Math.min(86400, Math.floor(Number(durationSec))))
    : 8;
  const nowIso = new Date().toISOString();

  await fsRunTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    const payload = sanitizeForFirestore({
      bellActive: false,
      bellReplyId: replyId,
      bellReplyLine1: String(line1 || '').slice(0, 32),
      bellReplyLine2: String(line2 || '').slice(0, 32),
      bellReplyDurationSec: cleanDur,
      updatedAt: nowIso,
    });
    if (!snap.exists()) {
      tx.set(docRef, { status: 'IDLE' as HardwareTerminalStatus, ...payload });
    } else {
      tx.set(docRef, payload, { merge: true });
    }
  }, path);
  syncTerminalRelayWithServer(safeId, {
    bellActive: false,
    bellReplyId: replyId,
    bellReplyLine1: String(line1 || '').slice(0, 32),
    bellReplyLine2: String(line2 || '').slice(0, 32),
    bellReplyDurationSec: cleanDur,
    updatedAt: nowIso,
  }).catch(() => {});
  return replyId;
}

export async function dismissHardwareTerminalBell(terminalId: string): Promise<void> {
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) return;
  const docRef = doc(db, HARDWARE_TERMINAL_COLLECTION, safeId);
  const path = `${HARDWARE_TERMINAL_COLLECTION}/${safeId}`;
  await fsRunTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists()) return;
    tx.set(
      docRef,
      sanitizeForFirestore({
        bellActive: false,
        updatedAt: new Date().toISOString(),
      }),
      { merge: true }
    );
  }, path);
  syncTerminalRelayWithServer(safeId, {
    bellActive: false,
    updatedAt: new Date().toISOString(),
  }).catch(() => {});
}

export async function sendTemporaryTerminalMessage(
  terminalId: string,
  line1: string,
  line2: string = '',
  durationSec: number = 30
): Promise<string> {
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) return '';
  const msgId = `tm_${Date.now()}`;
  const cleanDur = Number.isFinite(Number(durationSec)) ? Math.max(0, Math.min(86400, Math.floor(Number(durationSec)))) : 30;
  await saveHardwareTerminalConfig(safeId, {
    tempLine1: String(line1 || '').slice(0, 32),
    tempLine2: String(line2 || '').slice(0, 32),
    tempDurationSec: cleanDur,
    tempMsgId: msgId,
  });
  return msgId;
}

export async function clearTemporaryTerminalMessage(terminalId: string): Promise<void> {
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) return;
  await saveHardwareTerminalConfig(safeId, {
    tempLine1: '',
    tempLine2: '',
    tempDurationSec: 0,
    tempMsgId: '',
  });
}

export async function setHardwareTerminalLinkMode(
  username: string,
  terminalId: string = getActiveHardwareTerminalId()
): Promise<void> {
  const res = await claimHardwareTerminalLinkMode(username, getTerminalTabSessionId(), terminalId);
  if (!res.acquired) {
    throw new Error(res.busyMessage || 'Pinapparaat is momenteel bezet.');
  }
}

export async function setHardwareTerminalPayMode(
  amount: number,
  orderNo: number,
  terminalId: string = getActiveHardwareTerminalId()
): Promise<void> {
  const res = await claimHardwareTerminalPayMode(amount, orderNo, getTerminalTabSessionId(), undefined, terminalId);
  if (!res.acquired) {
    throw new Error(res.busyMessage || 'Pinapparaat is momenteel bezig met een andere betaling.');
  }
}

export async function setHardwareTerminalLinked(
  username: string,
  scannedUid: string,
  terminalId: string = getActiveHardwareTerminalId()
): Promise<void> {
  await setHardwareTerminalState(
    {
      status: 'LINKED',
      username: username.trim().slice(0, 100),
      scannedUid: scannedUid.trim().slice(0, 64),
      enteredPin: '',
      reason: '',
      updatedAt: new Date().toISOString(),
    },
    terminalId
  );
}

export async function setHardwareTerminalResult(
  resultStatus: 'APPROVED' | 'DECLINED',
  reason: string = '',
  terminalId: string = getActiveHardwareTerminalId()
): Promise<void> {
  await setHardwareTerminalState(
    {
      status: resultStatus,
      reason: reason.trim().slice(0, 128),
      updatedAt: new Date().toISOString(),
    },
    terminalId
  );
}

export async function setHardwareTerminalCheckResult(
  info: {
    found: boolean;
    accountHolder?: string;
    balance?: number;
    coins?: number;
    tier?: string;
    scannedUid?: string;
    reason?: string;
  },
  terminalId: string = getActiveHardwareTerminalId()
): Promise<void> {
  if (!info.found) {
    await setHardwareTerminalState(
      {
        status: 'DECLINED',
        scannedUid: (info.scannedUid || '').trim().slice(0, 64),
        reason: (info.reason || 'Pas onbekend!').trim().slice(0, 128),
        updatedAt: new Date().toISOString(),
      },
      terminalId
    );
    return;
  }

  const safeBalance = Number.isFinite(Number(info.balance))
    ? Math.max(0, Math.min(99999, Math.round(Number(info.balance) * 100) / 100))
    : 0;
  const safeCoins = Number.isFinite(Number(info.coins))
    ? Math.max(0, Math.min(99999999, Math.floor(Number(info.coins))))
    : 0;
  const tierShort = (info.tier || 'Brons').trim().slice(0, 24);

  await setHardwareTerminalState(
    {
      status: 'CHECK_RESULT',
      username: (info.accountHolder || 'WerkPay').trim().slice(0, 100),
      amount: safeBalance,
      orderNo: safeCoins,
      scannedUid: (info.scannedUid || '').trim().slice(0, 64),
      enteredPin: '',
      reason: `OK|${tierShort}`.slice(0, 128),
      updatedAt: new Date().toISOString(),
    },
    terminalId
  );
}

export async function triggerHardwareTerminalCheckCard(
  uid: string,
  terminalId: string = getActiveHardwareTerminalId()
): Promise<void> {
  await setHardwareTerminalState(
    {
      status: 'CHECK_CARD',
      scannedUid: uid.trim().slice(0, 64),
      enteredPin: '',
      reason: 'Saldo check verzoek',
      updatedAt: new Date().toISOString(),
    },
    terminalId
  );
}

export async function setHardwareTerminalIdle(
  terminalId: string = getActiveHardwareTerminalId()
): Promise<void> {
  await setHardwareTerminalState(
    {
      status: 'IDLE',
      username: '',
      amount: 0,
      orderNo: 0,
      scannedUid: '',
      enteredPin: '',
      reason: '',
      updatedAt: new Date().toISOString(),
    },
    terminalId
  );
}

export async function initHardwareTerminalInCloud(
  terminalId: string,
  hwType: 'v1_picow' | 'v2_esp32_cyd' = 'v1_picow'
): Promise<{ ok: boolean; terminalId: string; message: string }> {
  const safeId = normalizeHardwareTerminalId(terminalId || 'pin01') || 'pin01';
  saveCustomHardwareTerminal(safeId, safeId);
  setActiveHardwareTerminalId(safeId);
  try {
    const docRef = doc(db, HARDWARE_TERMINAL_COLLECTION, safeId);
    const snap = await getDoc(docRef);
    const existing = snap.exists() ? (snap.data() as HardwareTerminalState) : null;
    await setDoc(
      docRef,
      sanitizeForFirestore({
        status: 'IDLE',
        hwType,
        username: '',
        amount: 0,
        orderNo: 0,
        scannedUid: '',
        enteredPin: '',
        reason: '',
        nfcEnabled: existing?.nfcEnabled ?? true,
        keypadEnabled: existing?.keypadEnabled ?? true,
        backlightEnabled: existing?.backlightEnabled ?? true,
        screenEnabled: existing?.screenEnabled ?? true,
        displayTextEnabled: existing?.displayTextEnabled ?? true,
        updatedAt: new Date().toISOString(),
      }),
      { merge: true }
    );
    return {
      ok: true,
      terminalId: safeId,
      message: `Pinapparaat "${safeId}" gekoppeld en klaargezet in Firebase Cloud!`,
    };
  } catch (err: any) {
    return {
      ok: false,
      terminalId: safeId,
      message: err?.message || `Kon "${safeId}" niet aanmaken in Firebase Cloud.`,
    };
  }
}

export function subscribeHardwareTerminal(
  onData: (state: HardwareTerminalState | null) => void,
  onError?: (err: unknown) => void,
  terminalId: string = getActiveHardwareTerminalId()
): Unsubscribe {
  const safeId = normalizeHardwareTerminalId(terminalId);
  if (!safeId) {
    onData(null);
    return () => {};
  }
  const path = `${HARDWARE_TERMINAL_COLLECTION}/${safeId}`;
  let disposed = false;
  let lastSyncedTelemetryAt = 0;
  let pushedInitialConfig = false;

  const unsub = onSnapshot(
    doc(db, HARDWARE_TERMINAL_COLLECTION, safeId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data() as HardwareTerminalState;
      if (!pushedInitialConfig && getServerSessionToken()) {
        pushedInitialConfig = true;
        syncTerminalRelayWithServer(safeId, data as unknown as Record<string, unknown>).catch(() => {});
      }
      onData(data);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }
  );

  // Relay-bridge voor terminals die uitsluitend via /api/terminal/poll + /event praten (geen API key op hardware)
  const relayTimer = typeof window !== 'undefined'
    ? window.setInterval(async () => {
        if (disposed || !getServerSessionToken()) return;
        try {
          const resp = await authorizedServerFetch('/api/terminal/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ terminalId: safeId, drainEvents: true }),
          });
          if (!resp.ok) return;
          const payload = await resp.json();
          const events: Array<{
            type?: string;
            scannedUid?: string;
            enteredPin?: string;
            reason?: string;
            bellActive?: boolean;
            at?: string;
          }> = Array.isArray(payload?.events) ? payload.events : [];
          const tel = payload?.telemetry || {};
          const nowMs = Date.now();
          const hasTelemetry = Boolean(tel?.lastSeen) && nowMs - lastSyncedTelemetryAt >= 12000;

          if (events.length === 0 && !hasTelemetry) return;

          const patch: Record<string, unknown> = {};
          if (tel?.lastSeen) {
            lastSyncedTelemetryAt = nowMs;
            patch.picoLastSeen = String(tel.lastSeen);
            if (tel.fw) patch.picoFw = String(tel.fw).slice(0, 32);
            if (tel.ip) patch.picoIp = String(tel.ip).slice(0, 64);
            if (typeof tel.nfcReady === 'boolean') patch.picoNfcReady = tel.nfcReady;
          }

          const latestEv = events[events.length - 1];
          if (latestEv) {
            const evType = String(latestEv.type || '').toUpperCase();
            if (evType === 'BELL') {
              patch.bellActive = latestEv.bellActive !== false;
              patch.bellId = `bell_${Date.now()}`;
              patch.bellAt = latestEv.at || new Date().toISOString();
            } else if (
              evType === 'SUBMITTED' ||
              evType === 'CARD_SCANNED' ||
              evType === 'CHECK_CARD' ||
              evType === 'IDLE'
            ) {
              patch.status = evType;
              if (latestEv.scannedUid !== undefined) patch.scannedUid = String(latestEv.scannedUid).slice(0, 64);
              if (latestEv.enteredPin !== undefined) patch.enteredPin = String(latestEv.enteredPin).slice(0, 16);
              if (latestEv.reason !== undefined) patch.reason = String(latestEv.reason).slice(0, 128);
            }
            patch.updatedAt = latestEv.at || new Date().toISOString();
          }

          if (Object.keys(patch).length > 0) {
            await setDoc(doc(db, HARDWARE_TERMINAL_COLLECTION, safeId), sanitizeForFirestore(patch), {
              merge: true,
            });
          }
        } catch {}
      }, 1200)
    : 0;

  return () => {
    disposed = true;
    if (relayTimer) window.clearInterval(relayTimer);
    unsub();
  };
}
