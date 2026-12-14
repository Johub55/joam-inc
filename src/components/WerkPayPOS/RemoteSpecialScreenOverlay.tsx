import React, { useEffect, useState } from 'react';
import { Clock, CheckCircle2, Sparkles, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Order, RemoteSpecialScreen, SpecialScreenAccent, SpecialScreenPreset } from '../../types';
import { isOrderReady } from '../../services/orderStatus';

const ACCENT_MAP: Record<
  SpecialScreenAccent,
  {
    bgGlow: string;
    border: string;
    badge: string;
    title: string;
    clock: string;
    readyCard: string;
  }
> = {
  amber: {
    bgGlow: 'from-amber-950/60 via-slate-950 to-slate-950',
    border: 'border-amber-400/50',
    badge: 'bg-amber-500/20 text-amber-300 border-amber-400/50',
    title: 'text-amber-300',
    clock: 'text-amber-300 border-amber-500/40 bg-amber-950/40',
    readyCard: 'bg-emerald-950/80 border-emerald-400 text-emerald-300'
  },
  emerald: {
    bgGlow: 'from-emerald-950/60 via-slate-950 to-slate-950',
    border: 'border-emerald-400/50',
    badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50',
    title: 'text-emerald-300',
    clock: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/40',
    readyCard: 'bg-emerald-950/80 border-emerald-400 text-emerald-200'
  },
  rose: {
    bgGlow: 'from-rose-950/65 via-slate-950 to-slate-950',
    border: 'border-rose-500/50',
    badge: 'bg-rose-500/20 text-rose-300 border-rose-400/50',
    title: 'text-rose-300',
    clock: 'text-rose-200 border-rose-500/40 bg-rose-950/40',
    readyCard: 'bg-emerald-950/80 border-emerald-400 text-emerald-300'
  },
  cyan: {
    bgGlow: 'from-cyan-950/65 via-slate-950 to-slate-950',
    border: 'border-cyan-400/50',
    badge: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/50',
    title: 'text-cyan-300',
    clock: 'text-cyan-300 border-cyan-500/40 bg-cyan-950/40',
    readyCard: 'bg-emerald-950/80 border-emerald-400 text-emerald-300'
  },
  purple: {
    bgGlow: 'from-purple-950/65 via-slate-950 to-slate-950',
    border: 'border-purple-400/50',
    badge: 'bg-purple-500/20 text-purple-300 border-purple-400/50',
    title: 'text-purple-300',
    clock: 'text-purple-300 border-purple-500/40 bg-purple-950/40',
    readyCard: 'bg-emerald-950/80 border-emerald-400 text-emerald-300'
  }
};

const PRESET_META: Record<SpecialScreenPreset, { icon: string; label: string }> = {
  welcome: { icon: '👋', label: 'Welkom' },
  break: { icon: '☕', label: 'Korte Pauze' },
  promo: { icon: '🔥', label: 'Speciale Actie' },
  closed: { icon: '🔒', label: 'Gesloten' },
  custom: { icon: '✨', label: 'Speciaal Beeld' }
};

interface SpecialScreenContentProps {
  screen: RemoteSpecialScreen;
  orders: Order[];
  brandTitle: string;
  brandEmoji: string;
  compact?: boolean;
  timeStr?: string;
  dateStr?: string;
}

