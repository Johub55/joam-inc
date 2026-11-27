import React, { useEffect, useMemo, useState } from 'react';
import {
  clearTemporaryTerminalMessage,
  DEFAULT_TERMINAL_KEY_ACTIONS,
  getHardwareTerminalConnectionStatus,
  getHardwareTerminalEffectiveConfig,
  HardwareTerminalKeyAction,
  HardwareTerminalState,
  saveHardwareTerminalConfig,
  sendTemporaryTerminalMessage,
  TERMINAL_KEY_ACTION_OPTIONS,
} from '../../services/firebase';
import {
  Check,
  Eraser,
  Gamepad2,
  KeyRound,
  Lightbulb,
  Loader2,
  Monitor,
  Nfc,
  RotateCcw,
  Send,
  Sparkles,
  Timer,
  X,
} from 'lucide-react';

interface TerminalCustomizationPanelProps {
  terminalId: string;
  liveState: HardwareTerminalState | null;
}

const TEMP_DURATION_PRESETS: Array<{ value: number; label: string }> = [
  { value: 10, label: '10 seconden' },
  { value: 30, label: '30 seconden' },
  { value: 60, label: '1 minuut' },
  { value: 300, label: '5 minuten' },
  { value: 0, label: 'Tot handmatig wissen' },
];

function padLcdLine(text: string, fallback: string = ''): string {
  const src = (text || fallback).slice(0, 16);
  return src.padEnd(16, ' ');
}

