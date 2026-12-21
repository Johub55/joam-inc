import React, { useState } from 'react';
import { Lock, KeyRound, ShieldAlert, AlertCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { showToast } from '../../services/appToast';

export const RemoteDeviceLockOverlay: React.FC = () => {
  const {
    currentSessionRemoteLock,
    setSessionRemoteLock,
    deviceId,
    isEmbedMode,
  } = useApp();

  const [codeInput, setCodeInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  if (isEmbedMode || !currentSessionRemoteLock?.active) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const entered = codeInput.trim().toUpperCase();
    const expected = String(currentSessionRemoteLock.unlock_code || '').trim().toUpperCase();

    if (!entered) {
      setErrorMsg('Vul de eenmalige ontgrendelcode in.');
      return;
    }

    if (!expected || entered !== expected) {
      setErrorMsg('Onjuiste ontgrendelcode. Controleer de code op het scherm dat de blokkade heeft geactiveerd.');
      setCodeInput('');
      return;
    }

    setUnlocking(true);
    setErrorMsg('');
    const res = await setSessionRemoteLock(deviceId, null);
    setUnlocking(false);

    if (res.success) {
      setCodeInput('');
      showToast('Apparaat succesvol ontgrendeld!', 'success');
    } else {
      setErrorMsg(res.message || 'Kon blokkade niet opheffen.');
    }
  };

  return (
    <div className="fixed inset-0 z-[999998] bg-slate-950/98 backdrop-blur-xl flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-slate-900 border-2 border-rose-500/60 rounded-3xl p-6 sm:p-8 shadow-2xl shadow-rose-950/50 text-center space-y-5 animate-fadeIn">
        <div className="w-20 h-20 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-400 flex items-center justify-center mx-auto animate-pulse">
          <Lock className="w-10 h-10" />
        </div>

        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[11px] font-black uppercase tracking-wider">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Scherm geblokkeerd</span>
          </div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Dit apparaat is vergrendeld
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {currentSessionRemoteLock.locked_by
              ? `Geblokkeerd door ${currentSessionRemoteLock.locked_by}.`
              : 'Geblokkeerd vanaf een gekoppeld beheerscherm.'}{' '}
            Vul de eenmalige ontgrendelcode in om verder te gaan, of wacht tot het andere scherm de blokkade opheft.
          </p>
        </div>

        {currentSessionRemoteLock.reason && (
          <div className="p-3.5 rounded-2xl bg-rose-950/40 border border-rose-500/35 text-left text-xs text-rose-200">
            <span className="text-[10px] font-black uppercase tracking-wider text-rose-400 block mb-0.5">
              Reden / Bericht
            </span>
            <p className="font-semibold leading-snug break-words">{currentSessionRemoteLock.reason}</p>
          </div>
        )}

        <form onSubmit={handleUnlock} className="space-y-3 text-left">
          <div>
            <label className="text-xs font-bold text-slate-300 block mb-1.5">
              Ontgrendelcode
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value.toUpperCase());
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="Voer code in..."
                className="w-full bg-slate-950 border-2 border-slate-700 focus:border-rose-400 rounded-xl pl-10 pr-4 py-3 text-center text-lg font-mono font-black tracking-[0.2em] text-white outline-none transition"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs font-bold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={unlocking || !codeInput.trim()}
            className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-black text-sm shadow-lg shadow-rose-600/25 transition"
          >
            {unlocking ? 'Ontgrendelen...' : 'Ontgrendel Apparaat'}
          </button>
        </form>

        <div className="pt-2 border-t border-slate-800/80 text-[10px] font-mono text-slate-500 flex items-center justify-between">
          <span>Apparaat: {deviceId}</span>
          <span>
            {new Date(currentSessionRemoteLock.locked_at || Date.now()).toLocaleTimeString('nl-NL', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>
      </div>
    </div>
  );
};
