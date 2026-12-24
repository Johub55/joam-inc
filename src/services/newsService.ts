import { broadcastSync } from './syncHelpers';
import { db } from './firebase';
import { doc, setDoc } from 'firebase/firestore';

export interface NewsItem {
  id: string;
  title: string;
  category: string; // e.g. "NOS Binnenland", "NOS Sport", "NOS Economie", "NOS Tech", "Eetzaal Actie"
  pubDate: string;
  link?: string;
  description?: string;
  source: 'NOS Live Direct' | 'Aangepast Bericht' | 'Weerbericht';
  isUrgent?: boolean;
}

export type TvViewMode = 'split' | 'pickup' | 'menu';
export type TvClockStyle = 'pixel' | 'neon' | 'classic';
export type TvWidgetKey = 'prep' | 'ready' | 'menu' | 'ticker' | 'deal' | 'waitTime' | 'stats';
export type TvScaleMode = 'auto' | 'compact' | 'tv_large' | 'tv_xl';
export type TvColorTheme = 'midnight' | 'obsidian' | 'emerald' | 'amber' | 'crimson' | 'brand';
export type TvBackgroundStyle = 'radial' | 'grid' | 'pixel_dots' | 'minimal';
export type TvCardDensity = 'balanced' | 'large_numbers' | 'ultra_bold';
export type TvDealAccent = 'amber' | 'rose' | 'emerald' | 'cyan' | 'purple';
export type TvDealsDisplayMode = 'carousel' | 'ticker' | 'cards';
export type TvFontStyle = 'modern' | 'pixel' | 'condensed' | 'editorial';
export type TvCardRadius = 'rounded' | 'sharp' | 'soft';
export type TvReadyHighlightStyle = 'glow' | 'pulse' | 'solid';

export interface TvDealItem {
  id: string;
  title: string;
  price: string;
  oldPrice?: string;
  badge?: string;
  emoji: string;
  accent: TvDealAccent;
  active: boolean;
}

export interface TvPersonalizationConfig {
  tvScale: TvScaleMode;
  colorTheme: TvColorTheme;
  backgroundStyle: TvBackgroundStyle;
  cardDensity: TvCardDensity;
  customTitle: string;
  customSubtitle: string;
  welcomeBannerText: string;
  showWelcomeBanner: boolean;
  dealTitle: string;
  dealPrice: string;
  dealsList: TvDealItem[];
  dealsDisplayMode: TvDealsDisplayMode;
  dealsRotateSeconds: number;
  fontStyle: TvFontStyle;
  cardRadius: TvCardRadius;
  readyHighlightStyle: TvReadyHighlightStyle;
  showClockSeconds: boolean;
  showDateOnClock: boolean;
  customFooterNote: string;
  showItemDetailsOnReady: boolean;
  showOrderNames: boolean;
  accentGlow: boolean;
}

export const DEFAULT_TV_DEALS: TvDealItem[] = [
  {
    id: 'deal_super_menu',
    title: 'Werkdonalds Super Deal Menu + Drank',
    price: '€8,95',
    oldPrice: '€11,50',
    badge: 'POPULAIR',
    emoji: '🍔',
    accent: 'amber',
    active: true
  },
  {
    id: 'deal_stroopwafel',
    title: '2e Verse Stroopwafel Halve Prijs',
    price: '€2,25',
    oldPrice: '€3,50',
    badge: 'KOEKPLOEG',
    emoji: '🧇',
    accent: 'rose',
    active: true
  },
  {
    id: 'deal_friet_saus',
    title: 'Grote Friet + Snack + Saus Combo',
    price: '€6,50',
    oldPrice: '€8,20',
    badge: 'DAGDEAL',
    emoji: '🍟',
    accent: 'emerald',
    active: true
  }
];