export const TerminalCustomizationPanel: React.FC<TerminalCustomizationPanelProps> = ({
  terminalId,
  liveState,
}) => {
  const effective = useMemo(() => getHardwareTerminalEffectiveConfig(liveState), [liveState]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const conn = useMemo(() => getHardwareTerminalConnectionStatus(liveState, nowMs), [liveState, nowMs]);

  const [customLine1, setCustomLine1] = useState(effective.customLine1);
  const [customLine2, setCustomLine2] = useState(effective.customLine2);
  const [tempLine1, setTempLine1] = useState(effective.tempLine1);
  const [tempLine2, setTempLine2] = useState(effective.tempLine2);
  const [tempDurationSec, setTempDurationSec] = useState<number>(effective.tempDurationSec || 30);

  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setCustomLine1(effective.customLine1);
    setCustomLine2(effective.customLine2);
  }, [effective.customLine1, effective.customLine2, terminalId]);

  useEffect(() => {
    if (effective.tempMsgId) {
      setTempLine1(effective.tempLine1);
      setTempLine2(effective.tempLine2);
      setTempDurationSec(effective.tempDurationSec);
    }
  }, [effective.tempMsgId, effective.tempLine1, effective.tempLine2, effective.tempDurationSec, terminalId]);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  if (!terminalId) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-950/20 p-5 text-sm text-amber-200">
        Stel eerst een eigen Pinapparaat Terminal-ID in om schermtekst, tijdelijke berichten, NFC/keypad en knopfuncties (A/B/C/D) te kunnen beheren.
      </div>
    );
  }

  const hasTempActive = Boolean(effective.tempMsgId && (effective.tempLine1 || effective.tempLine2));
  const defaultLine1 = `WerkPay ${terminalId}`.slice(0, 16);
  const defaultLine2 = (conn.ip || 'Tik pas op lezer').slice(0, 16);

  const previewLine1 = hasTempActive
    ? padLcdLine(effective.tempLine1, '')
    : padLcdLine(customLine1, defaultLine1);
  const previewLine2 = hasTempActive
    ? padLcdLine(effective.tempLine2, '')
    : padLcdLine(customLine2, defaultLine2);

  const handleSavePermanentText = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSection('perm');
    try {
      await saveHardwareTerminalConfig(terminalId, {
        customLine1: customLine1.slice(0, 16),
        customLine2: customLine2.slice(0, 16),
      });
      showNotice('ok', 'Permanente schermtekst opgeslagen.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Opslaan mislukt.');
    } finally {
      setSavingSection(null);
    }
  };

  const handleResetPermanentText = async () => {
    setCustomLine1('');
    setCustomLine2('');
    setSavingSection('perm');
    try {
      await saveHardwareTerminalConfig(terminalId, {
        customLine1: '',
        customLine2: '',
      });
      showNotice('ok', 'Standaard rustscherm hersteld.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Herstellen mislukt.');
    } finally {
      setSavingSection(null);
    }
  };

  const handleSendTempMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tempLine1.trim() && !tempLine2.trim()) {
      showNotice('err', 'Vul minstens op regel 1 of 2 een bericht in.');
      return;
    }
    setSavingSection('temp');
    try {
      await sendTemporaryTerminalMessage(
        terminalId,
        tempLine1.slice(0, 16),
        tempLine2.slice(0, 16),
        tempDurationSec
      );
      showNotice(
        'ok',
        tempDurationSec > 0
          ? `Tijdelijk bericht verzonden (${tempDurationSec}s).`
          : 'Tijdelijk bericht verzonden (blijft staan tot wissen).'
      );
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Verzenden mislukt.');
    } finally {
      setSavingSection(null);
    }
  };

  const handleClearTempMessage = async () => {
    setSavingSection('temp');
    try {
      await clearTemporaryTerminalMessage(terminalId);
      setTempLine1('');
      setTempLine2('');
      showNotice('ok', 'Tijdelijk bericht gewist.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Wissen mislukt.');
    } finally {
      setSavingSection(null);
    }
  };

  const handleToggleHardware = async (
    field: 'nfcEnabled' | 'keypadEnabled' | 'backlightEnabled',
    nextValue: boolean,
    label: string
  ) => {
    setSavingSection(field);
    try {
      await saveHardwareTerminalConfig(terminalId, { [field]: nextValue });
      showNotice('ok', `${label} ${nextValue ? 'ingeschakeld' : 'uitgeschakeld'}.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Wijzigen mislukt.');
    } finally {
      setSavingSection(null);
    }
  };

  const handleChangeKeyAction = async (
    keyField: 'keyActionA' | 'keyActionB' | 'keyActionC' | 'keyActionD',
    keyLetter: 'A' | 'B' | 'C' | 'D',
    action: HardwareTerminalKeyAction
  ) => {
    setSavingSection(keyField);
    try {
      await saveHardwareTerminalConfig(terminalId, { [keyField]: action });
      showNotice('ok', `Knop ${keyLetter} bijgewerkt.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Knop opslaan mislukt.');
    } finally {
      setSavingSection(null);
    }
  };

  const handleResetKeyActions = async () => {
    setSavingSection('keys_reset');
    try {
      await saveHardwareTerminalConfig(terminalId, { ...DEFAULT_TERMINAL_KEY_ACTIONS });
      showNotice('ok', 'Alle A/B/C/D knoppen hersteld naar standaard.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Herstellen mislukt.');
    } finally {
      setSavingSection(null);
    }
  };

  return (
    <div className="space-y-4 text-slate-200">
      {/* Live Status & 16x2 LCD Preview */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Monitor className="w-4 h-4 text-cyan-400" />
            <span className="text-sm font-black text-white">Live 16×2 LCD Voorbeeld ({terminalId})</span>
          </div>
          <span
            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
              conn.online
                ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-300'
                : conn.statusKind === 'offline_stale'
                ? 'bg-rose-950/70 border-rose-500/40 text-rose-300'
                : 'bg-amber-950/70 border-amber-500/40 text-amber-300'
            }`}
          >
            {conn.headline}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div
            className={`rounded-xl border-4 border-slate-800 px-4 py-3 font-mono text-lg sm:text-xl tracking-wider leading-snug select-all shadow-inner transition-colors ${
              effective.backlightEnabled
                ? 'bg-blue-900 text-cyan-100 shadow-blue-950/80'
                : 'bg-slate-900 text-slate-500'
            }`}
          >
            <div className="whitespace-pre font-bold">{previewLine1}</div>
            <div className="whitespace-pre font-bold">{previewLine2}</div>
          </div>

          <div className="flex-1 text-xs space-y-1.5 text-slate-400">
            <div>
              {hasTempActive ? (
                <span className="text-amber-300 font-bold">
                  Actief tijdelijk bericht ({effective.tempDurationSec > 0 ? `${effective.tempDurationSec}s` : 'blijft tot wissen'}).
                </span>
              ) : customLine1 || customLine2 ? (
                <span className="text-cyan-300 font-bold">Toont jouw permanente rusttekst.</span>
              ) : (
                <span>Toont standaard rustscherm (Terminal-ID & IP-adres).</span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className={`px-2 py-0.5 rounded border ${effective.nfcEnabled ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300' : 'bg-rose-950/60 border-rose-500/40 text-rose-300'}`}>
                NFC: {effective.nfcEnabled ? 'Aan' : 'Uit'}
              </span>
              <span className={`px-2 py-0.5 rounded border ${effective.keypadEnabled ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300' : 'bg-rose-950/60 border-rose-500/40 text-rose-300'}`}>
                Keypad: {effective.keypadEnabled ? 'Aan' : 'Uit'}
              </span>
              <span className={`px-2 py-0.5 rounded border ${effective.backlightEnabled ? 'bg-cyan-950/50 border-cyan-500/30 text-cyan-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
                Schermlicht: {effective.backlightEnabled ? 'Aan' : 'Uit'}
              </span>
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`text-xs font-bold px-3 py-2 rounded-xl border flex items-center gap-2 ${
              feedback.type === 'ok'
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
            }`}
          >
            <Check className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      {/* Hardware Toggles */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-300">
          <Sparkles className="w-4 h-4 text-cyan-400" />
          <span>Hardware Functies In-/Uitschakelen</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            disabled={savingSection === 'nfcEnabled'}
            onClick={() => handleToggleHardware('nfcEnabled', !effective.nfcEnabled, 'NFC-lezer')}
            className={`p-3 rounded-xl border text-left transition flex items-center justify-between gap-2 ${
              effective.nfcEnabled
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100 hover:bg-emerald-950/60'
                : 'bg-rose-950/40 border-rose-500/40 text-rose-200 hover:bg-rose-950/60'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Nfc className={`w-5 h-5 ${effective.nfcEnabled ? 'text-emerald-400' : 'text-rose-400'}`} />
              <div>
                <div className="text-xs font-black">NFC Lezer</div>
                <div className="text-[11px] opacity-80">{effective.nfcEnabled ? 'Ingeschakeld' : 'Uitgeschakeld'}</div>
              </div>
            </div>
            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${effective.nfcEnabled ? 'bg-emerald-500 text-slate-950' : 'bg-rose-500/30 text-rose-200'}`}>
              {effective.nfcEnabled ? 'AAN' : 'UIT'}
            </span>
          </button>

          <button
            type="button"
            disabled={savingSection === 'keypadEnabled'}
            onClick={() => handleToggleHardware('keypadEnabled', !effective.keypadEnabled, 'Keypad (toetsenbord)')}
            className={`p-3 rounded-xl border text-left transition flex items-center justify-between gap-2 ${
              effective.keypadEnabled
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100 hover:bg-emerald-950/60'
                : 'bg-rose-950/40 border-rose-500/40 text-rose-200 hover:bg-rose-950/60'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <KeyRound className={`w-5 h-5 ${effective.keypadEnabled ? 'text-emerald-400' : 'text-rose-400'}`} />
              <div>
                <div className="text-xs font-black">Keypad (4×4)</div>
                <div className="text-[11px] opacity-80">{effective.keypadEnabled ? 'Ingeschakeld' : 'Geblokkeerd'}</div>
              </div>
            </div>
            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${effective.keypadEnabled ? 'bg-emerald-500 text-slate-950' : 'bg-rose-500/30 text-rose-200'}`}>
              {effective.keypadEnabled ? 'AAN' : 'UIT'}
            </span>
          </button>

          <button
            type="button"
            disabled={savingSection === 'backlightEnabled'}
            onClick={() => handleToggleHardware('backlightEnabled', !effective.backlightEnabled, 'Schermverlichting')}
            className={`p-3 rounded-xl border text-left transition flex items-center justify-between gap-2 ${
              effective.backlightEnabled
                ? 'bg-cyan-950/40 border-cyan-500/40 text-cyan-100 hover:bg-cyan-950/60'
                : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Lightbulb className={`w-5 h-5 ${effective.backlightEnabled ? 'text-cyan-400' : 'text-slate-500'}`} />
              <div>
                <div className="text-xs font-black">LCD Licht</div>
                <div className="text-[11px] opacity-80">{effective.backlightEnabled ? 'Verlicht' : 'Gedimd'}</div>
              </div>
            </div>
            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${effective.backlightEnabled ? 'bg-cyan-500 text-slate-950' : 'bg-slate-700 text-slate-300'}`}>
              {effective.backlightEnabled ? 'AAN' : 'UIT'}
            </span>
          </button>
        </div>
      </div>

      {/* Permanent & Temporary LCD Text */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Tijdelijk Bericht */}
        <form onSubmit={handleSendTempMessage} className="rounded-2xl border border-amber-500/30 bg-amber-950/15 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-300">
              <Timer className="w-4 h-4" />
              <span>Tijdelijk Schermbericht</span>
            </div>
            {hasTempActive && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200">
                Nu zichtbaar
              </span>
            )}
          </div>

          <div className="space-y-2">
            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Regel 1 (max 16 tekens)</span>
                <span className="font-mono">{tempLine1.length}/16</span>
              </div>
              <input
                type="text"
                maxLength={16}
                value={tempLine1}
                onChange={(e) => setTempLine1(e.target.value)}
                placeholder="Bijv. Even geduld..."
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Regel 2 (max 16 tekens)</span>
                <span className="font-mono">{tempLine2.length}/16</span>
              </div>
              <input
                type="text"
                maxLength={16}
                value={tempLine2}
                onChange={(e) => setTempLine2(e.target.value)}
                placeholder="Bijv. Kassa gesloten"
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Zichtbaar voor</label>
              <select
                value={tempDurationSec}
                onChange={(e) => setTempDurationSec(Number(e.target.value))}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-amber-400"
              >
                {TEMP_DURATION_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="submit"
              disabled={savingSection === 'temp'}
              className="flex-1 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
            >
              {savingSection === 'temp' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Stuur Tijdelijk</span>
            </button>
            <button
              type="button"
              disabled={savingSection === 'temp'}
              onClick={handleClearTempMessage}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 transition"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>Wissen</span>
            </button>
          </div>
        </form>

        {/* Permanente Schermtekst */}
        <form onSubmit={handleSavePermanentText} className="rounded-2xl border border-cyan-500/30 bg-cyan-950/15 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-cyan-300">
              <Monitor className="w-4 h-4" />
              <span>Permanente Tekst (Altijd in rust)</span>
            </div>
          </div>

          <div className="space-y-2">
            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Regel 1 (leeg = standaardnaam)</span>
                <span className="font-mono">{customLine1.length}/16</span>
              </div>
              <input
                type="text"
                maxLength={16}
                value={customLine1}
                onChange={(e) => setCustomLine1(e.target.value)}
                placeholder={defaultLine1}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Regel 2 (leeg = IP-adres)</span>
                <span className="font-mono">{customLine2.length}/16</span>
              </div>
              <input
                type="text"
                maxLength={16}
                value={customLine2}
                onChange={(e) => setCustomLine2(e.target.value)}
                placeholder={defaultLine2}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="text-[11px] text-slate-400 pt-1">
              Blijft altijd staan in ruststand, ook na opnieuw opstarten van het pinapparaat.
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="submit"
              disabled={savingSection === 'perm'}
              className="flex-1 px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
            >
              {savingSection === 'perm' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>Tekst Opslaan</span>
            </button>
            <button
              type="button"
              disabled={savingSection === 'perm'}
              onClick={handleResetPermanentText}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Standaard</span>
            </button>
          </div>
        </form>
      </div>

      {/* A / B / C / D Knoppen Toewijzen */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-purple-300">
            <Gamepad2 className="w-4 h-4" />
            <span>Functies op A / B / C / D Knoppen</span>
          </div>
          <button
            type="button"
            disabled={savingSection === 'keys_reset'}
            onClick={handleResetKeyActions}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-300 flex items-center gap-1 transition"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Standaard functies</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(
            [
              { keyField: 'keyActionA', letter: 'A', val: effective.keyActionA, color: 'text-rose-300 border-rose-500/30 bg-rose-950/30' },
              { keyField: 'keyActionB', letter: 'B', val: effective.keyActionB, color: 'text-cyan-300 border-cyan-500/30 bg-cyan-950/30' },
              { keyField: 'keyActionC', letter: 'C', val: effective.keyActionC, color: 'text-amber-300 border-amber-500/30 bg-amber-950/30' },
              { keyField: 'keyActionD', letter: 'D', val: effective.keyActionD, color: 'text-emerald-300 border-emerald-500/30 bg-emerald-950/30' },
            ] as const
          ).map((item) => {
            const selectedMeta = TERMINAL_KEY_ACTION_OPTIONS.find((o) => o.value === item.val);
            return (
              <div key={item.letter} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className={`w-7 h-7 rounded-lg border font-black text-sm flex items-center justify-center ${item.color}`}>
                    {item.letter}
                  </span>
                  <div className="flex-1 min-w-0">
                    <select
                      value={item.val}
                      disabled={savingSection === item.keyField}
                      onChange={(e) =>
                        handleChangeKeyAction(
                          item.keyField,
                          item.letter,
                          e.target.value as HardwareTerminalKeyAction
                        )
                      }
                      className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-purple-400"
                    >
                      {TERMINAL_KEY_ACTION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {selectedMeta && (
                  <p className="text-[11px] text-slate-400 leading-snug">{selectedMeta.description}</p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface TerminalCustomizationModalProps {
  isOpen: boolean;
  onClose: () => void;
  terminalId: string;
  liveState: HardwareTerminalState | null;
}

export const TerminalCustomizationModal: React.FC<TerminalCustomizationModalProps> = ({
  isOpen,
  onClose,
  terminalId,
  liveState,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[130] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-700/80 bg-slate-900 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-slate-900/95 backdrop-blur border-b border-slate-800">
          <div>
            <h3 className="text-base font-black text-white">Pinapparaat Aanpassen</h3>
            <p className="text-xs text-slate-400">
              Schermtekst, tijdelijke melding, NFC/Keypad en A/B/C/D knopfuncties voor{' '}
              <span className="font-mono text-cyan-300">{terminalId || 'geen ID'}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
            title="Sluiten"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5">
          <TerminalCustomizationPanel terminalId={terminalId} liveState={liveState} />
        </div>
      </div>
    </div>
  );
};
