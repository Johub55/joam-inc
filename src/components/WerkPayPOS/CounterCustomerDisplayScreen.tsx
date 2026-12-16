import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { euro } from '../../services/store';
import { ShoppingBag, ArrowLeft, ShieldCheck, Link, Monitor, CheckCircle2, Lock } from 'lucide-react';
import { showToast } from '../../services/appToast';

export const CounterCustomerDisplayScreen: React.FC = () => {
  const { cart, orderNo, setPosScreen, customBranding, brandConfig, isLoggedInStaff, currentPosUser } = useApp();

  const [linkedTerminalId, setLinkedTerminalId] = useState<string>(() => {
    try {
      return localStorage.getItem('wd_customer_display_terminal') || 'Kassa-Terminal-1';
    } catch {
      return 'Kassa-Terminal-1';
    }
  });
  const [isPairing, setIsPairing] = useState<boolean>(false);
  const [pairingInput, setPairingInput] = useState<string>(linkedTerminalId);

  const brandName = customBranding?.storeName || brandConfig.name;
  const brandEmoji = customBranding?.logoEmoji || brandConfig.logoEmoji;

  const subtotal = cart.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.qty || 1), 0);

  const handleSavePairing = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = pairingInput.trim();
    if (!clean) {
      showToast('Voer een geldige kassa / terminal ID in.', 'warning');
      return;
    }
    setLinkedTerminalId(clean);
    try {
      localStorage.setItem('wd_customer_display_terminal', clean);
    } catch {}
    setIsPairing(false);
    showToast(`Kassa klanten scherm succesvol gekoppeld aan ${clean}!`, 'success');
  };

  const isStaff = Boolean(
    currentPosUser &&
    currentPosUser.username !== 'bestel_kassa' &&
    currentPosUser.username !== 'klant' &&
    currentPosUser.username !== 'rpi' &&
    !currentPosUser.is_terminal_locked
  );

  if (!isStaff) {
    return (
      <div className="flex-1 min-h-0 bg-slate-950 text-white flex flex-col items-center justify-center p-6 space-y-6">
        <div className="w-20 h-20 rounded-3xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 text-3xl shadow-xl">
          <Lock className="w-10 h-10" />
        </div>
        <div className="text-center space-y-2 max-w-md">
          <h1 className="text-2xl font-black text-white">Medewerker Verificatie Vereist</h1>
          <p className="text-xs text-slate-400">
            Het Kassa Klanten Scherm is beveiligd en vereist dat je bent ingelogd als medewerker / beheerder om te koppelen aan een kassa.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPosScreen('kassa')}
          className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-lg transition"
        >
          Terug naar Kassa Inlogscherm
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 bg-slate-950 text-white flex flex-col overflow-y-auto custom-scroll p-6 sm:p-10 space-y-8">
      {/* Top Bar */}
      <div className="flex items-center justify-between pb-6 border-b border-slate-800 flex-wrap gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-3xl shadow-lg">
            {brandEmoji}
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white flex items-center gap-2 flex-wrap">
              <span>{brandName}</span>
              <span className="text-xs px-2.5 py-1 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-mono">
                Kassa Klanten Scherm • Bestelling #{orderNo}
              </span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 flex items-center gap-2 mt-1">
              <Monitor className="w-4 h-4 text-emerald-400" />
              <span>Gekoppelde Kassa: <strong className="text-emerald-300">{linkedTerminalId}</strong></span>
              <span>·</span>
              <span>Medewerker: <strong className="text-cyan-300">@{currentPosUser?.username || 'staf'}</strong></span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsPairing(true)}
            className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-cyan-300 font-bold text-xs border border-cyan-500/30 flex items-center gap-2 transition"
          >
            <Link className="w-4 h-4" />
            <span>Koppeling Wijzigen</span>
          </button>
          <button
            type="button"
            onClick={() => setPosScreen('kassa')}
            className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 font-bold text-xs border border-slate-700 flex items-center gap-2 transition"
          >
            <ArrowLeft className="w-4 h-4 text-cyan-400" />
            <span>Terug naar Kassa</span>
          </button>
        </div>
      </div>

      {/* Pairing Modal */}
      {isPairing && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSavePairing} className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <h3 className="font-bold text-base text-white flex items-center gap-2">
              <Link className="w-5 h-5 text-cyan-400" />
              <span>Koppel Klanten Scherm aan Kassa / Terminal</span>
            </h3>
            <p className="text-xs text-slate-400">
              Voer de unieke ID of naam van de kassa in waarmee dit klanten scherm synchroniseert.
            </p>
            <div>
              <label className="text-slate-300 font-bold block mb-1 text-xs">Kassa / Terminal ID</label>
              <input
                type="text"
                required
                value={pairingInput}
                onChange={e => setPairingInput(e.target.value)}
                placeholder="bv. Kassa-Balie-Noord-1"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-white font-mono text-sm focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsPairing(false)}
                className="flex-1 py-2.5 rounded-xl font-bold bg-slate-800 text-slate-300 text-xs"
              >
                Annuleren
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl font-black bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs shadow"
              >
                Koppeling Opslaan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Main Display Area */}
      <div className="max-w-4xl mx-auto w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <h2 className="text-xl font-black text-white flex items-center gap-2">
            <ShoppingBag className="w-6 h-6 text-cyan-400" />
            <span>Live Overzicht Gescande Artikelen ({cart.length})</span>
          </h2>
          <span className="text-xs px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-mono font-bold">
            Gekoppeld aan {linkedTerminalId}
          </span>
        </div>

        {cart.length === 0 ? (
          <div className="py-20 text-center space-y-4">
            <div className="w-20 h-20 rounded-3xl bg-slate-950 border border-slate-800 flex items-center justify-center mx-auto text-3xl text-slate-600 shadow-inner">
              🛒
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-white">Klaar voor de volgende klant</h3>
              <p className="text-xs text-slate-400">Artikelen die op de kassa worden aangeslagen verschijnen hier direct live.</p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {cart.map((item) => (
              <div
                key={item.id}
                className="p-5 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-4 text-sm sm:text-base"
              >
                <div className="space-y-1">
                  <div className="font-extrabold text-white text-base sm:text-lg">
                    {item.qty}x {item.name}
                  </div>
                  {item.itemNote && (
                    <div className="text-xs text-amber-300 font-mono">Notitie: {item.itemNote}</div>
                  )}
                </div>
                <div className="font-black text-lg text-cyan-400 tabular-nums">
                  {euro(item.price * item.qty)}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="pt-6 border-t border-slate-800 flex items-center justify-between">
          <span className="text-lg font-bold text-slate-300">Totaal te voldoen</span>
          <span className="text-3xl sm:text-4xl font-black text-emerald-400 tabular-nums">
            {euro(subtotal)}
          </span>
        </div>
      </div>
    </div>
  );
};
