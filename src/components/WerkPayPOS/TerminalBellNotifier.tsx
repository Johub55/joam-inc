import React, { useEffect, useRef, useState } from 'react';
import { BellRing, Check, Loader2, Send, Volume2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { AudioFX } from '../../services/audio';
import { showToast } from '../../services/appToast';
import {
  dismissHardwareTerminalBell,
  getActiveHardwareTerminalId,
  getConfiguredHardwareTerminals,
  HARDWARE_TERMINAL_EVENT,
  HardwareTerminalState,
  replyToHardwareTerminalBell,
  subscribeHardwareTerminal,
} from '../../services/firebase';

interface ActiveBellItem {
  terminalId: string;
  label: string;
  bellId: string;
  bellAt?: string;
}

const QUICK_REPLIES: Array<{ title: string; line1: string; line2: string }> = [
  { title: 'Ik kom eraan', line1: 'Ik kom eraan!', line2: 'Een momentje aub' },
  { title: 'Order is klaar', line1: 'Order is klaar!', line2: 'Haal maar op!' },
  { title: 'Nog ca. 2 min', line1: 'Even heel druk!', line2: 'Nog ca. 2 min' },
  { title: 'Pas opnieuw scannen', line1: 'Houd pas opnieuw', line2: 'tegen NFC-lezer' },
  { title: 'Andere kassa open', line1: 'Kassa 2 is open!', line2: 'Loop gerust door' },
  { title: 'Contant / vragen', line1: 'Contant betalen?', line2: 'Bij de kassa aub' },
];

export const TerminalBellNotifier: React.FC = () => {
  const { currentPosUser, posScreen, authorizeCashStaffUser, managerOverride } = useApp();
  const [bellMap, setBellMap] = useState<Record<string, ActiveBellItem>>({});
  const [replyLine1, setReplyLine1] = useState<string>('Ik kom eraan!');
  const [replyLine2, setReplyLine2] = useState<string>('Een momentje aub');
  const [replyDurationSec, setReplyDurationSec] = useState<number>(8);
  const [sending, setSending] = useState<boolean>(false);

  const lastPlayedBellIdRef = useRef<Record<string, string>>({});

  const isPublicOrKioskScreen =
    currentPosUser?.username === 'bestel_kassa' ||
    currentPosUser?.username === 'rpi' ||
    currentPosUser?.username === 'klant' ||
    posScreen === 'afhaal' ||
    posScreen === 'keuken' ||
    posScreen === 'volgscherm' ||
    posScreen === 'loyalty_terminal';

  const hasCashBellPermission =
    !isPublicOrKioskScreen &&
    Boolean(managerOverride || authorizeCashStaffUser(currentPosUser));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!hasCashBellPermission) {
      setBellMap({});
      return;
    }

    let active = true;
    let unsubs: Array<() => void> = [];

    const setup = () => {
      unsubs.forEach((u) => u());
      unsubs = [];

      const configured = getConfiguredHardwareTerminals();
      const activeId = getActiveHardwareTerminalId();
      const ids = Array.from(new Set([activeId, ...configured.map((c) => c.id)])).filter(Boolean);
      const labelById = new Map<string, string>(configured.map((c) => [c.id, c.label || c.id]));

      setBellMap((prev) => {
        const next: Record<string, ActiveBellItem> = {};
        for (const id of ids) {
          if (prev[id]) next[id] = prev[id];
        }
        return next;
      });

      for (const tid of ids) {
        const unsub = subscribeHardwareTerminal(
          (st: HardwareTerminalState | null) => {
            if (!active) return;
            if (!st || !st.bellActive) {
              setBellMap((prev) => {
                if (!prev[tid]) return prev;
                const copy = { ...prev };
                delete copy[tid];
                return copy;
              });
              return;
            }

            const bellId = st.bellId || `bell_${st.bellAt || st.updatedAt || tid}`;
            if (lastPlayedBellIdRef.current[tid] !== bellId) {
              lastPlayedBellIdRef.current[tid] = bellId;
              try {
                AudioFX.bell();
              } catch {}
            }

            setBellMap((prev) => ({
              ...prev,
              [tid]: {
                terminalId: tid,
                label: labelById.get(tid) || tid,
                bellId,
                bellAt: st.bellAt,
              },
            }));
          },
          () => {},
          tid
        );
        unsubs.push(unsub);
      }
    };

    setup();
    window.addEventListener(HARDWARE_TERMINAL_EVENT, setup);
    return () => {
      active = false;
      window.removeEventListener(HARDWARE_TERMINAL_EVENT, setup);
      unsubs.forEach((u) => u());
    };
  }, [hasCashBellPermission]);

  const activeBells: ActiveBellItem[] = Object.keys(bellMap).map((k) => bellMap[k]);
  if (!hasCashBellPermission || activeBells.length === 0) return null;

  const currentBell = activeBells[0];

  const handleSendReply = async (line1: string, line2: string) => {
    const clean1 = line1.slice(0, 16);
    const clean2 = line2.slice(0, 16);
    if (!clean1.trim() && !clean2.trim()) {
      showToast('Typ eerst een reactie voor het schermpje.', 'error');
      return;
    }
    setSending(true);
    try {
      await replyToHardwareTerminalBell(currentBell.terminalId, clean1, clean2, replyDurationSec);
      showToast(`Reactie verstuurd naar schermpje (${currentBell.terminalId}).`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Versturen mislukt.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleDismiss = async () => {
    setSending(true);
    try {
      await dismissHardwareTerminalBell(currentBell.terminalId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Afhandelen mislukt.', 'error');
    } finally {
      setSending(false);
    }
  };

  const bellTimeStr = (() => {
    if (!currentBell.bellAt) return 'Zojuist';
    const d = new Date(currentBell.bellAt);
    if (Number.isNaN(d.getTime())) return 'Zojuist';
    return d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  })();

  return (
    <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:bottom-6 sm:right-6 z-[150] max-w-md sm:w-full">
      <div className="bg-slate-900 border-2 border-cyan-400 rounded-3xl shadow-2xl p-4 sm:p-5 text-slate-100 space-y-3 ring-4 ring-cyan-500/25">
        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 flex items-center justify-center shrink-0 animate-pulse">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-black text-xs uppercase tracking-wider text-cyan-300">
                  Balie Bel!
                </span>
                {activeBells.length > 1 && (
                  <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200">
                    +{activeBells.length - 1} meer
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300 font-bold mt-0.5">
                Terminal: <span className="font-mono text-white">{currentBell.label}</span> · {bellTimeStr}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={sending}
            onClick={handleDismiss}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            title="Sluiten zonder schermreactie"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Snel antwoorden */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-slate-400 flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
            <span>Direct reageren op het terminal-schermpje:</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {QUICK_REPLIES.map((qr) => (
              <button
                key={qr.title}
                type="button"
                disabled={sending}
                onClick={() => handleSendReply(qr.line1, qr.line2)}
                className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-cyan-500/20 border border-slate-700 hover:border-cyan-400/60 text-left transition disabled:opacity-50"
              >
                <div className="text-xs font-black text-white">{qr.title}</div>
                <div className="text-[10px] font-mono text-cyan-300 truncate">{qr.line1}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Eigen tekstbericht terugsturen */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendReply(replyLine1, replyLine2);
          }}
          className="space-y-2 pt-1 border-t border-slate-800"
        >
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-slate-400 block mb-0.5">Regel 1 (max 16)</label>
              <input
                type="text"
                maxLength={16}
                value={replyLine1}
                onChange={(e) => setReplyLine1(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-0.5">Regel 2 (max 16)</label>
              <input
                type="text"
                maxLength={16}
                value={replyLine2}
                onChange={(e) => setReplyLine2(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5">
              <span className="text-[10px] text-slate-400">Tijd (s):</span>
              <input
                type="number"
                min={0}
                max={3600}
                value={replyDurationSec}
                onChange={(e) => setReplyDurationSec(Math.max(0, Math.min(3600, Number(e.target.value) || 0)))}
                className="w-12 bg-transparent text-xs font-mono font-bold text-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={sending}
              className="flex-1 py-2 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
            >
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Stuur naar schermpje</span>
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={handleDismiss}
              className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-bold text-xs flex items-center gap-1 disabled:opacity-50 transition"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Gereed</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
