import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { euro } from '../../services/store';
import { showToast } from '../../services/appToast';
import { getStatusMeta } from '../../services/orderStatus';
import {
  RECEIPT_SIZE_LIST,
  RECEIPT_SIZE_PRESETS,
  ReceiptSizeId,
  receiptPrinter,
} from '../../services/receiptPrinter';
import type {
  CustomReceiptLine,
  CustomReceiptPayload,
  Order,
  SavedCustomReceiptTemplate,
} from '../../types';
import { BarcodeGraphic } from './BarcodeGraphic';
import { QrCodeGraphic } from './QrCodeGraphic';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Barcode,
  Cable,
  Check,
  Copy,
  Eye,
  FileText,
  FolderOpen,
  Minus,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RotateCcw,
  Save,
  Scissors,
  Search,
  Trash2,
  Wifi,
  Zap,
} from 'lucide-react';

const TEMPLATES_STORAGE_KEY = 'wd_custom_receipt_templates_v1';
const HISTORY_STORAGE_KEY = 'wd_custom_receipt_history_v1';

const makeLineId = () => `ln_${Date.now()}_${Math.floor(Math.random() * 100000)}`;

interface BuiltinPreset {
  id: string;
  label: string;
  description: string;
  payload: Omit<CustomReceiptPayload, 'id' | 'createdAt'>;
}

