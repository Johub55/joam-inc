import type {
  CustomReceiptPayload,
  GiftCard,
  Order,
  PosUser,
  ReceiptPrinterConfig,
  ReceiptStyleType,
} from '../types';
import { sanitizeBarcodeText } from './barcode';
import { isStaticDeploymentHost, markStaticBackendUnavailable } from './firebase';

export type ReceiptSizeId = '44mm' | '58mm' | '76mm' | '80mm' | 'a4';

export interface ReceiptSizePreset {
  id: ReceiptSizeId;
  label: string;
  shortLabel: string;
  paperWidthMm: number;
  printableWidthMm: number;
  printableDots: number;
  previewMaxWidthPx: number;
  escPosCols: number;
  pageCssSize: string;
  description: string;
}

export const RECEIPT_SIZE_PRESETS: Record<ReceiptSizeId, ReceiptSizePreset> = {
  '44mm': {
    id: '44mm',
    label: 'Smal 44mm (Compact)',
    shortLabel: '44mm',
    paperWidthMm: 44,
    printableWidthMm: 40,
    printableDots: 288,
    previewMaxWidthPx: 230,
    escPosCols: 24,
    pageCssSize: '44mm auto',
    description: '24 kolommen · Compacte rol',
  },
  '58mm': {
    id: '58mm',
    label: 'Mini 58mm (Pin/Mobiel)',
    shortLabel: '58mm',
    paperWidthMm: 58,
    printableWidthMm: 48,
    printableDots: 384,
    previewMaxWidthPx: 280,
    escPosCols: 30,
    pageCssSize: '58mm auto',
    description: '30 kolommen · 58mm rol',
  },
  '76mm': {
    id: '76mm',
    label: 'Middel 76mm (Keuken)',
    shortLabel: '76mm',
    paperWidthMm: 76,
    printableWidthMm: 68,
    printableDots: 504,
    previewMaxWidthPx: 340,
    escPosCols: 42,
    pageCssSize: '76mm auto',
    description: '42 kolommen · Horeca rol',
  },
  '80mm': {
    id: '80mm',
    label: 'Standaard 80mm (Kassa)',
    shortLabel: '80mm',
    paperWidthMm: 80,
    printableWidthMm: 72,
    printableDots: 576,
    previewMaxWidthPx: 370,
    escPosCols: 48,
    pageCssSize: '80mm auto',
    description: '48 kolommen · Standaard rol',
  },
  a4: {
    id: 'a4',
    label: 'Kantoor A4 (PDF / Factuur)',
    shortLabel: 'A4',
    paperWidthMm: 210,
    printableWidthMm: 185,
    printableDots: 576,
    previewMaxWidthPx: 540,
    escPosCols: 48,
    pageCssSize: 'A4 portrait',
    description: 'Volledige pagina / PDF',
  },
};

export const RECEIPT_SIZE_LIST: ReceiptSizePreset[] = [
  RECEIPT_SIZE_PRESETS['44mm'],
  RECEIPT_SIZE_PRESETS['58mm'],
  RECEIPT_SIZE_PRESETS['76mm'],
  RECEIPT_SIZE_PRESETS['80mm'],
  RECEIPT_SIZE_PRESETS['a4'],
];

const RECEIPT_SIZE_STORAGE_KEY = 'wd_receipt_size';

export function getSavedReceiptSize(): ReceiptSizeId {
  if (typeof window === 'undefined') return '80mm';
  try {
    const raw = localStorage.getItem(RECEIPT_SIZE_STORAGE_KEY) as ReceiptSizeId | null;
    if (raw && raw in RECEIPT_SIZE_PRESETS) return raw;
  } catch {}
  return '80mm';
}

export function setSavedReceiptSize(size: ReceiptSizeId): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(RECEIPT_SIZE_STORAGE_KEY, size);
  } catch {}
}

export const DEFAULT_RECEIPT_PRINTER_CONFIG: ReceiptPrinterConfig = {
  receiptSize: '80mm',
  receiptStyle: 'compact',
  printMode: 'auto_escpos',
  connectionType: 'serial',
  networkHost: '',
  networkPort: 9100,
  networkBridgeUrl: 'http://127.0.0.1:9109',
  autoConnectNetwork: true,
  baudRate: 9600,
  serialDataBits: 8,
  serialFlowControl: 'none',
  characterSet: 'ascii',
  autoReconnectSerial: true,
  feedLines: 2,
  cutPaper: true,
  compactText: true,
  leftOffsetCols: 0,
  autoPrintOnOrder: true,
  openCashDrawer: false,
  showReceiptPopup: true,
  hidePopupForBlockedAccounts: false,
  copies: 1,
  headerSubtitle: 'Filiaal #1',
  footerText: 'Bedankt!',
  showHeader: true,
  showFooter: false,
  showOrderType: true,
  showItemNotes: true,
  showCustomerInfo: true,
  showPaymentDetails: false,
  showOrderQr: true,
  orderQrText: '',
  antiSpamEnabled: true,
  antiSpamMaxPrintsPerWindow: 3,
  antiSpamWindowSec: 120,
  antiSpamMaxOrderItems: 10,
  antiSpamMaxCustomLines: 15,
  antiSpamMaxCustomChars: 500,
  printerHostMode: 'auto',
  preferredPrinterDeviceId: '',
  accountFilterMode: 'all',
  selectedAccounts: [],
  allowedPaymentMethods: ['workpay', 'cash', 'giftcard'],
};

export function resolveOrderTrackingUrl(
  orderNo: number | string,
  total: number = 0,
  customTemplate?: string
): string {
  const numStr = String(orderNo ?? '').trim();
  const totalStr = Number(total || 0).toFixed(2);
  const template = String(customTemplate || '').trim();
  const baseUrl =
    typeof window !== 'undefined' && window.location
      ? `${window.location.origin}${window.location.pathname}`
      : '';

  if (template) {
    return template
      .replace(/\{baseUrl\}/gi, baseUrl)
      .replace(/\{orderNo\}/gi, numStr)
      .replace(/\{total\}/gi, totalStr);
  }

  if (baseUrl) {
    return `${baseUrl}?screen=volgscherm&track=${encodeURIComponent(numStr)}`;
  }

  return `WERKPAY-BON #${numStr} | Totaal: EUR ${totalStr}`;
}

