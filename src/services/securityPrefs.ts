// Helpers for convenient yet strict 2FA fallback (post-verify device trust, suppression, recovery codes)

const TRUSTED_2FA_KEY = 'wd_trusted_2fa_devices_v1';
const SUPPRESS_TRUST_PROMPT_KEY = 'wd_suppress_2fa_trust_prompt_v1';
const DEVICE_ID_STORAGE_KEY = 'wd_device_id';

export interface Trusted2FAEntry {
  id: string;
  username: string;
  deviceId: string;
  trustedUntil: number;
  createdAt: number;
  label: string;
  durationLabel: string;
}

export function getLocalDeviceId(): string {
  try {
    return (localStorage.getItem(DEVICE_ID_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

function readTrustedRaw(): Record<string, any> {
  try {
    const raw = localStorage.getItem(TRUSTED_2FA_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeTrustedMap(entries: Trusted2FAEntry[]): void {
  try {
    const obj: Record<string, Trusted2FAEntry> = {};
    for (const e of entries) {
      obj[e.id] = e;
    }
    localStorage.setItem(TRUSTED_2FA_KEY, JSON.stringify(obj));
  } catch {}
}

export function listTrusted2FADevices(): Trusted2FAEntry[] {
  const raw = readTrustedRaw();
  const now = Date.now();
  const normalized: Trusted2FAEntry[] = [];
  let changed = false;

  for (const [key, val] of Object.entries(raw)) {
    if (!val || typeof val !== 'object' || typeof val.trustedUntil !== 'number') {
      changed = true;
      continue;
    }
    if (now > val.trustedUntil) {
      changed = true;
      continue;
    }
    const username = String(val.username || key).trim().toLowerCase();
    const deviceId = String(val.deviceId || '').trim();
    const entry: Trusted2FAEntry = {
      id: String(val.id || key),
      username,
      deviceId,
      trustedUntil: val.trustedUntil,
      createdAt: typeof val.createdAt === 'number' ? val.createdAt : now,
      label: String(val.label || (deviceId ? `Apparaat ${deviceId.slice(0, 8)}` : 'Dit apparaat')),
      durationLabel: String(val.durationLabel || '')
    };
    normalized.push(entry);
  }

  if (changed) {
    writeTrustedMap(normalized);
  }
  return normalized.sort((a, b) => b.trustedUntil - a.trustedUntil);
}

export function is2FADeviceTrusted(username: string, currentDeviceId?: string): boolean {
  const cleanU = String(username || '').trim().toLowerCase();
  if (!cleanU) return false;
  const activeDev = (currentDeviceId ?? getLocalDeviceId()).trim().toLowerCase();
  const list = listTrusted2FADevices();
  return list.some(entry => {
    if (entry.username !== cleanU) return false;
    // Match specific deviceId when set; legacy entries without deviceId only apply to local browser
    if (entry.deviceId) {
      return activeDev !== '' && entry.deviceId.toLowerCase() === activeDev;
    }
    return true;
  });
}

export function get2FADeviceTrustExpiry(username: string, currentDeviceId?: string): number | null {
  const cleanU = String(username || '').trim().toLowerCase();
  if (!cleanU) return null;
  const activeDev = (currentDeviceId ?? getLocalDeviceId()).trim().toLowerCase();
  const matches = listTrusted2FADevices().filter(entry => {
    if (entry.username !== cleanU) return false;
    if (entry.deviceId) return activeDev !== '' && entry.deviceId.toLowerCase() === activeDev;
    return true;
  });
  if (matches.length === 0) return null;
  return Math.max(...matches.map(m => m.trustedUntil));
}

export function addTrusted2FADevice(params: {
  username: string;
  deviceId?: string;
  label?: string;
  days: 1 | 7 | 30;
}): Trusted2FAEntry {
  const cleanU = String(params.username || '').trim().toLowerCase();
  const devId = (params.deviceId ?? getLocalDeviceId()).trim();
  const now = Date.now();
  const trustedUntil = now + params.days * 24 * 60 * 60 * 1000;
  const id = `${cleanU}::${(devId || 'local').toLowerCase()}`;
  const durationLabel = params.days === 1 ? '24 uur' : `${params.days} dagen`;
  const entry: Trusted2FAEntry = {
    id,
    username: cleanU,
    deviceId: devId,
    trustedUntil,
    createdAt: now,
    label: (params.label || '').trim() || (devId ? `Apparaat ${devId.slice(0, 8)}` : 'Dit apparaat'),
    durationLabel
  };
  const existing = listTrusted2FADevices().filter(e => e.id !== id);
  writeTrustedMap([entry, ...existing]);
  return entry;
}

export function trust2FADevice(username: string, days: 1 | 7 | 30 = 7, label?: string): number {
  const entry = addTrusted2FADevice({ username, days, label });
  return entry.trustedUntil;
}

export function revokeTrusted2FADeviceById(id: string): void {
  const remaining = listTrusted2FADevices().filter(e => e.id !== id);
  writeTrustedMap(remaining);
}

export function revoke2FADeviceTrust(username?: string): void {
  if (!username) {
    try {
      localStorage.removeItem(TRUSTED_2FA_KEY);
    } catch {}
    return;
  }
  const cleanU = String(username).trim().toLowerCase();
  const remaining = listTrusted2FADevices().filter(e => e.username !== cleanU);
  writeTrustedMap(remaining);
}

function readSuppressMap(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(SUPPRESS_TRUST_PROMPT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function is2FATrustPromptSuppressed(username: string): boolean {
  const cleanU = String(username || '').trim().toLowerCase();
  if (!cleanU) return false;
  return Boolean(readSuppressMap()[cleanU]);
}

export function set2FATrustPromptSuppressed(username: string, suppressed: boolean): void {
  const cleanU = String(username || '').trim().toLowerCase();
  if (!cleanU) return;
  const map = readSuppressMap();
  if (suppressed) {
    map[cleanU] = true;
  } else {
    delete map[cleanU];
  }
  try {
    localStorage.setItem(SUPPRESS_TRUST_PROMPT_KEY, JSON.stringify(map));
  } catch {}
}

export function generateRecoveryCodes(count = 6): string[] {
  const codes: string[] = [];
  const randBlock = () => {
    const arr = new Uint32Array(1);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(arr);
      return String(1000 + (arr[0] % 9000));
    }
    return String(1000 + Math.floor(Math.random() * 9000));
  };
  for (let i = 0; i < count; i++) {
    codes.push(`WD-${randBlock()}-${randBlock()}`);
  }
  return codes;
}

export function isJoasUser(username?: string | null): boolean {
  return String(username || '').trim().toLowerCase() === 'joas';
}

export function userHasManagerPerm(perms?: string[] | null): boolean {
  return Array.isArray(perms) && perms.includes('manager');
}
