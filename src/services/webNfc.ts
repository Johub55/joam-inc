import { normalizeCardUid } from './store';

export interface WebNfcReadResult {
  uid: string;
  rawSerial: string;
  ndefWerkPayId?: string;
  ndefText?: string;
}

interface NdefRecordLike {
  recordType: string;
  encoding?: string;
  data?: DataView;
}

interface NdefReadingEventLike extends Event {
  serialNumber?: string;
  message?: {
    records?: NdefRecordLike[];
  };
}

interface NdefReaderLike {
  onreading: ((ev: NdefReadingEventLike) => void) | null;
  onreadingerror: ((ev: Event) => void) | null;
  scan: (options?: { signal?: AbortSignal }) => Promise<void>;
  write: (
    message: { records: Array<{ recordType: string; data: string }> },
    options?: { signal?: AbortSignal }
  ) => Promise<void>;
}

export function isWebNfcSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'NDEFReader' in window && Boolean(window.isSecureContext);
}

export function getWebNfcSupportInfo(): {
  supported: boolean;
  isIos: boolean;
  isHttps: boolean;
  headline: string;
  detail: string;
} {
  if (typeof window === 'undefined') {
    return {
      supported: false,
      isIos: false,
      isHttps: false,
      headline: 'Niet beschikbaar',
      detail: 'Web NFC is alleen beschikbaar in de browser.',
    };
  }
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && 'ontouchend' in document);
  const isHttps = Boolean(window.isSecureContext);
  const hasApi = 'NDEFReader' in window;

  if (hasApi && isHttps) {
    return {
      supported: true,
      isIos: false,
      isHttps: true,
      headline: 'Telefoon-NFC klaar (Android Chrome)',
      detail: 'Houd een WerkPay-pas of geformatteerde NFC-sticker tegen de NFC-antenne achterop de telefoon.',
    };
  }
  if (isIos) {
    return {
      supported: false,
      isIos: true,
      isHttps,
      headline: 'iPhone/iPad blokkeert browser-NFC',
      detail: 'Apple staat Web NFC in Safari/browsers niet toe. Gebruik op iOS QR/Login, handmatige UID of een gekoppeld pinapparaat.',
    };
  }
  if (!isHttps) {
    return {
      supported: false,
      isIos: false,
      isHttps: false,
      headline: 'HTTPS vereist voor NFC',
      detail: 'Open de app via een beveiligde HTTPS-link om de NFC-chip van je telefoon te gebruiken.',
    };
  }
  return {
    supported: false,
    isIos: false,
    isHttps,
    headline: 'Browser ondersteunt geen Web NFC',
    detail: 'Open op Android in Chrome of Edge voor direct pas-scannen via de telefoon, of gebruik het pinapparaat / QR-code.',
  };
}

function decodeTextRecord(record: NdefRecordLike): string {
  if (!record?.data) return '';
  try {
    const view = record.data;
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    if (record.recordType === 'text') {
      if (bytes.length === 0) return '';
      const status = bytes[0];
      const langLen = status & 0x3f;
      const isUtf16 = (status & 0x80) !== 0;
      const payload = bytes.slice(1 + langLen);
      return new TextDecoder(isUtf16 ? 'utf-16' : 'utf-8').decode(payload).trim();
    }
    return new TextDecoder('utf-8').decode(bytes).trim();
  } catch {
    return '';
  }
}

export function parseWebNfcReading(ev: NdefReadingEventLike): WebNfcReadResult {
  const rawSerial = String(ev?.serialNumber || '').trim();
  const serialUid = normalizeCardUid(rawSerial.replace(/:/g, ''));
  let ndefText = '';
  let ndefWerkPayId = '';

  const records = ev?.message?.records || [];
  for (const rec of records) {
    const txt = decodeTextRecord(rec);
    if (!txt) continue;
    if (!ndefText) ndefText = txt;
    const lower = txt.toLowerCase();
    if (lower.startsWith('werkpay:')) {
      ndefWerkPayId = normalizeCardUid(txt.slice('werkpay:'.length));
      break;
    }
  }

  return {
    uid: serialUid || ndefWerkPayId,
    rawSerial,
    ndefWerkPayId: ndefWerkPayId || undefined,
    ndefText: ndefText || undefined,
  };
}

export async function startWebNfcScan(options: {
  onReading: (result: WebNfcReadResult) => void;
  onError?: (message: string) => void;
  signal: AbortSignal;
}): Promise<void> {
  if (!isWebNfcSupported()) {
    throw new Error(getWebNfcSupportInfo().detail);
  }
  const NdefCtor = (window as unknown as { NDEFReader: new () => NdefReaderLike }).NDEFReader;
  const reader = new NdefCtor();

  reader.onreadingerror = () => {
    options.onError?.(
      'Pas gedetecteerd maar niet leesbaar voor Web NFC. Tip: formatteer blanco NTAG-passen 1x als WerkPay-NDEF of gebruik een gekoppeld pinapparaat.'
    );
  };

  reader.onreading = (ev: NdefReadingEventLike) => {
    const parsed = parseWebNfcReading(ev);
    if (!parsed.uid) {
      options.onError?.('NFC-tag gelezen, maar geen geldig kaartnummer of UID gevonden.');
      return;
    }
    options.onReading(parsed);
  };

  await reader.scan({ signal: options.signal });
}

export async function writeWerkPayNdefTag(cardUidOrId: string): Promise<{ success: boolean; message: string }> {
  if (!isWebNfcSupported()) {
    return { success: false, message: getWebNfcSupportInfo().detail };
  }
  const cleanUid = normalizeCardUid(cardUidOrId);
  if (!cleanUid) {
    return { success: false, message: 'Geen geldige pas-ID om weg te schrijven.' };
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  try {
    const NdefCtor = (window as unknown as { NDEFReader: new () => NdefReaderLike }).NDEFReader;
    const reader = new NdefCtor();
    await reader.write(
      {
        records: [{ recordType: 'text', data: `werkpay:${cleanUid}` }],
      },
      { signal: controller.signal }
    );
    return {
      success: true,
      message: `WerkPay NDEF-pas (${cleanUid}) succesvol naar NFC-tag geschreven!`,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { success: false, message: 'Tijd verstreken: geen NFC-tag tegen de telefoon gehouden.' };
    }
    return {
      success: false,
      message: err?.message || 'Kon NFC-tag niet beschrijven (controleer of de pas niet beveiligd/read-only is).',
    };
  } finally {
    window.clearTimeout(timeout);
  }
}
