import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Link2,
  Loader2,
  Plus,
  Radio,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  AlertTriangle,
  X
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  claimHardwareTerminalLinkMode,
  extractTerminalLockOwner,
  getActiveHardwareTerminalId,
  getTerminalTabSessionId,
  HARDWARE_TERMINAL_EVENT,
  releaseHardwareTerminalIfOwned,
  setHardwareTerminalIdle,
  setHardwareTerminalLinked,
  setHardwareTerminalResult,
  subscribeHardwareTerminal,
  unregisterInTabClaimToken,
} from '../../services/firebase';
import { getAllBankAccountsFromFirestore } from '../../services/firestoreSync';
import {
  findLoyaltyCustomerByNfcUidAsync,
  findLoyaltyCustomerByPhoneOrName,
  getLoyaltyCustomerNfcUids,
  getLoyaltyCustomers,
  linkNfcUidToLoyaltyCustomer,
  LoyaltyCustomer,
  normalizeNfcUid,
  registerLoyaltyCustomer,
  unlinkNfcUidFromLoyaltyCustomer,
} from '../../services/loyalty';
import { accountMatchesUid, isVirtualCardNumber, normalizeCardUid, parseLinkedUids } from '../../services/store';
import { AudioFX } from '../../services/audio';
import { showToast } from '../../services/appToast';
import { TerminalSelector } from './TerminalSelector';

interface LoyaltyNfcModalProps {
  mode: 'link' | 'scan';
  customer?: LoyaltyCustomer | null;
  onClose: () => void;
  onCustomerUpdated?: (customer: LoyaltyCustomer) => void;
  onCustomerFound?: (customer: LoyaltyCustomer) => void;
  title?: string;
}

