import React, { useEffect, useRef, useState } from 'react';
import {
  ShieldCheck,
  Timer,
  EyeOff,
  Lock,
  Unlock,
  Fingerprint,
  Trash2
} from 'lucide-react';
import type { BankAccount } from '../../types';
import { euro } from '../../services/store';
import {
  hasBiometricCredential,
  isBiometricsSupported,
  listBiometricCredentials,
  registerBiometricForUser,
  removeBiometricCredential,
  verifyBiometricForUser,
  type BiometricCredentialEntry
} from '../../services/biometrics';
import { showToast } from '../../services/appToast';
import {
  clearFailedPinAttempts,
  getPinLockoutRemainingMs,
  recordFailedPinAttempt,
  type AutoLogoutMinutes,
  type WerkPaySecurityPrefs
} from './werkpaySecurityPrefs';

interface WerkPaySecurityCardProps {
  account: BankAccount;
  prefs: WerkPaySecurityPrefs;
  todayOutgoing: number;
  isVisible: boolean;
  verifySecret: (acc: BankAccount, entered: string, mode?: 'password' | 'pin' | 'both') => Promise<boolean>;
  onUpdatePrefs: (patch: Partial<WerkPaySecurityPrefs>) => void;
  onLockoutChange?: (seconds: number) => void;
}

const LOGOUT_OPTIONS: { value: AutoLogoutMinutes; label: string }[] = [
  { value: 0, label: 'Uit' },
  { value: 2, label: '2 min' },
  { value: 5, label: '5 min' },
  { value: 15, label: '15 min' }
];

const LIMIT_OPTIONS: { value: number; label: string }[] = [
  { value: 25, label: '€25' },
  { value: 50, label: '€50' },
  { value: 100, label: '€100' },
  { value: 250, label: '€250' },
  { value: 0, label: 'Onbeperkt' }
];

const THRESHOLD_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'Altijd' },
  { value: 10, label: 'Vanaf €10' },
  { value: 25, label: 'Vanaf €25' },
  { value: 50, label: 'Vanaf €50' }
];

const SETTINGS_AUTO_LOCK_MS = 2 * 60 * 1000;

