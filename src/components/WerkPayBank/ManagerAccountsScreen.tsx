import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { euro, formatCardUid, isVirtualCardNumber, parseLinkedUids, accountMatchesUid, normalizeCardUid } from '../../services/store';
import { BankAccount } from '../../types';
import { showToast } from '../../services/appToast';
import { 
  ShieldCheck, 
  Search, 
  Plus, 
  Edit, 
  Sparkles, 
  Trash2, 
  Coins, 
  X,
  CreditCard,
  Eye,
  EyeOff,
  Lock,
  Radio,
  Tag,
  UserPlus,
  CheckCircle2,
  XCircle,
  MessageSquare
} from 'lucide-react';
import { LinkCardModal } from '../WerkPayPOS/LinkCardModal';
import { UidManagerPanel } from '../WerkPayPOS/UidManagerPanel';
import { TwoFactorChallengeModal } from '../TwoFactorChallengeModal';
import { isJoasUser } from '../../services/securityPrefs';
import { hasBiometricCredential } from '../../services/biometrics';
import {
  clearFailedPinAttempts,
  getPinLockoutRemainingMs,
  recordFailedPinAttempt
} from './werkpaySecurityPrefs';

const REJECTION_REASON_PRESETS = [
  'Gebruikersnaam niet passend',
  'Er bestaat al een account op deze naam',
  'Kom eerst even langs bij de balie voor verificatie',
  'Onvoldoende toelichting ingevuld bij de aanvraag'
];