export const LoyaltyNfcModal: React.FC<LoyaltyNfcModalProps> = ({
  mode,
  customer,
  onClose,
  onCustomerUpdated,
  onCustomerFound,
  title,
}) => {
  const { bankAccounts } = useApp();
  const [terminalId, setTerminalId] = useState<string>(() => getActiveHardwareTerminalId());
  const [status, setStatus] = useState<string>('Terminal klaarmaken via Firebase Cloud...');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notFoundError, setNotFoundError] = useState<boolean>(false);
  const [offlineError, setOfflineError] = useState<boolean>(false);
  const [retryTrigger, setRetryTrigger] = useState<number>(0);
  const [forceCreateTrigger, setForceCreateTrigger] = useState<boolean>(false);
  const [linkType, setLinkType] = useState<'primary' | 'extra'>('primary');
  const [manualUid, setManualUid] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [linkedSuccessUid, setLinkedSuccessUid] = useState<string | null>(null);

  // When scanning an unknown NFC pass in "scan" mode, allow instant register or link to existing
  const [unmatchedUid, setUnmatchedUid] = useState<string | null>(null);
  const [quickRegName, setQuickRegName] = useState<string>('');
  const [quickRegPhone, setQuickRegPhone] = useState<string>('');
  const [existingSearch, setExistingSearch] = useState<string>('');

  const [currentCustomer, setCurrentCustomer] = useState<LoyaltyCustomer | null>(customer || null);
  useEffect(() => {
    setCurrentCustomer(customer || null);
  }, [customer]);

  const terminalIdRef = useRef(terminalId);
  terminalIdRef.current = terminalId;
  const handledRef = useRef(false);
  const claimTokenRef = useRef<string>(`${getTerminalTabSessionId()}_loyalty_nfc_${Date.now()}`);
  const lockAcquiredRef = useRef(false);
  const linkTypeRef = useRef(linkType);
  linkTypeRef.current = linkType;
  const customerRef = useRef(currentCustomer);
  customerRef.current = currentCustomer;

  // Candidate physical WerkPay cards from bankAccounts for 1-click linking
  const matchingBankCards = useMemo(() => {
    if (mode !== 'link' || !currentCustomer) return [];
    const nameLow = currentCustomer.name.trim().toLowerCase();
    return bankAccounts
      .filter((acc) => {
        const uid = normalizeCardUid(acc.card_uid);
        return Boolean(uid) && !isVirtualCardNumber(uid);
      })
      .sort((a, b) => {
        const aMatch =
          a.account_holder.toLowerCase().includes(nameLow) ||
          nameLow.includes(a.account_holder.toLowerCase()) ||
          a.username.toLowerCase() === nameLow;
        const bMatch =
          b.account_holder.toLowerCase().includes(nameLow) ||
          nameLow.includes(b.account_holder.toLowerCase()) ||
          b.username.toLowerCase() === nameLow;
        if (aMatch !== bMatch) return aMatch ? -1 : 1;
        return a.account_holder.localeCompare(b.account_holder);
      })
      .slice(0, 8);
  }, [mode, currentCustomer, bankAccounts]);

  const resolveCustomerFromUid = async (rawUid: string): Promise<LoyaltyCustomer | null> => {
    const cleanUid = normalizeNfcUid(rawUid);
    if (!cleanUid) return null;

    // 1. Direct NFC UID match on WerkLoyalty customer (local + Firestore)
    const direct = await findLoyaltyCustomerByNfcUidAsync(cleanUid);
    if (direct) return direct;

    // 2. Fallback: Check if NFC pass belongs to a WerkPay BankAccount matching a WerkLoyalty profile
    let bankMatch = bankAccounts.find((a) => accountMatchesUid(a, cleanUid));
    if (!bankMatch) {
      try {
        const remoteAccs = await getAllBankAccountsFromFirestore();
        bankMatch = remoteAccs.find((a) => accountMatchesUid(a, cleanUid));
      } catch {}
    }
    if (bankMatch) {
      const loyaltyMatch =
        findLoyaltyCustomerByPhoneOrName(bankMatch.account_holder) ||
        findLoyaltyCustomerByPhoneOrName(bankMatch.username);
      if (loyaltyMatch) {
        return loyaltyMatch;
      }
    }
    return null;
  };

  const handleUidDetected = async (rawUid: string, fromPico: boolean) => {
    const uid = normalizeNfcUid(rawUid);
    if (!uid) {
      setSaveError('Geen geldige NFC-pas UID gevonden.');
      return;
    }

    setBusy(true);
    setSaveError(null);

    try {
      if (mode === 'link') {
        const target = customerRef.current;
        if (!target) {
          setSaveError('Geen WerkLoyalty klant geselecteerd om aan te koppelen.');
          return;
        }
        const res = linkNfcUidToLoyaltyCustomer(target.id || target.phone, uid, linkTypeRef.current);
        if (!res.customer) {
          if (fromPico) {
            lockAcquiredRef.current = false;
            await setHardwareTerminalResult('DECLINED', 'Koppelen mislukt', terminalIdRef.current).catch(() => {});
          }
          setSaveError('Kon de NFC-pas niet opslaan bij dit klantaccount.');
          return;
        }

        if (fromPico) {
          lockAcquiredRef.current = false;
          await setHardwareTerminalLinked(res.customer.name, uid, terminalIdRef.current).catch(() => {});
        }

        setCurrentCustomer(res.customer);
        setLinkedSuccessUid(uid);
        onCustomerUpdated?.(res.customer);
        AudioFX.success();
        const prevNote = res.previousOwnerName ? ` (overgezet van ${res.previousOwnerName})` : '';
        setStatus(`✅ NFC-pas ${uid} gekoppeld aan ${res.customer.name}${prevNote}!`);
        showToast(`NFC-pas ${uid} gekoppeld aan ${res.customer.name}!`, 'success');
        return;
      }

      // SCAN MODE
      setStatus(`Pas ${uid} gelezen — WerkLoyalty account zoeken...`);
      const found = await resolveCustomerFromUid(uid);
      if (found) {
        if (fromPico) {
          lockAcquiredRef.current = false;
          await setHardwareTerminalLinked('inlog', uid, terminalIdRef.current).catch(() => {});
        }
        AudioFX.success();
        setStatus(`✅ Welkom ${found.name} (${found.coins} WerkCoins)!`);
        onCustomerFound?.(found);
        onClose();
        return;
      }

      // Unknown NFC card in scan mode
      if (fromPico) {
        lockAcquiredRef.current = false;
        await setHardwareTerminalResult('DECLINED', 'Pas niet gelinkt', terminalIdRef.current).catch(() => {});
      }
      AudioFX.beep();
      setUnmatchedUid(uid);
      setStatus(`Pas ${uid} is nog niet gekoppeld aan een WerkLoyalty account.`);
    } catch (err: any) {
      setSaveError(err?.message || 'Onverwachte fout bij verwerken van NFC pas.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const syncTerm = () => {
      if (!busy && !linkedSuccessUid && !lockAcquiredRef.current) {
        setTerminalId(getActiveHardwareTerminalId());
      }
    };
    window.addEventListener(HARDWARE_TERMINAL_EVENT, syncTerm);
    return () => window.removeEventListener(HARDWARE_TERMINAL_EVENT, syncTerm);
  }, [busy, linkedSuccessUid]);

  useEffect(() => {
    if (unmatchedUid) return;
    handledRef.current = false;
    lockAcquiredRef.current = false;
    claimTokenRef.current = `${getTerminalTabSessionId()}_loyalty_nfc_${Date.now()}`;
    let active = true;
    let unsub: (() => void) | null = null;
    const currentTerminal = terminalId;

    const startScan = async () => {
      setSaveError(null);
      setNotFoundError(false);
      setOfflineError(false);

      if (!currentTerminal) {
        setStatus('Geen Pico W pinapparaat ingesteld — scan met een USB NFC-lezer of vul handmatig een UID in.');
        return;
      }

      setStatus(`Terminal (${currentTerminal}) klaarmaken voor NFC scan...`);
      try {
        const label =
          mode === 'link' && customerRef.current
            ? customerRef.current.name.slice(0, 16)
            : 'WerkLoyalty inlog';

        const claimRes = await claimHardwareTerminalLinkMode(
          label,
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
            setStatus(claimRes.offline ? 'Pinapparaat is offline (geen stroom of WiFi).' : 'Pinapparaat niet gevonden.');
            return;
          }
          setSaveError(
            claimRes.busyMessage || 'Pinapparaat is momenteel bezig. Je kunt nog steeds handmatig een UID invoeren.'
          );
          setStatus('Pinapparaat is momenteel bezet.');
          return;
        }

        lockAcquiredRef.current = true;
        setStatus(
          mode === 'link'
            ? `📡 Houd nu de NFC pas tegen (${currentTerminal}) om te koppelen...`
            : `📡 Houd je WerkLoyalty of WerkPay NFC pas tegen (${currentTerminal})...`
        );

        let sawOwnLink = false;
        unsub = subscribeHardwareTerminal(
          async (terminalState) => {
            if (!active || !terminalState) return;
            const lockOwner = extractTerminalLockOwner(terminalState.reason);
            const belongsToUs = !lockOwner || lockOwner === claimTokenRef.current;
            if (
              terminalState.status !== 'IDLE' &&
              (lockOwner === claimTokenRef.current ||
                (belongsToUs && terminalState.status === 'CARD_SCANNED'))
            ) {
              sawOwnLink = true;
            }
            if (
              terminalState.status === 'CARD_SCANNED' &&
              terminalState.scannedUid &&
              belongsToUs &&
              !handledRef.current
            ) {
              handledRef.current = true;
              unregisterInTabClaimToken(claimTokenRef.current);
              await handleUidDetected(terminalState.scannedUid, true);
            } else if (terminalState.status === 'IDLE' && sawOwnLink && !handledRef.current) {
              if (active) {
                lockAcquiredRef.current = false;
                unregisterInTabClaimToken(claimTokenRef.current);
                setStatus('NFC scan geannuleerd op de terminal.');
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
      } catch {
        if (active) {
          setStatus('Kon terminal niet in NFC-scanmodus zetten. Gebruik eventueel handmatige UID.');
        }
      }
    };

    startScan();

    return () => {
      active = false;
      if (unsub) unsub();
      if (lockAcquiredRef.current) {
        lockAcquiredRef.current = false;
        releaseHardwareTerminalIfOwned(claimTokenRef.current, currentTerminal).catch(() => {});
      }
    };
  }, [terminalId, retryTrigger, forceCreateTrigger, mode, unmatchedUid]);

  const handleClose = () => {
    if (lockAcquiredRef.current) {
      lockAcquiredRef.current = false;
      releaseHardwareTerminalIfOwned(claimTokenRef.current, terminalIdRef.current).catch(() => {});
    }
    onClose();
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeNfcUid(manualUid);
    if (!clean) {
      setSaveError('Vul eerst een geldige NFC UID in (bijv. 04A1B2C3).');
      return;
    }
    handledRef.current = true;
    await handleUidDetected(clean, false);
  };

  const handleQuickRegisterWithUid = () => {
    if (!unmatchedUid) return;
    if (!quickRegPhone.trim()) {
      showToast('Vul eerst een mobiel telefoonnummer in.', 'warning');
      return;
    }
    const created = registerLoyaltyCustomer(
      quickRegName.trim() || 'Vaste Klant',
      quickRegPhone.trim(),
      undefined,
      unmatchedUid
    );
    AudioFX.success();
    AudioFX.chime();
    showToast(`🎉 Account aangemaakt & NFC-pas ${unmatchedUid} direct gekoppeld aan ${created.name}!`, 'success');
    onCustomerFound?.(created);
    onClose();
  };

  const existingLoyaltyList = useMemo(() => {
    if (!unmatchedUid) return [];
    const all = getLoyaltyCustomers().filter((c) => c.phone !== 'GAST');
    const q = existingSearch.trim().toLowerCase();
    if (!q) return all.slice(0, 6);
    return all
      .filter((c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q))
      .slice(0, 6);
  }, [unmatchedUid, existingSearch]);

  const linkedUids = getLoyaltyCustomerNfcUids(currentCustomer);

  return (
    <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-slate-900 border-2 border-amber-500/60 rounded-3xl w-full max-w-md text-slate-100 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center">
              <Radio className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-sm text-white uppercase tracking-tight">
                {title || (mode === 'link' ? 'NFC Pas Koppelen aan WerkLoyalty' : 'Scan NFC Pas voor WerkLoyalty')}
              </h3>
              <p className="text-[11px] text-slate-400">
                {mode === 'link' && currentCustomer
                  ? `${currentCustomer.name} (${currentCustomer.phone})`
                  : 'Houd een NFC-pas bij het pinapparaat of scan/typ een UID'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Terminal Selector */}
          {!unmatchedUid && (
            <TerminalSelector
              compact
              disabled={busy || Boolean(linkedSuccessUid)}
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
          )}

          {/* Mode Toggle in Link mode */}
          {mode === 'link' && !linkedSuccessUid && (
            <div className="grid grid-cols-2 gap-2 bg-slate-950/80 border border-slate-800 p-2 rounded-xl">
              <button
                type="button"
                onClick={() => setLinkType('primary')}
                className={`px-3 py-2 rounded-lg text-xs font-bold border text-left transition ${
                  linkType === 'primary'
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                <div className="font-black">🔄 Hoofdpas</div>
                <div className="text-[10px] opacity-80">Hoofd WerkLoyalty UID</div>
              </button>
              <button
                type="button"
                onClick={() => setLinkType('extra')}
                className={`px-3 py-2 rounded-lg text-xs font-bold border text-left transition ${
                  linkType === 'extra'
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                <div className="font-black flex items-center gap-1">
                  <Plus className="w-3 h-3" /> Extra Pas
                </div>
                <div className="text-[10px] opacity-80">Tweede sleutelhanger/pas</div>
              </button>
            </div>
          )}

          {/* Status Box */}
          {!unmatchedUid ? (
            <div
              className={`p-4 rounded-2xl border text-center text-xs font-mono flex flex-col items-center gap-2.5 ${
                saveError
                  ? 'bg-rose-950/40 border-rose-500/40 text-rose-300'
                  : linkedSuccessUid
                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-950 border-slate-800 text-amber-300'
              }`}
            >
              {saveError ? (
                <AlertTriangle className="w-6 h-6 text-rose-400" />
              ) : linkedSuccessUid ? (
                <CheckCircle2 className="w-7 h-7 text-emerald-400" />
              ) : !terminalId ? (
                <Radio className="w-6 h-6 text-amber-400" />
              ) : (
                <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
              )}
              <span className="leading-relaxed">{saveError || status}</span>

              {saveError && (notFoundError || offlineError) && (
                <div className="flex flex-wrap gap-2 justify-center font-sans">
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
                    setRetryTrigger((n) => n + 1);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-sans font-bold text-xs"
                >
                  Forceer Vrijgeven &amp; Opnieuw Scannen
                </button>
              )}
            </div>
          ) : (
            /* Unknown NFC UID in Scan Mode -> Quick Link or Register */
            <div className="p-4 rounded-2xl bg-slate-950 border border-amber-500/40 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-black text-amber-300">
                    Pas nog niet gekoppeld: <span className="font-mono text-white">{unmatchedUid}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Koppel deze NFC pas direct aan een nieuw of bestaand WerkLoyalty account!
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUnmatchedUid(null);
                    setRetryTrigger((n) => n + 1);
                  }}
                  className="text-[11px] text-cyan-400 hover:underline font-bold shrink-0"
                >
                  Opnieuw scannen
                </button>
              </div>

              {/* Link to existing customer */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <label className="text-[11px] font-bold text-slate-300 block">
                  Koppel aan bestaand WerkLoyalty account:
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={existingSearch}
                    onChange={(e) => setExistingSearch(e.target.value)}
                    placeholder="Zoek naam of 06-nummer..."
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {existingLoyaltyList.map((cust) => (
                    <button
                      key={cust.id}
                      type="button"
                      onClick={() => {
                        const res = linkNfcUidToLoyaltyCustomer(cust.id, unmatchedUid, 'primary');
                        if (res.customer) {
                          AudioFX.success();
                          showToast(`NFC-pas ${unmatchedUid} gekoppeld aan ${res.customer.name}!`, 'success');
                          onCustomerFound?.(res.customer);
                          onClose();
                        }
                      }}
                      className="w-full px-2.5 py-2 rounded-lg bg-slate-900 hover:bg-amber-500/10 border border-slate-800 hover:border-amber-500/40 flex items-center justify-between text-xs text-left transition"
                    >
                      <div>
                        <span className="font-bold text-white">{cust.name}</span>
                        <span className="text-[10px] font-mono text-slate-400 ml-2">{cust.phone}</span>
                      </div>
                      <span className="text-[10px] font-black text-amber-300">Koppelen →</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Or register new account with this UID */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <span className="text-[11px] font-bold text-emerald-300 flex items-center gap-1">
                  <UserPlus className="w-3.5 h-3.5" />
                  Of maak direct een nieuw account (+50 Coins):
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={quickRegName}
                    onChange={(e) => setQuickRegName(e.target.value)}
                    placeholder="Klantnaam..."
                    className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                  <input
                    type="tel"
                    value={quickRegPhone}
                    onChange={(e) => setQuickRegPhone(e.target.value)}
                    placeholder="0612345678"
                    className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-amber-300 font-mono"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleQuickRegisterWithUid}
                  className="w-full py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Account Aanmaken &amp; Pas Koppelen</span>
                </button>
              </div>
            </div>
          )}

          {/* Manual / USB-HID NFC UID Input */}
          {!linkedSuccessUid && !unmatchedUid && (
            <form onSubmit={handleManualSubmit} className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-400 block">
                Of scan met USB-lezer / vul pas-UID handmatig in:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualUid}
                  onChange={(e) => setManualUid(e.target.value.toUpperCase())}
                  placeholder="bijv. 04A1B2C3"
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={busy || !manualUid.trim()}
                  className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-xs font-black text-slate-950 transition"
                >
                  {mode === 'link' ? 'Koppel' : 'Zoek'}
                </button>
              </div>
            </form>
          )}

          {/* Quick-pick existing physical WerkPay cards (in link mode) */}
          {mode === 'link' && !linkedSuccessUid && matchingBankCards.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-slate-800">
              <label className="text-[11px] font-bold text-cyan-300 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5" />
                <span>Snel koppelen aan bestaande WerkPay NFC-pas:</span>
              </label>
              <div className="grid grid-cols-1 gap-1.5 max-h-36 overflow-y-auto pr-1">
                {matchingBankCards.map((acc) => {
                  const uid = normalizeCardUid(acc.card_uid);
                  const alreadyLinked = linkedUids.includes(uid);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      disabled={busy || alreadyLinked}
                      onClick={() => handleUidDetected(uid, false)}
                      className={`px-3 py-2 rounded-xl border text-left text-xs flex items-center justify-between transition ${
                        alreadyLinked
                          ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-950 hover:bg-slate-800 border-slate-800 text-slate-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-white block truncate">{acc.account_holder}</span>
                        <span className="text-[10px] font-mono text-slate-400">
                          @{acc.username} · UID {uid}
                        </span>
                      </div>
                      <span className="text-[10px] font-black text-cyan-300 shrink-0 ml-2">
                        {alreadyLinked ? '✓ Gekoppeld' : 'Gebruik Pas'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Currently linked NFC cards (in link mode) */}
          {mode === 'link' && currentCustomer && linkedUids.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-slate-800">
              <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-emerald-400" />
                Gekoppelde NFC passen ({linkedUids.length}):
              </span>
              <div className="flex flex-wrap gap-1.5">
                {linkedUids.map((uid, idx) => (
                  <div
                    key={uid}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-emerald-500/40 text-emerald-300 font-mono text-[11px]"
                  >
                    <span>
                      {idx === 0 ? '💳 ' : '🏷️ '}
                      {uid}
                    </span>
                    <button
                      type="button"
                      title="NFC pas ontkoppelen"
                      onClick={() => {
                        const updated = unlinkNfcUidFromLoyaltyCustomer(currentCustomer.id || currentCustomer.phone, uid);
                        if (updated) {
                          setCurrentCustomer(updated);
                          onCustomerUpdated?.(updated);
                          showToast(`NFC pas ${uid} ontkoppeld van ${updated.name}.`, 'info');
                        }
                      }}
                      className="text-rose-400 hover:text-rose-300 p-0.5"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-950 border-t border-slate-800">
          <button
            type="button"
            onClick={handleClose}
            className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition"
          >
            {linkedSuccessUid ? 'Klaar & Sluiten' : 'Sluiten'}
          </button>
        </div>
      </div>
    </div>
  );
};
