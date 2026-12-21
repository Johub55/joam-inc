import React, { useState, useEffect, useRef } from 'react';
import {
  Tv,
  Rss,
  Play,
  Pause,
  Send,
  AlertTriangle,
  Check,
  Volume2,
  Sliders,
  Plus,
  Trash2,
  Eye,
  ShieldCheck,
  Megaphone,
  Lock,
  LayoutGrid,
  Sparkles,
  RotateCcw,
  Palette,
  Monitor,
  Type
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  getNewsConfig,
  saveNewsConfig,
  getCustomNewsItems,
  saveCustomNewsItems,
  DEFAULT_TV_WIDGETS,
  DEFAULT_TV_PERSONALIZATION,
  NewsTickerConfig,
  NewsItem,
  fetchLiveNosFeed,
  DEFAULT_TV_DEALS,
  REAL_NOS_FALLBACK_HEADLINES,
  TvWidgetKey,
  TvViewMode,
  TvClockStyle,
  TvPersonalizationConfig,
  TvScaleMode,
  TvColorTheme,
  TvBackgroundStyle,
  TvCardDensity,
  TvDealItem,
  TvDealAccent,
  TvDealsDisplayMode,
  TvFontStyle,
  TvCardRadius,
  TvReadyHighlightStyle
} from '../../services/newsService';
import { AudioFX } from '../../services/audio';
import { guardedSpeakOrder } from '../../services/announcementGuard';
import { isOrderInProgress, isOrderReady } from '../../services/orderStatus';

interface WidgetMeta {
  key: TvWidgetKey;
  emoji: string;
  label: string;
  desc: string;
  accentClass: string;
  badgeText: string;
}

const TV_WIDGET_ITEMS: WidgetMeta[] = [
  {
    key: 'prep',
    emoji: '⏳',
    label: 'Wordt Bereid',
    desc: 'Toont wachtrij, keukenbereiding en inpakstatus in alle schermen.',
    accentClass: 'border-amber-500/60 bg-amber-500/10 text-amber-200',
    badgeText: 'Keuken'
  },
  {
    key: 'ready',
    emoji: '🔔',
    label: 'Klaar om Af te Halen',
    desc: 'Ophaalnummers die klaarliggen bij de balie.',
    accentClass: 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200',
    badgeText: 'Balie'
  },
  {
    key: 'menu',
    emoji: '📖',
    label: 'Live Menukaart',
    desc: 'Scrollende digitale menukaart met actuele prijzen en aanbiedingen.',
    accentClass: 'border-blue-500/60 bg-blue-500/10 text-blue-200',
    badgeText: 'Menu'
  },
  {
    key: 'deal',
    emoji: '🔥',
    label: 'Dagdeal Promo Banner',
    desc: 'Promotiebalk bovenin het TV-scherm (zichtbaar in elke weergave).',
    accentClass: 'border-rose-500/60 bg-rose-500/10 text-rose-200',
    badgeText: 'Bovenbalk'
  },
  {
    key: 'waitTime',
    emoji: '⏱️',
    label: 'Geschatte Bereidingstijd',
    desc: 'Berekent live de wachttijd en wachtrij op basis van openstaande orders.',
    accentClass: 'border-cyan-500/60 bg-cyan-500/10 text-cyan-200',
    badgeText: 'Bovenbalk'
  },
  {
    key: 'stats',
    emoji: '📊',
    label: 'Live Balie Statistieken',
    desc: 'Toont live aantallen in bereiding, klaar voor afhaal en vandaag afgehandeld.',
    accentClass: 'border-indigo-500/60 bg-indigo-500/10 text-indigo-200',
    badgeText: 'Bovenbalk'
  },
  {
    key: 'ticker',
    emoji: '💬',
    label: 'NOS Nieuwsbalk',
    desc: 'Onderste lichtkrant met NOS-nieuws, weerbericht en spoedmeldingen.',
    accentClass: 'border-purple-500/60 bg-purple-500/10 text-purple-200',
    badgeText: 'Onderbalk'
  }
];