export const DEFAULT_TV_PERSONALIZATION: TvPersonalizationConfig = {
  tvScale: 'auto',
  colorTheme: 'midnight',
  backgroundStyle: 'radial',
  cardDensity: 'large_numbers',
  customTitle: '',
  customSubtitle: '',
  welcomeBannerText: 'Welkom! Bestel aan de kassa of scan je QR-code',
  showWelcomeBanner: false,
  dealTitle: 'Werkdonalds Super Deal Menu + Drank',
  dealPrice: '€8,95',
  dealsList: DEFAULT_TV_DEALS,
  dealsDisplayMode: 'carousel',
  dealsRotateSeconds: 6,
  fontStyle: 'modern',
  cardRadius: 'rounded',
  readyHighlightStyle: 'glow',
  showClockSeconds: true,
  showDateOnClock: true,
  customFooterNote: '',
  showItemDetailsOnReady: false,
  showOrderNames: true,
  accentGlow: true
};

export interface TvWidgetsConfig {
  prep: boolean;
  ready: boolean;
  menu: boolean;
  ticker: boolean;
  deal: boolean;
  waitTime: boolean;
  stats: boolean;
}

export interface TvWidgetSlot {
  key: TvWidgetKey;
  enabled: boolean;
  span: 1 | 2;
}

export interface TvDeviceOverride {
  category?: 'general' | 'binnenland' | 'sport' | 'tech';
  speedSeconds?: number;
  customAlertText?: string;
  isCustomAlertActive?: boolean;
  paused?: boolean;
  layout?: 'split_50' | 'menu_focus' | 'pickup_focus';
  tvView?: TvViewMode;
  clockStyle?: TvClockStyle;
  autoRotate?: boolean;
  widgets?: TvWidgetsConfig;
  widgetOrder?: TvWidgetSlot[];
  personalization?: Partial<TvPersonalizationConfig>;
}

export interface TvDeviceProfile {
  name: string;
  useGlobal: boolean;
  override: TvDeviceOverride;
  updatedAt?: number;
}

export interface NewsTickerConfig {
  category: 'general' | 'binnenland' | 'sport' | 'tech';
  speedSeconds: number;
  customAlertText: string;
  isCustomAlertActive: boolean;
  paused: boolean;
  lastUpdated: number;
  layout: 'split_50' | 'menu_focus' | 'pickup_focus';
  tvView?: TvViewMode;
  clockStyle?: TvClockStyle;
  autoRotate?: boolean;
  widgets: TvWidgetsConfig;
  widgetOrder?: TvWidgetSlot[];
  personalization?: TvPersonalizationConfig;
  tvProfiles?: Record<string, TvDeviceProfile>;
}

const CONFIG_KEY = 'wd_pickup_news_config_v2';
const CUSTOM_ITEMS_KEY = 'wd_pickup_custom_items_v2';

export const DEFAULT_TV_WIDGETS: TvWidgetsConfig = {
  prep: true,
  ready: true,
  menu: true,
  ticker: true,
  deal: true,
  waitTime: true,
  stats: true
};

export const ALL_TV_WIDGET_KEYS: TvWidgetKey[] = [
  'prep',
  'ready',
  'menu',
  'deal',
  'waitTime',
  'stats',
  'ticker'
];

export const DEFAULT_WIDGET_ORDER: TvWidgetSlot[] = [
  { key: 'prep', enabled: true, span: 2 },
  { key: 'ready', enabled: true, span: 2 },
  { key: 'menu', enabled: true, span: 2 },
  { key: 'deal', enabled: true, span: 1 },
  { key: 'waitTime', enabled: true, span: 1 },
  { key: 'stats', enabled: true, span: 1 },
  { key: 'ticker', enabled: true, span: 2 }
];

export const DEFAULT_NEWS_CONFIG: NewsTickerConfig = {
  category: 'general',
  speedSeconds: 22,
  customAlertText: '🚨 AFHAALBERICHT: Laat uw bestelbon zien bij het afhaalloket!',
  isCustomAlertActive: false,
  paused: false,
  lastUpdated: Date.now(),
  layout: 'split_50',
  tvView: 'split',
  clockStyle: 'pixel',
  autoRotate: false,
  widgets: { ...DEFAULT_TV_WIDGETS },
  widgetOrder: DEFAULT_WIDGET_ORDER.map(s => ({ ...s })),
  personalization: { ...DEFAULT_TV_PERSONALIZATION },
  tvProfiles: {}
};

