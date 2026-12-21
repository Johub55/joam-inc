import React, { useMemo, useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { euro } from '../../services/store';
import { getStatusMeta, isOrderFinished } from '../../services/orderStatus';
import { resolveOrderItemAllergens, getAllergenMeta } from '../../services/allergens';
import {
  DeliveryStatusValue,
  getOrderDeliveryStatus,
  formatFullAddress,
  isOrderClaimed,
  isOrderClaimedByUser,
  isOrderClaimedByOther,
  findNearbyDeliveries,
  getEtaTargetMs,
  formatClockHHMM,
  buildKeylessMapEmbedUrl,
  buildExternalMapsSearchUrl,
  buildExternalRouteUrl,
} from '../../services/deliveryProximity';
import type { Order } from '../../types';
import {
  Bike,
  MapPin,
  Phone,
  Clock,
  ArrowUp,
  ArrowDown,
  ExternalLink,
  CheckCircle2,
  PackageCheck,
  Navigation,
  Receipt,
  User,
  SortAsc,
  History,
  MessageSquare,
  AlertTriangle,
  Lock,
  Hand,
  Undo2,
  Plus,
  Minus,
  Map as MapIcon,
  Layers,
  CreditCard,
  Banknote,
} from 'lucide-react';
import { showToast } from '../../services/appToast';

const ROUTE_ORDER_STORAGE_KEY = 'wd_delivery_route_order_v1';
const ETA_PRESETS = [10, 15, 20, 30, 45];

interface DeliveryScreenProps {
  compactMobile?: boolean;
}

function getPostalSortKey(order: Order): string {
  const info = order.paymentMeta?.deliveryInfo;
  const pc = String(info?.postalCode || '').replace(/\s+/g, '').toUpperCase();
  const city = String(info?.city || '').toUpperCase();
  const street = String(info?.street || '').toUpperCase();
  return `${city}|${pc}|${street}|${order.no}`;
}

export const DeliveryScreen: React.FC<DeliveryScreenProps> = ({ compactMobile = false }) => {
  const {
    orders,
    products,
    currentPosUser,
    claimDeliveryOrder,
    releaseDeliveryOrder,
    updateOrderDeliveryMeta,
    updateOrderStatus,
    setActiveReceiptOrder,
  } = useApp();

  const [viewMode, setViewMode] = useState<'all' | 'route'>('all');
  const [selectedStopNo, setSelectedStopNo] = useState<number | null>(null);
  const [showDelivered, setShowDelivered] = useState(false);
  const [busyOrderNo, setBusyOrderNo] = useState<number | null>(null);
  const [customMinutes, setCustomMinutes] = useState<string>('');
  const [customTimeHHMM, setCustomTimeHHMM] = useState<string>('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [hasAutoSwitchedRoute, setHasAutoSwitchedRoute] = useState(false);

  const [routeOrder, setRouteOrder] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(ROUTE_ORDER_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(Number).filter(Number.isFinite) : [];
    } catch {
      return [];
    }
  });

  // Low-resource timer: ticks every 30 seconds instead of every second
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(ROUTE_ORDER_STORAGE_KEY, JSON.stringify(routeOrder.slice(0, 100)));
    } catch {
      // ignore storage errors
    }
  }, [routeOrder]);

  const isManager = Boolean(
    currentPosUser?.is_admin || currentPosUser?.perms?.includes('manager')
  );

  const activeDeliveryOrders = useMemo(() => {
    return orders.filter((o) => {
      if (o.orderType !== 'delivery') return false;
      if (o.status === 'geannuleerd' || o.status === 'cancelled') return false;
      const dStatus = getOrderDeliveryStatus(o);
      return dStatus !== 'bezorgd' && !isOrderFinished(o.status);
    });
  }, [orders]);

  const myClaimedOrders = useMemo(() => {
    const rankMap = new Map<number, number>();
    routeOrder.forEach((no, idx) => rankMap.set(no, idx));
    return activeDeliveryOrders
      .filter((o) => isOrderClaimedByUser(o, currentPosUser))
      .sort((a, b) => {
        const rA = rankMap.has(a.no) ? rankMap.get(a.no)! : Number.MAX_SAFE_INTEGER;
        const rB = rankMap.has(b.no) ? rankMap.get(b.no)! : Number.MAX_SAFE_INTEGER;
        if (rA !== rB) return rA - rB;
        return a.timestamp - b.timestamp;
      });
  }, [activeDeliveryOrders, currentPosUser, routeOrder]);

  // Auto-open Route & Kaart view once on mount if the driver already has active claimed orders
  useEffect(() => {
    if (!hasAutoSwitchedRoute && myClaimedOrders.length > 0) {
      setViewMode('route');
      setSelectedStopNo(myClaimedOrders[0].no);
      setHasAutoSwitchedRoute(true);
    }
  }, [hasAutoSwitchedRoute, myClaimedOrders]);

  // Keep selected stop synced with claimed orders
  useEffect(() => {
    if (myClaimedOrders.length === 0) {
      setSelectedStopNo(null);
      return;
    }
    if (!selectedStopNo || !myClaimedOrders.some((o) => o.no === selectedStopNo)) {
      setSelectedStopNo(myClaimedOrders[0].no);
    }
  }, [myClaimedOrders, selectedStopNo]);

  const selectedStop = useMemo(
    () => myClaimedOrders.find((o) => o.no === selectedStopNo) || myClaimedOrders[0] || null,
    [myClaimedOrders, selectedStopNo]
  );

  // Sync custom ETA inputs when selected stop changes
  useEffect(() => {
    if (!selectedStop) return;
    const eta = selectedStop.paymentMeta?.deliveryEtaMin;
    const targetMs = getEtaTargetMs(selectedStop);
    setCustomMinutes(eta ? String(eta) : '');
    setCustomTimeHHMM(targetMs ? formatClockHHMM(targetMs) : '');
  }, [selectedStop?.no, selectedStop?.paymentMeta?.deliveryEtaMin, selectedStop?.paymentMeta?.etaTargetAt]);

  const nearbySuggestions = useMemo(
    () => findNearbyDeliveries(myClaimedOrders, orders, currentPosUser),
    [myClaimedOrders, orders, currentPosUser]
  );

  const deliveryOrders = useMemo(() => {
    const filtered = orders.filter((o) => {
      if (o.orderType !== 'delivery') return false;
      if (o.status === 'geannuleerd' || o.status === 'cancelled') return false;
      const dStatus = getOrderDeliveryStatus(o);
      if (!showDelivered && (dStatus === 'bezorgd' || isOrderFinished(o.status))) {
        return false;
      }
      return true;
    });

    const rankMap = new Map<number, number>();
    routeOrder.forEach((no, idx) => rankMap.set(no, idx));

    return [...filtered].sort((a, b) => {
      const aDone = getOrderDeliveryStatus(a) === 'bezorgd';
      const bDone = getOrderDeliveryStatus(b) === 'bezorgd';
      if (aDone !== bDone) return aDone ? 1 : -1;
      const aMine = isOrderClaimedByUser(a, currentPosUser);
      const bMine = isOrderClaimedByUser(b, currentPosUser);
      if (aMine !== bMine) return aMine ? -1 : 1;
      const rA = rankMap.has(a.no) ? rankMap.get(a.no)! : Number.MAX_SAFE_INTEGER;
      const rB = rankMap.has(b.no) ? rankMap.get(b.no)! : Number.MAX_SAFE_INTEGER;
      if (rA !== rB) return rA - rB;
      return a.timestamp - b.timestamp;
    });
  }, [orders, showDelivered, routeOrder, currentPosUser]);

  const activeCounts = useMemo(() => {
    let wachten = 0;
    let klaar = 0;
    let onderweg = 0;
    let bezorgd = 0;
    for (const o of orders) {
      if (o.orderType !== 'delivery' || o.status === 'geannuleerd' || o.status === 'cancelled') continue;
      const st = getOrderDeliveryStatus(o);
      if (st === 'bezorgd') bezorgd++;
      else if (st === 'onderweg') onderweg++;
      else if (st === 'klaar') klaar++;
      else wachten++;
    }
    return { wachten, klaar, onderweg, bezorgd };
  }, [orders]);

  const activeIds = deliveryOrders
    .filter((o) => getOrderDeliveryStatus(o) !== 'bezorgd')
    .map((o) => o.no);

  const handleMoveStop = (orderNo: number, delta: -1 | 1) => {
    const idx = activeIds.indexOf(orderNo);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= activeIds.length) return;
    const nextIds = [...activeIds];
    const [moved] = nextIds.splice(idx, 1);
    nextIds.splice(targetIdx, 0, moved);
    setRouteOrder(nextIds);
  };

  const handleSortOldest = () => {
    const sorted = deliveryOrders
      .filter((o) => getOrderDeliveryStatus(o) !== 'bezorgd')
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((o) => o.no);
    setRouteOrder(sorted);
    showToast('Route gesorteerd: oudste bestelling eerst.', 'info');
  };

  const handleSortPostal = () => {
    const sorted = deliveryOrders
      .filter((o) => getOrderDeliveryStatus(o) !== 'bezorgd')
      .sort((a, b) => getPostalSortKey(a).localeCompare(getPostalSortKey(b), 'nl'))
      .map((o) => o.no);
    setRouteOrder(sorted);
    showToast('Route gesorteerd op woonplaats & postcode.', 'info');
  };

  const handleClaim = async (order: Order, switchToRoute = true) => {
    setBusyOrderNo(order.no);
    const res = await claimDeliveryOrder(order.no);
    setBusyOrderNo(null);
    if (res.success) {
      showToast(res.message || `Bestelling #${order.no} is nu van jou!`, 'success');
      setSelectedStopNo(order.no);
      if (switchToRoute) setViewMode('route');
    } else {
      showToast(res.message || `Kon bestelling #${order.no} niet nemen.`, 'error');
    }
  };

  const handleBundleAllNearby = async () => {
    let taken = 0;
    for (const match of nearbySuggestions) {
      setBusyOrderNo(match.order.no);
      const res = await claimDeliveryOrder(match.order.no);
      if (res.success) taken++;
    }
    setBusyOrderNo(null);
    if (taken > 0) {
      showToast(`${taken} bestelling(en) in de buurt toegevoegd aan jouw route!`, 'success');
    } else {
      showToast('Geen extra bestellingen kunnen bundelen.', 'warning');
    }
  };

  const handleRelease = async (order: Order) => {
    setBusyOrderNo(order.no);
    const res = await releaseDeliveryOrder(order.no);
    setBusyOrderNo(null);
    if (res.success) {
      showToast(res.message || `Bestelling #${order.no} vrijgegeven.`, 'info');
    } else {
      showToast(res.message || `Kon bestelling #${order.no} niet vrijgeven.`, 'error');
    }
  };

  const handleSetDeliveryStatus = async (order: Order, nextStatus: DeliveryStatusValue) => {
    const now = Date.now();
    const cleanDriver = order.paymentMeta?.driverName || currentPosUser?.name || undefined;
    if (nextStatus === 'klaar') {
      await updateOrderDeliveryMeta(order.no, { deliveryStatus: 'klaar' });
      if (order.status !== 'klaar' && order.status !== 'done') {
        await updateOrderStatus(order.no, 'klaar');
      }
      showToast(`Bestelling #${order.no} staat klaar voor bezorger.`, 'success');
    } else if (nextStatus === 'onderweg') {
      const currentEtaMin = order.paymentMeta?.deliveryEtaMin || 20;
      const targetAt = order.paymentMeta?.etaTargetAt && order.paymentMeta.etaTargetAt > now
        ? order.paymentMeta.etaTargetAt
        : now + currentEtaMin * 60000;
      await updateOrderDeliveryMeta(order.no, {
        deliveryStatus: 'onderweg',
        driverName: cleanDriver,
        driverUsername: order.paymentMeta?.driverUsername || currentPosUser?.username,
        dispatchedAt: now,
        deliveryEtaMin: currentEtaMin,
        etaTargetAt: targetAt,
      });
      if (order.status !== 'klaar' && order.status !== 'done') {
        await updateOrderStatus(order.no, 'klaar');
      }
      showToast(`Bestelling #${order.no} is onderweg!`, 'info');
    } else if (nextStatus === 'bezorgd') {
      await updateOrderDeliveryMeta(order.no, {
        deliveryStatus: 'bezorgd',
        driverName: cleanDriver,
        deliveredAt: now,
      });
      await updateOrderStatus(order.no, 'afgehaald');
      showToast(`Bestelling #${order.no} gemarkeerd als bezorgd.`, 'success');
    }
  };

  const handleSetEtaMinutesFromNow = async (order: Order, minutes: number) => {
    const safeMin = Math.max(1, Math.min(240, Math.round(minutes)));
    const targetAt = Date.now() + safeMin * 60000;
    await updateOrderDeliveryMeta(order.no, {
      deliveryEtaMin: safeMin,
      etaTargetAt: targetAt,
    });
    setNowMs(Date.now());
    showToast(`Aankomsttijd #${order.no}: ~${safeMin} min (${formatClockHHMM(targetAt)})`, 'info');
  };

  const handleAdjustEtaDelta = async (order: Order, deltaMin: number) => {
    const currentTarget = getEtaTargetMs(order);
    const baseMs = currentTarget && currentTarget > nowMs ? currentTarget : nowMs;
    const nextTarget = Math.max(nowMs + 60000, baseMs + deltaMin * 60000);
    const nextMin = Math.max(1, Math.round((nextTarget - nowMs) / 60000));
    await updateOrderDeliveryMeta(order.no, {
      deliveryEtaMin: nextMin,
      etaTargetAt: nextTarget,
    });
    setNowMs(Date.now());
    showToast(`Aankomsttijd #${order.no} bijgewerkt naar ${formatClockHHMM(nextTarget)} (~${nextMin} min)`, 'info');
  };

  const handleApplyCustomTime = async (order: Order) => {
    const match = customTimeHHMM.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) {
      showToast('Kies een geldige tijd (UU:MM).', 'warning');
      return;
    }
    const hh = Number(match[1]);
    const mm = Number(match[2]);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
      showToast('Ongeldige tijd.', 'warning');
      return;
    }
    const target = new Date();
    target.setHours(hh, mm, 0, 0);
    // If earlier today by more than 10 minutes, assume next day
    if (target.getTime() < Date.now() - 10 * 60000) {
      target.setDate(target.getDate() + 1);
    }
    const diffMin = Math.max(1, Math.round((target.getTime() - Date.now()) / 60000));
    await updateOrderDeliveryMeta(order.no, {
      deliveryEtaMin: diffMin,
      etaTargetAt: target.getTime(),
    });
    setNowMs(Date.now());
    showToast(`Aankomsttijd #${order.no} ingesteld op ${formatClockHHMM(target.getTime())}`, 'success');
  };

  const renderEtaCountdownText = (order: Order) => {
    const targetMs = getEtaTargetMs(order);
    if (!targetMs) return { main: 'Nog niet ingesteld', sub: '', overdue: false };
    const diffMin = Math.round((targetMs - nowMs) / 60000);
    const clock = formatClockHHMM(targetMs);
    if (diffMin <= 0) {
      return { main: clock, sub: diffMin === 0 ? 'Nu verwacht' : `${Math.abs(diffMin)} min te laat`, overdue: diffMin < -1 };
    }
    return { main: clock, sub: `Over ~${diffMin} min`, overdue: false };
  };

  const fullRouteExternalUrl = useMemo(() => {
    const addrs = myClaimedOrders.map(formatFullAddress).filter(Boolean);
    return buildExternalRouteUrl(addrs);
  }, [myClaimedOrders]);

  const renderNearbyPanel = () => {
    if (myClaimedOrders.length === 0 || nearbySuggestions.length === 0) return null;
    return (
      <div className="rounded-2xl bg-amber-950/25 border border-amber-500/40 p-3.5 sm:p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-black text-amber-200 leading-tight">
                {nearbySuggestions.length} bestelling{nearbySuggestions.length === 1 ? '' : 'en'} dicht in de buurt
              </h3>
              <p className="text-[11px] text-amber-300/75">
                Op basis van postcode &amp; straat — direct mee te nemen op deze rit
              </p>
            </div>
          </div>

          {nearbySuggestions.length > 1 && (
            <button
              type="button"
              disabled={busyOrderNo !== null}
              onClick={handleBundleAllNearby}
              className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-black transition disabled:opacity-50"
            >
              Bundel allemaal ({nearbySuggestions.length})
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {nearbySuggestions.map((m) => {
            const addr = formatFullAddress(m.order);
            return (
              <div
                key={m.order.no}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950/80 border border-amber-500/25 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono font-black text-white">#{m.order.no}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      {m.badgeLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 truncate mt-0.5">{addr}</p>
                  <p className="text-[10px] text-slate-500">{m.reason} · {euro(m.order.total)}</p>
                </div>
                <button
                  type="button"
                  disabled={busyOrderNo === m.order.no}
                  onClick={() => handleClaim(m.order, false)}
                  className="shrink-0 px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] flex items-center gap-1 transition disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Neem mee</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderRouteView = () => {
    if (myClaimedOrders.length === 0) {
      return (
        <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center text-slate-400 space-y-3 p-6">
          <div className="w-16 h-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-cyan-400">
            <MapIcon className="w-8 h-8" />
          </div>
          <div className="space-y-1 max-w-sm">
            <p className="text-base font-black text-white">Je hebt nog geen bestelling genomen</p>
            <p className="text-xs text-slate-500">
              Ga naar &quot;Alle bezorgingen&quot; en druk op &quot;Neem bestelling&quot;. Zodra je er een claimt opent hier direct de route, aankomsttijd en ingebouwde kaart.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setViewMode('all')}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black transition"
          >
            Bekijk alle bezorgingen
          </button>
        </div>
      );
    }

    const stop = selectedStop || myClaimedOrders[0];
    const info = stop.paymentMeta?.deliveryInfo;
    const dStatus = getOrderDeliveryStatus(stop);
    const fullAddress = formatFullAddress(stop);
    const mapEmbedUrl = buildKeylessMapEmbedUrl(fullAddress);
    const externalMapsUrl = buildExternalMapsSearchUrl(fullAddress);
    const etaInfo = renderEtaCountdownText(stop);
    const isPaid = stop.paymentMethod !== 'cash';

    return (
      <div className="space-y-4 max-w-7xl mx-auto">
        {/* Stop Switcher Bar when driver has 1+ claimed orders */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {myClaimedOrders.map((o, idx) => {
              const active = o.no === stop.no;
              const oEta = renderEtaCountdownText(o);
              const st = getOrderDeliveryStatus(o);
              return (
                <button
                  key={o.no}
                  type="button"
                  onClick={() => setSelectedStopNo(o.no)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold whitespace-nowrap transition ${
                    active
                      ? 'bg-blue-600 border-blue-400 text-white shadow-lg shadow-blue-600/25'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span className={`w-5 h-5 rounded-md font-black text-[10px] flex items-center justify-center ${active ? 'bg-white text-blue-700' : 'bg-slate-800 text-amber-300'}`}>
                    {idx + 1}
                  </span>
                  <span className="font-mono font-black">#{o.no}</span>
                  <span className={`text-[10px] ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                    {st === 'onderweg' ? 'Onderweg' : oEta.main !== 'Nog niet ingesteld' ? oEta.main : 'Genomen'}
                  </span>
                </button>
              );
            })}
          </div>

          {myClaimedOrders.length > 1 && fullRouteExternalUrl && (
            <a
              href={fullRouteExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 text-xs font-bold transition shrink-0"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Hele route ({myClaimedOrders.length})</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>

        {/* Main Active Delivery Grid */}
        <div className={`grid grid-cols-1 ${compactMobile ? '' : 'lg:grid-cols-12'} gap-4`}>
          {/* Left: Embedded Keyless Google Maps Preview */}
          <div className={`${compactMobile ? '' : 'lg:col-span-7'} rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden flex flex-col`}>
            <div className="px-3.5 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-4 h-4 text-rose-400 shrink-0" />
                <span className="font-bold text-white truncate">{fullAddress || 'Adres onbekend'}</span>
              </div>
              {externalMapsUrl && (
                <a
                  href={externalMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 font-bold text-[11px] shrink-0 transition"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Open in Maps</span>
                </a>
              )}
            </div>

            {mapEmbedUrl ? (
              <div className={`w-full ${compactMobile ? 'h-[250px]' : 'h-[360px] lg:h-[440px]'} bg-slate-950`}>
                <iframe
                  key={mapEmbedUrl}
                  title={`Kaart voor bestelling ${stop.no}`}
                  src={mapEmbedUrl}
                  className="w-full h-full border-0"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  allowFullScreen
                />
              </div>
            ) : (
              <div className="h-[240px] flex flex-col items-center justify-center text-slate-500 text-xs p-4 text-center">
                <MapIcon className="w-8 h-8 mb-2 opacity-40" />
                <span>Geen geldig bezorgadres beschikbaar om op de kaart te tonen.</span>
              </div>
            )}
          </div>

          {/* Right: ETA Control Card + Customer Info + Status Actions */}
          <div className={`${compactMobile ? '' : 'lg:col-span-5'} space-y-3`}>
            {/* Big ETA Card */}
            <div className={`rounded-2xl border p-4 space-y-3 ${etaInfo.overdue ? 'bg-rose-950/30 border-rose-500/50' : 'bg-slate-900 border-slate-800'}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Verwachte aankomsttijd · #{stop.no}
                  </span>
                  <div className="flex items-baseline gap-2.5 mt-0.5 flex-wrap">
                    <span className="text-3xl font-mono font-black text-white leading-none">
                      {etaInfo.main}
                    </span>
                    {etaInfo.sub && (
                      <span className={`text-xs font-bold ${etaInfo.overdue ? 'text-rose-300' : 'text-amber-300'}`}>
                        {etaInfo.sub}
                      </span>
                    )}
                  </div>
                </div>
                <span className={`text-[11px] font-black px-2.5 py-1 rounded-lg border shrink-0 ${
                  dStatus === 'onderweg'
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                    : dStatus === 'klaar'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}>
                  {dStatus === 'onderweg' ? 'Onderweg' : dStatus === 'klaar' ? 'Klaar' : 'Genomen'}
                </span>
              </div>

              {/* Delta Buttons */}
              <div className="grid grid-cols-4 gap-1.5 text-xs">
                {[-5, 5, 10, 15].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() => handleAdjustEtaDelta(stop, delta)}
                    className="py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 font-mono font-bold flex items-center justify-center gap-0.5 transition"
                  >
                    {delta < 0 ? <Minus className="w-3 h-3 text-rose-400" /> : <Plus className="w-3 h-3 text-emerald-400" />}
                    <span>{Math.abs(delta)}m</span>
                  </button>
                ))}
              </div>

              {/* Quick Presets */}
              <div className="flex flex-wrap gap-1.5">
                {ETA_PRESETS.map((min) => (
                  <button
                    key={min}
                    type="button"
                    onClick={() => handleSetEtaMinutesFromNow(stop, min)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold font-mono border transition ${
                      stop.paymentMeta?.deliveryEtaMin === min
                        ? 'bg-amber-400 text-slate-950 border-amber-300'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    {min}m
                  </button>
                ))}
              </div>

              {/* Custom Minutes & Exact Time Picker */}
              <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                <div className="flex gap-1">
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={customMinutes}
                    onChange={(e) => setCustomMinutes(e.target.value)}
                    placeholder="Min."
                    className="w-full min-w-0 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-white font-mono text-xs focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = Number(customMinutes);
                      if (Number.isFinite(val) && val > 0) handleSetEtaMinutesFromNow(stop, val);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold shrink-0 transition"
                  >
                    Zet
                  </button>
                </div>

                <div className="flex gap-1">
                  <input
                    type="time"
                    value={customTimeHHMM}
                    onChange={(e) => setCustomTimeHHMM(e.target.value)}
                    className="w-full min-w-0 bg-slate-950 border border-slate-800 rounded-xl px-2 py-1.5 text-white font-mono text-xs focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleApplyCustomTime(stop)}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold shrink-0 transition"
                  >
                    OK
                  </button>
                </div>
              </div>
            </div>

            {/* Customer & Order Card */}
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 font-black text-white text-sm">
                  <User className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{info?.name || stop.identifier}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                    isPaid
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                  }`}>
                    {isPaid ? <CreditCard className="w-3 h-3" /> : <Banknote className="w-3 h-3" />}
                    <span>{isPaid ? 'Betaald' : `Contant ${euro(stop.total)}`}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveReceiptOrder(stop)}
                    className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-amber-300 hover:bg-slate-800 transition"
                    title="Bekijk bon & QR"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {info?.phone && (
                <a
                  href={`tel:${info.phone.replace(/\s+/g, '')}`}
                  className="w-full py-2 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 font-bold flex items-center justify-center gap-2 transition"
                >
                  <Phone className="w-4 h-4" />
                  <span>Bel klant: {info.phone}</span>
                </a>
              )}

              {info?.note && (
                <div className="flex items-start gap-2 text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
                  <MessageSquare className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                  <span>{info.note}</span>
                </div>
              )}

              <div className="space-y-1 pt-1 border-t border-slate-800">
                {stop.items.map((it, idx) => {
                  const tags = resolveOrderItemAllergens(it.allergens, it.name, products).filter((id) => {
                    const meta = getAllergenMeta(id);
                    return meta && !meta.isDietary;
                  });
                  return (
                    <div key={idx} className="flex items-center justify-between gap-2 text-slate-300">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className="font-mono font-black text-amber-400">{it.qty}×</span>
                        <span className="font-semibold text-slate-100">{it.name}</span>
                        {tags.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-300 bg-rose-500/15 border border-rose-500/35 px-1.5 rounded">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            {tags.map((id) => getAllergenMeta(id)?.shortLabel || id).join(', ')}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-slate-400 shrink-0">{euro(it.price * it.qty)}</span>
                    </div>
                  );
                })}
              </div>

              {/* Actions */}
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => handleSetDeliveryStatus(stop, 'onderweg')}
                  className={`py-2.5 px-2 rounded-xl font-bold border flex items-center justify-center gap-1 transition ${
                    dStatus === 'onderweg'
                      ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                      : 'bg-slate-950 hover:bg-slate-800 text-cyan-300 border-cyan-500/35'
                  }`}
                >
                  <Bike className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Onderweg</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSetDeliveryStatus(stop, 'bezorgd')}
                  className="py-2.5 px-2 rounded-xl font-bold border flex items-center justify-center gap-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-emerald-400 transition"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Bezorgd</span>
                </button>
                <button
                  type="button"
                  disabled={busyOrderNo === stop.no}
                  onClick={() => handleRelease(stop)}
                  className="py-2.5 px-2 rounded-xl font-bold border flex items-center justify-center gap-1 bg-slate-950 hover:bg-slate-800 text-slate-300 border-slate-700 transition disabled:opacity-50"
                >
                  <Undo2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Vrijgeven</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Nearby Bundle Suggestions */}
        {renderNearbyPanel()}
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-slate-950">
      {/* Header Toolbar */}
      <div className={`${compactMobile ? 'p-3' : 'p-4 sm:px-6'} border-b border-slate-800 bg-slate-900/60 flex flex-wrap items-center justify-between gap-2.5 shrink-0`}>
        <div className="flex items-center gap-2.5">
          <div className={`${compactMobile ? 'w-8 h-8' : 'w-10 h-10'} rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-300 flex items-center justify-center shrink-0`}>
            <Bike className={compactMobile ? 'w-4 h-4' : 'w-5 h-5'} />
          </div>
          <div>
            <h1 className={`${compactMobile ? 'text-sm' : 'text-lg'} font-black text-white leading-tight`}>
              Bezorgers &amp; Route
            </h1>
            <p className="text-[11px] text-slate-400">
              {activeCounts.wachten} keuken · {activeCounts.klaar} klaar · {activeCounts.onderweg} onderweg
            </p>
          </div>
        </div>

        {/* View Switcher */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-3 py-1.5 rounded-lg font-bold transition whitespace-nowrap ${
                viewMode === 'all' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              Alle ({activeDeliveryOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('route')}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition whitespace-nowrap ${
                viewMode === 'route' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Mijn Route ({myClaimedOrders.length})</span>
            </button>
          </div>

          {viewMode === 'all' && !compactMobile && (
            <>
              <button
                type="button"
                onClick={handleSortOldest}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition"
              >
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                <span>Oudste</span>
              </button>

              <button
                type="button"
                onClick={handleSortPostal}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition"
              >
                <SortAsc className="w-3.5 h-3.5 text-cyan-400" />
                <span>Postcode</span>
              </button>
            </>
          )}

          {viewMode === 'all' && (
            <button
              type="button"
              onClick={() => setShowDelivered((v) => !v)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition ${
                showDelivered
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-800'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>({activeCounts.bezorgd})</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className={`flex-1 min-h-0 overflow-y-auto custom-scroll ${compactMobile ? 'p-3' : 'p-4 sm:p-6'}`}>
        {viewMode === 'route' ? (
          renderRouteView()
        ) : (
          <div className="space-y-4 max-w-7xl mx-auto">
            {renderNearbyPanel()}

            {deliveryOrders.length === 0 ? (
              <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center text-slate-400 space-y-2">
                <div className="w-16 h-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-amber-400 mb-1">
                  <Bike className="w-8 h-8" />
                </div>
                <p className="text-base font-black text-white">Geen openstaande bezorgingen</p>
                <p className="text-xs text-slate-500 max-w-sm">
                  Zodra een klant kiest voor bezorgen verschijnt de stop hier automatisch. Je kunt hem dan exclusief nemen met kaart &amp; aankomsttijd.
                </p>
              </div>
            ) : (
              <div className={`grid grid-cols-1 ${compactMobile ? '' : 'xl:grid-cols-2'} gap-4`}>
                {deliveryOrders.map((order) => {
                  const info = order.paymentMeta?.deliveryInfo;
                  const dStatus = getOrderDeliveryStatus(order);
                  const kdsMeta = getStatusMeta(order.status);
                  const fullAddress = formatFullAddress(order);
                  const mapsUrl = buildExternalMapsSearchUrl(fullAddress);
                  const activeIdx = activeIds.indexOf(order.no);
                  const etaInfo = renderEtaCountdownText(order);
                  const isDelivered = dStatus === 'bezorgd';
                  const claimed = isOrderClaimed(order);
                  const claimedByMe = isOrderClaimedByUser(order, currentPosUser);
                  const claimedByOther = isOrderClaimedByOther(order, currentPosUser);
                  const driverLabel = order.paymentMeta?.driverName || order.paymentMeta?.driverUsername || 'Andere bezorger';

                  const statusBadge =
                    dStatus === 'bezorgd'
                      ? { label: 'Bezorgd', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' }
                      : dStatus === 'onderweg'
                      ? { label: 'Onderweg', cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' }
                      : dStatus === 'klaar'
                      ? { label: 'Klaar', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' }
                      : { label: kdsMeta.shortLabel, cls: 'bg-slate-800 text-slate-300 border-slate-700' };

                  return (
                    <div
                      key={order.no}
                      className={`rounded-2xl border p-4 space-y-3 transition ${
                        claimedByMe
                          ? 'bg-slate-900 border-blue-500/60 shadow-lg shadow-blue-500/10'
                          : claimedByOther
                          ? 'bg-slate-900/70 border-slate-700'
                          : dStatus === 'klaar'
                          ? 'bg-slate-900 border-amber-500/40'
                          : isDelivered
                          ? 'bg-slate-900/50 border-emerald-500/25 opacity-75'
                          : 'bg-slate-900 border-slate-800'
                      }`}
                    >
                      {/* Top Row */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          {!isDelivered && activeIdx >= 0 && (
                            <span className="w-7 h-7 rounded-lg bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center shrink-0">
                              {activeIdx + 1}
                            </span>
                          )}
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-black text-lg text-white">#{order.no}</span>
                              <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg border ${statusBadge.cls}`}>
                                {statusBadge.label}
                              </span>
                              {!isDelivered && etaInfo.main !== 'Nog niet ingesteld' && (
                                <span className={`text-[11px] font-bold font-mono ${etaInfo.overdue ? 'text-rose-300' : 'text-amber-300'}`}>
                                  {etaInfo.main}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                              <span>{order.time} · {euro(order.total)}</span>
                              {claimed && (
                                <span className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-bold ${
                                  claimedByMe
                                    ? 'bg-blue-500/20 text-blue-300'
                                    : 'bg-slate-800 text-slate-300'
                                }`}>
                                  {claimedByOther && <Lock className="w-2.5 h-2.5" />}
                                  <span>{claimedByMe ? 'Jouw rit' : `Genomen door ${driverLabel}`}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {!isDelivered && activeIdx >= 0 && !compactMobile && (
                            <>
                              <button
                                type="button"
                                disabled={activeIdx === 0}
                                onClick={() => handleMoveStop(order.no, -1)}
                                className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 hover:bg-slate-800 disabled:opacity-30 transition"
                                title="Stop eerder in route"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={activeIdx === activeIds.length - 1}
                                onClick={() => handleMoveStop(order.no, 1)}
                                className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 hover:bg-slate-800 disabled:opacity-30 transition"
                                title="Stop later in route"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setActiveReceiptOrder(order)}
                            className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-amber-300 hover:bg-slate-800 transition"
                            title="Bekijk bon & QR"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Address Box */}
                      <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="font-black text-white text-sm flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span>{info?.name || order.identifier}</span>
                          </div>
                          {info?.phone && (
                            <a
                              href={`tel:${info.phone.replace(/\s+/g, '')}`}
                              className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-bold"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span>{info.phone}</span>
                            </a>
                          )}
                        </div>

                        <div className="flex items-start justify-between gap-2 pt-0.5">
                          <div className="flex items-start gap-1.5 text-slate-300 leading-snug">
                            <MapPin className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                            <div>
                              {info ? (
                                <>
                                  <div className="font-bold text-slate-100">
                                    {[info.street, info.houseNumber].filter(Boolean).join(' ')}
                                  </div>
                                  <div className="text-slate-400">
                                    {[info.postalCode, info.city].filter(Boolean).join(' ')}
                                  </div>
                                </>
                              ) : (
                                <div className="font-bold text-slate-100">{order.identifier}</div>
                              )}
                            </div>
                          </div>

                          {mapsUrl && (
                            <a
                              href={mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-700 font-bold text-[11px] shrink-0 transition"
                            >
                              <Navigation className="w-3 h-3" />
                              <span>Maps</span>
                            </a>
                          )}
                        </div>

                        {info?.note && (
                          <div className="flex items-start gap-1.5 text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5 mt-1">
                            <MessageSquare className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                            <span>{info.note}</span>
                          </div>
                        )}
                      </div>

                      {/* Items */}
                      <div className="space-y-1 text-xs">
                        {order.items.map((it, idx) => {
                          const tags = resolveOrderItemAllergens(it.allergens, it.name, products).filter((id) => {
                            const meta = getAllergenMeta(id);
                            return meta && !meta.isDietary;
                          });
                          return (
                            <div key={idx} className="flex items-center justify-between gap-2 text-slate-300">
                              <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                <span className="font-mono font-black text-amber-400">{it.qty}×</span>
                                <span className="font-semibold text-slate-100">{it.name}</span>
                                {tags.length > 0 && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-300 bg-rose-500/15 border border-rose-500/35 px-1.5 rounded">
                                    <AlertTriangle className="w-2.5 h-2.5" />
                                    {tags.map((id) => getAllergenMeta(id)?.shortLabel || id).join(', ')}
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-slate-400 shrink-0">{euro(it.price * it.qty)}</span>
                            </div>
                          );
                        })}
                      </div>

                      {/* Claim & Status Controls */}
                      {!isDelivered && (
                        <div className="pt-2 border-t border-slate-800 space-y-2.5">
                          {/* Primary Claim Exclusivity Row */}
                          {!claimed ? (
                            <button
                              type="button"
                              disabled={busyOrderNo === order.no}
                              onClick={() => handleClaim(order, true)}
                              className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-blue-600/20 transition"
                            >
                              <Hand className="w-4 h-4" />
                              <span>{busyOrderNo === order.no ? 'Nemen...' : 'Neem bestelling (jouw rit)'}</span>
                            </button>
                          ) : claimedByMe ? (
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedStopNo(order.no);
                                  setViewMode('route');
                                }}
                                className="py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black flex items-center justify-center gap-1.5 transition"
                              >
                                <MapIcon className="w-3.5 h-3.5" />
                                <span>Open kaart &amp; ETA</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyOrderNo === order.no}
                                onClick={() => handleRelease(order)}
                                className="py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-700 font-bold flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                              >
                                <Undo2 className="w-3.5 h-3.5" />
                                <span>Vrijgeven</span>
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                              <span className="flex items-center gap-1.5 text-slate-400 font-bold">
                                <Lock className="w-3.5 h-3.5 text-amber-400" />
                                <span>Genomen door <strong className="text-slate-200">{driverLabel}</strong></span>
                              </span>
                              {isManager && (
                                <button
                                  type="button"
                                  disabled={busyOrderNo === order.no}
                                  onClick={() => handleRelease(order)}
                                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold text-[10px] transition"
                                >
                                  Vrijgeven
                                </button>
                              )}
                            </div>
                          )}

                          {/* Quick ETA Chips (visible for owner/manager or unclaimed) */}
                          {(!claimedByOther || isManager) && (
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[11px] font-bold text-slate-400">Verwachte bezorgtijd:</span>
                              <div className="flex items-center gap-1 flex-wrap">
                                {ETA_PRESETS.map((min) => (
                                  <button
                                    key={min}
                                    type="button"
                                    onClick={() => handleSetEtaMinutesFromNow(order, min)}
                                    className={`px-2 py-1 rounded-lg text-[11px] font-bold font-mono border transition ${
                                      order.paymentMeta?.deliveryEtaMin === min
                                        ? 'bg-amber-400 text-slate-950 border-amber-300'
                                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
                                    }`}
                                  >
                                    {min}m
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Status Actions */}
                          {(!claimedByOther || isManager) && (
                            <div className="grid grid-cols-3 gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() => handleSetDeliveryStatus(order, 'klaar')}
                                className={`py-2 px-2 rounded-xl font-bold border flex items-center justify-center gap-1 transition ${
                                  dStatus === 'klaar'
                                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                                    : 'bg-slate-950 hover:bg-slate-800 text-amber-300 border-amber-500/30'
                                }`}
                              >
                                <PackageCheck className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">Klaar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetDeliveryStatus(order, 'onderweg')}
                                className={`py-2 px-2 rounded-xl font-bold border flex items-center justify-center gap-1 transition ${
                                  dStatus === 'onderweg'
                                    ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                                    : 'bg-slate-950 hover:bg-slate-800 text-cyan-300 border-cyan-500/30'
                                }`}
                              >
                                <Bike className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">Onderweg</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetDeliveryStatus(order, 'bezorgd')}
                                className="py-2 px-2 rounded-xl font-bold border flex items-center justify-center gap-1 bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border-emerald-500/40 transition"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">Bezorgd</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
