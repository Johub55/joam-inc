import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { ShieldCheck, UserPlus, KeyRound, Lock, AlertCircle, CheckCircle2 } from 'lucide-react';

export const FirstRunSetupModal: React.FC = () => {
  const {
    firstRunNeedsAdminSetup,
    completeFirstRunAdminSetup,
    googleCloudUser,
    connectGoogleCloudAuth,
  } = useApp();

  const [username, setUsername] = useState('beheerder');
  const [name, setName] = useState('Hoofdbeheerder');
  const [password, setPassword] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [masterPin, setMasterPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!firstRunNeedsAdminSetup) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (username.trim().length < 2) {
      setError('Gebruikersnaam moet minimaal 2 tekens bevatten.');
      return;
    }
    if (password.trim().length < 6) {
      setError('Kies een wachtwoord van minimaal 6 tekens.');
      return;
    }
    if (!/^\d{4,8}$/.test(pinCode.trim())) {
      setError('Voer een geldige pincode in (4 tot 8 cijfers).');
      return;
    }
    setBusy(true);
    try {
      const res = await completeFirstRunAdminSetup({
        username: username.trim(),
        name: name.trim(),
        password: password.trim(),
        pinCode: pinCode.trim(),
        masterPin: masterPin.trim() || pinCode.trim(),
      });
      if (!res.success) {
        setError(res.message);
      }
    } catch (err: any) {
      setError(err?.message || 'Instellen van beheerder mislukt.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-cyan-500/40 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden text-white">
        <div className="p-5 sm:p-6 border-b border-slate-800 bg-slate-950/70 flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-black text-white">Eerste Beheerder Instellen</h2>
            <p className="text-xs text-slate-400">
              Er staan geen standaardwachtwoorden meer in de code. Maak je eigen beheerdersaccount aan.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-slate-300 font-bold block mb-1">Gebruikersnaam</label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="bijv. joas"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="text-slate-300 font-bold block mb-1">Weergavenaam</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Volledige naam"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div>
            <label className="text-slate-300 font-bold block mb-1 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-cyan-400" />
              <span>Persoonlijk Wachtwoord (min. 6 tekens)</span>
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Kies een sterk wachtwoord..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white text-sm focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-slate-300 font-bold block mb-1 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-cyan-400" />
                <span>WerkPay Pas Pincode (4-8 cijfers)</span>
              </label>
              <input
                type="password"
                inputMode="numeric"
                required
                maxLength={8}
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono text-center tracking-widest focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="text-slate-300 font-bold block mb-1">Master Security PIN (optioneel)</label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={masterPin}
                onChange={(e) => setMasterPin(e.target.value.replace(/\D/g, ''))}
                placeholder="Standaard gelijk aan pas-PIN"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono text-center tracking-widest focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
            <div>
              <div className="font-bold text-slate-200">Google Cloud-beheerder koppelen</div>
              <div className="text-[11px] text-slate-400">
                {googleCloudUser
                  ? `Gekoppeld als ${googleCloudUser.email || googleCloudUser.displayName}`
                  : 'Aanbevolen voor beheerrechten in de database.'}
              </div>
            </div>
            {googleCloudUser ? (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold flex items-center gap-1 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Gekoppeld
              </span>
            ) : (
              <button
                type="button"
                onClick={() => connectGoogleCloudAuth()}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 font-bold border border-slate-700 transition shrink-0"
              >
                Inloggen met Google
              </button>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3.5 rounded-2xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-black text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-cyan-500/20"
          >
            <UserPlus className="w-4 h-4" />
            <span>{busy ? 'Versleuteld opslaan...' : 'Beheerder Opslaan & Doorgaan'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
