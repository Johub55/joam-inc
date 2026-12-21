import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { euro } from '../../services/store';
import { getStatusMeta, isOrderFinished, isOrderReady, parseKitchenNotes } from '../../services/orderStatus';
import { PicoCardLoginPanel } from '../PicoCardLoginPanel';
import { BrandLogo } from '../BrandLogo';
import { Order } from '../../types';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Clock,
  CreditCard,
  Flame,
  Lock,
  LogIn,
  LogOut,
  PackageCheck,
  Receipt,
  RefreshCw,
  Search,
  User,
  X,
  Bike,
  MapPin,
  MessageSquare,
  Wallet
} from 'lucide-react';

interface MobileTerminalLoginScreenProps {
  initialTab?: 'order' | 'login';
  isStaffLoggedIn?: boolean;
  onReturnToTerminal?: () => void;
  onOpenMobileWerkPay?: () => void;
}

export const MobileTerminalLoginScreen: React.FC<MobileTerminalLoginScreenProps> = ({
  initialTab = 'order',
  isStaffLoggedIn = false,
  onReturnToTerminal,
  onOpenMobileWerkPay
}) => {
  const {
    loginPos,
    logoutPos,
    currentPosUser,
    brandConfig,
    customBranding,
    activeBrand,
    orders,
    getUserOrders,
    setActiveReceiptOrder,
    trackedOrderNo,
    forceSyncNow,
    syncStatus
  } = useApp();

  const [activeTab, setActiveTab] = useState<'order' | 'login'>(initialTab);
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const [orderQuery, setOrderQuery] = useState<string>('');
  const [selectedOrderNo, setSelectedOrderNo] = useState<number | null>(trackedOrderNo);

  const isKoekploeg = activeBrand === 'koekploeg';
  const showCustom = Boolean(customBranding && (customBranding.useCustomBranding || customBranding.realRestaurantMode));
  const brandName = showCustom ? customBranding.storeName : brandConfig.name;
  const brandEmoji = showCustom ? customBranding.logoEmoji : brandConfig.logoEmoji;

  const isUserLoggedIn = Boolean(
    currentPosUser &&
    currentPosUser.username !== 'bestel_kassa'
  );

  const myOrders = useMemo(() => getUserOrders(), [getUserOrders]);

  const matchedOrders = useMemo<Order[]>(() => {
    const q = orderQuery.trim().toLowerCase();
    if (!q) return [];
    const numQ = q.replace(/^#/, '');
    return orders.filter((o) => {
      const noStr = String(o.no);
      const exactOrPartialNo = numQ.length > 0 && (noStr === numQ || noStr.includes(numQ));
      const identifierMatch = (o.identifier || '').toLowerCase().includes(q);
      const accountMatch = (o.paymentMeta?.account || '').toLowerCase().includes(q);
      const refMatch = (o.paymentMeta?.reference || '').toLowerCase().includes(q);
      const delNameMatch = (o.paymentMeta?.deliveryInfo?.name || '').toLowerCase().includes(q);
      return exactOrPartialNo || identifierMatch || accountMatch || refMatch || delNameMatch;
    });
  }, [orders, orderQuery]);

  const activeOrder = useMemo<Order | null>(() => {
    if (selectedOrderNo !== null) {
      const found = orders.find((o) => o.no === selectedOrderNo);
      if (found) return found;
    }
    if (orderQuery.trim() && matchedOrders.length === 1) {
      return matchedOrders[0];
    }
    if (!orderQuery.trim() && isUserLoggedIn && myOrders.length > 0) {
      return myOrders[0];
    }
    return null;
  }, [selectedOrderNo, orders, orderQuery, matchedOrders, isUserLoggedIn, myOrders]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setError('');
    setIsSubmitting(true);
    try {
      const res = await loginPos(username, password);
      if (!res.success) {
        setError(res.message || 'Inloggen mislukt.');
      }
    } catch (err: any) {
      setError(err?.message || 'Verbindingsfout tijdens inloggen.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const stages = [
    { key: 'wachten', label: 'Ontvangen', icon: Clock },
    { key: 'cooking', label: 'Bereiding', icon: Flame },
    { key: 'inpakken', label: 'Inpakken', icon: PackageCheck },
    { key: 'klaar', label: 'Klaar', icon: BellRing }
  ];

  const getStageIndex = (order: Order) => {
    if (order.orderType === 'delivery') {
      const ds = order.paymentMeta?.deliveryStatus;
      if (ds === 'bezorgd' || ds === 'onderweg' || isOrderFinished(order.status)) return 3;
      if (ds === 'klaar' || isOrderReady(order.status)) return 2;
      if (order.status === 'oven_grill' || order.status === 'frituren' || order.status === 'bereiden' || order.status === 'inpakken') return 1;
      return 0;
    }
    if (isOrderReady(order.status) || isOrderFinished(order.status)) return 3;
    if (order.status === 'inpakken') return 2;
    if (order.status === 'oven_grill' || order.status === 'frituren' || order.status === 'bereiden') return 1;
    return 0;
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto custom-scroll bg-slate-950 text-slate-100">
      {/* Compact Mobile Header */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-4 py-3">
        <div className="max-w-md w-full mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo
              brand={isKoekploeg ? 'koekploeg' : 'werkpay'}
              customEmoji={showCustom ? brandEmoji : undefined}
              customGradient={showCustom ? customBranding.headerGradient : undefined}
              size={40}
            />
            <div className="min-w-0">
              <h1 className="text-base font-black text-white truncate">{brandName}</h1>
              <p className="text-[11px] text-slate-400 truncate">
                {isUserLoggedIn ? `Ingelogd als ${currentPosUser?.name}` : 'Bestelling bekijken & inloggen'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isStaffLoggedIn && onReturnToTerminal && (
              <button
                type="button"
                onClick={onReturnToTerminal}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-cyan-500 text-slate-950 text-xs font-black flex items-center gap-1.5 whitespace-nowrap"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Terminal</span>
              </button>
            )}
            {isUserLoggedIn && (
              <button
                type="button"
                onClick={logoutPos}
                className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 flex items-center justify-center"
                title="Uitloggen"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-4 py-5 pb-24">
        <div className="max-w-md w-full mx-auto space-y-4">
          {/* Segmented Mode Switcher: Bestelling, WerkPay & Inloggen */}
          <div className={`grid ${onOpenMobileWerkPay ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5 p-1 bg-slate-900 rounded-2xl border border-slate-800`}>
            <button
              type="button"
              onClick={() => setActiveTab('order')}
              className={`min-h-[44px] px-2 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                activeTab === 'order'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Search className="w-4 h-4 shrink-0" />
              <span>{onOpenMobileWerkPay ? 'Bestelling' : 'Bestelling bekijken'}</span>
            </button>
            {onOpenMobileWerkPay && (
              <button
                type="button"
                onClick={onOpenMobileWerkPay}
                className="min-h-[44px] px-2 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition whitespace-nowrap text-cyan-300 hover:bg-slate-800 hover:text-white"
              >
                <Wallet className="w-4 h-4 shrink-0" />
                <span>WerkPay</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('login')}
              className={`min-h-[44px] px-2 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                activeTab === 'login'
                  ? 'bg-cyan-500 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>{isUserLoggedIn ? 'Account' : 'Inloggen'}</span>
            </button>
          </div>

          {/* TAB 1: Bestelling bekijken op ordernummer of naam */}
          {activeTab === 'order' && (
            <div className="space-y-4">
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-5 space-y-3 shadow-xl">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-black text-white">Volg je bestelling</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Vul je ordernummer (bijv. 1005) of je naam in.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => forceSyncNow()}
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-700 shrink-0"
                    title="Verversen"
                  >
                    <RefreshCw className={`w-4 h-4 ${syncStatus === 'syncing' ? 'animate-spin text-cyan-400' : ''}`} />
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={orderQuery}
                    onChange={(e) => {
                      setOrderQuery(e.target.value);
                      setSelectedOrderNo(null);
                    }}
                    placeholder="Ordernummer of naam..."
                    className="w-full min-h-[46px] bg-slate-950 border border-slate-800 rounded-2xl pl-10 pr-10 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                  {orderQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setOrderQuery('');
                        setSelectedOrderNo(null);
                      }}
                      className="absolute right-3 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-white"
                      aria-label="Wis zoekopdracht"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Multiple search matches list */}
                {orderQuery.trim().length > 0 && matchedOrders.length > 1 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] font-bold text-slate-400">
                      {matchedOrders.length} bestellingen gevonden — kies er een:
                    </div>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {matchedOrders.slice(0, 10).map((o) => {
                        const meta = getStatusMeta(o.status);
                        const isSel = activeOrder?.no === o.no;
                        return (
                          <button
                            key={o.no}
                            type="button"
                            onClick={() => setSelectedOrderNo(o.no)}
                            className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-2 transition ${
                              isSel
                                ? 'bg-amber-400/15 border-amber-400 text-white'
                                : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-mono font-black text-sm text-amber-300 tabular-nums">
                                #{o.no}
                              </div>
                              <div className="text-xs text-slate-400 truncate">
                                {o.identifier || o.paymentMeta?.account || 'Bestelling'} · {o.time}
                              </div>
                            </div>
                            <span className="text-xs font-bold text-slate-200 shrink-0">
                              {meta.shortLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Empty search feedback */}
                {orderQuery.trim().length > 0 && matchedOrders.length === 0 && (
                  <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-400">
                    Geen bestelling gevonden voor <strong className="text-white">"{orderQuery}"</strong>. Controleer het ordernummer of de opgegeven naam.
                  </div>
                )}

                {/* Logged-in user's own orders quick selector */}
                {!orderQuery.trim() && isUserLoggedIn && myOrders.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] font-bold text-slate-400">
                      Jouw recente bestellingen:
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {myOrders.slice(0, 6).map((o) => {
                        const isSel = activeOrder?.no === o.no;
                        return (
                          <button
                            key={o.no}
                            type="button"
                            onClick={() => setSelectedOrderNo(o.no)}
                            className={`min-h-[40px] px-3 py-1.5 rounded-xl font-mono text-xs font-black border transition tabular-nums ${
                              isSel
                                ? 'bg-amber-400 text-slate-950 border-amber-400'
                                : 'bg-slate-950 text-amber-300 border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            #{o.no} · {getStatusMeta(o.status).shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Active Matched Order Live Status Card */}
              {activeOrder && (() => {
                const isDelivery = activeOrder.orderType === 'delivery';
                const dStatus = activeOrder.paymentMeta?.deliveryStatus;
                const dEta = activeOrder.paymentMeta?.deliveryEtaMin;
                const dDriver = activeOrder.paymentMeta?.driverName;
                const dInfo = activeOrder.paymentMeta?.deliveryInfo;
                const statusMeta = getStatusMeta(activeOrder.status);
                const ready = isOrderReady(activeOrder.status);
                const finished = isOrderFinished(activeOrder.status);
                const isDelivered = dStatus === 'bezorgd' || (isDelivery && finished);
                const isOnTheWay = isDelivery && dStatus === 'onderweg' && !isDelivered;
                const stageIndex = getStageIndex(activeOrder);

                const activeStages = isDelivery
                  ? [
                      { key: 'wachten', label: 'Ontvangen', icon: Clock },
                      { key: 'cooking', label: 'Bereiding', icon: Flame },
                      { key: 'klaar', label: 'Klaar', icon: PackageCheck },
                      { key: 'onderweg', label: isDelivered ? 'Bezorgd' : 'Onderweg', icon: isDelivered ? CheckCircle2 : Bike }
                    ]
                  : stages;

                const heading = isDelivery
                  ? isDelivered
                    ? 'Bezorgd!'
                    : isOnTheWay
                    ? `Onderweg${dEta ? ` (~${dEta} min)` : ''}`
                    : ready || dStatus === 'klaar'
                    ? 'Klaar voor bezorger'
                    : statusMeta.label
                  : ready
                  ? 'Klaar om af te halen!'
                  : finished
                  ? 'Afgehaald'
                  : statusMeta.label;

                return (
                  <div className={`rounded-3xl border p-4 sm:p-5 space-y-4 shadow-xl ${
                    isDelivered || (ready && !isDelivery)
                      ? 'bg-emerald-950/35 border-emerald-500/50'
                      : isOnTheWay
                      ? 'bg-cyan-950/35 border-cyan-500/50'
                      : 'bg-slate-900 border-slate-800'
                  }`}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs text-slate-400 font-semibold">
                          Order #{activeOrder.no} {isDelivery ? '· 🛵 Bezorgen' : activeOrder.identifier ? `· ${activeOrder.identifier}` : ''}
                        </div>
                        <h3 className={`text-lg font-black mt-0.5 ${
                          isDelivered || (ready && !isDelivery) ? 'text-emerald-300' : isOnTheWay ? 'text-cyan-300' : 'text-white'
                        }`}>
                          {heading}
                        </h3>
                        <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                          {isDelivery
                            ? isDelivered
                              ? 'Je bestelling is afgeleverd. Eet smakelijk!'
                              : isOnTheWay
                              ? `De bezorger is onderweg${dDriver ? ` (${dDriver})` : ''}${dEta ? ` · verwachte aankomst over ~${dEta} min` : ''}.`
                              : 'We bereiden je bezorgbestelling voor en sturen een bezorger op pad zodra alles klaarstaat.'
                            : statusMeta.description}
                        </p>
                      </div>
                      <div className="px-3 py-2 rounded-2xl bg-slate-950 border border-slate-800 text-right shrink-0">
                        <div className="text-[10px] text-slate-400">Totaal</div>
                        <div className="text-base font-black font-mono tabular-nums text-amber-400">
                          {euro(activeOrder.total)}
                        </div>
                      </div>
                    </div>

                    {/* 4-Step Progress Grid */}
                    <div className="grid grid-cols-4 gap-1.5">
                      {activeStages.map((st, idx) => {
                        const Icon = st.icon;
                        const passed = stageIndex > idx || (idx === 3 && isDelivered);
                        const current = stageIndex === idx && !(idx === 3 && isDelivered);
                        return (
                          <div
                            key={st.key}
                            className={`p-2 rounded-xl border text-center space-y-1 ${
                              current
                                ? 'bg-amber-400/15 border-amber-400/60 text-amber-300'
                                : passed
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : 'bg-slate-950/70 border-slate-800 text-slate-500'
                            }`}
                          >
                            <Icon className="w-4 h-4 mx-auto" />
                            <div className="text-[10px] font-bold truncate">{st.label}</div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Separated Delivery Address */}
                    {isDelivery && dInfo && (
                      <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-1 text-xs">
                        <div className="font-bold text-white flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          <span>Bezorgadres</span>
                        </div>
                        <div className="text-slate-200 font-semibold pl-5">{dInfo.name}</div>
                        <div className="text-slate-300 pl-5">{[dInfo.street, dInfo.houseNumber].filter(Boolean).join(' ')}</div>
                        <div className="text-slate-400 pl-5">{[dInfo.postalCode, dInfo.city].filter(Boolean).join(' ')}</div>
                        {dInfo.phone && <div className="text-cyan-300 font-mono pl-5">{dInfo.phone}</div>}
                        {dInfo.note && (
                          <div className="flex items-start gap-1.5 text-amber-200 pl-5 pt-0.5">
                            <MessageSquare className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                            <span>{dInfo.note}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Items list */}
                    <div className="space-y-2 pt-2 border-t border-slate-800">
                      <div className="text-xs font-bold text-slate-300">Producten</div>
                      <div className="space-y-1.5">
                        {activeOrder.items.map((it, idx) => {
                          const notes = parseKitchenNotes(it.itemNote || (it as any).notes);
                          return (
                            <div
                              key={idx}
                              className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex items-start justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-white flex items-center gap-1.5">
                                  <span className="font-mono text-amber-400">{it.qty}x</span>
                                  <span>{it.name}</span>
                                </div>
                                {notes.length > 0 && (
                                  <div className="text-[11px] text-slate-400 mt-0.5">
                                    {notes.join(' · ')}
                                  </div>
                                )}
                              </div>
                              <div className="font-mono font-bold text-slate-300 tabular-nums shrink-0">
                                {euro(it.price * it.qty)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveReceiptOrder(activeOrder)}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs flex items-center justify-center gap-2 border border-slate-700 transition"
                    >
                      <Receipt className="w-4 h-4 text-amber-400" />
                      <span>Kassabon bekijken</span>
                    </button>
                  </div>
                );
              })()}
            </div>
          )}

          {/* TAB 2: Inloggen (or current logged-in account card) */}
          {activeTab === 'login' && (
            isUserLoggedIn ? (
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4 shadow-xl">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs text-emerald-300 font-bold">Succesvol ingelogd</div>
                    <h2 className="text-lg font-black text-white truncate">{currentPosUser?.name}</h2>
                    <p className="text-xs text-slate-400 font-mono">@{currentPosUser?.username}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 pt-2">
                  {isStaffLoggedIn && onReturnToTerminal && (
                    <button
                      type="button"
                      onClick={onReturnToTerminal}
                      className="w-full min-h-[46px] py-2.5 px-4 rounded-2xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 transition"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>Open WerkPin Terminal</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('order')}
                    className="w-full min-h-[46px] py-2.5 px-4 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm flex items-center justify-center gap-2 transition"
                  >
                    <Search className="w-4 h-4" />
                    <span>Bestelling bekijken</span>
                  </button>
                  <button
                    type="button"
                    onClick={logoutPos}
                    className="w-full min-h-[46px] py-2.5 px-4 rounded-2xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-bold text-sm flex items-center justify-center gap-2 transition"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Uitloggen</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl">
                <div className="space-y-1">
                  <h2 className="text-xl font-black text-white leading-tight">
                    Inloggen
                  </h2>
                  <p className="text-xs text-slate-400">
                    Log in met je accountgegevens of scan je NFC pas.
                  </p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="mobile-terminal-user"
                      className="text-xs font-bold text-slate-300 flex items-center gap-1.5"
                    >
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      <span>Gebruikersnaam</span>
                    </label>
                    <input
                      id="mobile-terminal-user"
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        setError('');
                      }}
                      placeholder="Gebruikersnaam..."
                      className="w-full min-h-[44px] bg-slate-950 border border-slate-800 rounded-2xl px-4 py-2 text-sm text-white font-mono focus:outline-none focus:border-cyan-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="mobile-terminal-pass"
                      className="text-xs font-bold text-slate-300 flex items-center gap-1.5"
                    >
                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                      <span>Wachtwoord</span>
                    </label>
                    <input
                      id="mobile-terminal-pass"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setError('');
                      }}
                      placeholder="••••••••"
                      className="w-full min-h-[44px] bg-slate-950 border border-slate-800 rounded-2xl px-4 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                    />
                  </div>

                  {error && (
                    <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-medium flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full min-h-[46px] py-2.5 px-4 rounded-2xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 active:scale-[0.98] text-slate-950 font-black text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-cyan-500/20"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{isSubmitting ? 'Controleren...' : 'Inloggen'}</span>
                  </button>
                </form>

                <div className="flex items-center gap-2.5">
                  <div className="flex-1 h-px bg-slate-800" />
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">of met NFC</span>
                  <div className="flex-1 h-px bg-slate-800" />
                </div>

                <PicoCardLoginPanel mode="pos" compact inlineStrip />
              </div>
            )
          )}
        </div>
      </main>
    </div>
  );
};
