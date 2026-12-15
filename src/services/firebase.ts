// --- VOLLEDIGE POCKETBASE & LOKAAL-SYNC ADAPTER VOOR WERKPAY (0 LIMIETEN) ---
const POCKETBASE_URL = 'https://trycloudflare.com';

export const db = {} as any;
export const auth = { currentUser: null } as any;
export const FIREBASE_PROJECT_ID = 'pocketbase-local';
export const FIREBASE_DATABASE_ID = 'pocketbase';
export const FIREBASE_WEB_API_KEY = '';
export const FIREBASE_REST_BASE = POCKETBASE_URL;

export async function signInWithGoogle(): Promise<any> {
  throw new Error('Google Login niet nodig op lokale server.');
}
export async function signOutFirebase(): Promise<void> {}
export function subscribeFirebaseAuthState(cb: (user: any) => void): () => void {
  cb(null);
  return () => {};
}

let inMemoryServerToken = '';
let knownStaticNoBackendServer = true;

export function markStaticBackendUnavailable(): void { knownStaticNoBackendServer = true; }
export function isStaticDeploymentHost(): boolean { return true; }
export function isFirestoreQuotaError(_err?: unknown): boolean { return false; }
export function setServerSessionToken(t: string) { inMemoryServerToken = String(t || '').trim(); }
export function getServerSessionToken(): string { return inMemoryServerToken; }
export async function getFirebaseIdToken(): Promise<string> { return ''; }
export async function ensureAdminServerSession(): Promise<any> {
  return { ok: false, notSupported: true, error: 'Draait op eigen server.' };
}
export async function authorizedServerFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, init);
}
export async function syncTerminalRelayWithServer(): Promise<void> {}

export enum OperationType {
  CREATE = 'create', UPDATE = 'update', DELETE = 'delete',
  LIST = 'list', GET = 'get', WRITE = 'write'
}
export interface FirestoreErrorInfo { error: string; operationType: OperationType; path: string | null; authInfo: any; }
export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  console.error('PocketBase Error:', operationType, path, error);
  throw error instanceof Error ? error : new Error(String(error));
}

export function sanitizeDocId(raw: string): string {
  const cleaned = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || `doc_${Date.now()}`).slice(0, 120);
}

export function sanitizeForFirestore<T>(val: T): T {
  return val === undefined ? (null as unknown as T) : JSON.parse(JSON.stringify(val));
}

const PB_API = `${POCKETBASE_URL}/api/collections/kv_store/records`;

export async function testFirestoreConnection(): Promise<{ success: boolean; latencyMs: number; message: string }> {
  const started = Date.now();
  try {
    const res = await fetch(`${POCKETBASE_URL}/api/health`);
    const latencyMs = Date.now() - started;
    if (!res.ok) throw new Error(`Status ${res.status}`);
    return { success: true, latencyMs, message: `Verbonden met server (${latencyMs}ms)` };
  } catch (e: any) {
    return { success: false, latencyMs: Date.now() - started, message: e?.message || 'Server niet bereikbaar' };
  }
}

export async function fsGetDoc<T = Record<string, any>>(collectionName: string, docId: string): Promise<T | null> {
  const safeId = sanitizeDocId(docId);
  const filter = encodeURIComponent(`col="${collectionName}" && docId="${safeId}"`);
  const res = await fetch(`${PB_API}?filter=(${filter})&perPage=1`);
  if (!res.ok) return null;
  const json = await res.json();
  const item = json?.items?.[0];
  return item ? (item.payload as T) : null;
}

export async function fsGetCollection<T = Record<string, any>>(collectionName: string): Promise<T[]> {
  const filter = encodeURIComponent(`col="${collectionName}"`);
  const res = await fetch(`${PB_API}?filter=(${filter})&perPage=500`);
  if (!res.ok) return [];
  const json = await res.json();
  return (json?.items || []).map((row: any) => ({ ...(row.payload || {}), _docId: row.docId } as T));
}

