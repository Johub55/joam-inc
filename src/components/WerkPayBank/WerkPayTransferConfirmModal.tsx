import React, { useEffect, useRef, useState } from 'react';
import { Fingerprint, Lock, ShieldCheck, X } from 'lucide-react';
import type { BankAccount } from '../../types';
import { euro } from '../../services/store';
import { hasBiometricCredential, verifyBiometricForUser } from '../../services/biometrics';
import {
  clearFailedPinAttempts,
  getPinLockoutRemainingMs,
  recordFailedPinAttempt
} from './werkpaySecurityPrefs';

interface WerkPayTransferConfirmModalProps {
  account: BankAccount;
  recipientLabel: string;
  recipientUsername?: string;
  amount: number;
  note: string;
  privacyMode: boolean;
  verifySecret: (acc: BankAccount, entered: string, mode?: 'password' | 'pin' | 'both') => Promise<boolean>;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

export const WerkPayTransferConfirmModal: React.FC<WerkPayTransferConfirmModalProps> = ({
  account,
  recipientLabel,
  recipientUsername,
  amount,
  note,
  privacyMode,
  verifySecret,
  onConfirm,
  onCancel
}) => {
  const [pin, setPin] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [lockSeconds, setLockSeconds] = useState<number>(() =>
    Math.ceil(getPinLockoutRemainingMs(account.username) / 1000)
  );
  const hasPasskey = hasBiometricCredential(account.username);
  const autoBioTriedRef = useRef<boolean>(false);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const t = window.setInterval(() => {
      const rem = Math.ceil(getPinLockoutRemainingMs(account.username) / 1000);
      setLockSeconds(rem);
    }, 1000);
    return () => window.clearInterval(t);
  }, [lockSeconds, account.username]);

  const finishConfirm = async () => {
    clearFailedPinAttempts(account.username);
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  const handleBiometricVerify = async () => {
    if (busy || lockSeconds > 0) return;
    setError('');
    setBusy(true);
    const res = await verifyBiometricForUser(account.username);
    setBusy(false);
    if (res.success) {
      await finishConfirm();
    } else {
      setError(res.message);
    }
  };

  // Automatically trigger configured passkey once when modal opens
  useEffect(() => {
    if (hasPasskey && lockSeconds <= 0 && !autoBioTriedRef.current) {
      autoBioTriedRef.current = true;
      void handleBiometricVerify();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPasskey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const remMs = getPinLockoutRemainingMs(account.username);
    if (remMs > 0) {
      setLockSeconds(Math.ceil(remMs / 1000));
      setError(`Te veel foute pogingen. Wacht nog ${Math.ceil(remMs / 1000)} seconden.`);
      return;
    }
    if (!pin.trim()) {
      setError('Vul je WerkPay pincode of wachtwoord in.');
      return;
    }
    setError('');
    setBusy(true);
    const ok = await verifySecret(account, pin, 'both');
    setBusy(false);
    if (!ok) {
      const status = recordFailedPinAttempt(account.username);
      setPin('');
      if (status.lockedUntil > Date.now()) {
        const secs = Math.ceil((status.lockedUntil - Date.now()) / 1000);
        setLockSeconds(secs);
        setError(`3× fout ingevoerd. Overboekingen zijn ${secs} seconden geblokkeerd.`);
      } else {
        setError(`Onjuiste pincode of wachtwoord. Nog ${status.attemptsLeft} ${status.attemptsLeft === 1 ? 'poging' : 'pogingen'} over.`);
      }
      return;
    }
    await finishConfirm();
  };

  const remainingBalance = Math.round((account.balance - amount) * 100) / 100;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-3xl p-5 shadow-2xl space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-white">Overboeking bevestigen</h3>
              <p className="text-[11px] text-slate-400">
                Controleer de gegevens en bevestig met je {hasPasskey ? 'passkey of pincode' : 'pincode'}.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
            aria-label="Sluiten"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary */}
        <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Ontvanger</span>
            <span className="font-bold text-white text-right truncate">
              {recipientLabel}
              {recipientUsername && (
                <span className="text-cyan-400 font-mono ml-1">@{recipientUsername}</span>
              )}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Bedrag</span>
            <span className="font-black text-lg text-emerald-400">{euro(amount)}</span>
          </div>
          {note.trim() && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Omschrijving</span>
              <span className="text-slate-200 truncate">{note.trim()}</span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
            <span className="text-slate-400">Saldo na overboeking</span>
            <span className="font-bold text-slate-200">
              {privacyMode
                ? '€ ••••'
                : account.is_admin
                ? '€ ∞'
                : euro(Math.max(0, remainingBalance))}
            </span>
          </div>
        </div>

        {lockSeconds > 0 && (
          <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-bold flex items-center gap-2">
            <Lock className="w-4 h-4 text-rose-300 shrink-0" />
            <span>Tijdelijk geblokkeerd na 3× foute code. Probeer over {lockSeconds}s opnieuw.</span>
          </div>
        )}

        {hasPasskey && (
          <button
            type="button"
            disabled={busy || lockSeconds > 0}
            onClick={handleBiometricVerify}
            className="w-full py-2.5 rounded-xl font-black text-xs bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 flex items-center justify-center gap-2 transition"
          >
            <Fingerprint className="w-4 h-4" />
            <span>{busy ? 'Bezig met controleren...' : 'Bevestig met passkey / vingerafdruk'}</span>
          </button>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="text-slate-400 font-bold block mb-1">
              {hasPasskey ? 'Of voer je WerkPay pincode / wachtwoord in' : 'WerkPay pincode (of wachtwoord)'}
            </label>
            <input
              type="password"
              autoFocus={!hasPasskey}
              disabled={busy || lockSeconds > 0}
              value={pin}
              onChange={e => setPin(e.target.value)}
              placeholder="••••"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono text-sm tracking-widest focus:outline-none focus:border-amber-400 disabled:opacity-50"
            />
          </div>

          {error && (
            <p className="text-rose-300 font-bold text-xs bg-rose-500/10 border border-rose-500/30 p-2.5 rounded-xl">
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="flex-1 py-2.5 rounded-xl font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
            >
              Annuleren
            </button>
            <button
              type="submit"
              disabled={busy || lockSeconds > 0}
              className="flex-1 py-2.5 rounded-xl font-black bg-cyan-500 hover:bg-cyan-400 disabled:opacity-45 text-slate-950 transition"
            >
              {busy ? 'Controleren...' : 'Nu overboeken'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
