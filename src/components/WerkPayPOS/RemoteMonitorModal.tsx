import React, { useEffect, useMemo, useState } from 'react';
import {
  Monitor,
  Tv,
  Eye,
  Maximize2,
  Minimize2,
  X,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Sparkles,
  Utensils,
  ChefHat,
  Radio,
  CreditCard,
  Send,
  RotateCcw,
  Pencil,
  Laptop,
  Smartphone,
  Bluetooth,
  Lock,
  Unlock,
  KeyRound
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { PosSession, RemoteDeviceLock, RemoteSpecialScreen, SpecialScreenAccent, SpecialScreenPreset } from '../../types';
import { showToast } from '../../services/appToast';
import { getNewsConfig } from '../../services/newsService';
import { isOrderInProgress, isOrderReady } from '../../services/orderStatus';
import { SpecialScreenContent } from './RemoteSpecialScreenOverlay';

interface RemoteMonitorModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialDeviceId?: string | null;
  bypassPairing?: boolean;
}

const SPECIAL_PRESETS: Array<{
  id: SpecialScreenPreset;
  emoji: string;
  label: string;
  accent: SpecialScreenAccent;
  title: string;
  subtitle: string;
  body: string;
  showOrders: boolean;
}> = [
  {
    id: 'welcome',
    emoji: '👋',
    label: 'Welkom',
    accent: 'emerald',
    title: 'Welkom bij onze balie!',
    subtitle: 'Bestel snel en eenvoudig aan de kassa',
    body: 'Vers bereid terwijl je wacht. Houd je bestelnummer gereed voor het afhalen.',
    showOrders: true
  },
  {
    id: 'break',
    emoji: '☕',
    label: 'Korte Pauze',
    accent: 'amber',
    title: 'Even een korte pauze',
    subtitle: 'We zijn over enkele minuten weer terug bij de balie',
    body: 'Lopende bestellingen worden gewoon afgerond en klaargezet.',
    showOrders: true
  },
  {
    id: 'promo',
    emoji: '🔥',
    label: 'Speciale Actie',
    accent: 'cyan',
    title: 'Vandaag Extra Voordeel!',
    subtitle: 'Vraag aan de kassa naar onze verse dagdeal',
    body: 'Alleen vandaag extra scherp geprijsd zolang de voorraad strekt.',
    showOrders: true
  },
  {
    id: 'closed',
    emoji: '🔒',
    label: 'Gesloten',
    accent: 'rose',
    title: 'Balie Momenteel Gesloten',
    subtitle: 'Bedankt voor je bezoek — graag tot snel!',
    body: 'De keuken en kassa zijn nu gesloten.',
    showOrders: false
  },
  {
    id: 'custom',
    emoji: '✨',
    label: 'Eigen Scherm',
    accent: 'purple',
    title: 'Speciale Melding',
    subtitle: 'Pas deze tekst aan voor de monitor',
    body: '',
    showOrders: false
  }
];

