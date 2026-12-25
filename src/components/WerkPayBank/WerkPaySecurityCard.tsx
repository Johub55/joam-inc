import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Timer,
  EyeOff,
  Lock,
  Fingerprint,
  Trash2
} from 'lucide-react';
import { euro } from '../../services/store';
import {
  isBiometricsSupported,
  listBiometricCredentials,
  registerBiometricForUser,
  removeBiometricCredential,
  type BiometricCredentialEntry
} from '../../services/biometrics';
import { showToast } from '../../services/appToast';
import type { AutoLogoutMinutes, WerkPaySecurityPrefs } from './werkpaySecurityPrefs';

interface WerkPaySecurityCardProps {
  username: string;
  displayName?: string;
  prefs: WerkPaySecurityPrefs;
  todayOutgoing: number;
  isAdminAccount: boolean;
  onUpdatePrefs: (patch: Partial<WerkPaySecurityPrefs>) => void;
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

export const WerkPaySecurityCard: React.FC<WerkPaySecurityCardProps> = ({
  username,
  displayName,
  prefs,
  todayOutgoing,
  isAdminAccount,
  onUpdatePrefs
}) => {
  const [bioSupported, setBioSupported] = useState<boolean>(false);
  const [bioCreds, setBioCreds] = useState<BiometricCredentialEntry[]>([]);
  const [bioBusy, setBioBusy] = useState<boolean>(false);
  const [bioMsg, setBioMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    isBiometricsSupported().then(ok => {
      if (active) setBioSupported(ok);
    });
    setBioCreds(listBiometricCredentials(username));
    return () => {
      active = false;
    };
  }, [username]);

  const handleRegisterBio = async () => {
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
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Extra Beveiliging</span>
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Beschermt je WerkPay op gedeelde of onvergrendelde apparaten. Opgeslagen op dit apparaat.
          </p>
        </div>
      </div>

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
                ? 'Ingesteld op dit apparaat — wordt automatisch gevraagd bij grote overboekingen.'
                : bioSupported
                ? 'Bevestig overboekingen sneller met Touch ID, Face ID of Windows Hello.'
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
            <span>{bioBusy ? 'Wachten op sensor...' : bioCreds.length > 0 ? 'Extra passkey toevoegen' : 'Passkey / vingerafdruk koppelen'}</span>
          </button>
        )}

        {bioMsg && (
          <p className={`text-[11px] font-bold ${bioMsg.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
            {bioMsg.text}
          </p>
        )}
      </div>
    </div>
  );
};