export const WerkPaySecurityCard: React.FC<WerkPaySecurityCardProps> = ({
  account,
  prefs,
  todayOutgoing,
  isVisible,
  verifySecret,
  onUpdatePrefs,
  onLockoutChange
}) => {
  const username = account.username;
  const displayName = account.account_holder;
  const isAdminAccount = Boolean(account.is_admin);

  const [unlocked, setUnlocked] = useState<boolean>(false);
  const [showUnlockPrompt, setShowUnlockPrompt] = useState<boolean>(false);
  const [unlockInput, setUnlockInput] = useState<string>('');
  const [unlockError, setUnlockError] = useState<string>('');
  const [unlockBusy, setUnlockBusy] = useState<boolean>(false);
  const [lockSeconds, setLockSeconds] = useState<number>(() =>
    Math.ceil(getPinLockoutRemainingMs(username) / 1000)
  );
  const autoBioTriedRef = useRef<boolean>(false);

  const [bioSupported, setBioSupported] = useState<boolean>(false);
  const [bioCreds, setBioCreds] = useState<BiometricCredentialEntry[]>([]);
  const [bioBusy, setBioBusy] = useState<boolean>(false);
  const [bioMsg, setBioMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const hasPasskey = bioCreds.length > 0 || hasBiometricCredential(username);

  useEffect(() => {
    let active = true;
    isBiometricsSupported().then(ok => {
      if (active) setBioSupported(ok);
    });
    setBioCreds(listBiometricCredentials(username));
    setUnlocked(false);
    setShowUnlockPrompt(false);
    setUnlockInput('');
    setUnlockError('');
    autoBioTriedRef.current = false;
    return () => {
      active = false;
    };
  }, [username]);

  // Re-lock whenever the user leaves the Manage tab
  useEffect(() => {
    if (!isVisible) {
      setUnlocked(false);
      setShowUnlockPrompt(false);
      setUnlockInput('');
      setUnlockError('');
      autoBioTriedRef.current = false;
    }
  }, [isVisible]);

  // Auto-relock security settings 2 minutes after unlocking
  useEffect(() => {
    if (!unlocked) return;
    const t = window.setTimeout(() => {
      setUnlocked(false);
      setShowUnlockPrompt(false);
      setUnlockInput('');
      autoBioTriedRef.current = false;
      showToast('Extra Beveiliging automatisch vergrendeld.', 'info');
    }, SETTINGS_AUTO_LOCK_MS);
    return () => window.clearTimeout(t);
  }, [unlocked, prefs, bioCreds.length]);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const t = window.setInterval(() => {
      const rem = Math.ceil(getPinLockoutRemainingMs(username) / 1000);
      setLockSeconds(rem);
      onLockoutChange?.(rem);
    }, 1000);
    return () => window.clearInterval(t);
  }, [lockSeconds, username, onLockoutChange]);

  const handleBiometricUnlock = async () => {
    if (unlockBusy || lockSeconds > 0) return;
    setUnlockError('');
    setUnlockBusy(true);
    const res = await verifyBiometricForUser(username);
    setUnlockBusy(false);
    if (res.success) {
      clearFailedPinAttempts(username);
      setUnlocked(true);
      setShowUnlockPrompt(false);
      setUnlockInput('');
      showToast('Extra Beveiliging ontgrendeld.', 'success');
    } else {
      setUnlockError(res.message);
    }
  };

  useEffect(() => {
    if (showUnlockPrompt && !unlocked && hasPasskey && lockSeconds <= 0 && !autoBioTriedRef.current) {
      autoBioTriedRef.current = true;
      void handleBiometricUnlock();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showUnlockPrompt, unlocked, hasPasskey]);

  const handlePasswordUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const remMs = getPinLockoutRemainingMs(username);
    if (remMs > 0) {
      const secs = Math.ceil(remMs / 1000);
      setLockSeconds(secs);
      onLockoutChange?.(secs);
      setUnlockError(`Tijdelijk geblokkeerd. Wacht nog ${secs} seconden.`);
      return;
    }
    if (!unlockInput.trim()) {
      setUnlockError('Vul je WerkPay pincode of wachtwoord in.');
      return;
    }
    setUnlockError('');
    setUnlockBusy(true);
    const ok = await verifySecret(account, unlockInput, 'both');
    setUnlockBusy(false);
    if (!ok) {
      const status = recordFailedPinAttempt(username);
      setUnlockInput('');
      if (status.lockedUntil > Date.now()) {
        const secs = Math.ceil((status.lockedUntil - Date.now()) / 1000);
        setLockSeconds(secs);
        onLockoutChange?.(secs);
        setUnlockError(`3× fout ingevoerd. Geblokkeerd voor ${secs} seconden.`);
      } else {
        setUnlockError(
          `Onjuiste code. Nog ${status.attemptsLeft} ${status.attemptsLeft === 1 ? 'poging' : 'pogingen'} over.`
        );
      }
      return;
    }
    clearFailedPinAttempts(username);
    setUnlocked(true);
    setShowUnlockPrompt(false);
    setUnlockInput('');
    showToast('Extra Beveiliging ontgrendeld.', 'success');
  };

  const handleRegisterBio = async () => {
    if (!unlocked) return;
    setBioBusy(true);
    setBioMsg(null);
    const res = await registerBiometricForUser(
      username,
      displayName || username,
      'WerkPay vingerafdruk / passkey'
    );
    setBioBusy(false);
    setBioMsg({ ok: res.success, text: res.message });
    if (res.success) {
      setBioCreds(listBiometricCredentials(username));
      showToast('Passkey / vingerafdruk gekoppeld aan WerkPay!', 'success');
    } else {
      showToast(res.message, 'warning');
    }
  };

  const handleRemoveBio = (id: string) => {
    if (!unlocked) return;
    removeBiometricCredential(id);
    setBioCreds(listBiometricCredentials(username));
    setBioMsg({ ok: true, text: 'Passkey / vingerafdruk verwijderd van dit apparaat.' });
    showToast('Passkey verwijderd.', 'info');
  };

  const pct =
    prefs.dailyLimit > 0 ? Math.min(100, Math.round((todayOutgoing / prefs.dailyLimit) * 100)) : 0;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-bold text-sm text-white flex items-center gap-2">
            {unlocked ? (
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            ) : (
              <Lock className="w-4 h-4 text-amber-400" />
            )}
            <span>Extra Beveiliging</span>
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {unlocked
              ? 'Ontgrendeld — vergrendelt automatisch na 2 min of als je dit tabblad verlaat.'
              : 'Vergrendeld zodat niemand op een open laptop je limieten of passkey kan aanpassen.'}
          </p>
        </div>

        {unlocked && (
          <button
            type="button"
            onClick={() => {
              setUnlocked(false);
              setShowUnlockPrompt(false);
              autoBioTriedRef.current = false;
            }}
            className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 shrink-0"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Vergrendelen</span>
          </button>
        )}
      </div>

      {!unlocked ? (
        <div className="space-y-3">
          {/* Read-only compact status summary */}
          <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-950 border border-slate-800 rounded-2xl p-3">
            <div>
              <span className="text-slate-500 block">Auto-uitlog</span>
              <span className="font-bold text-slate-200">
                {prefs.autoLogoutMinutes > 0 ? `${prefs.autoLogoutMinutes} min` : 'Uit'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Daglimiet</span>
              <span className="font-bold text-slate-200">
                {prefs.dailyLimit > 0 ? `${euro(todayOutgoing)} / ${euro(prefs.dailyLimit)}` : 'Onbeperkt'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Bevestiging</span>
              <span className="font-bold text-slate-200">
                {!prefs.requirePinOnTransfer
                  ? 'Uit'
                  : prefs.confirmThreshold === 0
                  ? 'Altijd'
                  : `Vanaf ${euro(prefs.confirmThreshold)}`}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Passkey</span>
              <span className="font-bold text-slate-200">
                {hasPasskey ? 'Gekoppeld' : 'Niet ingesteld'}
              </span>
            </div>
          </div>

          {!showUnlockPrompt ? (
            <button
              type="button"
              onClick={() => {
                setShowUnlockPrompt(true);
                setUnlockError('');
                autoBioTriedRef.current = false;
              }}
              className="w-full py-2.5 px-3 rounded-xl font-black text-xs bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 flex items-center justify-center gap-2 transition"
            >
              <Unlock className="w-4 h-4" />
              <span>Ontgrendel om instellingen te wijzigen</span>
            </button>
          ) : (
            <div className="space-y-2.5 p-3.5 rounded-2xl bg-slate-950 border border-amber-500/35 text-xs">
              {lockSeconds > 0 && (
                <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 font-bold flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Tijdelijk geblokkeerd ({lockSeconds}s).</span>
                </div>
              )}

              {hasPasskey && (
                <button
                  type="button"
                  disabled={unlockBusy || lockSeconds > 0}
                  onClick={handleBiometricUnlock}
                  className="w-full py-2 rounded-xl font-black bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 flex items-center justify-center gap-2 transition"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>{unlockBusy ? 'Controleren...' : 'Ontgrendel met passkey / vingerafdruk'}</span>
                </button>
              )}

              <form onSubmit={handlePasswordUnlock} className="space-y-2">
                <input
                  type="password"
                  disabled={unlockBusy || lockSeconds > 0}
                  autoFocus={!hasPasskey}
                  value={unlockInput}
                  onChange={e => setUnlockInput(e.target.value)}
                  placeholder={hasPasskey ? 'Of WerkPay PIN / wachtwoord' : 'WerkPay pincode of wachtwoord'}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-amber-400 disabled:opacity-50"
                />
                {unlockError && (
                  <p className="text-[11px] font-bold text-rose-300">{unlockError}</p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={unlockBusy}
                    onClick={() => {
                      setShowUnlockPrompt(false);
                      setUnlockInput('');
                      setUnlockError('');
                    }}
                    className="flex-1 py-2 rounded-xl font-bold bg-slate-800 hover:bg-slate-700 text-slate-300"
                  >
                    Annuleren
                  </button>
                  <button
                    type="submit"
                    disabled={unlockBusy || lockSeconds > 0}
                    className="flex-1 py-2 rounded-xl font-black bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950"
                  >
                    {unlockBusy ? 'Check...' : 'Ontgrendelen'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Auto-logout */}
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300 font-bold flex items-center gap-1.5">
                <Timer className="w-3.5 h-3.5 text-cyan-400" />
                <span>Automatisch uitloggen bij inactiviteit</span>
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {LOGOUT_OPTIONS.map(opt => {
                const active = prefs.autoLogoutMinutes === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onUpdatePrefs({ autoLogoutMinutes: opt.value })}
                    className={`py-1.5 px-2 rounded-xl border text-[11px] font-bold transition ${
                      active
                        ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Daily limit */}
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300 font-bold">Daglimiet overboeken</span>
              <span className="text-[11px] text-slate-400 font-mono">
                {prefs.dailyLimit > 0
                  ? `${euro(todayOutgoing)} / ${euro(prefs.dailyLimit)}`
                  : `Vandaag: ${euro(todayOutgoing)}`}
              </span>
            </div>
            {prefs.dailyLimit > 0 && (
              <div className="w-full h-1.5 rounded-full bg-slate-950 overflow-hidden border border-slate-800">
                <div
                  className={`h-full transition-all ${
                    pct >= 90 ? 'bg-rose-500' : pct >= 60 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            )}
            <div className="grid grid-cols-5 gap-1.5">
              {LIMIT_OPTIONS.map(opt => {
                const active = prefs.dailyLimit === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onUpdatePrefs({ dailyLimit: opt.value })}
                    className={`py-1.5 px-1 rounded-xl border text-[11px] font-bold transition truncate ${
                      active
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {isAdminAccount && prefs.dailyLimit > 0 && (
              <p className="text-[10px] text-amber-300/90">
                Geldt ook voor je eigen uitgaande overboekingen als extra veiligheidsrem.
              </p>
            )}
          </div>

          {/* Confirm transfer with PIN / Passkey */}
          <div className="space-y-2 text-xs pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-slate-200 font-bold flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>PIN of passkey bij overboeken</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  3× foute code blokkeert overboekingen voor 60 seconden.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onUpdatePrefs({ requirePinOnTransfer: !prefs.requirePinOnTransfer })}
                className={`px-3 py-1 rounded-xl font-black text-[11px] border shrink-0 transition ${
                  prefs.requirePinOnTransfer
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                    : 'bg-slate-950 border-slate-700 text-slate-400'
                }`}
              >
                {prefs.requirePinOnTransfer ? 'Aan' : 'Uit'}
              </button>
            </div>

            {prefs.requirePinOnTransfer && (
              <div className="grid grid-cols-4 gap-1.5">
                {THRESHOLD_OPTIONS.map(opt => {
                  const active = prefs.confirmThreshold === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onUpdatePrefs({ confirmThreshold: opt.value })}
                      className={`py-1.5 px-1.5 rounded-xl border text-[11px] font-bold transition ${
                        active
                          ? 'bg-amber-400 text-slate-950 border-amber-300'
                          : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Privacy mode */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800 text-xs">
            <div className="min-w-0">
              <div className="text-slate-200 font-bold flex items-center gap-1.5">
                <EyeOff className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                <span>Privacymodus</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Verberg saldo en kaartnummer zodat anderen niet meekijken.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onUpdatePrefs({ privacyMode: !prefs.privacyMode })}
              className={`px-3 py-1 rounded-xl font-black text-[11px] border shrink-0 transition ${
                prefs.privacyMode
                  ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300'
                  : 'bg-slate-950 border-slate-700 text-slate-400'
              }`}
            >
              {prefs.privacyMode ? 'Aan' : 'Uit'}
            </button>
          </div>

          {/* Passkey / Biometrics */}
          <div className="space-y-2 pt-2 border-t border-slate-800 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-slate-200 font-bold flex items-center gap-1.5">
                  <Fingerprint className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Passkey / vingerafdruk</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  {bioCreds.length > 0
                    ? 'Ingesteld op dit apparaat — wordt automatisch gevraagd bij overboekingen en beveiligingsinstellingen.'
                    : bioSupported
                    ? 'Bevestig acties sneller met Touch ID, Face ID of Windows Hello.'
                    : 'Niet ondersteund op dit apparaat; gebruik je WerkPay pincode.'}
                </p>
              </div>
            </div>

            {bioCreds.length > 0 && (
              <div className="space-y-1.5">
                {bioCreds.map(c => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-200 truncate">{c.label}</div>
                      <div className="text-[10px] text-slate-500">
                        Toegevoegd {new Date(c.createdAt).toLocaleDateString('nl-NL')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveBio(c.id)}
                      className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 shrink-0"
                      title="Verwijder passkey"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {bioSupported && (
              <button
                type="button"
                disabled={bioBusy}
                onClick={handleRegisterBio}
                className="w-full py-2 px-3 rounded-xl font-black text-xs bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 disabled:opacity-50 flex items-center justify-center gap-2 transition"
              >
                <Fingerprint className="w-4 h-4" />
                <span>
                  {bioBusy
                    ? 'Wachten op sensor...'
                    : bioCreds.length > 0
                    ? 'Extra passkey toevoegen'
                    : 'Passkey / vingerafdruk koppelen'}
                </span>
              </button>
            )}

            {bioMsg && (
              <p className={`text-[11px] font-bold ${bioMsg.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
                {bioMsg.text}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
};
