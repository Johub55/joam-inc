import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { euro } from '../../services/store';
import { resolveOrderTrackingUrl } from '../../services/receiptPrinter';
import { getNewsConfig, DEFAULT_TV_DEALS, type TvDealItem } from '../../services/newsService';
import { QrCodeGraphic } from './QrCodeGraphic';
import {
  ShoppingBag,
  ArrowLeft,
  Link,
  Monitor,
  CheckCircle2,
  Lock,
  Maximize2,
  Minimize2,
  QrCode,
  Copy,
  Tag,
  Clock,
  Star,
  Sparkles
} from 'lucide-react';
import { showToast } from '../../services/appToast';
import { fsSubscribeDoc } from '../../services/firebase';
import { sessionDocId } from '../../services/firestoreSync';
import type { CartItem, CustomerDisplayProductPreview, PosSession } from '../../types';

interface DisplayDiscount {
  type: string;
  val: number;
  code?: string;
  label: string;
}

interface DisplaySnapshot {
  terminalId: string;
  deviceId?: string;
  terminalName?: string;
  pairCode?: string;
  cart: CartItem[];
  orderNo: number;
  appliedDiscount?: DisplayDiscount;
  activePreview?: CustomerDisplayProductPreview | null;
  lastPaidOrder?: { no: number; total: number; ts: number };
  ts: number;
}