function normalizeDealsList(rawPers: Partial<TvPersonalizationConfig>): TvDealItem[] {
  if (Array.isArray(rawPers.dealsList) && rawPers.dealsList.length > 0) {
    return rawPers.dealsList
      .filter((d) => d && typeof d === 'object')
      .slice(0, 12)
      .map((d, idx) => ({
        id: String(d.id || `deal_${idx}_${Date.now()}`),
        title: String(d.title || 'Aanbieding').slice(0, 120),
        price: String(d.price || '€0,00').slice(0, 24),
        oldPrice: d.oldPrice ? String(d.oldPrice).slice(0, 24) : '',
        badge: d.badge ? String(d.badge).slice(0, 24) : '',
        emoji: String(d.emoji || '🔥').slice(0, 8),
        accent:
          d.accent === 'rose' || d.accent === 'emerald' || d.accent === 'cyan' || d.accent === 'purple'
            ? d.accent
            : 'amber',
        active: typeof d.active === 'boolean' ? d.active : true
      }));
  }
  const hasCustomLegacy =
    (rawPers.dealTitle && rawPers.dealTitle !== DEFAULT_TV_PERSONALIZATION.dealTitle) ||
    (rawPers.dealPrice && rawPers.dealPrice !== DEFAULT_TV_PERSONALIZATION.dealPrice);
  if (hasCustomLegacy) {
    return [
      {
        id: 'deal_legacy_primary',
        title: String(rawPers.dealTitle || DEFAULT_TV_PERSONALIZATION.dealTitle),
        price: String(rawPers.dealPrice || DEFAULT_TV_PERSONALIZATION.dealPrice),
        oldPrice: '',
        badge: 'DAGDEAL',
        emoji: '🔥',
        accent: 'amber',
        active: true
      },
      ...DEFAULT_TV_DEALS.slice(1)
    ];
  }
  return DEFAULT_TV_DEALS.map((d) => ({ ...d }));
}

export function normalizeWidgetOrder(
  rawOrder: any,
  widgets: TvWidgetsConfig
): TvWidgetSlot[] {
  const result: TvWidgetSlot[] = [];
  const seen = new Set<TvWidgetKey>();
  if (Array.isArray(rawOrder)) {
    for (const slot of rawOrder) {
      const k = slot?.key as TvWidgetKey;
      if (!ALL_TV_WIDGET_KEYS.includes(k) || seen.has(k)) continue;
      seen.add(k);
      result.push({
        key: k,
        enabled: typeof widgets[k] === 'boolean' ? widgets[k] : Boolean(slot?.enabled ?? true),
        span: slot?.span === 2 ? 2 : 1
      });
    }
  }
  for (const def of DEFAULT_WIDGET_ORDER) {
    if (seen.has(def.key)) continue;
    seen.add(def.key);
    result.push({
      key: def.key,
      enabled: typeof widgets[def.key] === 'boolean' ? widgets[def.key] : def.enabled,
      span: def.span
    });
  }
  return result;
}

export function normalizeTvProfiles(raw: any): Record<string, TvDeviceProfile> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, TvDeviceProfile> = {};
  for (const [id, prof] of Object.entries(raw)) {
    const cleanId = String(id || '').trim();
    if (!cleanId || !prof || typeof prof !== 'object') continue;
    const p = prof as Partial<TvDeviceProfile>;
    out[cleanId] = {
      name: String(p.name || cleanId).slice(0, 60),
      useGlobal: typeof p.useGlobal === 'boolean' ? p.useGlobal : true,
      override: p.override && typeof p.override === 'object' ? { ...p.override } : {},
      updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now()
    };
  }
  return out;
}

