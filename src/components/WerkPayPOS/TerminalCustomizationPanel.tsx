import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  clearTemporaryTerminalMessage,
  DEFAULT_STATUS_KEY_ACTIONS,
  DEFAULT_TERMINAL_KEY_ACTIONS,
  dismissHardwareTerminalBell,
  getHardwareTerminalConnectionStatus,
  getHardwareTerminalEffectiveConfig,
  getTimedMessageRemainingSec,
  HardwareTerminalKeyAction,
  HardwareTerminalState,
  replyToHardwareTerminalBell,
  saveHardwareTerminalConfig,
  sendTemporaryTerminalMessage,
  TERMINAL_KEY_ACTION_OPTIONS,
  TERMINAL_TEXT_STATUS_OPTIONS,
  TerminalKeyStatusMode,
  TerminalStatusTextLines,
  TerminalTextStatusKey,
  triggerHardwareTerminalBell,
} from '../../services/firebase';
import { useApp } from '../../context/AppContext';
import { guardedPlaySpeech } from '../../services/announcementGuard';
import {
  BellRing,
  Check,
  Eraser,
  Eye,
  EyeOff,
  Gamepad2,
  KeyRound,
  Lightbulb,
  Loader2,
  Monitor,
  MonitorOff,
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

const TEMP_DURATION_QUICK_PRESETS: Array<{ value: number; label: string }> = [
  { value: 10, label: '10s' },
  { value: 30, label: '30s' },
  { value: 60, label: '1 min' },
  { value: 300, label: '5 min' },
  { value: 0, label: 'Tot wissen' },
];

function padLcdLine(text: string): string {
  return String(text || '').slice(0, 16).padEnd(16, ' ');
}

function renderStatusSampleLine(
  template: string,
  terminalId: string,
  ip: string
): string {
  return String(template || '')
    .replace(/\{id\}/g, terminalId || 'pin01')
    .replace(/\{ip\}/g, ip || '192.168.1.42')
    .replace(/\{bedrag\}/g, '12.50')
    .replace(/\{order\}/g, '42')
    .replace(/\{naam\}/g, 'Joas')
    .replace(/\{reden\}/g, 'Te weinig saldo!');
}

export const TerminalCustomizationPanel: React.FC<TerminalCustomizationPanelProps> = ({
  terminalId,
  liveState,
}) => {
  const { currentPosUser, authorizeCashStaffUser, managerOverride, isBellStaffAvailable } = useApp();
  const canRespondToBell = Boolean(managerOverride || authorizeCashStaffUser(currentPosUser));
  const effective = useMemo(() => getHardwareTerminalEffectiveConfig(liveState), [liveState]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const conn = useMemo(() => getHardwareTerminalConnectionStatus(liveState, nowMs), [liveState, nowMs]);

  // Temporary message composer state
  const [tempLine1, setTempLine1] = useState(effective.tempLine1);
  const [tempLine2, setTempLine2] = useState(effective.tempLine2);
  const [tempDurationInput, setTempDurationInput] = useState<string>(
    String(effective.tempDurationSec > 0 ? effective.tempDurationSec : 30)
  );
  const lastSyncedTempIdRef = useRef<string>('');

  // Status text editing state
  const [selectedTextStatus, setSelectedTextStatus] = useState<TerminalTextStatusKey>('idle');
  const [previewMode, setPreviewMode] = useState<'live' | 'selected_status'>('live');
  const [draftStatusTexts, setDraftStatusTexts] = useState<Record<TerminalTextStatusKey, TerminalStatusTextLines>>(
    () => effective.statusTexts
  );

  // Key mapping status mode tab
  const [keyStatusMode, setKeyStatusMode] = useState<TerminalKeyStatusMode>('idle');

  const [savingSection, setSavingSection] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // 1-second timer so live preview countdown & expiration happen smoothly to the second
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setDraftStatusTexts(effective.statusTexts);
  }, [effective.statusTexts, terminalId]);

  useEffect(() => {
    if (effective.tempMsgId && effective.tempMsgId !== lastSyncedTempIdRef.current) {
      lastSyncedTempIdRef.current = effective.tempMsgId;
      setTempLine1(effective.tempLine1);
      setTempLine2(effective.tempLine2);
      setTempDurationInput(String(effective.tempDurationSec));
    } else if (!effective.tempMsgId && lastSyncedTempIdRef.current) {
      lastSyncedTempIdRef.current = '';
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
        Stel eerst een eigen Pinapparaat Terminal-ID in om schermtekst, statusschermen, tijdelijke berichten, scherm/tekst/backlight en knopfuncties (A/B/C/D/*/#) te beheren.
      </div>
    );
  }

  // Check timed temporary message AND timed Balie Bel reply message
  const tempTiming = getTimedMessageRemainingSec(
    effective.tempMsgId,
    effective.tempDurationSec,
    nowMs
  );
  const hasTempActive = Boolean(
    tempTiming.active && (effective.tempLine1 || effective.tempLine2)
  );

  const bellReplyTiming = getTimedMessageRemainingSec(
    liveState?.bellReplyId,
    liveState?.bellReplyDurationSec ?? 8,
    nowMs
  );
  const hasBellReplyActive = Boolean(
    bellReplyTiming.active && (liveState?.bellReplyLine1 || liveState?.bellReplyLine2)
  );

  const activeTextMeta =
    TERMINAL_TEXT_STATUS_OPTIONS.find((o) => o.key === selectedTextStatus) ||
    TERMINAL_TEXT_STATUS_OPTIONS[0];
  const currentDraftLines = draftStatusTexts[selectedTextStatus] || { line1: '', line2: '' };

  const defaultIdleLine1 = `WerkPay ${terminalId}`.slice(0, 16);
  const defaultIdleLine2 = (conn.ip || '192.168.1.42').slice(0, 16);

  // Determine what the 16x2 preview shows
  let rawPreview1 = '';
  let rawPreview2 = '';
  let previewCaption = '';

  if (previewMode === 'selected_status') {
    const edited1 = currentDraftLines.line1.trim();
    const edited2 = currentDraftLines.line2.trim();
    if (selectedTextStatus === 'idle') {
      rawPreview1 = edited1 || defaultIdleLine1;
      rawPreview2 = edited2 || defaultIdleLine2;
    } else if (selectedTextStatus === 'payPin') {
      rawPreview1 = edited1 || activeTextMeta.sampleLine1;
      rawPreview2 = `${(edited2 || 'PIN: ').slice(0, 10)}****`;
    } else {
      rawPreview1 = edited1
        ? renderStatusSampleLine(edited1, terminalId, conn.ip)
        : activeTextMeta.sampleLine1;
      rawPreview2 = edited2
        ? renderStatusSampleLine(edited2, terminalId, conn.ip)
        : activeTextMeta.sampleLine2;
    }
    previewCaption = `Voorbeeld van status: ${activeTextMeta.label}`;
  } else if (hasBellReplyActive) {
    rawPreview1 = liveState?.bellReplyLine1 || '';
    rawPreview2 = liveState?.bellReplyLine2 || '';
    previewCaption =
      bellReplyTiming.remainingSec !== null
        ? `Balie-bel reactie op scherm (nog ${bellReplyTiming.remainingSec}s)`
        : 'Balie-bel reactie actief op scherm';
  } else if (hasTempActive) {
    rawPreview1 = effective.tempLine1;
    rawPreview2 = effective.tempLine2;
    previewCaption =
      tempTiming.remainingSec !== null
        ? `Tijdelijk bericht actief · gaat over ${tempTiming.remainingSec}s terug naar rustscherm`
        : 'Tijdelijk bericht actief (blijft tot handmatig wissen)';
  } else {
    const idleDraft = draftStatusTexts.idle;
    rawPreview1 = idleDraft?.line1 || effective.customLine1 || defaultIdleLine1;
    rawPreview2 = idleDraft?.line2 || effective.customLine2 || defaultIdleLine2;
    previewCaption =
      idleDraft?.line1 || idleDraft?.line2
        ? 'Toont jouw aangepaste rusttekst.'
        : 'Toont standaard rustscherm (Terminal-ID & IP-adres).';
  }

  const lcdPowerOn = effective.screenEnabled;
  const lcdBacklightLit = lcdPowerOn && effective.backlightEnabled;
  const lcdTextVisible = lcdPowerOn && effective.displayTextEnabled;

  const previewLine1 = lcdTextVisible ? padLcdLine(rawPreview1) : '                ';
  const previewLine2 = lcdTextVisible ? padLcdLine(rawPreview2) : '                ';

  const parsedTempDur = Math.max(0, Math.min(86400, Math.floor(Number(tempDurationInput) || 0)));

  const handleSaveStatusText = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSection('status_text');
    try {
      const clean1 = currentDraftLines.line1.slice(0, 16);
      const clean2 = currentDraftLines.line2.slice(0, selectedTextStatus === 'payPin' ? 10 : 16);
      await saveHardwareTerminalConfig(terminalId, {
        ...(selectedTextStatus === 'idle' ? { customLine1: clean1, customLine2: clean2 } : {}),
        statusTexts: {
          [selectedTextStatus]: { line1: clean1, line2: clean2 },
        },
      });
      showNotice('ok', `Tekst voor "${activeTextMeta.label}" opgeslagen.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Opslaan mislukt.');
    } finally {
      setSavingSection(null);
    }
  };

  const handleResetStatusText = async () => {
    setDraftStatusTexts((prev) => ({
      ...prev,
      [selectedTextStatus]: { line1: '', line2: '' },
    }));
    setSavingSection('status_text');
    try {
      await saveHardwareTerminalConfig(terminalId, {
        ...(selectedTextStatus === 'idle' ? { customLine1: '', customLine2: '' } : {}),
        statusTexts: {
          [selectedTextStatus]: { line1: '', line2: '' },
        },
      });
      showNotice('ok', `Standaard tekst voor "${activeTextMeta.label}" hersteld.`);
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
    setPreviewMode('live');
    try {
      await sendTemporaryTerminalMessage(
        terminalId,
        tempLine1.slice(0, 16),
        tempLine2.slice(0, 16),
        parsedTempDur
      );
      showNotice(
        'ok',
        parsedTempDur > 0
          ? `Tijdelijk bericht verzonden (${parsedTempDur}s).`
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
    field: 'screenEnabled' | 'displayTextEnabled' | 'backlightEnabled' | 'nfcEnabled' | 'keypadEnabled',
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
    keyChar: 'A' | 'B' | 'C' | 'D' | '*' | '#',
    action: HardwareTerminalKeyAction
  ) => {
    const saveId = `key_${keyStatusMode}_${keyChar}`;
    setSavingSection(saveId);
    try {
      if (keyStatusMode === 'idle') {
        const fieldMap: Record<'A' | 'B' | 'C' | 'D' | '*' | '#', keyof typeof DEFAULT_TERMINAL_KEY_ACTIONS> = {
          A: 'keyActionA',
          B: 'keyActionB',
          C: 'keyActionC',
          D: 'keyActionD',
          '*': 'keyActionStar',
          '#': 'keyActionHash',
        };
        await saveHardwareTerminalConfig(terminalId, { [fieldMap[keyChar]]: action });
      } else if (keyChar === 'A' || keyChar === 'B' || keyChar === 'C' || keyChar === 'D') {
        await saveHardwareTerminalConfig(terminalId, {
          statusKeyActions: {
            [keyStatusMode]: {
              ...effective.statusKeyActions[keyStatusMode],
              [keyChar]: action,
            },
          },
        });
      }
      showNotice('ok', `Knop ${keyChar} (${keyStatusMode.toUpperCase()}) bijgewerkt.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Knop opslaan mislukt.');
    } finally {
      setSavingSection(null);
    }
  };

  const handleResetKeyActions = async () => {
    setSavingSection('keys_reset');
    try {
      await saveHardwareTerminalConfig(terminalId, {
        ...DEFAULT_TERMINAL_KEY_ACTIONS,
        statusKeyActions: {
          scan: { ...DEFAULT_STATUS_KEY_ACTIONS.scan },
          pin: { ...DEFAULT_STATUS_KEY_ACTIONS.pin },
        },
      });
      showNotice('ok', 'Alle knoppen in alle statussen hersteld naar standaard.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Herstellen mislukt.');
    } finally {
      setSavingSection(null);
    }
  };

  const handleTriggerBellFromWeb = async () => {
    setSavingSection('bell_test');
    try {
      if (!isBellStaffAvailable) {
        await replyToHardwareTerminalBell(terminalId, 'Geen medewerker', 'beschikbaar!', 8);
        guardedPlaySpeech('Er is momenteel geen medewerker beschikbaar.', 0, terminalId, { fromBroadcast: true });
        showNotice('err', 'Geen medewerker beschikbaar. Melding getoond op dit pinapparaat.');
        return;
      }
      await triggerHardwareTerminalBell(terminalId);
      showNotice('ok', 'Balie Bel signaal verstuurd!');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Balie bel testen mislukt.');
    } finally {
      setSavingSection(null);
    }
  };

  const idleKeyItems: Array<{
    keyChar: 'A' | 'B' | 'C' | 'D' | '*' | '#';
    label: string;
    val: HardwareTerminalKeyAction;
    color: string;
  }> = [
    { keyChar: 'A', label: 'A', val: effective.keyActionA, color: 'text-rose-300 border-rose-500/30 bg-rose-950/30' },
    { keyChar: 'B', label: 'B', val: effective.keyActionB, color: 'text-cyan-300 border-cyan-500/30 bg-cyan-950/30' },
    { keyChar: 'C', label: 'C', val: effective.keyActionC, color: 'text-amber-300 border-amber-500/30 bg-amber-950/30' },
    { keyChar: 'D', label: 'D', val: effective.keyActionD, color: 'text-emerald-300 border-emerald-500/30 bg-emerald-950/30' },
    { keyChar: '*', label: '*', val: effective.keyActionStar, color: 'text-fuchsia-300 border-fuchsia-500/30 bg-fuchsia-950/30' },
    { keyChar: '#', label: '#', val: effective.keyActionHash, color: 'text-indigo-300 border-indigo-500/30 bg-indigo-950/30' },
  ];

  const abcdModeItems: Array<{
    keyChar: 'A' | 'B' | 'C' | 'D';
    label: string;
    val: HardwareTerminalKeyAction;
    color: string;
  }> = [
    { keyChar: 'A', label: 'A', val: effective.statusKeyActions[keyStatusMode === 'pin' ? 'pin' : 'scan'].A, color: 'text-rose-300 border-rose-500/30 bg-rose-950/30' },
    { keyChar: 'B', label: 'B', val: effective.statusKeyActions[keyStatusMode === 'pin' ? 'pin' : 'scan'].B, color: 'text-cyan-300 border-cyan-500/30 bg-cyan-950/30' },
    { keyChar: 'C', label: 'C', val: effective.statusKeyActions[keyStatusMode === 'pin' ? 'pin' : 'scan'].C, color: 'text-amber-300 border-amber-500/30 bg-amber-950/30' },
    { keyChar: 'D', label: 'D', val: effective.statusKeyActions[keyStatusMode === 'pin' ? 'pin' : 'scan'].D, color: 'text-emerald-300 border-emerald-500/30 bg-emerald-950/30' },
  ];

  return (
    <div className="space-y-4 text-slate-200">
      {/* Live Balie Bel Status Banner (alleen met contant-rechten) */}
      {liveState?.bellActive && canRespondToBell && (
        <div className="rounded-2xl border-2 border-cyan-400 bg-cyan-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-3">
            <BellRing className="w-6 h-6 text-cyan-300 shrink-0" />
            <div>
              <div className="text-sm font-black text-white">Balie Bel gaat af op {terminalId}!</div>
              <div className="text-xs text-cyan-200">Reageer direct op het schermpje of meld af.</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => replyToHardwareTerminalBell(terminalId, 'Ik kom eraan!', 'Een momentje aub', 8)}
              className="px-3 py-1.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-black"
            >
              Ik kom eraan!
            </button>
            <button
              type="button"
              onClick={() => replyToHardwareTerminalBell(terminalId, 'Order is klaar!', 'Haal maar op!', 8)}
              className="px-3 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-black"
            >
              Order is klaar
            </button>
            <button
              type="button"
              onClick={() => dismissHardwareTerminalBell(terminalId)}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold"
            >
              Afhandelen
            </button>
          </div>
        </div>
      )}

      {/* Hardware Model (v1 Pico W vs v2 ESP32 CYD) & v2 Theme */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-black uppercase tracking-wider text-slate-300">
            Hardware Type &amp; Schermthema (Database-gestuurd)
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            OTA Model: {effective.hwType}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="flex gap-2">
            {(
              [
                { id: 'v1_picow', label: 'v1 Pico W (16×2 LCD)' },
                { id: 'v2_esp32_cyd', label: 'v2 ESP32-2432S024 (2.4" TFT)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={savingSection === 'hwType'}
                onClick={async () => {
                  setSavingSection('hwType');
                  try {
                    await saveHardwareTerminalConfig(terminalId, { hwType: opt.id });
                    showNotice('ok', `Hardwaremodel gezet op ${opt.label}.`);
                  } catch {
                    showNotice('err', 'Opslaan van hardwaremodel mislukt.');
                  } finally {
                    setSavingSection(null);
                  }
                }}
                className={`flex-1 px-3 py-2 rounded-xl text-xs font-bold border transition ${
                  effective.hwType === opt.id
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-400 mr-1">v2 Kleurthema:</span>
            {[
              { id: 'cyan', label: 'Cyan', cls: 'bg-cyan-500' },
              { id: 'emerald', label: 'Groen', cls: 'bg-emerald-500' },
              { id: 'amber', label: 'Goud', cls: 'bg-amber-500' },
              { id: 'rose', label: 'Rood', cls: 'bg-rose-500' },
              { id: 'violet', label: 'Paars', cls: 'bg-violet-500' },
              { id: 'blue', label: 'Blauw', cls: 'bg-blue-500' },
            ].map((theme) => (
              <button
                key={theme.id}
                type="button"
                disabled={savingSection === 'themeColor'}
                onClick={async () => {
                  setSavingSection('themeColor');
                  try {
                    await saveHardwareTerminalConfig(terminalId, { themeColor: theme.id });
                    showNotice('ok', `Themakleur bijgewerkt naar ${theme.label}.`);
                  } catch {
                    showNotice('err', 'Themakleur opslaan mislukt.');
                  } finally {
                    setSavingSection(null);
                  }
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                  effective.themeColor === theme.id
                    ? 'border-white bg-slate-800 text-white'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
                }`}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${theme.cls}`} />
                <span>{theme.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Status & 16x2 LCD / CYD TFT Preview */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Monitor className="w-4 h-4 text-cyan-400" />
            <span className="text-sm font-black text-white">
              {effective.hwType === 'v2_esp32_cyd'
                ? `Live v2 CYD TFT (320×240) Voorbeeld (${terminalId})`
                : `Live 16×2 LCD Voorbeeld (${terminalId})`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-900 border border-slate-800 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setPreviewMode('live')}
                className={`px-2.5 py-1 rounded-lg transition ${previewMode === 'live' ? 'bg-cyan-500 text-slate-950 font-black' : 'text-slate-400 hover:text-white'}`}
              >
                Live Scherm
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('selected_status')}
                className={`px-2.5 py-1 rounded-lg transition ${previewMode === 'selected_status' ? 'bg-purple-500 text-white font-black' : 'text-slate-400 hover:text-white'}`}
              >
                Test Status ({activeTextMeta.label})
              </button>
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
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          {effective.hwType === 'v2_esp32_cyd' ? (
            <div
              className={`rounded-2xl border-4 border-slate-700 w-72 overflow-hidden shadow-inner transition-colors ${
                !lcdPowerOn ? 'bg-black opacity-40' : 'bg-[#090D16]'
              }`}
            >
              <div
                className={`px-3 py-1.5 flex items-center justify-between text-[11px] font-black uppercase tracking-wider text-slate-950 ${
                  effective.themeColor === 'emerald'
                    ? 'bg-emerald-400'
                    : effective.themeColor === 'amber'
                    ? 'bg-amber-400'
                    : effective.themeColor === 'rose'
                    ? 'bg-rose-400'
                    : effective.themeColor === 'violet'
                    ? 'bg-violet-400'
                    : effective.themeColor === 'blue'
                    ? 'bg-blue-400'
                    : 'bg-cyan-400'
                }`}
              >
                <span>WERKPAY v2 · {terminalId}</span>
                <span>{conn.online ? 'ONLINE' : 'STANDBY'}</span>
              </div>
              <div className={`px-4 py-4 font-mono space-y-1.5 ${!lcdTextVisible ? 'opacity-0' : ''}`}>
                <div className="text-sm font-black text-white truncate">{rawPreview1 || 'WerkPay Terminal'}</div>
                <div className="text-xs font-bold text-slate-300 truncate">{rawPreview2 || 'Klaar voor pas'}</div>
              </div>
              <div className="px-3 py-1.5 bg-slate-900/90 border-t border-slate-800 flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>PN532 I2C</span>
                <span>BL: {effective.backlightEnabled ? 'AAN' : 'UIT'}</span>
              </div>
            </div>
          ) : (
            <div
              className={`rounded-xl border-4 border-slate-800 px-4 py-3 font-mono text-lg sm:text-xl tracking-wider leading-snug select-all shadow-inner transition-colors relative ${
                !lcdPowerOn
                  ? 'bg-black text-transparent'
                  : lcdBacklightLit
                  ? 'bg-blue-900 text-cyan-100 shadow-blue-950/80'
                  : 'bg-slate-900 text-slate-400'
              }`}
            >
              <div className={`whitespace-pre font-bold ${!lcdTextVisible ? 'opacity-0' : ''}`}>{previewLine1}</div>
              <div className={`whitespace-pre font-bold ${!lcdTextVisible ? 'opacity-0' : ''}`}>{previewLine2}</div>
              {!lcdPowerOn && (
                <div className="text-[10px] font-sans font-bold text-slate-500 mt-1 text-center">
                  Hele scherm staat UIT
                </div>
              )}
            </div>
          )}

          <div className="flex-1 text-xs space-y-1.5 text-slate-400">
            <div className={hasTempActive || hasBellReplyActive ? 'text-amber-300 font-bold' : 'text-slate-300 font-medium'}>
              {previewCaption}
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className={`px-2 py-0.5 rounded border ${effective.screenEnabled ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300' : 'bg-rose-950/60 border-rose-500/40 text-rose-300'}`}>
                Scherm: {effective.screenEnabled ? 'Aan' : 'Uit'}
              </span>
              <span className={`px-2 py-0.5 rounded border ${effective.displayTextEnabled ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300' : 'bg-rose-950/60 border-rose-500/40 text-rose-300'}`}>
                Tekst: {effective.displayTextEnabled ? 'Aan' : 'Verborgen'}
              </span>
              <span className={`px-2 py-0.5 rounded border ${effective.backlightEnabled ? 'bg-cyan-950/50 border-cyan-500/30 text-cyan-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
                Backlight: {effective.backlightEnabled ? 'Aan' : 'Uit'}
              </span>
              <span className={`px-2 py-0.5 rounded border ${effective.nfcEnabled ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300' : 'bg-rose-950/60 border-rose-500/40 text-rose-300'}`}>
                NFC: {effective.nfcEnabled ? 'Aan' : 'Uit'}
              </span>
              <span className={`px-2 py-0.5 rounded border ${effective.keypadEnabled ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300' : 'bg-rose-950/60 border-rose-500/40 text-rose-300'}`}>
                Keypad: {effective.keypadEnabled ? 'Aan' : 'Uit'}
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

      {/* Scherm, Tekst, Backlight & Hardware Schakelaars (allemaal los aan/uit) */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-300">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <span>Scherm, Tekst, Backlight &amp; Hardware Los Bedienen</span>
          </div>
          <button
            type="button"
            disabled={savingSection === 'bell_test'}
            onClick={handleTriggerBellFromWeb}
            className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-[11px] font-bold text-cyan-200 flex items-center gap-1.5 transition"
          >
            <BellRing className="w-3.5 h-3.5" />
            <span>Test Balie Bel</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {/* 1. Hele Scherm */}
          <button
            type="button"
            disabled={savingSection === 'screenEnabled'}
            onClick={() => handleToggleHardware('screenEnabled', !effective.screenEnabled, 'Hele scherm')}
            className={`p-3 rounded-xl border text-left transition flex items-center justify-between gap-2 ${
              effective.screenEnabled
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100 hover:bg-emerald-950/60'
                : 'bg-rose-950/40 border-rose-500/40 text-rose-200 hover:bg-rose-950/60'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {effective.screenEnabled ? <Monitor className="w-5 h-5 text-emerald-400" /> : <MonitorOff className="w-5 h-5 text-rose-400" />}
              <div>
                <div className="text-xs font-black">Hele Scherm</div>
                <div className="text-[11px] opacity-80">{effective.screenEnabled ? 'Scherm actief' : 'Alles uitgeschakeld'}</div>
              </div>
            </div>
            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${effective.screenEnabled ? 'bg-emerald-500 text-slate-950' : 'bg-rose-500/30 text-rose-200'}`}>
              {effective.screenEnabled ? 'AAN' : 'UIT'}
            </span>
          </button>

          {/* 2. Alleen Schermtekst (Pixels) */}
          <button
            type="button"
            disabled={savingSection === 'displayTextEnabled'}
            onClick={() => handleToggleHardware('displayTextEnabled', !effective.displayTextEnabled, 'Schermtekst')}
            className={`p-3 rounded-xl border text-left transition flex items-center justify-between gap-2 ${
              effective.displayTextEnabled
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100 hover:bg-emerald-950/60'
                : 'bg-amber-950/40 border-amber-500/40 text-amber-200 hover:bg-amber-950/60'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {effective.displayTextEnabled ? <Eye className="w-5 h-5 text-emerald-400" /> : <EyeOff className="w-5 h-5 text-amber-400" />}
              <div>
                <div className="text-xs font-black">Alleen Tekst</div>
                <div className="text-[11px] opacity-80">{effective.displayTextEnabled ? 'Tekst zichtbaar' : 'Tekst verborgen'}</div>
              </div>
            </div>
            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${effective.displayTextEnabled ? 'bg-emerald-500 text-slate-950' : 'bg-amber-500/30 text-amber-200'}`}>
              {effective.displayTextEnabled ? 'AAN' : 'UIT'}
            </span>
          </button>

          {/* 3. Alleen Backlight */}
          <button
            type="button"
            disabled={savingSection === 'backlightEnabled'}
            onClick={() => handleToggleHardware('backlightEnabled', !effective.backlightEnabled, 'Backlight')}
            className={`p-3 rounded-xl border text-left transition flex items-center justify-between gap-2 ${
              effective.backlightEnabled
                ? 'bg-cyan-950/40 border-cyan-500/40 text-cyan-100 hover:bg-cyan-950/60'
                : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Lightbulb className={`w-5 h-5 ${effective.backlightEnabled ? 'text-cyan-400' : 'text-slate-500'}`} />
              <div>
                <div className="text-xs font-black">Alleen Backlight</div>
                <div className="text-[11px] opacity-80">{effective.backlightEnabled ? 'Verlichting aan' : 'Verlichting uit'}</div>
              </div>
            </div>
            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${effective.backlightEnabled ? 'bg-cyan-500 text-slate-950' : 'bg-slate-700 text-slate-300'}`}>
              {effective.backlightEnabled ? 'AAN' : 'UIT'}
            </span>
          </button>

          {/* 4. NFC Lezer */}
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

          {/* 5. Keypad */}
          <button
            type="button"
            disabled={savingSection === 'keypadEnabled'}
            onClick={() => handleToggleHardware('keypadEnabled', !effective.keypadEnabled, 'Keypad (toetsenbord)')}
            className={`p-3 rounded-xl border text-left transition flex items-center justify-between gap-2 sm:col-span-1 lg:col-span-2 ${
              effective.keypadEnabled
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100 hover:bg-emerald-950/60'
                : 'bg-rose-950/40 border-rose-500/40 text-rose-200 hover:bg-rose-950/60'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <KeyRound className={`w-5 h-5 ${effective.keypadEnabled ? 'text-emerald-400' : 'text-rose-400'}`} />
              <div>
                <div className="text-xs font-black">Keypad (4×4 Toetsenbord)</div>
                <div className="text-[11px] opacity-80">{effective.keypadEnabled ? 'Toetsen actief' : 'Alle toetsen geblokkeerd'}</div>
              </div>
            </div>
            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${effective.keypadEnabled ? 'bg-emerald-500 text-slate-950' : 'bg-rose-500/30 text-rose-200'}`}>
              {effective.keypadEnabled ? 'AAN' : 'UIT'}
            </span>
          </button>
        </div>
      </div>

      {/* Tijdelijk Bericht & Tekst per Status */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Tijdelijk Bericht met Vrije Tijd Invoer */}
        <form onSubmit={handleSendTempMessage} className="rounded-2xl border border-amber-500/30 bg-amber-950/15 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-300">
              <Timer className="w-4 h-4" />
              <span>Tijdelijk Schermbericht</span>
            </div>
            {hasTempActive && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200">
                {tempTiming.remainingSec !== null ? `Nog ${tempTiming.remainingSec}s` : 'Nu zichtbaar'}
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

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Tijd in seconden (0 = tot wissen)</span>
                <span className="font-mono text-amber-300 font-bold">
                  {parsedTempDur === 0 ? 'Handmatig wissen' : `${parsedTempDur} sec`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={86400}
                  value={tempDurationInput}
                  onChange={(e) => setTempDurationInput(e.target.value)}
                  placeholder="30"
                  className="w-24 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono font-bold text-white focus:outline-none focus:border-amber-400"
                />
                <div className="flex flex-wrap gap-1 flex-1">
                  {TEMP_DURATION_QUICK_PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => setTempDurationInput(String(p.value))}
                      className={`px-2 py-1.5 rounded-lg text-[10px] font-bold border transition ${
                        parsedTempDur === p.value
                          ? 'bg-amber-500 text-slate-950 border-amber-400 font-black'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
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

        {/* Schermtekst per Status Aanpassen */}
        <form onSubmit={handleSaveStatusText} className="rounded-2xl border border-cyan-500/30 bg-cyan-950/15 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-cyan-300">
              <Monitor className="w-4 h-4" />
              <span>Schermtekst per Status</span>
            </div>
          </div>

          {/* Status tabs */}
          <div className="flex flex-wrap gap-1">
            {TERMINAL_TEXT_STATUS_OPTIONS.map((st) => {
              const hasCustom = Boolean(
                draftStatusTexts[st.key]?.line1 || draftStatusTexts[st.key]?.line2
              );
              return (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => {
                    setSelectedTextStatus(st.key);
                    setPreviewMode('selected_status');
                  }}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                    selectedTextStatus === st.key
                      ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-black'
                      : hasCustom
                      ? 'bg-cyan-950/60 border-cyan-500/40 text-cyan-200 hover:bg-cyan-900/50'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-2">
            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Regel 1 (leeg = standaard: {activeTextMeta.defaultLine1})</span>
                <span className="font-mono">{currentDraftLines.line1.length}/16</span>
              </div>
              <input
                type="text"
                maxLength={16}
                value={currentDraftLines.line1}
                onChange={(e) => {
                  const v = e.target.value;
                  setDraftStatusTexts((prev) => ({
                    ...prev,
                    [selectedTextStatus]: { ...prev[selectedTextStatus], line1: v },
                  }));
                  setPreviewMode('selected_status');
                }}
                placeholder={activeTextMeta.defaultLine1}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Regel 2 (leeg = standaard: {activeTextMeta.defaultLine2})</span>
                <span className="font-mono">
                  {currentDraftLines.line2.length}/{selectedTextStatus === 'payPin' ? 10 : 16}
                </span>
              </div>
              <input
                type="text"
                maxLength={selectedTextStatus === 'payPin' ? 10 : 16}
                value={currentDraftLines.line2}
                onChange={(e) => {
                  const v = e.target.value;
                  setDraftStatusTexts((prev) => ({
                    ...prev,
                    [selectedTextStatus]: { ...prev[selectedTextStatus], line2: v },
                  }));
                  setPreviewMode('selected_status');
                }}
                placeholder={activeTextMeta.defaultLine2}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="text-[11px] text-slate-400">{activeTextMeta.hint}</div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="submit"
              disabled={savingSection === 'status_text'}
              className="flex-1 px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
            >
              {savingSection === 'status_text' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>Status Tekst Opslaan</span>
            </button>
            <button
              type="button"
              disabled={savingSection === 'status_text'}
              onClick={handleResetStatusText}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Standaard</span>
            </button>
          </div>
        </form>
      </div>

      {/* Alle Niet-Cijfer Knoppen (A, B, C, D, Ster, Hekje) per Status Aanpassen */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-purple-300">
            <Gamepad2 className="w-4 h-4" />
            <span>Alle Knoppen (A, B, C, D, *, #) per Status</span>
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

        {/* Status selector for keys */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'idle', label: 'Ruststand (IDLE · A,B,C,D,*,#)' },
              { id: 'scan', label: 'Wachten op Pas (A,B,C,D)' },
              { id: 'pin', label: 'Pincode invoeren (A,B,C,D)' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setKeyStatusMode(m.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                keyStatusMode === m.id
                  ? 'bg-purple-500 text-white border-purple-400 font-black'
                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {keyStatusMode === 'idle' && (
          <p className="text-[11px] text-slate-400">
            Cijfers 0 t/m 9 blijven altijd vrij. In <strong>IDLE</strong> zijn alle overige toetsen (<strong>A, B, C, D, * en #</strong>) volledig instelbaar.
          </p>
        )}
        {keyStatusMode === 'scan' && (
          <p className="text-[11px] text-slate-400">
            Tijdens het wachten op een NFC-pas (betalen, koppelen of saldo-check) kun je <strong>A, B, C, D</strong> apart instellen.
          </p>
        )}
        {keyStatusMode === 'pin' && (
          <p className="text-[11px] text-amber-300">
            Tijdens Pincode invoeren blijven <strong>*</strong> (Wis cijfer) en <strong>#</strong> (Bevestig PIN) vast voor veilige invoer; <strong>A, B, C, D</strong> zijn vrij instelbaar.
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(keyStatusMode === 'idle' ? idleKeyItems : abcdModeItems).map((item) => {
            const selectedMeta = TERMINAL_KEY_ACTION_OPTIONS.find((o) => o.value === item.val);
            const saveKeyId = `key_${keyStatusMode}_${item.keyChar}`;
            return (
              <div key={item.keyChar} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className={`w-7 h-7 rounded-lg border font-black text-sm flex items-center justify-center ${item.color}`}>
                    {item.label}
                  </span>
                  <div className="flex-1 min-w-0">
                    <select
                      value={item.val}
                      disabled={savingSection === saveKeyId}
                      onChange={(e) =>
                        handleChangeKeyAction(
                          item.keyChar,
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
      <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-700/80 bg-slate-900 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-slate-900/95 backdrop-blur border-b border-slate-800">
          <div>
            <h3 className="text-base font-black text-white">Pinapparaat Aanpassen</h3>
            <p className="text-xs text-slate-400">
              Scherm/tekst/backlight, tijdelijke melding, statusschermen en A/B/C/D/*/# knoppen voor{' '}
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