export function parseNetworkTarget(
  rawHost?: string,
  rawPort?: number | string
): { host: string; port: number } {
  let host = String(rawHost || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .trim();
  let port = Number(rawPort);
  const colonIdx = host.lastIndexOf(':');
  if (colonIdx > 0 && /^\d+$/.test(host.slice(colonIdx + 1))) {
    if (!Number.isFinite(port) || port <= 0) {
      port = Number(host.slice(colonIdx + 1));
    }
    host = host.slice(0, colonIdx);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    port = 9100;
  }
  return {
    host: host.slice(0, 128),
    port,
  };
}

export function normalizeReceiptPrinterConfig(raw: any): ReceiptPrinterConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const receiptSize: ReceiptSizeId =
    src.receiptSize && src.receiptSize in RECEIPT_SIZE_PRESETS
      ? src.receiptSize
      : DEFAULT_RECEIPT_PRINTER_CONFIG.receiptSize;
  const receiptStyle: ReceiptStyleType =
    src.receiptStyle === 'ultra_compact' || src.receiptStyle === 'compact' || src.receiptStyle === 'normal'
      ? src.receiptStyle
      : DEFAULT_RECEIPT_PRINTER_CONFIG.receiptStyle;
  const printMode =
    src.printMode === 'auto_escpos' || src.printMode === 'browser' || src.printMode === 'ask'
      ? src.printMode
      : DEFAULT_RECEIPT_PRINTER_CONFIG.printMode;
  const connectionType =
    src.connectionType === 'serial' ||
    src.connectionType === 'usb' ||
    src.connectionType === 'ble' ||
    src.connectionType === 'network' ||
    src.connectionType === 'browser'
      ? src.connectionType
      : DEFAULT_RECEIPT_PRINTER_CONFIG.connectionType;
  const parsedNet = parseNetworkTarget(src.networkHost, src.networkPort);
  const rawBridge = typeof src.networkBridgeUrl === 'string' ? src.networkBridgeUrl.trim().replace(/\/+$/, '') : '';
  const networkBridgeUrl = rawBridge ? rawBridge.slice(0, 160) : 'http://127.0.0.1:9109';
  const rawBaud = Number(src.baudRate);
  const baudRate = [9600, 19200, 38400, 57600, 115200].includes(rawBaud) ? rawBaud : 9600;
  const serialDataBits: 7 | 8 = Number(src.serialDataBits) === 7 ? 7 : 8;
  const serialFlowControl: 'none' | 'hardware' = src.serialFlowControl === 'hardware' ? 'hardware' : 'none';
  const characterSet: 'ascii' | 'pc858' = src.characterSet === 'pc858' ? 'pc858' : 'ascii';
  const rawFeed = Number(src.feedLines);
  const feedLines = Number.isFinite(rawFeed) ? Math.max(0, Math.min(5, Math.round(rawFeed))) : 2;
  const rawCopies = Number(src.copies);
  const copies = rawCopies >= 2 ? 2 : 1;

  const printerHostMode =
    src.printerHostMode === 'auto' || src.printerHostMode === 'specific' || src.printerHostMode === 'local_only'
      ? src.printerHostMode
      : 'auto';

  const accountFilterMode =
    src.accountFilterMode === 'all' ||
    src.accountFilterMode === 'only_selected' ||
    src.accountFilterMode === 'except_selected'
      ? src.accountFilterMode
      : 'all';

  const selectedAccounts: string[] = Array.isArray(src.selectedAccounts)
    ? Array.from(
        new Set<string>(
          src.selectedAccounts
            .map((a: any) => String(a || '').trim().toLowerCase())
            .filter(Boolean)
        )
      ).slice(0, 100)
    : [];

  const validMethods = new Set(['workpay', 'cash', 'giftcard']);
  const allowedPaymentMethods = Array.isArray(src.allowedPaymentMethods)
    ? (Array.from(
        new Set(src.allowedPaymentMethods.filter((m: any) => validMethods.has(m)))
      ) as Array<'workpay' | 'cash' | 'giftcard'>)
    : DEFAULT_RECEIPT_PRINTER_CONFIG.allowedPaymentMethods;

  return {
    receiptSize,
    receiptStyle,
    printMode,
    connectionType,
    networkHost: parsedNet.host,
    networkPort: parsedNet.port,
    networkBridgeUrl,
    autoConnectNetwork: src.autoConnectNetwork !== undefined ? Boolean(src.autoConnectNetwork) : true,
    baudRate,
    serialDataBits,
    serialFlowControl,
    characterSet,
    autoReconnectSerial: src.autoReconnectSerial !== undefined ? Boolean(src.autoReconnectSerial) : true,
    feedLines,
    cutPaper: src.cutPaper !== undefined ? Boolean(src.cutPaper) : true,
    compactText: src.compactText !== undefined ? Boolean(src.compactText) : true,
    leftOffsetCols: Number.isFinite(Number(src.leftOffsetCols))
      ? Math.max(-8, Math.min(6, Math.round(Number(src.leftOffsetCols))))
      : 0,
    autoPrintOnOrder: src.autoPrintOnOrder !== undefined ? Boolean(src.autoPrintOnOrder) : true,
    openCashDrawer: Boolean(src.openCashDrawer),
    showReceiptPopup: src.showReceiptPopup !== undefined ? Boolean(src.showReceiptPopup) : true,
    hidePopupForBlockedAccounts: Boolean(src.hidePopupForBlockedAccounts),
    copies,
    headerSubtitle:
      typeof src.headerSubtitle === 'string'
        ? src.headerSubtitle.trim().slice(0, 120)
        : DEFAULT_RECEIPT_PRINTER_CONFIG.headerSubtitle,
    footerText:
      typeof src.footerText === 'string'
        ? src.footerText.trim().slice(0, 160)
        : DEFAULT_RECEIPT_PRINTER_CONFIG.footerText,
    showHeader: src.showHeader !== undefined ? Boolean(src.showHeader) : true,
    showFooter: src.showFooter !== undefined ? Boolean(src.showFooter) : false,
    showOrderType: src.showOrderType !== undefined ? Boolean(src.showOrderType) : true,
    showItemNotes: src.showItemNotes !== undefined ? Boolean(src.showItemNotes) : true,
    showCustomerInfo: src.showCustomerInfo !== undefined ? Boolean(src.showCustomerInfo) : true,
    showPaymentDetails: src.showPaymentDetails !== undefined ? Boolean(src.showPaymentDetails) : false,
    showOrderQr: src.showOrderQr !== undefined ? Boolean(src.showOrderQr) : true,
    orderQrText:
      typeof src.orderQrText === 'string'
        ? src.orderQrText.trim().slice(0, 240)
        : '',
    antiSpamEnabled: src.antiSpamEnabled !== undefined ? Boolean(src.antiSpamEnabled) : true,
    antiSpamMaxPrintsPerWindow: Number.isFinite(Number(src.antiSpamMaxPrintsPerWindow))
      ? Math.max(1, Math.min(20, Math.round(Number(src.antiSpamMaxPrintsPerWindow))))
      : 3,
    antiSpamWindowSec: Number.isFinite(Number(src.antiSpamWindowSec))
      ? Math.max(30, Math.min(600, Math.round(Number(src.antiSpamWindowSec))))
      : 120,
    antiSpamMaxOrderItems: Number.isFinite(Number(src.antiSpamMaxOrderItems))
      ? Math.max(4, Math.min(100, Math.round(Number(src.antiSpamMaxOrderItems))))
      : 10,
    antiSpamMaxCustomLines: Number.isFinite(Number(src.antiSpamMaxCustomLines))
      ? Math.max(5, Math.min(60, Math.round(Number(src.antiSpamMaxCustomLines))))
      : 15,
    antiSpamMaxCustomChars: Number.isFinite(Number(src.antiSpamMaxCustomChars))
      ? Math.max(150, Math.min(3000, Math.round(Number(src.antiSpamMaxCustomChars))))
      : 500,
    printerHostMode,
    preferredPrinterDeviceId:
      typeof src.preferredPrinterDeviceId === 'string' ? src.preferredPrinterDeviceId.trim().slice(0, 128) : '',
    accountFilterMode,
    selectedAccounts,
    allowedPaymentMethods:
      allowedPaymentMethods.length > 0
        ? allowedPaymentMethods
        : DEFAULT_RECEIPT_PRINTER_CONFIG.allowedPaymentMethods,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : undefined,
  };
}

export function getAccountPrintKey(user: PosUser | null): string {
  const uname = user?.username?.trim().toLowerCase();
  return uname || 'gast';
}

export function canAccountPrintWithConfig(
  user: PosUser | null,
  paymentMethod: string | undefined,
  cfg: ReceiptPrinterConfig
): boolean {
  if (paymentMethod && Array.isArray(cfg.allowedPaymentMethods) && cfg.allowedPaymentMethods.length > 0) {
    if (!cfg.allowedPaymentMethods.includes(paymentMethod as any)) {
      return false;
    }
  }

  const key = getAccountPrintKey(user);
  const selected = new Set((cfg.selectedAccounts || []).map((a) => String(a || '').trim().toLowerCase()));

  if (cfg.accountFilterMode === 'only_selected') {
    return selected.has(key);
  }
  if (cfg.accountFilterMode === 'except_selected') {
    return !selected.has(key);
  }
  return true;
}

const USB_VENDOR_NAMES: Record<number, string> = {
  0x1a86: 'CH340 USB-Serieel',
  0x0403: 'FTDI USB-Serieel',
  0x10c4: 'CP210x USB-Serieel',
  0x067b: 'Prolific USB-Serieel',
  0x04b8: 'Epson Bonprinter',
  0x0519: 'Star Micronics',
  0x1d90: 'Citizen Bonprinter',
  0x1504: 'Bixolon Bonprinter',
  0x0fe6: 'ICS/POS Bonprinter',
  0x28e9: 'GD32 Thermische Printer',
  0x2e8a: 'Raspberry Pi Pico',
  0x2341: 'Arduino',
};

function describeUsbInfo(info?: { usbVendorId?: number; usbProductId?: number } | null): string {
  if (!info || !info.usbVendorId) return 'USB-Serieel Poort';
  const known = USB_VENDOR_NAMES[info.usbVendorId];
  const vidHex = info.usbVendorId.toString(16).toUpperCase().padStart(4, '0');
  const pidHex = (info.usbProductId || 0).toString(16).toUpperCase().padStart(4, '0');
  return known ? `${known} (${vidHex}:${pidHex})` : `USB-Serieel (${vidHex}:${pidHex})`;
}

