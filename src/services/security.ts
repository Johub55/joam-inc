/**
 * Cryptographic & Input Security Helpers (Web Crypto PBKDF2 + SHA-256)
 * Used to avoid storing or comparing plaintext passwords/PINs in client state or Firestore.
 */

const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

export function generateRandomSaltHex(byteLength = 16): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export function generateSecureToken(prefix = 'wptok_', byteLength = 24): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return `${prefix}${bytesToHex(buf)}`;
}

export async function sha256Hex(input: string | ArrayBuffer | Uint8Array): Promise<string> {
  const data =
    typeof input === 'string'
      ? new TextEncoder().encode(input)
      : input instanceof Uint8Array
      ? input
      : new Uint8Array(input);
  const digest = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return bytesToHex(new Uint8Array(digest));
}

export async function hashSecretPbkdf2(
  plain: string,
  existingSaltHex?: string
): Promise<{ hash: string; salt: string; algo: 'pbkdf2-sha256' }> {
  const salt = existingSaltHex && /^[0-9a-f]{16,64}$/i.test(existingSaltHex)
    ? existingSaltHex.toLowerCase()
    : generateRandomSaltHex(16);

  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(plain),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(salt) as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    hash: bytesToHex(new Uint8Array(bits)),
    salt,
    algo: 'pbkdf2-sha256',
  };
}

export async function verifySecretValue(
  plain: string,
  options: {
    hash?: string;
    salt?: string;
    legacyPlain?: string;
    caseInsensitiveLegacy?: boolean;
  }
): Promise<{ valid: boolean; needsMigration: boolean }> {
  const cleanPlain = String(plain ?? '');
  if (!cleanPlain) return { valid: false, needsMigration: false };

  if (options.hash && options.salt) {
    const derived = await hashSecretPbkdf2(cleanPlain, options.salt);
    if (constantTimeEqual(derived.hash, options.hash.toLowerCase())) {
      return { valid: true, needsMigration: false };
    }
    const trimmed = cleanPlain.trim();
    if (trimmed && trimmed !== cleanPlain) {
      const derivedTrim = await hashSecretPbkdf2(trimmed, options.salt);
      if (constantTimeEqual(derivedTrim.hash, options.hash.toLowerCase())) {
        return { valid: true, needsMigration: false };
      }
    }
    return { valid: false, needsMigration: false };
  }

  const legacy = String(options.legacyPlain ?? '');
  if (!legacy) return { valid: false, needsMigration: false };

  const trimPlain = cleanPlain.trim();
  const trimLegacy = legacy.trim();
  const exactMatch =
    constantTimeEqual(cleanPlain, legacy) ||
    (trimPlain.length > 0 && constantTimeEqual(trimPlain, trimLegacy));
  const ciMatch =
    Boolean(options.caseInsensitiveLegacy) &&
    trimPlain.length > 0 &&
    constantTimeEqual(trimPlain.toLowerCase(), trimLegacy.toLowerCase());

  if (exactMatch || ciMatch) {
    return { valid: true, needsMigration: true };
  }
  return { valid: false, needsMigration: false };
}

export function isValidSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