export function getEffectiveTvConfig(
  base: NewsTickerConfig,
  tvId?: string | null
): NewsTickerConfig {
  const cleanId = String(tvId || '').trim();
  if (!cleanId) return base;
  const profile = base.tvProfiles?.[cleanId];
  if (!profile || profile.useGlobal || !profile.override) return base;
  const ov = profile.override;
  const mergedWidgets: TvWidgetsConfig = {
    ...DEFAULT_TV_WIDGETS,
    ...base.widgets,
    ...(ov.widgets || {})
  };
  const mergedPers: TvPersonalizationConfig = {
    ...DEFAULT_TV_PERSONALIZATION,
    ...(base.personalization || {}),
    ...(ov.personalization || {})
  };
  return {
    ...base,
    category: ov.category || base.category,
    speedSeconds: typeof ov.speedSeconds === 'number' ? ov.speedSeconds : base.speedSeconds,
    customAlertText: typeof ov.customAlertText === 'string' ? ov.customAlertText : base.customAlertText,
    isCustomAlertActive: typeof ov.isCustomAlertActive === 'boolean' ? ov.isCustomAlertActive : base.isCustomAlertActive,
    paused: typeof ov.paused === 'boolean' ? ov.paused : base.paused,
    layout: ov.layout || base.layout,
    tvView: ov.tvView || base.tvView,
    clockStyle: ov.clockStyle || base.clockStyle,
    autoRotate: typeof ov.autoRotate === 'boolean' ? ov.autoRotate : base.autoRotate,
    widgets: mergedWidgets,
    widgetOrder: normalizeWidgetOrder(ov.widgetOrder || base.widgetOrder, mergedWidgets),
    personalization: mergedPers
  };
}

export function normalizeNewsConfig(raw?: Partial<NewsTickerConfig> | null): NewsTickerConfig {
  const parsed: Record<string, any> = raw && typeof raw === 'object' ? raw : {};
  const rawPers: Record<string, any> =
    parsed.personalization && typeof parsed.personalization === 'object' ? parsed.personalization : {};
  const mergedDeals = normalizeDealsList(rawPers);
  const firstActive = mergedDeals.find((d) => d.active) || mergedDeals[0];
  const mergedWidgets: TvWidgetsConfig = {
    ...DEFAULT_TV_WIDGETS,
    ...(parsed.widgets && typeof parsed.widgets === 'object' ? parsed.widgets : {})
  };

  return {
    ...DEFAULT_NEWS_CONFIG,
    ...parsed,
    tvView: parsed.tvView === 'pickup' || parsed.tvView === 'menu' || parsed.tvView === 'split'
      ? parsed.tvView
      : DEFAULT_NEWS_CONFIG.tvView,
    clockStyle: parsed.clockStyle === 'pixel' || parsed.clockStyle === 'neon' || parsed.clockStyle === 'classic'
      ? parsed.clockStyle
      : DEFAULT_NEWS_CONFIG.clockStyle,
    autoRotate: typeof parsed.autoRotate === 'boolean' ? parsed.autoRotate : DEFAULT_NEWS_CONFIG.autoRotate,
    widgets: mergedWidgets,
    widgetOrder: normalizeWidgetOrder(parsed.widgetOrder, mergedWidgets),
    tvProfiles: normalizeTvProfiles(parsed.tvProfiles),
    personalization: {
      ...DEFAULT_TV_PERSONALIZATION,
      ...rawPers,
      dealsList: mergedDeals,
      dealTitle: firstActive?.title || rawPers.dealTitle || DEFAULT_TV_PERSONALIZATION.dealTitle,
      dealPrice: firstActive?.price || rawPers.dealPrice || DEFAULT_TV_PERSONALIZATION.dealPrice,
      dealsDisplayMode:
        rawPers.dealsDisplayMode === 'ticker' || rawPers.dealsDisplayMode === 'cards'
          ? rawPers.dealsDisplayMode
          : 'carousel',
      dealsRotateSeconds:
        typeof rawPers.dealsRotateSeconds === 'number' && rawPers.dealsRotateSeconds >= 3 && rawPers.dealsRotateSeconds <= 30
          ? rawPers.dealsRotateSeconds
          : 6,
      fontStyle:
        rawPers.fontStyle === 'pixel' || rawPers.fontStyle === 'condensed' || rawPers.fontStyle === 'editorial'
          ? rawPers.fontStyle
          : 'modern',
      cardRadius:
        rawPers.cardRadius === 'sharp' || rawPers.cardRadius === 'soft'
          ? rawPers.cardRadius
          : 'rounded',
      readyHighlightStyle:
        rawPers.readyHighlightStyle === 'pulse' || rawPers.readyHighlightStyle === 'solid'
          ? rawPers.readyHighlightStyle
          : 'glow',
      showClockSeconds: typeof rawPers.showClockSeconds === 'boolean' ? rawPers.showClockSeconds : true,
      showDateOnClock: typeof rawPers.showDateOnClock === 'boolean' ? rawPers.showDateOnClock : true,
      customFooterNote: typeof rawPers.customFooterNote === 'string' ? rawPers.customFooterNote : ''
    }
  };
}

