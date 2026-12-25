import React, { useState, useEffect, useMemo } from 'react';
import {
  Star,
  ShieldAlert,
  ShieldCheck,
  Archive,
  RefreshCw,
  Trash2,
  KeyRound,
  Copy,
  Check,
  Lock,
  Ban,
  AlertTriangle,
  Calendar,
  ChevronRight,
  Monitor
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { euro } from '../../services/store';
import { OrderArchiveDay } from '../../types';
import {
  CustomerRatingEntry,
  loadCustomerRatings,
  clearCustomerRatings,
  computeRatingsSummary
} from '../../services/customerRatings';
import {
  get2FADeviceTrustExpiry,
  revoke2FADeviceTrust
} from '../../services/securityPrefs';
import { showToast } from '../../services/appToast';

export const CustomerRatingsPanel: React.FC = () => {
  const [entries, setEntries] = useState<CustomerRatingEntry[]>(() => loadCustomerRatings());
  const [confirmClear, setConfirmClear] = useState(false);

  const reload = () => {
    setEntries(loadCustomerRatings());
  };

  useEffect(() => {
    reload();
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('wd_customer_display_sync');
        bc.onmessage = (ev) => {
          const data = ev?.data;
          if (data && (data.type === 'CUSTOMER_RATING' || data.type === 'RATING' || data.stars)) {
            setTimeout(reload, 150);
          }
        };
      }
    } catch {}
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === 'wd_customer_ratings') reload();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      try { bc?.close(); } catch {}
    };
  }, []);

  const summary = useMemo(() => computeRatingsSummary(entries), [entries]);

  const handleClear = () => {
    clearCustomerRatings();
    setEntries([]);
    setConfirmClear(false);
    showToast('Klantbeoordelingen op dit apparaat gewist.', 'info');
  };

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-5 shadow-lg flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300">
            <Star className="w-6 h-6 fill-amber-300" />
          </div>
          <div>
            <h2 className="text-lg font-black text-white">Klanttevredenheid &amp; Beoordelingen</h2>
            <p className="text-xs text-slate-400">
              Live overzicht van alle 1–5 sterren beoordelingen op touchscreen klanten schermen (0 cloud reads).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={reload}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Ververs</span>
          </button>
          {entries.length > 0 && (
            confirmClear ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleClear}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black transition"
                >
                  Ja, wis alles
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
                >
                  Annuleer
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-bold transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Wis lijst</span>
              </button>
            )
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <span className="text-[11px] font-bold uppercase text-slate-400">Gemiddelde Score</span>
          <div className="text-3xl font-black text-amber-400 mt-1 flex items-center gap-2">
            <span>{summary.total > 0 ? summary.average.toFixed(1) : '—'}</span>
            <span className="text-base text-slate-500 font-bold">/ 5</span>
          </div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <span className="text-[11px] font-bold uppercase text-slate-400">Aantal Beoordelingen</span>
          <div className="text-3xl font-black text-white mt-1">{summary.total}</div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <span className="text-[11px] font-bold uppercase text-slate-400">Tevreden (4–5 sterren)</span>
          <div className="text-3xl font-black text-emerald-400 mt-1">
            {summary.total > 0
              ? `${Math.round((((summary.distribution[4] || 0) + (summary.distribution[5] || 0)) / summary.total) * 100)}%`
              : '—'}
          </div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
          <span className="text-[11px] font-bold uppercase text-slate-400">Aandacht (1–2 sterren)</span>
          <div className="text-3xl font-black text-rose-400 mt-1">
            {(summary.distribution[1] || 0) + (summary.distribution[2] || 0)}
          </div>
        </div>
      </div>

      {/* Distribution + Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <h3 className="font-black text-sm text-white">Verdeling per sterren</h3>
          {[5, 4, 3, 2, 1].map(star => {
            const count = summary.distribution[star] || 0;
            const pct = summary.total > 0 ? Math.round((count / summary.total) * 100) : 0;
            return (
              <div key={star} className="flex items-center gap-2.5 text-xs">
                <span className="w-12 font-bold text-amber-300 flex items-center gap-1 shrink-0">
                  {star} <Star className="w-3.5 h-3.5 fill-amber-300" />
                </span>
                <div className="flex-1 h-2.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      star >= 4 ? 'bg-emerald-400' : star === 3 ? 'bg-amber-400' : 'bg-rose-400'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-16 text-right font-mono text-slate-400 shrink-0">
                  {count} ({pct}%)
                </span>
              </div>
            );
          })}
        </div>

        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-black text-sm text-white flex items-center gap-1.5">
              <Monitor className="w-4 h-4 text-cyan-400" />
              <span>Per Kassa / Scherm</span>
            </h3>
            {summary.byTerminal.length === 0 ? (
              <p className="text-xs text-slate-500">Nog geen beoordelingen per scherm.</p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto custom-scroll">
                {summary.byTerminal.map(t => (
                  <div key={t.terminalId} className="flex items-center justify-between text-xs bg-slate-950 border border-slate-800 rounded-xl px-3 py-2">
                    <span className="font-bold text-slate-200 truncate">{t.terminalId}</span>
                    <span className="font-mono text-amber-300 shrink-0">
                      {t.avg.toFixed(1)}★ · {t.count}x
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-black text-sm text-white flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-emerald-400" />
              <span>Per Dag</span>
            </h3>
            {summary.byDay.length === 0 ? (
              <p className="text-xs text-slate-500">Nog geen beoordelingen per dag.</p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto custom-scroll">
                {summary.byDay.map(d => (
                  <div key={d.day} className="flex items-center justify-between text-xs bg-slate-950 border border-slate-800 rounded-xl px-3 py-2">
                    <span className="font-mono font-bold text-slate-200">{d.day}</span>
                    <span className="font-mono text-emerald-300 shrink-0">
                      {d.avg.toFixed(1)}★ · {d.count}x
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Recent entries */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
        <h3 className="font-black text-sm text-white">Recente beoordelingen</h3>
        {entries.length === 0 ? (
          <p className="text-xs text-slate-500">
            Zodra een klant op een touchscreen klantenscherm sterren aanklikt, verschijnt die beoordeling hier direct.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto custom-scroll">
            {entries.slice(0, 30).map((e, i) => (
              <div key={`${e.orderNo}-${e.ts}-${i}`} className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-black text-white">Bon #{e.orderNo}</div>
                  <div className="text-[10px] text-slate-400">
                    {e.terminalId} · {new Date(e.ts).toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
                <div className="font-black text-amber-400 flex items-center gap-0.5">
                  {Array.from({ length: e.stars }).map((_, idx) => (
                    <Star key={idx} className="w-3.5 h-3.5 fill-amber-400" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const SecurityOverviewPanel: React.FC = () => {
  const {
    auditLogs,
    blockedDevices,
    orders,
    currentPosUser,
    regenerateBackupCodesForUser
  } = useApp();

  const [trustExpiry, setTrustExpiry] = useState<number | null>(() =>
    currentPosUser ? get2FADeviceTrustExpiry(currentPosUser.username) : null
  );
  const [freshCodes, setFreshCodes] = useState<string[]>([]);
  const [generatingCodes, setGeneratingCodes] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const failedAttempts = useMemo(
    () =>
      auditLogs.filter(l => {
        const a = String(l.action || '').toUpperCase();
        return a.includes('FOUTE_PIN') || a.includes('FOUTE_LOGIN') || a.includes('GEWEIGERD');
      }),
    [auditLogs]
  );

  const roleChanges = useMemo(
    () =>
      auditLogs.filter(l => {
        const a = String(l.action || '').toUpperCase();
        return a.includes('ROL_') || a.includes('RECHTEN_') || a.includes('2FA_');
      }),
    [auditLogs]
  );

  const cancelledOrders = useMemo(
    () =>
      orders.filter(o => {
        const s = String(o.status || '').toLowerCase();
        return s === 'cancelled' || s === 'geannuleerd' || s === 'refunded' || s === 'terugbetaald';
      }),
    [orders]
  );

  const handleRevokeTrust = () => {
    if (!currentPosUser) return;
    revoke2FADeviceTrust(currentPosUser.username);
    setTrustExpiry(null);
    showToast('Dit apparaat wordt niet meer automatisch vertrouwd voor 2FA.', 'info');
  };

  const handleRegenerateCodes = async () => {
    if (!currentPosUser) return;
    setGeneratingCodes(true);
    try {
      const res = await regenerateBackupCodesForUser(currentPosUser.username);
      if (res.success && res.codes.length > 0) {
        setFreshCodes(res.codes);
        showToast(res.message, 'success');
      } else {
        showToast(res.message || 'Kon geen nieuwe noodcodes maken.', 'error');
      }
    } finally {
      setGeneratingCodes(false);
    }
  };

  const handleCopyCodes = async () => {
    if (freshCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(freshCodes.join('\n'));
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 2000);
      showToast('Noodcodes gekopieerd naar klembord.', 'success');
    } catch {
      showToast('Kopiëren mislukt; schrijf ze even over.', 'warning');
    }
  };

  return (
    <div className="space-y-4">
      {/* Overview Header & Counters */}
      <div className="bg-slate-900 border border-rose-500/30 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-white">Eén Beveiligingsoverzicht</h3>
              <p className="text-xs text-slate-400">
                Mislukte PIN/loginpogingen, rolwijzigingen, geannuleerde orders en geblokkeerde apparaten op één plek.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
            <div className="text-[10px] font-bold uppercase text-slate-400">Mislukte Pogingen</div>
            <div className={`text-2xl font-black mt-0.5 ${failedAttempts.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {failedAttempts.length}
            </div>
          </div>
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
            <div className="text-[10px] font-bold uppercase text-slate-400">Rol- &amp; 2FA-wijzigingen</div>
            <div className="text-2xl font-black text-purple-300 mt-0.5">{roleChanges.length}</div>
          </div>
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
            <div className="text-[10px] font-bold uppercase text-slate-400">Geannuleerde Orders</div>
            <div className="text-2xl font-black text-amber-300 mt-0.5">{cancelledOrders.length}</div>
          </div>
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
            <div className="text-[10px] font-bold uppercase text-slate-400">Geblokkeerd (IP/Apparaat)</div>
            <div className="text-2xl font-black text-cyan-300 mt-0.5">{blockedDevices.length}</div>
          </div>
        </div>
      </div>

      {/* 2FA Trusted Device + Recovery Codes Card */}
      {currentPosUser && (
        <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-emerald-400" />
              <div>
                <h3 className="text-sm font-black text-white">2FA Vertrouwd Apparaat &amp; Noodcodes</h3>
                <p className="text-xs text-slate-400">
                  Minder gedoe op je eigen apparaat én direct verse noodcodes als je je authenticator niet bij je hebt.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {trustExpiry ? (
                <button
                  type="button"
                  onClick={handleRevokeTrust}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 text-xs font-bold transition"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Vertrouwen intrekken (tot {new Date(trustExpiry).toLocaleDateString('nl-NL')})</span>
                </button>
              ) : (
                <span className="px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-bold text-slate-400">
                  Dit apparaat vraagt 2FA
                </span>
              )}

              <button
                type="button"
                disabled={generatingCodes}
                onClick={handleRegenerateCodes}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-black transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${generatingCodes ? 'animate-spin' : ''}`} />
                <span>Nieuwe noodcodes aanmaken</span>
              </button>
            </div>
          </div>

          {freshCodes.length > 0 && (
            <div className="bg-slate-950 border border-emerald-500/40 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-emerald-300">
                  Bewaar deze eenmalige noodcodes veilig (vervangen je oude codes):
                </span>
                <button
                  type="button"
                  onClick={handleCopyCodes}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200"
                >
                  {copiedCodes ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCodes ? 'Gekopieerd' : 'Kopieer'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {freshCodes.map(code => (
                  <div
                    key={code}
                    className="font-mono text-xs font-black text-white bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-center tracking-wider"
                  >
                    {code}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Event Logs & Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
          <h4 className="text-xs font-black uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Mislukte Pogingen &amp; Rolwijzigingen</span>
          </h4>
          {failedAttempts.length === 0 && roleChanges.length === 0 ? (
            <p className="text-xs text-slate-500">Geen verdachte meldingen of rolwijzigingen in dit overzicht.</p>
          ) : (
            <div className="space-y-1.5 max-h-60 overflow-y-auto custom-scroll">
              {[...failedAttempts, ...roleChanges].slice(0, 25).map((log, i) => (
                <div key={`${log.id}-${i}`} className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-amber-300">{log.action}</span>
                    <span className="text-[10px] font-mono text-slate-500">{log.timestamp}</span>
                  </div>
                  <div className="text-slate-300 mt-0.5">{log.details}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">Gebruiker: {log.user_name}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
          <h4 className="text-xs font-black uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
            <Ban className="w-3.5 h-3.5" />
            <span>Geannuleerde Orders &amp; Blokkades</span>
          </h4>
          <div className="space-y-2 max-h-60 overflow-y-auto custom-scroll">
            {blockedDevices.map(b => (
              <div key={b.id} className="bg-slate-950 border border-rose-500/30 rounded-xl p-2.5 text-[11px] flex items-center justify-between gap-2">
                <div>
                  <span className="font-black text-rose-300">[{b.type.toUpperCase()}] {b.value}</span>
                  {b.reason && <div className="text-slate-400 text-[10px]">{b.reason}</div>}
                </div>
                <ShieldCheck className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              </div>
            ))}
            {cancelledOrders.slice(0, 15).map(o => (
              <div key={o.no} className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-[11px] flex items-center justify-between">
                <div>
                  <span className="font-bold text-slate-200">Bon #{o.no}</span>
                  <span className="text-slate-500 ml-1.5">{o.time}</span>
                </div>
                <span className="font-mono text-amber-300">{euro(o.total)} · {o.status}</span>
              </div>
            ))}
            {blockedDevices.length === 0 && cancelledOrders.length === 0 && (
              <p className="text-xs text-slate-500">Geen geannuleerde orders of blokkades aanwezig.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const OrderArchivePanel: React.FC = () => {
  const {
    archivePreviousDayOrders,
    loadAllOrderArchives,
    loadOrderArchiveDay
  } = useApp();

  const [archives, setArchives] = useState<OrderArchiveDay[]>([]);
  const [loading, setLoading] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [selectedDay, setSelectedDay] = useState<OrderArchiveDay | null>(null);
  const [loadingDayKey, setLoadingDayKey] = useState<string | null>(null);

  const handleLoadList = async () => {
    setLoading(true);
    try {
      const list = await loadAllOrderArchives();
      setArchives(list);
      showToast(`${list.length} archiefdag(en) opgehaald.`, 'info');
    } catch {
      showToast('Archieven konden niet worden opgehaald.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    handleLoadList();
  }, []);

  const handleArchiveOldDays = async () => {
    setArchiving(true);
    try {
      const res = await archivePreviousDayOrders();
      showToast(res.message, res.success ? 'success' : 'warning');
      if (res.success && res.archivedCount > 0) {
        const list = await loadAllOrderArchives();
        setArchives(list);
      }
    } finally {
      setArchiving(false);
    }
  };

  const handleOpenDay = async (dateKey: string) => {
    setLoadingDayKey(dateKey);
    try {
      const day = await loadOrderArchiveDay(dateKey);
      if (day) {
        setSelectedDay(day);
      } else {
        showToast(`Geen gegevens gevonden voor ${dateKey}.`, 'warning');
      }
    } finally {
      setLoadingDayKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 border border-cyan-500/30 rounded-2xl p-5 shadow-lg flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
            <Archive className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-black text-white">Dag-archief (Oude Bestellingen)</h2>
            <p className="text-xs text-slate-400">
              Bundel afgeronde bestellingen van vorige dagen per dag in de cloud voor minder reads — alles blijft hier opvraagbaar.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={handleLoadList}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Ververs lijst</span>
          </button>
          <button
            type="button"
            disabled={archiving}
            onClick={handleArchiveOldDays}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white text-xs font-black transition"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>{archiving ? 'Bezig...' : 'Archiveer vorige dagen'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-300">
            Opgeslagen Dagen ({archives.length})
          </h3>
          {archives.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              Nog geen dag-archieven opgeslagen. Klik op &quot;Archiveer vorige dagen&quot; zodra er oude afgeronde orders zijn.
            </p>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto custom-scroll">
              {archives.map(a => {
                const isSelected = selectedDay?.dateKey === a.dateKey;
                return (
                  <button
                    key={a.dateKey}
                    type="button"
                    onClick={() => handleOpenDay(a.dateKey)}
                    className={`w-full text-left p-3 rounded-xl border flex items-center justify-between gap-2 transition ${
                      isSelected
                        ? 'bg-cyan-500/15 border-cyan-400 text-white'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700 text-slate-200'
                    }`}
                  >
                    <div>
                      <div className="font-mono font-black text-sm">{a.dateKey}</div>
                      <div className="text-[11px] text-slate-400">
                        {a.ordersCount} orders · {euro(a.totalRevenue)}
                      </div>
                    </div>
                    {loadingDayKey === a.dateKey ? (
                      <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-500" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
          {!selectedDay ? (
            <div className="py-12 text-center text-slate-500 text-xs">
              Selecteer links een datum om alle gearchiveerde bestellingen van die dag te bekijken.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                <div>
                  <h3 className="font-black text-white text-base font-mono">{selectedDay.dateKey}</h3>
                  <p className="text-xs text-slate-400">
                    {selectedDay.ordersCount} bestellingen · Totale omzet {euro(selectedDay.totalRevenue)}
                  </p>
                </div>
                {selectedDay.archivedBy && (
                  <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-400">
                    Gearchiveerd door {selectedDay.archivedBy}
                  </span>
                )}
              </div>
              <div className="overflow-x-auto max-h-[420px] overflow-y-auto custom-scroll">
                <table className="w-full text-left text-xs">
                  <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-800 sticky top-0 bg-slate-900">
                    <tr>
                      <th className="py-2 pr-3">Bon</th>
                      <th className="py-2 pr-3">Tijd</th>
                      <th className="py-2 pr-3">Items</th>
                      <th className="py-2 pr-3">Betaalwijze</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Bedrag</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {(selectedDay.orders || []).map((o, idx) => (
                      <tr key={`${o.no}-${idx}`} className="text-slate-200">
                        <td className="py-2 pr-3 font-mono font-bold text-cyan-300">#{o.no}</td>
                        <td className="py-2 pr-3 font-mono text-slate-400">{o.time}</td>
                        <td className="py-2 pr-3 text-slate-300">
                          {(o.items || []).map(it => `${it.qty}x ${it.name}`).join(', ')}
                        </td>
                        <td className="py-2 pr-3 text-slate-400">{o.paymentMethod || '—'}</td>
                        <td className="py-2 pr-3 text-slate-400">{o.status}</td>
                        <td className="py-2 text-right font-mono font-bold text-emerald-300">{euro(o.total || 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