export const RemoteMonitorModal: React.FC<RemoteMonitorModalProps> = ({
  isOpen,
  onClose,
  initialDeviceId,
  bypassPairing = false
}) => {
  const {
    activeSessions,
    deviceId,
    sendRemoteSessionCommand,
    setSessionSpecialScreen,
    setSessionRemoteLock,
    renameSessionDevice,
    requestSessionPairingCode,
    orders,
    products,
    activeBrand,
    brandConfig,
    customBranding,
    pickupClosed,
    orderStopActive,
    currentPosUser
  } = useApp();

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [labelDraft, setLabelDraft] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [enlargedPreview, setEnlargedPreview] = useState<boolean>(false);
  const [nowTime, setNowTime] = useState<string>('');
  const [nowDate, setNowDate] = useState<string>('');
  const [newsCfg, setNewsCfg] = useState(() => getNewsConfig());
  const [pairCodeInput, setPairCodeInput] = useState<string>('');
  const [pairError, setPairError] = useState<string>('');
  const [requestingCode, setRequestingCode] = useState<boolean>(false);
  const [pinVerifiedCodes, setPinVerifiedCodes] = useState<Record<string, string>>({});
  const [pairedCodes, setPairedCodes] = useState<Record<string, string>>(() => {
    try {
      const raw = sessionStorage.getItem('wd_paired_monitor_codes');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  // Special Screen Builder State
  const [spPreset, setSpPreset] = useState<SpecialScreenPreset>('welcome');
  const [spAccent, setSpAccent] = useState<SpecialScreenAccent>('emerald');
  const [spTitle, setSpTitle] = useState<string>('Welkom bij onze balie!');
  const [spSubtitle, setSpSubtitle] = useState<string>('Bestel snel en eenvoudig aan de kassa');
  const [spBody, setSpBody] = useState<string>('Vers bereid terwijl je wacht.');
  const [spShowClock, setSpShowClock] = useState<boolean>(true);
  const [spShowOrders, setSpShowOrders] = useState<boolean>(true);
  const [isSending, setIsSending] = useState<boolean>(false);

  // Remote Lock State (random 6-digit or custom code)
  const makeRandomLockCode = () => String(Math.floor(100000 + Math.random() * 900000));
  const [lockCodeMode, setLockCodeMode] = useState<'random' | 'custom'>('random');
  const [lockCodeDraft, setLockCodeDraft] = useState<string>(() => makeRandomLockCode());
  const [lockReasonDraft, setLockReasonDraft] = useState<string>('');
  const [isLockBusy, setIsLockBusy] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    const syncClock = () => {
      const d = new Date();
      setNowTime(d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      setNowDate(d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' }));
    };
    syncClock();
    setNewsCfg(getNewsConfig());
    const t = setInterval(syncClock, 1000);
    const onNews = () => setNewsCfg(getNewsConfig());
    window.addEventListener('wd_news_config_updated', onNews);
    return () => {
      clearInterval(t);
      window.removeEventListener('wd_news_config_updated', onNews);
    };
  }, [isOpen]);

  // Sort sessions: non-current monitors first (since user manages unseen second screens!), then current device
  const sortedSessions = useMemo(() => {
    return [...activeSessions].sort((a, b) => {
      if (a.device_id === deviceId && b.device_id !== deviceId) return 1;
      if (a.device_id !== deviceId && b.device_id === deviceId) return -1;
      return (b.last_seen || '').localeCompare(a.last_seen || '');
    });
  }, [activeSessions, deviceId]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialDeviceId && activeSessions.some(s => s.device_id === initialDeviceId)) {
      setSelectedDeviceId(initialDeviceId);
      return;
    }
    if (!selectedDeviceId || !activeSessions.some(s => s.device_id === selectedDeviceId)) {
      const other = sortedSessions.find(s => s.device_id !== deviceId) || sortedSessions[0];
      if (other) setSelectedDeviceId(other.device_id);
    }
  }, [isOpen, initialDeviceId, activeSessions, sortedSessions, selectedDeviceId, deviceId]);

  const selectedSession: PosSession | undefined = useMemo(
    () => sortedSessions.find(s => s.device_id === selectedDeviceId) || sortedSessions[0],
    [sortedSessions, selectedDeviceId]
  );

  useEffect(() => {
    if (!selectedSession) return;
    setLabelDraft(selectedSession.device_label || '');
    setPairCodeInput('');
    setPairError('');
    if (selectedSession.special_screen?.active) {
      const sp = selectedSession.special_screen;
      setSpPreset(sp.preset || 'custom');
      setSpAccent(sp.accent || 'amber');
      setSpTitle(sp.title || '');
      setSpSubtitle(sp.subtitle || '');
      setSpBody(sp.body || '');
      setSpShowClock(sp.show_clock !== false);
      setSpShowOrders(Boolean(sp.show_orders));
    }
  }, [selectedSession?.device_id]);

  // Complete PIN + target acceptance pairing automatically as soon as target screen clicks Accepteren
  useEffect(() => {
    if (!isOpen || !selectedSession) return;
    const req = selectedSession.pairing_request;
    if (req?.rejected) {
      setPairError('Het andere scherm heeft het koppelverzoek geweigerd.');
      return;
    }
    if (
      req?.accepted &&
      selectedSession.pairing_code &&
      pinVerifiedCodes[selectedSession.device_id] === selectedSession.pairing_code &&
      pairedCodes[selectedSession.device_id] !== selectedSession.pairing_code
    ) {
      const next = { ...pairedCodes, [selectedSession.device_id]: selectedSession.pairing_code };
      setPairedCodes(next);
      try {
        sessionStorage.setItem('wd_paired_monitor_codes', JSON.stringify(next));
      } catch {}
      setPairCodeInput('');
      setPairError('');
      showToast(`Monitor geaccepteerd & gekoppeld: ${selectedSession.device_label || selectedSession.user_name}!`, 'success');
    }
  }, [isOpen, selectedSession, pinVerifiedCodes, pairedCodes]);

  if (!isOpen) return null;

  const isKoekploeg = activeBrand === 'koekploeg';
  const hasCustom = Boolean(customBranding?.useCustomBranding || customBranding?.realRestaurantMode);
  const brandTitle = hasCustom ? customBranding.storeName : brandConfig.name;
  const brandEmoji = hasCustom ? customBranding.logoEmoji : (isKoekploeg ? '🧇' : '🍔');

  const baseUrl = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';
  const tvScreenUrl = `${baseUrl}?screen=afhaal&tv=1&fulltv=1&embed=1`;
  const widgetScreenUrl = `${baseUrl}?screen=afhaal&embed=1`;

  const handleCopy = (key: string, val: string, label: string) => {
    navigator.clipboard?.writeText(val).then(
      () => {
        setCopiedKey(key);
        showToast(`${label} gekopieerd!`, 'success');
        setTimeout(() => setCopiedKey(null), 2000);
      },
      () => showToast(val, 'info')
    );
  };

  const applyPreset = (p: typeof SPECIAL_PRESETS[number]) => {
    setSpPreset(p.id);
    setSpAccent(p.accent);
    setSpTitle(p.title);
    setSpSubtitle(p.subtitle);
    setSpBody(p.body);
    setSpShowOrders(p.showOrders);
  };

  const handlePushSpecialScreen = async () => {
    if (!selectedSession) return;
    if (!spTitle.trim()) {
      showToast('Vul eerst een titel in voor het speciaal beeld.', 'warning');
      return;
    }
    setIsSending(true);
    const payload: RemoteSpecialScreen = {
      active: true,
      preset: spPreset,
      title: spTitle.trim(),
      subtitle: spSubtitle.trim(),
      body: spBody.trim(),
      accent: spAccent,
      show_clock: spShowClock,
      show_orders: spShowOrders,
      updated_at: Date.now(),
      updated_by: currentPosUser?.name || 'Beheerder'
    };
    const res = await setSessionSpecialScreen(selectedSession.device_id, payload);
    setIsSending(false);
    showToast(res.message, res.success ? 'success' : 'error');
  };

  const handleClearSpecialScreen = async () => {
    if (!selectedSession) return;
    setIsSending(true);
    const res = await setSessionSpecialScreen(selectedSession.device_id, null);
    setIsSending(false);
    showToast(res.message, res.success ? 'success' : 'error');
  };

  const handleActivateRemoteLock = async () => {
    if (!selectedSession) return;
    const code = lockCodeDraft.trim().toUpperCase();
    if (!code || code.length < 3) {
      showToast('Kies een ontgrendelcode van minimaal 3 tekens.', 'warning');
      return;
    }
    setIsLockBusy(true);
    const payload: RemoteDeviceLock = {
      active: true,
      unlock_code: code,
      reason: lockReasonDraft.trim() || undefined,
      locked_by: currentPosUser?.name || currentPosUser?.username || 'Beheerder',
      locked_by_device_id: deviceId,
      locked_at: Date.now(),
      is_random_code: lockCodeMode === 'random',
    };
    const res = await setSessionRemoteLock(selectedSession.device_id, payload);
    setIsLockBusy(false);
    if (res.success) {
      showToast(`Scherm geblokkeerd! Eenmalige code: ${code}`, 'success');
    } else {
      showToast(res.message, 'error');
    }
  };

  const handleLiftRemoteLock = async () => {
    if (!selectedSession) return;
    setIsLockBusy(true);
    const res = await setSessionRemoteLock(selectedSession.device_id, null);
    setIsLockBusy(false);
    if (res.success) {
      setLockReasonDraft('');
      setLockCodeDraft(makeRandomLockCode());
      showToast('Blokkade opgeheven!', 'success');
    } else {
      showToast(res.message, 'error');
    }
  };

  const getSessionActivityBadge = (s: PosSession): { label: string; cls: string; busy: boolean } => {
    if (s.remote_lock?.active) {
      return { label: 'Geblokkeerd', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40', busy: true };
    }
    if (s.special_screen?.active) {
      return { label: 'Speciaal Beeld', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40', busy: true };
    }
    const cartCount = Number(s.live_summary?.cart_count || 0);
    if (s.pos_screen === 'kassa' && cartCount > 0) {
      return { label: `Bezig in kassa (${cartCount})`, cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40', busy: true };
    }
    if (s.pos_screen === 'keuken') {
      return { label: 'Bezig in keuken', cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40', busy: true };
    }
    if (s.pos_screen === 'bezorgers') {
      return { label: 'Bezorging actief', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40', busy: true };
    }
    if (s.pos_screen === 'sumup_terminal') {
      return { label: 'WerkPin actief', cls: 'bg-blue-500/20 text-blue-300 border-blue-500/40', busy: true };
    }
    if (s.pos_screen === 'afhaal' || s.tv_mode) {
      return { label: 'Afhaalscherm', cls: 'bg-slate-800 text-slate-300 border-slate-700', busy: false };
    }
    const ageMs = s.last_seen ? Date.now() - new Date(s.last_seen).getTime() : 0;
    if (ageMs > 120000) {
      return { label: 'Inactief', cls: 'bg-slate-900 text-slate-500 border-slate-800', busy: false };
    }
    return { label: 'Stand-by', cls: 'bg-slate-800 text-slate-300 border-slate-700', busy: false };
  };

  const handleSendScreenSwitch = async (
    label: string,
    cmd: {
      target_app_mode?: 'pos' | 'werkpay' | 'split' | 'setup';
      target_pos_screen?: any;
      force_tv_mode?: boolean;
      reload?: boolean;
    }
  ) => {
    if (!selectedSession) return;
    setIsSending(true);
    const res = await sendRemoteSessionCommand(selectedSession.device_id, cmd);
    setIsSending(false);
    showToast(`${label}: ${res.message}`, res.success ? 'success' : 'error');
  };

  const prepOrders = orders.filter(o => isOrderInProgress(o.status) && o.orderType !== 'delivery').slice(0, 6);
  const readyOrders = orders.filter(o => isOrderReady(o.status) && o.orderType !== 'delivery').slice(0, 6);
  const kitchenOpen = orders.filter(o => o.status === 'new' || isOrderInProgress(o.status)).slice(0, 6);

  const isSessionPaired = (session?: PosSession | null): boolean => {
    if (!session) return false;
    if (bypassPairing) return true;
    if (session.device_id === deviceId) return true;
    if (!session.pairing_code) return false;
    if (pairedCodes[session.device_id] !== session.pairing_code) return false;
    if (session.pairing_request?.rejected) return false;
    return Boolean(session.pairing_request?.accepted);
  };

  const selectedPaired = isSessionPaired(selectedSession);

  const handleRequestPairingCodeOnTarget = async () => {
    if (!selectedSession) return;
    setRequestingCode(true);
    setPairError('');
    const res = await requestSessionPairingCode(selectedSession.device_id);
    setRequestingCode(false);
    if (res.success) {
      showToast(res.message, 'info');
    } else {
      setPairError(res.message);
    }
  };

  const handleVerifyPairingCode = () => {
    if (!selectedSession) return;
    const cleanInput = pairCodeInput.replace(/\s+/g, '').trim();
    if (!selectedSession.pairing_code) {
      setPairError('Doelmonitor heeft nog geen actieve koppelcode gestuurd. Wacht enkele seconden of vernieuw het andere scherm.');
      return;
    }
    if (cleanInput !== selectedSession.pairing_code) {
      setPairError('Onjuiste koppelcode! Controleer de 6 cijfers die op de andere monitor verschijnen.');
      return;
    }
    if (selectedSession.pairing_request?.rejected) {
      setPairError('De gebruiker op het andere scherm heeft het koppelverzoek geweigerd.');
      return;
    }
    setPinVerifiedCodes(prev => ({ ...prev, [selectedSession.device_id]: selectedSession.pairing_code! }));
    if (!selectedSession.pairing_request?.accepted) {
      setPairError('');
      showToast('Code klopt! Wacht nu tot het andere scherm op "Accepteren" klikt.', 'info');
      return;
    }
    const next = { ...pairedCodes, [selectedSession.device_id]: selectedSession.pairing_code };
    setPairedCodes(next);
    try {
      sessionStorage.setItem('wd_paired_monitor_codes', JSON.stringify(next));
    } catch {}
    setPairCodeInput('');
    setPairError('');
    showToast(`Monitor gekoppeld: ${selectedSession.device_label || selectedSession.user_name}!`, 'success');
  };

  const handleUnpairSelected = () => {
    if (!selectedSession) return;
    const next = { ...pairedCodes };
    delete next[selectedSession.device_id];
    setPairedCodes(next);
    setPinVerifiedCodes(prev => {
      const copy = { ...prev };
      delete copy[selectedSession.device_id];
      return copy;
    });
    try {
      sessionStorage.setItem('wd_paired_monitor_codes', JSON.stringify(next));
    } catch {}
    showToast('Monitor ontkoppeld.', 'info');
  };

  const renderLiveMonitorPreview = (session: PosSession, large: boolean) => {
    if (session.special_screen?.active) {
      return (
        <SpecialScreenContent
          screen={session.special_screen}
          orders={orders}
          brandTitle={brandTitle}
          brandEmoji={brandEmoji}
          compact={!large}
          timeStr={nowTime}
          dateStr={nowDate}
        />
      );
    }

    if (session.app_mode === 'pos' && session.pos_screen === 'afhaal') {
      if (orderStopActive || pickupClosed) {
        return (
          <div className="w-full h-full bg-slate-950 flex flex-col items-center justify-center p-4 text-center">
            <span className="text-3xl mb-1">{orderStopActive ? '⚠️' : '🔴'}</span>
            <p className="font-black text-rose-400 uppercase text-sm">
              {orderStopActive ? 'Tijdelijke Bestelstop' : 'Afhaalbalie Gesloten'}
            </p>
            <p className="text-[10px] text-slate-400 mt-1">NOS Ticker &amp; klok actief</p>
          </div>
        );
      }

      return (
        <div className="w-full h-full bg-slate-950 text-white p-3 flex flex-col gap-2 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm">{brandEmoji}</span>
              <span className="font-black text-xs truncate uppercase">{newsCfg.personalization?.customTitle || brandTitle}</span>
              {session.tv_mode && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[8px] font-black uppercase">
                  TV Fullscreen
                </span>
              )}
            </div>
            <span className="px-2 py-0.5 rounded bg-slate-900 border border-emerald-500/40 font-mono font-black text-xs text-emerald-400 tabular-nums">
              {nowTime || '12:00:00'}
            </span>
          </div>

          <div className="flex-1 grid grid-cols-12 gap-2 min-h-0">
            <div className="col-span-4 rounded-xl bg-slate-900 border border-amber-500/40 p-2 flex flex-col min-h-0">
              <div className="text-[9px] font-black text-amber-400 uppercase mb-1">⏳ Bereiden ({prepOrders.length})</div>
              <div className="space-y-1 overflow-hidden">
                {prepOrders.length === 0 ? (
                  <p className="text-[9px] text-slate-500">Leeg</p>
                ) : (
                  prepOrders.slice(0, 4).map(o => (
                    <div key={o.no} className="px-1.5 py-0.5 rounded bg-slate-950 border border-amber-500/30 flex justify-between text-[10px] font-mono">
                      <span className="font-black text-amber-300">#{o.no}</span>
                      <span className="text-slate-400 truncate max-w-[60px]">{o.identifier || 'Afhaal'}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="col-span-4 rounded-xl bg-slate-900 border-2 border-emerald-500/60 p-2 flex flex-col min-h-0">
              <div className="text-[9px] font-black text-emerald-400 uppercase mb-1">🔔 Klaar ({readyOrders.length})</div>
              <div className="grid grid-cols-1 gap-1 overflow-hidden">
                {readyOrders.length === 0 ? (
                  <p className="text-[9px] text-slate-500">Geen klaar</p>
                ) : (
                  readyOrders.slice(0, 4).map(o => (
                    <div key={o.no} className="px-2 py-1 rounded bg-emerald-950/70 border border-emerald-400/60 flex items-center justify-between">
                      <span className="font-mono font-black text-sm text-emerald-300">#{o.no}</span>
                      <span className="text-[9px] text-white font-bold truncate max-w-[60px]">{o.identifier || 'Afhaal'}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="col-span-4 rounded-xl bg-slate-900 border border-blue-500/30 p-2 flex flex-col min-h-0">
              <div className="text-[9px] font-black text-blue-300 uppercase mb-1">📖 Live Menu</div>
              <div className="space-y-1 overflow-hidden">
                {products.filter(p => p.inStock).slice(0, 5).map(p => (
                  <div key={p.id} className="flex justify-between text-[9px] border-b border-slate-800/70 pb-0.5">
                    <span className="truncate text-slate-200">{p.emoji} {p.name}</span>
                    <span className="font-mono text-amber-300 font-bold shrink-0">€{p.price.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="px-2 py-1 rounded-lg bg-slate-900 border border-rose-600/40 flex items-center justify-between text-[9px]">
            <span className="px-1.5 py-0.5 bg-[#E3000F] text-white font-black rounded text-[8px]">NOS</span>
            <span className="text-slate-300 truncate mx-2 font-semibold">
              {newsCfg.isCustomAlertActive ? newsCfg.customAlertText : 'Live nieuwsbalk actief op scherm'}
            </span>
            <span className="font-mono text-amber-400 shrink-0">{newsCfg.personalization?.tvScale || 'auto'}</span>
          </div>
        </div>
      );
    }

    if (session.app_mode === 'pos' && session.pos_screen === 'keuken') {
      return (
        <div className="w-full h-full bg-slate-950 p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <span className="text-xs font-black text-amber-400 flex items-center gap-1.5">
              <ChefHat className="w-4 h-4" />
              <span>Keuken (KDS) Live Preview</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400">{kitchenOpen.length} open</span>
          </div>
          <div className="flex-1 grid grid-cols-3 gap-2 overflow-hidden">
            {kitchenOpen.length === 0 ? (
              <div className="col-span-3 flex items-center justify-center text-xs text-slate-500">Geen openstaande keukentickets</div>
            ) : (
              kitchenOpen.slice(0, 6).map(o => (
                <div key={o.no} className="rounded-xl bg-slate-900 border border-amber-500/30 p-2 flex flex-col justify-between">
                  <div className="flex justify-between text-xs font-mono font-black text-amber-300">
                    <span>#{o.no}</span>
                    <span className="text-[9px] text-slate-400">{o.time}</span>
                  </div>
                  <div className="text-[10px] text-slate-200 font-semibold truncate">
                    {o.items?.map(i => `${i.qty}× ${i.name}`).join(', ')}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      );
    }

    const ls = session.live_summary || {};
    const liveCartItems = Array.isArray(ls.cartItems) ? ls.cartItems : [];
    const liveCartCount = Number(ls.cartCount || 0);
    const liveCartTotal = Number(ls.cartTotal || 0);
    const sessionBrand = ls.brand === 'werkpay' ? 'Werkdonalds' : ls.brand === 'koekploeg' ? 'De Koekploeg' : brandTitle;

    if (session.app_mode === 'werkpay') {
      return (
        <div className="w-full h-full bg-slate-950 p-3 flex flex-col gap-2 overflow-hidden">
          <div className="flex items-center justify-between border-b border-cyan-500/30 pb-1.5">
            <span className="text-xs font-black text-cyan-300 flex items-center gap-1.5">
              <CreditCard className="w-4 h-4" />
              <span>WerkPay Digitale Bank — Live</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400 uppercase">{ls.werkpayScreen || 'wallet'}</span>
          </div>
          <div className="flex-1 grid grid-cols-12 gap-2 min-h-0">
            <div className="col-span-6 rounded-xl bg-gradient-to-br from-cyan-950 to-slate-900 border border-cyan-500/40 p-2.5 flex flex-col justify-between">
              <div className="text-[10px] font-bold text-cyan-300 uppercase">Ingelogde Rekening</div>
              <div>
                <div className="text-sm font-black text-white truncate">{ls.werkpayHolder || session.user_name}</div>
                <div className="text-lg font-mono font-black text-emerald-300">
                  {ls.werkpayBalance !== null && ls.werkpayBalance !== undefined
                    ? ls.werkpayBalance >= 999999 ? '€ ∞' : `€ ${Number(ls.werkpayBalance).toFixed(2)}`
                    : '—'}
                </div>
              </div>
            </div>
            <div className="col-span-6 rounded-xl bg-slate-900 border border-slate-800 p-2.5 flex flex-col justify-between">
              <div className="text-[10px] font-bold text-slate-400 uppercase">Systeem Status</div>
              <div className="space-y-1 text-[10px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">Open orders:</span>
                  <span className="font-mono font-bold text-amber-300">{prepOrders.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Klaar voor balie:</span>
                  <span className="font-mono font-bold text-emerald-300">{readyOrders.length}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (session.app_mode === 'split') {
      return (
        <div className="w-full h-full bg-slate-950 p-3 grid grid-cols-2 gap-2 overflow-hidden">
          <div className="rounded-xl bg-slate-900 border border-amber-500/40 p-2.5 flex flex-col justify-between">
            <div className="text-[10px] font-black text-amber-300 uppercase">🍔 Live Kassa ({sessionBrand})</div>
            <div className="space-y-1">
              <div className="text-xs font-bold text-white">{liveCartCount} items in winkelmand</div>
              <div className="text-base font-mono font-black text-amber-300">€ {liveCartTotal.toFixed(2)}</div>
            </div>
          </div>
          <div className="rounded-xl bg-slate-900 border border-cyan-500/40 p-2.5 flex flex-col justify-between">
            <div className="text-[10px] font-black text-cyan-300 uppercase">💳 WerkPay Bank</div>
            <div className="space-y-1">
              <div className="text-xs font-bold text-white truncate">{ls.werkpayHolder || 'Niet ingelogd'}</div>
              <div className="text-base font-mono font-black text-emerald-300">
                {ls.werkpayBalance !== null && ls.werkpayBalance !== undefined
                  ? ls.werkpayBalance >= 999999 ? '€ ∞' : `€ ${Number(ls.werkpayBalance).toFixed(2)}`
                  : '€ 0.00'}
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (session.pos_screen === 'volgscherm') {
      return (
        <div className="w-full h-full bg-slate-950 p-3 flex flex-col gap-2 overflow-hidden">
          <div className="flex items-center justify-between border-b border-purple-500/30 pb-1.5">
            <span className="text-xs font-black text-purple-300 flex items-center gap-1.5">
              <Radio className="w-4 h-4" />
              <span>OrderRadar Live Preview</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400">{nowTime || '12:00:00'}</span>
          </div>
          <div className="flex-1 grid grid-cols-2 gap-2 min-h-0">
            <div className="rounded-xl bg-slate-900 border border-amber-500/40 p-2 overflow-hidden">
              <div className="text-[9px] font-black text-amber-300 uppercase mb-1">⏳ In Bereiding ({prepOrders.length})</div>
              <div className="flex flex-wrap gap-1">
                {prepOrders.slice(0, 6).map(o => (
                  <span key={o.no} className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 font-mono text-[10px] font-black">#{o.no}</span>
                ))}
              </div>
            </div>
            <div className="rounded-xl bg-slate-900 border border-emerald-500/50 p-2 overflow-hidden">
              <div className="text-[9px] font-black text-emerald-300 uppercase mb-1">✅ Afhalen ({readyOrders.length})</div>
              <div className="flex flex-wrap gap-1">
                {readyOrders.slice(0, 6).map(o => (
                  <span key={o.no} className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200 font-mono text-[10px] font-black">#{o.no}</span>
                ))}
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (session.pos_screen === 'sumup_terminal' || session.pos_screen === 'loyalty_terminal') {
      return (
        <div className="w-full h-full bg-slate-950 p-3 flex flex-col gap-2 overflow-hidden">
          <div className="flex items-center justify-between border-b border-cyan-500/30 pb-1.5">
            <span className="text-xs font-black text-cyan-300 flex items-center gap-1.5">
              <CreditCard className="w-4 h-4" />
              <span>{session.pos_screen === 'loyalty_terminal' ? 'WerkLoyalty Spaarpaal' : 'WerkPin Terminal'} — Live</span>
            </span>
            <span className="text-[10px] font-mono text-emerald-400">{session.user_name}</span>
          </div>
          <div className="flex-1 rounded-xl bg-slate-900 border border-slate-800 p-3 flex items-center justify-between">
            <div>
              <div className="text-[10px] text-slate-400 uppercase font-bold">Actief Bedrag / Winkelmand</div>
              <div className="text-2xl font-mono font-black text-cyan-300">€ {liveCartTotal.toFixed(2)}</div>
              <div className="text-[10px] text-slate-400 mt-0.5">{liveCartCount} geselecteerde items</div>
            </div>
            <div className="text-right space-y-1 text-[10px]">
              <div className="px-2 py-1 rounded bg-amber-500/15 text-amber-300 font-bold">{prepOrders.length} in keuken</div>
              <div className="px-2 py-1 rounded bg-emerald-500/15 text-emerald-300 font-bold">{readyOrders.length} klaar</div>
            </div>
          </div>
        </div>
      );
    }

    // Default Kassa / Voorraad / Manager / Bonnen / Pickup Control live preview
    return (
      <div className="w-full h-full bg-slate-950 p-3 flex flex-col gap-2 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
          <span className="text-xs font-black text-blue-300 flex items-center gap-1.5 truncate">
            <Utensils className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{sessionBrand} · {session.pos_screen.toUpperCase()}</span>
          </span>
          <span className="text-[10px] font-mono text-slate-400 shrink-0">{session.user_name}</span>
        </div>

        <div className="flex-1 grid grid-cols-12 gap-2 min-h-0">
          <div className="col-span-7 rounded-xl bg-slate-900 border border-slate-800 p-2 flex flex-col min-h-0">
            <div className="text-[9px] font-black text-slate-300 uppercase mb-1 flex justify-between">
              <span>🛒 Live Winkelmand ({liveCartCount})</span>
              <span className="text-amber-300 font-mono">€ {liveCartTotal.toFixed(2)}</span>
            </div>
            {liveCartItems.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-[10px] text-slate-500">
                Winkelmand leeg — wachtend op bestelling
              </div>
            ) : (
              <div className="space-y-1 overflow-hidden">
                {liveCartItems.slice(0, 4).map((it: any, i: number) => (
                  <div key={i} className="flex justify-between text-[10px] border-b border-slate-800/70 pb-0.5">
                    <span className="truncate text-slate-200">{it.qty}× {it.name}</span>
                    <span className="font-mono text-cyan-300 shrink-0">€ {(Number(it.price || 0) * Number(it.qty || 1)).toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="col-span-5 rounded-xl bg-slate-900 border border-slate-800 p-2 flex flex-col justify-between min-h-0 text-[10px]">
            <div className="text-[9px] font-black text-cyan-300 uppercase">📊 Live Status</div>
            <div className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Bereiden:</span>
                <span className="font-mono font-bold text-amber-300">{prepOrders.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Klaar:</span>
                <span className="font-mono font-bold text-emerald-300">{readyOrders.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Menu-items:</span>
                <span className="font-mono font-bold text-slate-200">{products.filter(p => p.inStock).length}</span>
              </div>
              {typeof ls.lowStockCount === 'number' && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Lage voorraad:</span>
                  <span className={`font-mono font-bold ${ls.lowStockCount > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>{ls.lowStockCount}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[110] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-6xl shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 bg-slate-950/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-300">
              <Monitor className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white flex items-center gap-2">
                <span>Tweede Scherm &amp; Monitor Beheer</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-black uppercase">
                  {activeSessions.length} online
                </span>
                {bypassPairing && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-black uppercase">
                    Ops Toegang
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-400">
                {bypassPairing
                  ? 'Directe Ops toegang zonder Bluetooth-koppelcode: bekijk live previews, wissel schermen en stuur een Speciaal Beeld.'
                  : 'Koppel andere schermen via de 6-cijferige Bluetooth-koppelcode, bekijk live previews en stuur een Speciaal Beeld.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopy('tv_url', tvScreenUrl, 'Tweede Scherm (Full TV) URL')}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/30 text-xs font-bold flex items-center gap-1.5 transition"
            >
              {copiedKey === 'tv_url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>Kopieer TV URL</span>
            </button>

            <a
              href={tvScreenUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 transition shadow"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Tweede Scherm</span>
            </a>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 custom-scroll">
          {/* LEFT: Connected Monitors List */}
          <div className="lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-slate-300">
                Actieve Schermen &amp; Sessies
              </span>
              <span className="text-[10px] font-mono text-slate-500">Live hartslag</span>
            </div>

            <div className="space-y-2 max-h-[340px] lg:max-h-[470px] overflow-y-auto pr-1 custom-scroll">
              {sortedSessions.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center text-xs text-slate-500">
                  Geen actieve sessies gevonden. Open een tweede venster of apparaat om het hier live te zien.
                </div>
              ) : (
                sortedSessions.map(s => {
                  const isSelected = selectedSession?.device_id === s.device_id;
                  const isMe = s.device_id === deviceId;
                  return (
                    <button
                      key={s.device_id}
                      type="button"
                      onClick={() => {
                        setSelectedDeviceId(s.device_id);
                        setLabelDraft(s.device_label || '');
                      }}
                      className={`w-full text-left p-3 rounded-2xl border-2 transition space-y-1.5 ${
                        isSelected
                          ? 'bg-cyan-950/30 border-cyan-400 shadow-lg'
                          : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {s.tv_mode || s.pos_screen === 'afhaal' ? (
                            <Tv className="w-4 h-4 text-amber-400 shrink-0" />
                          ) : s.user_agent.toLowerCase().includes('mobiel') ? (
                            <Smartphone className="w-4 h-4 text-cyan-400 shrink-0" />
                          ) : (
                            <Laptop className="w-4 h-4 text-cyan-400 shrink-0" />
                          )}
                          <span className="font-black text-xs text-white truncate">
                            {s.device_label || s.user_name}
                          </span>
                        </div>
                        <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        {(() => {
                          const act = getSessionActivityBadge(s);
                          return (
                            <span className={`px-1.5 py-0.5 rounded border font-bold inline-flex items-center gap-1 ${act.cls}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${s.remote_lock?.active ? 'bg-rose-400' : act.busy ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                              <span>{act.label}</span>
                            </span>
                          );
                        })()}
                        <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-purple-300 uppercase">
                          {s.app_mode}/{s.pos_screen}
                        </span>
                        {isMe ? (
                          <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold">
                            Dit scherm
                          </span>
                        ) : isSessionPaired(s) ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold flex items-center gap-1">
                            <Unlock className="w-2.5 h-2.5" />
                            <span>Gekoppeld</span>
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-bold flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5" />
                            <span>Code vereist</span>
                          </span>
                        )}
                      </div>

                      <div className="text-[10px] font-mono text-slate-500 flex items-center justify-between">
                        <span className="truncate">{s.device_id}</span>
                        <span>{s.viewport || s.user_agent}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Quick Embed Link Box */}
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
              <div className="font-black text-slate-200 flex items-center gap-1.5">
                <Tv className="w-4 h-4 text-amber-400" />
                <span>Snelle Monitor Koppeling</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Open het tweede tabblad of sleep dit naar je achterste monitor. Daarna verschijnt hij direct in de lijst hierboven.
              </p>
              <button
                type="button"
                onClick={() => handleCopy('widget_url', widgetScreenUrl, 'Minimale Afhaal-Widget URL')}
                className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-300 flex items-center justify-between"
              >
                <span>Minimale Afhaal-Widget kopiëren</span>
                {copiedKey === 'widget_url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* RIGHT: Live Preview & Remote Controls */}
          <div className="lg:col-span-8 space-y-4">
            {!selectedSession ? (
              <div className="h-full min-h-[320px] rounded-3xl bg-slate-950 border border-slate-800 flex items-center justify-center text-xs text-slate-500">
                Selecteer een actieve monitor links om een live preview en besturing te openen.
              </div>
            ) : (
              <>
                {!selectedPaired ? (
                  <div className="p-6 sm:p-8 rounded-3xl bg-slate-950 border-2 border-cyan-500/40 shadow-2xl space-y-5 text-center">
                    <div className="w-16 h-16 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 mx-auto">
                      <Bluetooth className="w-8 h-8" />
                    </div>
                    <div className="space-y-1.5 max-w-md mx-auto">
                      <h3 className="text-lg font-black text-white">
                        Bluetooth-stijl Monitor Koppeling Vereist
                      </h3>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Om <strong className="text-white">{selectedSession.device_label || selectedSession.user_name}</strong> te bekijken en te besturen, klik je op de knop hieronder om de 6-cijferige koppelcode op die monitor te tonen en vul je de code in.
                      </p>
                    </div>

                    <div className="flex flex-col items-center gap-3 max-w-sm mx-auto">
                      <button
                        type="button"
                        disabled={requestingCode}
                        onClick={handleRequestPairingCodeOnTarget}
                        className="w-full py-2.5 px-4 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/50 text-cyan-200 font-black text-xs flex items-center justify-center gap-2 transition"
                      >
                        <Bluetooth className="w-4 h-4" />
                        <span>{requestingCode ? 'Code opvragen...' : 'Toon Koppelcode op Monitor'}</span>
                      </button>

                      <div className="w-full flex items-center gap-2">
                        <div className="relative flex-1">
                          <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={7}
                            value={pairCodeInput}
                            onChange={e => {
                              setPairCodeInput(e.target.value.replace(/[^\d\s]/g, ''));
                              setPairError('');
                            }}
                            onKeyDown={e => {
                              if (e.key === 'Enter') handleVerifyPairingCode();
                            }}
                            placeholder="6-cijferige code"
                            className="w-full bg-slate-900 border-2 border-slate-700 focus:border-cyan-400 rounded-xl pl-9 pr-3 py-2.5 text-center font-mono text-base font-black tracking-[0.25em] text-white outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleVerifyPairingCode}
                          className="py-2.5 px-5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 font-black text-xs shadow-lg transition shrink-0"
                        >
                          Koppel
                        </button>
                      </div>

                      {selectedSession.pairing_code &&
                        pinVerifiedCodes[selectedSession.device_id] === selectedSession.pairing_code &&
                        !selectedSession.pairing_request?.accepted &&
                        !selectedSession.pairing_request?.rejected && (
                          <div className="text-xs font-bold text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 w-full animate-pulse">
                            ✅ Code klopt! Wacht nu tot de andere monitor op &quot;Accepteren&quot; klikt...
                          </div>
                        )}

                      {pairError && (
                        <p className="text-xs font-bold text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2 w-full">
                          {pairError}
                        </p>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-500">
                      Zowel de 6-cijferige code als een klik op &quot;Accepteren&quot; op het andere scherm is vereist (behalve wanneer je als medewerker bent ingelogd).
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Selected Monitor Header + Rename */}
                    <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                        <Pencil className="w-4 h-4 text-cyan-400 shrink-0" />
                        <input
                          type="text"
                          value={labelDraft}
                          onChange={e => setLabelDraft(e.target.value)}
                          placeholder="Geef monitor een naam (bijv. Achterste TV Balie)"
                          className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await renameSessionDevice(selectedSession.device_id, labelDraft);
                            showToast(res.message, res.success ? 'success' : 'error');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black transition shrink-0"
                        >
                          Naam Opslaan
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        {!bypassPairing && selectedSession.device_id !== deviceId && (
                          <button
                            type="button"
                            onClick={handleUnpairSelected}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-950/60 text-slate-300 hover:text-rose-300 text-xs font-bold border border-slate-700 transition"
                          >
                            Ontkoppelen
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEnlargedPreview(prev => !prev)}
                          className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-700"
                        >
                          {enlargedPreview ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                          <span>{enlargedPreview ? 'Normale Preview' : 'Vergroot Preview'}</span>
                        </button>
                      </div>
                    </div>

                {/* LIVE 16:9 PREVIEW STAGE */}
                <div className="rounded-2xl bg-slate-950 border-2 border-slate-800 overflow-hidden shadow-2xl">
                  <div className="px-3.5 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[11px]">
                    <div className="flex items-center gap-2 font-bold text-slate-200">
                      <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Live Monitor Preview — {selectedSession.device_label || selectedSession.user_name}</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[10px] text-slate-400">
                      <span>{selectedSession.viewport || 'Onbekende resolutie'}</span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold">LIVE</span>
                    </div>
                  </div>
                  <div className={`w-full ${enlargedPreview ? 'h-[360px] sm:h-[420px]' : 'aspect-video max-h-[280px]'} bg-slate-950`}>
                    {renderLiveMonitorPreview(selectedSession, enlargedPreview)}
                  </div>
                </div>

                {/* REMOTE SCREEN SWITCHER */}
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-cyan-300">
                      Scherm op Afstand Wisselen
                    </span>
                    <span className="text-[10px] text-slate-500">Wijzigt direct op de gekozen monitor</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() =>
                        handleSendScreenSwitch('Afhaalscherm', {
                          target_app_mode: 'pos',
                          target_pos_screen: 'afhaal',
                          force_tv_mode: true
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-black flex items-center gap-1.5 transition"
                    >
                      <Tv className="w-3.5 h-3.5" />
                      <span>Afhaalscherm</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() =>
                        handleSendScreenSwitch('Afhaalscherm Normaal', {
                          target_app_mode: 'pos',
                          target_pos_screen: 'afhaal',
                          force_tv_mode: false
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <Tv className="w-3.5 h-3.5" />
                      <span>Afhaal Normaal</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() =>
                        handleSendScreenSwitch('Bestel-Kassa', {
                          target_app_mode: 'pos',
                          target_pos_screen: 'kassa',
                          force_tv_mode: false
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/40 text-blue-200 text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <Utensils className="w-3.5 h-3.5" />
                      <span>Kassa / Bestellen</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() =>
                        handleSendScreenSwitch('Keuken (KDS)', {
                          target_app_mode: 'pos',
                          target_pos_screen: 'keuken',
                          force_tv_mode: false
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <ChefHat className="w-3.5 h-3.5" />
                      <span>Keuken (KDS)</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() =>
                        handleSendScreenSwitch('OrderRadar', {
                          target_app_mode: 'pos',
                          target_pos_screen: 'volgscherm',
                          force_tv_mode: false
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/40 text-purple-200 text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>OrderRadar</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() =>
                        handleSendScreenSwitch('WerkPay Bank', {
                          target_app_mode: 'werkpay'
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>WerkPay</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() =>
                        handleSendScreenSwitch('Monitor Herladen', {
                          reload: true
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Herladen</span>
                    </button>
                  </div>
                </div>

                {/* SPECIAAL BEELD STUDIO */}
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      <span>Speciaal Beeld Pushen naar Gekozen Monitor</span>
                    </span>
                    {selectedSession.special_screen?.active && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-black">
                        Actief op monitor
                      </span>
                    )}
                  </div>

                  {/* Presets */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {SPECIAL_PRESETS.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPreset(p)}
                        className={`p-2 rounded-xl border text-left transition text-xs ${
                          spPreset === p.id
                            ? 'bg-amber-500/20 border-amber-400 text-white font-black'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        <span className="mr-1.5">{p.emoji}</span>
                        <span>{p.label}</span>
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">Grote Titel</label>
                      <input
                        type="text"
                        value={spTitle}
                        onChange={e => setSpTitle(e.target.value)}
                        placeholder="Bijv. Welkom bij de balie!"
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">Subtitel</label>
                      <input
                        type="text"
                        value={spSubtitle}
                        onChange={e => setSpSubtitle(e.target.value)}
                        placeholder="Bijv. Scan je pas of bestel aan de kassa"
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs items-start">
                    <div className="sm:col-span-7">
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">Toelichting / Extra Tekst</label>
                      <textarea
                        rows={2}
                        value={spBody}
                        onChange={e => setSpBody(e.target.value)}
                        placeholder="Optionele extra tekst onderaan het beeld..."
                        className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div className="sm:col-span-5 space-y-2">
                      <label className="text-[11px] font-bold text-slate-400 block">Kleuraccent &amp; Opties</label>
                      <div className="flex flex-wrap gap-1.5">
                        {(['amber', 'emerald', 'rose', 'cyan', 'purple'] as SpecialScreenAccent[]).map(col => (
                          <button
                            key={col}
                            type="button"
                            onClick={() => setSpAccent(col)}
                            className={`px-2.5 py-1 rounded-lg border text-[10px] font-black uppercase ${
                              spAccent === col
                                ? 'border-white bg-slate-800 text-white'
                                : 'border-slate-800 bg-slate-900 text-slate-400'
                            }`}
                          >
                            {col}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-3 pt-1 text-[11px] font-bold text-slate-300">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={spShowClock}
                            onChange={e => setSpShowClock(e.target.checked)}
                            className="rounded border-slate-700 bg-slate-900 text-amber-400"
                          />
                          <span>Toon Klok</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={spShowOrders}
                            onChange={e => setSpShowOrders(e.target.checked)}
                            className="rounded border-slate-700 bg-slate-900 text-emerald-400"
                          />
                          <span>Toon Klaar-nummers</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={handlePushSpecialScreen}
                      className="flex-1 min-w-[200px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg transition"
                    >
                      <Send className="w-4 h-4" />
                      <span>Toon Speciaal Beeld op Monitor</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSending}
                      onClick={handleClearSpecialScreen}
                      className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs flex items-center gap-1.5 transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Herstel Normaal Scherm</span>
                    </button>
                  </div>
                </div>

                {/* SCHERM BLOKKEREN (MET EENMALIGE CODE) */}
                {selectedSession.device_id !== deviceId && (
                  <div className="p-4 rounded-2xl bg-slate-950 border border-rose-500/35 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-black uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
                        <Lock className="w-4 h-4 text-rose-400" />
                        <span>Scherm Blokkeren (Met Code)</span>
                      </span>
                      {selectedSession.remote_lock?.active && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-black">
                          Momenteel geblokkeerd
                        </span>
                      )}
                    </div>

                    {selectedSession.remote_lock?.active ? (
                      <div className="space-y-3">
                        <div className="p-3.5 rounded-2xl bg-rose-950/35 border border-rose-500/40 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-300 block">
                              Eenmalige ontgrendelcode
                            </span>
                            <span className="text-2xl font-mono font-black tracking-[0.2em] text-white">
                              {selectedSession.remote_lock.unlock_code}
                            </span>
                            {selectedSession.remote_lock.reason && (
                              <p className="text-[11px] text-rose-200 mt-1">
                                Reden: {selectedSession.remote_lock.reason}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(
                                'lock_code',
                                selectedSession.remote_lock?.unlock_code || '',
                                'Ontgrendelcode'
                              )
                            }
                            className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5"
                          >
                            {copiedKey === 'lock_code' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>Kopieer code</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={isLockBusy}
                          onClick={handleLiftRemoteLock}
                          className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-black text-xs flex items-center justify-center gap-2 transition"
                        >
                          <Unlock className="w-4 h-4" />
                          <span>{isLockBusy ? 'Opheffen...' : 'Blokkade opheffen'}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3 text-xs">
                        <div className="grid grid-cols-2 gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
                          <button
                            type="button"
                            onClick={() => {
                              setLockCodeMode('random');
                              setLockCodeDraft(makeRandomLockCode());
                            }}
                            className={`py-1.5 px-2.5 rounded-lg font-bold transition ${
                              lockCodeMode === 'random'
                                ? 'bg-rose-600 text-white shadow'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            Random code
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setLockCodeMode('custom');
                              setLockCodeDraft('');
                            }}
                            className={`py-1.5 px-2.5 rounded-lg font-bold transition ${
                              lockCodeMode === 'custom'
                                ? 'bg-rose-600 text-white shadow'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            Eigen code kiezen
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={lockCodeDraft}
                              readOnly={lockCodeMode === 'random'}
                              onChange={(e) => setLockCodeDraft(e.target.value.toUpperCase())}
                              placeholder={lockCodeMode === 'random' ? '123456' : 'Kies eigen code...'}
                              className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 font-mono font-black tracking-widest text-white focus:outline-none focus:border-rose-400"
                            />
                            {lockCodeMode === 'random' && (
                              <button
                                type="button"
                                onClick={() => setLockCodeDraft(makeRandomLockCode())}
                                className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                                title="Genereer nieuwe code"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <input
                            type="text"
                            value={lockReasonDraft}
                            onChange={(e) => setLockReasonDraft(e.target.value)}
                            placeholder="Reden (optioneel)..."
                            className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-rose-400"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={isLockBusy || lockCodeDraft.trim().length < 3}
                          onClick={handleActivateRemoteLock}
                          className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-2 transition shadow-lg shadow-rose-600/20"
                        >
                          <Lock className="w-4 h-4" />
                          <span>{isLockBusy ? 'Blokkeren...' : 'Blokkeer Scherm Nu'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