export function getNewsConfig(): NewsTickerConfig {
  if (typeof window === 'undefined') return DEFAULT_NEWS_CONFIG;
  try {
    const saved = localStorage.getItem(CONFIG_KEY);
    return saved ? normalizeNewsConfig(JSON.parse(saved)) : DEFAULT_NEWS_CONFIG;
  } catch {
    return DEFAULT_NEWS_CONFIG;
  }
}

export function saveNewsConfig(cfg: NewsTickerConfig) {
  if (typeof window === 'undefined') return;
  try {
    const normalized = normalizeNewsConfig({ ...cfg, lastUpdated: cfg.lastUpdated || Date.now() });
    localStorage.setItem(CONFIG_KEY, JSON.stringify(normalized));
    localStorage.setItem('wd_tv_widgets', JSON.stringify(normalized.widgets));
    localStorage.setItem('wd_tv_layout_ratio', normalized.layout);
    if (normalized.clockStyle) localStorage.setItem('wd_tv_clock_style', normalized.clockStyle);
    if (normalized.tvView) localStorage.setItem('wd_tv_view', normalized.tvView);
    localStorage.setItem('wd_news_ts', Date.now().toString());
    window.dispatchEvent(new Event('wd_news_config_updated'));
    broadcastSync('SYNC_NEWS_CONFIG', { config: normalized, customItems: getCustomNewsItems() });

    setDoc(doc(db, 'pos_settings', 'default'), {
      news_config: normalized,
      custom_news_items: getCustomNewsItems(),
      updated_at: new Date().toISOString()
    }, { merge: true }).catch((e) => console.warn('Cloud sync error for news_config:', e));
  } catch (e) {
    console.error('Failed to save news config:', e);
  }
}

export function getCustomNewsItems(): NewsItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const saved = localStorage.getItem(CUSTOM_ITEMS_KEY);
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
}

export function saveCustomNewsItems(items: NewsItem[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CUSTOM_ITEMS_KEY, JSON.stringify(items));
    localStorage.setItem('wd_news_ts', Date.now().toString());
    window.dispatchEvent(new Event('wd_news_config_updated'));
    broadcastSync('SYNC_NEWS_CONFIG', { config: getNewsConfig(), customItems: items });

    setDoc(doc(db, 'pos_settings', 'default'), {
      news_config: getNewsConfig(),
      custom_news_items: items,
      updated_at: new Date().toISOString()
    }, { merge: true }).catch((e) => console.warn('Cloud sync error for custom_news_items:', e));
  } catch (e) {
    console.error('Failed to save custom news items:', e);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === CONFIG_KEY || e.key === CUSTOM_ITEMS_KEY || e.key === 'wd_news_ts') {
      window.dispatchEvent(new Event('wd_news_config_updated'));
    }
  });

  try {
    if ('BroadcastChannel' in window) {
      const ch = new BroadcastChannel('wd_unified_sync_channel');
      ch.onmessage = (msg) => {
        if (msg.data?.type === 'SYNC_NEWS_CONFIG') {
          if (msg.data.payload?.config) {
            localStorage.setItem(CONFIG_KEY, JSON.stringify(msg.data.payload.config));
          }
          if (msg.data.payload?.customItems) {
            localStorage.setItem(CUSTOM_ITEMS_KEY, JSON.stringify(msg.data.payload.customItems));
          }
          window.dispatchEvent(new Event('wd_news_config_updated'));
        }
      };
    }
  } catch {}
}

