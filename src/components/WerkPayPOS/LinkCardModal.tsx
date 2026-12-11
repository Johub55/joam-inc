import React, { useState, useEffect, useRef } from 'react';
import { showToast } from '../../services/appToast';
import { useApp } from '../../context/AppContext';
import {
  claimHardwareTerminalLinkMode,
  extractTerminalLockOwner,
  getActiveHardwareTerminalId,
  getTerminalTabSessionId,
  HARDWARE_TERMINAL_EVENT,
  releaseHardwareTerminalIfOwned,
  setHardwareTerminalLinked,
  setHardwareTerminalResult,
  setHardwareTerminalIdle,
  subscribeHardwareTerminal,
  unregisterInTabClaimToken,
} from '../../services/firebase';
import { getAllBankAccountsFromFirestore } from '../../services/firestoreSync';
import { TerminalSelector } from './TerminalSelector';
import {
  normalizeCardUid,
  isVirtualCardNumber,
  parseLinkedUids,
} from '../../services/store';
import { getWebNfcSupportInfo, startWebNfcScan, writeWerkPayNdefTag } from '../../services/webNfc';
import { CheckCircle2, Radio, Loader2, Tag, AlertTriangle, Plus, Smartphone } from 'lucide-react';

interface LinkCardModalProps {
  onClose: () => void;
  username: string;
  defaultMode?: 'primary' | 'extra';
}