export const PickupControlScreen: React.FC = () => {
  const { orders, currentPosUser, canAccess, loginPos } = useApp();

  const [newsConfig, setNewsConfig] = useState<NewsTickerConfig>(getNewsConfig());
  const [customItems, setCustomItems] = useState<NewsItem[]>(getCustomNewsItems());
  const [activeTab, setActiveTab] = useState<'ticker' | 'widgets' | 'personalization'>('ticker');

  const [customAlertInput, setCustomAlertInput] = useState<string>(newsConfig.customAlertText);
  const [newHeadlineTitle, setNewHeadlineTitle] = useState<string>('');
  const [newHeadlineCategory, setNewHeadlineCategory] = useState<string>('NOS Binnenland');
  const [liveNosHeadlines, setLiveNosHeadlines] = useState<NewsItem[]>(
    () => REAL_NOS_FALLBACK_HEADLINES[newsConfig.category] || REAL_NOS_FALLBACK_HEADLINES.general
  );
  const [nosIsLive, setNosIsLive] = useState<boolean>(false);

  // New deal draft inputs
  const [newDealEmoji, setNewDealEmoji] = useState<string>('🔥');
  const [newDealTitle, setNewDealTitle] = useState<string>('');
  const [newDealPrice, setNewDealPrice] = useState<string>('');
  const [newDealOldPrice, setNewDealOldPrice] = useState<string>('');
  const [newDealBadge, setNewDealBadge] = useState<string>('ACTIE');
  const [newDealAccent, setNewDealAccent] = useState<TvDealAccent>('amber');

  const [pinInput, setPinInput] = useState<string>('');
  const [pinError, setPinError] = useState<string>('');

  const isAuthorized =
    canAccess('manager') ||
    canAccess('pickup_control') ||
    currentPosUser?.is_admin ||
    currentPosUser?.username.toLowerCase() === 'joas';

  // Sync state when local or remote events fire
  useEffect(() => {
    const handleUpdate = () => {
      const latest = getNewsConfig();
      setNewsConfig(latest);
      setCustomItems(getCustomNewsItems());
    };
    window.addEventListener('wd_news_config_updated', handleUpdate);
    return () => window.removeEventListener('wd_news_config_updated', handleUpdate);
  }, []);

  // Load live NOS RSS headlines for simulator & list
  useEffect(() => {
    let active = true;
    fetchLiveNosFeed(newsConfig.category).then(({ items, isLive }) => {
      if (!active) return;
      setLiveNosHeadlines(items);
      setNosIsLive(isLive);
    });
    return () => {
      active = false;
    };
  }, [newsConfig.category]);

  const persSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (persSaveTimerRef.current) clearTimeout(persSaveTimerRef.current);
    };
  }, []);

  if (!isAuthorized) {
    return (
      <div className="p-6 max-w-md mx-auto bg-slate-900 border-2 border-rose-600/60 rounded-3xl text-center shadow-2xl mt-8">
        <div className="w-16 h-16 bg-rose-600/20 text-rose-500 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-rose-500/40">
          <Lock className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-black text-white uppercase tracking-tight">
          🔒 Manager / Regie Toegang Vereist
        </h2>
        <p className="text-xs text-slate-400 mt-2">
          De TV &amp; Nieuwsbalk Regie Hub is afgeschermd voor bevoegd personeel. Voer je beheerder PIN in.
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await loginPos('Joas', pinInput);
            if (res.success) {
              setPinError('');
              return;
            }
            const res2 = await loginPos('Manager', pinInput);
            if (res2.success) {
              setPinError('');
              return;
            }
            setPinError('Onjuiste beheerder PIN / wachtwoord!');
          }}
          className="mt-5 space-y-3"
        >
          <input
            type="password"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="Voer PIN in..."
            className="w-full px-4 py-3 rounded-2xl bg-slate-950 border border-slate-700 text-white font-mono text-center text-lg focus:border-rose-500 outline-none"
          />
          {pinError && <p className="text-xs text-rose-400 font-bold">{pinError}</p>}
          <button
            type="submit"
            className="w-full py-3 bg-rose-600 hover:bg-rose-500 text-white font-black rounded-2xl shadow-lg transition uppercase text-xs tracking-wider"
          >
            Ontgrendel TV Regie Hub
          </button>
        </form>
      </div>
    );
  }

  const handleUpdateConfig = (updates: Partial<NewsTickerConfig>) => {
    const updated: NewsTickerConfig = {
      ...newsConfig,
      ...updates,
      widgets: updates.widgets
        ? { ...DEFAULT_TV_WIDGETS, ...newsConfig.widgets, ...updates.widgets }
        : { ...DEFAULT_TV_WIDGETS, ...newsConfig.widgets },
      personalization: updates.personalization
        ? { ...DEFAULT_TV_PERSONALIZATION, ...(newsConfig.personalization || {}), ...updates.personalization }
        : { ...DEFAULT_TV_PERSONALIZATION, ...(newsConfig.personalization || {}) },
      lastUpdated: Date.now()
    };
    setNewsConfig(updated);
    saveNewsConfig(updated);
  };

  const currentPersonalization: TvPersonalizationConfig = {
    ...DEFAULT_TV_PERSONALIZATION,
    ...(newsConfig.personalization || {})
  };

  const handleUpdatePersonalization = (patch: Partial<TvPersonalizationConfig>, debounceMs = 0) => {
    const nextPers: TvPersonalizationConfig = { ...currentPersonalization, ...patch };
    const firstActive = (nextPers.dealsList || []).find((d) => d.active) || (nextPers.dealsList || [])[0];
    if (firstActive && patch.dealsList) {
      nextPers.dealTitle = firstActive.title;
      nextPers.dealPrice = firstActive.price;
    }
    const nextConfig: NewsTickerConfig = {
      ...newsConfig,
      personalization: nextPers,
      lastUpdated: Date.now()
    };
    setNewsConfig(nextConfig);
    if (persSaveTimerRef.current) {
      clearTimeout(persSaveTimerRef.current);
      persSaveTimerRef.current = null;
    }
    if (debounceMs > 0) {
      persSaveTimerRef.current = setTimeout(() => {
        saveNewsConfig(nextConfig);
      }, debounceMs);
    } else {
      saveNewsConfig(nextConfig);
    }
  };

  const handleToggleWidget = (key: TvWidgetKey) => {
    const nextWidgets = {
      ...DEFAULT_TV_WIDGETS,
      ...newsConfig.widgets,
      [key]: !newsConfig.widgets[key]
    };
    handleUpdateConfig({ widgets: nextWidgets });
  };

  const handleApplyTvPreset = (
    _label: string,
    patch: {
      tvView: TvViewMode;
      layout: 'split_50' | 'menu_focus' | 'pickup_focus';
      autoRotate: boolean;
      widgets: Record<TvWidgetKey, boolean>;
    }
  ) => {
    handleUpdateConfig(patch);
  };

  const handleAddCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHeadlineTitle.trim()) return;

    const newItem: NewsItem = {
      id: `custom_${Date.now()}`,
      title: newHeadlineTitle.trim(),
      category: newHeadlineCategory,
      pubDate: 'Zojuist',
      source: 'Aangepast Bericht',
      isUrgent: true
    };

    const updated = [newItem, ...customItems];
    setCustomItems(updated);
    saveCustomNewsItems(updated);
    setNewHeadlineTitle('');
  };

  const handleDeleteCustomItem = (id: string) => {
    const updated = customItems.filter((it) => it.id !== id);
    setCustomItems(updated);
    saveCustomNewsItems(updated);
  };

  const handleAddDeal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDealTitle.trim() || !newDealPrice.trim()) return;
    const newDeal: TvDealItem = {
      id: `deal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: newDealTitle.trim(),
      price: newDealPrice.trim(),
      oldPrice: newDealOldPrice.trim(),
      badge: newDealBadge.trim().toUpperCase(),
      emoji: newDealEmoji.trim() || '🔥',
      accent: newDealAccent,
      active: true
    };
    handleUpdatePersonalization({
      dealsList: [...(currentPersonalization.dealsList || DEFAULT_TV_DEALS), newDeal]
    });
    setNewDealTitle('');
    setNewDealPrice('');
    setNewDealOldPrice('');
  };

  const handleUpdateDealItem = (id: string, patch: Partial<TvDealItem>, debounceMs = 0) => {
    const nextDeals = (currentPersonalization.dealsList || []).map((d) =>
      d.id === id ? { ...d, ...patch } : d
    );
    handleUpdatePersonalization({ dealsList: nextDeals }, debounceMs);
  };

  const handleDeleteDealItem = (id: string) => {
    const nextDeals = (currentPersonalization.dealsList || []).filter((d) => d.id !== id);
    handleUpdatePersonalization({ dealsList: nextDeals });
  };

  const fallbackList = liveNosHeadlines.length > 0
    ? liveNosHeadlines
    : (REAL_NOS_FALLBACK_HEADLINES[newsConfig.category] || REAL_NOS_FALLBACK_HEADLINES.general);
  const currentTvHeadlines = [
    ...(newsConfig.isCustomAlertActive
      ? [
          {
            id: 'alert_cur',
            title: newsConfig.customAlertText,
            category: '🚨 SPOEDBERICHT',
            pubDate: 'Zojuist',
            source: 'Aangepast Bericht' as const,
            isUrgent: true
          }
        ]
      : []),
    ...customItems,
    ...fallbackList
  ];

  const readyOrders = orders.filter((o) => isOrderReady(o.status) && o.orderType !== 'delivery');
  const prepOrders = orders.filter((o) => isOrderInProgress(o.status) && o.orderType !== 'delivery');

  const currentTvView: TvViewMode = newsConfig.tvView || 'split';
  const currentClockStyle: TvClockStyle = newsConfig.clockStyle || 'pixel';
  const currentWidgets = { ...DEFAULT_TV_WIDGETS, ...(newsConfig.widgets || {}) };
  const activeWidgetCount = Object.values(currentWidgets).filter(Boolean).length;

  return (
    <div className="flex-1 min-h-0 bg-slate-950 text-slate-100 p-3 sm:p-6 overflow-y-auto custom-scroll space-y-5">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-rose-600/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shadow-lg shadow-rose-950/50">
            <Tv className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-black text-white flex flex-wrap items-center gap-2">
              <span>TV &amp; Nieuws Beheer</span>
              <span className="text-[10px] px-2.5 py-0.5 rounded bg-rose-600/25 text-rose-300 font-bold border border-rose-500/40 uppercase tracking-wider">
                Live TV Regie
              </span>
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Beheer de NOS-nieuwsbalk, spoedmeldingen en alle widgets voor het fullscreen afhaalscherm.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="px-3.5 py-2 rounded-2xl bg-slate-900 border border-slate-800 flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <div className="text-left">
              <span className="text-[10px] text-slate-400 block font-bold uppercase tracking-wider">Beheerder</span>
              <span className="text-xs font-black text-emerald-300">
                {currentPosUser?.name || 'Supervisor'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => guardedSpeakOrder(1099, 'Test Omroep', 'dine_in', { notifyOnBlock: true })}
            className="px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition flex items-center gap-1.5 shadow-lg active:scale-95"
          >
            <Volume2 className="w-4 h-4" />
            <span>Test Omroep op TV</span>
          </button>
        </div>
      </div>

      {/* Tab Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 rounded-2xl p-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('ticker')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black transition flex items-center gap-2 ${
              activeTab === 'ticker'
                ? 'bg-rose-600 text-white shadow-lg shadow-rose-950/40'
                : 'bg-slate-950/60 text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Rss className="w-4 h-4" />
            <span>Nieuwsbalk &amp; Spoedberichten</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('widgets')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black transition flex items-center gap-2 ${
              activeTab === 'widgets'
                ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-950/40'
                : 'bg-slate-950/60 text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>TV Scherm &amp; Widgets</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                activeTab === 'widgets' ? 'bg-slate-950/20 text-slate-950' : 'bg-slate-800 text-amber-400'
              }`}
            >
              {activeWidgetCount}/7
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('personalization')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black transition flex items-center gap-2 ${
              activeTab === 'personalization'
                ? 'bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-950/40'
                : 'bg-slate-950/60 text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Palette className="w-4 h-4" />
            <span>Personalisatie &amp; TV Grootte</span>
          </button>
        </div>

        {/* Live Balie Quick Counter + Quiet Sync Badge */}
        <div className="flex items-center gap-4 px-3 text-xs tabular-nums">
          <div className="hidden sm:flex items-center gap-1 text-[10px] font-bold text-emerald-300/90">
            <Check className="w-3.5 h-3.5" />
            <span>Direct live</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-400" />
            <span className="text-slate-400 font-bold">Bereiden:</span>
            <span className="font-mono font-black text-amber-300">{prepOrders.length}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span className="text-slate-400 font-bold">Klaar:</span>
            <span className="font-mono font-black text-emerald-300">{readyOrders.length}</span>
          </div>
        </div>
      </div>

      {/* TAB 1: NIEUWSBALK & SPOEDBERICHTEN */}
      {activeTab === 'ticker' && (
        <div className="space-y-6">
          {/* Live TV Screen Marquee Preview Box */}
          <div className="p-4 bg-slate-900 border-2 border-rose-600/50 rounded-3xl space-y-3 shadow-2xl relative overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase font-mono tracking-wider text-rose-400">
                  Live TV Simulator (Onderste Nieuwsbalk)
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${nosIsLive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-300'}`}>
                  {nosIsLive ? 'NOS RSS Live' : 'NOS Standaard Feed'}
                </span>
              </div>

              <div className="flex items-center gap-2 text-xs">
                {!currentWidgets.ticker && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px]">
                    Ticker widget staat uit op TV
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px] tabular-nums">
                  Snelheid: {newsConfig.speedSeconds}s loop
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    newsConfig.paused ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
                  }`}
                >
                  {newsConfig.paused ? '⏸️ Gepauzeerd' : '▶️ Actief'}
                </span>
              </div>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5 flex items-center justify-between gap-3 overflow-hidden shadow-inner">
              <div className="flex items-center gap-2 px-3 py-1 bg-[#E3000F] text-white rounded-xl font-black shrink-0 shadow-lg">
                <span className="text-xs font-black tracking-widest font-sans">NOS</span>
                <span className="text-[10px] bg-black/30 px-1.5 py-0.5 rounded text-rose-100 uppercase tracking-wider font-mono">
                  {newsConfig.category}
                </span>
              </div>

              <div className="flex-1 overflow-hidden mx-2 relative h-6 flex items-center">
                {(() => {
                  const totalChars = currentTvHeadlines.map(h => h.title).join(' ').length;
                  const baseSpeed = newsConfig.speedSeconds || 22;
                  const simDuration = Math.max(12, Math.round((Math.max(120, totalChars) / 14) * (baseSpeed / 22)));
                  const renderTrack = (prefix: string) => (
                    <div className="inline-flex items-center gap-6 pr-6 shrink-0">
                      {currentTvHeadlines.map((item, idx) => (
                        <span key={`${prefix}_${idx}`} className="inline-flex items-center gap-2.5 shrink-0 text-xs font-bold">
                          {item.isUrgent ? (
                            <span className="px-2 py-0.5 bg-amber-500 text-slate-950 font-black rounded-md text-[10px]">
                              🚨 SPOED
                            </span>
                          ) : (
                            <span className="text-rose-500 font-black">●</span>
                          )}
                          <span className={item.isUrgent ? 'text-amber-300 font-black' : 'text-slate-100'}>
                            {item.title}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">({item.pubDate})</span>
                        </span>
                      ))}
                    </div>
                  );
                  return (
                    <div
                      className={`whitespace-nowrap inline-flex items-center w-max ${newsConfig.paused ? '' : 'animate-marquee'}`}
                      style={{ animationDuration: `${simDuration}s` }}
                    >
                      {renderTrack('simA')}
                      {renderTrack('simB')}
                    </div>
                  );
                })()}
              </div>

              <div className="text-amber-400 font-mono font-bold text-xs shrink-0 px-2">NOS LIVE</div>
            </div>
          </div>

          {/* 3-Column Control Panels */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Column 1: NOS News Feed & Speed */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-5">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
                <Rss className="w-5 h-5 text-rose-500" />
                <h2 className="text-sm font-black text-white uppercase tracking-wider">
                  1. NOS Nieuws &amp; Snelheid
                </h2>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-300 block">Selecteer NOS Nieuws Categorie:</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'general', label: '🌐 Algemeen', desc: 'NOS Hoofdnieuws' },
                    { id: 'binnenland', label: '🇳🇱 Binnenland', desc: 'Nederland Nieuws' },
                    { id: 'sport', label: '⚽ Sport', desc: 'NOS Sport Live' },
                    { id: 'tech', label: '💡 Tech & Economie', desc: 'Innovatie & Markt' }
                  ].map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleUpdateConfig({ category: cat.id as any })}
                      className={`p-3 rounded-2xl border text-left transition ${
                        newsConfig.category === cat.id
                          ? 'bg-rose-600/20 border-rose-500 text-white shadow-lg shadow-rose-950/30'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <div className="font-bold text-xs">{cat.label}</div>
                      <div className="text-[10px] text-slate-500">{cat.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-800">
                <label className="text-xs font-bold text-slate-300 block">Ticker Loop Snelheid:</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { speed: 12, label: '⚡ Snel (12s)' },
                    { speed: 22, label: '⚖️ Normaal (22s)' },
                    { speed: 35, label: '🐢 Rustig (35s)' }
                  ].map((sp) => (
                    <button
                      key={sp.speed}
                      type="button"
                      onClick={() => handleUpdateConfig({ speedSeconds: sp.speed })}
                      className={`py-2 px-2 rounded-xl text-xs font-bold border transition ${
                        newsConfig.speedSeconds === sp.speed
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => handleUpdateConfig({ paused: !newsConfig.paused })}
                  className={`w-full py-2.5 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition ${
                    newsConfig.paused
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700'
                  }`}
                >
                  {newsConfig.paused ? (
                    <>
                      <Play className="w-4 h-4 fill-current" />
                      <span>Hervat Ticker</span>
                    </>
                  ) : (
                    <>
                      <Pause className="w-4 h-4 fill-current" />
                      <span>Pauzeer Ticker</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Column 2: Emergency Alert & Custom Announcements */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-5">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
                <Megaphone className="w-5 h-5 text-amber-400" />
                <h2 className="text-sm font-black text-white uppercase tracking-wider">
                  2. Spoedbericht &amp; Eetzaal Acties
                </h2>
              </div>

              <div className="p-4 bg-slate-950 border border-slate-800 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                    <span>Spoedbericht op TV:</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleUpdateConfig({ isCustomAlertActive: !newsConfig.isCustomAlertActive })}
                    className={`px-3 py-1 rounded-full text-xs font-black transition ${
                      newsConfig.isCustomAlertActive
                        ? 'bg-rose-600 text-white shadow-lg animate-pulse'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {newsConfig.isCustomAlertActive ? '🔴 AAN' : '⚪ UIT'}
                  </button>
                </div>

                <textarea
                  rows={2}
                  value={customAlertInput}
                  onChange={(e) => setCustomAlertInput(e.target.value)}
                  placeholder="Bijv: ⚠️ Bestelling #1024 ophalen bij Balie 2!"
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-xs text-white placeholder-slate-500 focus:ring-1 focus:ring-amber-400 outline-none"
                />

                <button
                  type="button"
                  onClick={() => handleUpdateConfig({ customAlertText: customAlertInput, isCustomAlertActive: true })}
                  className="w-full py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl transition flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Publiceer Spoedbericht op TV</span>
                </button>
              </div>

              <form onSubmit={handleAddCustomItem} className="space-y-2.5 pt-2 border-t border-slate-800">
                <label className="text-xs font-bold text-slate-300 block">Voeg Aangepast Nieuwsbericht Toe:</label>
                <input
                  type="text"
                  value={newHeadlineTitle}
                  onChange={(e) => setNewHeadlineTitle(e.target.value)}
                  placeholder="Titel nieuwsbericht of actie..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-white placeholder-slate-500 focus:ring-1 focus:ring-rose-500 outline-none"
                />
                <div className="flex gap-2">
                  <select
                    value={newHeadlineCategory}
                    onChange={(e) => setNewHeadlineCategory(e.target.value)}
                    className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 outline-none"
                  >
                    <option value="NOS Binnenland">NOS Binnenland</option>
                    <option value="NOS Sport">NOS Sport</option>
                    <option value="NOS Economie">NOS Economie</option>
                    <option value="WerkPay Actie">WerkPay Actie</option>
                  </select>
                  <button
                    type="submit"
                    className="flex-1 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-1"
                  >
                    <Plus className="w-4 h-4 text-emerald-400" />
                    <span>Toevoegen</span>
                  </button>
                </div>
              </form>
            </div>

            {/* Column 3: Live TV Headline List */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
                <Eye className="w-5 h-5 text-cyan-400" />
                <h2 className="text-sm font-black text-white uppercase tracking-wider">
                  3. Actieve Berichtenlijst op TV
                </h2>
              </div>

              <div className="space-y-2 max-h-[380px] overflow-y-auto custom-scroll pr-1">
                {currentTvHeadlines.map((item, idx) => (
                  <div
                    key={item.id || idx}
                    className={`p-3 rounded-2xl border flex items-center justify-between gap-2 text-xs transition ${
                      item.isUrgent
                        ? 'bg-amber-950/20 border-amber-500/40 text-amber-200'
                        : 'bg-slate-950 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-[9px] px-2 py-0.5 rounded bg-rose-600/30 text-rose-300 font-bold border border-rose-500/30 font-mono">
                          {item.category}
                        </span>
                        <span className="text-[10px] text-slate-500 font-mono">{item.pubDate}</span>
                      </div>
                      <p className="font-bold text-slate-100 truncate">{item.title}</p>
                    </div>

                    {item.id.startsWith('custom_') && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomItem(item.id)}
                        className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-600 hover:text-white text-rose-400 transition"
                        title="Verwijder dit bericht uit de TV-ticker"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TV SCHERM & WIDGETS */}
      {activeTab === 'widgets' && (
        <div className="space-y-6">
          {/* Top Row: Screen Mode, Ratio, Clock Style & Live Layout Schematic */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Left 7 cols: Display Mode + Clock & Ratio */}
            <div className="xl:col-span-7 bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-amber-400" />
                  <h2 className="text-sm font-black text-white uppercase tracking-wider">
                    1. Fullscreen TV Weergave &amp; Stijl
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleApplyTvPreset('Standaard Alles Aan', {
                      tvView: 'split',
                      layout: 'split_50',
                      autoRotate: false,
                      widgets: { ...DEFAULT_TV_WIDGETS }
                    })
                  }
                  className="px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-300 flex items-center gap-1.5 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Standaard</span>
                </button>
              </div>

              {/* Schermweergave Modus */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-300 block">
                  Hoofdmodus Fullscreen Afhaalscherm:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    {
                      id: 'split' as TvViewMode,
                      emoji: '⚡',
                      title: 'Splitscreen',
                      desc: 'Afhaal + Menukaart naast elkaar'
                    },
                    {
                      id: 'menu' as TvViewMode,
                      emoji: '📖',
                      title: 'Menukaart Focus',
                      desc: 'Menu hoofdbeeld + geselecteerde widgets'
                    },
                    {
                      id: 'pickup' as TvViewMode,
                      emoji: '🛍️',
                      title: 'Afhaalbalie Focus',
                      desc: 'Bereiden & Klaar + geselecteerde widgets'
                    }
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => handleUpdateConfig({ tvView: mode.id, autoRotate: false })}
                      className={`p-3.5 rounded-2xl border-2 text-left transition ${
                        currentTvView === mode.id && !newsConfig.autoRotate
                          ? 'bg-amber-500/15 border-amber-400 text-white shadow-lg'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xl mb-1">{mode.emoji}</div>
                      <div className="text-xs font-black text-white">{mode.title}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{mode.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Splitscreen Verhouding & Auto-Wisselen */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-800">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-300 block">
                    Splitscreen Verhouding:
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'split_50', ratio: '50 / 50', label: 'Gelijk' },
                      { id: 'menu_focus', ratio: '30 / 70', label: 'Menu+' },
                      { id: 'pickup_focus', ratio: '70 / 30', label: 'Afhaal+' }
                    ].map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => handleUpdateConfig({ layout: r.id as any })}
                        className={`p-2 rounded-xl border text-center transition ${
                          newsConfig.layout === r.id
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        <span className="block font-mono font-black text-[11px]">{r.ratio}</span>
                        <span className="block text-[10px] opacity-80">{r.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-300 block">Klok &amp; Thema Stijl:</label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'pixel' as TvClockStyle, emoji: '👾', label: 'Pixel' },
                      { id: 'neon' as TvClockStyle, emoji: '⚡', label: 'Neon' },
                      { id: 'classic' as TvClockStyle, emoji: '🏛️', label: 'Klassiek' }
                    ].map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => handleUpdateConfig({ clockStyle: st.id })}
                        className={`p-2 rounded-xl border text-center transition ${
                          currentClockStyle === st.id
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        <span className="block text-sm">{st.emoji}</span>
                        <span className="block text-[10px] font-bold">{st.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Auto Rotate Toggle */}
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-black text-white block">🔄 Automatisch Wisselen (Afhaal ⇄ Menu)</span>
                  <span className="text-[11px] text-slate-400 block">
                    Wisselt elke 15–25 seconden tussen Afhaalbalie Focus en Menukaart Focus met behoud van je widgets.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextRotate = !newsConfig.autoRotate;
                    handleUpdateConfig({
                      autoRotate: nextRotate,
                      tvView: nextRotate && currentTvView === 'split' ? 'pickup' : currentTvView
                    });
                  }}
                  className={`px-4 py-2 rounded-xl text-xs font-black shrink-0 transition ${
                    newsConfig.autoRotate ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {newsConfig.autoRotate ? 'AAN ✓' : 'UIT'}
                </button>
              </div>
            </div>

            {/* Right 5 cols: Live Visual Layout Preview & Presets */}
            <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-3xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-cyan-400" />
                    <h2 className="text-sm font-black text-white uppercase tracking-wider">
                      Live Schermopbouw Voorbeeld
                    </h2>
                  </div>
                  <span className="text-[10px] font-mono font-bold text-emerald-400 uppercase">
                    {currentTvView} · {currentClockStyle}
                  </span>
                </div>

                {/* Schematic Live Mini-TV */}
                <div className="bg-slate-950 border-2 border-slate-800 rounded-2xl p-3 space-y-2">
                  {/* Mock TV Header */}
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2 text-[10px]">
                    <span className="font-black text-white">AFHAALSCHERM</span>
                    <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-emerald-400">
                      12:34:56 ({currentClockStyle})
                    </span>
                  </div>

                  {/* Mock Top Utility Strip */}
                  {(currentWidgets.waitTime || currentWidgets.deal || currentWidgets.stats) && (
                    <div
                      className={`grid gap-1.5 ${
                        Number(currentWidgets.waitTime) + Number(currentWidgets.deal) + Number(currentWidgets.stats) === 1
                          ? 'grid-cols-1'
                          : Number(currentWidgets.waitTime) + Number(currentWidgets.deal) + Number(currentWidgets.stats) === 2
                          ? 'grid-cols-2'
                          : 'grid-cols-3'
                      }`}
                    >
                      {currentWidgets.waitTime && (
                        <div className="px-2 py-1.5 rounded-lg bg-cyan-950/60 border border-cyan-500/40 text-[10px] font-bold text-cyan-200 truncate">
                          ⏱️ Wachttijd
                        </div>
                      )}
                      {currentWidgets.deal && (
                        <div className="px-2 py-1.5 rounded-lg bg-rose-950/60 border border-rose-500/40 text-[10px] font-bold text-rose-200 truncate">
                          🔥 Dagdeal
                        </div>
                      )}
                      {currentWidgets.stats && (
                        <div className="px-2 py-1.5 rounded-lg bg-indigo-950/60 border border-indigo-500/40 text-[10px] font-bold text-indigo-200 truncate">
                          📊 Statistieken
                        </div>
                      )}
                    </div>
                  )}

                  {/* Mock Main Grid */}
                  {(() => {
                    const hasOrders = currentWidgets.prep || currentWidgets.ready;
                    const hasMenu = currentWidgets.menu;
                    if (!hasOrders && !hasMenu) {
                      return (
                        <div className="h-24 rounded-xl border border-dashed border-slate-800 flex items-center justify-center text-[11px] text-slate-500 font-bold">
                          Logo &amp; Ruststand (geen hoofdwidgets)
                        </div>
                      );
                    }
                    const ordersSpan =
                      hasOrders && hasMenu
                        ? currentTvView === 'menu'
                          ? 'col-span-4'
                          : currentTvView === 'pickup'
                          ? 'col-span-8'
                          : newsConfig.layout === 'menu_focus'
                          ? 'col-span-4'
                          : newsConfig.layout === 'pickup_focus'
                          ? 'col-span-8'
                          : 'col-span-5'
                        : 'col-span-12';
                    const menuSpan =
                      hasOrders && hasMenu
                        ? currentTvView === 'menu'
                          ? 'col-span-8'
                          : currentTvView === 'pickup'
                          ? 'col-span-4'
                          : newsConfig.layout === 'menu_focus'
                          ? 'col-span-8'
                          : newsConfig.layout === 'pickup_focus'
                          ? 'col-span-4'
                          : 'col-span-7'
                        : 'col-span-12';

                    return (
                      <div className="grid grid-cols-12 gap-2 h-28">
                        {hasOrders && (
                          <div className={`${ordersSpan} flex flex-col gap-1.5`}>
                            {currentWidgets.prep && (
                              <div className="flex-1 rounded-xl bg-amber-950/40 border border-amber-500/40 p-2 text-[10px] font-black text-amber-300 flex items-center justify-between">
                                <span>⏳ Bereiden</span>
                                <span className="font-mono tabular-nums">{prepOrders.length}</span>
                              </div>
                            )}
                            {currentWidgets.ready && (
                              <div className="flex-1 rounded-xl bg-emerald-950/50 border border-emerald-500/50 p-2 text-[10px] font-black text-emerald-300 flex items-center justify-between">
                                <span>🔔 Klaar</span>
                                <span className="font-mono tabular-nums">{readyOrders.length}</span>
                              </div>
                            )}
                          </div>
                        )}
                        {hasMenu && (
                          <div
                            className={`${menuSpan} rounded-xl bg-blue-950/40 border border-blue-500/40 p-2 text-[10px] font-black text-blue-200 flex flex-col justify-between`}
                          >
                            <span>📖 Live Menukaart</span>
                            <span className="text-[9px] text-blue-300/70 font-normal">
                              {hasOrders
                                ? currentTvView === 'menu'
                                  ? 'Menu hoofdvlak + live afhaal ernaast'
                                  : 'Automatisch scrollende prijzen'
                                : 'Volledige breedte (4 kolommen)'}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Mock Ticker */}
                  {currentWidgets.ticker && (
                    <div className="px-2.5 py-1.5 rounded-lg bg-[#E3000F]/20 border border-rose-500/40 text-[10px] font-bold text-rose-200 flex items-center justify-between">
                      <span>💬 NOS Nieuwsbalk</span>
                      <span className="font-mono uppercase">{newsConfig.category}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Snelle Presets */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <label className="text-xs font-bold text-slate-300 block">Snelle Widget Presets:</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyTvPreset('Menu + Balie Widgets', {
                        tvView: 'menu',
                        layout: 'menu_focus',
                        autoRotate: false,
                        widgets: {
                          prep: true,
                          ready: true,
                          menu: true,
                          deal: true,
                          waitTime: true,
                          stats: false,
                          ticker: true
                        }
                      })
                    }
                    className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-blue-500/40 text-left transition"
                  >
                    <div className="text-xs font-black text-blue-300">📖 Menu + Balie</div>
                    <div className="text-[10px] text-slate-400">Menukaart met afhaal &amp; deal</div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleApplyTvPreset('Alleen Menukaart', {
                        tvView: 'menu',
                        layout: 'menu_focus',
                        autoRotate: false,
                        widgets: {
                          prep: false,
                          ready: false,
                          menu: true,
                          deal: true,
                          waitTime: false,
                          stats: false,
                          ticker: true
                        }
                      })
                    }
                    className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-amber-500/40 text-left transition"
                  >
                    <div className="text-xs font-black text-amber-300">🍔 Alleen Menukaart</div>
                    <div className="text-[10px] text-slate-400">4 kolommen + dagdeal</div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleApplyTvPreset('Express Afhaalbalie', {
                        tvView: 'pickup',
                        layout: 'pickup_focus',
                        autoRotate: false,
                        widgets: {
                          prep: true,
                          ready: true,
                          menu: false,
                          deal: false,
                          waitTime: true,
                          stats: true,
                          ticker: true
                        }
                      })
                    }
                    className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-emerald-500/40 text-left transition"
                  >
                    <div className="text-xs font-black text-emerald-300">🔔 Express Afhaal</div>
                    <div className="text-[10px] text-slate-400">Alleen orders, wachttijd &amp; stats</div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleApplyTvPreset('Volledig Splitscreen', {
                        tvView: 'split',
                        layout: 'split_50',
                        autoRotate: false,
                        widgets: { ...DEFAULT_TV_WIDGETS }
                      })
                    }
                    className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-cyan-500/40 text-left transition"
                  >
                    <div className="text-xs font-black text-cyan-300">⚡ Alles Aan</div>
                    <div className="text-[10px] text-slate-400">Splitscreen met alle 7 widgets</div>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Row: 7 Individual Interactive Widget Cards */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-sm font-black text-white uppercase tracking-wider">
                  2. Widgets In- en Uitschakelen op het Fullscreen Scherm
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Elke widget die je hier aan- of uitzet past het fullscreen afhaalscherm direct aan — ook in Menukaart Focus en Afhaalbalie Focus.
                </p>
              </div>
              <span className="text-xs font-mono font-black text-amber-400 tabular-nums">
                {activeWidgetCount} van 7 actief
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {TV_WIDGET_ITEMS.map((item) => {
                const enabled = Boolean(currentWidgets[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleToggleWidget(item.key)}
                    className={`p-4 rounded-2xl border-2 text-left transition flex flex-col justify-between gap-3 ${
                      enabled
                        ? `${item.accentClass} shadow-md`
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="text-2xl">{item.emoji}</span>
                        <div>
                          <div className="text-xs font-black text-white">{item.label}</div>
                          <span className="text-[10px] font-mono uppercase tracking-wider opacity-75">
                            {item.badgeText}
                          </span>
                        </div>
                      </div>

                      {/* Crisp Tailwind Toggle Track */}
                      <div
                        className={`w-10 h-6 rounded-full transition-colors relative shrink-0 ${
                          enabled ? 'bg-emerald-500' : 'bg-slate-700'
                        }`}
                      >
                        <div
                          className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform ${
                            enabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </div>
                    </div>

                    <p className="text-[11px] leading-snug opacity-85">{item.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PERSONALISATIE & TV GROOTTE */}
      {activeTab === 'personalization' && (
        <div className="space-y-6">
          {/* Live Personalisatie Preview Banner */}
          <div className="bg-slate-900 border-2 border-cyan-500/40 rounded-3xl p-5 space-y-4 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <Monitor className="w-5 h-5 text-cyan-400" />
                <div>
                  <h2 className="text-sm font-black text-white uppercase tracking-wider">
                    Live TV Stijl &amp; Schaal Voorbeeld
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Past direct de lettergroottes, thema&apos;s, banners en kaartweergave aan op elk aangesloten TV-scherm.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  handleUpdateConfig({ personalization: { ...DEFAULT_TV_PERSONALIZATION } })
                }
                className="px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-300 flex items-center gap-1.5 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Personalisatie</span>
              </button>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-black text-white uppercase">
                    {currentPersonalization.customTitle.trim() || 'Werkdonalds / De Koekploeg'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {currentPersonalization.customSubtitle.trim() || 'Standaard subtitel op basis van weergave'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                  <span className="px-2 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-bold">
                    Schaal: {currentPersonalization.tvScale}
                  </span>
                  <span className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold">
                    Thema: {currentPersonalization.colorTheme}
                  </span>
                  <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
                    Font: {currentPersonalization.fontStyle}
                  </span>
                </div>
              </div>
              {currentPersonalization.showWelcomeBanner && currentPersonalization.welcomeBannerText.trim() && (
                <div className="px-3 py-2 rounded-xl bg-cyan-950/50 border border-cyan-500/30 text-xs font-black text-cyan-200 text-center">
                  ✨ {currentPersonalization.welcomeBannerText}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono font-black text-[10px]">
                    {currentPersonalization.dealsDisplayMode.toUpperCase()} · {(currentPersonalization.dealsList || []).filter(d => d.active).length} actief
                  </span>
                  <span className="font-bold text-amber-200 truncate">
                    {(currentPersonalization.dealsList || []).find(d => d.active)?.emoji || '🔥'}{' '}
                    {(currentPersonalization.dealsList || []).find(d => d.active)?.title || currentPersonalization.dealTitle || 'Dagdeal'}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded-lg bg-amber-400 text-slate-950 font-mono font-black shrink-0">
                  {(currentPersonalization.dealsList || []).find(d => d.active)?.price || currentPersonalization.dealPrice || '€8,95'}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Linkerkolom: TV Schaal & Kaartgrootte + Thema & Achtergrond */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-5">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
                <Monitor className="w-5 h-5 text-cyan-400" />
                <h3 className="text-sm font-black text-white uppercase tracking-wider">
                  1. Echte TV Grootte, Leesbaarheid &amp; Thema
                </h3>
              </div>

              {/* TV Schaal */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-300 block">
                  TV Grootte &amp; Schaal (voor grote TV&apos;s op afstand):
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {([
                    {
                      id: 'auto' as TvScaleMode,
                      title: 'Auto (Responsief)',
                      desc: 'Schermvullend op laptop en TV',
                      factor: '1.0×'
                    },
                    {
                      id: 'compact' as TvScaleMode,
                      title: 'Compact / Monitor',
                      desc: 'Meer items op kleiner scherm',
                      factor: '0.88×'
                    },
                    {
                      id: 'tv_large' as TvScaleMode,
                      title: 'Grote TV (43"-55")',
                      desc: 'Extra grote nummers en menu',
                      factor: '1.24×'
                    },
                    {
                      id: 'tv_xl' as TvScaleMode,
                      title: 'Extra Groot (65"+ / Veraf)',
                      desc: 'Maximale leesbaarheid van veraf',
                      factor: '1.48×'
                    }
                  ]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleUpdatePersonalization({ tvScale: opt.id })}
                      className={`p-3 rounded-2xl border-2 text-left transition ${
                        currentPersonalization.tvScale === opt.id
                          ? 'bg-cyan-500/15 border-cyan-400 text-white shadow-lg'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-white">{opt.title}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300">
                          {opt.factor}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 block mt-0.5">{opt.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Kaartnummer Grootte */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <label className="text-xs font-bold text-slate-300 block">
                  Grootte van Klaar-om-af-te-halen Nummers:
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { id: 'balanced' as TvCardDensity, label: 'Gebalanceerd', desc: 'Compacte kaarten' },
                    { id: 'large_numbers' as TvCardDensity, label: 'Grote Nummers', desc: 'Standaard balie' },
                    { id: 'ultra_bold' as TvCardDensity, label: 'Ultra Groot', desc: 'Mega afhaalnummers' }
                  ]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleUpdatePersonalization({ cardDensity: opt.id })}
                      className={`p-2.5 rounded-xl border text-center transition ${
                        currentPersonalization.cardDensity === opt.id
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span className="block text-xs font-black">{opt.label}</span>
                      <span className="block text-[10px] opacity-80">{opt.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Kleurthema */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <label className="text-xs font-bold text-slate-300 block">Kleurthema:</label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { id: 'midnight' as TvColorTheme, label: 'Midnight', swatch: 'bg-sky-500' },
                    { id: 'obsidian' as TvColorTheme, label: 'Obsidian', swatch: 'bg-neutral-300' },
                    { id: 'emerald' as TvColorTheme, label: 'Emerald', swatch: 'bg-emerald-500' },
                    { id: 'amber' as TvColorTheme, label: 'Goud / Amber', swatch: 'bg-amber-400' },
                    { id: 'crimson' as TvColorTheme, label: 'Crimson', swatch: 'bg-rose-500' },
                    { id: 'brand' as TvColorTheme, label: 'Merkstijl', swatch: 'bg-blue-500' }
                  ]).map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => handleUpdatePersonalization({ colorTheme: theme.id })}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 transition ${
                        currentPersonalization.colorTheme === theme.id
                          ? 'bg-amber-500/15 border-amber-400 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full shrink-0 ${theme.swatch}`} />
                      <span className="text-xs font-bold truncate">{theme.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Achtergrondpatroon & Glow */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-300 block">Achtergrondpatroon:</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([
                      { id: 'radial' as TvBackgroundStyle, label: 'Gloed' },
                      { id: 'grid' as TvBackgroundStyle, label: 'Raster' },
                      { id: 'pixel_dots' as TvBackgroundStyle, label: 'Stippels' },
                      { id: 'minimal' as TvBackgroundStyle, label: 'Effen' }
                    ]).map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() => handleUpdatePersonalization({ backgroundStyle: bg.id })}
                        className={`py-2 px-2 rounded-xl border text-xs font-bold transition ${
                          currentPersonalization.backgroundStyle === bg.id
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {bg.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-300 block">Neon Glow Effect:</label>
                  <button
                    type="button"
                    onClick={() => handleUpdatePersonalization({ accentGlow: !currentPersonalization.accentGlow })}
                    className={`w-full py-3.5 px-3 rounded-xl border text-xs font-black transition flex items-center justify-between ${
                      currentPersonalization.accentGlow
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    <span>✨ Lichtgloed op panelen</span>
                    <span>{currentPersonalization.accentGlow ? 'AAN ✓' : 'UIT'}</span>
                  </button>
                </div>
              </div>
              {/* Extra Typografie, Hoekstijl, Klaar-accent & Klokopties */}
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <label className="text-xs font-bold text-slate-300 block">Lettertype &amp; Sfeer:</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {([
                    { id: 'modern' as TvFontStyle, label: 'Modern Strak' },
                    { id: 'pixel' as TvFontStyle, label: 'Arcade / Mono' },
                    { id: 'condensed' as TvFontStyle, label: 'Sport / Compact' },
                    { id: 'editorial' as TvFontStyle, label: 'Bistro Klassiek' }
                  ]).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handleUpdatePersonalization({ fontStyle: f.id })}
                      className={`py-2 px-2 rounded-xl border text-[11px] font-bold transition ${
                        currentPersonalization.fontStyle === f.id
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-400 block">Paneel Hoeken:</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([
                        { id: 'rounded' as TvCardRadius, label: 'Rond' },
                        { id: 'soft' as TvCardRadius, label: 'Zacht' },
                        { id: 'sharp' as TvCardRadius, label: 'Strak' }
                      ]).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => handleUpdatePersonalization({ cardRadius: r.id })}
                          className={`py-1.5 rounded-lg border text-[11px] font-bold transition ${
                            currentPersonalization.cardRadius === r.id
                              ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-400 block">Klaar-kaart Effect:</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([
                        { id: 'glow' as TvReadyHighlightStyle, label: 'Gloed' },
                        { id: 'pulse' as TvReadyHighlightStyle, label: 'Puls' },
                        { id: 'solid' as TvReadyHighlightStyle, label: 'Rustig' }
                      ]).map((ef) => (
                        <button
                          key={ef.id}
                          type="button"
                          onClick={() => handleUpdatePersonalization({ readyHighlightStyle: ef.id })}
                          className={`py-1.5 rounded-lg border text-[11px] font-bold transition ${
                            currentPersonalization.readyHighlightStyle === ef.id
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                              : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {ef.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleUpdatePersonalization({ showClockSeconds: !currentPersonalization.showClockSeconds })}
                    className={`py-2 px-3 rounded-xl border text-[11px] font-bold flex items-center justify-between transition ${
                      currentPersonalization.showClockSeconds
                        ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    <span>Seconden op klok</span>
                    <span>{currentPersonalization.showClockSeconds ? 'AAN' : 'UIT'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdatePersonalization({ showDateOnClock: !currentPersonalization.showDateOnClock })}
                    className={`py-2 px-3 rounded-xl border text-[11px] font-bold flex items-center justify-between transition ${
                      currentPersonalization.showDateOnClock
                        ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    <span>Datum onder klok</span>
                    <span>{currentPersonalization.showDateOnClock ? 'AAN' : 'UIT'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Rechterkolom: Eigen Teksten, Banner, Multi-Deals Balk & Kaartdetails */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-5">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
                <Type className="w-5 h-5 text-amber-400" />
                <h3 className="text-sm font-black text-white uppercase tracking-wider">
                  2. Teksten, Multi-Deals Balk &amp; Kaart Details
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 block">Eigen TV Titel (optioneel):</label>
                  <input
                    type="text"
                    value={currentPersonalization.customTitle}
                    onChange={(e) => handleUpdatePersonalization({ customTitle: e.target.value }, 600)}
                    onBlur={() => handleUpdatePersonalization({})}
                    placeholder="Laat leeg voor merknaam..."
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:border-cyan-400 outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 block">Eigen Ondertitel (optioneel):</label>
                  <input
                    type="text"
                    value={currentPersonalization.customSubtitle}
                    onChange={(e) => handleUpdatePersonalization({ customSubtitle: e.target.value }, 600)}
                    onBlur={() => handleUpdatePersonalization({})}
                    placeholder="Bijv. Vers uit onze keuken!"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:border-cyan-400 outline-none"
                  />
                </div>
              </div>

              {/* Extra voettekst / onderregel */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 block">Extra Balie / Voettekst (optioneel):</label>
                <input
                  type="text"
                  value={currentPersonalization.customFooterNote}
                  onChange={(e) => handleUpdatePersonalization({ customFooterNote: e.target.value }, 600)}
                  onBlur={() => handleUpdatePersonalization({})}
                  placeholder="Bijv. Gratis WiFi: WerkdonaldsGast · Allergenen op aanvraag"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:border-cyan-400 outline-none"
                />
              </div>

              {/* Welkomstbanner */}
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-black text-white block">✨ Bovenste Welkomstbanner op TV</span>
                    <span className="text-[10px] text-slate-400">Brede opvallende strook direct onder de TV-klok</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdatePersonalization({ showWelcomeBanner: !currentPersonalization.showWelcomeBanner })
                    }
                    className={`px-3 py-1.5 rounded-xl text-xs font-black shrink-0 transition ${
                      currentPersonalization.showWelcomeBanner
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {currentPersonalization.showWelcomeBanner ? 'AAN ✓' : 'UIT'}
                  </button>
                </div>
                <input
                  type="text"
                  value={currentPersonalization.welcomeBannerText}
                  onChange={(e) => handleUpdatePersonalization({ welcomeBannerText: e.target.value }, 600)}
                  onBlur={() => handleUpdatePersonalization({})}
                  placeholder="Welkomsttekst voor gasten..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:border-cyan-400 outline-none"
                />
              </div>

              {/* Betere Multi-Deal Balk */}
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-amber-500/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-black text-amber-300 block">🔥 Deals Balk (Meerdere Deals)</span>
                    <span className="text-[10px] text-slate-400">Kies hoe meerdere deals bovenop het TV-scherm lopen</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {([
                      { id: 'carousel' as TvDealsDisplayMode, label: 'Carrousel' },
                      { id: 'ticker' as TvDealsDisplayMode, label: 'Lopende Balk' },
                      { id: 'cards' as TvDealsDisplayMode, label: 'Kaarten' }
                    ]).map((dm) => (
                      <button
                        key={dm.id}
                        type="button"
                        onClick={() => handleUpdatePersonalization({ dealsDisplayMode: dm.id })}
                        className={`px-2 py-1 rounded-lg text-[10px] font-black border transition ${
                          currentPersonalization.dealsDisplayMode === dm.id
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
                        }`}
                      >
                        {dm.label}
                      </button>
                    ))}
                  </div>
                </div>

                {currentPersonalization.dealsDisplayMode === 'carousel' && (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-400 font-bold">Wisseltijd tussen deals:</span>
                    <div className="flex gap-1.5">
                      {[4, 6, 10].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => handleUpdatePersonalization({ dealsRotateSeconds: sec })}
                          className={`px-2 py-0.5 rounded font-mono font-bold border ${
                            currentPersonalization.dealsRotateSeconds === sec
                              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                              : 'bg-slate-900 border-slate-700 text-slate-400'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Bestaande Deals Lijst */}
                <div className="space-y-2 max-h-56 overflow-y-auto custom-scroll pr-1">
                  {(currentPersonalization.dealsList || []).map((deal) => (
                    <div
                      key={deal.id}
                      className={`p-2.5 rounded-xl border space-y-2 ${
                        deal.active ? 'bg-slate-900 border-slate-700' : 'bg-slate-900/40 border-slate-800/70 opacity-65'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={deal.emoji}
                          onChange={(e) => handleUpdateDealItem(deal.id, { emoji: e.target.value }, 500)}
                          className="w-9 text-center px-1 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs"
                          title="Emoji"
                        />
                        <input
                          type="text"
                          value={deal.title}
                          onChange={(e) => handleUpdateDealItem(deal.id, { title: e.target.value }, 500)}
                          placeholder="Deal titel..."
                          className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-bold outline-none focus:border-amber-400"
                        />
                        <button
                          type="button"
                          onClick={() => handleUpdateDealItem(deal.id, { active: !deal.active })}
                          className={`px-2 py-1 rounded-lg text-[10px] font-black shrink-0 ${
                            deal.active ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {deal.active ? 'Aan' : 'Uit'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteDealItem(deal.id)}
                          className="p-1 rounded-lg bg-slate-950 hover:bg-rose-600 text-rose-400 hover:text-white transition shrink-0"
                          title="Verwijder deal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        <input
                          type="text"
                          value={deal.price}
                          onChange={(e) => handleUpdateDealItem(deal.id, { price: e.target.value }, 500)}
                          placeholder="Prijs (€6,50)"
                          className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[11px] font-mono font-bold text-amber-300 outline-none"
                        />
                        <input
                          type="text"
                          value={deal.oldPrice || ''}
                          onChange={(e) => handleUpdateDealItem(deal.id, { oldPrice: e.target.value }, 500)}
                          placeholder="Van-prijs"
                          className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[11px] font-mono text-slate-400 outline-none"
                        />
                        <input
                          type="text"
                          value={deal.badge || ''}
                          onChange={(e) => handleUpdateDealItem(deal.id, { badge: e.target.value.toUpperCase() }, 500)}
                          placeholder="Label (ACTIE)"
                          className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[11px] font-mono text-cyan-300 uppercase outline-none"
                        />
                        <select
                          value={deal.accent}
                          onChange={(e) => handleUpdateDealItem(deal.id, { accent: e.target.value as TvDealAccent })}
                          className="px-1.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-slate-200 outline-none"
                        >
                          <option value="amber">Amber</option>
                          <option value="rose">Rood</option>
                          <option value="emerald">Groen</option>
                          <option value="cyan">Cyaan</option>
                          <option value="purple">Paars</option>
                        </select>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Nieuwe Deal Toevoegen */}
                <form onSubmit={handleAddDeal} className="pt-2 border-t border-slate-800 space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                    + Nieuwe Deal Toevoegen aan Deals Balk
                  </span>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newDealEmoji}
                      onChange={(e) => setNewDealEmoji(e.target.value)}
                      className="w-9 text-center px-1 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
                      placeholder="🔥"
                    />
                    <input
                      type="text"
                      value={newDealTitle}
                      onChange={(e) => setNewDealTitle(e.target.value)}
                      placeholder="Naam nieuwe deal (bijv. 2x Burger Voordeel)"
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white outline-none focus:border-amber-400"
                    />
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    <input
                      type="text"
                      value={newDealPrice}
                      onChange={(e) => setNewDealPrice(e.target.value)}
                      placeholder="€9,95"
                      className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono font-bold text-amber-300 outline-none"
                    />
                    <input
                      type="text"
                      value={newDealOldPrice}
                      onChange={(e) => setNewDealOldPrice(e.target.value)}
                      placeholder="Van €12"
                      className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-400 outline-none"
                    />
                    <input
                      type="text"
                      value={newDealBadge}
                      onChange={(e) => setNewDealBadge(e.target.value)}
                      placeholder="ACTIE"
                      className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-cyan-300 uppercase outline-none"
                    />
                    <select
                      value={newDealAccent}
                      onChange={(e) => setNewDealAccent(e.target.value as TvDealAccent)}
                      className="px-1.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 outline-none"
                    >
                      <option value="amber">Amber</option>
                      <option value="rose">Rood</option>
                      <option value="emerald">Groen</option>
                      <option value="cyan">Cyaan</option>
                      <option value="purple">Paars</option>
                    </select>
                    <button
                      type="submit"
                      className="px-2 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition flex items-center justify-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Voeg toe</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Bestelkaart Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    handleUpdatePersonalization({ showOrderNames: !currentPersonalization.showOrderNames })
                  }
                  className={`p-3.5 rounded-2xl border-2 text-left transition ${
                    currentPersonalization.showOrderNames
                      ? 'bg-emerald-500/15 border-emerald-400 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black">👤 Klantnaam / Tafel</span>
                    <span className="text-[10px] font-mono font-bold">
                      {currentPersonalization.showOrderNames ? 'ZICHTBAAR' : 'VERBORGEN'}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">
                    Toon naam/tafel onder het bestelnummer (#1042)
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleUpdatePersonalization({
                      showItemDetailsOnReady: !currentPersonalization.showItemDetailsOnReady
                    })
                  }
                  className={`p-3.5 rounded-2xl border-2 text-left transition ${
                    currentPersonalization.showItemDetailsOnReady
                      ? 'bg-cyan-500/15 border-cyan-400 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black">🍔 Producten bij Klaar</span>
                    <span className="text-[10px] font-mono font-bold">
                      {currentPersonalization.showItemDetailsOnReady ? 'AAN' : 'UIT'}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">
                    Laat bestelde producten compact zien op Klaar-kaarten
                  </p>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
