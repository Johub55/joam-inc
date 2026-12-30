import React, { useCallback, useEffect, useState } from 'react';
import {
  getActiveHardwareTerminalId,
  getConfiguredHardwareTerminals,
  getHardwareTerminalConnectionStatus,
  getHardwareTerminalEffectiveConfig,
  getLastLocalWakeStatus,
  HARDWARE_TERMINAL_EVENT,
  HardwareTerminalProbeResult,
  HardwareTerminalProfile,
  initHardwareTerminalInCloud,
  isHardwareTerminalBusy,
  normalizeHardwareTerminalId,
  pingHardwareTerminalLocalWake,
  probeHardwareTerminal,
  removeCustomHardwareTerminal,
  saveCustomHardwareTerminal,
  setActiveHardwareTerminalId,
  subscribeHardwareTerminal,
  TERMINAL_LOCAL_WAKE_EVENT,
  TerminalLocalWakeStatus,
} from '../../services/firebase';
import { TerminalCustomizationModal } from './TerminalCustomizationPanel';
import {
  Cpu,
  Plus,
  Trash2,
  Check,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  WifiOff,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';

interface TerminalSelectorProps {
  value?: string;
  onChange?: (terminalId: string) => void;
  disabled?: boolean;
  compact?: boolean;
  label?: string;
  className?: string;
  hideCustomizeButton?: boolean;
}

export const TerminalSelector: React.FC<TerminalSelectorProps> = ({
  value,
  onChange,
  disabled = false,
  compact = false,
  label = 'Pinapparaat:',
  className = '',
  hideCustomizeButton = false,
}) => {
  const [terminals, setTerminals] = useState<HardwareTerminalProfile[]>(() =>
    getConfiguredHardwareTerminals()
  );
  const [internalId, setInternalId] = useState<string>(() =>
    value !== undefined ? normalizeHardwareTerminalId(value) : getActiveHardwareTerminalId()
  );
  const [showAdd, setShowAdd] = useState<boolean>(() => getConfiguredHardwareTerminals().length === 0);
  const [showCustomizeModal, setShowCustomizeModal] = useState<boolean>(false);
  const [newId, setNewId] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [probing, setProbing] = useState<boolean>(false);
  const [probe, setProbe] = useState<HardwareTerminalProbeResult | null>(null);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [wakeStatus, setWakeStatus] = useState<TerminalLocalWakeStatus | null>(() =>
    getLastLocalWakeStatus(value !== undefined ? normalizeHardwareTerminalId(value) : getActiveHardwareTerminalId())
  );
  const [testingWake, setTestingWake] = useState<boolean>(false);

  const selectedId =
    value !== undefined ? normalizeHardwareTerminalId(value) : internalId;

  useEffect(() => {
    const id = window.setInterval(() => setNowTickMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setWakeStatus(getLastLocalWakeStatus(selectedId));
    const onWake = (ev: Event) => {
      const detail = (ev as CustomEvent<TerminalLocalWakeStatus>).detail;
      if (detail && detail.terminalId === selectedId) {
        setWakeStatus(detail);
      }
    };
    window.addEventListener(TERMINAL_LOCAL_WAKE_EVENT, onWake);
    return () => window.removeEventListener(TERMINAL_LOCAL_WAKE_EVENT, onWake);
  }, [selectedId]);

  const handleTestWake = useCallback(async () => {
    if (!selectedId || testingWake) return;
    setTestingWake(true);
    try {
      const res = await pingHardwareTerminalLocalWake(selectedId, probe?.state?.picoIp, { force: true });
      setWakeStatus(res);
    } finally {
      setTestingWake(false);
    }
  }, [selectedId, testingWake, probe?.state?.picoIp]);

  const runProbe = useCallback(async (id: string) => {
    if (!id) {
      setProbe(null);
      setProbing(false);
      return;
    }
    setProbing(true);
    const res = await probeHardwareTerminal(id);
    setNowTickMs(Date.now());
    setProbe((prev) => {
      // Negeer verouderd antwoord als selectie ondertussen veranderd is
      if (res.terminalId !== id) return prev;
      return res;
    });
    setProbing(false);
  }, []);

  useEffect(() => {
    const sync = () => {
      const list = getConfiguredHardwareTerminals();
      setTerminals(list);
      const nextActive = getActiveHardwareTerminalId();
      setInternalId(nextActive);
      if (value !== undefined && !list.some((t) => t.id === normalizeHardwareTerminalId(value))) {
        onChange?.(nextActive);
      }
      if (list.length === 0) {
        setShowAdd(true);
      }
    };
    window.addEventListener(HARDWARE_TERMINAL_EVENT, sync);
    return () => window.removeEventListener(HARDWARE_TERMINAL_EVENT, sync);
  }, [value, onChange]);

  useEffect(() => {
    if (!selectedId) {
      setProbe(null);
      return;
    }
    let mounted = true;
    setProbing(true);
    probeHardwareTerminal(selectedId).then((res) => {
      if (!mounted) return;
      setNowTickMs(Date.now());
      setProbe(res);
      setProbing(false);
    });

    const unsub = subscribeHardwareTerminal(
      (st) => {
        if (!mounted) return;
        setNowTickMs(Date.now());
        setProbe((prev) => {
          if (!st) {
            if (!prev || prev.terminalId !== selectedId) return prev;
            return {
              ...prev,
              exists: false,
              busy: false,
              state: null,
              connection: getHardwareTerminalConnectionStatus(null),
              errorMessage: `Pinapparaat "${selectedId}" niet gevonden in Firebase Cloud.`
            };
          }
          const busyCheck = isHardwareTerminalBusy(st);
          const connection = getHardwareTerminalConnectionStatus(st);
          return {
            terminalId: selectedId,
            configured: true,
            reachable: true,
            exists: true,
            busy: busyCheck.busy,
            busyReason: busyCheck.reason,
            state: st,
            connection,
          };
        });
      },
      undefined,
      selectedId
    );

    return () => {
      mounted = false;
      unsub();
    };
  }, [selectedId]);

  const handleSelect = (id: string) => {
    const norm = setActiveHardwareTerminalId(id);
    setInternalId(norm);
    onChange?.(norm);
  };

  const handleAddTerminal = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeHardwareTerminalId(newId);
    if (!newId.trim() || !cleaned) return;
    const termLabel = newLabel.trim() || cleaned;
    const updated = saveCustomHardwareTerminal(cleaned, termLabel);
    setTerminals(updated);
    handleSelect(cleaned);
    setNewId('');
    setNewLabel('');
    setShowAdd(false);
    initHardwareTerminalInCloud(cleaned)
      .then(() => runProbe(cleaned))
      .catch(() => {});
  };

  const handleInitOrResetCloud = async () => {
    if (!selectedId || probing) return;
    setProbing(true);
    await initHardwareTerminalInCloud(selectedId);
    await runProbe(selectedId);
  };

  const handleRemove = () => {
    if (!selectedId) return;
    const updated = removeCustomHardwareTerminal(selectedId);
    setTerminals(updated);
    const nextActive = getActiveHardwareTerminalId();
    setInternalId(nextActive);
    onChange?.(nextActive);
    if (updated.length === 0) {
      setShowAdd(true);
    }
  };

  const liveConn = probe?.exists ? getHardwareTerminalConnectionStatus(probe.state, nowTickMs) : null;
  const effectiveCfg = probe?.exists ? getHardwareTerminalEffectiveConfig(probe.state) : null;

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center gap-1.5 flex-wrap">
        <div className="flex items-center gap-1 text-[11px] font-bold text-cyan-300 shrink-0">
          <Cpu className="w-3.5 h-3.5 text-cyan-400" />
          {!compact && <span>{label}</span>}
        </div>

        {terminals.length > 0 ? (
          <select
            value={selectedId}
            disabled={disabled}
            onChange={(e) => handleSelect(e.target.value)}
            className="flex-1 min-w-[150px] bg-slate-900 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-cyan-500 disabled:opacity-50"
            title="Kies welk zelf ingesteld Pico W pinapparaat gebruikt wordt"
          >
            {terminals.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label} ({t.id})
              </option>
            ))}
          </select>
        ) : (
          <div className="flex-1 min-w-[150px] bg-amber-950/30 border border-amber-500/40 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-amber-200">
            Nog geen pinapparaat ingesteld
          </div>
        )}

        {selectedId && (
          <button
            type="button"
            disabled={probing}
            onClick={() => runProbe(selectedId)}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-cyan-300 disabled:opacity-50 transition"
            title="Controleer opnieuw of het pinapparaat online is"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin text-cyan-400' : ''}`} />
          </button>
        )}

        {selectedId && !hideCustomizeButton && (
          <button
            type="button"
            onClick={() => setShowCustomizeModal(true)}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-purple-300 hover:text-purple-200 transition"
            title="Schermtekst, NFC, Keypad & A/B/C/D knoppen aanpassen"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
        )}

        {!disabled && (
          <button
            type="button"
            onClick={() => setShowAdd((p) => !p)}
            className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 text-[11px] font-bold flex items-center gap-1 transition"
            title="Pinapparaat zelf toevoegen"
          >
            <Plus className="w-3.5 h-3.5" />
            {terminals.length === 0 && <span>Instellen</span>}
          </button>
        )}

        {!disabled && selectedId && terminals.length > 0 && (
          <button
            type="button"
            onClick={handleRemove}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 border border-slate-700 text-rose-400 transition"
            title="Verwijder dit pinapparaat"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {selectedId && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold px-0.5">
          {probing && !probe ? (
            <span className="inline-flex items-center gap-1 text-cyan-300">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Pinapparaat zoeken in Cloud...</span>
            </span>
          ) : probe && !probe.reachable ? (
            <span className="inline-flex items-center gap-1 text-rose-300">
              <WifiOff className="w-3 h-3 text-rose-400" />
              <span>Geen Cloud verbinding</span>
            </span>
          ) : probe && !probe.exists ? (
            <div className="inline-flex flex-wrap items-center gap-1.5 text-amber-300">
              <AlertTriangle className="w-3 h-3 text-amber-400" />
              <span>Nog niet in Cloud ({selectedId})</span>
              {!disabled && (
                <button
                  type="button"
                  onClick={handleInitOrResetCloud}
                  className="px-2 py-0.5 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[10px] transition"
                >
                  Direct Klaarzetten
                </button>
              )}
            </div>
          ) : liveConn && liveConn.statusKind === 'offline_stale' ? (
            <div className="inline-flex flex-wrap items-center gap-1.5 text-amber-300">
              <WifiOff className="w-3 h-3 text-amber-400" />
              <span>Geen recente hartslag ({liveConn.lastSeenLabel})</span>
              {!disabled && (
                <button
                  type="button"
                  onClick={handleInitOrResetCloud}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-cyan-300 font-bold text-[10px] transition"
                >
                  Reset IDLE
                </button>
              )}
            </div>
          ) : liveConn && liveConn.statusKind === 'no_heartbeat' ? (
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span>Klaar in Cloud ({selectedId}) · wacht op eerste scan</span>
            </span>
          ) : probe && probe.busy ? (
            <div className="inline-flex flex-wrap items-center gap-1.5 text-amber-300">
              <AlertTriangle className="w-3 h-3 text-amber-400" />
              <span>Bezig ({probe.state?.status || 'ACTIEF'})</span>
              {!disabled && (
                <button
                  type="button"
                  onClick={handleInitOrResetCloud}
                  className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-200 font-black text-[10px] transition"
                >
                  Vrijgeven
                </button>
              )}
            </div>
          ) : liveConn && liveConn.online ? (
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span>
                Online · Klaar voor gebruik ({liveConn.lastSeenLabel}
                {liveConn.fw ? ` · ${liveConn.fw}` : ''})
              </span>
            </span>
          ) : null}

          {liveConn?.ip && !disabled && (
            <button
              type="button"
              onClick={handleTestWake}
              disabled={testingWake}
              title={`Test direct Wi-Fi wake-seintje naar ${liveConn.ip}`}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold transition ${
                wakeStatus?.ok
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/25'
                  : wakeStatus
                  ? 'bg-amber-500/10 border-amber-400/35 text-amber-300 hover:bg-amber-500/20'
                  : 'bg-slate-800/80 border-slate-600/80 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {testingWake ? (
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
              ) : (
                <Zap className="w-2.5 h-2.5" />
              )}
              <span>
                {wakeStatus?.ok
                  ? `Wi-Fi wake OK (${wakeStatus.latencyMs ?? '?'} ms)`
                  : wakeStatus
                  ? `Cloud fallback`
                  : 'Test wake'}
              </span>
            </button>
          )}
          {wakeStatus && !wakeStatus.ok && wakeStatus.detail && (
            <span className="text-[10px] text-slate-400">({wakeStatus.detail})</span>
          )}

          {effectiveCfg && !effectiveCfg.nfcEnabled && (
            <span className="px-1.5 py-0.5 rounded bg-rose-950/70 border border-rose-500/40 text-rose-300 text-[10px]">
              NFC uit
            </span>
          )}
          {effectiveCfg && !effectiveCfg.keypadEnabled && (
            <span className="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-500/40 text-amber-300 text-[10px]">
              Keypad uit
            </span>
          )}
        </div>
      )}

      {showAdd && !disabled && (
        <form
          onSubmit={handleAddTerminal}
          className="p-2.5 rounded-xl bg-slate-950 border border-cyan-500/30 grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-xs"
        >
          <input
            type="text"
            value={newId}
            onChange={(e) => setNewId(e.target.value)}
            placeholder="Eigen Terminal-ID (bijv. pin01)"
            required
            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono text-xs focus:outline-none focus:border-cyan-500"
          />
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Naam (bijv. Balie Links)"
            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white text-xs focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black flex items-center justify-center gap-1"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Opslaan</span>
          </button>
        </form>
      )}

      <TerminalCustomizationModal
        isOpen={showCustomizeModal}
        onClose={() => setShowCustomizeModal(false)}
        terminalId={selectedId}
        liveState={probe?.state ?? null}
      />
    </div>
  );
};

