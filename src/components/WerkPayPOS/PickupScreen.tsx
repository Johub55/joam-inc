import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { AudioFX, SpeechVoiceOption, TtsEngineMode, AudioDiagnosticStatus } from '../../services/audio';
import { getStatusMeta, isOrderInProgress, isOrderReady, isOrderFinished } from '../../services/orderStatus';
import { fsGetCollection, fsSetDoc } from '../../services/firebase';
import { tvPresetDocId } from '../../services/firestoreSync';
import { showToast } from '../../services/appToast';
import { guardedSpeakOrder } from '../../services/announcementGuard';
import { BrandLogo } from '../BrandLogo';
import { 
  getNewsConfig, 
  saveNewsConfig,
  getEffectiveTvConfig,
  getCustomNewsItems, 
  fetchLiveNosFeed,
  fetchNlWeatherSummary,
  REAL_NOS_FALLBACK_HEADLINES, 
  DEFAULT_TV_WIDGETS,
  DEFAULT_TV_PERSONALIZATION,
  DEFAULT_TV_DEALS,
  NewsTickerConfig, 
  NewsItem,
  TvWidgetKey,
  TvWidgetsConfig,
  TvViewMode,
  TvClockStyle,
  TvPersonalizationConfig,
  TvScaleMode,
  TvColorTheme,
  TvDealItem,
  TvDealAccent
} from '../../services/newsService';
import { 
  Tv, 
  Volume2, 
  Maximize2, 
  Minimize2, 
  Clock, 
  Sparkles, 
  BellRing,
  Settings2,
  CheckCircle2,
  X,
  VolumeX,
  Sliders,
  Play,
  Globe,
  Laptop,
  Megaphone,
  Radio,
  Cpu,
  Link,
  Code2,
  RefreshCw,
  Activity,
  AlertTriangle,
  Check,
  Users,
  Utensils,
  Settings
} from 'lucide-react';

interface AutoScrollingColumnProps {
  children: React.ReactNode;
  className?: string;
}

const AutoScrollingColumn: React.FC<AutoScrollingColumnProps> = ({ children, className }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let animationFrameId: number;
    let floatPos = el.scrollTop;
    let pausedUntil = 0;
    let active = true;

    const pauseOnUser = () => {
      pausedUntil = Date.now() + 3000;
      floatPos = el.scrollTop;
    };

    el.addEventListener('wheel', pauseOnUser, { passive: true });
    el.addEventListener('touchstart', pauseOnUser, { passive: true });
    el.addEventListener('pointerdown', pauseOnUser, { passive: true });

    const scroll = () => {
      if (!active || !el) return;

      const halfHeight = el.scrollHeight / 2;
      if (halfHeight <= el.clientHeight + 2) {
        if (el.scrollTop !== 0) el.scrollTop = 0;
        floatPos = 0;
        animationFrameId = requestAnimationFrame(scroll);
        return;
      }

      if (Date.now() < pausedUntil) {
        floatPos = el.scrollTop;
        animationFrameId = requestAnimationFrame(scroll);
        return;
      }

      floatPos += 0.42;
      if (floatPos >= halfHeight) {
        floatPos -= halfHeight;
      }

      el.scrollTop = Math.floor(floatPos);
      animationFrameId = requestAnimationFrame(scroll);
    };

    const delayTimer = setTimeout(() => {
      if (active) {
        scroll();
      }
    }, 1500);

    return () => {
      active = false;
      clearTimeout(delayTimer);
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      el.removeEventListener('wheel', pauseOnUser);
      el.removeEventListener('touchstart', pauseOnUser);
      el.removeEventListener('pointerdown', pauseOnUser);
    };
  }, []);

  return (
    <div ref={containerRef} className={`${className} overflow-y-auto no-scrollbar`}>
      <div className="flex flex-col space-y-3 pb-3">
        {children}
      </div>
      <div className="flex flex-col space-y-3 pb-3" aria-hidden="true">
        {children}
      </div>
    </div>
  );
};

interface AutoScrollContainerProps {
  children: React.ReactNode;
  className?: string;
}

const AutoScrollContainer: React.FC<AutoScrollContainerProps> = ({ children, className }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let interval: ReturnType<typeof setInterval> | undefined;
    let active = true;
    let direction = 1;
    let floatPos = el.scrollTop;
    let pausedUntil = 0;

    const pauseOnUser = () => {
      pausedUntil = Date.now() + 3500;
      floatPos = el.scrollTop;
    };

    el.addEventListener('wheel', pauseOnUser, { passive: true });
    el.addEventListener('touchstart', pauseOnUser, { passive: true });
    el.addEventListener('pointerdown', pauseOnUser, { passive: true });

    const tick = () => {
      if (!active || !el) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      const max = el.scrollHeight - el.clientHeight;
      if (max <= 2) {
        if (el.scrollTop !== 0) el.scrollTop = 0;
        floatPos = 0;
        return;
      }

      if (Date.now() < pausedUntil) {
        floatPos = el.scrollTop;
        return;
      }

      if (direction === 1) {
        floatPos += 0.65;
        if (floatPos >= max) {
          floatPos = max;
          el.scrollTop = max;
          if (interval) clearInterval(interval);
          timer = setTimeout(() => {
            if (!active) return;
            direction = -1;
            interval = setInterval(tick, 32);
          }, 3000);
          return;
        }
      } else {
        floatPos -= 1.4;
        if (floatPos <= 0) {
          floatPos = 0;
          el.scrollTop = 0;
          if (interval) clearInterval(interval);
          timer = setTimeout(() => {
            if (!active) return;
            direction = 1;
            interval = setInterval(tick, 32);
          }, 3000);
          return;
        }
      }

      el.scrollTop = Math.floor(floatPos);
    };

    timer = setTimeout(() => {
      if (!active) return;
      interval = setInterval(tick, 32);
    }, 2500);

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (interval) clearInterval(interval);
      el.removeEventListener('wheel', pauseOnUser);
      el.removeEventListener('touchstart', pauseOnUser);
      el.removeEventListener('pointerdown', pauseOnUser);
    };
  }, []);

  return (
    <div ref={containerRef} className={`${className} overflow-y-auto no-scrollbar`}>
      {children}
    </div>
  );
};

const getPickupEmbedOptions = (): { startTv: boolean; forceFullTv: boolean; initialView: TvViewMode; hasExplicitViewParam: boolean } => {
  if (typeof window === 'undefined') return { startTv: false, forceFullTv: false, initialView: 'split', hasExplicitViewParam: false };
  try {
    const params = new URLSearchParams(window.location.search);
    const tv = (params.get('tv') || params.get('mode') || '').toLowerCase().trim();
    const embed = (params.get('embed') || params.get('widget') || '').toLowerCase().trim();
    const fullTvParam = (params.get('fulltv') || '').toLowerCase().trim();
    const viewParam = (params.get('tvview') || params.get('tv_view') || '').toLowerCase().trim();
    const forceFullTv = fullTvParam === '1' || fullTvParam === 'true';
    const startTv = tv === '1' || tv === 'true' || tv === 'tv' || embed === 'tv' || forceFullTv;
    const hasExplicitViewParam = viewParam === 'pickup' || viewParam === 'afhaal' || viewParam === 'menu' || viewParam === 'split';
    const initialView: TvViewMode =
      viewParam === 'pickup' || viewParam === 'afhaal'
        ? 'pickup'
        : viewParam === 'menu'
        ? 'menu'
        : 'split';
    return { startTv, forceFullTv, initialView, hasExplicitViewParam };
  } catch {
    return { startTv: false, forceFullTv: false, initialView: 'split', hasExplicitViewParam: false };
  }
};