export const ManagerAccountsScreen: React.FC = () => {
  const { 
    bankAccounts, 
    saveBankAccount, 
    deleteBankAccount,
    quickMoneyAccount, 
    currentBankAccount,
    currentPosUser,
    posUsers,
    accountRequests,
    approveAccountRequest,
    rejectAccountRequest,
    deleteAccountRequest,
    setWerkpayScreen,
    verifyBankAccountSecretAsync,
    verifyPosUserSecretAsync
  } = useApp();

  const actorUsername = String(currentBankAccount?.username || currentPosUser?.username || '').trim().toLowerCase();
  const actorIsJoas =
    isJoasUser(currentBankAccount?.username) || isJoasUser(currentPosUser?.username);
  const hasBankManagerAccess = Boolean(
    currentBankAccount?.is_admin ||
      currentPosUser?.is_admin ||
      actorIsJoas
  );

  // Determine whether the active actor has 2FA or a hardware passkey registered on this device
  const requires2FAOrPasskey = useMemo(() => {
    if (!actorUsername) return false;
    if (hasBiometricCredential(actorUsername)) return true;
    const bankMatch = bankAccounts.find(a => String(a.username || '').trim().toLowerCase() === actorUsername);
    const posMatch = posUsers.find(u => String(u.username || '').trim().toLowerCase() === actorUsername);
    return Boolean(
      (currentBankAccount?.is_2fa_enabled && currentBankAccount?.totp_secret) ||
      (currentPosUser?.is_2fa_enabled && currentPosUser?.totp_secret) ||
      (bankMatch?.is_2fa_enabled && bankMatch?.totp_secret) ||
      (posMatch?.is_2fa_enabled && posMatch?.totp_secret)
    );
  }, [actorUsername, bankAccounts, posUsers, currentBankAccount, currentPosUser]);

  // Kept strictly in React memory so leaving/refreshing always re-locks the WerkPay Manager screen
  const [unlocked, setUnlocked] = useState<boolean>(false);
  const [gateSecret, setGateSecret] = useState<string>('');
  const [gateError, setGateError] = useState<string>('');
  const [gateBusy, setGateBusy] = useState<boolean>(false);
  const [gateLockSeconds, setGateLockSeconds] = useState<number>(() =>
    Math.ceil(getPinLockoutRemainingMs(actorUsername) / 1000)
  );

  useEffect(() => {
    setUnlocked(false);
    setGateSecret('');
    setGateError('');
    setGateLockSeconds(Math.ceil(getPinLockoutRemainingMs(actorUsername) / 1000));
  }, [actorUsername]);

  useEffect(() => {
    if (gateLockSeconds <= 0 || !actorUsername) return;
    const t = window.setInterval(() => {
      setGateLockSeconds(Math.ceil(getPinLockoutRemainingMs(actorUsername) / 1000));
    }, 1000);
    return () => window.clearInterval(t);
  }, [gateLockSeconds, actorUsername]);

  // Auto-lock WerkPay Manager after 3 minutes of inactivity
  useEffect(() => {
    if (!unlocked) return;
    let timerId: number | undefined;
    const reset = () => {
      if (timerId) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        setUnlocked(false);
        setGateSecret('');
        showToast('WerkPay Manager automatisch vergrendeld wegens inactiviteit.', 'info');
      }, 3 * 60 * 1000);
    };
    const events: (keyof WindowEventMap)[] = ['mousemove', 'keydown', 'touchstart', 'click'];
    events.forEach(ev => window.addEventListener(ev, reset, { passive: true }));
    reset();
    return () => {
      if (timerId) window.clearTimeout(timerId);
      events.forEach(ev => window.removeEventListener(ev, reset));
    };
  }, [unlocked]);

  const handlePasswordGateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const remMs = getPinLockoutRemainingMs(actorUsername);
    if (remMs > 0) {
      const secs = Math.ceil(remMs / 1000);
      setGateLockSeconds(secs);
      setGateError(`Tijdelijk geblokkeerd. Wacht nog ${secs} seconden.`);
      return;
    }
    if (!gateSecret.trim()) {
      setGateError('Vul je WerkPay pincode of wachtwoord in.');
      return;
    }
    setGateError('');
    setGateBusy(true);
    let ok = false;
    if (currentBankAccount && currentBankAccount.is_admin) {
      ok = await verifyBankAccountSecretAsync(currentBankAccount, gateSecret, 'both');
    }
    if (!ok && currentPosUser) {
      ok = await verifyPosUserSecretAsync(currentPosUser, gateSecret);
    }
    setGateBusy(false);

    if (!ok) {
      const status = recordFailedPinAttempt(actorUsername);
      setGateSecret('');
      if (status.lockedUntil > Date.now()) {
        const secs = Math.ceil((status.lockedUntil - Date.now()) / 1000);
        setGateLockSeconds(secs);
        setGateError(`3× fout ingevoerd. Geblokkeerd voor ${secs} seconden.`);
      } else {
        setGateError(
          `Onjuiste pincode of wachtwoord. Nog ${status.attemptsLeft} ${status.attemptsLeft === 1 ? 'poging' : 'pogingen'} over.`
        );
      }
      return;
    }
    clearFailedPinAttempts(actorUsername);
    setGateSecret('');
    setUnlocked(true);
    showToast('WerkPay Manager ontgrendeld.', 'success');
  };

  const [search, setSearch] = useState<string>('');
  const [editingAcc, setEditingAcc] = useState<BankAccount | null>(null);
  const [showPairingModal, setShowPairingModal] = useState<boolean>(false);
  const [pairingAcc, setPairingAcc] = useState<BankAccount | null>(null);
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [activeSubView, setActiveSubView] = useState<'accounts' | 'requests' | 'uids'>('accounts');
  const [revealedPins, setRevealedPins] = useState<Record<string | number, boolean>>({});
  const [showEditSecrets, setShowEditSecrets] = useState<boolean>(false);

  // Account Request Review States
  const [approveStartBalances, setApproveStartBalances] = useState<Record<string, string>>({});
  const [rejectingRequestId, setRejectingRequestId] = useState<string | null>(null);
  const [rejectReasonText, setRejectReasonText] = useState<string>('');
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);

  const toggleRevealPin = (id: string | number) => {
    setRevealedPins(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // New account form
  const [newUsername, setNewUsername] = useState<string>('');
  const [newHolder, setNewHolder] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [newPin, setNewPin] = useState<string>('');
  const [newBalance, setNewBalance] = useState<string>('25.00');
  const [newIsAdmin, setNewIsAdmin] = useState<boolean>(false);

  const filteredAccounts = bankAccounts.filter(a => {
    const q = search.toLowerCase();
    if (!q) return true;
    return (
      String(a.username || '').toLowerCase().includes(q) ||
      String(a.account_holder || '').toLowerCase().includes(q) ||
      String(a.card_uid || '').replace(/\s+/g, '').toLowerCase().includes(q.replace(/\s+/g, '')) ||
      accountMatchesUid(a, search) ||
      parseLinkedUids(a.linked_uids || []).some(t => (t.label || '').toLowerCase().includes(q))
    );
  });

  const totalAccounts = bankAccounts.length;
  const adminCount = bankAccounts.filter(a => a.is_admin).length;
  const totalBalances = bankAccounts.filter(a => !a.is_admin).reduce((s, a) => s + Number(a.balance || 0), 0);
  const pendingRequests = accountRequests.filter(r => r.status === 'pending');
  const handledRequests = accountRequests.filter(r => r.status !== 'pending');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername.trim() || !newHolder.trim()) {
      showToast('Vul gebruikersnaam en kaarthouder in.', 'warning');
      return;
    }
    
    // Generate random 16-digit card UID
    const r1 = Math.floor(1000 + Math.random() * 9000);
    const r2 = Math.floor(1000 + Math.random() * 9000);
    const r3 = Math.floor(1000 + Math.random() * 9000);
    const r4 = Math.floor(1000 + Math.random() * 9000);
    const generatedUid = `${r1} ${r2} ${r3} ${r4}`;

    await saveBankAccount({
      username: newUsername.trim(),
      account_holder: newHolder.trim(),
      password: newPassword,
      pin_code: newPin,
      balance: parseFloat(newBalance) || 0,
      is_admin: actorIsJoas ? newIsAdmin : false,
      card_uid: generatedUid
    });

    setShowCreateModal(false);
    setNewUsername('');
    setNewHolder('');
    setNewBalance('25.00');
    setNewIsAdmin(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAcc) return;
    const original = bankAccounts.find(a => a.id === editingAcc.id);
    const safeIsAdmin = actorIsJoas ? editingAcc.is_admin : Boolean(original?.is_admin);
    await saveBankAccount({ ...editingAcc, is_admin: safeIsAdmin });
    setEditingAcc(null);
  };

  // Deny unauthorized users
  if (!hasBankManagerAccess) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-slate-950 p-6 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400">
          <Lock className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-black text-white">Geen toegang tot WerkPay Manager</h2>
        <p className="text-xs text-slate-400 max-w-sm">
          Alleen beheerders kunnen WerkPay bankrekeningen, aanvragen en kaartkoppelingen beheren.
        </p>
        <button
          type="button"
          onClick={() => setWerkpayScreen('wallet')}
          className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
        >
          Terug naar WerkPay
        </button>
      </div>
    );
  }

  // Always require verification (2FA/passkey when configured, otherwise PIN/password)
  if (!unlocked) {
    if (requires2FAOrPasskey && actorUsername) {
      return (
        <div className="flex-1 flex items-center justify-center bg-slate-950 p-4 sm:p-6">
          <TwoFactorChallengeModal
            username={actorUsername}
            userTitle="WerkPay Bank Manager"
            cancelLabel="Terug naar WerkPay"
            onSuccess={() => {
              clearFailedPinAttempts(actorUsername);
              setUnlocked(true);
            }}
            onCancel={() => setWerkpayScreen('wallet')}
          />
        </div>
      );
    }

    return (
      <div className="flex-1 flex items-center justify-center bg-slate-950 p-4 sm:p-6">
        <div className="w-full max-w-md bg-slate-900 border border-cyan-500/35 rounded-3xl p-6 shadow-2xl space-y-4">
          <div className="text-center space-y-1.5">
            <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 text-cyan-300 flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-black text-white">WerkPay Manager vergrendeld</h2>
            <p className="text-xs text-slate-400">
              Bevestig je identiteit als <span className="font-mono text-cyan-300">@{actorUsername}</span> om alle bankrekeningen en instellingen te openen.
            </p>
          </div>

          {gateLockSeconds > 0 && (
            <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-bold text-center">
              Tijdelijk geblokkeerd na 3× foute poging ({gateLockSeconds}s).
            </div>
          )}

          <form onSubmit={handlePasswordGateSubmit} className="space-y-3 text-xs">
            <input
              type="password"
              autoFocus
              disabled={gateBusy || gateLockSeconds > 0}
              value={gateSecret}
              onChange={e => setGateSecret(e.target.value)}
              placeholder="WerkPay pincode of wachtwoord"
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-white font-mono text-center text-sm tracking-widest focus:outline-none focus:border-cyan-400 disabled:opacity-50"
            />
            {gateError && (
              <p className="text-rose-300 font-bold text-xs bg-rose-500/10 border border-rose-500/30 p-2.5 rounded-xl">
                {gateError}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={gateBusy}
                onClick={() => setWerkpayScreen('wallet')}
                className="py-2.5 rounded-xl font-bold bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                Terug
              </button>
              <button
                type="submit"
                disabled={gateBusy || gateLockSeconds > 0}
                className="py-2.5 rounded-xl font-black bg-cyan-500 hover:bg-cyan-400 disabled:opacity-45 text-slate-950"
              >
                {gateBusy ? 'Controleren...' : 'Ontgrendelen'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto custom-scroll bg-slate-950 p-4 sm:p-6 space-y-6">
      
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div>
          <h1 className="text-xl font-black text-white flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-cyan-400" />
            <span>WerkPay Bankrekeningen &amp; Beheer</span>
          </h1>
          <p className="text-xs text-slate-400">
            Overzicht van alle geregistreerde WerkPay betaalpassen, pincodes, saldi en God Mode privileges.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 bg-slate-900 border border-slate-800 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setActiveSubView('accounts')}
              className={`px-3 py-1.5 rounded-lg transition ${
                activeSubView === 'accounts'
                  ? 'bg-cyan-500 text-slate-950 font-black'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Bankrekeningen
            </button>
            <button
              type="button"
              onClick={() => setActiveSubView('requests')}
              className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
                activeSubView === 'requests'
                  ? 'bg-amber-400 text-slate-950 font-black'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Account Aanvragen</span>
              {pendingRequests.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-black">
                  {pendingRequests.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveSubView('uids')}
              className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
                activeSubView === 'uids'
                  ? 'bg-purple-500 text-white font-black'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Gekoppelde UID&apos;s Beheren</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setUnlocked(false);
              setGateSecret('');
              setWerkpayScreen('wallet');
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
            title="Vergrendel WerkPay Manager"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Vergrendelen</span>
          </button>

          <button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black bg-cyan-500 hover:bg-cyan-400 text-slate-950 shadow-lg transition"
          >
            <Plus className="w-4 h-4" />
            <span>Nieuwe Bankrekening Openen</span>
          </button>
        </div>
      </div>

      {/* KPI Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow">
          <span className="text-xs text-slate-400 font-bold uppercase tracking-wider block">
            Totaal Accounts
          </span>
          <div className="text-2xl font-black text-white mt-1">{totalAccounts}</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow">
          <span className="text-xs text-amber-400 font-bold uppercase tracking-wider block">
            Beheerders (God Mode)
          </span>
          <div className="text-2xl font-black text-amber-400 mt-1">{adminCount}</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow">
          <span className="text-xs text-emerald-400 font-bold uppercase tracking-wider block">
            Totaal Klantsaldo
          </span>
          <div className="text-2xl font-black text-emerald-400 mt-1">{euro(totalBalances)}</div>
        </div>

        <button
          type="button"
          onClick={() => setActiveSubView('requests')}
          className="bg-slate-900 border border-slate-800 hover:border-amber-400/50 rounded-2xl p-4 shadow text-left transition"
        >
          <span className="text-xs text-cyan-400 font-bold uppercase tracking-wider block">
            Openstaande Aanvragen
          </span>
          <div className="text-2xl font-black text-white mt-1 flex items-center gap-2">
            <span>{pendingRequests.length}</span>
            {pendingRequests.length > 0 && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-black">
                Beoordelen
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Search & List OR Requests OR UID Manager */}
      {activeSubView === 'uids' ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
          <UidManagerPanel />
        </div>
      ) : activeSubView === 'requests' ? (
        <div className="space-y-5">
          {/* Openstaande aanvragen */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
              <div>
                <h2 className="text-base font-black text-white flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-amber-400" />
                  <span>Openstaande Account Aanvragen ({pendingRequests.length})</span>
                </h2>
                <p className="text-xs text-slate-400">
                  Keur een aanvraag goed om het WerkPay account aan te maken, of wijs af met een duidelijke reden voor de aanvrager.
                </p>
              </div>
            </div>

            {pendingRequests.length === 0 ? (
              <div className="p-8 rounded-2xl bg-slate-950 border border-slate-800 text-center text-xs text-slate-500">
                Geen openstaande account-aanvragen op dit moment.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {pendingRequests.map(req => {
                  const startBal = approveStartBalances[req.id] ?? '10.00';
                  const isRejecting = rejectingRequestId === req.id;
                  const isBusy = busyRequestId === req.id;

                  return (
                    <div
                      key={req.id}
                      className="p-4 rounded-2xl bg-slate-950 border border-amber-500/40 space-y-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-black text-sm text-white">{req.account_holder}</span>
                            <span className="font-mono font-bold text-cyan-300 bg-cyan-500/10 px-2 py-0.5 rounded border border-cyan-500/30">
                              @{req.desired_username}
                            </span>
                          </div>
                          <span className="text-[10px] text-slate-500 font-mono block mt-0.5">
                            Aangevraagd: {new Date(req.created_at).toLocaleString('nl-NL')}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-black">
                          In wachtrij
                        </span>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                          <MessageSquare className="w-3 h-3 text-cyan-400" />
                          <span>Vraag / Toelichting van aanvrager</span>
                        </span>
                        <p className="text-slate-200 leading-relaxed">{req.question_note}</p>
                      </div>

                      {!isRejecting ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5">
                            <span className="text-[10px] font-bold text-slate-400">Startsaldo €</span>
                            <input
                              type="number"
                              step="0.50"
                              min="0"
                              value={startBal}
                              onChange={e =>
                                setApproveStartBalances(prev => ({ ...prev, [req.id]: e.target.value }))
                              }
                              className="w-16 bg-transparent text-white font-mono font-black focus:outline-none"
                            />
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyRequestId(req.id);
                              const res = await approveAccountRequest(req.id, parseFloat(startBal) || 0);
                              setBusyRequestId(null);
                              showToast(res.message, res.success ? 'success' : 'error');
                            }}
                            className="flex-1 py-2 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-black flex items-center justify-center gap-1.5 transition"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Goedkeuren</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRejectingRequestId(req.id);
                              setRejectReasonText('');
                            }}
                            className="py-2 px-3 rounded-xl bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/40 text-rose-300 font-black flex items-center gap-1.5 transition"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>Afwijzen</span>
                          </button>
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/50 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-black text-rose-300">
                              Reden van afwijzing (zichtbaar voor aanvrager)
                            </span>
                            <button
                              type="button"
                              onClick={() => setRejectingRequestId(null)}
                              className="text-slate-400 hover:text-white"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-1">
                            {REJECTION_REASON_PRESETS.map(preset => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setRejectReasonText(preset)}
                                className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] text-slate-300"
                              >
                                {preset}
                              </button>
                            ))}
                          </div>

                          <textarea
                            rows={2}
                            value={rejectReasonText}
                            onChange={e => setRejectReasonText(e.target.value)}
                            placeholder="Typ de reden waarom deze aanvraag wordt afgewezen..."
                            className="w-full bg-slate-950 border border-rose-500/40 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-rose-400"
                          />

                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setRejectingRequestId(null)}
                              className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold"
                            >
                              Annuleren
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || !rejectReasonText.trim()}
                              onClick={async () => {
                                setBusyRequestId(req.id);
                                const res = await rejectAccountRequest(req.id, rejectReasonText);
                                setBusyRequestId(null);
                                if (res.success) {
                                  setRejectingRequestId(null);
                                  setRejectReasonText('');
                                }
                                showToast(res.message, res.success ? 'success' : 'error');
                              }}
                              className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-black transition"
                            >
                              Bevestig Afwijzing met Reden
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Afgehandelde aanvragen */}
          {handledRequests.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-400">
                Afgehandelde Aanvragen ({handledRequests.length})
              </h3>
              <div className="space-y-2">
                {handledRequests.map(req => (
                  <div
                    key={req.id}
                    className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-white">{req.account_holder}</span>
                        <span className="font-mono text-cyan-300">@{req.desired_username}</span>
                        {req.status === 'approved' ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-black">
                            Goedgekeurd
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-black">
                            Afgewezen
                          </span>
                        )}
                      </div>
                      {req.status === 'rejected' && req.rejection_reason && (
                        <p className="text-[11px] text-rose-300">Reden: {req.rejection_reason}</p>
                      )}
                      {req.reviewed_by && (
                        <p className="text-[10px] text-slate-500">Beoordeeld door {req.reviewed_by}</p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => deleteAccountRequest(req.id)}
                      className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-800"
                      title="Verwijder uit historie"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-4 border-b border-slate-800 bg-slate-950/40 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Zoek op naam, gebruikersnaam of UID..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-4 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>
          <span className="text-xs text-slate-400">
            {filteredAccounts.length} accounts gevonden
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-slate-950 text-slate-400 font-mono text-[11px] border-b border-slate-800">
              <tr>
                <th className="p-3.5">Kaarthouder</th>
                <th className="p-3.5">Gebruikersnaam</th>
                <th className="p-3.5">Kaart-UID</th>
                <th className="p-3.5">Pincode</th>
                <th className="p-3.5">Saldo</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Snelknoppen &amp; Acties</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredAccounts.map(acc => (
                <tr key={acc.id} className="hover:bg-slate-800/40 transition">
                  <td className="p-3.5 font-bold text-white flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-cyan-500/20 text-cyan-400 flex items-center justify-center font-black text-xs">
                      {(acc.account_holder || acc.username || '?').charAt(0).toUpperCase()}
                    </div>
                    <span>{acc.account_holder || acc.username}</span>
                  </td>
                  <td className="p-3.5 font-mono text-cyan-300">@{acc.username}</td>
                  <td className="p-3.5 font-mono text-slate-300">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] ${
                          !isVirtualCardNumber(acc.card_uid) && normalizeCardUid(acc.card_uid)
                            ? 'bg-purple-500/20 text-purple-200 border border-purple-500/40 font-bold'
                            : 'text-slate-400'
                        }`}
                      >
                        {!isVirtualCardNumber(acc.card_uid) && normalizeCardUid(acc.card_uid)
                          ? normalizeCardUid(acc.card_uid)
                          : formatCardUid(acc.card_uid)}
                      </span>
                      {parseLinkedUids(acc.linked_uids || []).map(tag => (
                        <span
                          key={tag.uid}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px]"
                          title={tag.label || 'Extra NFC Tag'}
                        >
                          <Tag className="w-2.5 h-2.5" />
                          {tag.label ? `${tag.label}: ` : ''}{tag.uid}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="p-3.5 font-mono text-slate-400">
                    <div className="flex items-center gap-1.5">
                      <span>{revealedPins[acc.id] ? (acc.pin_code || 'Versleuteld (hash)') : '••••'}</span>
                      <button
                        type="button"
                        onClick={() => toggleRevealPin(acc.id)}
                        className="text-slate-500 hover:text-cyan-400 p-0.5 rounded transition"
                        title={revealedPins[acc.id] ? "Pincode verbergen" : "Pincode tonen (Beheerder)"}
                      >
                        {revealedPins[acc.id] ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      </button>
                    </div>
                  </td>
                  <td className="p-3.5">
                    <span className={`font-black text-sm ${acc.is_admin ? 'text-amber-400' : 'text-emerald-400'}`}>
                      {acc.is_admin ? '€ ∞' : euro(acc.balance)}
                    </span>
                  </td>
                  <td className="p-3.5">
                    {acc.is_admin ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-400/20 text-amber-300 border border-amber-400/40">
                        <Sparkles className="w-3 h-3" /> GOD MODE
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300">
                        Klant
                      </span>
                    )}
                  </td>
                  <td className="p-3.5 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => { setPairingAcc(acc); setShowPairingModal(true); }}
                        className="px-2 py-1 rounded-lg text-xs font-bold bg-purple-500/10 text-purple-400 hover:bg-purple-500/20 border border-purple-500/30"
                      >
                        Koppel NFC
                      </button>
                      {!acc.is_admin && (
                        <>
                          <button
                            onClick={() => quickMoneyAccount(acc.id, 10)}
                            className="px-2 py-1 rounded-lg text-xs font-bold bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/30"
                          >
                            + €10
                          </button>
                          <button
                            onClick={() => quickMoneyAccount(acc.id, -10)}
                            className="px-2 py-1 rounded-lg text-xs font-bold bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 border border-rose-500/30"
                          >
                            - €10
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => setEditingAcc({ ...acc })}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
                        title="Bewerken"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          if (window.confirm(`Weet je zeker dat je de bankrekening van ${acc.account_holder} (@${acc.username}) wilt verwijderen?`)) {
                            deleteBankAccount(acc.id);
                          }
                        }}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 text-rose-400 hover:text-rose-200 border border-slate-800 hover:border-rose-800 transition"
                        title="Verwijder account"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* MODAL: Create New Bank Account */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="font-bold text-base text-white">➕ Nieuwe WerkPay Bankrekening</h3>
              <button onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-3 text-xs">
              <div>
                <label className="text-slate-400 font-bold block mb-1">Volledige Naam Rekeninghouder</label>
                <input
                  type="text"
                  required
                  value={newHolder}
                  onChange={e => setNewHolder(e.target.value)}
                  placeholder="bv. Thomas Jansen"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-400 font-bold block mb-1">Gebruikersnaam</label>
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={e => setNewUsername(e.target.value)}
                    placeholder="thomas"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label className="text-slate-400 font-bold block mb-1">Startsaldo (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={newBalance}
                    onChange={e => setNewBalance(e.target.value)}
                    placeholder="25.00"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-400 font-bold block mb-1">Wachtwoord</label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label className="text-slate-400 font-bold block mb-1">Pincode (4 cijfers)</label>
                  <input
                    type="password"
                    maxLength={6}
                    value={newPin}
                    onChange={e => setNewPin(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <label className={`flex items-center gap-2.5 p-3 rounded-xl bg-slate-950 border border-slate-800 ${actorIsJoas ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                <input
                  type="checkbox"
                  checked={actorIsJoas ? newIsAdmin : false}
                  disabled={!actorIsJoas}
                  onChange={e => actorIsJoas && setNewIsAdmin(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-900 text-cyan-400"
                />
                <span className="font-bold text-slate-300">
                  Beheerder / God Mode (Oneindig saldo){!actorIsJoas ? ' — alleen Joas' : ''}
                </span>
              </label>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="flex-1 py-2.5 rounded-xl font-bold bg-slate-800 text-slate-300"
                >
                  Annuleren
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl font-black bg-cyan-500 hover:bg-cyan-400 text-slate-950"
                >
                  Rekening Openen
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Edit Bank Account */}
      {editingAcc && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="font-bold text-base text-white">✏️ Rekening Bewerken</h3>
              <button onClick={() => setEditingAcc(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              <div>
                <label className="text-slate-400 font-bold block mb-1">Naam Rekeninghouder</label>
                <input
                  type="text"
                  required
                  value={editingAcc.account_holder || ''}
                  onChange={e => setEditingAcc({ ...editingAcc, account_holder: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-400 font-bold block mb-1">Gebruikersnaam</label>
                  <input
                    type="text"
                    required
                    value={editingAcc.username || ''}
                    onChange={e => setEditingAcc({ ...editingAcc, username: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label className="text-slate-400 font-bold block mb-1">Saldo (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editingAcc.balance ?? 0}
                    onChange={e => setEditingAcc({ ...editingAcc, balance: parseFloat(e.target.value) || 0 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-400 font-bold block mb-1">Kaart-UID</label>
                <input
                  type="text"
                  value={editingAcc.card_uid || ''}
                  onChange={e => setEditingAcc({ ...editingAcc, card_uid: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-slate-400 font-bold block">Wachtwoord</label>
                    <button
                      type="button"
                      onClick={() => setShowEditSecrets(!showEditSecrets)}
                      className="text-[10px] text-cyan-400 hover:underline flex items-center gap-1"
                    >
                      {showEditSecrets ? <EyeOff className="w-2.5 h-2.5" /> : <Eye className="w-2.5 h-2.5" />}
                      <span>{showEditSecrets ? 'Verberg' : 'Toon'}</span>
                    </button>
                  </div>
                  <input
                    type={showEditSecrets ? "text" : "password"}
                    value={editingAcc.password || ''}
                    onChange={e => setEditingAcc({ ...editingAcc, password: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-cyan-400 font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-400 font-bold block mb-1">Pincode</label>
                  <input
                    type={showEditSecrets ? "text" : "password"}
                    value={editingAcc.pin_code || ''}
                    onChange={e => setEditingAcc({ ...editingAcc, pin_code: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <label className={`flex items-center gap-2.5 p-3 rounded-xl bg-slate-950 border border-slate-800 ${actorIsJoas ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                <input
                  type="checkbox"
                  checked={editingAcc.is_admin}
                  disabled={!actorIsJoas}
                  onChange={e => actorIsJoas && setEditingAcc({ ...editingAcc, is_admin: e.target.checked })}
                  className="rounded border-slate-700 bg-slate-900 text-cyan-400"
                />
                <span className="font-bold text-slate-300">
                  Beheerder / God Mode (Oneindig saldo){!actorIsJoas ? ' — alleen Joas' : ''}
                </span>
              </label>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAcc(null)}
                  className="flex-1 py-2.5 rounded-xl font-bold bg-slate-800 text-slate-300"
                >
                  Annuleren
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl font-black bg-cyan-500 hover:bg-cyan-400 text-slate-950"
                >
                  Wijzigingen Opslaan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: NFC Pairing */}
      {showPairingModal && pairingAcc && (
        <LinkCardModal 
          onClose={() => setShowPairingModal(false)}
          username={pairingAcc.username}
        />
      )}

    </div>
  );
};
