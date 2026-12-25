import type { BankTransaction } from '../../types';

const PREFS_STORAGE_KEY = 'wd_werkpay_security_v1';
const LOCKOUT_STORAGE_KEY = 'wd_werkpay_pin_lock_v1';

export type AutoLogoutMinutes = 0 | 2 | 5 | 15;

export interface WerkPaySecurityPrefs {
  autoLogoutMinutes: AutoLogoutMinutes;
  dailyLimit: number; // 0 = onbeperkt
  confirmThreshold: number; // 0 = altijd bevestigen
  requirePinOnTransfer: boolean;
  privacyMode: boolean;
}

export const DEFAULT_WERKPAY_SECURITY_PREFS: WerkPaySecurityPrefs = {
  autoLogoutMinutes: 5,
  dailyLimit: 100,
  confirmThreshold: 25,
  requirePinOnTransfer: true,
  privacyMode: false
};

export const MAX_PIN_ATTEMPTS = 3;
export const PIN_LOCKOUT_MS = 60 * 1000;

interface PinLockState {
  failedAttempts: number;
  lockedUntil: number;
}

function normalizeUserKey(username?: string | null): string {
  return String(username || '').trim().toLowerCase();
}

function readJsonMap<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeJsonMap<T>(key: string, data: Record<string, T>): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {}
}

export function getWerkPaySecurityPrefs(username?: string | null): WerkPaySecurityPrefs {
  const key = normalizeUserKey(username);
  if (!key) return { ...DEFAULT_WERKPAY_SECURITY_PREFS };
  const all = readJsonMap<Partial<WerkPaySecurityPrefs>>(PREFS_STORAGE_KEY);
  const stored = all[key];
  if (!stored || typeof stored !== 'object') {
    return { ...DEFAULT_WERKPAY_SECURITY_PREFS };
  }
  const allowedLogout: AutoLogoutMinutes[] = [0, 2, 5, 15];
  const autoLogoutMinutes = allowedLogout.includes(stored.autoLogoutMinutes as AutoLogoutMinutes)
    ? (stored.autoLogoutMinutes as AutoLogoutMinutes)
    : DEFAULT_WERKPAY_SECURITY_PREFS.autoLogoutMinutes;

  const dailyLimit =
    typeof stored.dailyLimit === 'number' && Number.isFinite(stored.dailyLimit) && stored.dailyLimit >= 0
      ? stored.dailyLimit
      : DEFAULT_WERKPAY_SECURITY_PREFS.dailyLimit;

  const confirmThreshold =
    typeof stored.confirmThreshold === 'number' &&
    Number.isFinite(stored.confirmThreshold) &&
    stored.confirmThreshold >= 0
      ? stored.confirmThreshold
      : DEFAULT_WERKPAY_SECURITY_PREFS.confirmThreshold;

  return {
    autoLogoutMinutes,
    dailyLimit,
    confirmThreshold,
    requirePinOnTransfer:
      typeof stored.requirePinOnTransfer === 'boolean'
        ? stored.requirePinOnTransfer
        : DEFAULT_WERKPAY_SECURITY_PREFS.requirePinOnTransfer,
    privacyMode:
      typeof stored.privacyMode === 'boolean'
        ? stored.privacyMode
        : DEFAULT_WERKPAY_SECURITY_PREFS.privacyMode
  };
}

export function saveWerkPaySecurityPrefs(
  username: string | null | undefined,
  patch: Partial<WerkPaySecurityPrefs>
): WerkPaySecurityPrefs {
  const key = normalizeUserKey(username);
  const current = getWerkPaySecurityPrefs(key);
  const next: WerkPaySecurityPrefs = { ...current, ...patch };
  if (key) {
    const all = readJsonMap<WerkPaySecurityPrefs>(PREFS_STORAGE_KEY);
    all[key] = next;
    writeJsonMap(PREFS_STORAGE_KEY, all);
  }
  return next;
}

export function computeTodayOutgoingTotal(
  transactions: BankTransaction[],
  username?: string | null
): number {
  const me = normalizeUserKey(username);
  if (!me) return 0;

  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfDay = startOfDay + 24 * 60 * 60 * 1000;

  let total = 0;
  for (const tx of transactions) {
    const from = normalizeUserKey(tx.from_account);
    if (from !== me) continue;
    const to = normalizeUserKey(tx.to_account);
    if (!to || to === me) continue;
    const amt = Number(tx.amount);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const ts = Number(tx.timestamp);
    if (Number.isFinite(ts) && ts >= startOfDay && ts < endOfDay) {
      total += amt;
    }
  }
  return Math.round(total * 100) / 100;
}

export function getPinLockoutRemainingMs(username?: string | null): number {
  const key = normalizeUserKey(username);
  if (!key) return 0;
  const all = readJsonMap<PinLockState>(LOCKOUT_STORAGE_KEY);
  const entry = all[key];
  if (!entry || typeof entry.lockedUntil !== 'number') return 0;
  const remaining = entry.lockedUntil - Date.now();
  if (remaining <= 0) {
    return 0;
  }
  return remaining;
}

export function recordFailedPinAttempt(username?: string | null): {
  attemptsLeft: number;
  lockedUntil: number;
} {
  const key = normalizeUserKey(username);
  if (!key) return { attemptsLeft: MAX_PIN_ATTEMPTS - 1, lockedUntil: 0 };

  const all = readJsonMap<PinLockState>(LOCKOUT_STORAGE_KEY);
  const prev = all[key];
  const activeCount =
    prev && typeof prev.lockedUntil === 'number' && prev.lockedUntil <= Date.now()
      ? 0
      : prev?.failedAttempts || 0;

  const nextCount = activeCount + 1;
  if (nextCount >= MAX_PIN_ATTEMPTS) {
    const lockedUntil = Date.now() + PIN_LOCKOUT_MS;
    all[key] = { failedAttempts: 0, lockedUntil };
    writeJsonMap(LOCKOUT_STORAGE_KEY, all);
    return { attemptsLeft: 0, lockedUntil };
  }

  all[key] = { failedAttempts: nextCount, lockedUntil: 0 };
  writeJsonMap(LOCKOUT_STORAGE_KEY, all);
  return { attemptsLeft: MAX_PIN_ATTEMPTS - nextCount, lockedUntil: 0 };
}

export function clearFailedPinAttempts(username?: string | null): void {
  const key = normalizeUserKey(username);
  if (!key) return;
  const all = readJsonMap<PinLockState>(LOCKOUT_STORAGE_KEY);
  if (all[key]) {
    delete all[key];
    writeJsonMap(LOCKOUT_STORAGE_KEY, all);
  }
}