export const LinkCardModal: React.FC<LinkCardModalProps> = ({
  onClose,
  username,
  defaultMode = 'primary',
}) => {
  const { bankAccounts, posUsers, saveBankAccount } = useApp();
  const [terminalId, setTerminalId] = useState<string>(() => getActiveHardwareTerminalId());
  const [status, setStatus] = useState('Terminal activeren via Firebase Cloud...');
  const [linkedUid, setLinkedUid] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notFoundError, setNotFoundError] = useState<boolean>(false);
  const [offlineError, setOfflineError] = useState<boolean>(false);
  const [retryTrigger, setRetryTrigger] = useState<number>(0);
  const [forceCreateTrigger, setForceCreateTrigger] = useState<boolean>(false);
  const [linkMode, setLinkMode] = useState<'primary' | 'extra'>(defaultMode);
  const [tagLabel, setTagLabel] = useState<string>('');
  const [manualUid, setManualUid] = useState<string>('');
  const [showManual, setShowManual] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [phoneScanning, setPhoneScanning] = useState<boolean>(false);
  const [phoneNdefWriting, setPhoneNdefWriting] = useState<boolean>(false);
  const [phoneNfcMsg, setPhoneNfcMsg] = useState<string>('');
  const phoneAbortRef = useRef<AbortController | null>(null);
  const webNfcInfo = getWebNfcSupportInfo();

  const terminalIdRef = useRef(terminalId);
  terminalIdRef.current = terminalId;
  const handledRef = useRef(false);
  const claimTokenRef = useRef<string>(`${getTerminalTabSessionId()}_link_${Date.now()}`);
  const lockAcquiredRef = useRef(false);
  const bankAccountsRef = useRef(bankAccounts);
  bankAccountsRef.current = bankAccounts;
  const posUsersRef = useRef(posUsers);
  posUsersRef.current = posUsers;
  const saveBankAccountRef = useRef(saveBankAccount);
  saveBankAccountRef.current = saveBankAccount;
  const linkModeRef = useRef(linkMode);
  linkModeRef.current = linkMode;
  const tagLabelRef = useRef(tagLabel);
  tagLabelRef.current = tagLabel;

  const stopPhoneScan = () => {
    if (phoneAbortRef.current) {
      phoneAbortRef.current.abort();
      phoneAbortRef.current = null;
    }
    setPhoneScanning(false);
  };

  useEffect(() => {
    return () => {
      if (phoneAbortRef.current) phoneAbortRef.current.abort();
    };
  }, []);

  const handleStartPhoneNfcLink = async () => {
    if (phoneScanning) {
      stopPhoneScan();
      return;
    }
    setSaveError(null);
    setPhoneNfcMsg('Houd de WerkPay-pas of NFC-tag tegen de achterkant van de telefoon...');
    const ctrl = new AbortController();
    phoneAbortRef.current = ctrl;
    setPhoneScanning(true);
    try {
      await startWebNfcScan({
        signal: ctrl.signal,
        onReading: async (res) => {
          stopPhoneScan();
          handledRef.current = true;
          setPhoneNfcMsg(`Pas gelezen (${res.uid})`);
          await commitScannedUid(res.uid, false);
        },
        onError: (msg) => {
          setPhoneNfcMsg(msg);
          setSaveError(msg);
          stopPhoneScan();
        },
      });
    } catch (err: any) {
      stopPhoneScan();
      if (err?.name !== 'AbortError') {
        const msg = err?.message || 'Telefoon-NFC kon niet starten.';
        setPhoneNfcMsg(msg);
        setSaveError(msg);
      }
    }
  };

  const handleFormatWerkPayNdef = async (uidToWrite: string) => {
    stopPhoneScan();
    setPhoneNdefWriting(true);
    setPhoneNfcMsg('Houd de NFC-tag 2 seconden tegen je telefoon om WerkPay-NDEF te schrijven...');
    const res = await writeWerkPayNdefTag(uidToWrite);
    setPhoneNdefWriting(false);
    setPhoneNfcMsg(res.message);
    showToast(res.message, res.success ? 'success' : 'error');
  };

  const commitScannedUid = async (rawUid: string, fromPico: boolean) => {
    const uid = normalizeCardUid(rawUid);
    if (!uid) {
      setSaveError('Geen geldige UID opgegeven.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    setStatus(`Pas gezien (${uid}) — opslaan naar database...`);

    try {
      const accounts = bankAccountsRef.current;
      const cleanUser = username.trim().toLowerCase();
      let targetAcc = accounts.find((a) => String(a.username || '').trim().toLowerCase() === cleanUser);
      if (!targetAcc && cleanUser) {
        try {
          const remoteAccs = await getAllBankAccountsFromFirestore();
          targetAcc = remoteAccs.find((a) => String(a.username || '').trim().toLowerCase() === cleanUser);
        } catch {}
      }
      const matchingPosUser = posUsersRef.current.find(
        (u) => String(u.username || '').trim().toLowerCase() === cleanUser
      );

      const previousOwner = accounts.find((a) => {
        if (String(a.username || '').trim().toLowerCase() === cleanUser) return false;
        const prim = normalizeCardUid(a.card_uid);
        const extras = parseLinkedUids(a.linked_uids).map((t) => t.uid);
        return prim === uid || extras.includes(uid);
      });

      const mode = linkModeRef.current;
      const label = tagLabelRef.current.trim();
      const nowIso = new Date().toISOString();

      let res: { success: boolean; message?: string };

      if (targetAcc) {
        const existingExtras = parseLinkedUids(targetAcc.linked_uids || []);
        if (mode === 'extra') {
          const nextExtras = [
            ...existingExtras.filter((t) => t.uid !== uid),
            { uid, label: label || 'Extra NFC Tag', linkedAt: nowIso },
          ];
          res = await saveBankAccountRef.current({
            ...targetAcc,
            linked_uids: nextExtras,
          });
        } else {
          const nextExtras = existingExtras.filter((t) => t.uid !== uid);
          res = await saveBankAccountRef.current({
            ...targetAcc,
            card_uid: uid,
            linked_uids: nextExtras,
          });
        }
      } else {
        const holderName = matchingPosUser?.name || username.trim();
        res = await saveBankAccountRef.current({
          username: cleanUser,
          account_holder: holderName,
          card_uid: uid,
          linked_uids: mode === 'extra' && label ? [{ uid, label, linkedAt: nowIso }] : [],
          balance: 0,
          is_admin: Boolean(matchingPosUser?.is_admin),
        });
      }

      if (!res.success) {
        if (fromPico) {
          lockAcquiredRef.current = false;
          await setHardwareTerminalResult('DECLINED', 'Opslaan fout', terminalIdRef.current).catch(() => {});
        }
        setSaveError(res.message || 'Opslaan naar database mislukt.');
        setStatus(`Fout bij opslaan van UID ${uid}.`);
        return;
      }

      if (fromPico) {
        lockAcquiredRef.current = false;
        await setHardwareTerminalLinked(username, uid, terminalIdRef.current).catch(() => {});
      }

      setLinkedUid(uid);
      const transferNote = previousOwner ? ` (overgezet van @${previousOwner.username})` : '';
      const modeLabel = mode === 'extra' ? 'als extra tag toegevoegd aan' : 'gekoppeld als hoofdpas aan';
      setStatus(`✅ Pas ${uid} succesvol ${modeLabel} @${username}${transferNote}!`);
      showToast(`NFC Pas ${uid} opgeslagen voor @${username}${transferNote}!`, 'success');
    } catch (err: any) {
      console.error('commitScannedUid error:', err);
      if (fromPico) {
        lockAcquiredRef.current = false;
        await setHardwareTerminalResult('DECLINED', 'Opslaan fout', terminalIdRef.current).catch(() => {});
      }
      setSaveError(err?.message || 'Onverwachte fout bij opslaan van NFC pas.');
      setStatus(`Fout bij opslaan van UID ${uid}.`);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const syncTerm = () => {
      if (!saving && !linkedUid && !lockAcquiredRef.current) {
        setTerminalId(getActiveHardwareTerminalId());
      }
    };
    window.addEventListener(HARDWARE_TERMINAL_EVENT, syncTerm);
    return () => window.removeEventListener(HARDWARE_TERMINAL_EVENT, syncTerm);
  }, [saving, linkedUid]);

  useEffect(() => {
    handledRef.current = false;
    lockAcquiredRef.current = false;
    claimTokenRef.current = `${getTerminalTabSessionId()}_link_${Date.now()}`;
    let active = true;
    let unsub: (() => void) | null = null;
    const currentTerminal = terminalId;

    const startLinkMode = async () => {
      setSaveError(null);
      setNotFoundError(false);
      setOfflineError(false);
      if (!currentTerminal) {
        setStatus('Stel hierboven eerst zelf een pinapparaat in om te scannen, of vul handmatig een UID in.');
        setShowManual(true);
        return;
      }
      setStatus(`Terminal (${currentTerminal}) controleren in Firebase Cloud...`);
      try {
        const claimRes = await claimHardwareTerminalLinkMode(
          username,
          claimTokenRef.current,
          currentTerminal,
          { requireExisting: !forceCreateTrigger, allowOffline: forceCreateTrigger }
        );
        if (!active) return;

        if (!claimRes.acquired) {
          unregisterInTabClaimToken(claimTokenRef.current);
          if (claimRes.notFound || claimRes.offline) {
            setNotFoundError(Boolean(claimRes.notFound));
            setOfflineError(Boolean(claimRes.offline));
            setSaveError(
              claimRes.busyMessage ||
                (claimRes.offline
                  ? `Pinapparaat "${currentTerminal}" is offline (geen stroom of WiFi).`
                  : `Pinapparaat "${currentTerminal}" niet gevonden in Firebase Cloud.`)
            );
            setStatus(claimRes.offline ? 'Pinapparaat is offline.' : 'Pinapparaat niet gevonden.');
            setShowManual(true);
            return;
          }
          setSaveError(
            claimRes.busyMessage ||
              'Het pinapparaat is momenteel bezig met een betaling. Je kunt nog wel handmatig een UID invullen.'
          );
          setStatus('Pinapparaat is momenteel bezet.');
          setShowManual(true);
          return;
        }

        lockAcquiredRef.current = true;
        setStatus(`📡 Scan nu de NFC pas op pinapparaat (${currentTerminal})...`);

        let sawOwnLink = false;
        unsub = subscribeHardwareTerminal(
          async (terminalState) => {
            if (!active || !terminalState) return;
            const lockOwner = extractTerminalLockOwner(terminalState.reason);
            const belongsToUs = !lockOwner || lockOwner === claimTokenRef.current;
            if (
              terminalState.status !== 'IDLE' &&
              (lockOwner === claimTokenRef.current || (belongsToUs && terminalState.status === 'CARD_SCANNED'))
            ) {
              sawOwnLink = true;
            }
            if (terminalState.status === 'CARD_SCANNED' && terminalState.scannedUid && belongsToUs && !handledRef.current) {
              handledRef.current = true;
              unregisterInTabClaimToken(claimTokenRef.current);
              await commitScannedUid(terminalState.scannedUid, true);
            } else if (
              terminalState.status === 'IDLE' &&
              sawOwnLink &&
              !handledRef.current
            ) {
              if (active) {
                lockAcquiredRef.current = false;
                unregisterInTabClaimToken(claimTokenRef.current);
                setStatus('Koppelen geannuleerd op de terminal.');
              }
            }
          },
          () => {
            if (active) {
              setStatus('Fout bij realtime luisteren naar Firebase.');
            }
          },
          currentTerminal
        );
      } catch (e) {
        console.error('Firebase link mode error:', e);
        if (active) {
          setStatus('Fout bij verbinden met Firebase terminal relay.');
          showToast('Kon de terminal niet in koppelmodus zetten.', 'error');
        }
      }
    };

    startLinkMode();

    return () => {
      active = false;
      if (unsub) unsub();
      if (lockAcquiredRef.current) {
        lockAcquiredRef.current = false;
        releaseHardwareTerminalIfOwned(claimTokenRef.current, currentTerminal).catch(() => {});
      }
    };
  }, [username, terminalId, retryTrigger, forceCreateTrigger]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeCardUid(manualUid);
    if (!clean) {
      setSaveError('Vul eerst een geldige UID in (bijv. 04A1B2C3).');
      return;
    }
    handledRef.current = true;
    await commitScannedUid(clean, false);
  };

  const handleClose = () => {
    stopPhoneScan();
    if (lockAcquiredRef.current) {
      lockAcquiredRef.current = false;
      releaseHardwareTerminalIfOwned(claimTokenRef.current, terminalIdRef.current).catch(() => {});
    }
    onClose();
  };

  const targetAcc = bankAccounts.find(
    (a) => String(a.username || '').trim().toLowerCase() === username.trim().toLowerCase()
  );
  const currentHasPhysical = Boolean(targetAcc && normalizeCardUid(targetAcc.card_uid) && !isVirtualCardNumber(targetAcc.card_uid));

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
      <div className="bg-slate-900 border border-purple-500/50 p-6 rounded-2xl w-full max-w-md text-white shadow-2xl space-y-4">
        <div>
          <h2 className="text-xl font-black mb-1 flex items-center gap-2">
            <Radio className="w-5 h-5 text-purple-400" />
            <span>NFC Pas / UID Koppelen</span>
          </h2>
          <p className="text-sm text-slate-400">
            Voor gebruiker: <b className="text-white">@{username}</b>
            {targetAcc && (
              <span className="ml-2 text-xs text-slate-500 font-mono">
                (Nu: {currentHasPhysical ? targetAcc.card_uid : 'Virtuele kaart'})
              </span>
            )}
          </p>
        </div>

        <TerminalSelector
          compact
          disabled={saving || Boolean(linkedUid)}
          value={terminalId}
          onChange={(next) => {
            if (lockAcquiredRef.current) {
              lockAcquiredRef.current = false;
              releaseHardwareTerminalIfOwned(claimTokenRef.current, terminalIdRef.current).catch(() => {});
            }
            setForceCreateTrigger(false);
            setTerminalId(next);
          }}
        />

        {/* Koppelmodus: Hoofdpas vervangen vs Extra Tag toevoegen */}
        {!linkedUid && (
          <div className="space-y-2.5 bg-slate-950/70 border border-slate-800 rounded-xl p-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setLinkMode('primary')}
                className={`px-3 py-2 rounded-lg text-xs font-bold border transition text-left ${
                  linkMode === 'primary'
                    ? 'bg-purple-600/20 border-purple-500 text-purple-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                <div className="font-black">🔄 Hoofdpas</div>
                <div className="text-[10px] opacity-80">Vervangt hoofd-UID</div>
              </button>
              <button
                type="button"
                onClick={() => setLinkMode('extra')}
                className={`px-3 py-2 rounded-lg text-xs font-bold border transition text-left ${
                  linkMode === 'extra'
                    ? 'bg-cyan-600/20 border-cyan-500 text-cyan-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                <div className="font-black flex items-center gap-1">
                  <Plus className="w-3 h-3" /> Extra Tag
                </div>
                <div className="text-[10px] opacity-80">Voegt extra UID toe</div>
              </button>
            </div>

            {linkMode === 'extra' && (
              <div>
                <label className="text-[11px] font-bold text-slate-400 flex items-center gap-1 mb-1">
                  <Tag className="w-3 h-3 text-cyan-400" />
                  <span>Naam / label voor deze tag (optioneel)</span>
                </label>
                <input
                  type="text"
                  value={tagLabel}
                  onChange={(e) => setTagLabel(e.target.value)}
                  placeholder="bijv. Blauwe sleutelhanger, Reservepas..."
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
            )}
          </div>
        )}

        {/* Status Box */}
        <div
          className={`p-5 rounded-xl border text-center text-sm font-mono flex flex-col items-center gap-3 ${
            saveError
              ? 'bg-rose-950/40 border-rose-500/40 text-rose-300'
              : linkedUid
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
              : 'bg-slate-950 border-slate-800 text-purple-300'
          }`}
        >
          {saveError ? (
            <AlertTriangle className="w-7 h-7 text-rose-400" />
          ) : linkedUid ? (
            <CheckCircle2 className="w-8 h-8 text-emerald-400" />
          ) : !terminalId ? (
            <Radio className="w-7 h-7 text-amber-400" />
          ) : (
            <Loader2 className="w-7 h-7 animate-spin text-purple-400" />
          )}
          <span>{saveError || status}</span>
          {saveError && (notFoundError || offlineError) && (
            <div className="flex flex-wrap gap-2 justify-center mt-1 font-sans">
              <button
                type="button"
                onClick={() => setRetryTrigger((n) => n + 1)}
                className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs"
              >
                Zoek opnieuw
              </button>
              <button
                type="button"
                onClick={() => setForceCreateTrigger(true)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs"
              >
                Toch klaarzetten
              </button>
            </div>
          )}
          {saveError && !notFoundError && !offlineError && (saveError.toLowerCase().includes('bezig') || saveError.toLowerCase().includes('bezet')) && (
            <button
              type="button"
              onClick={async () => {
                const currentTerm = terminalIdRef.current;
                await setHardwareTerminalIdle(currentTerm).catch(() => {});
                setSaveError(null);
                const retryRes = await claimHardwareTerminalLinkMode(username, claimTokenRef.current, currentTerm);
                if (retryRes.acquired) {
                  lockAcquiredRef.current = true;
                  setStatus(`📡 Scan nu de NFC pas op pinapparaat (${currentTerm})...`);
                }
              }}
              className="mt-1 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-sans font-bold text-xs"
            >
              Forceer Vrijgeven &amp; Opnieuw Scannen
            </button>
          )}
        </div>

        {/* Telefoon-NFC Scan & WerkPay NDEF Formatteren */}
        <div className="space-y-2">
          {webNfcInfo.supported ? (
            <div className="space-y-2">
              {!linkedUid && (
                <button
                  type="button"
                  disabled={saving || phoneNdefWriting}
                  onClick={handleStartPhoneNfcLink}
                  className={`w-full min-h-[48px] px-4 py-2.5 rounded-xl border font-black text-xs flex items-center justify-center gap-2 transition ${
                    phoneScanning
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 animate-pulse'
                      : 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/40 text-cyan-200'
                  }`}
                >
                  <Smartphone className="w-4 h-4" />
                  <span>{phoneScanning ? 'Scannen actief... Tik om te stoppen' : 'Scan via Telefoon-NFC (Android)'}</span>
                </button>
              )}

              {(linkedUid || (targetAcc && normalizeCardUid(targetAcc.card_uid) && !isVirtualCardNumber(targetAcc.card_uid))) && (
                <button
                  type="button"
                  disabled={saving || phoneNdefWriting}
                  onClick={() => handleFormatWerkPayNdef(linkedUid || targetAcc?.card_uid || '')}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-cyan-500/30 text-cyan-200 font-bold text-xs flex items-center justify-center gap-2 transition"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>
                    {phoneNdefWriting
                      ? 'Houd NFC-tag bij telefoon...'
                      : 'Pas formatteren voor Telefoon-NFC (NDEF)'}
                  </span>
                </button>
              )}

              {phoneNfcMsg && (
                <p className="text-[11px] text-cyan-300 text-center">{phoneNfcMsg}</p>
              )}
            </div>
          ) : (
            <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] text-slate-400">
              <strong className="text-slate-300">{webNfcInfo.headline}:</strong> {webNfcInfo.detail}
            </div>
          )}
        </div>

        {/* Handmatige invoer toggle */}
        {!linkedUid && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setShowManual((prev) => !prev)}
              className="text-[11px] text-slate-400 hover:text-cyan-300 underline font-semibold"
            >
              {showManual ? 'Handmatige invoer verbergen' : 'Of handmatig UID invullen (zonder Pico W / ESP32 scan)'}
            </button>

            {showManual && (
              <form onSubmit={handleManualSubmit} className="flex gap-2">
                <input
                  type="text"
                  value={manualUid}
                  onChange={(e) => setManualUid(e.target.value.toUpperCase())}
                  placeholder="bijv. 04A1B2C3"
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-400"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-xs font-black text-white transition"
                >
                  {saving ? 'Opslaan...' : 'Opslaan'}
                </button>
              </form>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={handleClose}
          className="w-full p-3 bg-slate-800 hover:bg-slate-700 rounded-xl font-bold text-sm transition"
        >
          {linkedUid ? 'Klaar & Sluiten' : 'Annuleren & Sluiten'}
        </button>
      </div>
    </div>
  );
};