interface TeLaatFields {
  naamLeerling: string;
  leerlingnummer: string;
  klas: string;
  lesuur: string;
  statusText: string;
  aantalKeer: string;
  includeEmptyStudentFields: boolean;
  timestampMs: number;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function formatDutchLongDate(ms: number): string {
  const d = new Date(ms);
  return new Intl.DateTimeFormat('nl-NL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

function formatTeLaatTimestamp(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()} ${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function getDefaultTeLaatFields(timestampMs = Date.now()): TeLaatFields {
  return {
    naamLeerling: '',
    leerlingnummer: '',
    klas: '',
    lesuur: '1',
    statusText: 'Ongeldig te laat',
    aantalKeer: '1',
    includeEmptyStudentFields: false,
    timestampMs,
  };
}

function buildTeLaatPayload(
  fields: TeLaatFields
): Omit<CustomReceiptPayload, 'id' | 'createdAt'> {
  const detailLines: string[] = [];
  const naam = fields.naamLeerling.trim();
  const nummer = fields.leerlingnummer.trim();
  const klas = fields.klas.trim();
  const lesuur = fields.lesuur.trim();
  const status = fields.statusText.trim() || 'Ongeldig te laat';
  const aantal = fields.aantalKeer.trim();

  if (naam || fields.includeEmptyStudentFields) {
    detailLines.push(`Naam leerling: ${naam}`.trimEnd());
  }
  if (nummer || fields.includeEmptyStudentFields) {
    detailLines.push(`Leerlingnummer: ${nummer}`.trimEnd());
  }
  if (klas || fields.includeEmptyStudentFields) {
    detailLines.push(`Klas: ${klas}`.trimEnd());
  }

  const dateLine = lesuur
    ? `${formatDutchLongDate(fields.timestampMs)} Lesuur: ${lesuur}`
    : formatDutchLongDate(fields.timestampMs);
  detailLines.push(dateLine);
  detailLines.push(status);
  if (aantal || fields.includeEmptyStudentFields) {
    detailLines.push(`Aantal x te laat: ${aantal}`.trimEnd());
  }
  detailLines.push(`Datum: ${formatTeLaatTimestamp(fields.timestampMs)}`);

  return {
    title: 'Te laat briefje',
    subtitle: '',
    showTitle: false,
    showTimestamp: false,
    footerText: '',
    showFooter: false,
    cutPaper: true,
    feedLines: 2,
    openCashDrawer: false,
    lines: [
      {
        id: 'p_laat_header',
        type: 'text',
        text: 'Te laat briefje',
        align: 'left',
        bold: true,
        large: false,
      },
      { id: 'p_laat_gap', type: 'spacer' },
      {
        id: 'p_laat_body',
        type: 'text',
        text: detailLines.join('\n'),
        align: 'left',
        bold: false,
        large: false,
      },
    ],
  };
}

const BUILTIN_PRESETS: BuiltinPreset[] = [
  {
    id: 'telaat',
    label: 'Te Laat Briefje',
    description: 'Schoolbriefje met leerling, lesuur & tijd',
    payload: buildTeLaatPayload(getDefaultTeLaatFields()),
  },
  {
    id: 'memo',
    label: 'Notitie / Memo',
    description: 'Vrije tekst zonder eten of prijzen',
    payload: {
      title: 'NOTITIE / MEMO',
      subtitle: '',
      showTitle: true,
      showTimestamp: true,
      footerText: 'WerkPay Kassa Systeem',
      showFooter: false,
      cutPaper: true,
      feedLines: 2,
      openCashDrawer: false,
      lines: [
        {
          id: 'p_memo_1',
          type: 'text',
          text: 'Schrijf hier je eigen tekst, herinnering of afspraak.',
          align: 'left',
          bold: false,
          large: false,
        },
        { id: 'p_memo_2', type: 'separator' },
        {
          id: 'p_memo_3',
          type: 'two_col',
          text: 'Van:',
          rightText: 'Balie',
          bold: false,
        },
      ],
    },
  },
  {
    id: 'wifi',
    label: 'Wi-Fi & Toegang',
    description: 'Netwerknaam en wachtwoordkaartje',
    payload: {
      title: 'WI-FI TOEGANG',
      subtitle: 'Gastennetwerk',
      showTitle: true,
      showTimestamp: false,
      footerText: 'Veel plezier online!',
      showFooter: true,
      cutPaper: true,
      feedLines: 2,
      openCashDrawer: false,
      lines: [
        {
          id: 'p_wifi_1',
          type: 'two_col',
          text: 'Netwerk:',
          rightText: 'WerkNetwerk-Gast',
          bold: true,
        },
        {
          id: 'p_wifi_2',
          type: 'two_col',
          text: 'Wachtwoord:',
          rightText: 'Welkom2026!',
          bold: true,
        },
        { id: 'p_wifi_3', type: 'separator' },
        {
          id: 'p_wifi_4',
          type: 'text',
          text: 'Let op: hoofdlettergevoelig.',
          align: 'center',
          bold: false,
          large: false,
        },
      ],
    },
  },
  {
    id: 'qr_bon',
    label: 'QR-Code Bon',
    description: 'Link, Wi-Fi of actiecode als scanbare QR',
    payload: {
      title: 'SCAN DE QR-CODE',
      subtitle: 'WerkPay & Kassa',
      showTitle: true,
      showTimestamp: true,
      footerText: 'Scan met de camera van je telefoon',
      showFooter: true,
      cutPaper: true,
      feedLines: 2,
      openCashDrawer: false,
      lines: [
        {
          id: 'p_qr_1',
          type: 'qr',
          text: 'https://werkdonalds.nl',
          rightText: 'Menu & Acties',
          align: 'center',
        },
        { id: 'p_qr_2', type: 'separator' },
        {
          id: 'p_qr_3',
          type: 'text',
          text: 'Bedankt voor uw bezoek!',
          align: 'center',
          bold: false,
          large: false,
        },
      ],
    },
  },
  {
    id: 'ticket',
    label: 'Ticket / Bewijs',
    description: 'Toegangsbewijs, nummer of coupon',
    payload: {
      title: 'TOEGANGSBEWIJS',
      subtitle: 'Geldig vandaag',
      showTitle: true,
      showTimestamp: true,
      footerText: 'Bewaar dit bonnetje goed',
      showFooter: true,
      cutPaper: true,
      feedLines: 2,
      openCashDrawer: false,
      lines: [
        {
          id: 'p_tkt_1',
          type: 'text',
          text: 'NR. 001',
          align: 'center',
          bold: true,
          large: true,
        },
        { id: 'p_tkt_2', type: 'separator' },
        {
          id: 'p_tkt_3',
          type: 'two_col',
          text: 'Naam:',
          rightText: 'Bezoeker',
          bold: false,
        },
        {
          id: 'p_tkt_4',
          type: 'two_col',
          text: 'Status:',
          rightText: 'Geldig',
          bold: true,
        },
      ],
    },
  },
  {
    id: 'checklist',
    label: 'Taak / Checklist',
    description: 'Takenlijst om af te vinken op papier',
    payload: {
      title: 'TAKENLIJST',
      subtitle: 'Dagdienst',
      showTitle: true,
      showTimestamp: true,
      footerText: 'Klaar? Aftekenen!',
      showFooter: true,
      cutPaper: true,
      feedLines: 2,
      openCashDrawer: false,
      lines: [
        {
          id: 'p_chk_1',
          type: 'text',
          text: '[ ] Balie en scherm controleren\n[ ] Werkblad schoonmaken\n[ ] Afsluiten & voorraad check',
          align: 'left',
          bold: false,
          large: false,
        },
        { id: 'p_chk_2', type: 'separator' },
        {
          id: 'p_chk_3',
          type: 'two_col',
          text: 'Verantwoordelijke:',
          rightText: '__________',
          bold: false,
        },
      ],
    },
  },
  {
    id: 'alert',
    label: 'Balie Mededeling',
    description: 'Groot zichtbaar bericht',
    payload: {
      title: 'MEDEDELING',
      subtitle: '',
      showTitle: true,
      showTimestamp: true,
      footerText: '',
      showFooter: false,
      cutPaper: true,
      feedLines: 2,
      openCashDrawer: false,
      lines: [
        {
          id: 'p_alt_1',
          type: 'text',
          text: 'EVEN GEDULD A.U.B.',
          align: 'center',
          bold: true,
          large: true,
        },
        { id: 'p_alt_2', type: 'spacer' },
        {
          id: 'p_alt_3',
          type: 'text',
          text: 'We zijn zo weer terug bij de balie.',
          align: 'center',
          bold: false,
          large: false,
        },
      ],
    },
  },
  {
    id: 'empty',
    label: 'Lege Bon',
    description: 'Volledig blanco beginnen',
    payload: {
      title: 'MIJN BON',
      subtitle: '',
      showTitle: true,
      showTimestamp: false,
      footerText: '',
      showFooter: false,
      cutPaper: true,
      feedLines: 2,
      openCashDrawer: false,
      lines: [
        {
          id: 'p_emp_1',
          type: 'text',
          text: '',
          align: 'left',
          bold: false,
          large: false,
        },
      ],
    },
  },
];

function cloneLines(lines: CustomReceiptLine[]): CustomReceiptLine[] {
  return lines.map((l) => ({ ...l, id: makeLineId() }));
}

function loadSavedTemplates(): SavedCustomReceiptTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadCustomHistory(): CustomReceiptPayload[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const CustomReceiptScreen: React.FC = () => {
  const {
    orders,
    activeReceiptOrder,
    setActiveReceiptOrder,
    activeCustomReceipt,
    receiptPrinterConfig,
    printerConnectionInfo,
    activePrinterHost,
    scanAndSyncPrinterHost,
    printOrderSmart,
    printCustomReceiptSmart,
    deviceId,
    setPosScreen,
    canAccess,
  } = useApp();

  const [mainTab, setMainTab] = useState<'custom' | 'reprint'>('custom');
  const [reprintSource, setReprintSource] = useState<'orders' | 'custom_history'>('orders');

  // Custom Receipt Editor State
  const defaultSize = (receiptPrinterConfig.receiptSize || '80mm') as ReceiptSizeId;
  const [activePresetId, setActivePresetId] = useState<string>('telaat');
  const [teLaatFields, setTeLaatFields] = useState<TeLaatFields>(() => getDefaultTeLaatFields());
  const initialTeLaatPayload = useMemo(() => buildTeLaatPayload(getDefaultTeLaatFields()), []);
  const [title, setTitle] = useState<string>(initialTeLaatPayload.title);
  const [subtitle, setSubtitle] = useState<string>(initialTeLaatPayload.subtitle || '');
  const [showTitle, setShowTitle] = useState<boolean>(Boolean(initialTeLaatPayload.showTitle));
  const [showTimestamp, setShowTimestamp] = useState<boolean>(
    Boolean(initialTeLaatPayload.showTimestamp)
  );
  const [footerText, setFooterText] = useState<string>(initialTeLaatPayload.footerText || '');
  const [showFooter, setShowFooter] = useState<boolean>(Boolean(initialTeLaatPayload.showFooter));
  const [receiptSize, setReceiptSize] = useState<ReceiptSizeId>(defaultSize);
  const [cutPaper, setCutPaper] = useState<boolean>(receiptPrinterConfig.cutPaper !== false);
  const [openCashDrawer, setOpenCashDrawer] = useState<boolean>(false);
  const [lines, setLines] = useState<CustomReceiptLine[]>(() =>
    cloneLines(initialTeLaatPayload.lines)
  );

  // Saved templates & history
  const [savedTemplates, setSavedTemplates] = useState<SavedCustomReceiptTemplate[]>(() =>
    loadSavedTemplates()
  );
  const [templateNameInput, setTemplateNameInput] = useState<string>('');
  const [customHistory, setCustomHistory] = useState<CustomReceiptPayload[]>(() =>
    loadCustomHistory()
  );

  // Reprint orders filter state
  const [orderSearch, setOrderSearch] = useState<string>('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<
    'all' | 'active' | 'done' | 'cancelled'
  >('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const preset = RECEIPT_SIZE_PRESETS[receiptSize] || RECEIPT_SIZE_PRESETS['80mm'];
  const isCompactRoll = receiptSize === '44mm' || receiptSize === '58mm';
  const isA4 = receiptSize === 'a4';
  const isRemoteHost = Boolean(activePrinterHost && activePrinterHost.deviceId !== deviceId);

  const currentPayload: CustomReceiptPayload = useMemo(
    () => ({
      id: `custom_${Date.now()}`,
      title: title.trim(),
      subtitle: subtitle.trim(),
      showTitle,
      showTimestamp,
      footerText: footerText.trim(),
      showFooter,
      receiptSize,
      cutPaper,
      feedLines: receiptPrinterConfig.feedLines ?? 2,
      openCashDrawer,
      lines,
      createdAt: Date.now(),
    }),
    [
      title,
      subtitle,
      showTitle,
      showTimestamp,
      footerText,
      showFooter,
      receiptSize,
      cutPaper,
      receiptPrinterConfig.feedLines,
      openCashDrawer,
      lines,
    ]
  );

  const applyPayloadToEditor = (
    src: Omit<CustomReceiptPayload, 'id' | 'createdAt'> & { receiptSize?: ReceiptSizeId },
    presetId = ''
  ) => {
    setActivePresetId(presetId);
    setTitle(src.title || '');
    setSubtitle(src.subtitle || '');
    setShowTitle(src.showTitle !== false);
    setShowTimestamp(Boolean(src.showTimestamp));
    setFooterText(src.footerText || '');
    setShowFooter(Boolean(src.showFooter));
    if (src.receiptSize && src.receiptSize in RECEIPT_SIZE_PRESETS) {
      setReceiptSize(src.receiptSize);
    }
    setCutPaper(src.cutPaper !== undefined ? Boolean(src.cutPaper) : true);
    setOpenCashDrawer(Boolean(src.openCashDrawer));
    setLines(cloneLines(src.lines && src.lines.length > 0 ? src.lines : []));
  };

  const updateTeLaatFields = (patch: Partial<TeLaatFields>) => {
    setTeLaatFields((prev) => {
      const next: TeLaatFields = { ...prev, ...patch };
      const built = buildTeLaatPayload(next);
      setTitle(built.title);
      setSubtitle(built.subtitle || '');
      setShowTitle(Boolean(built.showTitle));
      setShowTimestamp(Boolean(built.showTimestamp));
      setFooterText(built.footerText || '');
      setShowFooter(Boolean(built.showFooter));
      setLines(cloneLines(built.lines));
      return next;
    });
  };

  const selectBuiltinPreset = (presetItem: BuiltinPreset) => {
    if (presetItem.id === 'telaat') {
      const freshFields = { ...teLaatFields, timestampMs: Date.now() };
      setTeLaatFields(freshFields);
      applyPayloadToEditor(buildTeLaatPayload(freshFields), 'telaat');
      return;
    }
    applyPayloadToEditor(presetItem.payload, presetItem.id);
  };

  const addLine = (type: CustomReceiptLine['type']) => {
    const base: CustomReceiptLine =
      type === 'text'
        ? { id: makeLineId(), type: 'text', text: '', align: 'left', bold: false, large: false }
        : type === 'two_col'
        ? { id: makeLineId(), type: 'two_col', text: '', rightText: '', bold: false }
        : type === 'barcode'
        ? { id: makeLineId(), type: 'barcode', text: 'GC-1234-5678', align: 'center' }
        : type === 'qr'
        ? { id: makeLineId(), type: 'qr', text: 'https://werkdonalds.nl', rightText: '', align: 'center' }
        : { id: makeLineId(), type };
    setLines((prev) => [...prev, base]);
  };

  const updateLine = (id: string, patch: Partial<CustomReceiptLine>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const moveLine = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    setLines((prev) => {
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const removeLine = (id: string) => {
    setLines((prev) => prev.filter((l) => l.id !== id));
  };

  const saveHistoryEntry = (entry: CustomReceiptPayload) => {
    const next = [entry, ...customHistory].slice(0, 30);
    setCustomHistory(next);
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const handleSaveTemplate = () => {
    const cleanName = templateNameInput.trim() || title.trim() || 'Eigen Sjabloon';
    const nextItem: SavedCustomReceiptTemplate = {
      id: `tpl_${Date.now()}`,
      name: cleanName.slice(0, 48),
      payload: {
        title: currentPayload.title,
        subtitle: currentPayload.subtitle,
        showTitle: currentPayload.showTitle,
        showTimestamp: currentPayload.showTimestamp,
        footerText: currentPayload.footerText,
        showFooter: currentPayload.showFooter,
        receiptSize: currentPayload.receiptSize,
        cutPaper: currentPayload.cutPaper,
        feedLines: currentPayload.feedLines,
        openCashDrawer: currentPayload.openCashDrawer,
        lines: cloneLines(currentPayload.lines),
      },
      updatedAt: Date.now(),
    };
    const nextList = [nextItem, ...savedTemplates].slice(0, 24);
    setSavedTemplates(nextList);
    setTemplateNameInput('');
    try {
      localStorage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(nextList));
    } catch {}
    showToast(`Sjabloon "${nextItem.name}" opgeslagen.`, 'success');
  };

  const handleDeleteTemplate = (id: string) => {
    const nextList = savedTemplates.filter((t) => t.id !== id);
    setSavedTemplates(nextList);
    try {
      localStorage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(nextList));
    } catch {}
  };

  const handlePrintCustomThermal = async (targetPayload?: CustomReceiptPayload) => {
    const toPrint = targetPayload || currentPayload;
    const hasAnyContent =
      (toPrint.showTitle && Boolean(toPrint.title?.trim())) ||
      toPrint.lines.some(
        (l) =>
          l.type === 'separator' ||
          l.type === 'spacer' ||
          Boolean(l.text?.trim()) ||
          Boolean(l.rightText?.trim())
      );

    if (!hasAnyContent) {
      showToast('Vul eerst een titel of minimaal één regel tekst in.', 'warning');
      return;
    }

    setBusyKey(toPrint.id || 'custom');
    try {
      const res = await printCustomReceiptSmart(toPrint);
      if (res.success) {
        if (!targetPayload) {
          saveHistoryEntry({ ...toPrint, createdAt: Date.now() });
        }
        showToast(res.message, 'success');
      } else {
        showToast(res.message, 'info');
      }
    } catch (e: any) {
      showToast(e?.message || 'Printen van custom bon mislukt.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handlePrintCustomBrowser = () => {
    saveHistoryEntry({ ...currentPayload, createdAt: Date.now() });
    window.print();
  };

  const handleQuickConnectNetwork = async () => {
    const host = receiptPrinterConfig.networkHost || '192.168.192.168';
    const port = receiptPrinterConfig.networkPort || 9100;
    setBusyKey('connect_net');
    try {
      const info = await receiptPrinter.connectNetwork(
        host,
        port,
        receiptPrinterConfig.networkBridgeUrl || 'http://127.0.0.1:9109'
      );
      await scanAndSyncPrinterHost(false);
      showToast(`Verbonden met ${info.deviceName}`, 'success');
    } catch (e: any) {
      showToast(e?.message || `Kan ${host}:${port} niet bereiken.`, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickConnectSerial = async () => {
    setBusyKey('connect_serial');
    try {
      const info = await receiptPrinter.connectSerial(receiptPrinterConfig.baudRate || 9600, {
        dataBits: receiptPrinterConfig.serialDataBits || 8,
        flowControl: receiptPrinterConfig.serialFlowControl || 'none',
      });
      await scanAndSyncPrinterHost(false);
      showToast(`USB-Serieel verbonden (${info.deviceName})`, 'success');
    } catch (e: any) {
      if (!String(e?.message || '').toLowerCase().includes('no port selected')) {
        showToast(e?.message || 'Kon USB-Serieel printer niet verbinden.', 'error');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleReprintOrderThermal = async (order: Order) => {
    setBusyKey(`order_${order.no}`);
    try {
      const res = await printOrderSmart(order);
      if (res.success) {
        showToast(`Herprint: ${res.message}`, 'success');
      } else if (res.mode === 'blocked') {
        showToast(res.message, 'warning');
      } else {
        showToast(res.message + ' Bon geopend voor browser-print.', 'info');
        setActiveReceiptOrder(order);
      }
    } catch (e: any) {
      showToast(e?.message || `Herprinten van bon #${order.no} mislukt.`, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return [...orders]
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
      .filter((o) => {
        const st = String(o.status || '').toLowerCase();
        const isCancelled = st === 'cancelled' || st === 'geannuleerd';
        const isDone = st === 'afgehaald' || st === 'archived' || st === 'done' || st === 'klaar';
        if (orderStatusFilter === 'active' && (isCancelled || isDone)) return false;
        if (orderStatusFilter === 'done' && !isDone) return false;
        if (orderStatusFilter === 'cancelled' && !isCancelled) return false;

        if (!q) return true;
        const cleanQ = q.replace(/^#/, '');
        if (String(o.no).includes(cleanQ)) return true;
        if ((o.identifier || '').toLowerCase().includes(q)) return true;
        if ((o.cashier || '').toLowerCase().includes(q)) return true;
        if ((o.notes || '').toLowerCase().includes(q)) return true;
        return (o.items || []).some((it) => (it.name || '').toLowerCase().includes(q));
      });
  }, [orders, orderSearch, orderStatusFilter]);

  const caps = receiptPrinter.getCapabilities();

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto custom-scroll bg-slate-950 p-4 sm:p-6 space-y-5">
      {!activeReceiptOrder && !activeCustomReceipt && (
        <style>{`@page { size: ${preset.pageCssSize}; margin: ${isA4 ? '12mm' : '1mm'}; }`}</style>
      )}

      {/* Header & Mode Switcher */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h1 className="text-xl font-black text-white flex items-center gap-2.5">
            <Printer className="w-6 h-6 text-cyan-400" />
            <span>Bonnen &amp; Custom Bon Printer</span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Maak losse bonnen die niets met eten te maken hebben, of herprint elke eerdere kassabon.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Segmented Main Tabs */}
          <div className="flex items-center bg-slate-900 border border-slate-800 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setMainTab('custom')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition ${
                mainTab === 'custom'
                  ? 'bg-cyan-500 text-slate-950 font-black shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>Custom Bon Maken</span>
            </button>
            <button
              type="button"
              onClick={() => setMainTab('reprint')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition ${
                mainTab === 'reprint'
                  ? 'bg-amber-400 text-slate-950 font-black shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <RotateCcw className="w-4 h-4" />
              <span>Bonnen Herprinten</span>
            </button>
          </div>
        </div>
      </div>

      {/* Compact Printer Connection Strip */}
      <div className="no-print bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <Zap
            className={`w-4 h-4 shrink-0 ${
              printerConnectionInfo.connected
                ? 'text-emerald-400'
                : activePrinterHost
                ? 'text-cyan-400'
                : 'text-slate-500'
            }`}
          />
          <div className="min-w-0">
            <div className="font-bold text-slate-100 truncate">
              {printerConnectionInfo.connected
                ? `Lokaal verbonden: ${printerConnectionInfo.deviceName}`
                : activePrinterHost
                ? `Externe printer actief via netwerk: ${activePrinterHost.deviceLabel} (${activePrinterHost.printerName})`
                : 'Geen thermische printer direct verbonden op dit apparaat'}
            </div>
            <div className="text-[11px] text-slate-400 flex items-center gap-2 flex-wrap">
              <span>Standaard rol: {RECEIPT_SIZE_PRESETS[defaultSize]?.shortLabel || '80mm'}</span>
              <span aria-hidden="true">·</span>
              <span>
                {receiptPrinterConfig.networkHost
                  ? `Netwerk IP: ${receiptPrinterConfig.networkHost}:${receiptPrinterConfig.networkPort || 9100}`
                  : 'Browser/PDF altijd beschikbaar'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!printerConnectionInfo.connected && (
            <>
              <button
                type="button"
                disabled={busyKey === 'connect_net'}
                onClick={handleQuickConnectNetwork}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap transition"
              >
                <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                <span>Verbind Netwerk ({receiptPrinterConfig.networkHost || '192.168.192.168'})</span>
              </button>
              {caps.hasWebSerial && (
                <button
                  type="button"
                  disabled={busyKey === 'connect_serial'}
                  onClick={handleQuickConnectSerial}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap transition"
                >
                  <Cable className="w-3.5 h-3.5 text-cyan-400" />
                  <span>USB-Serieel</span>
                </button>
              )}
            </>
          )}
          {canAccess('manager') && (
            <button
              type="button"
              onClick={() => setPosScreen('manager')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs whitespace-nowrap transition"
            >
              Printer Instellingen
            </button>
          )}
        </div>
      </div>

      {mainTab === 'custom' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Builder */}
          <div className="no-print lg:col-span-7 space-y-4">
            {/* Quick Non-Food Presets */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-white">Snelle Sjablonen (Zonder Eten)</h2>
                <span className="text-[11px] text-slate-400">Klik om direct in te vullen</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {BUILTIN_PRESETS.map((p) => {
                  const isActive = activePresetId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectBuiltinPreset(p)}
                      className={`p-2.5 rounded-lg border text-left transition ${
                        isActive
                          ? 'bg-cyan-500/15 border-cyan-400/70'
                          : 'bg-slate-950 hover:bg-slate-800/80 border-slate-800 hover:border-cyan-500/50'
                      }`}
                    >
                      <div className={`text-xs font-bold truncate ${isActive ? 'text-cyan-300' : 'text-slate-100'}`}>
                        {p.label}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {p.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {activePresetId === 'telaat' && (
              <div className="bg-slate-900 border border-cyan-500/35 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h2 className="text-sm font-bold text-cyan-200">
                      Te Laat Briefje Snel Invullen
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Vult direct het schoolbriefje-formaat in (lege leerlingvelden worden weggelaten).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateTeLaatFields({ timestampMs: Date.now() })}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Tijd nu vernieuwen</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-300 block">
                      Naam leerling
                    </label>
                    <input
                      type="text"
                      value={teLaatFields.naamLeerling}
                      onChange={(e) => updateTeLaatFields({ naamLeerling: e.target.value })}
                      placeholder="Optioneel..."
                      className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-300 block">
                      Leerlingnummer
                    </label>
                    <input
                      type="text"
                      value={teLaatFields.leerlingnummer}
                      onChange={(e) => updateTeLaatFields({ leerlingnummer: e.target.value })}
                      placeholder="Optioneel..."
                      className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-1.5 text-xs text-white font-mono outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-300 block">
                      Klas
                    </label>
                    <input
                      type="text"
                      value={teLaatFields.klas}
                      onChange={(e) => updateTeLaatFields({ klas: e.target.value })}
                      placeholder="Bijv. an2a"
                      className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-300 block">
                      Lesuur
                    </label>
                    <input
                      type="text"
                      value={teLaatFields.lesuur}
                      onChange={(e) => updateTeLaatFields({ lesuur: e.target.value })}
                      placeholder="Bijv. 2"
                      className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-1.5 text-xs text-white font-mono outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-300 block">
                      Aantal x te laat
                    </label>
                    <input
                      type="text"
                      value={teLaatFields.aantalKeer}
                      onChange={(e) => updateTeLaatFields({ aantalKeer: e.target.value })}
                      placeholder="Bijv. 1"
                      className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-1.5 text-xs text-white font-mono outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-300 block">
                      Status melding
                    </label>
                    <div className="flex items-center gap-1.5">
                      {(['Ongeldig te laat', 'Geldig te laat'] as const).map((stOpt) => (
                        <button
                          key={stOpt}
                          type="button"
                          onClick={() => updateTeLaatFields({ statusText: stOpt })}
                          className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold border transition whitespace-nowrap ${
                            teLaatFields.statusText === stOpt
                              ? stOpt === 'Ongeldig te laat'
                                ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                                : 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {stOpt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={teLaatFields.includeEmptyStudentFields}
                    onChange={(e) =>
                      updateTeLaatFields({ includeEmptyStudentFields: e.target.checked })
                    }
                    className="rounded border-slate-700 bg-slate-950 text-cyan-500"
                  />
                  <span>Lege leerling-regels ook printen (om met pen op papier in te vullen)</span>
                </label>
              </div>
            )}

            {/* Header & Paper Options */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-white">Koptekst &amp; Papierformaat</h2>
                <div className="flex items-center gap-3 text-xs text-slate-300 flex-wrap">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showTitle}
                      onChange={(e) => setShowTitle(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-cyan-500"
                    />
                    <span>Titel tonen</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showTimestamp}
                      onChange={(e) => setShowTimestamp(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-cyan-500"
                    />
                    <span>Datum &amp; tijd</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-300 block">Titel</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={!showTitle}
                    placeholder="Bijv. NOTITIE, WI-FI CODE, TICKET..."
                    className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs text-white outline-none disabled:opacity-50"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-300 block">
                    Subtitel (optioneel)
                  </label>
                  <input
                    type="text"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    disabled={!showTitle}
                    placeholder="Bijv. Balie, Filiaal 1..."
                    className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs text-white outline-none disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-300 block">
                    Papierbreedte voor deze bon
                  </label>
                  <select
                    value={receiptSize}
                    onChange={(e) => setReceiptSize(e.target.value as ReceiptSizeId)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs text-white font-semibold outline-none"
                  >
                    {RECEIPT_SIZE_LIST.map((sz) => (
                      <option key={sz.id} value={sz.id}>
                        {sz.label} ({sz.escPosCols} kolommen)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end gap-4 pb-1 flex-wrap text-xs text-slate-300">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cutPaper}
                      onChange={(e) => setCutPaper(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-cyan-500"
                    />
                    <Scissors className="w-3.5 h-3.5 text-slate-400" />
                    <span>Papier afsnijden</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={openCashDrawer}
                      onChange={(e) => setOpenCashDrawer(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-amber-500"
                    />
                    <span>Kassalade openen</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Dynamic Lines Builder */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-white">Inhoud &amp; Regels</h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => addLine('text')}
                    className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Vrije tekst</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addLine('two_col')}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>2 Kolommen</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addLine('barcode')}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Barcode className="w-3.5 h-3.5" />
                    <span>Barcode</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addLine('qr')}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR-Code</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addLine('separator')}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Minus className="w-3.5 h-3.5" />
                    <span>Scheidingslijn</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addLine('spacer')}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold whitespace-nowrap"
                  >
                    + Witregel
                  </button>
                </div>
              </div>

              {lines.length === 0 ? (
                <div className="p-6 text-center rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-400">
                  Nog geen regels toegevoegd. Klik hierboven op <strong>+ Vrije tekst</strong>,{' '}
                  <strong>+ 2 Kolommen</strong> of <strong>+ QR-Code</strong>.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {lines.map((line, idx) => (
                    <div
                      key={line.id}
                      className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-semibold text-slate-400">
                          {idx + 1}.{' '}
                          {line.type === 'text'
                            ? 'Vrije tekstblok'
                            : line.type === 'two_col'
                            ? '2 Kolommen (Links + Rechts)'
                            : line.type === 'barcode'
                            ? 'Scanbare Barcode (Code 128)'
                            : line.type === 'qr'
                            ? 'Scanbare QR-Code'
                            : line.type === 'separator'
                            ? 'Scheidingslijn (---)'
                            : 'Witregel'}
                        </span>

                        <div className="flex items-center gap-1">
                          {(line.type === 'text' || line.type === 'qr') && (
                            <>
                              <button
                                type="button"
                                onClick={() => updateLine(line.id, { align: 'left' })}
                                className={`p-1 rounded border text-xs ${
                                  (line.align || (line.type === 'qr' ? 'center' : 'left')) === 'left'
                                    ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                                    : 'bg-slate-900 border-slate-800 text-slate-400'
                                }`}
                                title="Links uitlijnen"
                              >
                                <AlignLeft className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => updateLine(line.id, { align: 'center' })}
                                className={`p-1 rounded border text-xs ${
                                  (line.align || (line.type === 'qr' ? 'center' : 'left')) === 'center'
                                    ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                                    : 'bg-slate-900 border-slate-800 text-slate-400'
                                }`}
                                title="Centreren"
                              >
                                <AlignCenter className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => updateLine(line.id, { align: 'right' })}
                                className={`p-1 rounded border text-xs ${
                                  line.align === 'right'
                                    ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                                    : 'bg-slate-900 border-slate-800 text-slate-400'
                                }`}
                                title="Rechts uitlijnen"
                              >
                                <AlignRight className="w-3.5 h-3.5" />
                              </button>
                              {line.type === 'text' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => updateLine(line.id, { bold: !line.bold })}
                                    className={`px-2 py-0.5 rounded border text-[11px] font-black ${
                                      line.bold
                                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                                        : 'bg-slate-900 border-slate-800 text-slate-400'
                                    }`}
                                    title="Vetgedrukt"
                                  >
                                    B
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => updateLine(line.id, { large: !line.large })}
                                    className={`px-2 py-0.5 rounded border text-[11px] font-bold ${
                                      line.large
                                        ? 'bg-purple-500/20 border-purple-500/50 text-purple-200'
                                        : 'bg-slate-900 border-slate-800 text-slate-400'
                                    }`}
                                    title="Extra grote letters"
                                  >
                                    Groot
                                  </button>
                                </>
                              )}
                            </>
                          )}

                          {line.type === 'two_col' && (
                            <button
                              type="button"
                              onClick={() => updateLine(line.id, { bold: !line.bold })}
                              className={`px-2 py-0.5 rounded border text-[11px] font-black ${
                                line.bold
                                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                                  : 'bg-slate-900 border-slate-800 text-slate-400'
                              }`}
                              title="Vetgedrukt"
                            >
                              B
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveLine(idx, -1)}
                            className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-white disabled:opacity-30"
                            title="Omhoog"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === lines.length - 1}
                            onClick={() => moveLine(idx, 1)}
                            className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-white disabled:opacity-30"
                            title="Omlaag"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeLine(line.id)}
                            className="p-1 rounded bg-slate-900 border border-slate-800 text-rose-400 hover:bg-rose-950/60"
                            title="Regel verwijderen"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {line.type === 'text' && (
                        <textarea
                          rows={2}
                          value={line.text || ''}
                          onChange={(e) => updateLine(line.id, { text: e.target.value })}
                          placeholder="Typ tekst voor op de bon (meerdere regels mogelijk)..."
                          className="w-full bg-slate-900 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs text-white outline-none resize-y"
                        />
                      )}

                      {line.type === 'two_col' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={line.text || ''}
                            onChange={(e) => updateLine(line.id, { text: e.target.value })}
                            placeholder="Linker tekst (bijv. Code / Naam)"
                            className="w-full bg-slate-900 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
                          />
                          <input
                            type="text"
                            value={line.rightText || ''}
                            onChange={(e) => updateLine(line.id, { rightText: e.target.value })}
                            placeholder="Rechter tekst (bijv. Waarde / Status)"
                            className="w-full bg-slate-900 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs text-white outline-none sm:text-right"
                          />
                        </div>
                      )}

                      {line.type === 'barcode' && (
                        <input
                          type="text"
                          value={line.text || ''}
                          onChange={(e) => updateLine(line.id, { text: e.target.value })}
                          placeholder="Scan of typ barcode code (bijv. GC-8932-XXXX)..."
                          className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs font-mono text-amber-300 outline-none"
                        />
                      )}

                      {line.type === 'qr' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={line.text || ''}
                            onChange={(e) => updateLine(line.id, { text: e.target.value })}
                            placeholder="Link of tekst voor QR (bijv. https://...)..."
                            className="w-full bg-slate-900 border border-slate-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs font-mono text-emerald-300 outline-none"
                          />
                          <input
                            type="text"
                            value={line.rightText || ''}
                            onChange={(e) => updateLine(line.id, { rightText: e.target.value })}
                            placeholder="Onderschrift onder QR (optioneel)"
                            className="w-full bg-slate-900 border border-slate-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white outline-none"
                          />
                        </div>
                      )}

                      {line.type === 'separator' && (
                        <div className="border-b border-dashed border-slate-600 my-1" />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Footer Setting */}
              <div className="pt-2 border-t border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-300">Voettekst onderaan</label>
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showFooter}
                      onChange={(e) => setShowFooter(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-cyan-500"
                    />
                    <span>Voettekst tonen</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={footerText}
                  onChange={(e) => setFooterText(e.target.value)}
                  disabled={!showFooter}
                  placeholder="Bijv. Geldig tot nader order"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs text-white outline-none disabled:opacity-50"
                />
              </div>
            </div>

            {/* Save as Own Reusable Template */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-amber-400" />
                  <span>Mijn Opgeslagen Bon-Sjablonen</span>
                </h2>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {savedTemplates.length} opgeslagen
                </span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={templateNameInput}
                  onChange={(e) => setTemplateNameInput(e.target.value)}
                  placeholder="Naam voor sjabloon (bijv. Werkbon of Kortingscode)"
                  className="flex-1 bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-white outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveTemplate}
                  className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Sjabloon Opslaan</span>
                </button>
              </div>

              {savedTemplates.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {savedTemplates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-950 border border-slate-800"
                    >
                      <button
                        type="button"
                        onClick={() => applyPayloadToEditor(tpl.payload)}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="text-xs font-bold text-slate-100 truncate hover:text-cyan-300 transition">
                          {tpl.name}
                        </div>
                        <div className="text-[10px] text-slate-500 tabular-nums">
                          {tpl.payload.lines.length} regels ·{' '}
                          {new Date(tpl.updatedAt).toLocaleDateString('nl-NL')}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTemplate(tpl.id)}
                        className="p-1 text-slate-500 hover:text-rose-400 transition shrink-0"
                        title="Sjabloon verwijderen"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Live Scaled Receipt Preview & Direct Print */}
          <div className="lg:col-span-5 lg:sticky lg:top-4 space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
              <div className="no-print flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white">Live Bon-Voorbeeld</h2>
                  <p className="text-[11px] text-slate-400">
                    {preset.label} · {preset.escPosCols} tekens per regel
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => applyPayloadToEditor(BUILTIN_PRESETS[BUILTIN_PRESETS.length - 1].payload)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Leegmaken</span>
                </button>
              </div>

              {/* Paper Sheet */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex justify-center overflow-x-auto">
                <div
                  style={
                    {
                      maxWidth: `${preset.previewMaxWidthPx}px`,
                      '--wd-receipt-print-width': `${preset.printableWidthMm}mm`,
                    } as React.CSSProperties
                  }
                  className={`${
                    !activeReceiptOrder && !activeCustomReceipt ? 'printable-receipt-sheet' : ''
                  } w-full bg-white text-slate-950 font-mono shadow-xl rounded-lg ${
                    receiptSize === '44mm'
                      ? 'p-2.5 text-[10px] leading-tight'
                      : isCompactRoll
                      ? 'p-3 text-[11px] leading-snug'
                      : isA4
                      ? 'p-7 text-sm leading-relaxed'
                      : 'p-4 text-xs leading-snug'
                  }`}
                >
                  {(showTitle || showTimestamp) && (
                    <div className="text-center pb-2 mb-2 border-b border-dashed border-slate-300 space-y-0.5">
                      {showTitle && title.trim() && (
                        <h3
                          className={`font-black uppercase break-words ${
                            isA4 ? 'text-lg' : isCompactRoll ? 'text-xs' : 'text-sm'
                          }`}
                        >
                          {title}
                        </h3>
                      )}
                      {showTitle && subtitle.trim() && (
                        <p className="text-[10px] text-slate-600 break-words">{subtitle}</p>
                      )}
                      {showTimestamp && (
                        <p className="text-[10px] text-slate-500 tabular-nums">
                          {new Date().toLocaleDateString('nl-NL')}{' '}
                          {new Date().toLocaleTimeString('nl-NL', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    {lines.map((line) => {
                      if (line.type === 'separator') {
                        return (
                          <div key={line.id} className="border-b border-dashed border-slate-400 my-1.5" />
                        );
                      }
                      if (line.type === 'spacer') {
                        return <div key={line.id} className="h-3" />;
                      }
                      if (line.type === 'barcode') {
                        return (
                          <BarcodeGraphic
                            key={line.id}
                            code={line.text || ''}
                            compact={isCompactRoll}
                          />
                        );
                      }
                      if (line.type === 'qr') {
                        return (
                          <QrCodeGraphic
                            key={line.id}
                            data={line.text || ''}
                            label={line.rightText}
                            align={line.align || 'center'}
                            size={isCompactRoll ? 104 : 136}
                          />
                        );
                      }
                      if (line.type === 'two_col') {
                        return (
                          <div
                            key={line.id}
                            className={`flex justify-between gap-2 ${line.bold ? 'font-black' : ''}`}
                          >
                            <span className="break-words min-w-0">{line.text || '\u00A0'}</span>
                            <span className="shrink-0 text-right tabular-nums">
                              {line.rightText || ''}
                            </span>
                          </div>
                        );
                      }
                      const alignClass =
                        line.align === 'center'
                          ? 'text-center'
                          : line.align === 'right'
                          ? 'text-right'
                          : 'text-left';
                      return (
                        <div
                          key={line.id}
                          className={`${alignClass} ${line.bold || line.large ? 'font-black' : ''} ${
                            line.large ? (isCompactRoll ? 'text-sm' : 'text-base') : ''
                          } whitespace-pre-wrap break-words`}
                        >
                          {line.text || '\u00A0'}
                        </div>
                      );
                    })}
                  </div>

                  {showFooter && footerText.trim() && (
                    <div className="text-center pt-2 mt-2 border-t border-dashed border-slate-300 text-[10px] text-slate-600 break-words">
                      {footerText}
                    </div>
                  )}
                </div>
              </div>

              {/* Print Actions */}
              <div className="no-print space-y-2">
                {!isA4 && (
                  <button
                    type="button"
                    disabled={busyKey === currentPayload.id || (!printerConnectionInfo.connected && !activePrinterHost)}
                    onClick={() => handlePrintCustomThermal()}
                    className="w-full py-3 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-black text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-cyan-500/20"
                  >
                    <Zap className="w-4 h-4" />
                    <span>
                      {isRemoteHost
                        ? `Print via ${activePrinterHost?.deviceLabel}`
                        : 'Direct Printen op Bonprinter'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handlePrintCustomBrowser}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-xs flex items-center justify-center gap-2 transition"
                >
                  <Printer className="w-4 h-4 text-slate-300" />
                  <span>Browser / PDF Printen</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Tab 2: Bonnen Herprinten (Order-bonnen + Custom Bonnen historie) */
        <div className="no-print space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => setReprintSource('orders')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                  reprintSource === 'orders'
                    ? 'bg-amber-400 text-slate-950 font-black'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Kassa Bestellingen ({orders.length})
              </button>
              <button
                type="button"
                onClick={() => setReprintSource('custom_history')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                  reprintSource === 'custom_history'
                    ? 'bg-cyan-500 text-slate-950 font-black'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Recente Custom Bonnen ({customHistory.length})
              </button>
            </div>
          </div>

          {reprintSource === 'orders' ? (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
              {/* Search & Filter */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[240px]">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Zoek op bonnummer (#104), klantnaam, tafel of product..."
                    className="w-full bg-slate-950 border border-slate-800 focus:border-amber-400 rounded-lg pl-9 pr-3 py-2 text-xs text-white outline-none"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
                  {(
                    [
                      { id: 'all', label: 'Alles' },
                      { id: 'active', label: 'Actief' },
                      { id: 'done', label: 'Afgerond' },
                      { id: 'cancelled', label: 'Geannuleerd' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setOrderStatusFilter(f.id)}
                      className={`px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition ${
                        orderStatusFilter === f.id
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredOrders.length === 0 ? (
                <div className="p-10 text-center bg-slate-950 border border-slate-800 rounded-xl space-y-2">
                  <Receipt className="w-8 h-8 text-slate-600 mx-auto" />
                  <div className="text-sm font-bold text-slate-200">
                    Geen bonnen gevonden voor deze zoekopdracht
                  </div>
                  <p className="text-xs text-slate-400">
                    Controleer het bonnummer of wis het zoekfilter om alle bestellingen te tonen.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 font-semibold">
                        <th className="py-2.5 pr-3">Bon</th>
                        <th className="py-2.5 px-3">Tijd</th>
                        <th className="py-2.5 px-3">Klant / Tafel</th>
                        <th className="py-2.5 px-3">Producten</th>
                        <th className="py-2.5 px-3">Status &amp; Betaling</th>
                        <th className="py-2.5 px-3 text-right">Totaal</th>
                        <th className="py-2.5 pl-3 text-right">Acties</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {filteredOrders.slice(0, 80).map((order) => {
                        const meta = getStatusMeta(order.status);
                        const itemSummary = (order.items || [])
                          .map((it) => `${it.qty}× ${it.name}`)
                          .join(', ');
                        const isBusy = busyKey === `order_${order.no}`;
                        const payLabel =
                          order.paymentMethod === 'workpay'
                            ? 'WerkPay'
                            : order.paymentMethod === 'cash'
                            ? 'Contant'
                            : 'Cadeaubon';

                        return (
                          <tr
                            key={`${order.no}_${order.timestamp}`}
                            className="hover:bg-slate-950/70 transition"
                          >
                            <td className="py-2.5 pr-3 font-mono font-black text-amber-400 tabular-nums whitespace-nowrap">
                              #{order.no}
                            </td>
                            <td className="py-2.5 px-3 text-slate-300 tabular-nums whitespace-nowrap">
                              {order.time ||
                                new Date(order.timestamp || Date.now()).toLocaleTimeString(
                                  'nl-NL',
                                  { hour: '2-digit', minute: '2-digit' }
                                )}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-white max-w-[160px] truncate">
                              {order.identifier || 'Balie'}
                            </td>
                            <td
                              className="py-2.5 px-3 text-slate-300 max-w-[280px] truncate"
                              title={itemSummary}
                            >
                              {itemSummary || 'Geen items'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                              <span>{meta.shortLabel}</span>
                              <span aria-hidden="true" className="mx-1.5">
                                ·
                              </span>
                              <span>{payLabel}</span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-400 tabular-nums whitespace-nowrap">
                              {euro(order.total)}
                            </td>
                            <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleReprintOrderThermal(order)}
                                  className="px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-black text-xs inline-flex items-center gap-1 whitespace-nowrap transition"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  <span>{isBusy ? 'Printen...' : 'Herprint'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setActiveReceiptOrder(order)}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs inline-flex items-center gap-1 whitespace-nowrap transition"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Bekijk</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white">
                  Recent Geprinte Custom Bonnen
                </h2>
                {customHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomHistory([]);
                      try {
                        localStorage.removeItem(HISTORY_STORAGE_KEY);
                      } catch {}
                    }}
                    className="text-xs font-semibold text-rose-400 hover:text-rose-300"
                  >
                    Geschiedenis wissen
                  </button>
                )}
              </div>

              {customHistory.length === 0 ? (
                <div className="p-10 text-center bg-slate-950 border border-slate-800 rounded-xl space-y-3">
                  <FileText className="w-8 h-8 text-slate-600 mx-auto" />
                  <div className="text-sm font-bold text-slate-200">
                    Nog geen custom bonnen geprint
                  </div>
                  <p className="text-xs text-slate-400">
                    Zodra je een custom bon print verschijnt hij hier om met één klik opnieuw af te drukken.
                  </p>
                  <button
                    type="button"
                    onClick={() => setMainTab('custom')}
                    className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs"
                  >
                    Maak Eerste Custom Bon
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {customHistory.map((item) => {
                    const previewLines = (item.lines || [])
                      .map((l) =>
                        l.type === 'two_col'
                          ? `${l.text || ''} ${l.rightText || ''}`.trim()
                          : l.text || ''
                      )
                      .filter(Boolean)
                      .slice(0, 3)
                      .join(' · ');

                    return (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-sm text-white truncate">
                              {item.title || 'Custom Bon (zonder titel)'}
                            </span>
                            <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                              {item.receiptSize || defaultSize} ·{' '}
                              {item.createdAt
                                ? new Date(item.createdAt).toLocaleString('nl-NL', {
                                    day: '2-digit',
                                    month: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : ''}
                            </span>
                          </div>
                          {previewLines && (
                            <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                              {previewLines}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyKey === item.id}
                            onClick={() => handlePrintCustomThermal(item)}
                            className="flex-1 py-2 px-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 transition"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Herprint</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              applyPayloadToEditor(item);
                              setMainTab('custom');
                            }}
                            className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5 transition"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Bewerken</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
