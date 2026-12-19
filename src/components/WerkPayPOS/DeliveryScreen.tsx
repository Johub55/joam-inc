import React, { useMemo, useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { euro } from '../../services/store';
import { getStatusMeta, isOrderFinished } from '../../services/orderStatus';
import { resolveOrderItemAllergens, getAllergenMeta } from '../../services/allergens';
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
} from 'lucide-react';
import { showToast } from '../../services/appToast';

const ROUTE_ORDER_STORAGE_KEY = 'wd_delivery_route_order_v1';
const ETA_PRESETS = [10, 15, 20, 30, 45];

type DeliveryStatusValue = 'wachten' | 'klaar' | 'onderweg' | 'bezorgd';

function getOrderDeliveryStatus(order: Order): DeliveryStatusValue {
  if (order.paymentMeta?.deliveryStatus) return order.paymentMeta.deliveryStatus;
  if (order.status === 'afgehaald' || order.status === 'archived') return 'bezorgd';
  if (order.status === 'klaar' || order.status === 'done') return 'klaar';
  return 'wachten';
}

function formatFullAddress(order: Order): string {
  const info = order.paymentMeta?.deliveryInfo;
  if (!info) return order.identifier || '';
  const line1 = [info.street, info.houseNumber].filter(Boolean).join(' ').trim();
  const line2 = [info.postalCode, info.city].filter(Boolean).join(' ').trim();
  return [line1, line2].filter(Boolean).join(', ') || order.identifier || '';
}

function getPostalSortKey(order: Order): string {
  const info = order.paymentMeta?.deliveryInfo;
  const pc = String(info?.postalCode || '').replace(/\s+/g, '').toUpperCase();
  const city = String(info?.city || '').toUpperCase();
  const street = String(info?.street || '').toUpperCase();
  return `${city}|${pc}|${street}|${order.no}`;
}

