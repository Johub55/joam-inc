import type {
  Order,
  PosUser,
  ReceiptPrinterConfig,
  ReceiptStyleType,
} from '../types';

export type ReceiptSizeId = '44mm' | '58mm' | '76mm' | '80mm' | 'a4';

export interface ReceiptSizePreset {
  id: ReceiptSizeId;
  label: string;
  shortLabel: string;
  paperWidthMm: number;
  printableWidthMm: number;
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
    previewMaxWidthPx: 280,
    escPosCols: 32,
    pageCssSize: '58mm auto',
    description: '32 kolommen · USB/BT rol',
  },
  '76mm': {
    id: '76mm',
    label: 'Middel 76mm (Keuken)',
    shortLabel: '76mm',
    paperWidthMm: 76,
    printableWidthMm: 68,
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
  baudRate: 9600,
  serialDataBits: 8,
  serialFlowControl: 'none',
  characterSet: 'ascii',
  autoReconnectSerial: true,
  feedLines: 2,
  cutPaper: true,
  compactText: true,
  autoPrintOnOrder: false,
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
  printerHostMode: 'auto',
  preferredPrinterDeviceId: '',
  accountFilterMode: 'all',
  selectedAccounts: [],
  allowedPaymentMethods: ['workpay', 'cash', 'giftcard'],
};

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
    src.connectionType === 'browser'
      ? src.connectionType
      : DEFAULT_RECEIPT_PRINTER_CONFIG.connectionType;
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
    baudRate,
    serialDataBits,
    serialFlowControl,
    characterSet,
    autoReconnectSerial: src.autoReconnectSerial !== undefined ? Boolean(src.autoReconnectSerial) : true,
    feedLines,
    cutPaper: src.cutPaper !== undefined ? Boolean(src.cutPaper) : true,
    compactText: src.compactText !== undefined ? Boolean(src.compactText) : true,
    autoPrintOnOrder: Boolean(src.autoPrintOnOrder),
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

function formatTwoColLine(left: string, right: string, cols: number): string {
  const cleanL = sanitizeAscii(left);
  const cleanR = sanitizeAscii(right);
  const minGap = 1;
  if (cleanL.length + cleanR.length + minGap <= cols) {
    return cleanL + ' '.repeat(cols - cleanL.length - cleanR.length) + cleanR;
  }
  const maxLeft = Math.max(4, cols - cleanR.length - minGap);
  const truncLeft = cleanL.slice(0, maxLeft);
  const pad = Math.max(1, cols - truncLeft.length - cleanR.length);
  return truncLeft + ' '.repeat(pad) + cleanR;
}

function formatTwoColRaw(left: string, right: string, cols: number): string {
  const cleanL = String(left || '').replace(/\s+/g, ' ').trim();
  const cleanR = String(right || '').replace(/\s+/g, ' ').trim();
  const minGap = 1;
  if (cleanL.length + cleanR.length + minGap <= cols) {
    return cleanL + ' '.repeat(cols - cleanL.length - cleanR.length) + cleanR;
  }
  const maxLeft = Math.max(4, cols - cleanR.length - minGap);
  const truncLeft = cleanL.slice(0, maxLeft);
  const pad = Math.max(1, cols - truncLeft.length - cleanR.length);
  return truncLeft + ' '.repeat(pad) + cleanR;
}

function wrapTextLines(text: string, cols: number, keepUnicode = false): string[] {
  const clean = keepUnicode ? String(text || '').replace(/\s+/g, ' ').trim() : sanitizeAscii(text);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w.slice(0, cols);
    } else if (cur.length + 1 + w.length <= cols) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w.slice(0, cols);
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

class EscPosBuilder {
  private bytes: number[] = [];
  private usePc858: boolean = false;

  constructor(characterSet: 'ascii' | 'pc858' = 'ascii') {
    this.usePc858 = characterSet === 'pc858';
  }

  public raw(...vals: number[]): this {
    this.bytes.push(...vals);
    return this;
  }