export const SpecialScreenContent: React.FC<SpecialScreenContentProps> = ({
  screen,
  orders,
  brandTitle,
  brandEmoji,
  compact = false,
  timeStr,
  dateStr
}) => {
  const accentKey: SpecialScreenAccent = screen.accent && ACCENT_MAP[screen.accent] ? screen.accent : 'amber';
  const styles = ACCENT_MAP[accentKey];
  const presetKey: SpecialScreenPreset = screen.preset && PRESET_META[screen.preset] ? screen.preset : 'custom';
  const presetMeta = PRESET_META[presetKey];

  const readyOrders = orders
    .filter(o => isOrderReady(o.status) && o.orderType !== 'delivery')
    .slice(0, compact ? 4 : 8);

  return (
    <div
      className={`w-full h-full bg-gradient-to-br ${styles.bgGlow} text-white flex flex-col justify-between relative overflow-hidden select-none ${
        compact ? 'p-4' : 'p-6 sm:p-10 lg:p-14'
      }`}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4 relative z-10">
        <div className={`inline-flex items-center gap-2 rounded-full border font-black uppercase tracking-wider ${styles.badge} ${
          compact ? 'px-2.5 py-0.5 text-[9px]' : 'px-4 py-1.5 text-xs sm:text-sm'
        }`}>
          <span>{presetMeta.icon}</span>
          <span>{brandEmoji} {brandTitle} · {presetMeta.label}</span>
        </div>

        {screen.show_clock !== false && (
          <div className={`rounded-2xl border font-mono font-black flex items-center gap-2 ${styles.clock} ${
            compact ? 'px-2.5 py-1 text-xs' : 'px-5 py-2.5 text-xl sm:text-3xl lg:text-4xl shadow-lg'
          }`}>
            <Clock className={compact ? 'w-3 h-3' : 'w-6 h-6 sm:w-7 sm:h-7'} />
            <span className="tabular-nums">{timeStr || '12:00'}</span>
          </div>
        )}
      </div>

      {/* Main Message */}
      <div className="flex-1 flex flex-col items-center justify-center text-center max-w-5xl mx-auto relative z-10 px-2">
        <div className={compact ? 'text-2xl mb-1' : 'text-[clamp(2.75rem,5vw,5rem)] mb-4'}>
          {presetMeta.icon}
        </div>
        <h1
          className={`font-black tracking-tight uppercase leading-tight ${styles.title} ${
            compact
              ? 'text-lg leading-tight'
              : 'text-[clamp(2rem,4.5vw,4.75rem)]'
          }`}
        >
          {screen.title || 'Welkom!'}
        </h1>
        {screen.subtitle && (
          <p
            className={`font-extrabold text-white/95 mt-2 ${
              compact ? 'text-xs' : 'text-[clamp(1.15rem,2.3vw,2.35rem)] mt-3'
            }`}
          >
            {screen.subtitle}
          </p>
        )}
        {screen.body && (
          <p
            className={`text-slate-300 font-medium leading-relaxed max-w-3xl ${
              compact ? 'text-[10px] mt-1 line-clamp-2' : 'text-[clamp(0.95rem,1.5vw,1.65rem)] mt-4'
            }`}
          >
            {screen.body}
          </p>
        )}
      </div>

      {/* Bottom Ready Orders Strip + Date */}
      <div className="relative z-10 space-y-2">
        {screen.show_orders && (
          <div className={`rounded-2xl border ${styles.border} bg-slate-950/75 backdrop-blur-md ${
            compact ? 'p-2' : 'p-4 sm:p-5'
          }`}>
            <div className={`flex items-center justify-between gap-2 ${compact ? 'mb-1.5' : 'mb-3'}`}>
              <span className={`font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5 ${
                compact ? 'text-[9px]' : 'text-sm sm:text-lg'
              }`}>
                <CheckCircle2 className={compact ? 'w-3 h-3' : 'w-5 h-5'} />
                <span>Gereed om af te halen ({readyOrders.length})</span>
              </span>
              {dateStr && !compact && (
                <span className="text-xs sm:text-sm font-mono text-slate-400 uppercase">{dateStr}</span>
              )}
            </div>

            {readyOrders.length === 0 ? (
              <p className={`text-slate-400 font-semibold ${compact ? 'text-[9px]' : 'text-sm'}`}>
                Geen afhaalbestellingen gereed op dit moment
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {readyOrders.map(o => (
                  <div
                    key={o.no}
                    className={`rounded-xl border-2 font-mono font-black flex items-center gap-2 ${styles.readyCard} ${
                      compact ? 'px-2 py-0.5 text-xs' : 'px-4 py-2 text-2xl sm:text-3xl shadow-md'
                    }`}
                  >
                    <span>#{o.no}</span>
                    {o.identifier && !compact && (
                      <span className="font-sans text-sm sm:text-base font-bold text-white/90">
                        · {o.identifier}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {!screen.show_orders && !compact && (
          <div className="flex items-center justify-between text-xs sm:text-sm text-slate-400 font-mono pt-2 border-t border-white/10">
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-400" />
              <span>{brandTitle} Schermbeheer</span>
            </span>
            <span>{dateStr || ''}</span>
          </div>
        )}
      </div>
    </div>
  );
};

export const RemoteSpecialScreenOverlay: React.FC = () => {
  const {
    currentSessionSpecialScreen,
    setSessionSpecialScreen,
    deviceId,
    orders,
    activeBrand,
    brandConfig,
    customBranding,
    currentPosUser,
    isEmbedMode
  } = useApp();

  const [timeStr, setTimeStr] = useState('');
  const [dateStr, setDateStr] = useState('');

  useEffect(() => {
    const syncClock = () => {
      const now = new Date();
      setTimeStr(now.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      setDateStr(now.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
    };
    syncClock();
    const id = setInterval(syncClock, 1000);
    return () => clearInterval(id);
  }, []);

  if (!currentSessionSpecialScreen?.active) return null;

  const isKoekploeg = activeBrand === 'koekploeg';
  const hasCustom = Boolean(customBranding?.useCustomBranding || customBranding?.realRestaurantMode);
  const brandTitle = hasCustom ? customBranding.storeName : brandConfig.name;
  const brandEmoji = hasCustom ? customBranding.logoEmoji : (isKoekploeg ? '🧇' : '🍔');

  const canDismissLocally = Boolean(
    !isEmbedMode &&
      currentPosUser &&
      !currentPosUser.is_terminal_locked &&
      currentPosUser.username !== 'rpi' &&
      currentPosUser.username !== 'bestel_kassa' &&
      currentPosUser.username !== 'klant'
  );

  return (
    <div className="fixed inset-0 z-[120] bg-slate-950">
      <SpecialScreenContent
        screen={currentSessionSpecialScreen}
        orders={orders}
        brandTitle={brandTitle}
        brandEmoji={brandEmoji}
        timeStr={timeStr}
        dateStr={dateStr}
      />

      {canDismissLocally && (
        <button
          type="button"
          onClick={() => setSessionSpecialScreen(deviceId, null)}
          className="fixed bottom-4 right-4 z-[125] px-3.5 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700 text-xs font-black flex items-center gap-1.5 shadow-xl transition"
          title="Sluit Speciaal Beeld op dit apparaat"
        >
          <X className="w-3.5 h-3.5" />
          <span>Sluit Speciaal Beeld</span>
        </button>
      )}
    </div>
  );
};