export const DeliveryScreen: React.FC = () => {
  const {
    orders,
    products,
    currentPosUser,
    updateOrderDeliveryMeta,
    updateOrderStatus,
    setActiveReceiptOrder,
  } = useApp();

  const [showDelivered, setShowDelivered] = useState(false);
  const [driverName, setDriverName] = useState<string>(() => currentPosUser?.name || '');
  const [routeOrder, setRouteOrder] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(ROUTE_ORDER_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(Number).filter(Number.isFinite) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(ROUTE_ORDER_STORAGE_KEY, JSON.stringify(routeOrder.slice(0, 100)));
    } catch {
      // ignore storage errors
    }
  }, [routeOrder]);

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
      const rA = rankMap.has(a.no) ? rankMap.get(a.no)! : Number.MAX_SAFE_INTEGER;
      const rB = rankMap.has(b.no) ? rankMap.get(b.no)! : Number.MAX_SAFE_INTEGER;
      if (rA !== rB) return rA - rB;
      return a.timestamp - b.timestamp;
    });
  }, [orders, showDelivered, routeOrder]);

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

  const handleSetDeliveryStatus = async (order: Order, nextStatus: DeliveryStatusValue) => {
    const now = Date.now();
    const cleanDriver = driverName.trim() || currentPosUser?.name || undefined;
    if (nextStatus === 'klaar') {
      await updateOrderDeliveryMeta(order.no, { deliveryStatus: 'klaar' });
      if (order.status !== 'klaar' && order.status !== 'done') {
        await updateOrderStatus(order.no, 'klaar');
      }
      showToast(`Bestelling #${order.no} staat klaar voor bezorger.`, 'success');
    } else if (nextStatus === 'onderweg') {
      await updateOrderDeliveryMeta(order.no, {
        deliveryStatus: 'onderweg',
        driverName: cleanDriver,
        dispatchedAt: now,
        deliveryEtaMin: order.paymentMeta?.deliveryEtaMin || 20,
      });
      if (order.status !== 'klaar' && order.status !== 'done') {
        await updateOrderStatus(order.no, 'klaar');
      }
      showToast(`Bestelling #${order.no} is onderweg!`, 'info');
    } else if (nextStatus === 'bezorgd') {
      await updateOrderDeliveryMeta(order.no, {
        deliveryStatus: 'bezorgd',
        driverName: cleanDriver || order.paymentMeta?.driverName,
        deliveredAt: now,
      });
      await updateOrderStatus(order.no, 'afgehaald');
      showToast(`Bestelling #${order.no} gemarkeerd als bezorgd.`, 'success');
    }
  };

  const handleSetEta = async (order: Order, minutes: number) => {
    await updateOrderDeliveryMeta(order.no, { deliveryEtaMin: minutes });
    showToast(`Verwachte bezorgtijd voor #${order.no}: ~${minutes} min`, 'info');
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-slate-950">
      {/* Header Toolbar */}
      <div className="p-4 sm:px-6 border-b border-slate-800 bg-slate-900/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-300 flex items-center justify-center shrink-0">
            <Bike className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-black text-white leading-tight">Bezorgers &amp; Route</h1>
            <p className="text-xs text-slate-400">
              {activeCounts.wachten} in keuken · {activeCounts.klaar} klaar · {activeCounts.onderweg} onderweg
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5">
            <User className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="Naam bezorger"
              className="bg-transparent text-white text-xs w-28 focus:outline-none placeholder:text-slate-500"
            />
          </div>

          <button
            type="button"
            onClick={handleSortOldest}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold border border-slate-700 transition"
          >
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            <span>Oudste eerst</span>
          </button>

          <button
            type="button"
            onClick={handleSortPostal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold border border-slate-700 transition"
          >
            <SortAsc className="w-3.5 h-3.5 text-cyan-400" />
            <span>Postcode</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDelivered((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition ${
              showDelivered
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-800'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Bezorgd ({activeCounts.bezorgd})</span>
          </button>
        </div>
      </div>

      {/* Stops List */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scroll p-4 sm:p-6">
        {deliveryOrders.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center text-slate-400 space-y-2">
            <div className="w-16 h-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-amber-400 mb-1">
              <Bike className="w-8 h-8" />
            </div>
            <p className="text-base font-black text-white">Geen openstaande bezorgingen</p>
            <p className="text-xs text-slate-500 max-w-sm">
              Zodra een klant kiest voor bezorgen verschijnt de stop hier automatisch met adres, routevolgorde en Google Maps-link.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 max-w-7xl mx-auto">
            {deliveryOrders.map((order) => {
              const info = order.paymentMeta?.deliveryInfo;
              const dStatus = getOrderDeliveryStatus(order);
              const kdsMeta = getStatusMeta(order.status);
              const fullAddress = formatFullAddress(order);
              const mapsUrl = fullAddress
                ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress)}`
                : '';
              const activeIdx = activeIds.indexOf(order.no);
              const eta = order.paymentMeta?.deliveryEtaMin;
              const isDelivered = dStatus === 'bezorgd';

              const statusBadge =
                dStatus === 'bezorgd'
                  ? { label: 'Bezorgd', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' }
                  : dStatus === 'onderweg'
                  ? { label: 'Onderweg', cls: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' }
                  : dStatus === 'klaar'
                  ? { label: 'Klaar voor bezorger', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' }
                  : { label: kdsMeta.shortLabel, cls: 'bg-slate-800 text-slate-300 border-slate-700' };

              return (
                <div
                  key={order.no}
                  className={`rounded-2xl border p-4 space-y-3 transition ${
                    dStatus === 'onderweg'
                      ? 'bg-slate-900 border-cyan-500/50 shadow-lg shadow-cyan-500/10'
                      : dStatus === 'klaar'
                      ? 'bg-slate-900 border-amber-500/40'
                      : isDelivered
                      ? 'bg-slate-900/50 border-emerald-500/25 opacity-75'
                      : 'bg-slate-900 border-slate-800'
                  }`}
                >
                  {/* Top Row: Stop index + Order # + Status + Reorder */}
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
                          {eta && !isDelivered && (
                            <span className="text-[11px] font-bold text-amber-300 font-mono">
                              ~{eta} min
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {order.time} · {euro(order.total)}
                          {order.paymentMeta?.driverName ? ` · Bezorger: ${order.paymentMeta.driverName}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!isDelivered && activeIdx >= 0 && (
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

                  {/* Separated Delivery Address Box */}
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
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 text-blue-300 border border-blue-500/40 font-bold text-[11px] shrink-0 transition"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>Maps</span>
                          <ExternalLink className="w-3 h-3" />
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

                  {/* Order Items Summary with Allergen Warnings */}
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
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-300 bg-rose-500/15 border border-rose-500/35 px-1.5 py-0.2 rounded">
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

                  {/* ETA Quick Chips + Status Actions */}
                  {!isDelivered && (
                    <div className="pt-2 border-t border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-bold text-slate-400">Verwachte bezorgtijd:</span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {ETA_PRESETS.map((min) => (
                            <button
                              key={min}
                              type="button"
                              onClick={() => handleSetEta(order, min)}
                              className={`px-2 py-1 rounded-lg text-[11px] font-bold font-mono border transition ${
                                eta === min
                                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
                              }`}
                            >
                              {min}m
                            </button>
                          ))}
                        </div>
                      </div>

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
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
