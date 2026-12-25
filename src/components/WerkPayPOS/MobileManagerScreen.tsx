import React, { useMemo, useState, useEffect } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Star,
  ShieldAlert,
  Sliders,
  Lock,
  Unlock,
  Archive,
  RefreshCw,
  KeyRound,
  Copy,
  Check,
  ShieldCheck,
  OctagonAlert,
  LogOut
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { euro } from '../../services/store';
import { isJoasUser, is2FADeviceTrusted, get2FADeviceTrustExpiry, revoke2FADeviceTrust } from '../../services/securityPrefs';
import { hasBiometricCredential } from '../../services/biometrics';
import { loadCustomerRatings, computeRatingsSummary } from '../../services/customerRatings';
import { OrderArchiveDay } from '../../types';
import { TwoFactorChallengeModal } from '../TwoFactorChallengeModal';
import { TwoFactorSetupModal } from '../TwoFactorSetupModal';
import { OpsTrustedDevicesPanel } from './OpsTrustedDevicesPanel';
import { showToast } from '../../services/appToast';

interface MobileManagerScreenProps {
  onBack: () => void;
}

type MobileMgrTab = 'overview' | 'insights' | 'security' | 'ops';

export const MobileManagerScreen: React.FC<MobileManagerScreenProps> = ({ onBack }) => {
  const {
    currentPosUser,
    posUsers,
    bankAccounts,
    orders,
    auditLogs,
    blockedDevices,
    tablesFrozen,
    toggleTablesFrozen,
    orderStopActive,
    setOrderStop,
    archivePreviousDayOrders,
    loadAllOrderArchives,
    regenerateBackupCodesForUser,
    deviceId
  } = useApp();

  const actorIsJoas = isJoasUser(currentPosUser?.username);
  const hasManagerAccess = Boolean(
    currentPosUser &&
      (currentPosUser.is_admin ||
        currentPosUser.perms?.includes('manager') ||
        actorIsJoas)
  );

  const needsAuthGate = useMemo(() => {
    if (!currentPosUser) return true;
    const cleanU = currentPosUser.username.toLowerCase();
    // Always verify when passkey/biometric is configured on this device
    if (hasBiometricCredential(cleanU)) return true;
    if (is2FADeviceTrusted(cleanU, deviceId)) return false;
    const posMatch = posUsers.find(u => u.username.toLowerCase() === cleanU);
    const bankMatch = bankAccounts.find(a => a.username.toLowerCase() === cleanU);
    return Boolean(
      (currentPosUser.is_2fa_enabled && currentPosUser.totp_secret) ||
      (posMatch?.is_2fa_enabled && posMatch?.totp_secret) ||
      (bankMatch?.is_2fa_enabled && bankMatch?.totp_secret)
    );
  }, [currentPosUser, posUsers, bankAccounts, deviceId]);

  const [unlocked, setUnlocked] = useState<boolean>(() => !needsAuthGate);
  const [tab, setTab] = useState<MobileMgrTab>('overview');

  // Re-lock whenever auth requirement flips or user changes
  useEffect(() => {
    if (needsAuthGate) {
      setUnlocked(false);
    }
  }, [currentPosUser?.username, needsAuthGate]);

  // Insights state (ratings + archive)
  const [ratings, setRatings] = useState(() => loadCustomerRatings());
  const ratingSummary = useMemo(() => computeRatingsSummary(ratings), [ratings]);
  const [archives, setArchives] = useState<OrderArchiveDay[]>([]);
  const [archiving, setArchiving] = useState(false);

  // Security state
  const [trustExpiry, setTrustExpiry] = useState<number | null>(() =>
    currentPosUser ? get2FADeviceTrustExpiry(currentPosUser.username, deviceId) : null
  );
  const [freshCodes, setFreshCodes] = useState<string[]>([]);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [setup2FAUser, setSetup2FAUser] = useState<string | null>(null);

  const validOrders = useMemo(
    () => orders.filter(o => !['cancelled', 'geannuleerd', 'refunded', 'terugbetaald'].includes(String(o.status || '').toLowerCase())),
    [orders]
  );
  const totalRevenue = useMemo(() => validOrders.reduce((s, o) => s + Number(o.total || 0), 0), [validOrders]);
  const openOrdersCount = useMemo(
    () => validOrders.filter(o => !['klaar', 'done', 'afgehaald', 'bezorgd'].includes(String(o.status || '').toLowerCase())).length,
    [validOrders]
  );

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
    () => orders.filter(o => ['cancelled', 'geannuleerd', 'refunded', 'terugbetaald'].includes(String(o.status || '').toLowerCase())),
    [orders]
  );

  useEffect(() => {
    if (unlocked && tab === 'insights') {
      setRatings(loadCustomerRatings());
      loadAllOrderArchives().then(setArchives).catch(() => {});
    }
  }, [unlocked, tab, loadAllOrderArchives]);

  if (!hasManagerAccess || !currentPosUser) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-slate-950 p-6 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
          <Lock className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-black text-white">Geen Manager-toegang</h2>
        <p className="text-xs text-slate-400 max-w-xs">
          Dit account heeft geen rechten voor het mobiele Manager-scherm.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold"
        >
          Terug
        </button>
      </div>
    );
  }

  if (needsAuthGate && !unlocked) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-950 p-4">
        <TwoFactorChallengeModal
          username={currentPosUser.username}
          userTitle="Mobiele Manager"
          cancelLabel="Terug"
          onSuccess={() => {
            setUnlocked(true);
            setTrustExpiry(get2FADeviceTrustExpiry(currentPosUser.username, deviceId));
          }}
          onCancel={onBack}
        />
      </div>
    );
  }

  const handleToggleFreeze = async () => {
    const res = await toggleTablesFrozen();
    showToast(res.message, !tablesFrozen ? 'warning' : 'success');
  };

  const handleToggleOrderStop = () => {
    if (orderStopActive) {
      setOrderStop(false);
      showToast('Bestelstop uitgeschakeld.', 'success');
    } else {
      setOrderStop(true, 'Tijdelijke pauze via mobiele Manager');
      showToast('Bestelstop geactiveerd!', 'warning');
    }
  };

  const handleArchiveOld = async () => {
    setArchiving(true);
    try {
      const res = await archivePreviousDayOrders();
      showToast(res.message, res.success ? 'success' : 'warning');
      const list = await loadAllOrderArchives();
      setArchives(list);
    } finally {
      setArchiving(false);
    }
  };

  const handleRegenCodes = async () => {
    const res = await regenerateBackupCodesForUser(currentPosUser.username);
    if (res.success && res.codes.length > 0) {
      setFreshCodes(res.codes);
    }
    showToast(res.message, res.success ? 'success' : 'error');
  };

  const handleCopyCodes = async () => {
    try {
      await navigator.clipboard.writeText(freshCodes.join('\n'));
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 1800);
      showToast('Noodcodes gekopieerd.', 'success');
    } catch {}
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-slate-950 text-white">
      {/* Compact Mobile Header */}
      <header className="px-3.5 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              setUnlocked(false);
              onBack();
            }}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 shrink-0"
            title="Terug & vergrendel Manager"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm font-black text-white truncate flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Mobiele Manager</span>
            </h1>
            <p className="text-[10px] text-slate-400 truncate">
              @{currentPosUser.username} · Beveiligd
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setUnlocked(false);
            showToast('Manager vergrendeld.', 'info');
            if (!needsAuthGate) onBack();
          }}
          className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[11px] font-bold flex items-center gap-1 shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sluit</span>
        </button>
      </header>

      {/* Scrollable Content */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scroll p-3.5 space-y-4">
        {tab === 'overview' && (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <span className="text-[10px] font-bold uppercase text-slate-400">Omzet</span>
                <div className="text-xl font-black text-emerald-400 mt-0.5">{euro(totalRevenue)}</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <span className="text-[10px] font-bold uppercase text-slate-400">Bestellingen</span>
                <div className="text-xl font-black text-white mt-0.5">{validOrders.length}</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <span className="text-[10px] font-bold uppercase text-slate-400">Nog Open</span>
                <div className="text-xl font-black text-amber-400 mt-0.5">{openOrdersCount}</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5">
                <span className="text-[10px] font-bold uppercase text-slate-400">Gem. Score</span>
                <div className="text-xl font-black text-cyan-400 mt-0.5">
                  {ratingSummary.total > 0 ? `${ratingSummary.average.toFixed(1)}★` : '—'}
                </div>
              </div>
            </div>

            {/* Quick Controls */}
            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={handleToggleFreeze}
                className={`p-3.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition ${
                  tablesFrozen
                    ? 'bg-rose-600/20 border-rose-500/60 text-rose-200'
                    : 'bg-slate-900 border-slate-800 text-slate-200'
                }`}
              >
                <div>
                  <div className="text-xs font-black">
                    {tablesFrozen ? 'Tabellen zijn bevroren' : 'Bevries tabellen (0 veranderingen)'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {tablesFrozen ? 'Tik om weer te ontgrendelen' : 'Zet menu- en prijswijzigingen tijdelijk op slot'}
                  </div>
                </div>
                {tablesFrozen ? <Lock className="w-5 h-5 text-rose-400 shrink-0" /> : <Unlock className="w-5 h-5 text-emerald-400 shrink-0" />}
              </button>

              <button
                type="button"
                onClick={handleToggleOrderStop}
                className={`p-3.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition ${
                  orderStopActive
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                    : 'bg-slate-900 border-slate-800 text-slate-200'
                }`}
              >
                <div>
                  <div className="text-xs font-black">
                    {orderStopActive ? 'Bestelstop is ACTIEF' : 'Bestelstop inschakelen'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {orderStopActive ? 'Tik om weer open te zetten' : 'Pauzeer nieuwe bestellingen direct'}
                  </div>
                </div>
                <OctagonAlert className={`w-5 h-5 shrink-0 ${orderStopActive ? 'text-amber-300' : 'text-slate-400'}`} />
              </button>
            </div>

            {/* Recent Orders */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2">
              <div className="text-xs font-black text-white">Recente bestellingen</div>
              {validOrders.length === 0 ? (
                <p className="text-xs text-slate-500">Nog geen bestellingen.</p>
              ) : (
                <div className="space-y-1.5">
                  {validOrders.slice(0, 8).map(o => (
                    <div key={o.no} className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-mono font-black text-amber-300">#{o.no}</span>
                        <span className="text-slate-400 ml-1.5">{o.time}</span>
                        <span className="text-slate-500 ml-1.5 text-[10px]">{o.status}</span>
                      </div>
                      <span className="font-mono font-bold text-emerald-300 shrink-0">{euro(o.total)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'insights' && (
          <div className="space-y-3.5">
            <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-white flex items-center gap-1.5">
                  <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                  <span>Klantbeoordelingen</span>
                </h2>
                <span className="text-xs font-mono font-black text-amber-300">
                  {ratingSummary.total > 0 ? `${ratingSummary.average.toFixed(1)} / 5 (${ratingSummary.total})` : 'Geen'}
                </span>
              </div>
              {[5, 4, 3, 2, 1].map(star => {
                const count = ratingSummary.distribution[star] || 0;
                const pct = ratingSummary.total > 0 ? Math.round((count / ratingSummary.total) * 100) : 0;
                return (
                  <div key={star} className="flex items-center gap-2 text-xs">
                    <span className="w-8 font-bold text-amber-300">{star}★</span>
                    <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${star >= 4 ? 'bg-emerald-400' : star === 3 ? 'bg-amber-400' : 'bg-rose-400'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-10 text-right font-mono text-[11px] text-slate-400">{count}</span>
                  </div>
                );
              })}
            </div>

            <div className="bg-slate-900 border border-cyan-500/30 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-black text-white flex items-center gap-1.5">
                  <Archive className="w-4 h-4 text-cyan-400" />
                  <span>Dag-archief</span>
                </h2>
                <button
                  type="button"
                  disabled={archiving}
                  onClick={handleArchiveOld}
                  className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white text-[11px] font-black"
                >
                  {archiving ? 'Bezig...' : 'Archiveer oud'}
                </button>
              </div>
              {archives.length === 0 ? (
                <p className="text-xs text-slate-500">Nog geen dag-archieven opgeslagen.</p>
              ) : (
                <div className="space-y-1.5">
                  {archives.slice(0, 10).map(a => (
                    <div key={a.dateKey} className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs">
                      <span className="font-mono font-bold text-slate-200">{a.dateKey}</span>
                      <span className="text-slate-400 font-mono">{a.ordersCount}x · {euro(a.totalRevenue)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'security' && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                <div className="text-[10px] font-bold uppercase text-slate-400">Mislukt</div>
                <div className={`text-2xl font-black ${failedAttempts.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {failedAttempts.length}
                </div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                <div className="text-[10px] font-bold uppercase text-slate-400">Rol / 2FA</div>
                <div className="text-2xl font-black text-purple-300">{roleChanges.length}</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                <div className="text-[10px] font-bold uppercase text-slate-400">Geannuleerd</div>
                <div className="text-2xl font-black text-amber-300">{cancelledOrders.length}</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                <div className="text-[10px] font-bold uppercase text-slate-400">Blokkades</div>
                <div className="text-2xl font-black text-cyan-300">{blockedDevices.length}</div>
              </div>
            </div>

            <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-black text-white">
                <KeyRound className="w-4 h-4 text-emerald-400" />
                <span>2FA &amp; Noodcodes</span>
              </div>
              <div className="flex flex-col gap-2">
                {trustExpiry && (
                  <button
                    type="button"
                    onClick={() => {
                      revoke2FADeviceTrust(currentPosUser.username);
                      setTrustExpiry(null);
                      showToast('Vertrouwen voor dit apparaat ingetrokken.', 'info');
                    }}
                    className="w-full py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs font-bold"
                  >
                    Vertrouwen intrekken (tot {new Date(trustExpiry).toLocaleDateString('nl-NL')})
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRegenCodes}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Nieuwe noodcodes aanmaken</span>
                </button>
              </div>
              {freshCodes.length > 0 && (
                <div className="bg-slate-950 border border-emerald-500/40 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-emerald-300">Bewaar veilig:</span>
                    <button
                      type="button"
                      onClick={handleCopyCodes}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 text-slate-200 font-bold"
                    >
                      {copiedCodes ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>Kopieer</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] font-black text-white">
                    {freshCodes.map(c => (
                      <div key={c} className="bg-slate-900 border border-slate-800 rounded-lg py-1.5 text-center">{c}</div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {failedAttempts.length > 0 && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2">
                <div className="text-xs font-black text-rose-300">Recente meldingen</div>
                {failedAttempts.slice(0, 6).map((l, i) => (
                  <div key={`${l.id}-${i}`} className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-[11px]">
                    <div className="font-black text-amber-300">{l.action}</div>
                    <div className="text-slate-300">{l.details}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'ops' && actorIsJoas && (
          <div className="space-y-3.5">
            <OpsTrustedDevicesPanel />

            <div className="bg-slate-900 border border-purple-500/35 rounded-2xl p-4 space-y-2.5">
              <div className="text-sm font-black text-white">Accounts &amp; 2FA QR (Ops)</div>
              <p className="text-[11px] text-slate-400">
                Tik op 2FA om (na passkey of 2FA-code) de QR-code van dat account te bekijken.
              </p>
              <div className="space-y-2">
                {posUsers.map(u => (
                  <div key={u.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-black text-white truncate">{u.name}</div>
                      <div className="text-[10px] font-mono text-slate-400">@{u.username}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSetup2FAUser(u.username)}
                      className={`px-2.5 py-1.5 rounded-lg font-extrabold text-[11px] border shrink-0 ${
                        u.is_2fa_enabled
                          ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
                          : 'bg-purple-950/60 text-purple-300 border-purple-500/40'
                      }`}
                    >
                      {u.is_2fa_enabled ? '2FA QR' : 'Stel 2FA in'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Thumb-friendly Bottom Navigation */}
      <nav className={`grid ${actorIsJoas ? 'grid-cols-4' : 'grid-cols-3'} bg-slate-900 border-t border-slate-800 px-1.5 py-1.5 gap-1 shrink-0`}>
        <button
          type="button"
          onClick={() => setTab('overview')}
          className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl text-[10px] font-bold transition ${
            tab === 'overview' ? 'bg-amber-400 text-slate-950 font-black' : 'text-slate-400'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>Overzicht</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('insights')}
          className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl text-[10px] font-bold transition ${
            tab === 'insights' ? 'bg-cyan-400 text-slate-950 font-black' : 'text-slate-400'
          }`}
        >
          <Star className="w-4 h-4" />
          <span>Reviews</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('security')}
          className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl text-[10px] font-bold transition ${
            tab === 'security' ? 'bg-emerald-400 text-slate-950 font-black' : 'text-slate-400'
          }`}
        >
          <ShieldAlert className="w-4 h-4" />
          <span>Beveiliging</span>
        </button>
        {actorIsJoas && (
          <button
            type="button"
            onClick={() => setTab('ops')}
            className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl text-[10px] font-bold transition ${
              tab === 'ops' ? 'bg-purple-500 text-white font-black' : 'text-purple-300'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>Ops</span>
          </button>
        )}
      </nav>

      {setup2FAUser && (
        <TwoFactorSetupModal
          username={setup2FAUser}
          onClose={() => setSetup2FAUser(null)}
        />
      )}
    </div>
  );
};