function sanitizeAscii(text: string): string {
  return String(text || '')
    .replace(/€/g, 'EUR ')
    .replace(/[ëéèê]/g, 'e')
    .replace(/[ïíìî]/g, 'i')
    .replace(/[öóòô]/g, 'o')
    .replace(/[üúùû]/g, 'u')
    .replace(/[äáàâ]/g, 'a')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function encodeCp858Bytes(text: string): number[] {
  const cleaned = String(text || '').replace(/×/g, 'x').replace(/\s+/g, ' ').trim();
  const cpMap: Record<string, number> = {
    '€': 0xd5,
    é: 0x82,
    è: 0x8a,
    ê: 0x88,
    ë: 0x89,
    á: 0xa0,
    à: 0x85,
    â: 0x83,
    ä: 0x84,
    í: 0xa1,
    ì: 0x8d,
    î: 0x8c,
    ï: 0x8b,
    ó: 0xa2,
    ò: 0x95,
    ô: 0x93,
    ö: 0x94,
    ú: 0xa3,
    ù: 0x97,
    û: 0x96,
    ü: 0x81,
    ç: 0x87,
    ñ: 0xa4,
    '°': 0xf8,
  };
  const out: number[] = [];
  for (const ch of cleaned) {
    if (ch in cpMap) {
      out.push(cpMap[ch]);
    } else {
      const code = ch.charCodeAt(0);
      out.push(code >= 0x20 && code <= 0x7e ? code : 0x3f);
    }
  }
  return out;
}

function formatEurPlain(val: number, characterSet: 'ascii' | 'pc858' = 'ascii'): string {
  const num = Number(val || 0);
  const formatted = num.toFixed(2).replace('.', ',');
  return characterSet === 'pc858' ? `€${formatted}` : `EUR ${formatted}`;
}

function cleanTextForCharset(text: string, keepUnicode = false): string {
  if (!keepUnicode) return sanitizeAscii(text);
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function wrapTextLines(text: string, cols: number, keepUnicode = false): string[] {
  const safeCols = Math.max(8, cols);
  const clean = cleanTextForCharset(text, keepUnicode);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (w.length > safeCols) {
      if (cur) {
        lines.push(cur);
        cur = '';
      }
      for (let i = 0; i < w.length; i += safeCols) {
        const part = w.slice(i, i + safeCols);
        if (part.length === safeCols) {
          lines.push(part);
        } else {
          cur = part;
        }
      }
      continue;
    }
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= safeCols) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

class EscPosBuilder {
  private bytes: number[] = [];
  private usePc858: boolean = false;
  private baseLeftMarginDots: number = 0;

  constructor(characterSet: 'ascii' | 'pc858' = 'ascii') {
    this.usePc858 = characterSet === 'pc858';
  }

  public raw(...vals: number[]): this {
    this.bytes.push(...vals);
    return this;
  }

  public init(printableDots: number = 576, leftOffsetCols: number = 0): this {
    this.raw(0x1b, 0x40); // ESC @ (reset)
    this.raw(0x1b, 0x4d, 0x00); // ESC M 0 (Font A 12x24)
    this.raw(0x1b, 0x20, 0x00); // ESC SP 0 (geen extra tekenruimte)
    this.raw(0x1d, 0x21, 0x00); // GS ! 0 (normale tekengrootte 1x1)
    const hwMargin = leftOffsetCols > 0 ? Math.min(144, Math.round(leftOffsetCols) * 12) : 0;
    this.baseLeftMarginDots = hwMargin;
    this.raw(0x1d, 0x4c, hwMargin & 0xff, (hwMargin >> 8) & 0xff); // GS L nL nH
    const safeWidth = Math.max(240, Math.min(640, Math.round(printableDots)));
    this.raw(0x1d, 0x57, safeWidth & 0xff, (safeWidth >> 8) & 0xff); // GS W nL nH (werkelijke papierbreedte)
    if (this.usePc858) {
      this.raw(0x1b, 0x74, 19); // ESC t 19 (PC858 Euro)
    }
    return this;
  }

  public tightLineSpacing(tight: boolean): this {
    return tight ? this.raw(0x1b, 0x33, 22) : this.raw(0x1b, 0x32);
  }

  public align(mode: 'left' | 'center' | 'right'): this {
    const n = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    return this.raw(0x1b, 0x61, n);
  }

  public bold(on: boolean): this {
    return this.raw(0x1b, 0x45, on ? 1 : 0);
  }

  public size(doubleWidth: boolean, doubleHeight: boolean): this {
    const val = (doubleWidth ? 0x10 : 0) | (doubleHeight ? 0x01 : 0);
    return this.raw(0x1d, 0x21, val);
  }

  public line(text: string = ''): this {
    if (this.usePc858) {
      this.bytes.push(...encodeCp858Bytes(text));
    } else {
      const clean = sanitizeAscii(text);
      for (let i = 0; i < clean.length; i++) {
        this.bytes.push(clean.charCodeAt(i) & 0x7f);
      }
    }
    this.bytes.push(0x0a);
    return this;
  }

  // Software-centered line (uses ESC a 0 + spaces) so 58mm/narrow printers never shift text toward 80mm center
  public centeredLine(text: string, cols: number, offsetCols: number = 0, doubleWidth: boolean = false): this {
    const clean = cleanTextForCharset(text, this.usePc858).trim();
    const effCols = doubleWidth ? Math.max(8, Math.floor(cols / 2)) : cols;
    const negShift = offsetCols < 0 ? Math.round(offsetCols) : 0;
    const leftPad = Math.max(0, Math.floor((effCols - clean.length) / 2) + Math.floor(negShift / 2));
    this.align('left');
    return this.line(' '.repeat(leftPad) + clean);
  }

  public rightLine(text: string, cols: number, doubleWidth: boolean = false): this {
    const clean = cleanTextForCharset(text, this.usePc858).trim();
    const effCols = doubleWidth ? Math.max(8, Math.floor(cols / 2)) : cols;
    const leftPad = Math.max(0, effCols - clean.length);
    this.align('left');
    return this.line(' '.repeat(leftPad) + clean);
  }

  public feedAndCut(lines = 2, cutPaper = true): this {
    const safeLines = Math.max(0, Math.min(8, Math.round(lines)));
    for (let i = 0; i < safeLines; i++) {
      this.bytes.push(0x0a);
    }
    if (cutPaper) {
      this.raw(0x1d, 0x56, 66, 0); // GS V 66 0 (partial cut)
    }
    return this;
  }

  public barcode(rawCode: string, cols: number, offsetCols: number = 0, printableDots: number = 384): this {
    const clean = sanitizeBarcodeText(rawCode, cols <= 32 ? 20 : 32);
    if (!clean) return this;

    // Auto-select bar width so Code 128 stays well inside printable width without clipping on the right edge
    let moduleWidth = cols <= 24 || (cols <= 32 && clean.length > 10) ? 1 : 2;
    const estWidth = (mw: number) => (11 * (clean.length + 3) + 4) * mw;
    if (estWidth(moduleWidth) > printableDots - 16) {
      moduleWidth = 1;
    }
    const barWidthDots = estWidth(moduleWidth);
    const heightDots = cols <= 32 ? 54 : 68;
    const leftMarginDots = Math.max(
      0,
      Math.min(
        Math.max(0, printableDots - barWidthDots),
        Math.floor((printableDots - barWidthDots) / 2) + Math.round(offsetCols) * 12
      )
    );

    this.align('left')
      .raw(0x1d, 0x4c, leftMarginDots & 0xff, (leftMarginDots >> 8) & 0xff) // GS L barcode center offset
      .bold(false)
      .size(false, false)
      .raw(0x1d, 0x48, 0x02) // GS H 2: HRI human-readable text below barcode
      .raw(0x1d, 0x66, 0x01) // GS f 1: HRI Font B (compact)
      .raw(0x1d, 0x68, heightDots) // GS h: barcode height
      .raw(0x1d, 0x77, moduleWidth); // GS w: bar module width

    // GS k 73 n { B <data> (Code 128 Subset B)
    const dataBytes: number[] = [0x7b, 0x42];
    for (let i = 0; i < clean.length; i++) {
      const code = clean.charCodeAt(i);
      if (code >= 0x20 && code <= 0x7e) {
        dataBytes.push(code);
      }
    }
    if (dataBytes.length > 2) {
      this.raw(0x1d, 0x6b, 73, dataBytes.length, ...dataBytes);
      this.bytes.push(0x0a);
    }
    // Restore base margin & left align
    this.raw(0x1d, 0x4c, this.baseLeftMarginDots & 0xff, (this.baseLeftMarginDots >> 8) & 0xff);
    this.align('left');
    return this;
  }

  public qrCode(
    rawData: string,
    align: 'left' | 'center' | 'right' = 'center',
    cols: number = 48,
    offsetCols: number = 0
  ): this {
    const clean = String(rawData || '').trim().slice(0, 350);
    if (!clean) return this;

    const encodedBytes: number[] = [];
    if (typeof TextEncoder !== 'undefined') {
      const utf8 = new TextEncoder().encode(clean);
      for (let i = 0; i < utf8.length; i++) encodedBytes.push(utf8[i]);
    } else {
      for (let i = 0; i < clean.length; i++) encodedBytes.push(clean.charCodeAt(i) & 0xff);
    }
    if (encodedBytes.length === 0) return this;

    // Module size scaled cleanly to roll width
    const moduleSize = cols <= 26 ? 4 : cols <= 36 ? 5 : 6;
    const storeLen = encodedBytes.length + 3;
    const pL = storeLen & 0xff;
    const pH = (storeLen >> 8) & 0xff;

    // Centering on wide/offset strips or direct ESC a alignment
    if (align === 'center') {
      this.align('center');
    } else if (align === 'right') {
      this.align('right');
    } else {
      this.align('left');
    }
    if (offsetCols !== 0) {
      const shiftedDots = Math.max(0, this.baseLeftMarginDots);
      this.raw(0x1d, 0x4c, shiftedDots & 0xff, (shiftedDots >> 8) & 0xff);
    }

    // GS ( k <pL> <pH> cn fn [parameters]
    // 1. Select Model 2 (cn=49, fn=65)
    this.raw(0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
    // 2. Set module size (cn=49, fn=67)
    this.raw(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize);
    // 3. Set error correction level M (cn=49, fn=69, 49='1')
    this.raw(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
    // 4. Store symbol data (cn=49, fn=80)
    this.raw(0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30, ...encodedBytes);
    // 5. Print symbol (cn=49, fn=81)
    this.raw(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);
    this.bytes.push(0x0a);

    this.align('left');
    return this;
  }

  public openCashDrawer(): this {
    return this.raw(0x1b, 0x70, 0x00, 0x19, 0xfa);
  }

  public toUint8Array(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

function writeTwoColWrapped(
  b: EscPosBuilder,
  left: string,
  right: string,
  cols: number,
  keepUnicode: boolean
): void {
  const safeCols = Math.max(12, cols);
  const cleanL = cleanTextForCharset(left, keepUnicode);
  const cleanR = cleanTextForCharset(right, keepUnicode);

  if (!cleanR) {
    for (const l of wrapTextLines(cleanL, safeCols, keepUnicode)) {
      b.line(l);
    }
    return;
  }

  if (!cleanL) {
    const pad = Math.max(0, safeCols - cleanR.length);
    b.line(' '.repeat(pad) + cleanR.slice(0, safeCols));
    return;
  }

  if (cleanL.length + 1 + cleanR.length <= safeCols) {
    b.line(cleanL + ' '.repeat(safeCols - cleanL.length - cleanR.length) + cleanR);
    return;
  }

  const wrapped = wrapTextLines(cleanL, safeCols, keepUnicode);
  for (let i = 0; i < wrapped.length - 1; i++) {
    b.line(wrapped[i]);
  }
  const lastLine = wrapped[wrapped.length - 1] || '';
  if (lastLine.length + 1 + cleanR.length <= safeCols) {
    b.line(lastLine + ' '.repeat(safeCols - lastLine.length - cleanR.length) + cleanR);
  } else {
    b.line(lastLine);
    const pad = Math.max(0, safeCols - cleanR.length);
    b.line(' '.repeat(pad) + cleanR.slice(0, safeCols));
  }
}

export function buildEscPosReceiptBytes(
  order: Order,
  size: ReceiptSizeId = '80mm',
  options?: Partial<ReceiptPrinterConfig>
): Uint8Array {
  const preset = RECEIPT_SIZE_PRESETS[size] || RECEIPT_SIZE_PRESETS['80mm'];
  const offsetCols = Number.isFinite(Number(options?.leftOffsetCols))
    ? Math.max(-8, Math.min(6, Math.round(Number(options?.leftOffsetCols))))
    : 0;
  const cols = Math.max(16, preset.escPosCols + (offsetCols < 0 ? offsetCols : 0));
  const boldCols = cols <= 32 ? Math.max(16, cols - 1) : cols;
  const sep = '-'.repeat(cols);
  const dblSep = '='.repeat(cols);

  const style: ReceiptStyleType = options?.receiptStyle || 'compact';
  const isUltra = style === 'ultra_compact';
  const isNormal = style === 'normal';
  const charSet = options?.characterSet || 'ascii';
  const keepUnicode = charSet === 'pc858';
  const compactText = options?.compactText !== false;
  const feedLines = options?.feedLines !== undefined ? options.feedLines : isUltra ? 1 : isNormal ? 3 : 2;
  const cutPaper = options?.cutPaper !== false;

  const showHeader = options?.showHeader !== false;
  const showFooter = options?.showFooter !== undefined ? options.showFooter : isNormal;
  const showOrderType = options?.showOrderType !== false;
  const showItemNotes = options?.showItemNotes !== false;
  const showCustomerInfo = options?.showCustomerInfo !== false;
  const showPaymentDetails = options?.showPaymentDetails !== undefined ? options.showPaymentDetails : isNormal;

  const brandRaw = order.paymentMeta?.brandName || 'WERKDONALDS';
  const brand = cleanTextForCharset(brandRaw, keepUnicode).toUpperCase();
  const subtitle = cleanTextForCharset(options?.headerSubtitle || '', keepUnicode);
  const footer = cleanTextForCharset(options?.footerText || 'Bedankt!', keepUnicode);

  const orderTypeShort =
    order.orderType === 'dine_in' ? 'OPETEN' : order.orderType === 'delivery' ? 'BEZORG' : 'MEENEMEN';

  const b = new EscPosBuilder(charSet).init(preset.printableDots, offsetCols);

  if (options?.openCashDrawer) {
    b.openCashDrawer();
  }

  b.tightLineSpacing(isUltra);

  if (isUltra) {
    // Super korte bon: 1 kopregel + directe artikelen + totaal, volledig teruglopend op 58mm/44mm
    if (showHeader) {
      b.align('left').bold(true);
      writeTwoColWrapped(
        b,
        `${brand} #${order.no}`,
        showOrderType ? `${orderTypeShort} ${order.time || ''}`.trim() : order.time || '',
        boldCols,
        keepUnicode
      );
      b.bold(false);
    } else {
      b.align('left').bold(true);
      writeTwoColWrapped(
        b,
        `#${order.no}`,
        showOrderType ? orderTypeShort : order.time || '',
        boldCols,
        keepUnicode
      );
      b.bold(false);
    }
    if (showCustomerInfo && order.identifier) {
      for (const l of wrapTextLines(`Klant: ${order.identifier}`, cols, keepUnicode)) {
        b.line(l);
      }
    }
    b.line(sep);
  } else {
    // Compact of Normaal
    if (showHeader) {
      const useDoubleWidth = !compactText && cols >= 40;
      const headerWrapCols = useDoubleWidth ? Math.floor(cols / 2) : boldCols;
      b.bold(true).size(useDoubleWidth, !compactText);
      for (const bLine of wrapTextLines(brand, headerWrapCols, keepUnicode)) {
        b.centeredLine(bLine, cols, offsetCols, useDoubleWidth);
      }
      b.size(false, false).bold(false);
      if (subtitle && isNormal) {
        for (const sLine of wrapTextLines(subtitle, cols, keepUnicode)) {
          b.centeredLine(sLine, cols, offsetCols);
        }
      }
      const dateLine = `${order.time || ''} ${new Date(order.timestamp || Date.now()).toLocaleDateString('nl-NL')}`.trim();
      for (const dLine of wrapTextLines(dateLine, cols, keepUnicode)) {
        b.centeredLine(dLine, cols, offsetCols);
      }
      b.line(isNormal ? dblSep : sep);
    }

    b.align('left').bold(true);
    writeTwoColWrapped(b, `BON #${order.no}`, showOrderType ? orderTypeShort : '', boldCols, keepUnicode);
    b.bold(false);

    if (showCustomerInfo) {
      const del = order.paymentMeta?.deliveryInfo;
      if (order.orderType === 'delivery' && del && (del.name || del.street)) {
        b.bold(true);
        for (const l of wrapTextLines(`Bezorgen: ${del.name || '-'}`, cols, keepUnicode)) b.line(l);
        b.bold(false);
        const addrLine = `${del.street || ''} ${del.houseNumber || ''}`.trim();
        if (addrLine) {
          for (const l of wrapTextLines(`Adres: ${addrLine}`, cols, keepUnicode)) b.line(l);
        }
        const cityLine = `${del.postalCode || ''} ${del.city || ''}`.trim();
        if (cityLine) {
          for (const l of wrapTextLines(`Plaats: ${cityLine}`, cols, keepUnicode)) b.line(l);
        }
        if (del.phone) {
          for (const l of wrapTextLines(`Tel: ${del.phone}`, cols, keepUnicode)) b.line(l);
        }
        if (del.note) {
          for (const l of wrapTextLines(`Let op: ${del.note}`, cols, keepUnicode)) b.line(l);
        }
      } else if (order.identifier) {
        for (const l of wrapTextLines(`Klant: ${order.identifier}`, cols, keepUnicode)) {
          b.line(l);
        }
      }
    }
    b.line(sep);
  }

  // Items (op smalle rollen zoals 58mm/44mm normale dikte zodat bold niet buiten 384 dots valt, met automatische regelomloop)
  const boldItems = cols >= 40;
  for (const item of order.items) {
    const qtyName = `${item.qty}x ${item.name}`;
    const linePrice = formatEurPlain(item.price * item.qty, charSet);
    if (boldItems) b.bold(true);
    writeTwoColWrapped(b, qtyName, linePrice, cols, keepUnicode);
    if (boldItems) b.bold(false);

    if (showItemNotes && item.itemNote) {
      for (const noteLine of wrapTextLines(` > ${item.itemNote}`, cols, keepUnicode)) {
        b.line(noteLine);
      }
    }
  }

  b.line(sep);

  if (order.discount > 0) {
    writeTwoColWrapped(b, 'Korting:', `-${formatEurPlain(order.discount, charSet)}`, cols, keepUnicode);
  }

  b.bold(true)
    .size(false, !compactText && !isUltra);
  writeTwoColWrapped(b, 'TOTAAL', formatEurPlain(order.total, charSet), boldCols, keepUnicode);
  b.size(false, false).bold(false);

  if (showPaymentDetails) {
    b.line(sep);
    const methodLabel =
      order.paymentMethod === 'workpay'
        ? 'WerkPay'
        : order.paymentMethod === 'cash'
        ? 'Contant'
        : 'Cadeaubon';
    writeTwoColWrapped(b, 'Betaald:', methodLabel, cols, keepUnicode);
    if (order.paymentMeta?.account) {
      writeTwoColWrapped(b, 'Rekening:', `@${order.paymentMeta.account}`, cols, keepUnicode);
    }
    if (order.paymentMeta?.balance_after !== undefined) {
      writeTwoColWrapped(b, 'Saldo:', formatEurPlain(order.paymentMeta.balance_after, charSet), cols, keepUnicode);
    }
    if (order.paymentMeta?.change > 0) {
      writeTwoColWrapped(b, 'Wisselgeld:', formatEurPlain(order.paymentMeta.change, charSet), cols, keepUnicode);
    }
  }

  if (options?.showOrderQr !== false) {
    const qrPayload = resolveOrderTrackingUrl(order.no, order.total, options?.orderQrText);
    b.line(sep);
    b.qrCode(qrPayload, 'center', cols, offsetCols);
    b.centeredLine('Scan voor bon & live status', cols, offsetCols);
  }

  if (showFooter && footer) {
    b.line(isNormal ? dblSep : sep);
    for (const fLine of wrapTextLines(footer, cols, keepUnicode)) {
      b.centeredLine(fLine, cols, offsetCols);
    }
  }

  b.align('left').feedAndCut(feedLines, cutPaper);
  return b.toUint8Array();
}

export function buildEscPosTestPageBytes(
  size: ReceiptSizeId = '80mm',
  options?: Partial<ReceiptPrinterConfig>
): Uint8Array {
  const preset = RECEIPT_SIZE_PRESETS[size] || RECEIPT_SIZE_PRESETS['80mm'];
  const offsetCols = Number.isFinite(Number(options?.leftOffsetCols))
    ? Math.max(-8, Math.min(6, Math.round(Number(options?.leftOffsetCols))))
    : 0;
  const cols = Math.max(16, preset.escPosCols + (offsetCols < 0 ? offsetCols : 0));
  const charSet = options?.characterSet || 'ascii';
  const keepUnicode = charSet === 'pc858';
  const feedLines = options?.feedLines !== undefined ? options.feedLines : 2;
  const cutPaper = options?.cutPaper !== false;

  const b = new EscPosBuilder(charSet)
    .init(preset.printableDots, offsetCols)
    .tightLineSpacing(options?.receiptStyle === 'ultra_compact');

  b.bold(true)
    .centeredLine('WERKDONALDS POS - TEST', cols, offsetCols)
    .bold(false);
  writeTwoColWrapped(b, 'Formaat:', `${preset.shortLabel} (${cols} kol)`, cols, keepUnicode);
  writeTwoColWrapped(b, 'Verschuiving:', `${offsetCols >= 0 ? `+${offsetCols}` : offsetCols} kol`, cols, keepUnicode);
  writeTwoColWrapped(
    b,
    'Verbinding:',
    options?.connectionType === 'network' && options?.networkHost
      ? `${options.networkHost}`
      : `${options?.baudRate || 9600} baud`,
    cols,
    keepUnicode
  );
  b.line('-'.repeat(cols));
  writeTwoColWrapped(b, '1x Cheeseburger Menu Groot', formatEurPlain(8.5, charSet), cols, keepUnicode);
  b.line('-'.repeat(cols))
    .centeredLine('Breedte & uitlijning OK!', cols, offsetCols)
    .align('left')
    .feedAndCut(feedLines, cutPaper);

  return b.toUint8Array();
}

export function buildCustomEscPosReceiptBytes(
  payload: CustomReceiptPayload,
  size: ReceiptSizeId = '80mm',
  options?: Partial<ReceiptPrinterConfig>
): Uint8Array {
  const effectiveSize: ReceiptSizeId =
    payload.receiptSize && payload.receiptSize in RECEIPT_SIZE_PRESETS
      ? payload.receiptSize
      : size;
  const preset = RECEIPT_SIZE_PRESETS[effectiveSize] || RECEIPT_SIZE_PRESETS['80mm'];
  const offsetCols = Number.isFinite(Number(options?.leftOffsetCols))
    ? Math.max(-8, Math.min(6, Math.round(Number(options?.leftOffsetCols))))
    : 0;
  const cols = Math.max(16, preset.escPosCols + (offsetCols < 0 ? offsetCols : 0));
  const boldCols = cols <= 32 ? Math.max(16, cols - 1) : cols;
  const sep = '-'.repeat(cols);

  const charSet = options?.characterSet || 'ascii';
  const keepUnicode = charSet === 'pc858';
  const isUltra = options?.receiptStyle === 'ultra_compact';
  const feedLines =
    payload.feedLines !== undefined
      ? payload.feedLines
      : options?.feedLines !== undefined
      ? options.feedLines
      : 2;
  const cutPaper =
    payload.cutPaper !== undefined
      ? payload.cutPaper
      : options?.cutPaper !== false;

  const b = new EscPosBuilder(charSet)
    .init(preset.printableDots, offsetCols)
    .tightLineSpacing(isUltra);

  if (payload.openCashDrawer) {
    b.openCashDrawer();
  }

  let hasHeaderContent = false;
  if (payload.showTitle && payload.title && payload.title.trim()) {
    hasHeaderContent = true;
    const useDoubleWidth = cols >= 40;
    const headerCols = useDoubleWidth ? Math.floor(cols / 2) : boldCols;
    b.bold(true).size(useDoubleWidth, true);
    for (const tLine of wrapTextLines(payload.title, headerCols, keepUnicode)) {
      b.centeredLine(tLine, cols, offsetCols, useDoubleWidth);
    }
    b.size(false, false).bold(false);
  }

  if (payload.showTitle && payload.subtitle && payload.subtitle.trim()) {
    hasHeaderContent = true;
    for (const sLine of wrapTextLines(payload.subtitle, cols, keepUnicode)) {
      b.centeredLine(sLine, cols, offsetCols);
    }
  }

  if (payload.showTimestamp) {
    hasHeaderContent = true;
    const dt = new Date(payload.createdAt || Date.now());
    const stamp = `${dt.toLocaleDateString('nl-NL')} ${dt.toLocaleTimeString('nl-NL', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    for (const dLine of wrapTextLines(stamp, cols, keepUnicode)) {
      b.centeredLine(dLine, cols, offsetCols);
    }
  }

  if (hasHeaderContent) {
    b.align('left').line(sep);
  }

  const lines = Array.isArray(payload.lines) ? payload.lines : [];
  for (const item of lines) {
    if (!item) continue;
    if (item.type === 'separator') {
      b.align('left').bold(false).size(false, false).line(sep);
      continue;
    }
    if (item.type === 'spacer') {
      b.align('left').bold(false).size(false, false).line('');
      continue;
    }
    if (item.type === 'barcode') {
      b.barcode(item.text || '', cols, offsetCols, preset.printableDots);
      continue;
    }
    if (item.type === 'qr') {
      const qrAlign = item.align === 'left' || item.align === 'right' ? item.align : 'center';
      b.qrCode(item.text || '', qrAlign, cols, offsetCols);
      if (item.rightText && item.rightText.trim()) {
        for (const cLine of wrapTextLines(item.rightText.trim(), cols, keepUnicode)) {
          if (qrAlign === 'left') b.align('left').line(cLine);
          else if (qrAlign === 'right') b.rightLine(cLine, cols);
          else b.centeredLine(cLine, cols, offsetCols);
        }
      }
      continue;
    }
    if (item.type === 'two_col') {
      const useBold = Boolean(item.bold);
      const colLimit = useBold ? boldCols : cols;
      b.align('left').size(false, false).bold(useBold);
      writeTwoColWrapped(b, item.text || '', item.rightText || '', colLimit, keepUnicode);
      b.bold(false);
      continue;
    }

    // Standard / multiline free text block
    const align = item.align === 'center' || item.align === 'right' ? item.align : 'left';
    const isLarge = Boolean(item.large);
    const isBold = Boolean(item.bold) || isLarge;
    const useDoubleWidth = isLarge && cols >= 40;
    const lineCols = useDoubleWidth ? Math.floor(cols / 2) : isBold ? boldCols : cols;

    b.align('left').bold(isBold).size(useDoubleWidth, isLarge);
    const rawParagraphs = String(item.text || '').split(/\r?\n/);
    for (const para of rawParagraphs) {
      const trimmed = para.trim();
      if (!trimmed) {
        b.line('');
        continue;
      }
      const wrapped = wrapTextLines(trimmed, lineCols, keepUnicode);
      if (wrapped.length === 0) {
        b.line('');
      } else {
        for (const w of wrapped) {
          if (align === 'center') {
            b.centeredLine(w, cols, offsetCols, useDoubleWidth);
          } else if (align === 'right') {
            b.rightLine(w, cols, useDoubleWidth);
          } else {
            b.line(w);
          }
        }
      }
    }
    b.size(false, false).bold(false).align('left');
  }

  if (payload.showFooter && payload.footerText && payload.footerText.trim()) {
    b.align('left').line(sep);
    for (const fLine of wrapTextLines(payload.footerText, cols, keepUnicode)) {
      b.centeredLine(fLine, cols, offsetCols);
    }
  }

  b.align('left').feedAndCut(feedLines, cutPaper);
  return b.toUint8Array();
}

export function buildGiftCardReceiptPayload(
  card: Pick<GiftCard, 'code' | 'current_balance'> & {
    initial_balance?: number;
    recipient_name?: string;
    sender_name?: string;
    message?: string;
    notes?: string;
  },
  size?: ReceiptSizeId
): CustomReceiptPayload {
  const cleanCode = String(card.code || '').trim().toUpperCase();
  const balance = Number.isFinite(Number(card.current_balance))
    ? Number(card.current_balance)
    : Number(card.initial_balance || 0);
  const formattedAmt = `€ ${balance.toFixed(2).replace('.', ',')}`;

  const lines: CustomReceiptPayload['lines'] = [
    {
      id: `gc_amt_${Date.now()}`,
      type: 'text',
      text: formattedAmt,
      align: 'center',
      bold: true,
      large: true,
    },
    { id: `gc_sep1_${Date.now()}`, type: 'separator' },
    {
      id: `gc_bar_${Date.now()}`,
      type: 'barcode',
      text: cleanCode,
      align: 'center',
    },
    { id: `gc_sep2_${Date.now()}`, type: 'separator' },
    {
      id: `gc_code_${Date.now()}`,
      type: 'two_col',
      text: 'Code:',
      rightText: cleanCode,
      bold: true,
    },
  ];

  if (card.recipient_name?.trim()) {
    lines.push({
      id: `gc_rec_${Date.now()}`,
      type: 'two_col',
      text: 'Voor:',
      rightText: card.recipient_name.trim(),
      bold: false,
    });
  }
  if (card.sender_name?.trim()) {
    lines.push({
      id: `gc_snd_${Date.now()}`,
      type: 'two_col',
      text: 'Van:',
      rightText: card.sender_name.trim(),
      bold: false,
    });
  }
  if (card.message?.trim()) {
    lines.push({
      id: `gc_msg_${Date.now()}`,
      type: 'text',
      text: `"${card.message.trim()}"`,
      align: 'center',
      bold: false,
      large: false,
    });
  }

  lines.push({
    id: `gc_info_${Date.now()}`,
    type: 'text',
    text: 'Inwisselbaar aan de kassa & terminal',
    align: 'center',
    bold: false,
    large: false,
  });

  return {
    id: `giftcard_${cleanCode}_${Date.now()}`,
    title: 'WERKDONALDS CADEAUBON',
    subtitle: 'Waardebon / Gift Card',
    showTitle: true,
    showTimestamp: true,
    footerText: 'Scan barcode bij afrekenen',
    showFooter: true,
    receiptSize: size,
    cutPaper: true,
    feedLines: 2,
    openCashDrawer: false,
    lines,
    createdAt: Date.now(),
  };
}

export type ThermalTransportType = 'serial' | 'usb' | 'ble' | 'network' | null;

export interface ThermalPrinterConnectionInfo {
  connected: boolean;
  transport: ThermalTransportType;
  deviceName: string;
}

export interface PrinterCapabilities {
  hasWebSerial: boolean;
  hasWebUsb: boolean;
  hasWebBluetooth: boolean;
}

export interface LocalHardwareScanResult {
  supportsWebSerial: boolean;
  supportsWebUsb: boolean;
  supportsWebBle: boolean;
  hasPairedSerial: boolean;
  hasPairedUsb: boolean;
  pairedSerialLabel: string;
  networkBridgeOnline?: boolean;
  networkTarget?: string;
  connected: boolean;
  transport: ThermalTransportType;
  deviceName: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function getNetworkPrinterBridgeScript(
  defaultHost: string = '192.168.192.168',
  defaultPort: number = 9100
): string {
  const parsed = parseNetworkTarget(defaultHost || '192.168.192.168', defaultPort);
  const safeHost = parsed.host || '192.168.192.168';
  const safePort = parsed.port || 9100;
  return [
    '#!/usr/bin/env python3',
    'import base64, json, socket',
    'from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer',
    '',
    `DEFAULT_HOST = ${JSON.stringify(safeHost)}`,
    `DEFAULT_PORT = ${safePort}`,
    'BRIDGE_PORT = 9109',
    '',
    'class Handler(BaseHTTPRequestHandler):',
    '    def _cors(self):',
    "        self.send_header('Access-Control-Allow-Origin', '*')",
    "        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')",
    "        self.send_header('Access-Control-Allow-Headers', 'Content-Type')",
    "        self.send_header('Access-Control-Allow-Private-Network', 'true')",
    '    def _json(self, code, payload):',
    "        body = json.dumps(payload).encode('utf-8')",
    '        self.send_response(code)',
    '        self._cors()',
    "        self.send_header('Content-Type', 'application/json')",
    "        self.send_header('Content-Length', str(len(body)))",
    '        self.end_headers()',
    '        self.wfile.write(body)',
    '    def do_OPTIONS(self):',
    '        self.send_response(204)',
    '        self._cors()',
    '        self.end_headers()',
    '    def do_GET(self):',
    "        self._json(200, {'ok': True, 'bridge': 'werkpay-escpos', 'defaultHost': DEFAULT_HOST, 'defaultPort': DEFAULT_PORT})",
    '    def do_POST(self):',
    "        length = int(self.headers.get('Content-Length') or 0)",
    "        data = json.loads(self.rfile.read(length) or b'{}')",
    "        host = str(data.get('host') or DEFAULT_HOST).strip()",
    "        port = int(data.get('port') or DEFAULT_PORT)",
    "        if self.path == '/probe':",
    '            try:',
    '                with socket.create_connection((host, port), timeout=2.2):',
    "                    return self._json(200, {'ok': True, 'host': host, 'port': port})",
    '            except Exception as e:',
    "                return self._json(200, {'ok': False, 'host': host, 'port': port, 'error': str(e)})",
    "        if self.path == '/print':",
    '            try:',
    "                raw = base64.b64decode(data.get('dataBase64') or '')",
    '                with socket.create_connection((host, port), timeout=3.5) as s:',
    '                    s.sendall(raw)',
    "                return self._json(200, {'ok': True, 'host': host, 'port': port, 'bytesWritten': len(raw)})",
    '            except Exception as e:',
    "                return self._json(502, {'ok': False, 'host': host, 'port': port, 'error': str(e)})",
    "        self._json(404, {'ok': False, 'error': 'Not found'})",
    '    def log_message(self, fmt, *args):',
    '        pass',
    '',
    "print(f'WerkPay Printer Bridge actief op http://127.0.0.1:{BRIDGE_PORT} -> {DEFAULT_HOST}:{DEFAULT_PORT}', flush=True)",
    "ThreadingHTTPServer(('127.0.0.1', BRIDGE_PORT), Handler).serve_forever()",
  ].join('\n');
}

export function getNetworkPrinterBridgeCommand(
  defaultHost: string = '192.168.192.168',
  defaultPort: number = 9100
): string {
  const script = getNetworkPrinterBridgeScript(defaultHost, defaultPort);
  return `python3 - <<'EOF'\n${script}\nEOF`;
}

const THERMAL_BLE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
];

class ReceiptPrinterManager {
  private transport: ThermalTransportType = null;
  private deviceName: string = '';
  private isConnecting: boolean = false;
  private listeners: Set<(info: ThermalPrinterConnectionInfo) => void> = new Set();
  private serialListenersAttached: boolean = false;
  private usbListenersAttached: boolean = false;
  private writeQueue: Promise<void> = Promise.resolve();
  private lastSerialConfig: {
    baudRate: number;
    dataBits: 7 | 8;
    flowControl: 'none' | 'hardware';
  } = { baudRate: 9600, dataBits: 8, flowControl: 'none' };

  // Web Serial
  private serialPort: any = null;

  // Web USB
  private usbDevice: any = null;
  private usbInterfaceNumber: number = 0;
  private usbEndpointOut: number = 1;

  // Web Bluetooth
  private bleDevice: any = null;
  private bleCharacteristic: any = null;

  // LAN TCP Network Printer (via local Ubuntu/PC bridge or LAN backend server)
  private networkHost: string = '';
  private networkPort: number = 9100;
  private networkVia: 'bridge' | 'server' | null = null;
  private networkActiveBridgeUrl: string = 'http://127.0.0.1:9109';
  private networkBridgeOnline: boolean = false;

  public onConnectionChange(cb: (info: ThermalPrinterConnectionInfo) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emitChange(): void {
    const info = this.getConnectionInfo();
    this.listeners.forEach((cb) => {
      try {
        cb(info);
      } catch {}
    });
  }

  public getCapabilities(): PrinterCapabilities {
    if (typeof navigator === 'undefined') {
      return { hasWebSerial: false, hasWebUsb: false, hasWebBluetooth: false };
    }
    return {
      hasWebSerial: 'serial' in navigator,
      hasWebUsb: 'usb' in navigator,
      hasWebBluetooth: 'bluetooth' in navigator,
    };
  }

  public getConnectionInfo(): ThermalPrinterConnectionInfo {
    return {
      connected: this.transport !== null,
      transport: this.transport,
      deviceName: this.deviceName,
    };
  }

  public initSerialWatchers(
    autoReconnect: boolean,
    serialOpts?: { baudRate?: number; dataBits?: 7 | 8; flowControl?: 'none' | 'hardware' }
  ): void {
    this.lastSerialConfig = {
      baudRate: serialOpts?.baudRate || 9600,
      dataBits: serialOpts?.dataBits === 7 ? 7 : 8,
      flowControl: serialOpts?.flowControl === 'hardware' ? 'hardware' : 'none',
    };

    if (typeof navigator === 'undefined' || !('serial' in navigator)) return;
    const serial = (navigator as any).serial;
    if (!serial) return;

    if (!this.serialListenersAttached) {
      this.serialListenersAttached = true;
      try {
        serial.addEventListener('connect', async () => {
          if (!this.transport && this.lastSerialConfig) {
            await this.autoConnectKnownSerial(this.lastSerialConfig).catch(() => {});
          }
        });
        serial.addEventListener('disconnect', (ev: any) => {
          const discPort = ev?.target || ev?.port;
          if (this.transport === 'serial' && (!discPort || discPort === this.serialPort)) {
            this.serialPort = null;
            this.transport = null;
            this.deviceName = '';
            this.emitChange();
          }
        });
      } catch {}
    }

    if (autoReconnect && !this.transport) {
      this.autoConnectKnownSerial(this.lastSerialConfig).catch(() => {});
    }

    if (typeof navigator !== 'undefined' && 'usb' in navigator) {
      const usb = (navigator as any).usb;
      if (usb && !this.usbListenersAttached) {
        this.usbListenersAttached = true;
        try {
          usb.addEventListener('connect', async () => {
            if (!this.transport) {
              await this.autoConnectKnownUsb().catch(() => {});
            }
          });
          usb.addEventListener('disconnect', (ev: any) => {
            const discDev = ev?.device;
            if (this.transport === 'usb' && (!discDev || discDev === this.usbDevice)) {
              this.usbDevice = null;
              this.transport = null;
              this.deviceName = '';
              this.emitChange();
            }
          });
        } catch {}
      }
    }
  }

  public async checkBridgeHealth(bridgeUrl: string = 'http://127.0.0.1:9109'): Promise<boolean> {
    const clean = (bridgeUrl || 'http://127.0.0.1:9109').trim().replace(/\/+$/, '');
    const candidates = Array.from(new Set([clean, 'http://127.0.0.1:9109', 'http://localhost:9109'].filter(Boolean)));
    for (const base of candidates) {
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 900) : null;
        const res = await fetch(`${base}/health`, {
          method: 'GET',
          signal: controller?.signal,
        });
        if (timer) clearTimeout(timer);
        if (res.ok) {
          const json = await res.json().catch(() => null);
          if (json && json.ok) {
            this.networkBridgeOnline = true;
            this.networkActiveBridgeUrl = base;
            return true;
          }
        }
      } catch {}
    }
    this.networkBridgeOnline = false;
    return false;
  }

  public async scanHardware(bridgeUrl?: string): Promise<LocalHardwareScanResult> {
    const caps = this.getCapabilities();
    let hasPairedSerial = false;
    let hasPairedUsb = false;
    let pairedSerialLabel = '';

    try {
      if (caps.hasWebSerial) {
        const ports = await (navigator as any).serial.getPorts();
        if (Array.isArray(ports) && ports.length > 0) {
          hasPairedSerial = true;
          const info = typeof ports[0].getInfo === 'function' ? ports[0].getInfo() : null;
          pairedSerialLabel = describeUsbInfo(info);
        }
      }
    } catch {}

    try {
      if (caps.hasWebUsb) {
        const devices = await (navigator as any).usb.getDevices();
        if (Array.isArray(devices) && devices.length > 0) {
          hasPairedUsb = true;
        }
      }
    } catch {}

    await this.checkBridgeHealth(bridgeUrl || this.networkActiveBridgeUrl).catch(() => false);

    const conn = this.getConnectionInfo();
    return {
      supportsWebSerial: caps.hasWebSerial,
      supportsWebUsb: caps.hasWebUsb,
      supportsWebBle: caps.hasWebBluetooth,
      hasPairedSerial,
      hasPairedUsb,
      pairedSerialLabel,
      networkBridgeOnline: this.networkBridgeOnline,
      networkTarget: this.networkHost ? `${this.networkHost}:${this.networkPort}` : '',
      connected: conn.connected,
      transport: conn.transport,
      deviceName: conn.deviceName,
    };
  }

  public async autoConnectKnownSerial(opts?: {
    baudRate?: number;
    dataBits?: 7 | 8;
    flowControl?: 'none' | 'hardware';
  }): Promise<ThermalPrinterConnectionInfo | null> {
    if (typeof navigator === 'undefined' || !('serial' in navigator)) return null;
    if (this.transport === 'serial' && this.serialPort?.writable) {
      return this.getConnectionInfo();
    }
    if (this.transport === 'network') return null;
    if (this.isConnecting) return null;

    const baudRate = opts?.baudRate || this.lastSerialConfig.baudRate || 9600;
    const dataBits = opts?.dataBits === 7 ? 7 : (this.lastSerialConfig.dataBits || 8);
    const flowControl = opts?.flowControl || this.lastSerialConfig.flowControl || 'none';
    this.lastSerialConfig = { baudRate, dataBits, flowControl };

    const serial = (navigator as any).serial;
    if (!serial || typeof serial.getPorts !== 'function') return null;

    this.isConnecting = true;
    try {
      const ports = await serial.getPorts();
      if (!Array.isArray(ports) || ports.length === 0) return null;
      const port = ports[0];
      if (!port.readable && !port.writable) {
        await port.open({
          baudRate,
          dataBits,
          stopBits: 1,
          parity: 'none',
          flowControl,
        });
      }
      const info = typeof port.getInfo === 'function' ? port.getInfo() : null;
      this.serialPort = port;
      this.transport = 'serial';
      this.deviceName = `${describeUsbInfo(info)} (${baudRate} baud)`;
      this.emitChange();
      return this.getConnectionInfo();
    } catch {
      return null;
    } finally {
      this.isConnecting = false;
    }
  }

  private async openUsbDeviceHandle(device: any): Promise<ThermalPrinterConnectionInfo> {
    if (!device.opened) {
      await device.open();
    }
    if (!device.configuration) {
      await device.selectConfiguration(1);
    }

    let chosenInterface = 0;
    let chosenEndpointOut = 1;
    let found = false;

    const interfaces = device.configuration?.interfaces || [];
    for (const iface of interfaces) {
      for (const alt of iface.alternates || []) {
        const outEp = (alt.endpoints || []).find((ep: any) => ep.direction === 'out');
        if (outEp) {
          chosenInterface = iface.interfaceNumber;
          chosenEndpointOut = outEp.endpointNumber;
          found = true;
          break;
        }
      }
      if (found) break;
    }

    await device.claimInterface(chosenInterface);
    this.usbDevice = device;
    this.usbInterfaceNumber = chosenInterface;
    this.usbEndpointOut = chosenEndpointOut;
    this.transport = 'usb';
    this.deviceName = device.productName || 'USB Thermische Printer';
    this.emitChange();
    return this.getConnectionInfo();
  }

  public async autoConnectKnownUsb(): Promise<ThermalPrinterConnectionInfo | null> {
    if (typeof navigator === 'undefined' || !('usb' in navigator)) return null;
    if (this.transport === 'usb' && this.usbDevice?.opened) {
      return this.getConnectionInfo();
    }
    if (this.transport === 'network') return null;
    if (this.isConnecting) return null;

    const usb = (navigator as any).usb;
    if (!usb || typeof usb.getDevices !== 'function') return null;

    this.isConnecting = true;
    try {
      const devices = await usb.getDevices();
      if (!Array.isArray(devices) || devices.length === 0) return null;
      return await this.openUsbDeviceHandle(devices[0]);
    } catch {
      return null;
    } finally {
      this.isConnecting = false;
    }
  }

  private async probeNetworkInternal(
    host: string,
    port: number,
    bridgeUrl?: string
  ): Promise<{ ok: true; via: 'bridge' | 'server'; bridgeBase?: string } | { ok: false; error: string }> {
    const clean = (bridgeUrl || this.networkActiveBridgeUrl || 'http://127.0.0.1:9109').trim().replace(/\/+$/, '');
    const candidates = Array.from(new Set([clean, 'http://127.0.0.1:9109', 'http://localhost:9109'].filter(Boolean)));
    let bridgeTcpError = '';
    let bridgeWasReachable = false;

    for (const base of candidates) {
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 2600) : null;
        const res = await fetch(`${base}/probe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ host, port }),
          signal: controller?.signal,
        });
        if (timer) clearTimeout(timer);
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const json = await res.json();
          bridgeWasReachable = true;
          this.networkBridgeOnline = true;
          if (json?.ok) {
            return { ok: true, via: 'bridge', bridgeBase: base };
          }
          if (json?.error) {
            bridgeTcpError = String(json.error);
          }
        }
      } catch {
        // Bridge not active at this candidate URL
      }
    }

    if (!bridgeWasReachable) {
      this.networkBridgeOnline = false;
    }

    // Fallback: backend TCP probe (only when server backend exists, never on static GitHub Pages)
    if (!isStaticDeploymentHost()) {
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 2600) : null;
        const res = await fetch('/api/printer/tcp-probe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ host, port }),
          signal: controller?.signal,
        });
        if (timer) clearTimeout(timer);
        const ct = res.headers.get('content-type') || '';
        if (res.status === 404 || !ct.includes('application/json')) {
          markStaticBackendUnavailable();
        } else {
          const json = await res.json();
          if (json?.ok) {
            return { ok: true, via: 'server' };
          }
          if (bridgeTcpError) {
            return { ok: false, error: `Printer ${host}:${port} onbereikbaar via bridge (${bridgeTcpError}).` };
          }
          if (!bridgeWasReachable) {
            return {
              ok: false,
              error: `Cloud-server kan ${host}:${port} niet direct bereiken in je privé-netwerk. Start de Lokale Bridge op je Ubuntu-laptop (127.0.0.1:9109).`,
            };
          }
          return { ok: false, error: String(json?.error || `Kan ${host}:${port} niet bereiken.`) };
        }
      } catch {
        // Static build without backend API
      }
    }

    if (bridgeTcpError) {
      return { ok: false, error: `Printer ${host}:${port} weigerde verbinding: ${bridgeTcpError}` };
    }
    return {
      ok: false,
      error: `Geen lokale Printer Bridge actief op 127.0.0.1:9109. Start het bridge-commando in je terminal op ${host}.`,
    };
  }

  public async connectNetwork(
    rawHost: string,
    rawPort: number = 9100,
    bridgeUrl: string = 'http://127.0.0.1:9109'
  ): Promise<ThermalPrinterConnectionInfo> {
    const parsed = parseNetworkTarget(rawHost, rawPort);
    if (!parsed.host || !/^[a-zA-Z0-9._-]+$/.test(parsed.host)) {
      throw new Error('Vul een geldig printer IP-adres in (bijv. 192.168.192.168).');
    }

    await this.disconnect();
    const probe = await this.probeNetworkInternal(parsed.host, parsed.port, bridgeUrl);
    if (probe.ok === false) {
      throw new Error(probe.error);
    }

    this.networkHost = parsed.host;
    this.networkPort = parsed.port;
    this.networkVia = probe.via;
    if (probe.bridgeBase) {
      this.networkActiveBridgeUrl = probe.bridgeBase;
    }
    this.transport = 'network';
    this.deviceName = `Netwerkprinter (${parsed.host}:${parsed.port}${probe.via === 'bridge' ? ' via Bridge' : ''})`;
    this.emitChange();
    return this.getConnectionInfo();
  }

  public async autoConnectNetwork(opts?: {
    host?: string;
    port?: number;
    bridgeUrl?: string;
  }): Promise<ThermalPrinterConnectionInfo | null> {
    const parsed = parseNetworkTarget(opts?.host, opts?.port);
    if (!parsed.host) return null;
    if (
      this.transport === 'network' &&
      this.networkHost === parsed.host &&
      this.networkPort === parsed.port
    ) {
      return this.getConnectionInfo();
    }
    if (this.transport || this.isConnecting) return null;

    this.isConnecting = true;
    try {
      const probe = await this.probeNetworkInternal(parsed.host, parsed.port, opts?.bridgeUrl);
      if (!probe.ok) return null;
      this.networkHost = parsed.host;
      this.networkPort = parsed.port;
      this.networkVia = probe.via;
      if (probe.bridgeBase) {
        this.networkActiveBridgeUrl = probe.bridgeBase;
      }
      this.transport = 'network';
      this.deviceName = `Netwerkprinter (${parsed.host}:${parsed.port}${probe.via === 'bridge' ? ' via Bridge' : ''})`;
      this.emitChange();
      return this.getConnectionInfo();
    } catch {
      return null;
    } finally {
      this.isConnecting = false;
    }
  }

  public async disconnect(): Promise<void> {
    try {
      if (this.serialPort) {
        await this.serialPort.close();
      }
    } catch {}
    try {
      if (this.usbDevice) {
        await this.usbDevice.close();
      }
    } catch {}
    try {
      if (this.bleDevice?.gatt?.connected) {
        this.bleDevice.gatt.disconnect();
      }
    } catch {}

    this.serialPort = null;
    this.usbDevice = null;
    this.bleDevice = null;
    this.bleCharacteristic = null;
    this.networkHost = '';
    this.networkPort = 9100;
    this.networkVia = null;
    this.transport = null;
    this.deviceName = '';
    this.emitChange();
  }

  public async connectSerial(
    baudRate: number = 9600,
    serialOpts?: { dataBits?: 7 | 8; flowControl?: 'none' | 'hardware' }
  ): Promise<ThermalPrinterConnectionInfo> {
    const serial = (navigator as any).serial;
    if (!serial) {
      throw new Error('USB-Serieel (Web Serial) werkt in Chrome / Edge / Android Chromium.');
    }
    const dataBits = serialOpts?.dataBits === 7 ? 7 : 8;
    const flowControl = serialOpts?.flowControl === 'hardware' ? 'hardware' : 'none';
    this.lastSerialConfig = { baudRate, dataBits, flowControl };

    await this.disconnect();
    const port = await serial.requestPort();
    await port.open({
      baudRate,
      dataBits,
      stopBits: 1,
      parity: 'none',
      flowControl,
    });
    const info = typeof port.getInfo === 'function' ? port.getInfo() : null;
    this.serialPort = port;
    this.transport = 'serial';
    this.deviceName = `${describeUsbInfo(info)} (${baudRate} baud)`;
    this.emitChange();
    return this.getConnectionInfo();
  }

  public async connectUsb(): Promise<ThermalPrinterConnectionInfo> {
    const usb = (navigator as any).usb;
    if (!usb) {
      throw new Error('WebUSB wordt alleen ondersteund in Chrome / Edge via HTTPS.');
    }
    await this.disconnect();

    const device = await usb.requestDevice({ filters: [] });
    return await this.openUsbDeviceHandle(device);
  }

  public async connectBle(): Promise<ThermalPrinterConnectionInfo> {
    const bluetooth = (navigator as any).bluetooth;
    if (!bluetooth) {
      throw new Error('Web Bluetooth wordt niet ondersteund in deze browser.');
    }
    await this.disconnect();

    const device = await bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: THERMAL_BLE_SERVICES,
    });
    const server = await device.gatt.connect();
    let writableChar: any = null;

    for (const svcUuid of THERMAL_BLE_SERVICES) {
      try {
        const service = await server.getPrimaryService(svcUuid);
        const chars = await service.getCharacteristics();
        const foundChar = chars.find(
          (c: any) => c.properties?.write || c.properties?.writeWithoutResponse
        );
        if (foundChar) {
          writableChar = foundChar;
          break;
        }
      } catch {
        // try next BLE printer service
      }
    }

    if (!writableChar) {
      try {
        device.gatt.disconnect();
      } catch {}
      throw new Error('Geen Bluetooth ESC/POS kanaal gevonden.');
    }

    this.bleDevice = device;
    this.bleCharacteristic = writableChar;
    this.transport = 'ble';
    this.deviceName = device.name || 'Bluetooth Bonprinter';
    this.emitChange();
    return this.getConnectionInfo();
  }

  private enqueuePrint<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(task, task);
    this.writeQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async writeSerialChunked(bytes: Uint8Array): Promise<void> {
    if (!this.serialPort?.writable) {
      throw new Error('Seriële poort is niet schrijfbaar.');
    }
    const writer = this.serialPort.writable.getWriter();
    const chunkSize = 256;
    try {
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.slice(i, i + chunkSize);
        if (writer.ready) {
          await writer.ready.catch(() => {});
        }
        await writer.write(chunk);
        if (i + chunkSize < bytes.length) {
          await new Promise((r) => setTimeout(r, 10));
        }
      }
    } finally {
      try {
        writer.releaseLock();
      } catch {}
    }
  }

  private async writeUsbChunked(bytes: Uint8Array): Promise<void> {
    if (!this.usbDevice) {
      throw new Error('USB printer is niet verbonden.');
    }
    if (!this.usbDevice.opened) {
      await this.openUsbDeviceHandle(this.usbDevice);
    }
    const chunkSize = 512;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const chunk = bytes.slice(i, i + chunkSize);
      const res = await this.usbDevice.transferOut(this.usbEndpointOut, chunk);
      if (res && res.status && res.status !== 'ok') {
        throw new Error(`USB transfer mislukt (${res.status}).`);
      }
      if (i + chunkSize < bytes.length) {
        await new Promise((r) => setTimeout(r, 8));
      }
    }
  }

  private async writeRawOnce(bytes: Uint8Array): Promise<void> {
    if (!this.transport) {
      await this.autoConnectKnownSerial(this.lastSerialConfig).catch(() => null);
      if (!this.transport) {
        await this.autoConnectKnownUsb().catch(() => null);
      }
    }

    if (!this.transport) {
      throw new Error('Geen bonprinter verbonden. Koppel eerst via Netwerk IP, USB-Serieel, WebUSB of Bluetooth.');
    }

    if (this.transport === 'network' && this.networkHost) {
      const dataBase64 = uint8ToBase64(bytes);
      const endpoint =
        this.networkVia === 'bridge'
          ? `${this.networkActiveBridgeUrl}/print`
          : '/api/printer/tcp-print';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: this.networkHost,
          port: this.networkPort || 9100,
          dataBase64,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || `Printen naar ${this.networkHost}:${this.networkPort} mislukt.`);
      }
      return;
    }

    if (this.transport === 'serial') {
      try {
        await this.writeSerialChunked(bytes);
        return;
      } catch {
        // Automatisch 1x herstellen als de USB-seriële poort kort wegviel
        try {
          await this.serialPort?.close?.();
        } catch {}
        this.serialPort = null;
        this.transport = null;
        const reconnected = await this.autoConnectKnownSerial(this.lastSerialConfig);
        if (reconnected) {
          await this.writeSerialChunked(bytes);
          return;
        }
        throw new Error('Seriële bonprinter verbinding verbroken. Controleer kabel en verbind opnieuw.');
      }
    }

    if (this.transport === 'usb') {
      try {
        await this.writeUsbChunked(bytes);
        return;
      } catch {
        try {
          await this.usbDevice?.close?.();
        } catch {}
        this.usbDevice = null;
        this.transport = null;
        const reconnected = await this.autoConnectKnownUsb();
        if (reconnected) {
          await this.writeUsbChunked(bytes);
          return;
        }
        throw new Error('USB bonprinter verbinding verbroken. Controleer kabel en verbind opnieuw.');
      }
    }

    if (this.transport === 'ble' && this.bleCharacteristic) {
      const chunkSize = 20;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.slice(i, i + chunkSize);
        if (this.bleCharacteristic.properties?.writeWithoutResponse) {
          await this.bleCharacteristic.writeValueWithoutResponse(chunk);
        } else {
          await this.bleCharacteristic.writeValue(chunk);
        }
        await new Promise((r) => setTimeout(r, 12));
      }
      return;
    }

    throw new Error('Printerverbinding is verbroken. Maak opnieuw verbinding.');
  }

  public writeRaw(bytes: Uint8Array): Promise<void> {
    return this.enqueuePrint(() => this.writeRawOnce(bytes));
  }

  public async printOrder(
    order: Order,
    size: ReceiptSizeId = '80mm',
    options?: Partial<ReceiptPrinterConfig>
  ): Promise<void> {
    const copies = options?.copies && options.copies >= 2 ? 2 : 1;
    for (let i = 0; i < copies; i++) {
      const bytes = buildEscPosReceiptBytes(order, size, {
        ...options,
        openCashDrawer: i === 0 ? options?.openCashDrawer : false,
      });
      await this.writeRaw(bytes);
    }
  }

  public async printCustomReceipt(
    payload: CustomReceiptPayload,
    size: ReceiptSizeId = '80mm',
    options?: Partial<ReceiptPrinterConfig>
  ): Promise<void> {
    const bytes = buildCustomEscPosReceiptBytes(payload, size, options);
    await this.writeRaw(bytes);
  }

  public async printTestPage(
    size: ReceiptSizeId = '80mm',
    options?: Partial<ReceiptPrinterConfig>
  ): Promise<void> {
    const bytes = buildEscPosTestPageBytes(size, options);
    await this.writeRaw(bytes);
  }

  public async openCashDrawerOnly(): Promise<void> {
    const bytes = new EscPosBuilder().init().openCashDrawer().toUint8Array();
    await this.writeRaw(bytes);
  }
}

export const receiptPrinter = new ReceiptPrinterManager();