  public init(): this {
    this.raw(0x1b, 0x40); // ESC @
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

  public openCashDrawer(): this {
    return this.raw(0x1b, 0x70, 0x00, 0x19, 0xfa);
  }

  public toUint8Array(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

export function buildEscPosReceiptBytes(
  order: Order,
  size: ReceiptSizeId = '80mm',
  options?: Partial<ReceiptPrinterConfig>
): Uint8Array {
  const preset = RECEIPT_SIZE_PRESETS[size] || RECEIPT_SIZE_PRESETS['80mm'];
  const cols = preset.escPosCols;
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
  const brand = (keepUnicode ? brandRaw : sanitizeAscii(brandRaw)).toUpperCase();
  const subtitle = keepUnicode ? (options?.headerSubtitle || '').trim() : sanitizeAscii(options?.headerSubtitle || '');
  const footer = keepUnicode
    ? (options?.footerText || `Bedankt!`).trim()
    : sanitizeAscii(options?.footerText || 'Bedankt!');

  const orderTypeShort =
    order.orderType === 'dine_in' ? 'OPETEN' : order.orderType === 'delivery' ? 'BEZORG' : 'MEENEMEN';

  const b = new EscPosBuilder(charSet).init();

  if (options?.openCashDrawer) {
    b.openCashDrawer();
  }

  b.tightLineSpacing(isUltra);

  if (isUltra) {
    // Super korte bon: 1 kopregel + directe artikelen + totaal, ~4-6 cm papier
    if (showHeader) {
      b.align('left').bold(true).line(
        formatTwoColRaw(
          `${brand} #${order.no}`,
          showOrderType ? `${orderTypeShort} ${order.time || ''}`.trim() : order.time || '',
          cols
        )
      ).bold(false);
    } else {
      b.align('left').bold(true).line(
        formatTwoColRaw(`#${order.no}`, showOrderType ? orderTypeShort : order.time || '', cols)
      ).bold(false);
    }
    if (showCustomerInfo && order.identifier) {
      b.line(`Klant: ${order.identifier}`);
    }
    b.line(sep);
  } else {
    // Compact of Normaal
    if (showHeader) {
      b.align('center')
        .bold(true)
        .size(!compactText && cols >= 32, !compactText)
        .line(brand)
        .size(false, false)
        .bold(false);
      if (subtitle && isNormal) {
        b.line(subtitle);
      }
      b.line(`${order.time || ''} ${new Date(order.timestamp || Date.now()).toLocaleDateString('nl-NL')}`);
      b.line(isNormal ? dblSep : sep);
    }

    b.align('left')
      .bold(true)
      .line(formatTwoColRaw(`BON #${order.no}`, showOrderType ? orderTypeShort : '', cols))
      .bold(false);

    if (showCustomerInfo && order.identifier) {
      for (const l of wrapTextLines(`Klant: ${order.identifier}`, cols, keepUnicode)) {
        b.line(l);
      }
    }
    b.line(sep);
  }

  // Items
  for (const item of order.items) {
    const qtyName = `${item.qty}x ${item.name}`;
    const linePrice = formatEurPlain(item.price * item.qty, charSet);
    b.bold(true).line(formatTwoColRaw(qtyName, linePrice, cols)).bold(false);

    if (showItemNotes && item.itemNote) {
      for (const noteLine of wrapTextLines(` > ${item.itemNote}`, cols, keepUnicode)) {
        b.line(noteLine);
      }
    }
  }

  b.line(sep);

  if (order.discount > 0) {
    b.line(formatTwoColRaw('Korting:', `-${formatEurPlain(order.discount, charSet)}`, cols));
  }

  b.bold(true)
    .size(false, !compactText && !isUltra)
    .line(formatTwoColRaw('TOTAAL', formatEurPlain(order.total, charSet), cols))
    .size(false, false)
    .bold(false);

  if (showPaymentDetails) {
    b.line(sep);
    const methodLabel =
      order.paymentMethod === 'workpay'
        ? 'WerkPay'
        : order.paymentMethod === 'cash'
        ? 'Contant'
        : 'Cadeaubon';
    b.line(formatTwoColRaw('Betaald:', methodLabel, cols));
    if (order.paymentMeta?.account) {
      b.line(formatTwoColRaw('Rekening:', `@${order.paymentMeta.account}`, cols));
    }
    if (order.paymentMeta?.balance_after !== undefined) {
      b.line(formatTwoColRaw('Saldo:', formatEurPlain(order.paymentMeta.balance_after, charSet), cols));
    }
    if (order.paymentMeta?.change > 0) {
      b.line(formatTwoColRaw('Wisselgeld:', formatEurPlain(order.paymentMeta.change, charSet), cols));
    }
  }

  if (showFooter && footer) {
    b.line(isNormal ? dblSep : sep).align('center');
    for (const fLine of wrapTextLines(footer, cols, keepUnicode)) {
      b.line(fLine);
    }
  }

  b.feedAndCut(feedLines, cutPaper);
  return b.toUint8Array();
}

export function buildEscPosTestPageBytes(
  size: ReceiptSizeId = '80mm',
  options?: Partial<ReceiptPrinterConfig>
): Uint8Array {
  const preset = RECEIPT_SIZE_PRESETS[size] || RECEIPT_SIZE_PRESETS['80mm'];
  const cols = preset.escPosCols;
  const charSet = options?.characterSet || 'ascii';
  const feedLines = options?.feedLines !== undefined ? options.feedLines : 2;
  const cutPaper = options?.cutPaper !== false;

  const b = new EscPosBuilder(charSet).init().tightLineSpacing(options?.receiptStyle === 'ultra_compact');

  b.align('center')
    .bold(true)
    .line('WERKDONALDS POS - TEST')
    .bold(false)
    .align('left')
    .line(formatTwoColLine('Formaat:', preset.shortLabel, cols))
    .line(formatTwoColLine('Stijl:', options?.receiptStyle || 'compact', cols))
    .line(formatTwoColLine('USB Baud:', `${options?.baudRate || 9600}`, cols))
    .line('-'.repeat(cols))
    .align('center')
    .line('Kort & scherp OK!')
    .feedAndCut(feedLines, cutPaper);

  return b.toUint8Array();
}

export type ThermalTransportType = 'serial' | 'usb' | 'ble' | null;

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
  connected: boolean;
  transport: ThermalTransportType;
  deviceName: string;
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
  }

  public async scanHardware(): Promise<LocalHardwareScanResult> {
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

    const conn = this.getConnectionInfo();
    return {
      supportsWebSerial: caps.hasWebSerial,
      supportsWebUsb: caps.hasWebUsb,
      supportsWebBle: caps.hasWebBluetooth,
      hasPairedSerial,
      hasPairedUsb,
      pairedSerialLabel,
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
    await device.open();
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

  public async writeRaw(bytes: Uint8Array): Promise<void> {
    if (!this.transport) {
      throw new Error('Geen bonprinter verbonden. Koppel eerst via USB-Serieel, WebUSB of Bluetooth.');
    }

    if (this.transport === 'serial' && this.serialPort?.writable) {
      const writer = this.serialPort.writable.getWriter();
      try {
        await writer.write(bytes);
      } finally {
        writer.releaseLock();
      }
      return;
    }

    if (this.transport === 'usb' && this.usbDevice) {
      await this.usbDevice.transferOut(this.usbEndpointOut, bytes);
      return;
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