export async function fsSetDoc(collectionName: string, docId: string, data: Record<string, any>, options?: any): Promise<void> {
  const safeId = sanitizeDocId(docId);
  const clean = sanitizeForFirestore(data);
  const filter = encodeURIComponent(`col="${collectionName}" && docId="${safeId}"`);
  const checkRes = await fetch(`${PB_API}?filter=(${filter})&perPage=1`);
  const checkJson = checkRes.ok ? await checkRes.json() : { items: [] };
  const existing = checkJson?.items?.[0];

  if (existing) {
    const mergedPayload = options?.merge ? { ...(existing.payload || {}), ...clean } : clean;
    await fetch(`${PB_API}/${existing.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload: mergedPayload })
    });
  } else {
    await fetch(PB_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ col: collectionName, docId: safeId, payload: clean })
    });
  }
}

export async function fsUpdateDoc(collectionName: string, docId: string, data: Record<string, any>): Promise<void> {
  await fsSetDoc(collectionName, docId, data, { merge: true });
}

export async function fsDeleteDoc(collectionName: string, docId: string): Promise<void> {
  const safeId = sanitizeDocId(docId);
  const filter = encodeURIComponent(`col="${collectionName}" && docId="${safeId}"`);
  const checkRes = await fetch(`${PB_API}?filter=(${filter})&perPage=1`);
  const checkJson = checkRes.ok ? await checkRes.json() : { items: [] };
  const existing = checkJson?.items?.[0];
  if (existing) {
    await fetch(`${PB_API}/${existing.id}`, { method: 'DELETE' });
  }
}

export function fsSubscribeCollection<T = Record<string, any>>(
  collectionName: string,
  onData: (items: T[]) => void,
  onError?: (err: unknown) => void
): () => void {
  let stopped = false;
  const isLive = ['orders', 'cash_requests', 'hardware_terminals', 'print_jobs'].includes(collectionName);
  const intervalMs = isLive ? 2500 : 15000;

  const poll = async () => {
    if (stopped) return;
    try {
      const items = await fsGetCollection<T>(collectionName);
      if (!stopped) onData(items);
    } catch (err) {
      if (!stopped && onError) onError(err);
    }
  };

  poll();
  const timer = setInterval(poll, intervalMs);
  return () => { stopped = true; clearInterval(timer); };
}

export function fsSubscribeDoc<T = Record<string, any>>(
  collectionName: string,
  docId: string,
  onData: (item: T | null) => void,
  onError?: (err: unknown) => void
): () => void {
  let stopped = false;
  const poll = async () => {
    if (stopped) return;
    try {
      const item = await fsGetDoc<T>(collectionName, docId);
      if (!stopped) onData(item);
    } catch (err) {
      if (!stopped && onError) onError(err);
    }
  };

  poll();
  const timer = setInterval(poll, 3000);
  return () => { stopped = true; clearInterval(timer); };
}

export async function fsRunTransaction<T>(fn: (tx: any) => Promise<T>, _path?: string): Promise<T> {
  const fakeTx = {
    get: async () => ({ exists: () => false, data: () => ({}) }),
    set: async () => {},
    update: async () => {},
    delete: async () => {}
  };
  return fn(fakeTx);
}

// --- HARDWARE TERMINAL & PINPAD HELPERS & STUBS ---
export const HARDWARE_TERMINAL_EVENT = 'werkpay_hardware_terminal_change';

export type HardwareTerminalStatus =
  | 'IDLE' | 'LINK' | 'CARD_SCANNED' | 'LINKED' | 'PAY'
  | 'SUBMITTED' | 'APPROVED' | 'DECLINED' | 'CHECK_CARD' | 'CHECK_RESULT';

export type HardwareTerminalKeyAction =
  | 'cancel' | 'balance_check' | 'receipt' | 'clear' | 'confirm'
  | 'wifi_info' | 'backlight' | 'beep' | 'custom_msg' | 'none';

export type TerminalTextStatusKey = 'idle' | 'payCard' | 'payPin' | 'link' | 'check' | 'approved' | 'declined';
export type TerminalKeyStatusMode = 'idle' | 'scan' | 'pin';
export interface TerminalStatusTextLines { line1: string; line2: string; }

export interface HardwareTerminalState {
  status?: string;
  checkResult?: any;
  updatedAt?: string;
  busy?: boolean;
  reason?: string;
  scan?: any;
  pin?: any;
  remainingSec?: number;
  terminalId?: string;
  statusKind?: string;
  lastSeenLabel?: string;
  online?: boolean;
  fw?: string;
  [key: string]: any;
}

export type HardwareTerminalProfile = {
  id: string;
  name: string;
  ip?: string;
  [key: string]: any;
};

export type HardwareTerminalProbeResult = {
  online: boolean;
  latencyMs: number;
  terminalId?: string;
  statusKind?: string;
  lastSeenLabel?: string;
  fw?: string;
  [key: string]: any;
};

export const TERMINAL_KEY_ACTION_OPTIONS: Array<{
  value: HardwareTerminalKeyAction;
  label: string;
  description: string;
}> = [
  { value: 'cancel', label: 'Annuleren / Reset', description: 'Breekt huidige betaling/scan af' },
  { value: 'balance_check', label: 'Saldo & WerkCoins check', description: 'Scant NFC-pas en toont saldo' },
  { value: 'receipt', label: 'Laatste bon printen / tonen', description: 'Toont het laatst afgeronde betaalbedrag' },
  { value: 'clear', label: 'Wis cijfer / tijdelijk bericht', description: 'Wist laatste PIN-cijfer' },
  { value: 'confirm', label: 'Bevestigen (# / Enter)', description: 'Verstuurt ingevoerde PIN-code' },
  { value: 'wifi_info', label: 'WiFi & Terminal info', description: 'Toont IP-adres en Terminal-ID' },
  { value: 'backlight', label: 'Schermlicht aan/uit', description: 'Schakelt LCD-achtergrondverlichting om' },
  { value: 'beep', label: 'Balie-bel / piepsignaal', description: 'Geeft dubbel piepsignaal' },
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
  { key: 'idle', label: 'Ruststand', defaultLine1: 'WerkPay PIN', defaultLine2: 'Klaar voor gebruik', sampleLine1: 'WerkPay PIN', sampleLine2: 'Klaar', hint: 'Standaard scherm' },
  { key: 'payCard', label: 'Wacht op pas', defaultLine1: 'Houd pas tegen', defaultLine2: 'lezer...', sampleLine1: 'Scan pas', sampleLine2: 'Aub', hint: 'Bij betaling' },
  { key: 'payPin', label: 'PIN invoeren', defaultLine1: 'Voer PIN in:', defaultLine2: '****', sampleLine1: 'Voer PIN in', sampleLine2: '****', hint: 'Bij pincode' },
  { key: 'link', label: 'Koppelen', defaultLine1: 'Koppel pas', defaultLine2: 'Houd bij lezer', sampleLine1: 'Koppelen', sampleLine2: 'Scan pas', hint: 'Nieuwe pas' },
  { key: 'check', label: 'Saldo check', defaultLine1: 'Saldo check', defaultLine2: 'Scan pas', sampleLine1: 'Check saldo', sampleLine2: 'Scan pas', hint: 'Saldo opvragen' },
  { key: 'approved', label: 'Goedgekeurd', defaultLine1: 'Betaling', defaultLine2: 'Goedgekeurd!', sampleLine1: 'Akkoord!', sampleLine2: 'Bedankt', hint: 'Geslaagd' },
  { key: 'declined', label: 'Geweigerd', defaultLine1: 'Betaling', defaultLine2: 'Geweigerd', sampleLine1: 'Geweigerd', sampleLine2: 'Probeer opnieuw', hint: 'Mislukt' },
];

export const DEFAULT_TERMINAL_KEY_ACTIONS = {};
export const DEFAULT_STATUS_KEY_ACTIONS = {};

export function getActiveHardwareTerminalId(): string {
  try { return localStorage.getItem('werkpay_active_terminal_id') || 'terminal-1'; } catch { return 'terminal-1'; }
}

export function setActiveHardwareTerminalId(id: string): void {
  try { localStorage.setItem('werkpay_active_terminal_id', id); } catch {}
}

export function getConfiguredHardwareTerminals(): any[] {
  try {
    const raw = localStorage.getItem('werkpay_hardware_terminals');
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

export async function setHardwareTerminalCheckResult(terminalId: string, result: any, _p2?: any): Promise<void> {
  await fsSetDoc('hardware_terminals', terminalId, { checkResult: result, updatedAt: new Date().toISOString() }, { merge: true });
}

export async function setHardwareTerminalResult(terminalId: string, result: any, p2?: any): Promise<void> {
  return setHardwareTerminalCheckResult(terminalId, result, p2);
}

export function subscribeHardwareTerminal(terminalId: string, onData: (data: any) => void): () => void {
  return fsSubscribeDoc('hardware_terminals', terminalId, onData);
}

export function getHardwareTerminalEffectiveConfig(_terminalId?: string): any { return {}; }
export function normalizeHardwareTerminalId(raw?: string): string { return raw || 'terminal-1'; }
export function isHardwareTerminalBusy(_state?: any): boolean { return false; }
export function probeHardwareTerminal(_id?: string): Promise<HardwareTerminalProbeResult> {
  return Promise.resolve({ online: true, latencyMs: 15, terminalId: _id || 'terminal-1', statusKind: 'idle', lastSeenLabel: 'Nu', fw: '3.0' });
}
export function removeCustomHardwareTerminal(_id: string): void {}
export function saveCustomHardwareTerminal(_profile: any): void {}
export function initHardwareTerminalInCloud(_id: string): void {}
export function clearTemporaryTerminalMessage(_id: string): void {}
export function dismissHardwareTerminalBell(_id: string): void {}
export function getHardwareTerminalConnectionStatus(_state?: any): string { return 'ONLINE'; }
export function getTimedMessageRemainingSec(_state?: any): number { return 0; }
export function replyToHardwareTerminalBell(_id: string): void {}
export function saveHardwareTerminalConfig(_id: string, _config: any): void {}
export function sendTemporaryTerminalMessage(_id: string, _msg: string): void {}
export function triggerHardwareTerminalBell(_id: string): void {}
export function extractTerminalLockOwner(_state?: any): string { return ''; }
export function getTerminalTabSessionId(): string { return 'tab-1'; }
export function releaseHardwareTerminalIfOwned(_id: string): void {}
export function setHardwareTerminalLinked(_id: string, _user: any): void {}
export function setHardwareTerminalIdle(_id: string): void {}
export function toPicoShortReason(_r: string): string { return 'OK'; }
export function triggerHardwareTerminalCheckCard(_id: string): void {}
export function claimHardwareTerminalLinkMode(_id: string, _user: any): void {}
export function claimHardwareTerminalPayMode(_id: string, _amount: number, _order: string): void {}

export function setHardwareTerminalState(_id: string, _state: any): void {}

export function unregisterInTabClaimToken(..._args: any[]): void {}