export const NOS_RSS_FEEDS: Record<'general' | 'binnenland' | 'sport' | 'tech', string> = {
  general: 'https://feeds.nos.nl/nosnieuwsalgemeen',
  binnenland: 'https://feeds.nos.nl/nosnieuwsbinnenland',
  sport: 'https://feeds.nos.nl/nossportalgemeen',
  tech: 'https://feeds.nos.nl/nosnieuwseconomie'
};

export const REAL_NOS_FALLBACK_HEADLINES: Record<string, NewsItem[]> = {
  general: [
    { id: 'nos_1', title: 'Kabinet presenteert verduurzamingssubsidies voor de Nederlandse horeca', category: 'NOS Binnenland', pubDate: 'Zojuist', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_2', title: 'Weer in Nederland: overwegend droog met zonnige perioden', category: 'NOS Weer', pubDate: '12 min geleden', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_3', title: 'Consumentenvertrouwen stijgt verder door stabilisering van koopkracht', category: 'NOS Economie', pubDate: '34 min geleden', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_4', title: 'Spoorvernieuwing Randstad afgerond: snellere intercityverbindingen', category: 'NOS Nieuws', pubDate: '1 uur geleden', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_5', title: 'Nederlandse innovaties voor duurzame voedselverpakkingen bekroond', category: 'NOS Tech', pubDate: '2 uur geleden', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_6', title: 'Rijkswaterstaat breidt snellaadnetwerk langs hoofdwegen versneld uit', category: 'NOS Binnenland', pubDate: '3 uur geleden', source: 'NOS Live Direct', link: 'https://nos.nl' }
  ],
  binnenland: [
    { id: 'nos_b1', title: 'NS breidt spitsdienstregeling uit met extra intercity’s op drukke trajecten', category: 'NOS Binnenland', pubDate: 'Zojuist', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_b2', title: 'CBS: Elektrische fietsen verlagen autogebruik voor korte ritten in steden', category: 'NOS Binnenland', pubDate: '18 min geleden', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_b3', title: 'Gemeenten investeren extra miljoenen in groene en hittebestendige buurten', category: 'NOS Binnenland', pubDate: '45 min geleden', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_b4', title: 'Landelijke opschoondag breekt record met duizenden vrijwilligers', category: 'NOS Binnenland', pubDate: '2 uur geleden', source: 'NOS Live Direct', link: 'https://nos.nl' }
  ],
  sport: [
    { id: 'nos_s1', title: 'Nederlandse atleten pakken goud op de Europese estafette-kampioenschappen', category: 'NOS Sport', pubDate: 'Zojuist', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_s2', title: 'Formule 1: Spannende kwalificatierace belooft spektakel op het circuit', category: 'NOS Sport', pubDate: '25 min geleden', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_s3', title: 'Oranje voorbereiding op stoom voor cruciale interlandperiode', category: 'NOS Sport', pubDate: '1 uur geleden', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_s4', title: 'Nederlandse wielrenners oppermachtig in klassieke voorjaarskoers', category: 'NOS Sport', pubDate: '2 uur geleden', source: 'NOS Live Direct', link: 'https://nos.nl' }
  ],
  tech: [
    { id: 'nos_t1', title: 'Europese techbedrijven kondigen gezamenlijk AI-initiatief aan', category: 'NOS Tech', pubDate: 'Zojuist', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_t2', title: 'Nieuwe generatie zonnepanelen behaalt recordrendement in praktijktests', category: 'NOS Tech', pubDate: '15 min geleden', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_t3', title: 'Cybersecurity-experts publiceren nieuwe richtlijnen voor veilig pinnen', category: 'NOS Tech', pubDate: '50 min geleden', source: 'NOS Live Direct', link: 'https://nos.nl' },
    { id: 'nos_t4', title: 'Nederlandse batterij-innovatie laadt vrachtwagens in 10 minuten op', category: 'NOS Tech', pubDate: '1 uur geleden', source: 'NOS Live Direct', link: 'https://nos.nl' }
  ]
};

const nosFeedCache: Record<string, { ts: number; items: NewsItem[]; isLive: boolean; sourceLabel: string }> = {};
let weatherCache: { ts: number; label: string } | null = null;

function formatRelativeNl(rawDate: string): string {
  const ts = Date.parse(rawDate);
  if (!Number.isFinite(ts)) return rawDate || 'Zojuist';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin <= 2) return 'Zojuist';
  if (diffMin < 60) return `${diffMin} min geleden`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} uur geleden`;
  return new Date(ts).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
}

function stripHtmlTags(raw: string): string {
  return String(raw || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNosRssXml(xmlText: string, categoryLabel: string): NewsItem[] {
  if (!xmlText || !xmlText.includes('<item')) return [];
  const parser = new DOMParser();
  const docXml = parser.parseFromString(xmlText, 'text/xml');
  const nodes = Array.from(docXml.querySelectorAll('item')).slice(0, 12);
  const parsed: NewsItem[] = [];
  nodes.forEach((node, idx) => {
    const title = stripHtmlTags(node.querySelector('title')?.textContent || '');
    const link = String(node.querySelector('link')?.textContent || 'https://nos.nl').trim();
    const pubDate = formatRelativeNl(node.querySelector('pubDate')?.textContent || '');
    const description = stripHtmlTags(node.querySelector('description')?.textContent || '');
    if (title) {
      parsed.push({
        id: `nos_live_${idx}_${title.slice(0, 14).replace(/[^a-zA-Z0-9]/g, '')}`,
        title,
        category: categoryLabel,
        pubDate,
        link,
        description,
        source: 'NOS Live Direct'
      });
    }
  });
  return parsed;
}

export async function fetchLiveNosFeed(
  category: 'general' | 'binnenland' | 'sport' | 'tech',
  forceRefresh = false
): Promise<{ items: NewsItem[]; isLive: boolean; sourceLabel: string; fetchedAt: number }> {
  const cached = nosFeedCache[category];
  if (!forceRefresh && cached && Date.now() - cached.ts < 120_000) {
    return { items: cached.items, isLive: cached.isLive, sourceLabel: cached.sourceLabel, fetchedAt: cached.ts };
  }

  const catLabels: Record<typeof category, string> = {
    general: 'NOS Nieuws',
    binnenland: 'NOS Binnenland',
    sport: 'NOS Sport',
    tech: 'NOS Economie & Tech'
  };
  const feedUrl = NOS_RSS_FEEDS[category] || NOS_RSS_FEEDS.general;

  // 1. Primary: rss2json.com (CORS JSON API, reliable on static hosts like GitHub Pages)
  {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const resp = await fetch(
        `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feedUrl)}`,
        { signal: ctrl.signal, cache: 'no-store' }
      );
      if (resp.ok) {
        const json = await resp.json();
        if (json?.status === 'ok' && Array.isArray(json.items) && json.items.length > 0) {
          const parsed: NewsItem[] = json.items.slice(0, 12).map((it: any, idx: number) => {
            const title = stripHtmlTags(it?.title || '');
            return {
              id: `nos_r2j_${idx}_${title.slice(0, 14).replace(/[^a-zA-Z0-9]/g, '')}`,
              title,
              category: catLabels[category],
              pubDate: formatRelativeNl(String(it?.pubDate || '')),
              link: String(it?.link || 'https://nos.nl').trim(),
              description: stripHtmlTags(it?.description || ''),
              source: 'NOS Live Direct' as const
            };
          }).filter((it: NewsItem) => Boolean(it.title));
          if (parsed.length > 0) {
            const ts = Date.now();
            nosFeedCache[category] = { ts, items: parsed, isLive: true, sourceLabel: 'NOS Live (rss2json)' };
            return { items: parsed, isLive: true, sourceLabel: 'NOS Live (rss2json)', fetchedAt: ts };
          }
        }
      }
    } catch {
      // fall through to proxy list
    } finally {
      clearTimeout(timer);
    }
  }

  // 2. XML CORS proxy fallbacks
  const proxyAttempts: Array<{ url: string; label: string; isJsonWrap?: boolean }> = [
    { url: `https://api.allorigins.win/get?url=${encodeURIComponent(feedUrl)}`, label: 'NOS Live (AllOrigins)', isJsonWrap: true },
    { url: `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(feedUrl)}`, label: 'NOS Live (CodeTabs)' },
    { url: `https://corsproxy.io/?url=${encodeURIComponent(feedUrl)}`, label: 'NOS Live (CorsProxy)' }
  ];

  for (const attempt of proxyAttempts) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    try {
      const resp = await fetch(attempt.url, { signal: ctrl.signal, cache: 'no-store' });
      if (!resp.ok) continue;
      let xml = '';
      if (attempt.isJsonWrap) {
        const json = await resp.json();
        xml = typeof json?.contents === 'string' ? json.contents : '';
      } else {
        xml = await resp.text();
      }
      const parsed = parseNosRssXml(xml, catLabels[category]);
      if (parsed.length > 0) {
        const ts = Date.now();
        nosFeedCache[category] = { ts, items: parsed, isLive: true, sourceLabel: attempt.label };
        return { items: parsed, isLive: true, sourceLabel: attempt.label, fetchedAt: ts };
      }
    } catch {
      // try next proxy
    } finally {
      clearTimeout(timer);
    }
  }

  const fallback = REAL_NOS_FALLBACK_HEADLINES[category] || REAL_NOS_FALLBACK_HEADLINES.general;
  const ts = Date.now();
  nosFeedCache[category] = { ts, items: fallback, isLive: false, sourceLabel: 'Standaard reservefeed' };
  return { items: fallback, isLive: false, sourceLabel: 'Standaard reservefeed', fetchedAt: ts };
}

