// WebAuthn Platform Authenticator helper (Touch ID, Windows Hello, Face ID, Android/Linux fingerprint)
// Bound locally to this device's hardware security module; zero cloud reads required.

const BIOMETRIC_STORAGE_KEY = 'wd_biometric_creds_v1';

export interface BiometricCredentialEntry {
  id: string; // base64url credential ID
  username: string;
  label: string;
  createdAt: number;
  lastUsedAt?: number;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '=');
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function readAllCredentials(): BiometricCredentialEntry[] {
  try {
    const raw = localStorage.getItem(BIOMETRIC_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAllCredentials(list: BiometricCredentialEntry[]): void {
  try {
    localStorage.setItem(BIOMETRIC_STORAGE_KEY, JSON.stringify(list));
  } catch {}
}

export async function isBiometricsSupported(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
    return false;
  }
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
    return true;
  } catch {
    return false;
  }
}

export function listBiometricCredentials(username?: string): BiometricCredentialEntry[] {
  const all = readAllCredentials();
  if (!username) return all;
  const clean = username.trim().toLowerCase();
  return all.filter(c => c.username.toLowerCase() === clean);
}

export function hasBiometricCredential(username?: string | null): boolean {
  if (!username) return false;
  return listBiometricCredentials(username).length > 0;
}

export function removeBiometricCredential(id: string): void {
  writeAllCredentials(readAllCredentials().filter(c => c.id !== id));
}

function mapWebAuthnError(err: any): string {
  const name = String(err?.name || '');
  const msg = String(err?.message || '').toLowerCase();
  if (name === 'NotAllowedError') {
    if (msg.includes('permissions policy') || msg.includes('iframe') || msg.includes('feature is not enabled')) {
      return 'Vingerafdruk wordt geblokkeerd in dit voorbeeldvenster. Open de app op het directe adres in een nieuw tabblad.';
    }
    return 'Vingerafdruk geannuleerd of niet herkend.';
  }
  if (name === 'SecurityError') {
    return 'Vingerafdruk werkt alleen via een beveiligde HTTPS-verbinding (of localhost).';
  }
  if (name === 'NotSupportedError' || name === 'InvalidStateError') {
    return 'Dit apparaat of deze browser ondersteunt geen vingerafdruk/Face ID voor dit account.';
  }
  return err?.message || 'Kon vingerafdruk niet uitvoeren.';
}

export async function registerBiometricForUser(
  username: string,
  displayName?: string,
  label?: string
): Promise<{ success: boolean; message: string; entry?: BiometricCredentialEntry }> {
  const supported = await isBiometricsSupported();
  if (!supported) {
    return {
      success: false,
      message: 'Dit apparaat heeft geen geschikte vingerafdruk-, Face ID- of Windows Hello-sensor.'
    };
  }

  const cleanU = username.trim().toLowerCase();
  if (!cleanU) {
    return { success: false, message: 'Gebruikersnaam ontbreekt.' };
  }

  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const userIdBytes = new TextEncoder().encode(`wd-user:${cleanU}`);

    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: 'WerkDonalds POS & Manager',
          id: window.location.hostname
        },
        user: {
          id: userIdBytes,
          name: cleanU,
          displayName: (displayName || cleanU).trim()
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },   // ES256
          { type: 'public-key', alg: -257 }  // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred'
        },
        timeout: 60000,
        attestation: 'none'
      }
    })) as PublicKeyCredential | null;

    if (!cred) {
      return { success: false, message: 'Registratie geannuleerd.' };
    }

    const id = bytesToBase64Url(new Uint8Array(cred.rawId));
    const entry: BiometricCredentialEntry = {
      id,
      username: cleanU,
      label: (label || '').trim() || 'Vingerafdruk / Face ID (dit apparaat)',
      createdAt: Date.now()
    };

    const existing = readAllCredentials().filter(c => c.id !== id);
    writeAllCredentials([entry, ...existing]);

    return {
      success: true,
      message: 'Vingerafdruk / Face ID ingesteld! Alleen jij kunt nu het Manager-scherm openen op dit apparaat.',
      entry
    };
  } catch (err: any) {
    return { success: false, message: mapWebAuthnError(err) };
  }
}

export async function verifyBiometricForUser(
  username: string
): Promise<{ success: boolean; message: string }> {
  const cleanU = username.trim().toLowerCase();
  const userCreds = listBiometricCredentials(cleanU);
  if (userCreds.length === 0) {
    return {
      success: false,
      message: 'Er is nog geen vingerafdruk ingesteld op dit apparaat voor dit account.'
    };
  }

  const supported = await isBiometricsSupported();
  if (!supported) {
    return {
      success: false,
      message: 'Vingerafdruk / Face ID is niet beschikbaar in deze browser.'
    };
  }

  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: window.location.hostname,
        allowCredentials: userCreds.map(c => ({
          type: 'public-key',
          id: base64UrlToBytes(c.id),
          transports: ['internal']
        })),
        userVerification: 'required',
        timeout: 60000
      }
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return { success: false, message: 'Verificatie geannuleerd.' };
    }

    const usedId = bytesToBase64Url(new Uint8Array(assertion.rawId));
    const matched = userCreds.find(c => c.id === usedId);
    if (!matched) {
      return { success: false, message: 'Deze vingerafdruk hoort niet bij dit account.' };
    }

    const all = readAllCredentials().map(c =>
      c.id === usedId ? { ...c, lastUsedAt: Date.now() } : c
    );
    writeAllCredentials(all);

    return {
      success: true,
      message: 'Vingerafdruk herkend!'
    };
  } catch (err: any) {
    return { success: false, message: mapWebAuthnError(err) };
  }
}