export const PickupScreen: React.FC = () => {
  const { isEmbedMode, orders, pickupClosed, orderStopActive, orderStopText, orderStopConfig, setTrackedOrderNo, activeBrand, brandProducts, products, customBranding } = useApp();
  const embedOptions = React.useMemo(() => getPickupEmbedOptions(), []);
  const [isTvMode, setIsTvMode] = useState<boolean>(embedOptions.startTv);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (isTvMode) {
        document.body.classList.add('tv-mode-active');
      } else {
        document.body.classList.remove('tv-mode-active');
      }
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.body.classList.remove('tv-mode-active');
      }
    };
  }, [isTvMode]);

  useEffect(() => {
    const handleRemoteTvMode = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (typeof detail?.tvMode === 'boolean') {
        setIsTvMode(detail.tvMode);
      }
    };
    window.addEventListener('wd_remote_tv_mode', handleRemoteTvMode);
    return () => window.removeEventListener('wd_remote_tv_mode', handleRemoteTvMode);
  }, []);
  const [tvDeviceId, setTvDeviceId] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      const params = new URLSearchParams(window.location.search);
      const urlTv = (params.get('tv') || '').trim();
      if (urlTv && urlTv !== '1' && urlTv.toLowerCase() !== 'true' && urlTv.toLowerCase() !== 'tv') {
        localStorage.setItem('wd_tv_device_id', urlTv);
        return urlTv;
      }
      return localStorage.getItem('wd_tv_device_id') || '';
    } catch {
      return '';
    }
  });

  const initialNewsCfg = React.useMemo(() => getEffectiveTvConfig(getNewsConfig(), tvDeviceId), [tvDeviceId]);
  const [tvView, setTvView] = useState<TvViewMode>(() =>
    embedOptions.hasExplicitViewParam ? embedOptions.initialView : (initialNewsCfg.tvView || 'split')
  );
  const [autoRotate, setAutoRotate] = useState<boolean>(() => Boolean(initialNewsCfg.autoRotate));
  const [timeStr, setTimeStr] = useState<string>('');
  const [dateStr, setDateStr] = useState<string>('');
  const [clockStyle, setClockStyle] = useState<TvClockStyle>(() => initialNewsCfg.clockStyle || 'pixel');

  // Active Widgets Toggles (synced with TV Beheer + Setup Modal)
  const [activeWidgets, setActiveWidgets] = useState<TvWidgetsConfig>(() => ({
    ...DEFAULT_TV_WIDGETS,
    ...(initialNewsCfg.widgets || {})
  }));

  const [layoutRatio, setLayoutRatio] = useState<'split_50' | 'menu_focus' | 'pickup_focus'>(() =>
    initialNewsCfg.layout || 'split_50'
  );

  const [nosCategory, setNosCategory] = useState<'general' | 'sport' | 'tech' | 'binnenland'>(
    initialNewsCfg.category || 'general'
  );

  // Sync with NewsConfig (TV Layout/Widgets/View/ClockStyle)
  useEffect(() => {
    const handleSync = () => {
      const cfg = getEffectiveTvConfig(getNewsConfig(), tvDeviceId);
      if (cfg.widgets) setActiveWidgets({ ...DEFAULT_TV_WIDGETS, ...cfg.widgets });
      if (cfg.layout) setLayoutRatio(cfg.layout);
      if (cfg.clockStyle) setClockStyle(cfg.clockStyle);
      if (typeof cfg.autoRotate === 'boolean') setAutoRotate(cfg.autoRotate);
      if (cfg.tvView && !embedOptions.hasExplicitViewParam) setTvView(cfg.tvView);
      setNosCategory(cfg.category);
    };

    handleSync();
    window.addEventListener('wd_news_config_updated', handleSync);
    return () => window.removeEventListener('wd_news_config_updated', handleSync);
  }, [embedOptions.hasExplicitViewParam, tvDeviceId]);
  const [showNewsModal, setShowNewsModal] = useState<boolean>(false);
  const [newsArticles, setNewsArticles] = useState<Array<{ title: string; link: string; pubDate?: string; description?: string }>>([
    { title: 'Kabinet presenteert nieuwe plannen voor verduurzaming van de horeca', link: 'https://nos.nl' },
    { title: 'Zonnige lente-dag op komst met temperaturen tot 20 graden in heel Nederland', link: 'https://nos.nl' },
    { title: 'Nederlandse atleten behalen goud op de Europese kampioenschappen', link: 'https://nos.nl' },
    { title: 'Nieuwe technologische doorbraak in AI en automatisering aangekondigd', link: 'https://nos.nl' }
  ]);
  const [newsConfigState, setNewsConfigState] = useState<NewsTickerConfig>(() => getEffectiveTvConfig(getNewsConfig(), tvDeviceId));
  const [customNewsItems, setCustomNewsItems] = useState<NewsItem[]>(getCustomNewsItems());

  useEffect(() => {
    const handleSync = () => {
      const cfg = getEffectiveTvConfig(getNewsConfig(), tvDeviceId);
      setNewsConfigState(cfg);
      setCustomNewsItems(getCustomNewsItems());
      setNosCategory(cfg.category);
    };

    handleSync();

    window.addEventListener('wd_news_config_updated', handleSync);
    window.addEventListener('storage', handleSync);

    let ch: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        ch = new BroadcastChannel('wd_unified_sync_channel');
        ch.onmessage = (msg) => {
          if (msg.data?.type === 'SYNC_NEWS_CONFIG') {
            handleSync();
          }
        };
      }
    } catch {}

    return () => {
      window.removeEventListener('wd_news_config_updated', handleSync);
      window.removeEventListener('storage', handleSync);
      if (ch) ch.close();
    };
  }, [tvDeviceId]);

  const [nosIsLive, setNosIsLive] = useState<boolean>(false);
  const [weatherLabel, setWeatherLabel] = useState<string>('🌤️ WEERBERICHT NL: 18°C · Licht bewolkt & droog · Wind 3 Bft');
  const [dealSlideIndex, setDealSlideIndex] = useState<number>(0);

  const [nosHeadlines, setNosHeadlines] = useState<string[]>([
    "🌤️ WEERBERICHT NL: 18°C · Licht bewolkt & droog · Wind 3 Bft",
    'Kabinet presenteert verduurzamingspakket voor Nederlandse horeca & MKB',
    'Consumentenvertrouwen stijgt verder door stabilisering van koopkracht',
    'Nederlandse atleten behalen goud en zilver op de Europese kampioenschappen'
  ]);

  useEffect(() => {
    let isMounted = true;

    const loadLiveFeedAndWeather = async () => {
      const [nosRes, weatherStr] = await Promise.all([
        fetchLiveNosFeed(nosCategory),
        fetchNlWeatherSummary()
      ]);
      if (!isMounted) return;

      setNosIsLive(nosRes.isLive);
      setWeatherLabel(weatherStr);

      const customAlertList = newsConfigState.isCustomAlertActive && newsConfigState.customAlertText.trim()
        ? [`🚨 ${newsConfigState.customAlertText.trim()}`]
        : [];
      const customHeadlineList = customNewsItems.map(it => `📣 [${it.category}] ${it.title}`);
      const feedTitles = nosRes.items.map(f => `${f.title} (${f.pubDate})`);

      setNewsArticles(nosRes.items.map(item => ({
        title: item.title,
        link: item.link || 'https://nos.nl',
        pubDate: item.pubDate,
        description: item.description
      })));
      setNosHeadlines([...customAlertList, ...customHeadlineList, weatherStr, ...feedTitles]);
    };

    loadLiveFeedAndWeather();
    const interval = setInterval(loadLiveFeedAndWeather, 120000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [nosCategory, newsConfigState.isCustomAlertActive, newsConfigState.customAlertText, customNewsItems]);

  const [presetNameInput, setPresetNameInput] = useState<string>('');
  const [savedPresets, setSavedPresets] = useState<Array<{
    id: string;
    name: string;
    clockStyle: any;
    tvView: any;
    autoRotate: boolean;
    widgets: any;
    layoutRatio?: any;
    personalization?: Partial<TvPersonalizationConfig>;
  }>>([
    {
      id: 'arcade_pixel',
      name: '👾 Arcade Pixel TV',
      clockStyle: 'pixel',
      tvView: 'split',
      autoRotate: false,
      layoutRatio: 'split_50',
      widgets: { prep: true, ready: true, menu: true, ticker: true, deal: true, waitTime: true, stats: true }
    },
    {
      id: 'cyber_neon',
      name: '⚡ Cyberpunk Fastfood',
      clockStyle: 'neon',
      tvView: 'split',
      autoRotate: true,
      layoutRatio: 'menu_focus',
      widgets: { prep: true, ready: true, menu: true, ticker: true, deal: true, waitTime: true, stats: false }
    },
    {
      id: 'express_pickup',
      name: '📢 Express Afhaalbalie',
      clockStyle: 'pixel',
      tvView: 'pickup',
      autoRotate: false,
      layoutRatio: 'pickup_focus',
      widgets: { prep: true, ready: true, menu: false, ticker: true, deal: false, waitTime: true, stats: true }
    },
    {
      id: 'menu_stand',
      name: '🍔 Digital Menukaart Stand',
      clockStyle: 'classic',
      tvView: 'menu',
      autoRotate: false,
      layoutRatio: 'split_50',
      widgets: { prep: false, ready: false, menu: true, ticker: true, deal: true, waitTime: false, stats: false }
    }
  ]);
  const [showTvSetupModal, setShowTvSetupModal] = useState<boolean>(false);
  const [showVoiceSettings, setShowVoiceSettings] = useState<boolean>(false);
  const [availableVoices, setAvailableVoices] = useState<SpeechVoiceOption[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>(
    typeof window !== 'undefined' ? localStorage.getItem('wd_tts_voice') || '' : ''
  );
  const [ttsMode, setTtsMode] = useState<TtsEngineMode>(() => {
    return (typeof window !== 'undefined' ? localStorage.getItem('wd_tts_mode') || 'auto' : 'auto') as TtsEngineMode;
  });
  const [customTtsUrl, setCustomTtsUrl] = useState<string>(() => {
    return typeof window !== 'undefined' ? localStorage.getItem('wd_custom_tts_url') || '' : '';
  });
  const [customTemplate, setCustomTemplate] = useState<string>(() => {
    return typeof window !== 'undefined' ? localStorage.getItem('wd_tts_custom_template') || 'Bestelling {orderNo} voor {target} is gereed om af te halen!' : 'Bestelling {orderNo} voor {target} is gereed om af te halen!';
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(AudioFX.isEnabled);
  const [isAudioUnlocked, setIsAudioUnlocked] = useState<boolean>(() => AudioFX.getIsUnlocked());
  const [activeAnnouncement, setActiveAnnouncement] = useState<{ orderNo: number | string; text: string; id: number } | null>(null);
  const [diagnostics, setDiagnostics] = useState<AudioDiagnosticStatus>(() => AudioFX.getDiagnostics());

  const isKoekploeg = activeBrand === 'koekploeg';
  const hasCustomBrand = Boolean(customBranding.useCustomBranding || customBranding.realRestaurantMode);
  const brandTitle = hasCustomBrand ? customBranding.storeName : (isKoekploeg ? 'De Koekploeg' : 'Werkdonalds');
  const brandEmoji = hasCustomBrand ? customBranding.logoEmoji : (isKoekploeg ? '🧇' : '🍔');
  const brandTagline = hasCustomBrand ? customBranding.tagline : (isKoekploeg ? 'Vers Bereid • Snelle Service' : 'Vers Bereid • Snelle Kassa & Keuken');
  const brandGradient = hasCustomBrand ? customBranding.headerGradient : (isKoekploeg ? 'from-amber-600 to-amber-400' : 'from-blue-700 to-blue-500');

  const pers: TvPersonalizationConfig = {
    ...DEFAULT_TV_PERSONALIZATION,
    ...(newsConfigState.personalization || {}),
  };

  const activeDeals: TvDealItem[] = useMemo(() => {
    const list = Array.isArray(pers.dealsList) && pers.dealsList.length > 0 ? pers.dealsList : DEFAULT_TV_DEALS;
    const filtered = list.filter(d => d && d.active);
    return filtered.length > 0 ? filtered : [list[0] || DEFAULT_TV_DEALS[0]];
  }, [pers.dealsList]);

  useEffect(() => {
    setDealSlideIndex(prev => (activeDeals.length > 0 ? prev % activeDeals.length : 0));
  }, [activeDeals.length]);

  useEffect(() => {
    if (activeDeals.length <= 1 || pers.dealsDisplayMode !== 'carousel') return;
    const ms = Math.max(3, Math.min(30, pers.dealsRotateSeconds || 6)) * 1000;
    const timer = setInterval(() => {
      setDealSlideIndex(prev => (prev + 1) % activeDeals.length);
    }, ms);
    return () => clearInterval(timer);
  }, [activeDeals.length, pers.dealsDisplayMode, pers.dealsRotateSeconds]);

  // Real-time clock for fastfood TV screen
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeStr(
        now.toLocaleTimeString(
          'nl-NL',
          pers.showClockSeconds
            ? { hour: '2-digit', minute: '2-digit', second: '2-digit' }
            : { hour: '2-digit', minute: '2-digit' }
        )
      );
      setDateStr(now.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, [pers.showClockSeconds]);

  // Fetch custom presets from Firebase Firestore on mount
  useEffect(() => {
    const fetchFirestorePresets = async () => {
      try {
        const data = await fsGetCollection('tv_presets');
        if (data && data.length > 0) {
          const formatted = data.map((row: any) => ({
            id: row.id,
            name: row.name,
            clockStyle: row.clock_style || 'pixel',
            tvView: row.view_mode || 'split',
            autoRotate: Boolean(row.auto_rotate),
            widgets: typeof row.widgets === 'string' ? JSON.parse(row.widgets) : row.widgets || { prep: true, ready: true, menu: true, ticker: true },
            personalization: row.personalization && typeof row.personalization === 'object' ? row.personalization : undefined,
          }));
          setSavedPresets(prev => {
            const existingIds = new Set(prev.map(p => p.id));
            const newOnes = formatted.filter((f: any) => !existingIds.has(f.id));
            return [...prev, ...newOnes];
          });
        }
      } catch {
        // Graceful fallback
      }
    };
    fetchFirestorePresets();
  }, []);

  // Automatic rotation timer: ONLY cycles between 'pickup' (Afhaallijst) and 'menu' (Menukaart) if enabled AND NOT in split mode!
  useEffect(() => {
    if (!isTvMode || !autoRotate) return;
    if (tvView === 'split') return; // Do NOT override split mode!

    // Toggle between pickup (15s) and menu (25s)
    const delay = tvView === 'pickup' ? 15000 : 25000;

    const timer = setTimeout(() => {
      setTvView((current) => (current === 'pickup' ? 'menu' : 'pickup'));
    }, delay);

    return () => clearTimeout(timer);
  }, [isTvMode, autoRotate, tvView]);

  // Subscribe to live audio diagnostics
  useEffect(() => {
    const unsub = AudioFX.subscribeDiagnostics((diag) => {
      setDiagnostics(diag);
      if (diag.isUnlocked) {
        setIsAudioUnlocked(true);
      }
    });
    return unsub;
  }, []);

  // Listen for live spoken announcements to show on-screen visual banner
  useEffect(() => {
    const unsub = AudioFX.subscribeAnnouncement((announcement) => {
      setActiveAnnouncement(announcement);
      setIsAudioUnlocked(true);
      if (announcement) {
        const timer = setTimeout(() => {
          setActiveAnnouncement(prev => prev?.id === announcement.id ? null : prev);
        }, 9000);
        return () => clearTimeout(timer);
      }
    });
    return unsub;
  }, []);

  // Synchroniseer afsluiten van volledig scherm (Esc / F11) met React-state van de TV-modus
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isCurrentlyFullscreen = !!document.fullscreenElement;
      if (!isCurrentlyFullscreen && isTvMode) {
        setIsTvMode(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTvMode) {
        if (e.key === 'Escape') {
          setIsTvMode(false);
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
        }
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isTvMode]);

  // Load available speech synthesis voices (with Linux reload detection)
  useEffect(() => {
    const refreshVoices = () => {
      const v = AudioFX.getAvailableVoices();
      setAvailableVoices(v);
    };

    refreshVoices();
    const t = setTimeout(refreshVoices, 500);
    const t2 = setTimeout(refreshVoices, 1500);

    return () => {
      clearTimeout(t);
      clearTimeout(t2);
    };
  }, [showVoiceSettings]);

  // CRITICAL REQUIREMENT:
  // Filter out all delivery orders!
  const {
    waitingOrders,
    preparingOrders,
    packingOrders,
    prepOrders,
    readyOrders,
    completedOrdersCount
  } = useMemo(() => {
    const pickup = orders.filter(
      o => o.orderType !== 'delivery' && !o.identifier?.toLowerCase().includes('bezorg')
    );
    return {
      waitingOrders: pickup.filter(o => o.status === 'new' || o.status === 'wachten').slice(0, 15),
      preparingOrders: pickup
        .filter(o => o.status !== 'new' && o.status !== 'wachten' && isOrderInProgress(o.status) && o.status !== 'inpakken')
        .slice(0, 15),
      packingOrders: pickup.filter(o => o.status === 'inpakken').slice(0, 15),
      prepOrders: pickup.filter(o => isOrderInProgress(o.status)).slice(0, 30),
      readyOrders: pickup.filter(o => isOrderReady(o.status)).slice(0, 30),
      completedOrdersCount: pickup.filter(o => isOrderFinished(o.status) && o.status !== 'cancelled' && o.status !== 'geannuleerd').length
    };
  }, [orders]);

  const handleToggleTvMode = () => {
    setShowTvSetupModal(true);
  };

  const syncTvConfigUpdate = (updates: Partial<NewsTickerConfig>) => {
    const current = getNewsConfig();
    const nextConfig: NewsTickerConfig = {
      ...current,
      ...updates,
      widgets: updates.widgets ? { ...current.widgets, ...updates.widgets } : current.widgets,
      personalization: updates.personalization
        ? { ...DEFAULT_TV_PERSONALIZATION, ...(current.personalization || {}), ...updates.personalization }
        : current.personalization,
      lastUpdated: Date.now()
    };
    setNewsConfigState(nextConfig);
    saveNewsConfig(nextConfig);
  };

  const handleUpdatePersonalization = (patch: Partial<TvPersonalizationConfig>) => {
    syncTvConfigUpdate({
      personalization: {
        ...pers,
        ...patch,
      },
    });
  };

  const handleSelectClockStyle = (style: TvClockStyle) => {
    setClockStyle(style);
    syncTvConfigUpdate({ clockStyle: style });
  };

  const handleApplyPreset = (preset: {
    id: string;
    name: string;
    clockStyle: TvClockStyle;
    tvView: TvViewMode;
    autoRotate: boolean;
    layoutRatio?: 'split_50' | 'menu_focus' | 'pickup_focus';
    widgets: TvWidgetsConfig;
    personalization?: Partial<TvPersonalizationConfig>;
  }) => {
    const nextWidgets: TvWidgetsConfig = {
      ...DEFAULT_TV_WIDGETS,
      ...preset.widgets
    };
    const nextLayout = preset.layoutRatio || layoutRatio;
    setClockStyle(preset.clockStyle);
    setTvView(preset.tvView);
    setAutoRotate(preset.autoRotate);
    setActiveWidgets(nextWidgets);
    setLayoutRatio(nextLayout);
    syncTvConfigUpdate({
      clockStyle: preset.clockStyle,
      tvView: preset.tvView,
      autoRotate: preset.autoRotate,
      layout: nextLayout,
      widgets: nextWidgets,
      ...(preset.personalization
        ? { personalization: { ...DEFAULT_TV_PERSONALIZATION, ...preset.personalization } }
        : {})
    });
  };

  const handleToggleWidget = (key: TvWidgetKey) => {
    setActiveWidgets(prev => {
      const next = { ...prev, [key]: !prev[key] };
      syncTvConfigUpdate({ widgets: next });
      return next;
    });
  };

  const handleSaveCustomPresetToFirestore = async () => {
    const name = presetNameInput.trim() || `Mijn Custom ${clockStyle.toUpperCase()} TV`;
    const newPreset = {
      id: `custom_${Date.now()}`,
      name,
      clockStyle,
      tvView,
      autoRotate,
      widgets: activeWidgets,
      personalization: pers
    };

    setSavedPresets(prev => [newPreset, ...prev]);
    setPresetNameInput('');

    if (typeof window !== 'undefined') {
      localStorage.setItem(`wd_preset_${newPreset.id}`, JSON.stringify(newPreset));
    }

    try {
      await fsSetDoc('tv_presets', tvPresetDocId(newPreset.id), {
        id: newPreset.id.slice(0, 128),
        name: newPreset.name.slice(0, 120),
        clock_style: String(newPreset.clockStyle).slice(0, 32),
        view_mode: String(newPreset.tvView).slice(0, 32),
        auto_rotate: Boolean(newPreset.autoRotate),
        widgets: newPreset.widgets,
        personalization: pers,
        updated_at: new Date().toISOString()
      });
    } catch {
      // Graceful fallback
    }

    showToast(`🚀 TV Preset "${newPreset.name}" opgeslagen! Synchroon met Firebase Cloud & lokaal.`, 'success');
  };

  const handleSelectVoice = (uri: string) => {
    setSelectedVoiceURI(uri);
    if (typeof window !== 'undefined') {
      if (uri) {
        localStorage.setItem('wd_tts_voice', uri);
      } else {
        localStorage.removeItem('wd_tts_voice');
      }
    }
  };

  const handleSelectTtsMode = (mode: TtsEngineMode) => {
    setTtsMode(mode);
    if (typeof window !== 'undefined') {
      localStorage.setItem('wd_tts_mode', mode);
    }
  };

  const handleSaveCustomUrl = (url: string) => {
    setCustomTtsUrl(url);
    if (typeof window !== 'undefined') {
      localStorage.setItem('wd_custom_tts_url', url);
    }
  };

  const handleSaveCustomTemplate = (template: string) => {
    setCustomTemplate(template);
    if (typeof window !== 'undefined') {
      localStorage.setItem('wd_tts_custom_template', template);
    }
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    AudioFX.setEnabled(next);
    if (next) {
      AudioFX.unlock();
      setIsAudioUnlocked(true);
    }
  };

  const handleUnlockAndTest = (orderNum: number = 1002, targetName: string = 'Tafel 4') => {
    AudioFX.unlock();
    setIsAudioUnlocked(true);
    guardedSpeakOrder(orderNum, targetName, 'dine_in', { notifyOnBlock: true });
  };

  // =========================================================================
  // MINIMALIST WIDGET / EMBED VIEW (ALLEEN WORDT BEREID + GEREED OM AF TE HALEN)
  // =========================================================================
  if (isEmbedMode && !embedOptions.forceFullTv) {
    if (orderStopActive || pickupClosed) {
      return (
        <div
          id="werkdonalds-widget-closed-root"
          className="h-screen w-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center select-none overflow-hidden"
        >
          <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-2xl mb-3">
            {orderStopActive ? (orderStopConfig?.icon || '⚠️') : '🔴'}
          </div>
          <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight">
            {orderStopActive ? (orderStopConfig?.title || 'Tijdelijke bestelstop') : 'Afhaalbalie gesloten'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1.5 max-w-md">
            {orderStopActive
              ? (orderStopText || 'We bereiden eerst de lopende bestellingen.')
              : `De afhaalbalie van ${brandTitle} is momenteel gesloten.`}
          </p>
        </div>
      );
    }

    return (
      <div
        id="werkdonalds-widget-root"
        onClick={() => {
          if (!isAudioUnlocked) {
            AudioFX.unlock();
            setIsAudioUnlocked(true);
          }
        }}
        className="h-screen w-screen bg-slate-950 text-white p-3 sm:p-4 select-none overflow-hidden"
      >
        <div className="h-full grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 overflow-hidden">
          {/* KOLOM 1: WORDT BEREID (INCL. ALLE ITEMS) */}
          <section className="flex flex-col bg-slate-900/90 border-2 border-amber-500/40 rounded-2xl p-3.5 sm:p-4 overflow-hidden">
            <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5">
                <Clock className="w-5 h-5 text-amber-400 shrink-0" />
                <h2 className="text-lg sm:text-xl font-black text-amber-400 uppercase tracking-tight">
                  Wordt bereid
                </h2>
              </div>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono font-black border border-amber-500/40">
                {prepOrders.length}
              </span>
            </div>

            <AutoScrollContainer className="flex-1 pr-0.5">
              {prepOrders.length === 0 ? (
                <div className="h-full flex items-center justify-center text-slate-500 font-bold text-sm">
                  Geen bestellingen in bereiding
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {prepOrders.map(o => {
                    const meta = getStatusMeta(o.status);
                    const displayName = o.identifier || (o.orderType === 'dine_in' ? 'Tafel' : 'Afhaal');
                    const items = Array.isArray(o.items) ? o.items : [];

                    return (
                      <div
                        key={o.no}
                        className="p-3 rounded-xl bg-slate-950 border border-amber-500/30 flex flex-col justify-between gap-2 shadow"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono font-black text-xl text-amber-300 tracking-tight shrink-0">
                                #{o.no}
                              </span>
                              <span className="text-xs font-bold text-slate-200 truncate" title={displayName}>
                                {displayName}
                              </span>
                            </div>
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border shrink-0 ${meta.badgeBg} ${meta.badgeBorder} ${meta.badgeText}`}>
                              {meta.shortLabel}
                            </span>
                          </div>

                          {items.length > 0 && (
                            <ul className="mt-2 pt-2 border-t border-slate-800/80 space-y-1">
                              {items.map((item, idx) => (
                                <li key={`${o.no}_${idx}`} className="text-xs leading-snug">
                                  <div className="flex items-start justify-between gap-1.5 text-slate-100 font-semibold">
                                    <span className="truncate">
                                      <span className="font-mono font-black text-amber-300">{item.qty}×</span>{' '}
                                      {item.name}
                                    </span>
                                  </div>
                                  {item.itemNote && (
                                    <p className="text-[11px] text-amber-200/80 pl-4 leading-tight">
                                      + {item.itemNote}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}

                          {o.notes && (
                            <p className="mt-1.5 text-[11px] text-slate-300 bg-slate-900/90 border border-slate-800 rounded-lg px-2 py-1">
                              {o.notes}
                            </p>
                          )}
                        </div>

                        <div className="pt-1.5 border-t border-slate-900 flex items-center justify-between text-[10px] text-slate-400 font-mono">
                          <span>{o.orderType === 'dine_in' ? '🍽️ Aan tafel' : '🛍️ Afhalen'}</span>
                          <span>{o.time}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </AutoScrollContainer>
          </section>

          {/* KOLOM 2: GEREED OM AF TE HALEN */}
          <section className="flex flex-col bg-slate-900 border-2 border-emerald-500/70 rounded-2xl p-3.5 sm:p-4 overflow-hidden">
            <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5">
                <BellRing className="w-5 h-5 text-emerald-400 shrink-0" />
                <h2 className="text-lg sm:text-xl font-black text-emerald-400 uppercase tracking-tight">
                  Gereed om af te halen
                </h2>
              </div>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono font-black border border-emerald-500/40">
                {readyOrders.length}
              </span>
            </div>

            <AutoScrollContainer className="flex-1 pr-0.5">
              {readyOrders.length === 0 ? (
                <div className="h-full flex items-center justify-center text-slate-500 font-bold text-sm">
                  Geen bestellingen gereed
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {readyOrders.map(o => {
                    const displayName = o.identifier || (o.orderType === 'dine_in' ? 'Tafel' : 'Afhaal');
                    return (
                      <div
                        key={o.no}
                        className="p-3.5 rounded-xl bg-gradient-to-br from-emerald-950/90 to-slate-950 border-2 border-emerald-400/80 flex flex-col justify-between gap-2 shadow-lg"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-black text-3xl text-emerald-300 tracking-tight">
                              #{o.no}
                            </span>
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                          </div>
                          <div className="mt-1 font-black text-sm text-white truncate" title={displayName}>
                            voor <span className="text-emerald-300">{displayName}</span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-emerald-500/30 flex items-center justify-between text-[11px] font-bold text-emerald-300">
                          <span className="flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Gereed om af te halen</span>
                          </span>
                          <span className="font-mono text-emerald-400/80">{o.time}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </AutoScrollContainer>
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // DEDICATED FULLSCREEN FASTFOOD TV MODE BOARD
  // =========================================================================
  if (isTvMode) {
    const isStopOrClosed = orderStopActive || pickupClosed;

    const tvScaleMultiplier =
      pers.tvScale === 'compact'
        ? 0.88
        : pers.tvScale === 'tv_large'
        ? 1.24
        : pers.tvScale === 'tv_xl'
        ? 1.48
        : 1;

    const themePaletteMap: Record<
      TvColorTheme,
      {
        rootBg: string;
        headerBorder: string;
        panelBg: string;
        panelBorder: string;
        accentText: string;
        badgeBg: string;
        glowShadow: string;
        readyCard: string;
        prepCard: string;
        dealBox: string;
        tickerHover: string;
        radialColor: string;
      }
    > = {
      midnight: {
        rootBg: 'bg-slate-950',
        headerBorder: 'border-slate-800/80',
        panelBg: 'bg-slate-900/90',
        panelBorder: 'border-slate-800',
        accentText: 'text-cyan-300',
        badgeBg: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
        glowShadow: 'shadow-[0_0_32px_rgba(34,211,238,0.18)]',
        readyCard: 'from-emerald-950 to-slate-950 border-emerald-400/70',
        prepCard: 'bg-slate-950 border-amber-500/40',
        dealBox: 'from-amber-500/20 to-orange-500/20 border-amber-500/50 text-amber-200',
        tickerHover: 'hover:border-rose-600/80',
        radialColor: 'rgba(56,189,248,0.14)',
      },
      obsidian: {
        rootBg: 'bg-neutral-950',
        headerBorder: 'border-neutral-800',
        panelBg: 'bg-neutral-900/95',
        panelBorder: 'border-neutral-700/80',
        accentText: 'text-white',
        badgeBg: 'bg-white/15 text-white border-white/30',
        glowShadow: 'shadow-[0_0_32px_rgba(255,255,255,0.12)]',
        readyCard: 'from-emerald-950/90 to-neutral-950 border-emerald-400',
        prepCard: 'bg-neutral-950 border-neutral-700',
        dealBox: 'from-neutral-800 to-neutral-900 border-white/30 text-white',
        tickerHover: 'hover:border-white/50',
        radialColor: 'rgba(255,255,255,0.08)',
      },
      emerald: {
        rootBg: 'bg-emerald-950',
        headerBorder: 'border-emerald-800/70',
        panelBg: 'bg-slate-950/85',
        panelBorder: 'border-emerald-600/45',
        accentText: 'text-emerald-300',
        badgeBg: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50',
        glowShadow: 'shadow-[0_0_36px_rgba(16,185,129,0.28)]',
        readyCard: 'from-emerald-900 to-slate-950 border-emerald-300',
        prepCard: 'bg-slate-950/90 border-emerald-500/40',
        dealBox: 'from-emerald-600/25 to-teal-600/25 border-emerald-400/60 text-emerald-200',
        tickerHover: 'hover:border-emerald-400',
        radialColor: 'rgba(16,185,129,0.18)',
      },
      amber: {
        rootBg: 'bg-stone-950',
        headerBorder: 'border-amber-800/60',
        panelBg: 'bg-stone-900/90',
        panelBorder: 'border-amber-500/40',
        accentText: 'text-amber-300',
        badgeBg: 'bg-amber-500/25 text-amber-200 border-amber-400/50',
        glowShadow: 'shadow-[0_0_36px_rgba(245,158,11,0.25)]',
        readyCard: 'from-emerald-950 to-stone-950 border-emerald-400',
        prepCard: 'bg-stone-950 border-amber-500/45',
        dealBox: 'from-amber-500/30 to-yellow-500/20 border-amber-400 text-amber-200',
        tickerHover: 'hover:border-amber-400',
        radialColor: 'rgba(245,158,11,0.16)',
      },
      crimson: {
        rootBg: 'bg-slate-950',
        headerBorder: 'border-rose-900/70',
        panelBg: 'bg-slate-900/90',
        panelBorder: 'border-rose-500/40',
        accentText: 'text-rose-300',
        badgeBg: 'bg-rose-500/25 text-rose-200 border-rose-400/50',
        glowShadow: 'shadow-[0_0_36px_rgba(244,63,94,0.25)]',
        readyCard: 'from-emerald-950 to-slate-950 border-emerald-400',
        prepCard: 'bg-slate-950 border-rose-500/40',
        dealBox: 'from-rose-600/30 to-amber-500/20 border-rose-400 text-rose-100',
        tickerHover: 'hover:border-rose-400',
        radialColor: 'rgba(244,63,94,0.16)',
      },
      brand: {
        rootBg: isKoekploeg ? 'bg-amber-950/95' : 'bg-slate-950',
        headerBorder: isKoekploeg ? 'border-amber-500/40' : 'border-blue-500/40',
        panelBg: 'bg-slate-900/90',
        panelBorder: isKoekploeg ? 'border-amber-500/40' : 'border-blue-500/40',
        accentText: isKoekploeg ? 'text-amber-300' : 'text-sky-300',
        badgeBg: isKoekploeg
          ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
          : 'bg-blue-500/20 text-blue-200 border-blue-400/50',
        glowShadow: isKoekploeg
          ? 'shadow-[0_0_36px_rgba(245,158,11,0.24)]'
          : 'shadow-[0_0_36px_rgba(59,130,246,0.25)]',
        readyCard: 'from-emerald-950 to-slate-950 border-emerald-400',
        prepCard: isKoekploeg ? 'bg-slate-950 border-amber-500/45' : 'bg-slate-950 border-blue-500/45',
        dealBox: isKoekploeg
          ? 'from-amber-500/25 to-orange-500/20 border-amber-400 text-amber-200'
          : 'from-blue-600/25 to-cyan-500/20 border-blue-400 text-sky-100',
        tickerHover: isKoekploeg ? 'hover:border-amber-400' : 'hover:border-blue-400',
        radialColor: isKoekploeg ? 'rgba(245,158,11,0.16)' : 'rgba(59,130,246,0.16)',
      },
    };
    const activeTheme = themePaletteMap[pers.colorTheme] || themePaletteMap.midnight;

    const renderBackgroundPattern = () => {
      if (pers.backgroundStyle === 'minimal') return null;
      if (pers.backgroundStyle === 'grid') {
        return (
          <div
            className="absolute inset-0 pointer-events-none opacity-25"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
              backgroundSize: '44px 44px',
            }}
          />
        );
      }
      if (pers.backgroundStyle === 'pixel_dots') {
        return (
          <div
            className="absolute inset-0 pointer-events-none opacity-20"
            style={{
              backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.22) 1.5px, transparent 1.5px)',
              backgroundSize: '18px 18px',
            }}
          />
        );
      }
      return (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: `radial-gradient(circle at 20% 15%, ${activeTheme.radialColor}, transparent 55%), radial-gradient(circle at 80% 85%, ${activeTheme.radialColor}, transparent 55%)`,
          }}
        />
      );
    };

    const effectiveTvTitle = pers.customTitle.trim() || brandTitle;
    const effectiveTvSubtitle =
      pers.customSubtitle.trim() ||
      (tvView === 'split' ? 'Vers bereid & Afhaalstatus' : tvView === 'pickup' ? 'Afhaalnummers' : 'Live Menukaart');
    const readyNumberSizeClass =
      pers.cardDensity === 'ultra_bold'
        ? 'text-[length:calc(clamp(2.4rem,3.9vw,5.4rem)*var(--tv-k,1))]'
        : pers.cardDensity === 'balanced'
        ? 'text-[length:calc(clamp(1.6rem,2.4vw,3.3rem)*var(--tv-k,1))]'
        : 'text-[length:calc(clamp(2.05rem,3.1vw,4.3rem)*var(--tv-k,1))]';

    // 1. TV BLOCKED / CLOSED SCREEN
    if (isStopOrClosed) {
      return (
        <div 
          id="werkdonalds-tv-blocked-root"
          style={{ '--tv-k': tvScaleMultiplier } as React.CSSProperties}
          className={`fixed inset-0 z-50 ${activeTheme.rootBg} text-white flex flex-col p-[calc(clamp(0.85rem,1.25vw,1.85rem)*var(--tv-k,1))] select-none overflow-hidden animate-in fade-in duration-300`}
        >
          {renderBackgroundPattern()}
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(239,68,68,0.12),transparent_70%)] pointer-events-none" />
          
          {/* Main content centered inside a flex-grow area */}
          <div className="relative z-10 flex-1 flex flex-col items-center justify-center max-w-5xl mx-auto text-center space-y-8">
            <div className="mx-auto w-24 h-24 rounded-full bg-rose-500/10 border-4 border-rose-500 text-rose-500 flex items-center justify-center text-4xl shadow-2xl animate-pulse ring-8 ring-rose-500/20">
              {orderStopActive ? (orderStopConfig?.icon || '⚠️') : '🔴'}
            </div>

            <div className="space-y-4">
              <span className="px-5 py-2 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[length:calc(clamp(0.8rem,1.1vw,1.4rem)*var(--tv-k,1))] font-black tracking-widest uppercase inline-block">
                {orderStopActive ? '⚠️ Tijdelijke Bestelstop Actief' : '🔴 Afhaalbalie Gesloten'}
              </span>
              
              <h1 className="text-[length:calc(clamp(2.1rem,4.5vw,5.2rem)*var(--tv-k,1))] leading-tight font-black tracking-tight uppercase bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent">
                {orderStopActive ? (orderStopConfig?.title || "Tijdelijk Geen Bestellingen") : "Momenteel Gesloten"}
              </h1>
              
              <p className="text-[length:calc(clamp(1.05rem,1.65vw,2.1rem)*var(--tv-k,1))] text-slate-200 font-medium leading-relaxed max-w-3xl mx-auto">
                {orderStopActive 
                  ? (orderStopText || "Beste gast, wegens extreme drukte in onze keuken hebben we tijdelijk een bestelstop ingelast. We bereiden momenteel de lopende bestellingen voor. Excuses voor de vertraging!")
                  : "Beste gast, onze afhaalbalie en keuken zijn op dit moment gesloten. We verwelkomen je graag snel weer!"
                }
              </p>
            </div>

            <div className="pt-6 border-t border-slate-800/80 flex flex-col items-center justify-center gap-2.5">
              <p className="text-[length:calc(clamp(0.75rem,0.95vw,1.2rem)*var(--tv-k,1))] font-black tracking-widest uppercase text-slate-400">
                Met vriendelijke groet,
              </p>
              <div className="px-6 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-amber-400 text-[length:calc(clamp(0.95rem,1.2vw,1.5rem)*var(--tv-k,1))] font-black tracking-wider uppercase shadow-lg">
                {brandEmoji} De Keukenploeg van {effectiveTvTitle}
              </div>
            </div>
          </div>

          {!isEmbedMode && (
            <button
              onClick={() => setIsTvMode(false)}
              className="absolute bottom-24 right-8 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 rounded-xl text-xs font-black transition z-30"
            >
              Sluit TV Modus (Esc)
            </button>
          )}

          {activeWidgets.ticker && (
            <footer 
              onClick={() => setShowNewsModal(true)}
              title="Klik om alle NOS nieuwsberichten en details te bekijken"
              className="relative z-20 mt-3 bg-slate-950 border-2 border-slate-800 hover:border-rose-600/80 py-[calc(clamp(0.45rem,0.7vw,0.95rem)*var(--tv-k,1))] px-[calc(clamp(0.65rem,1vw,1.3rem)*var(--tv-k,1))] rounded-2xl flex items-center justify-between font-bold shrink-0 overflow-hidden shadow-2xl cursor-pointer transition group"
            >
              <div className="flex items-center gap-2 px-3 py-1 bg-[#E3000F] text-white rounded-xl font-black shrink-0 shadow-lg group-hover:bg-rose-600 transition">
                <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                <span className="text-[length:calc(clamp(0.75rem,1vw,1.25rem)*var(--tv-k,1))] font-black tracking-widest font-sans">NOS</span>
                <span className="text-[length:calc(clamp(0.65rem,0.8vw,1rem)*var(--tv-k,1))] bg-black/30 px-1.5 py-0.5 rounded text-rose-100 font-mono tracking-wider uppercase">
                  {nosCategory}
                </span>
              </div>

              <div className="flex-1 overflow-hidden mx-4 relative h-[calc(clamp(1.5rem,2.1vw,2.8rem)*var(--tv-k,1))] flex items-center">
                {(() => {
                  const totalChars = nosHeadlines.join(' ').length;
                  const baseSpeed = newsConfigState.speedSeconds || 22;
                  const headlineDuration = Math.max(18, Math.round((totalChars / 9) * (baseSpeed / 22)));

                  const renderHeadlineSet = (suffix: string) => (
                    <div className="flex items-center gap-10 pr-10 shrink-0 text-[length:calc(clamp(0.9rem,1.3vw,1.7rem)*var(--tv-k,1))]">
                      {nosHeadlines.map((headline, idx) => {
                        const isWeather = headline.includes('WEERBERICHT');
                        const isAlert = headline.startsWith('🚨');
                        return (
                          <span key={`${suffix}_${idx}`} className="flex items-center gap-2.5 shrink-0">
                            {isAlert ? (
                              <span className="px-2 py-0.5 bg-amber-500 text-slate-950 font-black rounded text-[0.75em] uppercase">
                                SPOED
                              </span>
                            ) : (
                              <span className="text-rose-500 font-black">●</span>
                            )}
                            <span className={`transition-colors font-bold ${
                              isAlert
                                ? 'text-amber-300 font-black'
                                : isWeather 
                                ? 'text-sky-300 font-black' 
                                : clockStyle === 'pixel' 
                                ? 'text-emerald-300 font-mono' 
                                : 'text-slate-100 group-hover:text-white'
                            }`}>
                              {headline}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  );

                  return (
                    <div 
                      className={`whitespace-nowrap inline-flex items-center w-max ${newsConfigState.paused ? '' : 'animate-marquee'}`}
                      style={{ animationDuration: `${headlineDuration}s` }}
                    >
                      {renderHeadlineSet('setA')}
                      {renderHeadlineSet('setB')}
                    </div>
                  );
                })()}
              </div>

              <div className="text-amber-400 font-mono font-black shrink-0 px-2 text-[length:calc(clamp(0.75rem,1vw,1.25rem)*var(--tv-k,1))] tabular-nums">
                NOS LIVE • {timeStr}
              </div>
            </footer>
          )}
        </div>
      );
    }

    const tvFontClass =
      pers.fontStyle === 'pixel'
        ? 'font-mono'
        : pers.fontStyle === 'editorial'
        ? 'font-serif'
        : pers.fontStyle === 'condensed'
        ? 'font-sans tracking-tight'
        : 'font-sans';

    const panelRadiusClass =
      pers.cardRadius === 'sharp'
        ? 'rounded-lg'
        : pers.cardRadius === 'soft'
        ? 'rounded-[2rem]'
        : 'rounded-3xl';

    const cardRadiusClass =
      pers.cardRadius === 'sharp'
        ? 'rounded-md'
        : pers.cardRadius === 'soft'
        ? 'rounded-3xl'
        : 'rounded-2xl';

    const readyHighlightClass =
      pers.readyHighlightStyle === 'pulse'
        ? 'ring-2 ring-emerald-400/70 shadow-[0_0_24px_rgba(16,185,129,0.35)]'
        : pers.readyHighlightStyle === 'solid'
        ? 'border-2 border-emerald-300 shadow-lg'
        : 'animate-ready-glow';

    const dealAccentStyleMap: Record<TvDealAccent, { box: string; badge: string; price: string }> = {
      amber: {
        box: 'from-amber-500/25 via-orange-500/20 to-amber-500/10 border-amber-400/60',
        badge: 'bg-amber-400/20 text-amber-200 border-amber-400/40',
        price: 'bg-amber-400 text-slate-950'
      },
      rose: {
        box: 'from-rose-500/25 via-pink-500/20 to-rose-500/10 border-rose-400/60',
        badge: 'bg-rose-400/20 text-rose-200 border-rose-400/40',
        price: 'bg-rose-400 text-slate-950'
      },
      emerald: {
        box: 'from-emerald-500/25 via-teal-500/20 to-emerald-500/10 border-emerald-400/60',
        badge: 'bg-emerald-400/20 text-emerald-200 border-emerald-400/40',
        price: 'bg-emerald-400 text-slate-950'
      },
      cyan: {
        box: 'from-cyan-500/25 via-sky-500/20 to-cyan-500/10 border-cyan-400/60',
        badge: 'bg-cyan-400/20 text-cyan-200 border-cyan-400/40',
        price: 'bg-cyan-400 text-slate-950'
      },
      purple: {
        box: 'from-purple-500/25 via-indigo-500/20 to-purple-500/10 border-purple-400/60',
        badge: 'bg-purple-400/20 text-purple-200 border-purple-400/40',
        price: 'bg-purple-400 text-slate-950'
      }
    };

    // 2. NORMAL ACTIVE TV SCREEN WITH SLIDESHOW
    return (
      <div 
        id="werkdonalds-tv-mode-root"
        style={{ '--tv-k': tvScaleMultiplier } as React.CSSProperties}
        onClick={() => {
          if (!isAudioUnlocked) {
            AudioFX.unlock();
            setIsAudioUnlocked(true);
          }
        }}
        className={`fixed inset-0 z-50 ${activeTheme.rootBg} ${tvFontClass} text-white flex flex-col p-[calc(clamp(0.75rem,1.2vw,1.75rem)*var(--tv-k,1))] select-none overflow-hidden`}
      >
        {renderBackgroundPattern()}

        {/* Futuristic TV Header with Centered Giant Neon Clock */}
        <header className={`relative z-10 grid grid-cols-12 items-center gap-4 pb-[calc(clamp(0.65rem,1vw,1.3rem)*var(--tv-k,1))] mb-[calc(clamp(0.65rem,1vw,1.3rem)*var(--tv-k,1))] border-b-2 ${activeTheme.headerBorder} shrink-0`}>
          
          {/* Left: Brand Identifier */}
          <div className="col-span-4 flex items-center gap-3.5 min-w-0">
            <BrandLogo
              brand={isKoekploeg ? 'koekploeg' : 'werkpay'}
              customEmoji={hasCustomBrand ? customBranding.logoEmoji : undefined}
              customGradient={hasCustomBrand ? customBranding.headerGradient : undefined}
              size={Math.round(52 * Math.min(1.35, tvScaleMultiplier))}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <h1 className="text-[length:calc(clamp(1.25rem,1.95vw,2.7rem)*var(--tv-k,1))] font-black tracking-tight text-white uppercase truncate leading-none">
                  {effectiveTvTitle}
                </h1>
                <span className={`px-2.5 py-0.5 rounded-full border text-[length:calc(clamp(0.65rem,0.8vw,1rem)*var(--tv-k,1))] font-black tracking-wider uppercase flex items-center gap-1.5 shrink-0 ${activeTheme.badgeBg}`}>
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  Live TV
                </span>
              </div>
              <p className="text-[length:calc(clamp(0.75rem,0.95vw,1.3rem)*var(--tv-k,1))] text-slate-300 font-semibold truncate mt-1">
                {effectiveTvSubtitle}
              </p>
            </div>
          </div>

          {/* Center Stage: Ultra-Cool Giant Pixel LED Matrix, Neon Digital Clock, OR Emergency Alert (when active) */}
          <div className="col-span-5 flex justify-center">
            {newsConfigState.isCustomAlertActive && newsConfigState.customAlertText.trim() ? (
              <div className="w-full max-w-4xl px-5 py-2.5 rounded-2xl bg-gradient-to-r from-rose-600 via-amber-500 to-rose-600 border-2 border-amber-300 shadow-[0_0_40px_rgba(244,63,94,0.85)] flex items-center justify-between gap-3 animate-pulse overflow-hidden">
                <div className="px-2.5 py-1 bg-slate-950 text-amber-300 font-black text-[length:calc(clamp(0.75rem,1vw,1.25rem)*var(--tv-k,1))] rounded-lg uppercase tracking-wider font-mono border border-amber-400 shrink-0 shadow-md z-10">
                  🚨 SPOEDBERICHT
                </div>
                
                <div className="flex-1 overflow-hidden relative h-[calc(clamp(1.6rem,2.2vw,2.8rem)*var(--tv-k,1))] flex items-center mx-2 min-w-0">
                  {newsConfigState.customAlertText.length > 32 ? (
                    <div 
                      className="whitespace-nowrap inline-flex items-center w-max animate-marquee"
                      style={{ animationDuration: `${Math.max(14, Math.round(newsConfigState.customAlertText.length * 0.28))}s` }}
                    >
                      <span className="font-black text-slate-950 text-[length:calc(clamp(1rem,1.45vw,1.9rem)*var(--tv-k,1))] tracking-tight uppercase pr-16 flex items-center gap-4 shrink-0">
                        <span>{newsConfigState.customAlertText}</span>
                        <span className="text-amber-300 bg-slate-950/80 px-2 py-0.5 rounded text-xs font-mono">🚨 SPOED</span>
                      </span>
                      <span className="font-black text-slate-950 text-[length:calc(clamp(1rem,1.45vw,1.9rem)*var(--tv-k,1))] tracking-tight uppercase pr-16 flex items-center gap-4 shrink-0">
                        <span>{newsConfigState.customAlertText}</span>
                        <span className="text-amber-300 bg-slate-950/80 px-2 py-0.5 rounded text-xs font-mono">🚨 SPOED</span>
                      </span>
                    </div>
                  ) : (
                    <span className="font-black text-slate-950 text-[length:calc(clamp(1rem,1.45vw,1.9rem)*var(--tv-k,1))] tracking-tight uppercase w-full text-center">
                      {newsConfigState.customAlertText}
                    </span>
                  )}
                </div>

                <div className="text-slate-950 font-mono font-black text-xs shrink-0 bg-white/40 backdrop-blur px-2.5 py-1 rounded-lg border border-white/60 shadow z-10">
                  TV BERICHT
                </div>
              </div>
            ) : clockStyle === 'pixel' ? (
              <div className={`px-[calc(clamp(1.2rem,2.2vw,3rem)*var(--tv-k,1))] py-2 ${cardRadiusClass} bg-slate-950 border-4 border-slate-800 ${pers.accentGlow ? 'shadow-[0_0_35px_rgba(34,197,94,0.28)]' : ''} flex flex-col items-center backdrop-blur-md relative overflow-hidden ring-2 ring-emerald-500/40`}>
                <div 
                  className="absolute inset-0 opacity-25 pointer-events-none" 
                  style={{
                    backgroundImage: 'radial-gradient(circle, #22c55e 1.2px, transparent 1.2px)',
                    backgroundSize: '5px 5px'
                  }}
                />

                <div className="flex items-center justify-center relative z-10">
                  <span className="font-mono font-black text-[length:calc(clamp(1.85rem,3.3vw,4.4rem)*var(--tv-k,1))] leading-none text-emerald-400 tracking-[0.16em] drop-shadow-[0_0_18px_rgba(34,197,94,0.95)] uppercase tabular-nums">
                    {timeStr || (pers.showClockSeconds ? '12:00:00' : '12:00')}
                  </span>
                </div>

                {pers.showDateOnClock && (
                  <div className="flex items-center justify-center w-full gap-2 text-[length:calc(clamp(0.65rem,0.85vw,1.1rem)*var(--tv-k,1))] font-mono font-black text-emerald-300/90 uppercase tracking-widest mt-1 relative z-10 border-t border-emerald-900/60 pt-0.5">
                    <span>{dateStr || 'VANDAAG'}</span>
                  </div>
                )}
              </div>
            ) : clockStyle === 'neon' ? (
              <div className={`px-[calc(clamp(1.2rem,2.2vw,3rem)*var(--tv-k,1))] py-2 ${cardRadiusClass} bg-slate-900/90 border-2 border-amber-500/45 ${pers.accentGlow ? 'shadow-[0_0_30px_rgba(245,158,11,0.25)]' : ''} flex flex-col items-center backdrop-blur-md relative overflow-hidden ring-1 ring-amber-400/20`}>
                <div className="absolute inset-0 bg-gradient-to-r from-amber-500/10 via-amber-400/15 to-amber-500/10 pointer-events-none" />
                <div className="flex items-center gap-2.5 relative z-10">
                  <span className="w-3 h-3 rounded-full bg-amber-400 animate-pulse shadow-[0_0_10px_#f59e0b]" />
                  <span className="font-mono font-black text-[length:calc(clamp(1.85rem,3.3vw,4.4rem)*var(--tv-k,1))] leading-none text-amber-300 tracking-widest drop-shadow-[0_0_16px_rgba(251,191,36,0.7)] tabular-nums">
                    {timeStr || (pers.showClockSeconds ? '12:00:00' : '12:00')}
                  </span>
                </div>
                {pers.showDateOnClock && (
                  <span className="text-[length:calc(clamp(0.65rem,0.85vw,1.1rem)*var(--tv-k,1))] font-black text-amber-200/90 uppercase tracking-widest mt-1 relative z-10">
                    {dateStr || 'VANDAAG'}
                  </span>
                )}
              </div>
            ) : (
              <div className={`px-[calc(clamp(1.2rem,2.2vw,3rem)*var(--tv-k,1))] py-2 ${cardRadiusClass} bg-slate-900 border border-slate-700 shadow-xl flex flex-col items-center`}>
                <span className="font-mono font-black text-[length:calc(clamp(1.75rem,3vw,4rem)*var(--tv-k,1))] leading-none text-white tracking-wider tabular-nums">
                  {timeStr || (pers.showClockSeconds ? '12:00:00' : '12:00')}
                </span>
                {pers.showDateOnClock && (
                  <span className="text-[length:calc(clamp(0.65rem,0.85vw,1.1rem)*var(--tv-k,1))] font-bold text-slate-300 uppercase tracking-wider mt-1">
                    {dateStr || 'VANDAAG'}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Right: Action Controls & Auto-Rotate Badge */}
          <div className="col-span-3 flex items-center justify-end gap-2.5">
            {autoRotate && (
              <span className="hidden xl:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 text-[length:calc(clamp(0.65rem,0.8vw,1rem)*var(--tv-k,1))] font-black uppercase tracking-wider shadow-md">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                Auto-Wissel
              </span>
            )}

            {!isEmbedMode && (
              <button
                onClick={() => {
                  setIsTvMode(false);
                  if (document.fullscreenElement) {
                    document.exitFullscreen().catch(() => {});
                  }
                }}
                className="p-2.5 text-slate-300 hover:text-rose-400 hover:bg-slate-900 rounded-2xl transition border border-slate-700 flex items-center gap-1.5 font-bold text-xs"
                title="Sluit TV Volledig Scherm"
              >
                <Minimize2 className="w-4 h-4" />
                <span>Sluit TV</span>
              </button>
            )}
          </div>
        </header>

        {/* Optional Custom Welcome Banner */}
        {pers.showWelcomeBanner && pers.welcomeBannerText.trim() && (
          <div className={`relative z-10 mb-3 px-5 py-2.5 rounded-2xl border ${activeTheme.panelBorder} ${activeTheme.panelBg} ${pers.accentGlow ? activeTheme.glowShadow : ''} flex items-center justify-center gap-3 shrink-0`}>
            <Sparkles className={`w-5 h-5 shrink-0 ${activeTheme.accentText}`} />
            <p className={`text-[length:calc(clamp(0.95rem,1.25vw,1.7rem)*var(--tv-k,1))] font-black tracking-tight text-center ${activeTheme.accentText}`}>
              {pers.welcomeBannerText}
            </p>
          </div>
        )}

        {/* Live Spoken Announcement Overlay Banner on TV with Visual Sound Wave Equalizer */}
        {activeAnnouncement && (
          <div className="relative z-10 mb-4 p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-emerald-500/30 via-amber-500/30 to-emerald-500/30 border-4 border-emerald-400 shadow-2xl flex items-center justify-between gap-4 animate-in fade-in slide-in-from-top-6 duration-300 shrink-0">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-400 text-slate-950 flex items-center justify-center font-black animate-bounce shadow-xl shrink-0">
                <Volume2 className="w-8 h-8 animate-pulse" />
              </div>
              <div>
                <span className="text-[length:calc(clamp(0.75rem,0.95vw,1.2rem)*var(--tv-k,1))] font-black uppercase tracking-widest text-emerald-300 flex items-center gap-2">
                  <span className="flex items-center gap-1 h-4">
                    <span className="w-1.5 bg-emerald-400 h-2 animate-pulse rounded-full" />
                    <span className="w-1.5 bg-emerald-400 h-4 animate-pulse rounded-full delay-75" />
                    <span className="w-1.5 bg-emerald-400 h-2.5 animate-pulse rounded-full delay-150" />
                    <span className="w-1.5 bg-emerald-400 h-5 animate-pulse rounded-full delay-100" />
                  </span>
                  🔊 LUIDSPREKER OMROEP BEZIG · BESTELLING #{activeAnnouncement.orderNo}
                </span>
                <p className="text-[length:calc(clamp(1.25rem,2vw,2.6rem)*var(--tv-k,1))] font-black text-white mt-0.5 tracking-tight">
                  "{activeAnnouncement.text}"
                </p>
              </div>
            </div>
            <button
              onClick={() => setActiveAnnouncement(null)}
              className="p-2 text-slate-400 hover:text-white rounded-xl bg-slate-900/60"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        )}

        {/* TV SLIDE VIEWS BODY */}
        <div className="relative z-10 flex-1 overflow-hidden flex flex-col gap-3.5">
          <style>{`
            .no-scrollbar::-webkit-scrollbar {
              display: none;
            }
            .no-scrollbar {
              -ms-overflow-style: none;
              scrollbar-width: none;
            }
          `}</style>

          {/* TOP UTILITY WIDGET STRIP */}
          {(activeWidgets.waitTime || activeWidgets.deal || activeWidgets.stats) && (() => {
            const utilCount = Number(activeWidgets.waitTime) + Number(activeWidgets.deal) + Number(activeWidgets.stats);
            const gridColsClass = utilCount === 1 ? 'grid-cols-1' : utilCount === 2 ? 'grid-cols-2' : 'grid-cols-3';

            return (
              <div className={`grid ${gridColsClass} gap-3.5 shrink-0`}>
                {activeWidgets.waitTime && (() => {
                  const activeDeliveries = prepOrders.filter(o => o.orderType === 'delivery');
                  const hasActiveDelivery = activeDeliveries.length > 0;
                  const firstEta = activeDeliveries.find(o => o.paymentMeta?.deliveryEta)?.paymentMeta?.deliveryEta;
                  return (
                    <div className={`px-4 py-2.5 ${cardRadiusClass} border flex items-center justify-between gap-3 ${activeTheme.panelBg} ${activeTheme.panelBorder}`}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-[length:calc(clamp(1.25rem,1.7vw,2.2rem)*var(--tv-k,1))] shrink-0">
                          {hasActiveDelivery ? '🛵' : '📋'}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[length:calc(clamp(0.65rem,0.8vw,1.05rem)*var(--tv-k,1))] font-black uppercase tracking-wider text-slate-300 opacity-90">
                            {hasActiveDelivery ? 'Bezorging ETA' : 'Actieve Bestellingen'}
                          </p>
                          <p className={`text-[length:calc(clamp(0.95rem,1.25vw,1.7rem)*var(--tv-k,1))] font-black truncate tabular-nums ${activeTheme.accentText}`}>
                            {hasActiveDelivery
                              ? (firstEta || 'Onderweg / in bereiding')
                              : prepOrders.length === 0
                              ? 'Rustig in de keuken'
                              : `${prepOrders.length} in bereiding`}
                          </p>
                        </div>
                      </div>
                      <span className={`px-3 py-1 rounded-xl text-[length:calc(clamp(0.68rem,0.85vw,1.1rem)*var(--tv-k,1))] font-black uppercase shrink-0 tabular-nums border ${activeTheme.badgeBg}`}>
                        {prepOrders.length} wachtrij
                      </span>
                    </div>
                  );
                })()}

                {activeWidgets.deal && (() => {
                  const currentDeal = activeDeals[dealSlideIndex % activeDeals.length] || activeDeals[0];
                  const accentStyle = dealAccentStyleMap[currentDeal?.accent || 'amber'] || dealAccentStyleMap.amber;

                  if (pers.dealsDisplayMode === 'cards' && activeDeals.length > 1) {
                    const shownDeals = activeDeals.slice(0, 3);
                    return (
                      <div className={`px-3 py-2 ${cardRadiusClass} border bg-slate-900/90 ${activeTheme.panelBorder} flex items-stretch gap-2 overflow-hidden shadow-lg`}>
                        {shownDeals.map((d) => {
                          const ds = dealAccentStyleMap[d.accent] || dealAccentStyleMap.amber;
                          return (
                            <div key={d.id} className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-xl border bg-gradient-to-br ${ds.box} flex items-center justify-between gap-2`}>
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[length:calc(clamp(1rem,1.35vw,1.8rem)*var(--tv-k,1))] shrink-0">{d.emoji}</span>
                                <div className="min-w-0">
                                  {d.badge && (
                                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase border inline-block leading-none mb-0.5 ${ds.badge}`}>
                                      {d.badge}
                                    </span>
                                  )}
                                  <p className="text-[length:calc(clamp(0.72rem,0.92vw,1.25rem)*var(--tv-k,1))] font-black text-white truncate">
                                    {d.title}
                                  </p>
                                </div>
                              </div>
                              <div className="shrink-0 text-right">
                                {d.oldPrice && (
                                  <span className="block text-[9px] line-through text-slate-300/80 font-mono leading-none">{d.oldPrice}</span>
                                )}
                                <span className={`${ds.price} font-mono font-black text-[length:calc(clamp(0.75rem,0.95vw,1.3rem)*var(--tv-k,1))] px-2 py-0.5 rounded-lg inline-block tabular-nums`}>
                                    {d.price}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }

                  if (pers.dealsDisplayMode === 'ticker' && activeDeals.length > 1) {
                    const dealDuration = Math.max(12, activeDeals.length * 7);
                    const renderDealTrack = (prefix: string) => (
                      <div className="inline-flex items-center gap-6 pr-6 shrink-0">
                        {activeDeals.map((d) => {
                          const ds = dealAccentStyleMap[d.accent] || dealAccentStyleMap.amber;
                          return (
                            <span key={`${prefix}_${d.id}`} className="inline-flex items-center gap-2 shrink-0">
                              <span className="text-lg">{d.emoji}</span>
                              {d.badge && (
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase border ${ds.badge}`}>{d.badge}</span>
                              )}
                              <span className="font-black text-white text-[length:calc(clamp(0.85rem,1.1vw,1.45rem)*var(--tv-k,1))]">{d.title}</span>
                              {d.oldPrice && <span className="line-through text-slate-400 text-xs font-mono">{d.oldPrice}</span>}
                              <span className={`${ds.price} px-2 py-0.5 rounded-lg font-mono font-black text-xs`}>{d.price}</span>
                            </span>
                          );
                        })}
                      </div>
                    );
                    return (
                      <div className={`px-3.5 py-2.5 ${cardRadiusClass} border bg-gradient-to-r ${accentStyle.box} flex items-center gap-3 overflow-hidden shadow-lg`}>
                        <span className="px-2 py-1 rounded-lg bg-slate-950/70 text-amber-300 font-black text-[10px] uppercase tracking-wider shrink-0">
                          🔥 DEALS ({activeDeals.length})
                        </span>
                        <div className="flex-1 overflow-hidden relative flex items-center min-w-0">
                          <div className="whitespace-nowrap inline-flex items-center w-max animate-marquee" style={{ animationDuration: `${dealDuration}s` }}>
                            {renderDealTrack('dlA')}
                            {renderDealTrack('dlB')}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className={`px-4 py-2.5 ${cardRadiusClass} border flex items-center justify-between gap-3 shadow-lg bg-gradient-to-r ${accentStyle.box} transition-all duration-300`}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-[length:calc(clamp(1.25rem,1.7vw,2.2rem)*var(--tv-k,1))] shrink-0">{currentDeal.emoji || '🔥'}</span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[length:calc(clamp(0.62rem,0.78vw,1rem)*var(--tv-k,1))] font-black uppercase tracking-wider opacity-90">
                              Dagdeal {activeDeals.length > 1 ? `${(dealSlideIndex % activeDeals.length) + 1}/${activeDeals.length}` : ''}
                            </span>
                            {currentDeal.badge && (
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${accentStyle.badge}`}>
                                {currentDeal.badge}
                              </span>
                            )}
                          </div>
                          <span className="text-[length:calc(clamp(0.95rem,1.25vw,1.7rem)*var(--tv-k,1))] font-black block truncate text-white">
                            {currentDeal.title}
                          </span>
                        </div>
                      </div>
                      <div className="shrink-0 flex items-center gap-2">
                        {currentDeal.oldPrice && (
                          <span className="text-[length:calc(clamp(0.75rem,0.95vw,1.2rem)*var(--tv-k,1))] line-through text-slate-300/80 font-mono">
                            {currentDeal.oldPrice}
                          </span>
                        )}
                        <span className={`${accentStyle.price} font-mono font-black text-[length:calc(clamp(0.9rem,1.25vw,1.65rem)*var(--tv-k,1))] px-3 py-1 rounded-xl shadow tabular-nums`}>
                          {currentDeal.price}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {activeWidgets.stats && (
                  <div className={`px-4 py-2 rounded-2xl border flex items-center justify-between gap-3 ${activeTheme.panelBg} ${activeTheme.panelBorder}`}>
                    <div className="flex items-center gap-2 shrink-0">
                      <Activity className={`w-5 h-5 ${activeTheme.accentText}`} />
                      <span className="text-[length:calc(clamp(0.68rem,0.85vw,1.1rem)*var(--tv-k,1))] font-black uppercase tracking-wider text-slate-300 hidden xl:inline">
                        Live Balie
                      </span>
                    </div>
                    <div className="flex items-center gap-5 tabular-nums">
                      <div className="text-center">
                        <span className="block text-[length:calc(clamp(0.6rem,0.72vw,0.95rem)*var(--tv-k,1))] uppercase font-bold text-slate-400">Bereiden</span>
                        <span className="text-[length:calc(clamp(0.95rem,1.35vw,1.8rem)*var(--tv-k,1))] font-black text-amber-400">{prepOrders.length}</span>
                      </div>
                      <div className="text-center">
                        <span className="block text-[length:calc(clamp(0.6rem,0.72vw,0.95rem)*var(--tv-k,1))] uppercase font-bold text-slate-400">Klaar</span>
                        <span className="text-[length:calc(clamp(0.95rem,1.35vw,1.8rem)*var(--tv-k,1))] font-black text-emerald-400">{readyOrders.length}</span>
                      </div>
                      <div className="text-center">
                        <span className="block text-[length:calc(clamp(0.6rem,0.72vw,0.95rem)*var(--tv-k,1))] uppercase font-bold text-slate-400">Vandaag</span>
                        <span className="text-[length:calc(clamp(0.95rem,1.35vw,1.8rem)*var(--tv-k,1))] font-black text-cyan-300">{completedOrdersCount}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* MAIN TV WIDGET STAGE */}
          {(() => {
            const hasOrders = activeWidgets.prep || activeWidgets.ready;
            const hasMenu = activeWidgets.menu;
            const hasUtility = activeWidgets.waitTime || activeWidgets.deal || activeWidgets.stats;

            if (!hasOrders && !hasMenu) {
              if (hasUtility) {
                return (
                  <div className={`flex-1 rounded-3xl ${activeTheme.panelBg} border ${activeTheme.panelBorder} flex flex-col items-center justify-center p-8 text-center`}>
                    <BrandLogo
                      brand={isKoekploeg ? 'koekploeg' : 'werkpay'}
                      customEmoji={hasCustomBrand ? customBranding.logoEmoji : undefined}
                      customGradient={hasCustomBrand ? customBranding.headerGradient : undefined}
                      size={84}
                    />
                    <h2 className="text-[length:calc(clamp(1.6rem,2.6vw,3.5rem)*var(--tv-k,1))] font-black text-white mt-4 uppercase tracking-tight">
                      {effectiveTvTitle}
                    </h2>
                    <p className="text-[length:calc(clamp(0.95rem,1.25vw,1.65rem)*var(--tv-k,1))] text-slate-300 mt-1">
                      {pers.customSubtitle.trim() || brandTagline}
                    </p>
                  </div>
                );
              }
              return (
                <div className={`flex-1 rounded-3xl ${activeTheme.panelBg} border-2 border-dashed ${activeTheme.panelBorder} flex flex-col items-center justify-center p-8 text-center`}>
                  <Tv className="w-12 h-12 text-slate-500 mb-3" />
                  <h2 className="text-[length:calc(clamp(1.25rem,1.8vw,2.4rem)*var(--tv-k,1))] font-black text-slate-200">
                    Geen TV-widgets actief
                  </h2>
                  <p className="text-[length:calc(clamp(0.85rem,1.05vw,1.35rem)*var(--tv-k,1))] text-slate-400 mt-1 max-w-lg">
                    Schakel widgets in via TV Beheer → TV Scherm &amp; Widgets om dit scherm direct te vullen.
                  </p>
                </div>
              );
            }

            let ordersColSpan = 'col-span-12';
            let menuColSpan = 'col-span-12';

            if (hasOrders && hasMenu) {
              if (tvView === 'menu') {
                ordersColSpan = 'col-span-4';
                menuColSpan = 'col-span-8';
              } else if (tvView === 'pickup') {
                ordersColSpan = 'col-span-8';
                menuColSpan = 'col-span-4';
              } else {
                ordersColSpan = layoutRatio === 'menu_focus' ? 'col-span-4' : layoutRatio === 'pickup_focus' ? 'col-span-8' : 'col-span-5';
                menuColSpan = layoutRatio === 'menu_focus' ? 'col-span-8' : layoutRatio === 'pickup_focus' ? 'col-span-4' : 'col-span-7';
              }
            }

            const isOrdersPrimaryWide = !hasMenu || tvView === 'pickup' || (tvView === 'split' && layoutRatio === 'pickup_focus');
            const isMenuFullWidth = hasMenu && !hasOrders;

            const customCats = Array.from(new Set(brandProducts.filter(p => p.inStock).map(p => p.cat || 'Menu')));
            const allInStock = products.filter(p => p.inStock);
            const menuColumns = customBranding.realRestaurantMode
              ? (customCats.length > 0 ? customCats.slice(0, 4) : ['Menu']).map((catName, idx) => ({
                  brand: `${brandEmoji} ${effectiveTvTitle.toUpperCase()}`,
                  title: catName,
                  icon: brandEmoji,
                  items: brandProducts.filter(p => p.inStock && (p.cat || 'Menu') === catName),
                  brandColor: idx % 2 === 0 ? 'border-emerald-500/30 text-emerald-300 bg-emerald-950/20' : 'border-amber-500/30 text-amber-300 bg-amber-950/20'
                }))
              : [
                  {
                    brand: '🍔 WERKDONALDS',
                    title: 'Burgers & Wraps',
                    icon: '🍔',
                    items: allInStock.filter(p => p.id < 200 && (p.cat.includes('Burger') || p.cat.includes('Meal') || p.cat.includes('Voordeel'))),
                    brandColor: 'border-red-500/30 text-red-400 bg-red-950/20'
                  },
                  {
                    brand: '🍟 WERKDONALDS',
                    title: 'Snacks, Frites & Dips',
                    icon: '🍟',
                    items: allInStock.filter(p => p.id < 200 && (p.cat.includes('Snack') || p.cat.includes('Friet') || p.cat.includes('Saus') || p.cat.includes('Dip'))),
                    brandColor: 'border-amber-500/30 text-amber-400 bg-amber-950/20'
                  },
                  {
                    brand: '🥤 WERKDONALDS',
                    title: 'Dranken & Desserts',
                    icon: '🍦',
                    items: allInStock.filter(p => p.id < 200 && (p.cat.includes('Drank') || p.cat.includes('Dessert') || p.cat.includes('IJs') || p.cat.includes('Koffie'))),
                    brandColor: 'border-sky-500/30 text-sky-400 bg-sky-950/20'
                  },
                  {
                    brand: '🧇 KOEKPLOEG',
                    title: 'Koeken & Stroopwafels',
                    icon: '🧇',
                    items: allInStock.filter(p => p.id >= 200),
                    brandColor: 'border-amber-400/30 text-amber-300 bg-amber-950/30'
                  }
                ];

            const renderPrepSection = (expanded: boolean) => (
              <section className={`flex flex-col ${panelRadiusClass} p-4 shadow-xl overflow-hidden transition ${
                expanded ? 'h-full' : 'flex-1 min-h-0'
              } ${activeTheme.panelBg} border-2 ${
                clockStyle === 'pixel'
                  ? 'border-emerald-500/50 font-mono'
                  : clockStyle === 'neon'
                  ? 'border-amber-500/45'
                  : activeTheme.panelBorder
              } ${pers.accentGlow ? activeTheme.glowShadow : ''}`}>
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-800 shrink-0 mb-3">
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3 h-3 rounded-full animate-ping ${clockStyle === 'pixel' ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                    <h2 className={`text-[length:calc(clamp(1.05rem,1.45vw,2rem)*var(--tv-k,1))] font-black uppercase tracking-tight ${
                      clockStyle === 'pixel' ? 'text-emerald-400 font-mono tracking-wider' : 'text-amber-400'
                    }`}>
                      {clockStyle === 'pixel' ? '👾 WORDT BEREID' : '⏳ Wordt Bereid'} ({prepOrders.length})
                    </h2>
                  </div>
                  <span className="text-[length:calc(clamp(0.68rem,0.85vw,1.1rem)*var(--tv-k,1))] font-mono font-bold text-slate-300 tabular-nums">
                    {waitingOrders.length} wacht · {preparingOrders.length} keuken · {packingOrders.length} inpak
                  </span>
                </div>

                {waitingOrders.length > 0 && (
                  <div className="mb-3 pb-2.5 border-b border-slate-800/80 shrink-0">
                    <p className="text-[length:calc(clamp(0.68rem,0.85vw,1.05rem)*var(--tv-k,1))] font-black uppercase tracking-wider text-slate-300 mb-1.5">
                      ⏳ Wachten ({waitingOrders.length})
                    </p>
                    <div className="flex flex-wrap gap-2 max-h-24 overflow-y-auto no-scrollbar">
                      {waitingOrders.map(o => (
                        <button
                          type="button"
                          key={o.no}
                          onClick={() => setTrackedOrderNo(o.no)}
                          className={`px-3 py-1.5 rounded-xl border text-left transition flex items-center gap-2 ${
                            clockStyle === 'pixel'
                              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300 font-mono'
                              : `${activeTheme.prepCard} text-slate-100 hover:border-slate-500`
                          }`}
                        >
                          <span className="font-mono font-black text-[length:calc(clamp(0.85rem,1.15vw,1.5rem)*var(--tv-k,1))]">#{o.no}</span>
                          {pers.showOrderNames && o.identifier && (
                            <span className="text-[length:calc(clamp(0.7rem,0.9vw,1.15rem)*var(--tv-k,1))] font-bold opacity-85 truncate max-w-[110px]">
                              {o.identifier}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <AutoScrollContainer className="flex-1 space-y-3 pr-1">
                  <div>
                    <h3 className={`text-[length:calc(clamp(0.72rem,0.95vw,1.2rem)*var(--tv-k,1))] font-black uppercase tracking-wider mb-2 ${
                      clockStyle === 'pixel' ? 'text-emerald-300' : 'text-amber-300'
                    }`}>
                      🍳 In Bereiding ({preparingOrders.length})
                    </h3>
                    {preparingOrders.length === 0 ? (
                      <p className="text-[length:calc(clamp(0.8rem,1vw,1.25rem)*var(--tv-k,1))] text-slate-400 italic py-2">
                        Geen bestellingen in bereiding
                      </p>
                    ) : (
                      <div className={`grid ${expanded ? 'grid-cols-2 xl:grid-cols-3 gap-3' : 'grid-cols-2 gap-2.5'}`}>
                        {preparingOrders.map(o => (
                          <div key={o.no} className={`p-3 ${cardRadiusClass} border animate-order-pop ${
                            clockStyle === 'pixel' ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200' : `${activeTheme.prepCard} text-white`
                          }`}>
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-black text-[length:calc(clamp(1.25rem,1.9vw,2.6rem)*var(--tv-k,1))] leading-none">
                                #{o.no}
                              </span>
                              <span className="text-[length:calc(clamp(0.68rem,0.8vw,1rem)*var(--tv-k,1))] font-mono text-slate-400">
                                {o.time}
                              </span>
                            </div>
                            {pers.showOrderNames && (
                              <p className="text-[length:calc(clamp(0.78rem,1vw,1.35rem)*var(--tv-k,1))] font-bold text-slate-200 truncate mt-1">
                                voor {o.identifier || 'Afhaal'}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="text-[length:calc(clamp(0.72rem,0.95vw,1.2rem)*var(--tv-k,1))] font-black uppercase tracking-wider text-blue-400 mb-2">
                      📦 Wordt Ingepakt ({packingOrders.length})
                    </h3>
                    {packingOrders.length === 0 ? (
                      <p className="text-[length:calc(clamp(0.8rem,1vw,1.25rem)*var(--tv-k,1))] text-slate-400 italic py-2">
                        Geen bestellingen die worden ingepakt
                      </p>
                    ) : (
                      <div className={`grid ${expanded ? 'grid-cols-2 xl:grid-cols-3 gap-3' : 'grid-cols-2 gap-2.5'}`}>
                        {packingOrders.map(o => (
                          <div key={o.no} className={`p-3 ${cardRadiusClass} border animate-order-pop ${
                            clockStyle === 'pixel' ? 'bg-blue-950/40 border-blue-500/30 text-blue-200' : 'bg-slate-950 border-blue-500/35 text-white'
                          }`}>
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-black text-[length:calc(clamp(1.25rem,1.9vw,2.6rem)*var(--tv-k,1))] leading-none">
                                #{o.no}
                              </span>
                              <span className="text-[length:calc(clamp(0.68rem,0.8vw,1rem)*var(--tv-k,1))] font-mono text-slate-400">
                                {o.time}
                              </span>
                            </div>
                            {pers.showOrderNames && (
                              <p className="text-[length:calc(clamp(0.78rem,1vw,1.35rem)*var(--tv-k,1))] font-bold text-slate-200 truncate mt-1">
                                voor {o.identifier || 'Afhaal'}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </AutoScrollContainer>
              </section>
            );

            const renderReadySection = (expanded: boolean) => (
              <section className={`${panelRadiusClass} p-4 shadow-2xl flex flex-col overflow-hidden transition ${
                expanded ? 'h-full' : 'flex-1 min-h-0'
              } ${
                clockStyle === 'pixel'
                  ? 'bg-slate-950/90 border-4 border-emerald-500 shadow-[0_0_25px_rgba(34,197,94,0.3)] ring-2 ring-emerald-500/20 font-mono'
                  : clockStyle === 'neon'
                  ? 'bg-slate-900/90 border-4 border-amber-500 shadow-[0_0_25px_rgba(245,158,11,0.3)] ring-2 ring-amber-500/20'
                  : `${activeTheme.panelBg} border-4 border-emerald-500 ring-2 ring-emerald-500/20`
              }`}>
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-800 shrink-0 mb-3">
                  <div className="flex items-center gap-2.5">
                    <BellRing className={`w-6 h-6 animate-bounce ${clockStyle === 'pixel' ? 'text-emerald-400' : 'text-amber-400'}`} />
                    <h2 className={`text-[length:calc(clamp(1.1rem,1.55vw,2.15rem)*var(--tv-k,1))] font-black uppercase tracking-tight ${
                      clockStyle === 'pixel' ? 'text-emerald-300 font-mono tracking-widest' : 'text-emerald-400'
                    }`}>
                      {clockStyle === 'pixel' ? '★ KLAAR OM AF TE HALEN' : '🔔 Klaar om Af te Halen'} ({readyOrders.length})
                    </h2>
                  </div>
                </div>

                <AutoScrollContainer className="flex-1">
                  {readyOrders.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center font-bold text-[length:calc(clamp(0.85rem,1.1vw,1.4rem)*var(--tv-k,1))] text-slate-400 py-8">
                      <span className="text-4xl mb-2">✨</span>
                      <span>Geen bestellingen klaar</span>
                    </div>
                  ) : (
                    <div
                      className={`grid ${
                        expanded
                          ? pers.cardDensity === 'ultra_bold'
                            ? 'grid-cols-1 sm:grid-cols-2 gap-4'
                            : 'grid-cols-2 xl:grid-cols-3 gap-3.5'
                          : pers.cardDensity === 'ultra_bold'
                          ? 'grid-cols-1 sm:grid-cols-2 gap-3'
                          : 'grid-cols-1 sm:grid-cols-2 gap-3'
                      }`}
                    >
                      {readyOrders.map(o => {
                        const displayName = o.identifier || (o.orderType === 'dine_in' ? 'Tafel' : 'Afhaal');
                        const isCurrentAnnounced = activeAnnouncement?.orderNo === o.no;
                        const itemsList = Array.isArray(o.items) ? o.items : [];
                        return (
                          <div
                            key={o.no}
                            className={`p-3.5 ${cardRadiusClass} border flex flex-col justify-between ${readyHighlightClass} ${
                              isCurrentAnnounced
                                ? 'bg-emerald-900 border-2 border-amber-400 scale-[1.02]'
                                : clockStyle === 'pixel'
                                ? 'bg-emerald-950/80 border-emerald-400/60 font-mono'
                                : `bg-gradient-to-br ${activeTheme.readyCard}`
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className={`font-mono font-black leading-none tracking-tight ${readyNumberSizeClass} ${
                                clockStyle === 'pixel' ? 'text-emerald-300' : 'text-emerald-300'
                              }`}>
                                #{o.no}
                              </span>
                              <span className="w-3 h-3 rounded-full bg-emerald-400 animate-ping shrink-0" />
                            </div>
                            {pers.showOrderNames && (
                              <p className="text-[length:calc(clamp(0.85rem,1.15vw,1.55rem)*var(--tv-k,1))] font-black text-white truncate mt-1.5">
                                voor {displayName}
                              </p>
                            )}
                            {pers.showItemDetailsOnReady && itemsList.length > 0 && (
                              <p className="text-[length:calc(clamp(0.72rem,0.9vw,1.15rem)*var(--tv-k,1))] text-emerald-200/90 font-semibold truncate mt-1 border-t border-emerald-500/25 pt-1">
                                {itemsList.slice(0, 3).map(i => `${i.qty}× ${i.name}`).join(' · ')}
                                {itemsList.length > 3 ? ` +${itemsList.length - 3}` : ''}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </AutoScrollContainer>
              </section>
            );

            return (
              <div className="flex-1 grid grid-cols-12 gap-4 overflow-hidden min-h-0">
                {hasOrders && (
                  <div className={`${ordersColSpan} h-full overflow-hidden min-h-0 ${
                    isOrdersPrimaryWide && activeWidgets.prep && activeWidgets.ready
                      ? 'grid grid-cols-2 gap-4'
                      : 'flex flex-col gap-3.5'
                  }`}>
                    {activeWidgets.prep && renderPrepSection(isOrdersPrimaryWide && activeWidgets.ready || !activeWidgets.ready)}
                    {activeWidgets.ready && renderReadySection(isOrdersPrimaryWide && activeWidgets.prep || !activeWidgets.prep)}
                  </div>
                )}

                {hasMenu && (
                  <div className={`${menuColSpan} rounded-3xl p-4 shadow-2xl flex flex-col h-full overflow-hidden min-h-0 transition ${activeTheme.panelBg} border-2 ${
                    clockStyle === 'pixel'
                      ? 'border-emerald-500/50 font-mono'
                      : clockStyle === 'neon'
                      ? 'border-amber-500/40'
                      : activeTheme.panelBorder
                  }`}>
                    <div className="pb-2.5 border-b border-slate-800 flex items-center justify-between shrink-0 mb-3">
                      <div className="flex items-center gap-2.5">
                        <span className="text-[length:calc(clamp(1.25rem,1.75vw,2.3rem)*var(--tv-k,1))]">{brandEmoji}</span>
                        <div>
                          <h2 className={`text-[length:calc(clamp(1.05rem,1.45vw,2rem)*var(--tv-k,1))] font-black uppercase tracking-tight ${
                            clockStyle === 'pixel' ? 'text-emerald-400 font-mono tracking-widest' : 'text-amber-400'
                          }`}>
                            {clockStyle === 'pixel' ? '📖 PIXEL MENUKAART' : '📖 LIVE DIGITAL MENUKAART'}
                          </h2>
                          <p className={`text-[length:calc(clamp(0.7rem,0.88vw,1.15rem)*var(--tv-k,1))] font-medium ${clockStyle === 'pixel' ? 'text-emerald-400 font-mono' : 'text-slate-300'}`}>
                            {customBranding.realRestaurantMode ? brandTagline : 'Vers bereide gerechten & actuele prijzen'}
                          </p>
                        </div>
                      </div>
                      <span className={`text-[length:calc(clamp(0.68rem,0.85vw,1.1rem)*var(--tv-k,1))] px-3 py-1 rounded-full font-bold ${
                        clockStyle === 'pixel' ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40 font-mono' : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                      }`}>
                        {tvView === 'menu' && hasOrders ? 'Menu + Live Balie' : 'Afhaal & Restaurant'}
                      </span>
                    </div>

                    {isMenuFullWidth ? (
                      <div className="flex-1 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 overflow-hidden min-h-0">
                        {menuColumns.map((col, idx) => (
                          <div key={idx} className="bg-slate-950/60 rounded-2xl p-3.5 border border-slate-800/80 flex flex-col overflow-hidden min-h-0">
                            <div className="pb-2 border-b border-slate-900 shrink-0 space-y-1">
                              <span className={`px-2 py-0.5 rounded text-[length:calc(clamp(0.6rem,0.72vw,0.95rem)*var(--tv-k,1))] font-black border uppercase tracking-wider inline-block ${col.brandColor}`}>
                                {col.brand}
                              </span>
                              <h3 className="text-[length:calc(clamp(0.95rem,1.2vw,1.6rem)*var(--tv-k,1))] font-black text-amber-400 uppercase tracking-wider flex items-center gap-2">
                                <span>{col.icon}</span>
                                <span className="truncate">{col.title}</span>
                                <span className="text-slate-500 text-xs font-medium">({col.items.length})</span>
                              </h3>
                            </div>
                            <AutoScrollingColumn className="flex-1 space-y-2.5 pt-3 pr-1">
                              {col.items.length === 0 ? (
                                <p className="text-slate-500 text-sm font-bold py-4 text-center">Tijdelijk uitverkocht</p>
                              ) : (
                                col.items.map(p => (
                                  <div key={p.id} className="flex items-center justify-between border-b border-slate-900/50 pb-2 gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="text-[length:calc(clamp(1.05rem,1.4vw,1.85rem)*var(--tv-k,1))] shrink-0">{p.emoji || col.icon}</span>
                                      <p className="text-[length:calc(clamp(0.85rem,1.15vw,1.55rem)*var(--tv-k,1))] font-black text-white truncate">{p.name}</p>
                                    </div>
                                    <span className="font-mono text-[length:calc(clamp(0.88rem,1.18vw,1.55rem)*var(--tv-k,1))] font-black text-amber-300 shrink-0 tabular-nums">
                                      €{(p.onSale && p.salePrice > 0 ? p.salePrice : p.price).toFixed(2)}
                                    </span>
                                  </div>
                                ))
                              )}
                            </AutoScrollingColumn>
                          </div>
                        ))}
                      </div>
                    ) : (
                      (() => {
                        const isCompactSideMenu = menuColSpan === 'col-span-4';
                        const splitCol1 = customBranding.realRestaurantMode
                          ? brandProducts.slice(0, Math.ceil(brandProducts.length / 2))
                          : products.filter(p => p.id < 200 && (p.cat.includes('Burger') || p.cat.includes('Snack') || p.cat.includes('Meal')));
                        const splitCol2 = customBranding.realRestaurantMode
                          ? brandProducts.slice(Math.ceil(brandProducts.length / 2))
                          : products.filter(p => p.id >= 200 || p.cat.includes('Friet') || p.cat.includes('Drank') || p.cat.includes('Dessert'));

                        return (
                          <div className={`flex-1 grid ${isCompactSideMenu ? 'grid-cols-1' : 'grid-cols-2'} gap-3.5 overflow-hidden min-h-0`}>
                            <div className={`rounded-2xl p-3.5 border flex flex-col overflow-hidden min-h-0 ${
                              clockStyle === 'pixel' ? 'bg-slate-950 border-emerald-900/80 font-mono' : 'bg-slate-950/60 border-slate-800'
                            }`}>
                              <h4 className={`text-[length:calc(clamp(0.85rem,1.12vw,1.45rem)*var(--tv-k,1))] font-black uppercase tracking-wider pb-1.5 border-b border-slate-800 mb-2 ${
                                clockStyle === 'pixel' ? 'text-emerald-400 font-mono' : 'text-amber-400'
                              }`}>
                                {customBranding.realRestaurantMode ? `${brandEmoji} Menu (Deel 1)` : '🍔 Burgers & Snacks'}
                              </h4>
                              <AutoScrollingColumn className="flex-1 space-y-2.5">
                                {(isCompactSideMenu ? [...splitCol1, ...splitCol2] : splitCol1).map(p => (
                                  <div key={p.id} className={`flex items-center justify-between border-b border-slate-900/80 pb-2 gap-2 ${!p.inStock ? 'opacity-50' : ''}`}>
                                    <div className="min-w-0">
                                      <p className={`text-[length:calc(clamp(0.85rem,1.15vw,1.55rem)*var(--tv-k,1))] font-bold truncate ${
                                        !p.inStock ? 'line-through text-slate-400' : clockStyle === 'pixel' ? 'text-emerald-200 font-mono uppercase' : 'text-white'
                                      }`}>
                                        {p.emoji || brandEmoji} {p.name}
                                      </p>
                                      {!p.inStock && (
                                        <span className="text-[10px] font-black text-rose-400 bg-rose-950/80 px-1.5 py-0.5 rounded border border-rose-800 inline-block mt-0.5">
                                          UITVERKOCHT
                                        </span>
                                      )}
                                    </div>
                                    <span className={`font-mono text-[length:calc(clamp(0.88rem,1.18vw,1.55rem)*var(--tv-k,1))] font-black shrink-0 tabular-nums ${clockStyle === 'pixel' ? 'text-emerald-400' : 'text-amber-300'}`}>
                                      €{(p.onSale && p.salePrice > 0 ? p.salePrice : p.price).toFixed(2)}
                                    </span>
                                  </div>
                                ))}
                              </AutoScrollingColumn>
                            </div>

                            {!isCompactSideMenu && (
                              <div className={`rounded-2xl p-3.5 border flex flex-col overflow-hidden min-h-0 ${
                                clockStyle === 'pixel' ? 'bg-slate-950 border-emerald-900/80 font-mono' : 'bg-slate-950/60 border-slate-800'
                              }`}>
                                <h4 className={`text-[length:calc(clamp(0.85rem,1.12vw,1.45rem)*var(--tv-k,1))] font-black uppercase tracking-wider pb-1.5 border-b border-slate-800 mb-2 ${
                                  clockStyle === 'pixel' ? 'text-emerald-400 font-mono' : 'text-amber-400'
                                }`}>
                                  {customBranding.realRestaurantMode ? `${brandEmoji} Menu (Deel 2)` : '🥤 Frites & Dranken'}
                                </h4>
                                <AutoScrollingColumn className="flex-1 space-y-2.5">
                                  {splitCol2.map(p => (
                                    <div key={p.id} className={`flex items-center justify-between border-b border-slate-900/80 pb-2 gap-2 ${!p.inStock ? 'opacity-50' : ''}`}>
                                      <div className="min-w-0">
                                        <p className={`text-[length:calc(clamp(0.85rem,1.15vw,1.55rem)*var(--tv-k,1))] font-bold truncate ${
                                          !p.inStock ? 'line-through text-slate-400' : clockStyle === 'pixel' ? 'text-emerald-200 font-mono uppercase' : 'text-white'
                                        }`}>
                                          {p.emoji || brandEmoji} {p.name}
                                        </p>
                                        {!p.inStock && (
                                          <span className="text-[10px] font-black text-rose-400 bg-rose-950/80 px-1.5 py-0.5 rounded border border-rose-800 inline-block mt-0.5">
                                            UITVERKOCHT
                                          </span>
                                        )}
                                      </div>
                                      <span className={`font-mono text-[length:calc(clamp(0.88rem,1.18vw,1.55rem)*var(--tv-k,1))] font-black shrink-0 tabular-nums ${clockStyle === 'pixel' ? 'text-emerald-400' : 'text-amber-300'}`}>
                                        €{(p.onSale && p.salePrice > 0 ? p.salePrice : p.price).toFixed(2)}
                                      </span>
                                    </div>
                                  ))}
                                </AutoScrollingColumn>
                              </div>
                            )}
                          </div>
                        );
                      })()
                    )}
                  </div>
                )}
              </div>
            );
          })()}

        </div>

        {/* TV Bottom Marquee Bar */}
        {activeWidgets.ticker && (
          <footer 
            onClick={() => setShowNewsModal(true)}
            title="Klik om alle NOS nieuwsberichten en details te bekijken"
            className={`relative z-10 mt-3 bg-slate-950 border-2 border-slate-800 ${activeTheme.tickerHover} py-[calc(clamp(0.45rem,0.7vw,0.95rem)*var(--tv-k,1))] px-[calc(clamp(0.65rem,1vw,1.3rem)*var(--tv-k,1))] rounded-2xl flex items-center justify-between font-bold shrink-0 overflow-hidden shadow-2xl cursor-pointer transition group`}
          >
            <div className="flex items-center gap-2 px-3 py-1 bg-[#E3000F] text-white rounded-xl font-black shrink-0 shadow-lg group-hover:bg-rose-600 transition">
              <span className="w-2 h-2 rounded-full bg-white animate-ping" />
              <span className="text-[length:calc(clamp(0.75rem,1vw,1.25rem)*var(--tv-k,1))] font-black tracking-widest font-sans">NOS</span>
              <span className="text-[length:calc(clamp(0.65rem,0.8vw,1rem)*var(--tv-k,1))] bg-black/30 px-1.5 py-0.5 rounded text-rose-100 font-mono tracking-wider uppercase">
                {nosCategory}
              </span>
            </div>

            <div className="flex-1 overflow-hidden mx-4 relative h-[calc(clamp(1.5rem,2.2vw,2.9rem)*var(--tv-k,1))] flex items-center">
              {(() => {
                const totalChars = nosHeadlines.join(' ').length;
                const baseSpeed = newsConfigState.speedSeconds || 22;
                const headlineDuration = Math.max(18, Math.round((totalChars / 9) * (baseSpeed / 22)));

                const renderHeadlineSet = (suffix: string) => (
                  <div className="flex items-center gap-10 pr-10 shrink-0 text-[length:calc(clamp(0.9rem,1.3vw,1.75rem)*var(--tv-k,1))]">
                    {nosHeadlines.map((headline, idx) => {
                      const isWeather = headline.includes('WEERBERICHT');
                      const isAlert = headline.startsWith('🚨');
                      return (
                        <span key={`${suffix}_${idx}`} className="flex items-center gap-2.5 shrink-0">
                          {isAlert ? (
                            <span className="px-2 py-0.5 bg-amber-500 text-slate-950 font-black rounded text-[0.75em] uppercase">
                              SPOED
                            </span>
                          ) : (
                            <span className="text-rose-500 font-black">●</span>
                          )}
                          <span className={`transition-colors font-bold ${
                            isAlert
                              ? 'text-amber-300 font-black'
                              : isWeather 
                              ? 'text-sky-300 font-black' 
                              : clockStyle === 'pixel' 
                              ? 'text-emerald-300 font-mono' 
                              : 'text-slate-100 group-hover:text-white'
                          }`}>
                            {headline}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                );

                return (
                  <div 
                    className={`whitespace-nowrap inline-flex items-center w-max ${newsConfigState.paused ? '' : 'animate-marquee'}`}
                    style={{ animationDuration: `${headlineDuration}s` }}
                  >
                    {renderHeadlineSet('setA')}
                    {renderHeadlineSet('setB')}
                  </div>
                );
              })()}
            </div>

            <div className="text-amber-400 font-mono font-black shrink-0 px-2 text-[length:calc(clamp(0.75rem,1vw,1.25rem)*var(--tv-k,1))] tabular-nums">
              NOS LIVE • {timeStr}
            </div>
          </footer>
        )}

        {pers.customFooterNote.trim() && (
          <div className={`relative z-10 mt-2 px-4 py-1.5 rounded-xl border ${activeTheme.panelBorder} ${activeTheme.panelBg} text-center text-[length:calc(clamp(0.72rem,0.92vw,1.2rem)*var(--tv-k,1))] font-bold text-slate-200 shrink-0`}>
            {pers.customFooterNote.trim()}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // STANDARD VIEW (WITH TOOLBAR & SETTINGS)
  // =========================================================================
  return (
    <div 
      id="werkdonalds-pickup-root"
      onClick={() => {
        if (!isAudioUnlocked) {
          AudioFX.unlock();
          setIsAudioUnlocked(true);
        }
      }}
      className={`flex-1 min-h-0 flex flex-col overflow-hidden select-none relative bg-slate-950 p-3 sm:p-5 ${
        isEmbedMode ? 'h-screen' : ''
      }`}
    >
      {/* Control Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div>
          <h1 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
            <Tv className={`w-5 h-5 sm:w-6 sm:h-6 ${isKoekploeg ? 'text-amber-400' : 'text-blue-400'}`} />
            <span>{brandTitle} Afhaalscherm</span>
            {isEmbedMode && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-black uppercase tracking-wider">
                Live Widget
              </span>
            )}
          </h1>
          {!isEmbedMode && (
            <p className="text-xs text-slate-400">
              Live omroep en afhaalscherm · Bezorgingen worden automatisch gefilterd en niet omgeroepen.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Audio Unlock / Status Button */}
          <button
            onClick={() => handleUnlockAndTest(1002, 'Tafel 4')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition shadow-sm ${
              isAudioUnlocked 
                ? 'bg-emerald-950/40 hover:bg-emerald-900/40 text-emerald-300 border-emerald-800/80'
                : 'bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-400 animate-pulse font-black'
            }`}
            title="Klik om audio en spraaksynthese direct te ontgrendelen en te testen"
          >
            <Volume2 className="w-4 h-4 text-emerald-400" />
            <span>{isAudioUnlocked ? '🔊 Geluid Actief' : '⚡ Klik: Activeer Geluid'}</span>
          </button>

          {!isEmbedMode && (
            <>
              {/* Test Voice Button */}
              <button
                onClick={() => handleUnlockAndTest(1001, 'Jan')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                title="Test TTS omroep direct"
              >
                <Play className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                <span>Test Omroep</span>
              </button>

              {/* Copy Home-Screens Web Embed URL */}
              <button
                type="button"
                onClick={() => {
                  const baseUrl = `${window.location.origin}${window.location.pathname}`;
                  const widgetUrl = `${baseUrl}?screen=afhaal&embed=1`;
                  navigator.clipboard?.writeText(widgetUrl).then(
                    () => showToast(`Widget URL gekopieerd: ${widgetUrl}`, 'success'),
                    () => showToast(`Gebruik deze URL: ${widgetUrl}`, 'info')
                  );
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/30 transition"
                title="Kopieer minimale widget URL (alleen Wordt bereid en Gereed om af te halen)"
              >
                <Link className="w-3.5 h-3.5" />
                <span>Widget URL</span>
              </button>
            </>
          )}

          {/* Fullscreen TV Mode */}
          <button
            onClick={handleToggleTvMode}
            className={`flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-black shadow-lg transition active:scale-95 ${
              isKoekploeg
                ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-amber-500/20'
                : 'bg-blue-600 hover:bg-blue-500 text-white shadow-blue-600/20'
            }`}
          >
            <Maximize2 className="w-4 h-4" />
            <span>{isEmbedMode ? 'TV Bord' : 'Start TV Modus'}</span>
          </button>
        </div>
      </div>

      {/* Live Visual Spoken Announcement Banner */}
      {activeAnnouncement && (
        <div className="my-2 p-3 sm:p-4 rounded-2xl bg-gradient-to-r from-amber-500/20 via-emerald-500/20 to-blue-500/20 border-2 border-emerald-400/80 text-white shadow-2xl flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500 text-slate-950 flex items-center justify-center font-black animate-bounce shadow-lg">
              <Megaphone className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-emerald-300 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  Live Omroep Luidspreker
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-700">
                  Bestelling #{activeAnnouncement.orderNo}
                </span>
              </div>
              <p className="text-sm sm:text-base font-black text-white mt-0.5">
                "{activeAnnouncement.text}"
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => handleUnlockAndTest(Number(activeAnnouncement.orderNo))}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow"
            >
              <Play className="w-3.5 h-3.5 fill-slate-950" />
              <span>Herhaal</span>
            </button>
            <button
              onClick={() => setActiveAnnouncement(null)}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content: 2-Column Fastfood Board */}
      {pickupClosed ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
          <div className="w-20 h-20 rounded-3xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 mb-4 text-4xl shadow-2xl">
            🔴
          </div>
          <h2 className="text-2xl sm:text-4xl font-black text-white">AFHAALBALIE MOMENTEEL GESLOTEN</h2>
          <p className="text-slate-400 text-sm mt-2 max-w-md">
            De keuken en afhaalbalie zijn op dit moment gesloten. Tot ziens bij {brandTitle}!
          </p>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col gap-4 pt-3 overflow-hidden">
          
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6 overflow-y-auto md:overflow-hidden custom-scroll">
            
            {/* COLUMN 1: WORDT BEREID */}
            <div className="flex flex-col min-h-[340px] md:min-h-0 bg-slate-900/90 border border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl overflow-hidden">
              <div className="flex items-center justify-between pb-3.5 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center shadow-inner">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl sm:text-2xl font-black text-amber-400 flex items-center gap-2">
                      <span>⏳ Wordt bereid</span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono font-black border border-amber-500/30">
                        {prepOrders.length}
                      </span>
                    </h2>
                    <span className="text-xs text-slate-400">Onze keuken bereidt je bestelling vers</span>
                  </div>
                </div>
              </div>

              <AutoScrollContainer className="flex-1 pt-4 space-y-6">
                {/* SUBSECTION 0: WACHTEN OP BEREIDING */}
                <div>
                  <h3 className="text-xs font-black text-slate-300 uppercase tracking-widest flex items-center gap-2 mb-3">
                    <span className="w-2 h-2 bg-slate-400 rounded-full animate-pulse" />
                    ⏳ Wachten op Bereiding ({waitingOrders.length})
                  </h3>
                  {waitingOrders.length === 0 ? (
                    <p className="py-2.5 px-3.5 rounded-xl bg-slate-950/40 text-slate-500 text-xs font-bold border border-dashed border-slate-800">
                      Geen bestellingen wachten op bereiding
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {waitingOrders.map(o => {
                        const meta = getStatusMeta(o.status);
                        const displayName = o.identifier || (o.orderType === 'dine_in' ? 'Tafel' : 'Afhaal');

                        return (
                          <div
                            key={o.no}
                            onClick={() => setTrackedOrderNo(o.no)}
                            className="p-3.5 rounded-2xl bg-slate-950 border-2 border-dashed border-slate-700/80 text-left shadow-inner flex flex-col justify-between hover:border-slate-500 transition cursor-pointer group"
                            title="Klik om status te bekijken"
                          >
                            <div>
                              <div className="flex items-center justify-between">
                                <span className="font-mono font-black text-2xl sm:text-3xl text-slate-200 group-hover:scale-105 transition-transform">
                                  #{o.no}
                                </span>
                                <span className="text-sm">
                                  {o.orderType === 'dine_in' ? '🍽️' : '🛍️'}
                                </span>
                              </div>

                              <div className="mt-1 font-bold text-xs text-slate-300 truncate" title={displayName}>
                                voor {displayName}
                              </div>
                            </div>

                            <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between">
                              <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1 truncate">
                                <span>{meta.emoji}</span>
                                <span className="truncate">{meta.shortLabel || 'In wachtrij'}</span>
                              </span>
                              <span className="text-[10px] text-slate-500 font-mono">
                                {o.time}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* SUBSECTION 1: BEREIDEN */}
                <div>
                  <h3 className="text-xs font-black text-amber-400 uppercase tracking-widest flex items-center gap-2 mb-3">
                    <span className="w-2 h-2 bg-amber-400 rounded-full animate-ping" />
                    🍳 Wordt Bereid ({preparingOrders.length})
                  </h3>
                  {preparingOrders.length === 0 ? (
                    <p className="py-2.5 px-3.5 rounded-xl bg-slate-950/40 text-slate-500 text-xs font-bold border border-dashed border-slate-800">
                      Geen bestellingen in bereiding
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {preparingOrders.map(o => {
                        const meta = getStatusMeta(o.status);
                        const displayName = o.identifier || (o.orderType === 'dine_in' ? 'Tafel' : 'Afhaal');

                        return (
                          <div
                            key={o.no}
                            onClick={() => setTrackedOrderNo(o.no)}
                            className="p-3.5 rounded-2xl bg-slate-950 border-2 border-dashed border-amber-500/40 text-left shadow-inner flex flex-col justify-between hover:border-amber-400 transition cursor-pointer group"
                            title="Klik om status te bekijken"
                          >
                            <div>
                              <div className="flex items-center justify-between">
                                <span className="font-mono font-black text-2xl sm:text-3xl text-amber-300 group-hover:scale-105 transition-transform">
                                  #{o.no}
                                </span>
                                <span className="text-sm">
                                  {o.orderType === 'dine_in' ? '🍽️' : '🛍️'}
                                </span>
                              </div>

                              <div className="mt-1 font-bold text-xs text-slate-200 truncate" title={displayName}>
                                voor {displayName}
                              </div>
                            </div>

                            <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between">
                              <span className="text-[10px] font-bold text-amber-400/90 flex items-center gap-1 truncate">
                                  <span>{meta.emoji}</span>
                                  <span className="truncate">{meta.shortLabel}</span>
                              </span>
                              <span className="text-[10px] text-slate-500 font-mono">
                                {o.time}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* SUBSECTION 2: INPAKKEN */}
                <div>
                  <h3 className="text-xs font-black text-blue-400 uppercase tracking-widest flex items-center gap-2 mb-3">
                    <span className="w-2 h-2 bg-blue-400 rounded-full animate-pulse" />
                    📦 Wordt Ingepakt ({packingOrders.length})
                  </h3>
                  {packingOrders.length === 0 ? (
                    <p className="py-2.5 px-3.5 rounded-xl bg-slate-950/40 text-slate-500 text-xs font-bold border border-dashed border-slate-800">
                      Geen bestellingen die worden ingepakt
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {packingOrders.map(o => {
                        const meta = getStatusMeta(o.status);
                        const displayName = o.identifier || (o.orderType === 'dine_in' ? 'Tafel' : 'Afhaal');

                        return (
                          <div
                            key={o.no}
                            onClick={() => setTrackedOrderNo(o.no)}
                            className="p-3.5 rounded-2xl bg-slate-950 border-2 border-dashed border-blue-500/40 text-left shadow-inner flex flex-col justify-between hover:border-blue-400 transition cursor-pointer group"
                            title="Klik om status te bekijken"
                          >
                            <div>
                              <div className="flex items-center justify-between">
                                <span className="font-mono font-black text-2xl sm:text-3xl text-blue-300 group-hover:scale-105 transition-transform">
                                  #{o.no}
                                </span>
                                <span className="text-sm">
                                  {o.orderType === 'dine_in' ? '🍽️' : '🛍️'}
                                </span>
                              </div>

                              <div className="mt-1 font-bold text-xs text-slate-200 truncate" title={displayName}>
                                voor {displayName}
                              </div>
                            </div>

                            <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between">
                              <span className="text-[10px] font-bold text-blue-400/90 flex items-center gap-1 truncate">
                                  <span>{meta.emoji}</span>
                                  <span className="truncate">{meta.shortLabel}</span>
                              </span>
                              <span className="text-[10px] text-slate-500 font-mono">
                                {o.time}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </AutoScrollContainer>
            </div>

            {/* COLUMN 2: GEREED OM AF TE HALEN */}
            <div className="flex flex-col min-h-[340px] md:min-h-0 bg-slate-900 border-2 border-emerald-500/50 rounded-3xl p-4 sm:p-6 shadow-2xl overflow-hidden ring-1 ring-emerald-500/30">
              <div className="flex items-center justify-between pb-3.5 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shadow-inner">
                    <BellRing className="w-5 h-5 animate-bounce" />
                  </div>
                  <div>
                    <h2 className="text-xl sm:text-2xl font-black text-emerald-400 flex items-center gap-2">
                      <span>🔔 Gereed om af te halen</span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono font-black border border-emerald-500/30">
                        {readyOrders.length}
                      </span>
                    </h2>
                    <span className="text-xs text-slate-400">Kom nu naar de balie met je nummer</span>
                  </div>
                </div>

                <div className="hidden sm:flex items-center gap-1 text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/30">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Afhalen bij balie</span>
                </div>
              </div>

              <AutoScrollContainer className="flex-1 pt-4">
                {readyOrders.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-600 font-bold text-sm">
                    <span className="text-3xl mb-1">✨</span>
                    <span>Nog geen bestellingen gereed</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-3.5">
                    {readyOrders.map(o => {
                      const displayName = o.identifier || (o.orderType === 'dine_in' ? 'Tafel' : 'Afhaal');

                      return (
                        <div
                          key={o.no}
                          onClick={() => setTrackedOrderNo(o.no)}
                          className="p-4 rounded-2xl bg-gradient-to-br from-emerald-950/80 to-slate-950 border-2 border-emerald-400 text-left shadow-lg shadow-emerald-500/15 flex flex-col justify-between hover:scale-[1.02] transition cursor-pointer group animate-in fade-in"
                          title="Klik om live status pop-up te bekijken"
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-black text-3xl sm:text-4xl text-emerald-300 group-hover:text-emerald-200 tracking-tight">
                                #{o.no}
                              </span>
                              <span className="w-3 h-3 rounded-full bg-emerald-400 animate-ping" />
                            </div>

                            <div className="mt-2 font-black text-sm text-white truncate" title={displayName}>
                              voor <span className="text-emerald-300">{displayName}</span>
                            </div>
                            
                            <p className="text-[11px] text-emerald-400/90 font-bold mt-0.5">
                              ✓ Is gereed om af te halen
                            </p>
                          </div>

                          <div className="mt-3 pt-2 border-t border-emerald-500/30 flex items-center justify-between text-xs text-emerald-300 font-bold">
                            <span className="flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Meld je bij de balie</span>
                            </span>
                            <span className="text-[10px] text-emerald-400/80 font-mono">
                              {o.time}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </AutoScrollContainer>
            </div>

          </div>

          {/* Bottom Fastfood Ticker Banner */}
          {activeWidgets.ticker && (
            <div className={`px-4 py-2.5 rounded-2xl border flex items-center justify-between text-xs transition ${
              clockStyle === 'pixel' 
                ? 'bg-slate-950 border-emerald-500/60 text-emerald-300 font-mono shadow-[0_0_20px_rgba(34,197,94,0.2)]'
                : clockStyle === 'neon'
                ? 'bg-slate-900/90 border-amber-500/50 text-amber-300 font-sans shadow-[0_0_20px_rgba(245,158,11,0.2)]'
                : 'bg-slate-950 border-slate-800 text-slate-400'
            }`}>
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full animate-pulse ${clockStyle === 'pixel' ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                <span className="font-bold text-white">{brandTitle} Live Afhaal Service</span>
                <span className="hidden md:inline opacity-80">| Bestel via Kassa of Kiosk | Eet smakelijk!</span>
              </div>

              <div className="font-mono font-bold">
                {timeStr}
              </div>
            </div>
          )}

        </div>
      )}

      {/* TV SETUP POPUP MODAL */}
      {showTvSetupModal && (
        <div className="fixed inset-0 z-[100] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200 overflow-y-auto">
          <div className="bg-slate-900 border-2 border-slate-700 rounded-3xl max-w-xl w-full p-6 shadow-2xl text-white space-y-6 my-auto max-h-[90vh] overflow-y-auto custom-scrollbar">
            
            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center text-2xl font-black shrink-0">
                  📺
                </div>
                <div>
                  <h2 className="text-xl font-black text-white">TV Studio &amp; Home Layout Builder</h2>
                  <p className="text-xs text-slate-400">Kies een preset of stel je eigen TV scherm &amp; thema samen</p>
                </div>
              </div>
              <button
                onClick={() => setShowTvSetupModal(false)}
                className="p-2 text-slate-400 hover:text-white rounded-xl bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Section 1: Presets Gallery */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black uppercase tracking-wider text-amber-400 block">
                  1. Kies een TV Layout Preset
                </label>
                <span className="text-[10px] font-bold text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-500/30">
                  ☁️ Firebase Synchroon
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {savedPresets.map(preset => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyPreset(preset)}
                    className="p-3 rounded-2xl border-2 border-slate-800 bg-slate-950/80 hover:border-amber-500/60 hover:bg-slate-800/80 transition text-left flex flex-col justify-between group"
                  >
                    <div>
                      <p className="font-black text-xs text-white group-hover:text-amber-300">{preset.name}</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        {preset.clockStyle === 'pixel' ? '👾 Pixel LED' : preset.clockStyle === 'neon' ? '⚡ Cyber Neon' : '🏛️ Klassiek'} · {preset.tvView}
                      </p>
                    </div>
                    <span className="text-[10px] text-amber-400 font-bold mt-2 underline">Toepassen ➔</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Section 2: Clock & Theme Style */}
            <div className="space-y-3 pt-2 border-t border-slate-800">
              <label className="text-xs font-black uppercase tracking-wider text-amber-400 block">
                2. Kies Klok &amp; Widget Thema
              </label>
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSelectClockStyle('pixel')}
                  className={`p-2.5 rounded-2xl border-2 text-center transition ${
                    clockStyle === 'pixel'
                      ? 'bg-emerald-950 border-emerald-400 text-emerald-300 font-black shadow-lg shadow-emerald-500/20'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                  }`}
                >
                  <span className="text-xl block">👾</span>
                  <span className="text-xs font-bold block mt-1">Pixel Matrix</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectClockStyle('neon')}
                  className={`p-2.5 rounded-2xl border-2 text-center transition ${
                    clockStyle === 'neon'
                      ? 'bg-amber-950 border-amber-400 text-amber-300 font-black shadow-lg shadow-amber-500/20'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                  }`}
                >
                  <span className="text-xl block">⚡</span>
                  <span className="text-xs font-bold block mt-1">Cyber Neon</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectClockStyle('classic')}
                  className={`p-2.5 rounded-2xl border-2 text-center transition ${
                    clockStyle === 'classic'
                      ? 'bg-slate-800 border-slate-400 text-white font-black shadow-lg'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
                  }`}
                >
                  <span className="text-xl block">🏛️</span>
                  <span className="text-xs font-bold block mt-1">Klassiek</span>
                </button>
              </div>

              {/* Quick TV Size & Color Theme */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold text-slate-300 block">📺 TV Grootte / Schaal:</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([
                      { id: 'auto', label: 'Auto (Responsief)' },
                      { id: 'compact', label: 'Monitor / Compact' },
                      { id: 'tv_large', label: 'Grote TV (43"-55")' },
                      { id: 'tv_xl', label: 'Extra Groot (65"+)' },
                    ] as Array<{ id: TvScaleMode; label: string }>).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleUpdatePersonalization({ tvScale: opt.id })}
                        className={`px-2.5 py-2 rounded-xl border text-[11px] font-bold transition ${
                          pers.tvScale === opt.id
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                            : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold text-slate-300 block">🎨 Kleurthema:</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([
                      { id: 'midnight', label: 'Midnight' },
                      { id: 'obsidian', label: 'Obsidian' },
                      { id: 'emerald', label: 'Emerald' },
                      { id: 'amber', label: 'Goud/Amber' },
                      { id: 'crimson', label: 'Crimson' },
                      { id: 'brand', label: 'Merkstijl' },
                    ] as Array<{ id: TvColorTheme; label: string }>).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleUpdatePersonalization({ colorTheme: opt.id })}
                        className={`px-2 py-2 rounded-xl border text-[11px] font-bold transition ${
                          pers.colorTheme === opt.id
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <p className="text-[10px] text-slate-400">
                Tip: In <span className="text-amber-300 font-bold">TV Beheer → Personalisatie &amp; TV Grootte</span> stel je ook eigen titels, welkomstbanner, Dagdeal en lettergrootte van nummers in.
              </p>
              <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  TV-profiel ID (voor aparte bediening in TV Beheer)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={tvDeviceId}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      setTvDeviceId(val);
                      try {
                        if (val) localStorage.setItem('wd_tv_device_id', val);
                        else localStorage.removeItem('wd_tv_device_id');
                      } catch {}
                    }}
                    placeholder="Leeg = volg Alle TV's (of typ bijv. tv-bar)"
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:border-cyan-400 outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Section 3: TV Scherm Modus & Indeling */}
            <div className="space-y-3 pt-2 border-t border-slate-800">
              <label className="text-xs font-black uppercase tracking-wider text-amber-400 block">
                3. Kies Scherm Weergave Modus
              </label>

              {/* View Mode Selector: Split, Pickup Full, Menu Full */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTvView('split');
                    setAutoRotate(false);
                    syncTvConfigUpdate({ tvView: 'split', autoRotate: false });
                  }}
                  className={`p-2.5 rounded-2xl border-2 text-center transition ${
                    tvView === 'split' && !autoRotate
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-black shadow-lg'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <span className="text-xl block">⚡</span>
                  <span className="text-xs font-bold block mt-1">Splitscreen</span>
                  <span className="text-[9px] text-slate-400 block mt-0.5">Afhaal + Menukaart</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTvView('pickup');
                    setAutoRotate(false);
                    syncTvConfigUpdate({ tvView: 'pickup', autoRotate: false });
                  }}
                  className={`p-2.5 rounded-2xl border-2 text-center transition ${
                    tvView === 'pickup' && !autoRotate
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 font-black shadow-lg'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <span className="text-xl block">🛍️</span>
                  <span className="text-xs font-bold block mt-1">Afhaal Focus</span>
                  <span className="text-[9px] text-slate-400 block mt-0.5">Balie + Widgets</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTvView('menu');
                    setAutoRotate(false);
                    syncTvConfigUpdate({ tvView: 'menu', autoRotate: false });
                  }}
                  className={`p-2.5 rounded-2xl border-2 text-center transition ${
                    tvView === 'menu' && !autoRotate
                      ? 'bg-blue-500/20 border-blue-400 text-blue-300 font-black shadow-lg'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  <span className="text-xl block">🍔</span>
                  <span className="text-xs font-bold block mt-1">Menu Focus</span>
                  <span className="text-[9px] text-slate-400 block mt-0.5">Menu + Widgets</span>
                </button>
              </div>

              {/* Auto-Rotate Toggle */}
              <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between">
                <div>
                  <span className="text-xs font-black text-white block">🔄 Auto-Wisselen Schermen</span>
                  <span className="text-[10px] text-slate-400 block">Wisselt automatisch om de 15s tussen Afhaal &amp; Menu</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !autoRotate;
                    const nextView = next && tvView === 'split' ? 'pickup' : tvView;
                    setAutoRotate(next);
                    if (nextView !== tvView) setTvView(nextView);
                    syncTvConfigUpdate({ autoRotate: next, tvView: nextView });
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black transition ${
                    autoRotate ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {autoRotate ? 'AAN ✓' : 'UIT ✗'}
                </button>
              </div>

              {/* Layout Ratio Selector for Splitscreen */}
              {tvView === 'split' && (
                <div className="space-y-1.5 pt-1">
                  <span className="text-[11px] font-bold text-slate-300 block">Splitscreen Verhouding (Ratio):</span>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLayoutRatio('split_50');
                        syncTvConfigUpdate({ layout: 'split_50' });
                      }}
                      className={`p-2 rounded-xl border text-center transition ${
                        layoutRatio === 'split_50' ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-bold' : 'bg-slate-950/60 border-slate-800 text-slate-400'
                      }`}
                    >
                      <span className="text-[11px] block font-mono font-black">50 / 50</span>
                      <span className="text-[10px] block opacity-80">Gelijkmatig</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setLayoutRatio('menu_focus');
                        syncTvConfigUpdate({ layout: 'menu_focus' });
                      }}
                      className={`p-2 rounded-xl border text-center transition ${
                        layoutRatio === 'menu_focus' ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-bold' : 'bg-slate-950/60 border-slate-800 text-slate-400'
                      }`}
                    >
                      <span className="text-[11px] block font-mono font-black">30 / 70</span>
                      <span className="text-[10px] block opacity-80">Menu Focus</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setLayoutRatio('pickup_focus');
                        syncTvConfigUpdate({ layout: 'pickup_focus' });
                      }}
                      className={`p-2 rounded-xl border text-center transition ${
                        layoutRatio === 'pickup_focus' ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-bold' : 'bg-slate-950/60 border-slate-800 text-slate-400'
                      }`}
                    >
                      <span className="text-[11px] block font-mono font-black">70 / 30</span>
                      <span className="text-[10px] block opacity-80">Afhaal Focus</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Widgets Toggles Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleWidget('prep')}
                  className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition ${
                    activeWidgets.prep ? 'bg-amber-500/20 border-amber-400 text-white' : 'bg-slate-950/60 border-slate-800 text-slate-500'
                  }`}
                >
                  <span className="text-xs font-bold">⏳ Wordt Bereid</span>
                  {activeWidgets.prep ? <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" /> : <X className="w-3.5 h-3.5 text-slate-600 shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleWidget('ready')}
                  className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition ${
                    activeWidgets.ready ? 'bg-emerald-500/20 border-emerald-400 text-white' : 'bg-slate-950/60 border-slate-800 text-slate-500'
                  }`}
                >
                  <span className="text-xs font-bold">🔔 Klaar Balie</span>
                  {activeWidgets.ready ? <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <X className="w-3.5 h-3.5 text-slate-600 shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleWidget('menu')}
                  className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition ${
                    activeWidgets.menu ? 'bg-blue-500/20 border-blue-400 text-white' : 'bg-slate-950/60 border-slate-800 text-slate-500'
                  }`}
                >
                  <span className="text-xs font-bold">🍔 Live Menukaart</span>
                  {activeWidgets.menu ? <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" /> : <X className="w-3.5 h-3.5 text-slate-600 shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleWidget('deal')}
                  className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition ${
                    activeWidgets.deal ? 'bg-rose-500/20 border-rose-400 text-white' : 'bg-slate-950/60 border-slate-800 text-slate-500'
                  }`}
                >
                  <span className="text-xs font-bold">🔥 Dagdeal Promo</span>
                  {activeWidgets.deal ? <Check className="w-3.5 h-3.5 text-rose-400 shrink-0" /> : <X className="w-3.5 h-3.5 text-slate-600 shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleWidget('waitTime')}
                  className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition ${
                    activeWidgets.waitTime ? 'bg-cyan-500/20 border-cyan-400 text-white' : 'bg-slate-950/60 border-slate-800 text-slate-500'
                  }`}
                >
                  <span className="text-xs font-bold">🛵 Bezorg-ETA &amp; Rij</span>
                  {activeWidgets.waitTime ? <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> : <X className="w-3.5 h-3.5 text-slate-600 shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleWidget('stats')}
                  className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition ${
                    activeWidgets.stats ? 'bg-indigo-500/20 border-indigo-400 text-white' : 'bg-slate-950/60 border-slate-800 text-slate-500'
                  }`}
                >
                  <span className="text-xs font-bold">📊 Statistieken</span>
                  {activeWidgets.stats ? <Check className="w-3.5 h-3.5 text-indigo-400 shrink-0" /> : <X className="w-3.5 h-3.5 text-slate-600 shrink-0" />}
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleWidget('ticker')}
                  className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition ${
                    activeWidgets.ticker ? 'bg-purple-500/20 border-purple-400 text-white' : 'bg-slate-950/60 border-slate-800 text-slate-500'
                  }`}
                >
                  <span className="text-xs font-bold">💬 NOS Ticker</span>
                  {activeWidgets.ticker ? <Check className="w-3.5 h-3.5 text-purple-400 shrink-0" /> : <X className="w-3.5 h-3.5 text-slate-600 shrink-0" />}
                </button>
              </div>
            </div>

            {/* Section 4: Opslaan in Firebase */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <label className="text-xs font-black uppercase tracking-wider text-amber-400 block">
                4. Opslaan als Preset in Firebase Cloud
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={presetNameInput}
                  onChange={e => setPresetNameInput(e.target.value)}
                  placeholder="Bijv. Vrijdag Drukte TV"
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-2xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 font-bold"
                />
                <button
                  type="button"
                  onClick={handleSaveCustomPresetToFirestore}
                  className="px-4 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 font-black text-xs transition flex items-center gap-1.5 shrink-0"
                >
                  <span>💾 Opslaan in Firebase</span>
                </button>
              </div>
            </div>

            {/* Section 5: Linux / Home-Screens Web Embed URLs */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <label className="text-xs font-black uppercase tracking-wider text-cyan-400 block">
                5. Web Embed URL voor Widgets &amp; TV Schermen
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}${window.location.pathname}?screen=afhaal&embed=1`;
                    navigator.clipboard?.writeText(url).then(
                      () => showToast('Afhaal Widget URL gekopieerd!', 'success'),
                      () => showToast(url, 'info')
                    );
                  }}
                  className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-emerald-500/40 text-left transition flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-black text-emerald-300">📋 Minimale Afhaal-Widget</div>
                    <div className="text-[10px] font-mono text-slate-400 truncate">Alleen Wordt bereid &amp; Gereed</div>
                  </div>
                  <Link className="w-4 h-4 text-emerald-400 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}${window.location.pathname}?screen=afhaal&tv=1&fulltv=1&embed=1`;
                    navigator.clipboard?.writeText(url).then(
                      () => showToast('Volledig TV Bord URL gekopieerd!', 'success'),
                      () => showToast(url, 'info')
                    );
                  }}
                  className="p-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-cyan-500/40 text-left transition flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-black text-cyan-300">📺 Volledig TV Bord (Menu + Klok)</div>
                    <div className="text-[10px] font-mono text-slate-400 truncate">?screen=afhaal&amp;tv=1&amp;fulltv=1&amp;embed=1</div>
                  </div>
                  <Link className="w-4 h-4 text-cyan-400 shrink-0" />
                </button>
              </div>
            </div>

            {/* Start Action Button */}
            <button
              type="button"
              onClick={() => {
                setShowTvSetupModal(false);
                setIsTvMode(true);
                AudioFX.unlock();
                setIsAudioUnlocked(true);
                const elem = document.getElementById('werkdonalds-tv-mode-root') || document.documentElement;
                if (elem && elem.requestFullscreen) {
                  elem.requestFullscreen().catch(() => {});
                }
              }}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-black text-sm sm:text-base uppercase tracking-wider shadow-xl shadow-amber-500/20 transition active:scale-98 flex items-center justify-center gap-2"
            >
              <Maximize2 className="w-5 h-5" />
              <span>🚀 Start TV Scherm in Volledig Scherm</span>
            </button>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* NOS LIVE NIEUWS OVERZICHT MODAL */}
      {/* ========================================================================= */}
      {showNewsModal && (
        <div className="fixed inset-0 z-[9999] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border-2 border-rose-500/50 rounded-3xl p-6 max-w-3xl w-full shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-600/20 border border-rose-500/40 text-rose-400 flex items-center justify-center font-black text-xl shadow">
                  🔴
                </div>
                <div>
                  <h2 className="text-xl font-black text-white flex items-center gap-2">
                    <span>NOS LIVE NIEUWS OVERZICHT</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 font-mono">
                      Realtime RSS
                    </span>
                  </h2>
                  <p className="text-xs text-slate-400">Laatste nieuwsartikelen &amp; weerbericht in Nederland</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowNewsModal(false)}
                className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Category Selector Tabs */}
            <div className="grid grid-cols-4 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => { setNosCategory('general'); syncTvConfigUpdate({ category: 'general' }); }}
                className={`py-2 px-3 rounded-xl border text-xs font-black transition flex items-center justify-center gap-1.5 ${
                  nosCategory === 'general' ? 'bg-rose-600 border-rose-500 text-white shadow' : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                <span>📰 Algemeen</span>
              </button>

              <button
                type="button"
                onClick={() => { setNosCategory('sport'); syncTvConfigUpdate({ category: 'sport' }); }}
                className={`py-2 px-3 rounded-xl border text-xs font-black transition flex items-center justify-center gap-1.5 ${
                  nosCategory === 'sport' ? 'bg-amber-600 border-amber-500 text-white shadow' : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                <span>⚽ Sport</span>
              </button>

              <button
                type="button"
                onClick={() => { setNosCategory('tech'); syncTvConfigUpdate({ category: 'tech' }); }}
                className={`py-2 px-3 rounded-xl border text-xs font-black transition flex items-center justify-center gap-1.5 ${
                  nosCategory === 'tech' ? 'bg-sky-600 border-sky-500 text-white shadow' : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                <span>💻 Economie &amp; Tech</span>
              </button>

              <button
                type="button"
                onClick={() => { setNosCategory('binnenland'); syncTvConfigUpdate({ category: 'binnenland' }); }}
                className={`py-2 px-3 rounded-xl border text-xs font-black transition flex items-center justify-center gap-1.5 ${
                  nosCategory === 'binnenland' ? 'bg-emerald-600 border-emerald-500 text-white shadow' : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                <span>🇳🇱 Binnenland</span>
              </button>
            </div>

            {/* Weather Banner */}
            <div className="p-3 rounded-2xl bg-gradient-to-r from-sky-950 to-slate-950 border border-sky-500/40 text-sky-300 flex items-center justify-between text-xs shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-xl animate-bounce">🌤️</span>
                <div>
                  <span className="font-black block uppercase text-[10px] opacity-80">ACTUEEL WEER NEDERLAND</span>
                  <span className="font-bold">{weatherLabel}</span>
                </div>
              </div>
              <span className={`px-2.5 py-1 rounded-xl text-[10px] font-mono font-black border ${
                nosIsLive ? 'bg-emerald-900/50 border-emerald-400/40 text-emerald-300' : 'bg-sky-900/60 border-sky-400/40 text-sky-200'
              }`}>
                {nosIsLive ? 'NOS RSS Live' : 'KNMI / Fallback'}
              </span>
            </div>

            {/* Articles List */}
            <div className="flex-1 overflow-y-auto custom-scroll space-y-2.5 pr-1">
              {newsArticles.length === 0 ? (
                <div className="text-center py-8 text-slate-500 font-bold text-xs">
                  Aan het laden van live nieuwsberichten...
                </div>
              ) : (
                newsArticles.map((art, idx) => (
                  <div key={idx} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 hover:border-rose-500/50 transition group flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-black text-white group-hover:text-rose-300 transition">
                        {art.title}
                      </h3>
                      {art.pubDate && (
                        <span className="text-[10px] font-mono text-slate-400 shrink-0 bg-slate-900 px-2 py-0.5 rounded-lg border border-slate-800">
                          {art.pubDate}
                        </span>
                      )}
                    </div>

                    {art.description && (
                      <p className="text-xs text-slate-400 line-clamp-2">
                        {art.description}
                      </p>
                    )}

                    <div className="pt-1 flex items-center justify-between text-[11px]">
                      <span className="text-rose-400 font-bold">{nosIsLive ? 'NOS Live Direct' : 'NOS Nieuwsoverzicht'}</span>
                      <a
                        href={art.link}
                        target="_blank"
                        rel="noreferrer"
                        className="text-amber-400 hover:underline font-bold flex items-center gap-1"
                      >
                        <span>Lees artikel op NOS.nl</span>
                        <span>↗</span>
                      </a>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Close Modal Footer */}
            <div className="pt-2 border-t border-slate-800 shrink-0 flex justify-end">
              <button
                type="button"
                onClick={() => setShowNewsModal(false)}
                className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition"
              >
                Sluiten
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};