export async function fetchNlWeatherSummary(): Promise<string> {
  if (weatherCache && Date.now() - weatherCache.ts < 600_000) {
    return weatherCache.label;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  try {
    const resp = await fetch(
      'https://api.open-meteo.com/v1/forecast?latitude=52.09&longitude=5.12&current=temperature_2m,wind_speed_10m,weather_code',
      { signal: ctrl.signal }
    );
    if (resp.ok) {
      const data = await resp.json();
      const temp = Math.round(Number(data?.current?.temperature_2m ?? 18));
      const windKmh = Number(data?.current?.wind_speed_10m ?? 14);
      const code = Number(data?.current?.weather_code ?? 2);
      const bft = Math.max(1, Math.min(9, Math.round(windKmh / 6)));
      const icon = code <= 1 ? '☀️' : code <= 3 ? '⛅' : code >= 61 ? '🌧️' : '🌤️';
      const desc = code <= 1 ? 'Helder & zonnig' : code <= 3 ? 'Licht bewolkt & droog' : code >= 61 ? 'Wisselvallig met regen' : 'Aangenaam weer';
      const label = `${icon} WEERBERICHT NL: ${temp}°C · ${desc} · Wind ${bft} Bft`;
      weatherCache = { ts: Date.now(), label };
      return label;
    }
  } catch {
    // fallback below
  } finally {
    clearTimeout(timer);
  }
  const fallbackLabel = '🌤️ WEERBERICHT NL: Overwegend droog · Aangename temperatuur';
  weatherCache = { ts: Date.now(), label: fallbackLabel };
  return fallbackLabel;
}