export const CounterCustomerDisplayScreen: React.FC = () => {
  const {
    cart,
    orderNo,
    appliedDiscount,
    deviceId,
    myPairingCode,
    activeCustomerPreview,
    activeSessions,
    setPosScreen,
    customBranding,
    brandConfig,
    currentPosUser
  } = useApp();

  const containerRef = useRef<HTMLDivElement | null>(null);

  const [linkedTerminalId, setLinkedTerminalId] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = (params.get('kassa') || params.get('terminal') || '').trim();
      if (fromUrl) {
        localStorage.setItem('wd_customer_display_terminal', fromUrl);
        return fromUrl;
      }
      return localStorage.getItem('wd_customer_display_terminal') || deviceId || 'Kassa-Terminal-1';
    } catch {
      return deviceId || 'Kassa-Terminal-1';
    }
  });

  const [isPairing, setIsPairing] = useState<boolean>(false);
  const [pairingInput, setPairingInput] = useState<string>(linkedTerminalId);
  const [pairCodeInput, setPairCodeInput] = useState<string>('');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [now, setNow] = useState<Date>(() => new Date());

  // Synced snapshot from paired POS terminal (BroadcastChannel + localStorage fallback)
  const [remoteSnapshot, setRemoteSnapshot] = useState<DisplaySnapshot | null>(null);
  const [thankYouOrder, setThankYouOrder] = useState<{ no: number; total: number; ts: number } | null>(null);

  // Touchscreen detection: 1–5 star rating only renders on real touch devices
  const [isTouchscreen, setIsTouchscreen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return (
        navigator.maxTouchPoints > 0 ||
        Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
        'ontouchstart' in window
      );
    } catch {
      return false;
    }
  });
  const [selectedRating, setSelectedRating] = useState<number>(0);

  // Idle welcome promo carousel (reuses live TV Beheer deals + loyalty promo slide)
  const [newsDeals, setNewsDeals] = useState<TvDealItem[]>(() => {
    const cfg = getNewsConfig();
    const list = cfg.personalization?.dealsList;
    return Array.isArray(list) && list.length > 0 ? list : DEFAULT_TV_DEALS;
  });
  const [rotateSeconds, setRotateSeconds] = useState<number>(() => {
    const cfg = getNewsConfig();
    const secs = Number(cfg.personalization?.dealsRotateSeconds || 6);
    return secs >= 3 && secs <= 30 ? secs : 6;
  });
  const [slideIndex, setSlideIndex] = useState<number>(0);

  const brandName = customBranding?.storeName || brandConfig.name;
  const brandEmoji = customBranding?.logoEmoji || brandConfig.logoEmoji;

  // Keep touchscreen flag reactive (e.g. detachable keyboard/tablet mode)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(pointer: coarse)');
    const syncTouch = () => {
      setIsTouchscreen(
        navigator.maxTouchPoints > 0 || mq.matches || 'ontouchstart' in window
      );
    };
    mq.addEventListener?.('change', syncTouch);
    return () => mq.removeEventListener?.('change', syncTouch);
  }, []);

  // Sync promo carousel deals live from TV Beheer
  useEffect(() => {
    const refreshDeals = () => {
      const cfg = getNewsConfig();
      const list = cfg.personalization?.dealsList;
      setNewsDeals(Array.isArray(list) && list.length > 0 ? list : DEFAULT_TV_DEALS);
      const secs = Number(cfg.personalization?.dealsRotateSeconds || 6);
      setRotateSeconds(secs >= 3 && secs <= 30 ? secs : 6);
    };
    window.addEventListener('wd_news_config_updated', refreshDeals);
    window.addEventListener('storage', refreshDeals);
    return () => {
      window.removeEventListener('wd_news_config_updated', refreshDeals);
      window.removeEventListener('storage', refreshDeals);
    };
  }, []);

  const carouselSlides = useMemo(() => {
    const activeDeals = newsDeals.filter(d => d && d.active !== false).map(d => ({
      id: d.id,
      emoji: d.emoji || '🔥',
      badge: d.badge || 'ACTIE',
      title: d.title,
      price: d.price,
      oldPrice: d.oldPrice,
      accent: d.accent || 'amber',
      subtitle: ''
    }));
    activeDeals.push({
      id: 'promo_loyalty_coins',
      emoji: '🪙',
      badge: 'SPAARPUNTEN',
      title: `Spaar automatisch bij elke bestelling bij ${brandName}`,
      price: 'GRATIS',
      oldPrice: '',
      accent: 'cyan' as const,
      subtitle: 'Koppel je account of NFC-pas bij het afrekenen en wissel in voor korting.'
    });
    return activeDeals;
  }, [newsDeals, brandName]);

  // Auto-advance carousel slides on idle welcome screen
  useEffect(() => {
    if (carouselSlides.length <= 1) return;
    const t = window.setInterval(() => {
      setSlideIndex(prev => (prev + 1) % carouselSlides.length);
    }, rotateSeconds * 1000);
    return () => window.clearInterval(t);
  }, [carouselSlides.length, rotateSeconds]);

  const currentSlide = carouselSlides[slideIndex % Math.max(1, carouselSlides.length)];

  // Reset selected star rating when a new order completes
  useEffect(() => {
    setSelectedRating(0);
  }, [thankYouOrder?.no, thankYouOrder?.ts]);

  // Live clock for idle welcome screen
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Fullscreen event listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Resolve linked terminal ID (also handles 4-digit pairing code against live activeSessions)
  const resolvedTerminalId = useMemo(() => {
    const target = (linkedTerminalId || '').trim();
    if (!target) return deviceId;
    if (/^\d{4}$/.test(target)) {
      const matchByCode = (activeSessions || []).find(
        (s: PosSession) =>
          s?.device_id &&
          String(s.pairing_code || '').replace(/\D/g, '').slice(-4) === target
      );
      if (matchByCode?.device_id) return matchByCode.device_id;
    }
    return target;
  }, [linkedTerminalId, activeSessions, deviceId]);

  const applyIncomingSnapshot = (snap: DisplaySnapshot | null | undefined) => {
    if (!snap || typeof snap !== 'object') return;
    const matches =
      snap.terminalId === resolvedTerminalId ||
      snap.deviceId === resolvedTerminalId ||
      snap.terminalId === linkedTerminalId ||
      snap.deviceId === linkedTerminalId ||
      (snap.pairCode && (snap.pairCode === linkedTerminalId || snap.pairCode === resolvedTerminalId));
    if (!matches) return;
    setRemoteSnapshot((prev) => {
      if (prev && Number(prev.ts || 0) > Number(snap.ts || 0)) return prev;
      return snap;
    });
    if (snap.lastPaidOrder && Date.now() - snap.lastPaidOrder.ts < 8500) {
      setThankYouOrder(snap.lastPaidOrder);
    }
  };

  // Auto-resolve URL ?kassa=1234 code to device_id when activeSessions arrives
  useEffect(() => {
    if (!/^\d{4}$/.test(linkedTerminalId)) return;
    if (resolvedTerminalId !== linkedTerminalId) {
      setLinkedTerminalId(resolvedTerminalId);
      setPairingInput(resolvedTerminalId);
      try {
        localStorage.setItem('wd_customer_display_terminal', resolvedTerminalId);
      } catch {}
    }
  }, [linkedTerminalId, resolvedTerminalId]);

  // Listen to BroadcastChannel + localStorage for instant 0ms same-device updates
  useEffect(() => {
    const readStored = () => {
      try {
        const direct = localStorage.getItem(`wd_cdisplay_state_${resolvedTerminalId}`);
        if (direct) {
          applyIncomingSnapshot(JSON.parse(direct) as DisplaySnapshot);
          return;
        }
        const latest = localStorage.getItem('wd_cdisplay_latest');
        if (latest) {
          applyIncomingSnapshot(JSON.parse(latest) as DisplaySnapshot);
        }
      } catch {}
    };

    readStored();

    let ch: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        ch = new BroadcastChannel('wd_customer_display_sync');
        ch.onmessage = (ev) => applyIncomingSnapshot(ev.data as DisplaySnapshot);
      }
    } catch {}

    const onStorage = (ev: StorageEvent) => {
      if (
        ev.key === `wd_cdisplay_state_${resolvedTerminalId}` ||
        ev.key === `wd_cdisplay_state_${linkedTerminalId}` ||
        ev.key === 'wd_cdisplay_latest'
      ) {
        if (!ev.newValue) return;
        try {
          applyIncomingSnapshot(JSON.parse(ev.newValue) as DisplaySnapshot);
        } catch {}
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      if (ch) ch.close();
      window.removeEventListener('storage', onStorage);
    };
  }, [linkedTerminalId, resolvedTerminalId]);

  // Cross-device realtime sync via Firestore pos_sessions doc (works across Wi-Fi/4G/tablets!)
  useEffect(() => {
    if (!resolvedTerminalId || /^\d{4}$/.test(resolvedTerminalId)) return;
    const isSelf = resolvedTerminalId === deviceId;
    if (isSelf) return;
    let active = true;
    const docId = sessionDocId(resolvedTerminalId);
    const unsub = fsSubscribeDoc<Record<string, any>>(
      'pos_sessions',
      docId,
      (docData) => {
        if (!active || !docData) return;
        const cloudSnap = docData?.live_summary?.customer_display as DisplaySnapshot | undefined;
        if (cloudSnap && typeof cloudSnap === 'object') {
          applyIncomingSnapshot({
            ...cloudSnap,
            terminalId: cloudSnap.terminalId || docData.device_id || resolvedTerminalId,
            deviceId: cloudSnap.deviceId || docData.device_id || resolvedTerminalId,
            terminalName: cloudSnap.terminalName || docData.device_label || docData.user_name || 'Kassa',
            pairCode: cloudSnap.pairCode || String(docData.pairing_code || '').slice(-4)
          });
        }
      },
      () => {}
    );
    return () => {
      active = false;
      try { unsub(); } catch {}
    };
  }, [resolvedTerminalId, deviceId]);

  // Also check activeSessions list (covers pairing right before direct doc listener fires)
  useEffect(() => {
    if (!resolvedTerminalId || resolvedTerminalId === deviceId) return;
    const matched = (activeSessions || []).find(
      (s: PosSession) =>
        s?.device_id === resolvedTerminalId ||
        (s?.pairing_code && String(s.pairing_code).slice(-4) === linkedTerminalId)
    );
    const cloudSnap = matched?.live_summary?.customer_display as DisplaySnapshot | undefined;
    if (cloudSnap && typeof cloudSnap === 'object') {
      applyIncomingSnapshot({
        ...cloudSnap,
        terminalId: cloudSnap.terminalId || matched?.device_id || resolvedTerminalId,
        deviceId: cloudSnap.deviceId || matched?.device_id || resolvedTerminalId,
        terminalName: cloudSnap.terminalName || matched?.device_label || matched?.user_name || 'Kassa',
        pairCode: cloudSnap.pairCode || String(matched?.pairing_code || '').slice(-4)
      });
    }
  }, [activeSessions, resolvedTerminalId, linkedTerminalId, deviceId]);

  // Auto-dismiss thank-you screen (10s on touchscreen so customer can rate, 8s otherwise)
  useEffect(() => {
    if (!thankYouOrder) return;
    const duration = isTouchscreen ? 10000 : 8000;
    const remaining = Math.max(0, duration - (Date.now() - thankYouOrder.ts));
    if (remaining <= 0) {
      setThankYouOrder(null);
      return;
    }
    const t = window.setTimeout(() => setThankYouOrder(null), remaining);
    return () => window.clearTimeout(t);
  }, [thankYouOrder, isTouchscreen]);

  const handleSubmitRating = (stars: number) => {
    if (!thankYouOrder || selectedRating > 0) return;
    setSelectedRating(stars);
    const entry = {
      orderNo: thankYouOrder.no,
      stars,
      terminalId: linkedTerminalId,
      ts: Date.now()
    };
    try {
      const raw = localStorage.getItem('wd_customer_ratings');
      const prev = raw ? JSON.parse(raw) : [];
      const next = [entry, ...(Array.isArray(prev) ? prev : [])].slice(0, 200);
      localStorage.setItem('wd_customer_ratings', JSON.stringify(next));
      if ('BroadcastChannel' in window) {
        const ch = new BroadcastChannel('wd_customer_display_sync');
        ch.postMessage({ type: 'CUSTOMER_RATING', rating: entry });
        ch.close();
      }
    } catch {}
    showToast(`Bedankt voor je ${stars}-sterren beoordeling!`, 'success');
    // Close thank-you screen smoothly ~2.5s after rating so it's ready for the next customer
    window.setTimeout(() => {
      setThankYouOrder(curr => (curr?.no === thankYouOrder.no && curr?.ts === thankYouOrder.ts ? null : curr));
    }, 2500);
  };

  const isPairedToSelf =
    resolvedTerminalId === deviceId ||
    linkedTerminalId === deviceId ||
    linkedTerminalId === myPairingCode?.slice(-4);

  const isLiveConnected = Boolean(
    isPairedToSelf ||
    (remoteSnapshot && Date.now() - Number(remoteSnapshot.ts || 0) < 180000)
  );

  const displayCart: CartItem[] = remoteSnapshot && !isPairedToSelf
    ? remoteSnapshot.cart || []
    : remoteSnapshot && remoteSnapshot.ts > 0 && cart.length === 0 && (remoteSnapshot.cart || []).length > 0
    ? remoteSnapshot.cart
    : cart;

  const displayOrderNo = remoteSnapshot && !isPairedToSelf
    ? remoteSnapshot.orderNo || orderNo
    : orderNo;

  const displayDiscount: DisplayDiscount = (remoteSnapshot && !isPairedToSelf
    ? remoteSnapshot.appliedDiscount
    : appliedDiscount) || { type: 'none', val: 0, label: 'Geen' };

  const displayActivePreview: CustomerDisplayProductPreview | null = useMemo(() => {
    const candidate = isPairedToSelf
      ? activeCustomerPreview || remoteSnapshot?.activePreview || null
      : remoteSnapshot?.activePreview || null;
    if (!candidate || typeof candidate !== 'object') return null;
    if (Date.now() - Number(candidate.ts || 0) > 120000) return null;
    return candidate;
  }, [isPairedToSelf, activeCustomerPreview, remoteSnapshot?.activePreview, now]);

  const subtotal = useMemo(
    () => displayCart.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.qty || 1), 0),
    [displayCart]
  );

  const discountAmount = useMemo(() => {
    if (!displayDiscount || displayDiscount.type === 'none' || !displayDiscount.val) return 0;
    if (displayDiscount.type === 'percent') {
      return Math.min(subtotal, Math.max(0, subtotal * (Number(displayDiscount.val) / 100)));
    }
    if (displayDiscount.type === 'fixed') {
      return Math.min(subtotal, Math.max(0, Number(displayDiscount.val)));
    }
    return 0;
  }, [displayDiscount, subtotal]);

  const finalTotal = Math.max(0, subtotal - discountAmount);

  const liveKassaSessions = useMemo(() => {
    const list = (activeSessions || []).filter(
      (s: PosSession) => s?.device_id && s?.pos_screen !== 'kassa_klanten_scherm'
    );
    return [...list].sort((a: PosSession, b: PosSession) => {
      const aK = a?.pos_screen === 'kassa' ? 0 : 1;
      const bK = b?.pos_screen === 'kassa' ? 0 : 1;
      return aK - bK;
    });
  }, [activeSessions]);

  const pairingQrUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('screen', 'customer_display');
      url.searchParams.set('kassa', linkedTerminalId || deviceId);
      return url.toString();
    } catch {
      return '';
    }
  }, [linkedTerminalId, deviceId]);

  const applyPairing = (targetId: string, label?: string) => {
    const clean = targetId.trim();
    if (!clean) {
      showToast('Voer een geldige kassa / terminal ID in.', 'warning');
      return;
    }
    setLinkedTerminalId(clean);
    setPairingInput(clean);
    try {
      localStorage.setItem('wd_customer_display_terminal', clean);
    } catch {}
    setIsPairing(false);
    showToast(`Klanten scherm gekoppeld aan ${label || clean}!`, 'success');
  };

  const handleSavePairing = (e: React.FormEvent) => {
    e.preventDefault();
    applyPairing(pairingInput);
  };

  const handlePairByCode = (e: React.FormEvent) => {
    e.preventDefault();
    const code = pairCodeInput.trim();
    if (!/^\d{4}$/.test(code)) {
      showToast('Voer een geldige 4-cijferige koppelcode in.', 'warning');
      return;
    }
    // 1. Check live Firestore activeSessions (cross-device!)
    const cloudMatch = (activeSessions || []).find(
      (s: PosSession) =>
        s?.device_id &&
        String(s.pairing_code || '').replace(/\D/g, '').slice(-4) === code
    );
    if (cloudMatch?.device_id) {
      setRemoteSnapshot(null);
      applyPairing(
        cloudMatch.device_id,
        cloudMatch.device_label || cloudMatch.user_name || `Kassa (${code})`
      );
      setPairCodeInput('');
      return;
    }
    // 2. Fallback to same-device localStorage snapshot
    try {
      const latestRaw = localStorage.getItem('wd_cdisplay_latest');
      if (latestRaw) {
        const latest = JSON.parse(latestRaw) as DisplaySnapshot;
        if (latest?.pairCode === code && latest?.terminalId) {
          applyPairing(latest.terminalId, latest.terminalName || `Kassa (${code})`);
          setPairCodeInput('');
          return;
        }
      }
    } catch {}
    setRemoteSnapshot(null);
    applyPairing(code, `Koppelcode ${code}`);
    setPairCodeInput('');
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await (containerRef.current || document.documentElement).requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      showToast('Fullscreen wordt niet ondersteund door deze browser.', 'warning');
    }
  };

  const handleCopyPairUrl = async () => {
    if (!pairingQrUrl) return;
    try {
      await navigator.clipboard.writeText(pairingQrUrl);
      showToast('Koppellink gekopieerd!', 'success');
    } catch {
      showToast(pairingQrUrl, 'info');
    }
  };

  const isStaff = Boolean(
    currentPosUser &&
    currentPosUser.username !== 'bestel_kassa' &&
    currentPosUser.username !== 'klant' &&
    currentPosUser.username !== 'rpi' &&
    !currentPosUser.is_terminal_locked
  );

  if (!isStaff) {
    return (
      <div className="flex-1 min-h-0 bg-slate-950 text-white flex flex-col items-center justify-center p-6 space-y-6">
        <div className="w-20 h-20 rounded-3xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 text-3xl shadow-xl">
          <Lock className="w-10 h-10" />
        </div>
        <div className="text-center space-y-2 max-w-md">
          <h1 className="text-2xl font-black text-white">Medewerker Verificatie Vereist</h1>
          <p className="text-xs text-slate-400">
            Het Kassa Klanten Scherm is beveiligd en vereist dat je bent ingelogd als medewerker / beheerder om te koppelen aan een kassa.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPosScreen('kassa')}
          className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-lg transition"
        >
          Terug naar Kassa Inlogscherm
        </button>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="flex-1 min-h-0 bg-slate-950 text-white flex flex-col overflow-y-auto custom-scroll relative"
    >
      {/* Subtle floating controls when in Fullscreen mode */}
      {isFullscreen && (
        <div className="fixed top-4 right-4 z-40 flex items-center gap-1.5 opacity-25 hover:opacity-100 focus-within:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={() => setIsPairing(true)}
            className="p-2 rounded-xl bg-slate-900/90 border border-slate-700 text-cyan-300 shadow-lg"
            title="Koppeling beheren"
          >
            <Link className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="p-2 rounded-xl bg-slate-900/90 border border-slate-700 text-white shadow-lg"
            title="Fullscreen sluiten"
          >
            <Minimize2 className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className={`flex-1 flex flex-col ${isFullscreen ? 'p-6 sm:p-12 justify-center' : 'p-6 sm:p-10 space-y-8'}`}>
        {/* Standard Top Bar (hidden in Fullscreen) */}
        {!isFullscreen && (
          <div className="flex items-center justify-between pb-6 border-b border-slate-800 flex-wrap gap-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-3xl shadow-lg">
                {brandEmoji}
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white flex items-center gap-2 flex-wrap">
                  <span>{brandName}</span>
                  <span className="text-xs px-2.5 py-1 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-mono">
                    Klantenscherm · #{displayOrderNo}
                  </span>
                </h1>
                <p className="text-xs sm:text-sm text-slate-400 flex items-center gap-2 mt-1 flex-wrap">
                  <Monitor className={`w-4 h-4 ${isLiveConnected ? 'text-emerald-400' : 'text-amber-400'}`} />
                  <span>Gekoppeld aan: <strong className="text-emerald-300">{remoteSnapshot?.terminalName || resolvedTerminalId}</strong></span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${isLiveConnected ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' : 'bg-amber-500/15 text-amber-300 border-amber-500/40'}`}>
                    {isLiveConnected ? 'Live' : 'Wachten...'}
                  </span>
                  <span>·</span>
                  <span>Code: <strong className="text-cyan-300 font-mono">{myPairingCode?.slice(-4)}</strong></span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleToggleFullscreen}
                className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-2 shadow transition"
              >
                <Maximize2 className="w-4 h-4" />
                <span>Fullscreen</span>
              </button>
              <button
                type="button"
                onClick={() => { setPairingInput(linkedTerminalId); setIsPairing(true); }}
                className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-cyan-300 font-bold text-xs border border-cyan-500/30 flex items-center gap-2 transition"
              >
                <Link className="w-4 h-4" />
                <span>Koppelen</span>
              </button>
              <button
                type="button"
                onClick={() => setPosScreen('kassa')}
                className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 font-bold text-xs border border-slate-700 flex items-center gap-2 transition"
              >
                <ArrowLeft className="w-4 h-4 text-cyan-400" />
                <span>Terug naar Kassa</span>
              </button>
            </div>
          </div>
        )}

        {/* Pairing Modal (Live picker + 4-digit code + QR link) */}
        {isPairing && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-2xl p-6 space-y-5 shadow-2xl max-h-[92vh] overflow-y-auto custom-scroll">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-black text-base text-white flex items-center gap-2">
                  <Link className="w-5 h-5 text-cyan-400" />
                  <span>Klanten Scherm Koppelen</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setIsPairing(false)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold"
                >
                  Sluiten
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-4">
                  {/* 1-Click Live Terminals */}
                  <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
                    <div className="text-xs font-black text-emerald-300 flex items-center gap-1.5">
                      <Monitor className="w-4 h-4" />
                      <span>1. Kies actieve kassa (1 klik)</span>
                    </div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto custom-scroll">
                      <button
                        type="button"
                        onClick={() => applyPairing(deviceId, 'Dit apparaat (lokaal)')}
                        className={`w-full px-3 py-2 rounded-xl text-left text-xs font-bold border flex items-center justify-between transition ${
                          linkedTerminalId === deviceId
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                            : 'bg-slate-900 border-slate-800 text-slate-200 hover:border-slate-600'
                        }`}
                      >
                        <span>Dit apparaat (lokaal)</span>
                        <span className="text-[10px] font-mono text-emerald-400">Online</span>
                      </button>

                      {liveKassaSessions
                        .filter((s: PosSession) => s.device_id !== deviceId)
                        .map((s: PosSession) => {
                          const code4 = String(s.pairing_code || '').slice(-4);
                          const isLinked = resolvedTerminalId === s.device_id || linkedTerminalId === s.device_id;
                          return (
                            <button
                              key={s.device_id}
                              type="button"
                              onClick={() => {
                                setRemoteSnapshot(null);
                                applyPairing(s.device_id, s.device_label || s.user_name || 'Kassa');
                              }}
                              className={`w-full px-3 py-2 rounded-xl text-left text-xs font-bold border flex items-center justify-between gap-2 transition ${
                                isLinked
                                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                                  : 'bg-slate-900 border-slate-800 text-slate-200 hover:border-slate-600'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="truncate">{s.device_label || s.user_name || 'Kassa'}</div>
                                {code4 && <div className="text-[10px] text-slate-400 font-mono">Code: {code4}</div>}
                              </div>
                              <span className="text-[10px] font-mono text-emerald-400 shrink-0">
                                {s.pos_screen === 'kassa' ? 'Kassa' : s.pos_screen}
                              </span>
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  {/* 4-digit pairing code */}
                  <form onSubmit={handlePairByCode} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
                    <label className="text-xs font-black text-amber-300 block">
                      2. Koppel via 4-cijferige code
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={4}
                        value={pairCodeInput}
                        onChange={(e) => setPairCodeInput(e.target.value.replace(/\D/g, ''))}
                        placeholder="bv. 4821"
                        className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono text-sm tracking-widest text-center focus:border-amber-400 outline-none"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs"
                      >
                        Koppel
                      </button>
                    </div>
                  </form>

                  {/* Manual Terminal ID */}
                  <form onSubmit={handleSavePairing} className="space-y-2">
                    <label className="text-[11px] text-slate-400 font-bold block">Of handmatig Terminal ID:</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={pairingInput}
                        onChange={(e) => setPairingInput(e.target.value)}
                        placeholder="bv. Kassa-Balie-1"
                        className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono text-xs focus:border-cyan-400 outline-none"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs"
                      >
                        Opslaan
                      </button>
                    </div>
                  </form>
                </div>

                {/* 3. QR-code link for opening paired display on a second screen/tablet */}
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col items-center justify-center text-center space-y-3">
                  <div className="text-xs font-black text-cyan-300 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4" />
                    <span>3. Open op tweede scherm (QR)</span>
                  </div>
                  {pairingQrUrl && (
                    <div className="p-3 bg-white rounded-2xl shadow-lg">
                      <QrCodeGraphic data={pairingQrUrl} size={156} align="center" />
                    </div>
                  )}
                  <p className="text-[11px] text-slate-400 max-w-xs">
                    Scan deze QR-code met een tablet of tweede scherm om direct gekoppeld te openen.
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyPairUrl}
                    className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Kopieer koppellink</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Thank You Screen after Checkout (with OrderRadar QR + touchscreen-only 1-5 star rating) */}
        {thankYouOrder ? (
          <div className="max-w-3xl mx-auto w-full bg-slate-900 border-2 border-emerald-500/50 rounded-3xl p-8 sm:p-12 shadow-2xl text-center space-y-6">
            <div className="w-20 h-20 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center mx-auto text-emerald-400">
              <CheckCircle2 className="w-10 h-10" />
            </div>
            <div className="space-y-2">
              <div className="text-xs uppercase tracking-widest font-black text-emerald-400">
                Betaling gelukt
              </div>
              <h2 className="text-3xl sm:text-5xl font-black text-white">
                Bedankt voor je bestelling #{thankYouOrder.no}!
              </h2>
              <p className="text-lg font-bold text-slate-300 tabular-nums">
                Totaal betaald: <span className="text-emerald-400">{euro(thankYouOrder.total)}</span>
              </p>
            </div>

            {isTouchscreen && (
              <div className="max-w-md mx-auto p-5 rounded-3xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="text-sm font-black text-white">
                  {selectedRating > 0
                    ? 'Bedankt voor je beoordeling!'
                    : 'Hoe vond je je bezoek?'}
                </div>
                <div className="flex items-center justify-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = star <= selectedRating;
                    return (
                      <button
                        key={star}
                        type="button"
                        disabled={selectedRating > 0}
                        onClick={() => handleSubmitRating(star)}
                        aria-label={`${star} ster${star > 1 ? 'ren' : ''}`}
                        className={`p-2 rounded-2xl border transition active:scale-95 ${
                          active
                            ? 'bg-amber-500/20 border-amber-400 text-amber-400 scale-105'
                            : 'bg-slate-900 border-slate-700 text-slate-500 hover:text-amber-300 hover:border-amber-400/60'
                        }`}
                      >
                        <Star className={`w-8 h-8 sm:w-9 sm:h-9 ${active ? 'fill-amber-400' : ''}`} />
                      </button>
                    );
                  })}
                </div>
                {selectedRating > 0 && (
                  <p className="text-xs font-bold text-emerald-400">
                    Je gaf ons {selectedRating} van 5 sterren. Tot snel!
                  </p>
                )}
              </div>
            )}

            <div className="inline-flex flex-col items-center gap-3 p-5 rounded-3xl bg-slate-950 border border-slate-800">
              <div className="p-2.5 bg-white rounded-2xl">
                <QrCodeGraphic data={resolveOrderTrackingUrl(thankYouOrder.no)} size={140} align="center" />
              </div>
              <span className="text-xs font-bold text-slate-300">
                Scan om je bestelling live te volgen
              </span>
            </div>
          </div>
        ) : displayCart.length === 0 && !displayActivePreview ? (
          /* Idle Welcome Screen with Live Clock + Auto-Rotating Deals & Loyalty Carousel */
          <div className="max-w-4xl mx-auto w-full space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-8 sm:p-12 shadow-2xl text-center space-y-5">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center mx-auto text-4xl sm:text-5xl shadow-inner">
                {brandEmoji}
              </div>
              <div className="space-y-2">
                <h2 className="text-3xl sm:text-5xl font-black text-white tracking-tight">
                  Welkom bij {brandName}
                </h2>
                <p className="text-sm sm:text-base text-slate-400">
                  Je artikelen en het totaalbedrag verschijnen hier live zodra ze worden aangeslagen.
                </p>
              </div>
              <div className="pt-2 inline-flex flex-col items-center gap-1 px-8 py-4 rounded-2xl bg-slate-950 border border-slate-800">
                <div className="flex items-center gap-2 text-3xl sm:text-5xl font-black font-mono text-cyan-300 tabular-nums">
                  <Clock className="w-7 h-7 sm:w-9 sm:h-9 text-cyan-400/80" />
                  <span>
                    {now.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <span className="text-xs sm:text-sm font-bold text-slate-400 capitalize">
                  {now.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}
                </span>
              </div>
            </div>

            {currentSlide && (() => {
              const accentMap: Record<string, string> = {
                amber: 'border-amber-500/50 bg-gradient-to-r from-amber-500/15 via-slate-900 to-slate-900 text-amber-300',
                rose: 'border-rose-500/50 bg-gradient-to-r from-rose-500/15 via-slate-900 to-slate-900 text-rose-300',
                emerald: 'border-emerald-500/50 bg-gradient-to-r from-emerald-500/15 via-slate-900 to-slate-900 text-emerald-300',
                cyan: 'border-cyan-500/50 bg-gradient-to-r from-cyan-500/15 via-slate-900 to-slate-900 text-cyan-300',
                purple: 'border-purple-500/50 bg-gradient-to-r from-purple-500/15 via-slate-900 to-slate-900 text-purple-300'
              };
              const badgeMap: Record<string, string> = {
                amber: 'bg-amber-500 text-slate-950',
                rose: 'bg-rose-500 text-white',
                emerald: 'bg-emerald-500 text-slate-950',
                cyan: 'bg-cyan-500 text-slate-950',
                purple: 'bg-purple-500 text-white'
              };
              const cardCls = accentMap[currentSlide.accent] || accentMap.amber;
              const badgeCls = badgeMap[currentSlide.accent] || badgeMap.amber;
              return (
                <div className={`rounded-3xl border-2 p-6 sm:p-8 shadow-2xl transition-all duration-500 ${cardCls}`}>
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-5">
                    <div className="flex items-center gap-5 min-w-0 text-center sm:text-left">
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-slate-950/70 border border-white/10 flex items-center justify-center text-4xl sm:text-5xl shrink-0">
                        {currentSlide.emoji}
                      </div>
                      <div className="space-y-1.5 min-w-0">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${badgeCls}`}>
                          <Sparkles className="w-3 h-3" />
                          <span>{currentSlide.badge}</span>
                        </span>
                        <h3 className="text-xl sm:text-2xl font-black text-white leading-tight">
                          {currentSlide.title}
                        </h3>
                        {currentSlide.subtitle && (
                          <p className="text-xs sm:text-sm text-slate-300 font-medium">
                            {currentSlide.subtitle}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="text-center sm:text-right shrink-0">
                      {currentSlide.oldPrice && (
                        <div className="text-sm font-bold text-slate-400 line-through tabular-nums">
                          {currentSlide.oldPrice}
                        </div>
                      )}
                      <div className="text-3xl sm:text-4xl font-black tabular-nums">
                        {currentSlide.price}
                      </div>
                    </div>
                  </div>

                  {carouselSlides.length > 1 && (
                    <div className="flex items-center justify-center gap-2 mt-5 pt-4 border-t border-white/10">
                      {carouselSlides.map((s, idx) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSlideIndex(idx)}
                          aria-label={`Toon aanbieding ${idx + 1}`}
                          className={`h-2 rounded-full transition-all ${
                            idx === slideIndex % carouselSlides.length
                              ? 'w-7 bg-white'
                              : 'w-2 bg-white/30 hover:bg-white/50'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        ) : (
          /* Live Cart Overview */
          <div className="max-w-4xl mx-auto w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800 flex-wrap gap-2">
              <h2 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
                <ShoppingBag className="w-6 h-6 text-cyan-400" />
                <span>Uw Bestelling ({displayCart.reduce((s, i) => s + Number(i.qty || 1), 0)})</span>
              </h2>
              <span className="text-xs px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-mono font-bold">
                Bon #{displayOrderNo}
              </span>
            </div>

            <div className="space-y-3 max-h-[54vh] overflow-y-auto custom-scroll pr-1">
              {displayActivePreview && (
                <div className="p-4 sm:p-5 rounded-2xl bg-cyan-500/10 border-2 border-cyan-400/60 space-y-2.5 transition-all">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-wider font-black text-cyan-300 mb-0.5">
                        Wordt nu toegevoegd
                      </div>
                      <div className="font-black text-white text-base sm:text-xl flex items-center gap-2">
                        <span>{displayActivePreview.emoji}</span>
                        <span>{displayActivePreview.qty}× {displayActivePreview.name}</span>
                      </div>
                    </div>
                    <div className="font-black text-lg sm:text-xl text-cyan-300 tabular-nums shrink-0">
                      {euro(Number(displayActivePreview.unitPrice || 0) * Number(displayActivePreview.qty || 1))}
                    </div>
                  </div>
                  {Array.isArray(displayActivePreview.options) && displayActivePreview.options.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {displayActivePreview.options.map((opt, idx) => (
                        <span
                          key={`${opt}-${idx}`}
                          className="px-2.5 py-1 rounded-lg bg-slate-950/80 border border-cyan-500/40 text-xs sm:text-sm font-bold text-cyan-100"
                        >
                          {opt}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {displayCart.map((item) => {
                const optionParts = item.itemNote
                  ? item.itemNote
                      .split(/\s*[•·|]\s*/)
                      .map((part) => part.trim())
                      .filter(Boolean)
                  : [];
                return (
                  <div
                    key={item.id}
                    className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-sm sm:text-base"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="font-extrabold text-white text-base sm:text-xl min-w-0">
                        {item.qty}× {item.name}
                      </div>
                      <div className="font-black text-lg sm:text-xl text-cyan-400 tabular-nums shrink-0">
                        {euro(item.price * item.qty)}
                      </div>
                    </div>
                    {optionParts.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {optionParts.map((part, idx) => (
                          <span
                            key={`${item.id}-opt-${idx}`}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 border border-amber-500/30 text-xs sm:text-sm font-semibold text-amber-200 whitespace-normal break-words"
                          >
                            {part}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="pt-5 border-t border-slate-800 space-y-2.5">
              {discountAmount > 0 && (
                <>
                  <div className="flex items-center justify-between text-sm text-slate-400">
                    <span>Subtotaal</span>
                    <span className="font-mono tabular-nums">{euro(subtotal)}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm text-emerald-400 font-bold">
                    <span className="flex items-center gap-1.5">
                      <Tag className="w-4 h-4" />
                      <span>Korting ({displayDiscount.label || displayDiscount.code})</span>
                    </span>
                    <span className="font-mono tabular-nums">-{euro(discountAmount)}</span>
                  </div>
                </>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5 pt-2">
                <div>
                  <span className="text-lg sm:text-2xl font-bold text-slate-200 block">Totaal te betalen</span>
                  <span className="text-3xl sm:text-5xl font-black text-emerald-400 tabular-nums">
                    {euro(finalTotal)}
                  </span>
                </div>

                {finalTotal > 0 && (() => {
                  let payUrl = '';
                  try {
                    const u = new URL(window.location.href);
                    u.search = '';
                    u.searchParams.set('mode', 'werkpay');
                    u.searchParams.set('pay_amount', finalTotal.toFixed(2));
                    u.searchParams.set('pay_order', String(displayOrderNo));
                    u.searchParams.set('pay_kassa', linkedTerminalId || deviceId);
                    payUrl = u.toString();
                  } catch {}
                  return payUrl ? (
                    <div className="flex items-center gap-3.5 p-3 rounded-2xl bg-slate-950 border border-cyan-500/40 self-start sm:self-auto">
                      <div className="p-2 bg-white rounded-xl shrink-0">
                        <QrCodeGraphic data={payUrl} size={92} align="center" />
                      </div>
                      <div className="text-left space-y-1 max-w-[160px]">
                        <div className="text-xs font-black text-cyan-300 flex items-center gap-1">
                          <QrCode className="w-3.5 h-3.5" />
                          <span>Betaal met WerkPay</span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-snug">
                          Scan met je telefoon om {euro(finalTotal)} direct over te maken.
                        </p>
                      </div>
                    </div>
                  ) : null;
                })()}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
