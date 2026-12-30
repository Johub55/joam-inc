import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { euro, formatCardUid } from '../../services/store';
import type { QrPaymentReceipt, RecurringTransfer } from '../../types';
import { sendQrPaymentReceiptToSession } from '../../services/firestoreSync';
import { 
  CreditCard, 
  ArrowUpRight, 
  Send, 
  Key, 
  Copy, 
  Check, 
  Sparkles, 
  ShieldAlert, 
  LogIn, 
  LogOut, 
  Clock, 
  Receipt,
  Utensils,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  Tv,
  ArrowRight,
  BellRing,
  ExternalLink,
  Radio,
  ShoppingBag,
  UserPlus,
  Search,
  AlertCircle,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  Wallet,
  Snowflake,
  Play,
  Pause,
  Repeat,
  Trash2
} from 'lucide-react';
import { getStatusMeta, isOrderReady } from '../../services/orderStatus';
import { PicoCardLoginPanel } from '../PicoCardLoginPanel';
import { showToast } from '../../services/appToast';
import {
  clearFailedPinAttempts,
  computeTodayOutgoingTotal,
  getPinLockoutRemainingMs,
  getWerkPaySecurityPrefs,
  recordFailedPinAttempt,
  saveWerkPaySecurityPrefs,
  type WerkPaySecurityPrefs
} from './werkpaySecurityPrefs';
import { WerkPaySecurityCard } from './WerkPaySecurityCard';
import { WerkPayTransferConfirmModal } from './WerkPayTransferConfirmModal';

interface WalletScreenProps {
  compactMobile?: boolean;
  onBack?: () => void;
}

export const WalletScreen: React.FC<WalletScreenProps> = ({
  compactMobile = false,
  onBack
}) => {
  const {
    currentBankAccount,
    bankAccounts,
    bankTransactions,
    topUpWerkPay,
    transferWerkPay,
    changeWerkPayPin,
    toggleFreezeBankAccount,
    loginWerkPay,
    logoutWerkPay,
    orders,
    setTrackedOrderNo,
    setAppMode,
    setPosScreen,
    isUserOrder,
    activeUserOrders,
    getUserOrders,
    accountRequests,
    submitAccountRequest,
    deviceId,
    verifyBankAccountSecretAsync
  } = useApp();

  const [authTab, setAuthTab] = useState<'login' | 'request'>('login');
  const [mobileTab, setMobileTab] = useState<'card' | 'transfer' | 'history' | 'manage'>('card');

  // Login form state - clean and secured, no prefilled credentials
  const [loginUser, setLoginUser] = useState<string>('');
  const [loginSecret, setLoginSecret] = useState<string>('');
  const [loginError, setLoginError] = useState<string>('');

  // Account Request form state
  const [reqUsername, setReqUsername] = useState<string>('');
  const [reqHolder, setReqHolder] = useState<string>('');
  const [reqQuestion, setReqQuestion] = useState<string>('');
  const [reqPassword, setReqPassword] = useState<string>('');
  const [reqPin, setReqPin] = useState<string>('');
  const [reqSubmitting, setReqSubmitting] = useState<boolean>(false);
  const [reqFeedback, setReqFeedback] = useState<{ success: boolean; text: string } | null>(null);
  const [statusLookupUsername, setStatusLookupUsername] = useState<string>('');
  const [myReqIds, setMyReqIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('wd_my_werkpay_req_ids');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Top Up State
  const [depositAmount, setDepositAmount] = useState<string>('20.00');
  const [depositMsg, setDepositMsg] = useState<{ success: boolean; text: string } | null>(null);

  // Transfer State
  const [transferTarget, setTransferTarget] = useState<string>('');
  const [transferAmount, setTransferAmount] = useState<string>('');
  const [transferNote, setTransferNote] = useState<string>('');
  const [transferFeedback, setTransferFeedback] = useState<string>('');
  const [transferFeedbackOk, setTransferFeedbackOk] = useState<boolean>(true);
  const [pendingTransfer, setPendingTransfer] = useState<{
    target: string;
    recipientLabel: string;
    recipientUsername?: string;
    amount: number;
    note: string;
  } | null>(null);

  // Pin State
  const [currentPin, setCurrentPin] = useState<string>('');
  const [newPin, setNewPin] = useState<string>('');
  const [pinFeedback, setPinFeedback] = useState<string>('');
  const [pinFeedbackOk, setPinFeedbackOk] = useState<boolean>(true);

  // Local security preferences (zero extra cloud reads)
  const [securityPrefs, setSecurityPrefs] = useState<WerkPaySecurityPrefs>(() =>
    getWerkPaySecurityPrefs(currentBankAccount?.username)
  );
  const [pinLockSeconds, setPinLockSeconds] = useState<number>(0);

  // Copied UID state
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [freezeBusy, setFreezeBusy] = useState<boolean>(false);

  // Recurring Transfers (stored locally per user to avoid extra cloud reads)
  const [recurringTransfers, setRecurringTransfers] = useState<RecurringTransfer[]>(() => {
    try {
      const raw = localStorage.getItem('wd_recurring_transfers_v1');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [recTarget, setRecTarget] = useState<string>('');
  const [recAmount, setRecAmount] = useState<string>('');
  const [recNote, setRecNote] = useState<string>('');
  const [recFreq, setRecFreq] = useState<'daily' | 'weekly' | 'monthly'>('weekly');

  const saveRecurring = (list: RecurringTransfer[]) => {
    setRecurringTransfers(list);
    try {
      localStorage.setItem('wd_recurring_transfers_v1', JSON.stringify(list));
    } catch {}
  };

  const nextIntervalMs = (freq: 'daily' | 'weekly' | 'monthly'): number => {
    if (freq === 'daily') return 24 * 60 * 60 * 1000;
    if (freq === 'weekly') return 7 * 24 * 60 * 60 * 1000;
    return 30 * 24 * 60 * 60 * 1000;
  };

  interface PendingPayRequest {
    amount: number;
    orderNo?: number;
    kassaId?: string;
    to: string;
    merchantLabel: string;
    merchantEmoji: string;
    note: string;
  }

  const normalizeMerchantInfo = (rawTo: string) => {
    const clean = (rawTo || 'werkdonalds').trim().replace(/^@+/, '');
    const low = clean.toLowerCase();
    if (low.includes('koekploeg')) {
      return { to: 'koekploeg', merchantLabel: 'De Koekploeg', merchantEmoji: '🧇' };
    }
    if (low.includes('werkdonalds') || low === 'werkpay kassa') {
      return { to: 'werkdonalds', merchantLabel: 'Werkdonalds', merchantEmoji: '🍔' };
    }
    return { to: clean, merchantLabel: clean, merchantEmoji: '💳' };
  };

  const [pendingPayRequest, setPendingPayRequest] = useState<PendingPayRequest | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const params = new URLSearchParams(window.location.search);
      const payAmt = Number(params.get('pay_amount') || 0);
      if (Number.isFinite(payAmt) && payAmt > 0) {
        const rawOrder = params.get('pay_order');
        const parsedOrder = rawOrder && /^\d+$/.test(rawOrder) ? Number(rawOrder) : undefined;
        const kassaId = (params.get('pay_kassa') || '').trim() || undefined;
        const rawTo = params.get('pay_to') || 'werkdonalds';
        const info = normalizeMerchantInfo(rawTo);
        const noteParam = (params.get('pay_note') || '').trim();
        const req: PendingPayRequest = {
          amount: Math.round(payAmt * 100) / 100,
          orderNo: parsedOrder,
          kassaId,
          to: info.to,
          merchantLabel: info.merchantLabel,
          merchantEmoji: info.merchantEmoji,
          note: noteParam || (parsedOrder ? `Betaling bon #${parsedOrder}` : `WerkPay betaalverzoek ${info.merchantLabel}`)
        };
        sessionStorage.setItem('wd_pending_pay_req_v1', JSON.stringify(req));
        return req;
      }
      const saved = sessionStorage.getItem('wd_pending_pay_req_v1');
      return saved ? (JSON.parse(saved) as PendingPayRequest) : null;
    } catch {
      return null;
    }
  });
  const [payingRequestBusy, setPayingRequestBusy] = useState<boolean>(false);

  const clearPendingPayRequest = () => {
    setPendingPayRequest(null);
    try {
      sessionStorage.removeItem('wd_pending_pay_req_v1');
      const u = new URL(window.location.href);
      ['pay_amount', 'pay_order', 'pay_kassa', 'pay_to', 'pay_note'].forEach(k => u.searchParams.delete(k));
      window.history.replaceState({}, '', u.toString());
    } catch {}
  };

  // Prefill transfer form when opened via Counter Customer Display payment QR or shared WerkPin link
  useEffect(() => {
    if (!pendingPayRequest) return;
    setTransferAmount(pendingPayRequest.amount.toFixed(2));
    setTransferTarget(pendingPayRequest.to);
    setTransferNote(pendingPayRequest.note);
    setMobileTab('transfer');
  }, [pendingPayRequest]);

  // Process due recurring transfers automatically when logged in (skipped when account is frozen)
  useEffect(() => {
    if (!currentBankAccount || currentBankAccount.is_frozen) return;
    const me = String(currentBankAccount.username || '').toLowerCase();
    const now = Date.now();
    const due = recurringTransfers.filter(
      r => !r.paused && r.fromUsername.toLowerCase() === me && r.nextRunAt <= now
    );
    if (due.length === 0) return;

    let cancelled = false;
    (async () => {
      let changed = false;
      const updated = [...recurringTransfers];
      for (const item of due) {
        const res = await transferWerkPay(
          item.toTarget,
          item.amount,
          item.note ? `${item.note} (automatisch)` : 'Terugkerende overschrijving'
        );
        const idx = updated.findIndex(x => x.id === item.id);
        if (idx >= 0) {
          if (res.success) {
            updated[idx] = {
              ...updated[idx],
              lastRunAt: Date.now(),
              nextRunAt: Date.now() + nextIntervalMs(updated[idx].frequency)
            };
            showToast(`Automatische overschrijving €${item.amount.toFixed(2)} naar ${item.toTarget} uitgevoerd!`, 'success');
          } else {
            updated[idx] = { ...updated[idx], paused: true };
            showToast(`Terugkerende overschrijving gepauzeerd: ${res.message}`, 'warning');
          }
          changed = true;
        }
      }
      if (!cancelled && changed) {
        saveRecurring(updated);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBankAccount?.username, currentBankAccount?.is_frozen]);

  // Reload per-user security prefs and PIN lockout state when account changes
  useEffect(() => {
    setSecurityPrefs(getWerkPaySecurityPrefs(currentBankAccount?.username));
    setPinLockSeconds(Math.ceil(getPinLockoutRemainingMs(currentBankAccount?.username) / 1000));
    setPendingTransfer(null);
    setCurrentPin('');
  }, [currentBankAccount?.username]);

  // Keep PIN lockout countdown live
  useEffect(() => {
    if (pinLockSeconds <= 0 || !currentBankAccount?.username) return;
    const timer = window.setInterval(() => {
      setPinLockSeconds(Math.ceil(getPinLockoutRemainingMs(currentBankAccount.username) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pinLockSeconds, currentBankAccount?.username]);

  // Auto-logout after configured inactivity period
  useEffect(() => {
    if (!currentBankAccount || securityPrefs.autoLogoutMinutes <= 0) return;
    const timeoutMs = securityPrefs.autoLogoutMinutes * 60 * 1000;
    let timerId: number | undefined;

    const resetTimer = () => {
      if (timerId) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        setPendingTransfer(null);
        logoutWerkPay();
        showToast(
          `Automatisch uitgelogd bij WerkPay na ${securityPrefs.autoLogoutMinutes} min inactiviteit.`,
          'info'
        );
      }, timeoutMs);
    };

    const events: (keyof WindowEventMap)[] = ['mousemove', 'keydown', 'touchstart', 'click', 'scroll'];
    events.forEach(ev => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      if (timerId) window.clearTimeout(timerId);
      events.forEach(ev => window.removeEventListener(ev, resetTimer));
    };
  }, [currentBankAccount, securityPrefs.autoLogoutMinutes, logoutWerkPay]);

  const updateSecurityPrefs = (patch: Partial<WerkPaySecurityPrefs>) => {
    const next = saveWerkPaySecurityPrefs(currentBankAccount?.username, patch);
    setSecurityPrefs(next);
  };

  const handleToggleFreeze = async () => {
    if (!currentBankAccount || freezeBusy) return;
    setFreezeBusy(true);
    try {
      const res = await toggleFreezeBankAccount(currentBankAccount.username);
      showToast(res.message, res.success ? (res.isFrozen ? 'warning' : 'success') : 'error');
    } finally {
      setFreezeBusy(false);
    }
  };

  const handleAddRecurring = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentBankAccount) return;
    const amt = parseFloat(recAmount);
    if (!recTarget.trim() || !Number.isFinite(amt) || amt <= 0) return;
    const entry: RecurringTransfer = {
      id: `rec_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      fromUsername: currentBankAccount.username.toLowerCase(),
      toTarget: recTarget.trim(),
      amount: Math.round(amt * 100) / 100,
      note: recNote.trim().slice(0, 80),
      frequency: recFreq,
      nextRunAt: Date.now() + nextIntervalMs(recFreq),
      paused: false,
      createdAt: Date.now()
    };
    saveRecurring([entry, ...recurringTransfers]);
    setRecTarget('');
    setRecAmount('');
    setRecNote('');
    showToast(`Terugkerende overschrijving ingesteld (${recFreq === 'daily' ? 'dagelijks' : recFreq === 'weekly' ? 'wekelijks' : 'maandelijks'}).`, 'success');
  };

  const myRecurringTransfers = currentBankAccount
    ? recurringTransfers.filter(r => r.fromUsername.toLowerCase() === currentBankAccount.username.toLowerCase())
    : [];

  const normalizedReqUsername = reqUsername.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
  const usernameTaken = Boolean(
    normalizedReqUsername &&
      bankAccounts.some(a => String(a.username || '').trim().toLowerCase() === normalizedReqUsername)
  );
  const usernamePending = Boolean(
    normalizedReqUsername &&
      accountRequests.some(r => r.desired_username.toLowerCase() === normalizedReqUsername && r.status === 'pending')
  );

  const visibleStatusRequests = React.useMemo(() => {
    const q = statusLookupUsername.trim().replace(/^@+/, '').toLowerCase();
    return accountRequests.filter(r => {
      if (q) return r.desired_username.toLowerCase().includes(q) || r.account_holder.toLowerCase().includes(q);
      return myReqIds.includes(r.id) || (deviceId && r.device_id === deviceId);
    });
  }, [accountRequests, statusLookupUsername, myReqIds, deviceId]);

  const handleSubmitAccountRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqFeedback(null);
    setReqSubmitting(true);
    const res = await submitAccountRequest({
      desiredUsername: reqUsername,
      accountHolder: reqHolder,
      questionNote: reqQuestion,
      password: reqPassword,
      pinCode: reqPin
    });
    setReqSubmitting(false);
    setReqFeedback({ success: res.success, text: res.message });
    if (res.success && res.request) {
      const nextIds = [res.request.id, ...myReqIds.filter(id => id !== res.request!.id)].slice(0, 20);
      setMyReqIds(nextIds);
      try {
        localStorage.setItem('wd_my_werkpay_req_ids', JSON.stringify(nextIds));
      } catch {}
      showToast(res.message, 'success');
      setReqPassword('');
      setReqPin('');
      setReqQuestion('');
      setStatusLookupUsername(res.request.desired_username);
    } else {
      showToast(res.message, 'error');
    }
  };

  const handleCopyUid = () => {
    if (!currentBankAccount?.card_uid) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(currentBankAccount.card_uid);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = currentBankAccount.card_uid;
        textArea.style.position = "fixed";
        textArea.style.left = "-999999px";
        textArea.style.top = "-999999px";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
    } catch (e) {
      console.warn("Fallback copy method used due to clipboard error:", e);
    }
    setIsCopied(true);
    if (securityPrefs.privacyMode) {
      showToast('Kaartnummer gekopieerd (verborgen in privacymodus).', 'info');
    }
    setTimeout(() => setIsCopied(false), 2000);
  };

  const todayOutgoing = currentBankAccount
    ? computeTodayOutgoingTotal(bankTransactions, currentBankAccount.username)
    : 0;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const res = await loginWerkPay(loginUser, loginSecret, 'password');
    if (!res.success) {
      setLoginError(res.message);
    }
  };

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(depositAmount);
    if (isNaN(amt) || amt <= 0) return;
    const res = await topUpWerkPay(amt);
    setDepositMsg({ success: res.success, text: res.message });
    setTimeout(() => setDepositMsg(null), 4000);
  };

  const notifyKassaPaymentReceipt = async (
    req: PendingPayRequest,
    txId: string | number,
    toMerchant: string
  ) => {
    if (!currentBankAccount) return;
    const receipt: QrPaymentReceipt = {
      id: `qpr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      orderNo: req.orderNo,
      amount: req.amount,
      fromUsername: currentBankAccount.username,
      fromHolder: currentBankAccount.account_holder || currentBankAccount.username,
      toMerchant,
      txId,
      ts: Date.now()
    };
    try {
      if ('BroadcastChannel' in window) {
        const ch = new BroadcastChannel('wd_customer_display_sync');
        ch.postMessage({
          type: 'QR_PAYMENT_RECEIPT',
          targetTerminalId: req.kassaId,
          receipt
        });
        ch.close();
      }
    } catch {}
    if (req.kassaId && !/^\d{4}$/.test(req.kassaId)) {
      sendQrPaymentReceiptToSession(req.kassaId, receipt).catch(() => {});
    }
  };

  const executeTransfer = async (target: string, amt: number, note: string) => {
    const res = await transferWerkPay(target, amt, note);
    setTransferFeedbackOk(res.success);
    setTransferFeedback(res.message);
    if (res.success) {
      // If this payment matches the active betaalverzoek, notify the kassa & clear it!
      if (
        pendingPayRequest &&
        Math.abs(amt - pendingPayRequest.amount) < 0.02 &&
        res.txId
      ) {
        await notifyKassaPaymentReceipt(
          pendingPayRequest,
          res.txId,
          res.recipientLabel || pendingPayRequest.merchantLabel
        );
        clearPendingPayRequest();
      }
      setTransferTarget('');
      setTransferAmount('');
      setTransferNote('');
      showToast(res.message, 'success');
    }
    setTimeout(() => setTransferFeedback(''), 5000);
    return res;
  };

  const triggerTransferWithChecks = async (targetRaw: string, amtRaw: number, noteRaw: string) => {
    if (!currentBankAccount) return;
    const amt = Math.round(amtRaw * 100) / 100;
    const target = targetRaw.trim();
    if (!target || !Number.isFinite(amt) || amt <= 0) return;

    const remLockMs = getPinLockoutRemainingMs(currentBankAccount.username);
    if (remLockMs > 0) {
      const secs = Math.ceil(remLockMs / 1000);
      setPinLockSeconds(secs);
      setTransferFeedbackOk(false);
      setTransferFeedback(`Overboekingen zijn nog ${secs} seconden geblokkeerd na te veel foute pogingen.`);
      return;
    }

    if (securityPrefs.dailyLimit > 0 && todayOutgoing + amt > securityPrefs.dailyLimit + 0.001) {
      const left = Math.max(0, securityPrefs.dailyLimit - todayOutgoing);
      setTransferFeedbackOk(false);
      setTransferFeedback(
        `Daglimiet overschreden (${euro(securityPrefs.dailyLimit)}). Vandaag nog beschikbaar: ${euro(left)}. Je kunt dit aanpassen onder Beheer.`
      );
      return;
    }

    const needsConfirm =
      securityPrefs.requirePinOnTransfer && amt >= securityPrefs.confirmThreshold;

    if (needsConfirm) {
      const qLower = target.replace(/^@+/, '').toLowerCase();
      const matched = bankAccounts.find(
        a =>
          String(a.username || '').trim().toLowerCase() === qLower ||
          String(a.card_uid || '').replace(/\s+/g, '').toLowerCase() === qLower.replace(/\s+/g, '')
      );
      const merchantInfo = !matched && (qLower.includes('werkdonalds') || qLower.includes('koekploeg'))
        ? normalizeMerchantInfo(qLower)
        : null;
      setPendingTransfer({
        target,
        recipientLabel: matched?.account_holder || (merchantInfo ? `${merchantInfo.merchantLabel} Kassa` : target),
        recipientUsername: matched?.username || (merchantInfo ? merchantInfo.to : undefined),
        amount: amt,
        note: noteRaw
      });
      return;
    }

    await executeTransfer(target, amt, noteRaw);
  };

  const handlePayPendingRequest = async () => {
    if (!pendingPayRequest || !currentBankAccount) return;
    setPayingRequestBusy(true);
    try {
      await triggerTransferWithChecks(
        pendingPayRequest.to,
        pendingPayRequest.amount,
        pendingPayRequest.note
      );
    } finally {
      setPayingRequestBusy(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    await triggerTransferWithChecks(transferTarget, parseFloat(transferAmount), transferNote);
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentBankAccount) return;
    if (!newPin.trim()) return;

    const remLockMs = getPinLockoutRemainingMs(currentBankAccount.username);
    if (remLockMs > 0) {
      const secs = Math.ceil(remLockMs / 1000);
      setPinLockSeconds(secs);
      setPinFeedbackOk(false);
      setPinFeedback(`Tijdelijk geblokkeerd. Wacht nog ${secs} seconden.`);
      return;
    }

    if (!currentPin.trim()) {
      setPinFeedbackOk(false);
      setPinFeedback('Vul eerst je huidige pincode of wachtwoord in.');
      return;
    }

    const validCurrent = await verifyBankAccountSecretAsync(currentBankAccount, currentPin, 'both');
    if (!validCurrent) {
      const status = recordFailedPinAttempt(currentBankAccount.username);
      setCurrentPin('');
      setPinFeedbackOk(false);
      if (status.lockedUntil > Date.now()) {
        const secs = Math.ceil((status.lockedUntil - Date.now()) / 1000);
        setPinLockSeconds(secs);
        setPinFeedback(`3× fout ingevoerd. Actie geblokkeerd voor ${secs} seconden.`);
      } else {
        setPinFeedback(
          `Huidige pincode/wachtwoord klopt niet. Nog ${status.attemptsLeft} ${status.attemptsLeft === 1 ? 'poging' : 'pogingen'} over.`
        );
      }
      return;
    }

    clearFailedPinAttempts(currentBankAccount.username);
    const res = await changeWerkPayPin(newPin);
    setPinFeedbackOk(res.success);
    setPinFeedback(res.message);
    if (res.success) {
      setCurrentPin('');
      setNewPin('');
    }
    setTimeout(() => setPinFeedback(''), 4000);
  };

  // Filter transactions for current user
  const userTransactions = bankTransactions.filter(tx => {
    if (!currentBankAccount) return false;
    const me = String(currentBankAccount.username || '').toLowerCase();
    return (
      String(tx.from_account || '').toLowerCase() === me ||
      String(tx.to_account || '').toLowerCase() === me
    );
  });

  // Filter orders belonging to this user or placed in this session
  const userOrders = orders.filter(o => isUserOrder(o));

  const showSection = (tab: 'card' | 'transfer' | 'history' | 'manage') =>
    !compactMobile || mobileTab === tab;

  return (
    <div className={`flex-1 min-h-0 flex flex-col overflow-y-auto custom-scroll bg-slate-950 ${compactMobile ? 'pb-16' : 'p-4 sm:p-6 space-y-6'}`}>
      
      {/* Top Banner */}
      {compactMobile ? (
        <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-3.5 py-3 shrink-0">
          <div className="max-w-md w-full mx-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center justify-center shrink-0"
                  title="Terug"
                  aria-label="Terug"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 text-slate-950 flex items-center justify-center shrink-0 shadow-lg shadow-cyan-500/20">
                <Wallet className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm font-black text-white truncate">WerkPay Bank</h1>
                <p className="text-[11px] text-slate-400 truncate">
                  {currentBankAccount
                    ? `${currentBankAccount.account_holder} · ${
                        securityPrefs.privacyMode
                          ? '€ ••••'
                          : currentBankAccount.is_admin
                          ? '€ ∞'
                          : euro(currentBankAccount.balance)
                      }`
                    : 'Pas, saldo & overboeken'}
                </p>
              </div>
            </div>

            {currentBankAccount && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => updateSecurityPrefs({ privacyMode: !securityPrefs.privacyMode })}
                  className={`min-h-[40px] min-w-[40px] rounded-xl border flex items-center justify-center shrink-0 transition ${
                    securityPrefs.privacyMode
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                  }`}
                  title={securityPrefs.privacyMode ? 'Saldo & pasnummer tonen' : 'Saldo & pasnummer verbergen'}
                  aria-label={securityPrefs.privacyMode ? 'Saldo & pasnummer tonen' : 'Saldo & pasnummer verbergen'}
                >
                  {securityPrefs.privacyMode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={logoutWerkPay}
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 flex items-center justify-center shrink-0"
                  title="Uitloggen bij WerkPay"
                  aria-label="Uitloggen bij WerkPay"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {currentBankAccount && (
            <div className="max-w-md w-full mx-auto grid grid-cols-4 gap-1 p-1 mt-3 bg-slate-950 rounded-2xl border border-slate-800">
              {([
                { id: 'card', label: 'Pas', icon: CreditCard },
                { id: 'transfer', label: 'Sturen', icon: Send },
                { id: 'history', label: 'Historie', icon: Clock },
                { id: 'manage', label: 'Beheer', icon: Key }
              ] as const).map(tab => {
                const Icon = tab.icon;
                const active = mobileTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMobileTab(tab.id)}
                    className={`min-h-[40px] px-1.5 py-1.5 rounded-xl text-[11px] font-black flex items-center justify-center gap-1 transition whitespace-nowrap ${
                      active ? 'bg-cyan-500 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </header>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <CreditCard className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-black text-white flex items-center gap-2">
                <span>WerkPay Digitale Bankpas &amp; Saldo</span>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-mono font-bold">
                  WerkPay Bank
                </span>
              </h1>
              <p className="text-xs text-slate-400">
                Betaal bij Werkdonalds, waardeer saldo op en beheer je pasnummer &amp; pincode.
              </p>
            </div>
          </div>

          {currentBankAccount && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => updateSecurityPrefs({ privacyMode: !securityPrefs.privacyMode })}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  securityPrefs.privacyMode
                    ? 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border-cyan-400/40'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                }`}
                title={securityPrefs.privacyMode ? 'Saldo & pasnummer tonen' : 'Saldo & pasnummer verbergen'}
              >
                {securityPrefs.privacyMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{securityPrefs.privacyMode ? 'Verborgen' : 'Privacy'}</span>
              </button>
              <button
                onClick={logoutWerkPay}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Uitloggen</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* If Not Logged In */}
      {!currentBankAccount ? (
        <div className={`max-w-xl w-full mx-auto space-y-3 ${compactMobile ? 'my-4 px-3.5' : 'my-auto'}`}>
        {pendingPayRequest && (
          <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/15 via-slate-900 to-slate-900 border-2 border-amber-400/50 flex items-center justify-between gap-3 shadow-xl">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center text-2xl shrink-0">
                {pendingPayRequest.merchantEmoji}
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                  Betaalverzoek {pendingPayRequest.orderNo ? `· Bon #${pendingPayRequest.orderNo}` : ''}
                </div>
                <div className="font-black text-white text-sm truncate">
                  {pendingPayRequest.merchantLabel}
                </div>
                <div className="text-[11px] text-slate-400">
                  Log in om direct te betalen
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-xl font-black text-emerald-400 tabular-nums">
                {euro(pendingPayRequest.amount)}
              </div>
            </div>
          </div>
        )}
        <div className="p-5 sm:p-6 bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl space-y-5">
          {authTab === 'login' ? (
            <>
              <div className="text-center space-y-1">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/20 text-cyan-400 mx-auto flex items-center justify-center mb-2">
                  <CreditCard className="w-6 h-6" />
                </div>
                <h2 className="text-lg font-black text-white">Inloggen bij WerkPay</h2>
                <p className="text-xs text-slate-400">
                  Bekijk je pas, saldo en bestellingen.
                </p>
              </div>

              <form onSubmit={handleLogin} className="space-y-3 text-xs">
                <div>
                  <label className="text-slate-400 font-bold block mb-1">Gebruikersnaam</label>
                  <input
                    type="text"
                    required
                    value={loginUser}
                    onChange={e => setLoginUser(e.target.value)}
                    placeholder="Gebruikersnaam..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono text-sm focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <div>
                  <label className="text-slate-400 font-bold block mb-1">
                    Wachtwoord / PIN
                  </label>
                  <input
                    type="password"
                    required
                    value={loginSecret}
                    onChange={e => setLoginSecret(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white text-sm focus:outline-none focus:border-cyan-400"
                  />
                </div>

                {loginError && (
                  <p className="text-rose-400 text-xs font-bold bg-rose-500/10 p-2.5 rounded-xl border border-rose-500/20">
                    {loginError}
                  </p>
                )}

                <button
                  type="submit"
                  className="w-full py-3 rounded-xl font-black text-sm bg-cyan-500 hover:bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-500/20 transition"
                >
                  Inloggen
                </button>
              </form>

              <div className="flex items-center gap-2.5">
                <div className="flex-1 h-px bg-slate-800" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">of met NFC</span>
                <div className="flex-1 h-px bg-slate-800" />
              </div>

              <PicoCardLoginPanel mode="werkpay" compact inlineStrip />

              <div className="pt-2 border-t border-slate-800/80 text-center">
                <button
                  type="button"
                  onClick={() => setAuthTab('request')}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-300 underline underline-offset-2 transition"
                >
                  Nog geen WerkPay account? Aanvragen of status bekijken
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center justify-start">
                <button
                  type="button"
                  onClick={() => setAuthTab('login')}
                  className="text-[11px] font-bold text-slate-400 hover:text-white transition"
                >
                  ← Terug naar inloggen
                </button>
              </div>
              <div className="text-center space-y-1">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 mx-auto flex items-center justify-center mb-2">
                  <UserPlus className="w-6 h-6" />
                </div>
                <h2 className="text-lg font-black text-white">WerkPay Account Aanvragen</h2>
                <p className="text-xs text-slate-400">
                  Dien je gewenste gebruikersnaam en vraag/toelichting in. Een beheerder beoordeelt je aanvraag.
                </p>
              </div>

              <form onSubmit={handleSubmitAccountRequest} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-slate-400 font-bold">Gewenste gebruikersnaam</label>
                      {normalizedReqUsername.length >= 3 && (
                        <span className={`text-[10px] font-black ${
                          usernameTaken || usernamePending ? 'text-rose-400' : 'text-emerald-400'
                        }`}>
                          {usernameTaken ? 'Bezet' : usernamePending ? 'Aangevraagd' : 'Beschikbaar ✓'}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      required
                      value={reqUsername}
                      onChange={e => setReqUsername(e.target.value)}
                      placeholder="bv. jan_kassa"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono focus:outline-none focus:border-amber-400"
                    />
                  </div>

                  <div>
                    <label className="text-slate-400 font-bold block mb-1">Volledige naam</label>
                    <input
                      type="text"
                      required
                      value={reqHolder}
                      onChange={e => setReqHolder(e.target.value)}
                      placeholder="bv. Jan de Vries"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-slate-400 font-bold block mb-1">
                    Vraag / Toelichting aan beheerder
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={reqQuestion}
                    onChange={e => setReqQuestion(e.target.value)}
                    placeholder="Waarvoor wil je dit WerkPay account gebruiken, of stel je vraag aan de beheerder..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-slate-400 font-bold block mb-1">Gewenst wachtwoord</label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      value={reqPassword}
                      onChange={e => setReqPassword(e.target.value)}
                      placeholder="Min. 4 tekens"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 font-bold block mb-1">Gewenste pincode (4–6 cijfers)</label>
                    <input
                      type="password"
                      required
                      maxLength={6}
                      pattern="\d{4,6}"
                      value={reqPin}
                      onChange={e => setReqPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="bv. 1234"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono focus:outline-none focus:border-amber-400"
                    />
                  </div>
                </div>

                {reqFeedback && (
                  <div className={`p-3 rounded-xl border text-xs font-bold ${
                    reqFeedback.success
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                  }`}>
                    {reqFeedback.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={reqSubmitting || usernameTaken || usernamePending}
                  className="w-full py-3 rounded-xl font-black text-sm bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 shadow-lg transition"
                >
                  {reqSubmitting ? 'Aanvraag versturen...' : 'WerkPay Account Aanvragen'}
                </button>
              </form>

              {/* Status Bekijken */}
              <div className="pt-4 border-t border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-cyan-300">
                    Status van jouw aanvraag bekijken
                  </span>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={statusLookupUsername}
                    onChange={e => setStatusLookupUsername(e.target.value)}
                    placeholder="Zoek op jouw @gebruikersnaam om status/reden te zien..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                  />
                </div>

                {visibleStatusRequests.length === 0 ? (
                  <p className="text-[11px] text-slate-500 text-center py-2">
                    Geen aanvragen gevonden. Vul je gebruikersnaam hierboven in om de status op te zoeken.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1 custom-scroll">
                    {visibleStatusRequests.map(req => (
                      <div
                        key={req.id}
                        className={`p-3 rounded-2xl border text-xs space-y-1.5 ${
                          req.status === 'approved'
                            ? 'bg-emerald-950/30 border-emerald-500/50'
                            : req.status === 'rejected'
                            ? 'bg-rose-950/30 border-rose-500/50'
                            : 'bg-slate-950 border-amber-500/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-mono font-black text-white">@{req.desired_username}</span>
                            <span className="text-slate-400 ml-2">({req.account_holder})</span>
                          </div>
                          {req.status === 'pending' && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-black">
                              In behandeling
                            </span>
                          )}
                          {req.status === 'approved' && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-black flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Goedgekeurd
                            </span>
                          )}
                          {req.status === 'rejected' && (
                            <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-black flex items-center gap-1">
                              <XCircle className="w-3 h-3" /> Afgewezen
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] text-slate-300">
                          <span className="text-slate-500">Jouw vraag/reden:</span> {req.question_note}
                        </p>

                        {req.status === 'rejected' && req.rejection_reason && (
                          <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200">
                            <span className="text-[10px] font-black uppercase tracking-wider text-rose-400 block">
                              Reden van afwijzing {req.reviewed_by ? `door ${req.reviewed_by}` : ''}:
                            </span>
                            <p className="font-bold mt-0.5">{req.rejection_reason}</p>
                          </div>
                        )}

                        {req.status === 'approved' && (
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[11px] text-emerald-300 font-bold">
                              Account is aangemaakt{typeof req.initial_balance === 'number' ? ` met ${euro(req.initial_balance)} saldo` : ''}!
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setLoginUser(req.desired_username);
                                setAuthTab('login');
                              }}
                              className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px]"
                            >
                              Nu Inloggen
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        </div>
      ) : (
        /* Logged In Wallet View */
        <div className="space-y-4">
          {pendingPayRequest && (
            <div className={`${compactMobile ? 'max-w-md mx-auto mt-3 px-3.5' : ''}`}>
              <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-amber-500/20 via-slate-900 to-emerald-950/40 border-2 border-amber-400/60 shadow-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-400/50 flex items-center justify-center text-2xl shrink-0">
                    {pendingPayRequest.merchantEmoji}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                      Openstaand Betaalverzoek {pendingPayRequest.orderNo ? `· Bon #${pendingPayRequest.orderNo}` : ''}
                    </div>
                    <div className="text-base sm:text-lg font-black text-white truncate">
                      {pendingPayRequest.merchantLabel}
                    </div>
                    <div className="text-xs text-slate-300 truncate">
                      {pendingPayRequest.note}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <div className="text-left sm:text-right">
                    <div className="text-[10px] uppercase font-bold text-slate-400">Bedrag</div>
                    <div className="text-2xl font-black text-emerald-400 tabular-nums leading-none">
                      {euro(pendingPayRequest.amount)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={payingRequestBusy || Boolean(currentBankAccount.is_frozen) || pinLockSeconds > 0}
                    onClick={handlePayPendingRequest}
                    className="px-4 py-2.5 rounded-2xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-black text-xs sm:text-sm shadow-lg transition shrink-0"
                  >
                    {payingRequestBusy ? 'Bezig...' : 'Nu Betalen'}
                  </button>
                  <button
                    type="button"
                    onClick={clearPendingPayRequest}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                    title="Betaalverzoek sluiten"
                  >
                    <XCircle className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        <div className={compactMobile ? 'max-w-md w-full mx-auto p-3.5 space-y-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-6'}>
          
          {/* LEFT 5 COLS: Digital Bank Card & Transactions */}
          <div className={compactMobile ? 'space-y-4' : 'lg:col-span-6 space-y-6'}>
            
            {/* The Holographic Bank Card */}
            {showSection('card') && (
            <div className="space-y-3">
            <div
              onClick={handleCopyUid}
              className={`relative rounded-3xl ${compactMobile ? 'p-5' : 'p-6'} shadow-2xl cursor-pointer transition-all hover:scale-[1.01] overflow-hidden select-none border ${
                currentBankAccount.is_frozen
                  ? 'bg-gradient-to-tr from-slate-950 via-sky-950 to-slate-900 border-sky-400/70 shadow-sky-500/15 opacity-90'
                  : currentBankAccount.is_admin
                  ? 'bg-gradient-to-tr from-slate-950 via-blue-950 to-amber-950/80 border-amber-400/60 shadow-amber-500/10'
                  : 'bg-gradient-to-tr from-slate-950 via-slate-900 to-blue-900/60 border-cyan-500/40 shadow-cyan-500/10'
              }`}
            >
              {currentBankAccount.is_frozen && (
                <div className="mb-3 px-3 py-1.5 rounded-xl bg-sky-500/20 border border-sky-400/50 text-sky-200 text-xs font-black flex items-center gap-2">
                  <Snowflake className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>Pas &amp; rekening tijdelijk gepauzeerd (betalingen geblokkeerd)</span>
                </div>
              )}
              {/* Card Ambient Glow / Watermark */}
              <div className="absolute top-0 right-0 w-64 h-64 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
              {currentBankAccount.is_admin && (
                <div className="absolute -bottom-10 -right-10 w-48 h-48 bg-amber-500/10 rounded-full blur-2xl pointer-events-none" />
              )}

              {/* Top Row: Brand & Mode Badge */}
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-black text-xl tracking-wider text-white">WerkPay</span>
                    <span className="text-[10px] uppercase font-bold tracking-widest px-2 py-0.5 rounded-full bg-white/10 text-cyan-300 border border-white/20">
                      Debit
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400">WerkPay Bank Card</span>
                </div>

                {currentBankAccount.is_admin ? (
                  <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-amber-400 text-slate-950 shadow-md">
                    <Sparkles className="w-3.5 h-3.5 fill-slate-950" />
                    <span>GOD MODE</span>
                  </span>
                ) : (
                  <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-slate-800/80 text-cyan-400 border border-cyan-500/30">
                    Premium Pas
                  </span>
                )}
              </div>

              {/* EMV Chip & NFC */}
              <div className="my-6 flex items-center justify-between">
                <div className="w-12 h-9 rounded-lg bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-500 p-0.5 border border-amber-600/40 shadow-inner flex flex-col justify-around px-2">
                  <div className="h-0.5 bg-amber-800/30 w-full" />
                  <div className="h-0.5 bg-amber-800/30 w-full" />
                </div>
                <span className="text-[11px] font-mono text-cyan-300/80 font-bold tracking-widest">
                  RFID / NFC READY
                </span>
              </div>

              {/* Card Number / UID */}
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xl sm:text-2xl font-bold tracking-[0.2em] text-white">
                    {securityPrefs.privacyMode ? '•••• ••••' : formatCardUid(currentBankAccount.card_uid)}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleCopyUid(); }}
                    className="text-slate-400 hover:text-white p-1 rounded transition"
                    title="Kopieer kaartnummer"
                  >
                    {isCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
                <span className="text-[10px] text-slate-400 block">
                  {isCopied
                    ? 'Gekopieerd naar klembord!'
                    : securityPrefs.privacyMode
                    ? 'Verborgen (privacymodus) — klik om UID te kopiëren'
                    : 'Klik om UID te kopiëren'}
                </span>
              </div>

              {/* Card Bottom: Holder & Live Saldo */}
              <div className="mt-6 pt-4 border-t border-white/10 flex items-end justify-between">
                <div>
                  <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                    Kaarthouder
                  </span>
                  <span className="font-bold text-sm sm:text-base text-white tracking-wide">
                    {currentBankAccount.account_holder || currentBankAccount.username}
                  </span>
                  <span className="text-[11px] text-cyan-400 block font-mono">
                    @{currentBankAccount.username}
                  </span>
                </div>

                <div className="text-right">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
                    Huidig Saldo
                  </span>
                  <div className={`text-2xl sm:text-3xl font-black leading-none ${
                    securityPrefs.privacyMode
                      ? 'text-slate-400'
                      : currentBankAccount.is_admin
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                  }`}>
                    {securityPrefs.privacyMode
                      ? '€ ••••'
                      : currentBankAccount.is_admin
                      ? '€ ∞'
                      : euro(currentBankAccount.balance)}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={freezeBusy}
              onClick={handleToggleFreeze}
              className={`w-full py-2.5 px-4 rounded-2xl border font-black text-xs flex items-center justify-center gap-2 transition ${
                currentBankAccount.is_frozen
                  ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-300'
                  : 'bg-sky-500/10 hover:bg-sky-500/20 border-sky-500/40 text-sky-300'
              }`}
            >
              {currentBankAccount.is_frozen ? (
                <>
                  <Play className="w-4 h-4" />
                  <span>Pas &amp; rekening weer activeren (depauzeren)</span>
                </>
              ) : (
                <>
                  <Snowflake className="w-4 h-4" />
                  <span>Pas &amp; rekening tijdelijk pauzeren (beveiliging)</span>
                </>
              )}
            </button>
            </div>
            )}

            {/* Jouw Bestellingen bij Werkdonalds - Direct Live OrderRadar Toegang */}
            {showSection('card') && (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-3 relative overflow-hidden">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-400 flex items-center justify-center text-lg">
                    🍔
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-black text-sm text-white">Jouw Bestelling bij Werkdonalds</h3>
                      {userOrders.filter(o => o.status !== 'afgehaald' && o.status !== 'archived' && o.status !== 'cancelled' && o.status !== 'geannuleerd').length > 0 && (
                        <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30 animate-pulse">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                          <span>Actief</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Gekoppeld aan @{currentBankAccount.username}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setAppMode('pos');
                    setPosScreen('afhaal');
                  }}
                  className="flex items-center gap-1.5 text-xs font-bold text-slate-400 hover:text-cyan-300 bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-800 transition"
                  title="Ga naar het grote afhaalscherm TV"
                >
                  <Tv className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Afhaal-TV</span>
                </button>
              </div>

              {/* Check active orders for this user */}
              {userOrders.filter(o => o.status !== 'afgehaald' && o.status !== 'archived' && o.status !== 'cancelled' && o.status !== 'geannuleerd').length > 0 ? (
                <div className="space-y-2.5 pt-1">
                  {userOrders
                    .filter(o => o.status !== 'afgehaald' && o.status !== 'archived' && o.status !== 'cancelled' && o.status !== 'geannuleerd')
                    .map(order => {
                      const statusMeta = getStatusMeta(order.status);
                      const isReady = isOrderReady(order.status);
                      const totalQty = order.items.reduce((sum, it) => sum + it.qty, 0);

                      return (
                        <div
                          key={order.no}
                          className={`p-4 rounded-2xl border transition-all ${
                            isReady 
                              ? 'bg-gradient-to-r from-emerald-950/40 via-slate-900 to-emerald-950/30 border-emerald-500/50 ring-2 ring-emerald-500/20' 
                              : 'bg-slate-950 border-amber-500/30'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-base font-black text-white font-mono">
                                Bestelling #{order.no}
                              </span>
                              <span className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold border flex items-center gap-1.5 ${
                                isReady 
                                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 animate-pulse' 
                                  : `${statusMeta.badgeBg} ${statusMeta.badgeText} ${statusMeta.badgeBorder}`
                              }`}>
                                <span>{isReady ? '🔔' : statusMeta.emoji}</span>
                                <span>{isReady ? 'Gereed voor afhaal!' : statusMeta.label}</span>
                              </span>
                            </div>

                            <span className="text-xs text-slate-400">
                              {order.time} • {order.orderType === 'dine_in' ? '🍽️ Opeten' : '🛍️ Meenemen'}
                            </span>
                          </div>

                          <div className="text-xs text-slate-300 line-clamp-1 mb-3">
                            {totalQty} item{totalQty > 1 ? 's' : ''}: {order.items.map(i => `${i.qty}× ${i.name}`).join(', ')}
                          </div>

                          {/* Direct Button to Live OrderRadar Screen! */}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setTrackedOrderNo(order.no)}
                              className={`flex-1 py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 shadow transition active:scale-95 ${
                                isReady 
                                ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 shadow-emerald-500/20 animate-pulse' 
                                : 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 shadow-amber-500/20'
                              }`}
                            >
                              <Eye className="w-4 h-4" />
                              <span>📡 Naar OrderRadar</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setAppMode('pos');
                                setPosScreen('afhaal');
                              }}
                              className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 transition"
                              title="Bekijk op het afhaalscherm"
                            >
                              <Tv className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              ) : userOrders.length > 0 ? (
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-white">Laatste bestelling #{userOrders[0].no}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">
                        {getStatusMeta(userOrders[0].status).label}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {userOrders[0].time} • {euro(userOrders[0].total)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setTrackedOrderNo(userOrders[0].no)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-bold border border-slate-700 transition active:scale-95"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>📡 OrderRadar</span>
                  </button>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 text-center space-y-2">
                  <p className="text-xs text-slate-400">
                    Nog geen bestellingen gevonden voor dit account.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setAppMode('pos');
                      setPosScreen('kassa');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-xs font-bold transition"
                  >
                    <span>Bestellen bij Werkdonalds</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
            )}

            {/* Live Transaction History (Specially highlighting Werkdonalds order debits!) */}
            {showSection('history') && (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-white flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-400" />
                  <span>Transactie- &amp; Bestelhistorie</span>
                </h3>
                <span className="text-xs text-slate-400">
                  {userTransactions.length} transacties
                </span>
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {userTransactions.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-6">
                    Nog geen transacties voor deze rekening.
                  </p>
                ) : (
                  userTransactions.map(tx => {
                    const isCredit = String(tx.to_account || '').toLowerCase() === String(currentBankAccount.username || '').toLowerCase();
                    const isKoekploegOrder = String(tx.to_account || '').includes('Koekploeg') || String(tx.label || '').includes('Koekploeg') || (tx.note && tx.note.includes('Koekploeg'));
                    const isWerkdonaldsOrder = String(tx.to_account || '').includes('Werkdonalds') || String(tx.label || '').includes('Werkdonalds');
                    const isFoodOrder = isKoekploegOrder || isWerkdonaldsOrder;
                    const linkedOrder = orders.find(o => 
                      (tx.order_no && o.no === tx.order_no) || 
                      tx.label.includes(`#${o.no}`)
                    );

                    return (
                      <div
                        key={tx.id}
                        className="p-3 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between text-xs transition hover:border-slate-700"
                      >
                        <div className="flex items-center gap-3">
                          <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-sm ${
                            isKoekploegOrder
                              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                              : isWerkdonaldsOrder
                                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                                : isCredit ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                          }`}>
                            {isKoekploegOrder ? '🧇' : isWerkdonaldsOrder ? '🍔' : isCredit ? <Receipt className="w-4 h-4" /> : <Receipt className="w-4 h-4" />}
                          </div>
                          <div>
                            <div className="font-bold text-white flex items-center gap-1.5">
                              <span>{tx.label}</span>
                              {isKoekploegOrder && (
                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                                  Koekploeg
                                </span>
                              )}
                              {isWerkdonaldsOrder && (
                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-blue-500/20 text-blue-300 font-bold border border-blue-500/30">
                                  Werkdonalds
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {tx.when} {tx.note ? `· ${tx.note}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {linkedOrder && (
                            <button
                              type="button"
                              onClick={() => setTrackedOrderNo(linkedOrder.no)}
                              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-[11px] font-bold transition active:scale-95"
                              title={`Volg bestelling #${linkedOrder.no} live`}
                            >
                              <Radio className="w-3 h-3 text-amber-400" />
                              <span className="hidden sm:inline">OrderRadar</span>
                            </button>
                          )}
                          <div className={`font-black text-sm font-mono ${
                            isCredit ? 'text-emerald-400' : 'text-rose-400'
                          }`}>
                            {isCredit ? '+' : '-'}{euro(tx.amount)}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
            )}
          </div>

          {/* RIGHT 6 COLS: Actions (Opwaarderen, Overmaken, Pincode) */}
          <div className={compactMobile ? 'space-y-4' : 'lg:col-span-6 space-y-6'}>
            
            {/* Opwaarderen Panel */}
            {showSection('manage') && (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
              <h3 className="font-bold text-sm text-white flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-emerald-400" />
                <span>Saldo Opwaarderen</span>
              </h3>

              {currentBankAccount.is_admin ? (
                <form onSubmit={handleDeposit} className="space-y-3 text-xs">
                  <div>
                    <label className="text-slate-400 font-bold block mb-1">Beheerder Test-Opwaardering (Admin)</label>
                    <div className="grid grid-cols-4 gap-2 mb-2">
                      {[5, 10, 20, 50].map(amt => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setDepositAmount(amt.toFixed(2))}
                          className={`py-2 rounded-xl font-bold border transition ${
                            depositAmount === amt.toFixed(2)
                              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                              : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                          }`}
                        >
                          € {amt}
                        </button>
                      ))}
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={depositAmount}
                      onChange={e => setDepositAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-emerald-400 font-bold"
                    />
                  </div>

                  {depositMsg && (
                    <div className={`p-2.5 rounded-xl text-xs font-bold border ${
                      depositMsg.success 
                        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' 
                        : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                    }`}>
                      {depositMsg.text}
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl font-black text-xs bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/10 transition"
                  >
                    Saldo Bijschrijven (Admin)
                  </button>
                </form>
              ) : (
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                  <div className="flex items-center gap-2 text-amber-400 font-bold">
                    <ShieldAlert className="w-4 h-4 text-amber-400" />
                    <span>Opwaarderen uitsluitend via kassa of beheerder</span>
                  </div>
                  <p className="text-slate-400 leading-relaxed">
                    Klanten kunnen niet zelf saldo opwaarderen via dit portaal. Wil je nieuw saldo op je WerkPay kaart zetten? Vraag een medewerker bij de kassa om contant of via PIN saldo bij te schrijven op jouw account.
                  </p>
                </div>
              )}
            </div>
            )}

            {/* Geld Overboeken */}
            {showSection('transfer') && (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
              <h3 className="font-bold text-sm text-white flex items-center gap-2">
                <Send className="w-4 h-4 text-cyan-400" />
                <span>Geld Overboeken</span>
              </h3>

              <form onSubmit={handleTransfer} className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setTransferTarget('werkdonalds');
                      if (!transferNote) setTransferNote('WerkPay betaalverzoek Werkdonalds');
                    }}
                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold transition ${
                      transferTarget.toLowerCase().includes('werkdonalds')
                        ? 'bg-amber-400/20 border-amber-400 text-amber-300'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    🍔 Werkdonalds
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTransferTarget('koekploeg');
                      if (!transferNote) setTransferNote('WerkPay betaalverzoek De Koekploeg');
                    }}
                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold transition ${
                      transferTarget.toLowerCase().includes('koekploeg')
                        ? 'bg-amber-400/20 border-amber-400 text-amber-300'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    🧇 De Koekploeg
                  </button>
                </div>

                <div>
                  <label className="text-slate-400 font-bold block mb-1">
                    Ontvanger (Gebruikersnaam, Kaart-UID of Winkel)
                  </label>
                  <input
                    type="text"
                    required
                    value={transferTarget}
                    onChange={e => setTransferTarget(e.target.value)}
                    placeholder="bijv. werkdonalds, gebruikersnaam of kaart-UID..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-slate-400 font-bold block mb-1">Bedrag (€)</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={transferAmount}
                      onChange={e => setTransferAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white font-bold focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 font-bold block mb-1">Omschrijving (optioneel)</label>
                    <input
                      type="text"
                      value={transferNote}
                      onChange={e => setTransferNote(e.target.value)}
                      placeholder="Omschrijving..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>

                {securityPrefs.dailyLimit > 0 && (
                  <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
                    <span className="flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Daglimiet: {euro(todayOutgoing)} / {euro(securityPrefs.dailyLimit)}</span>
                    </span>
                    {securityPrefs.requirePinOnTransfer && (
                      <span>
                        {securityPrefs.confirmThreshold === 0
                          ? 'Bevestiging: altijd'
                          : `Bevestiging ≥ ${euro(securityPrefs.confirmThreshold)}`}
                      </span>
                    )}
                  </div>
                )}

                {pinLockSeconds > 0 && (
                  <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-bold flex items-center gap-2">
                    <Lock className="w-4 h-4 text-rose-300 shrink-0" />
                    <span>Overboeken tijdelijk geblokkeerd na 3× foute code ({pinLockSeconds}s).</span>
                  </div>
                )}

                {transferFeedback && (
                  <p
                    className={`font-bold text-xs p-2.5 rounded-lg border ${
                      transferFeedbackOk
                        ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                        : 'text-rose-300 bg-rose-500/10 border-rose-500/30'
                    }`}
                  >
                    {transferFeedback}
                  </p>
                )}

                {currentBankAccount.is_frozen && (
                  <div className="p-2.5 rounded-xl bg-sky-500/15 border border-sky-400/40 text-sky-200 text-xs font-bold flex items-center gap-2">
                    <Snowflake className="w-4 h-4 text-sky-300 shrink-0" />
                    <span>Je pas staat op pauze. Depauzeer je rekening om over te boeken.</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={Boolean(currentBankAccount.is_frozen) || pinLockSeconds > 0}
                  className="w-full py-2.5 rounded-xl font-black text-xs bg-cyan-500 hover:bg-cyan-400 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 shadow-lg shadow-cyan-500/10 transition"
                >
                  Overboeken Naar Ontvanger
                </button>
              </form>
            </div>
            )}

            {/* Terugkerende Overschrijvingen */}
            {showSection('transfer') && (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-sm text-white flex items-center gap-2">
                  <Repeat className="w-4 h-4 text-indigo-400" />
                  <span>Terugkerende Overschrijvingen</span>
                </h3>
                <span className="text-[11px] text-slate-400 font-bold">
                  {myRecurringTransfers.length} ingesteld
                </span>
              </div>

              <form onSubmit={handleAddRecurring} className="space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={recTarget}
                    onChange={e => setRecTarget(e.target.value)}
                    placeholder="Ontvanger (@naam of UID)"
                    className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-indigo-400"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={recAmount}
                    onChange={e => setRecAmount(e.target.value)}
                    placeholder="Bedrag (€)"
                    className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-indigo-400"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={recFreq}
                    onChange={e => setRecFreq(e.target.value as 'daily' | 'weekly' | 'monthly')}
                    className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:outline-none focus:border-indigo-400"
                  >
                    <option value="daily">Dagelijks</option>
                    <option value="weekly">Wekelijks</option>
                    <option value="monthly">Maandelijks</option>
                  </select>
                  <input
                    type="text"
                    value={recNote}
                    onChange={e => setRecNote(e.target.value)}
                    placeholder="Omschrijving (optioneel)"
                    className="sm:col-span-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-indigo-400"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 font-black text-xs transition"
                >
                  + Automatische overschrijving toevoegen
                </button>
              </form>

              {myRecurringTransfers.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  {myRecurringTransfers.map(r => (
                    <div
                      key={r.id}
                      className={`p-3 rounded-2xl border flex items-center justify-between gap-2 text-xs ${
                        r.paused
                          ? 'bg-slate-950/60 border-slate-800 text-slate-400'
                          : 'bg-slate-950 border-indigo-500/30 text-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">
                          {euro(r.amount)} → <span className="font-mono text-cyan-300">{r.toTarget}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {r.frequency === 'daily' ? 'Dagelijks' : r.frequency === 'weekly' ? 'Wekelijks' : 'Maandelijks'}
                          {' · '}volgende: {new Date(r.nextRunAt).toLocaleDateString('nl-NL')}
                          {r.note ? ` · ${r.note}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            saveRecurring(
                              recurringTransfers.map(item =>
                                item.id === r.id ? { ...item, paused: !item.paused } : item
                              )
                            );
                          }}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                          title={r.paused ? 'Hervatten' : 'Pauzeren'}
                        >
                          {r.paused ? <Play className="w-3.5 h-3.5 text-emerald-400" /> : <Pause className="w-3.5 h-3.5 text-amber-400" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => saveRecurring(recurringTransfers.filter(item => item.id !== r.id))}
                          className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300"
                          title="Verwijderen"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            )}

            {/* Beveiliging: Pincode Wijzigen */}
            {showSection('manage') && (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
              <h3 className="font-bold text-sm text-white flex items-center gap-2">
                <Key className="w-4 h-4 text-amber-400" />
                <span>Pincode Wijzigen</span>
              </h3>

              <form onSubmit={handleChangePin} className="space-y-2.5 text-xs">
                <input
                  type="password"
                  required
                  disabled={pinLockSeconds > 0}
                  value={currentPin}
                  onChange={e => setCurrentPin(e.target.value)}
                  placeholder="Huidige pincode (of wachtwoord)"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white font-mono focus:outline-none focus:border-amber-400 disabled:opacity-50"
                />
                <div className="flex gap-2">
                  <input
                    type="password"
                    maxLength={6}
                    required
                    disabled={pinLockSeconds > 0}
                    value={newPin}
                    onChange={e => setNewPin(e.target.value)}
                    placeholder="Nieuwe 4-cijferige pincode"
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-white font-mono focus:outline-none focus:border-amber-400 disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={pinLockSeconds > 0}
                    className="px-4 py-2 rounded-xl font-bold bg-slate-800 hover:bg-slate-700 disabled:opacity-45 text-slate-200 border border-slate-700"
                  >
                    Opslaan
                  </button>
                </div>
                {pinFeedback && (
                  <p className={`font-bold text-xs ${pinFeedbackOk ? 'text-emerald-400' : 'text-rose-300'}`}>
                    {pinFeedback}
                  </p>
                )}
              </form>
            </div>
            )}

            {/* Extra Beveiligingsinstellingen */}
            {showSection('manage') && (
              <WerkPaySecurityCard
                account={currentBankAccount}
                prefs={securityPrefs}
                todayOutgoing={todayOutgoing}
                isVisible={showSection('manage')}
                verifySecret={verifyBankAccountSecretAsync}
                onUpdatePrefs={updateSecurityPrefs}
                onLockoutChange={setPinLockSeconds}
              />
            )}

          </div>

        </div>
        </div>
      )}

      {currentBankAccount && pendingTransfer && (
        <WerkPayTransferConfirmModal
          account={currentBankAccount}
          recipientLabel={pendingTransfer.recipientLabel}
          recipientUsername={pendingTransfer.recipientUsername}
          amount={pendingTransfer.amount}
          note={pendingTransfer.note}
          privacyMode={securityPrefs.privacyMode}
          verifySecret={verifyBankAccountSecretAsync}
          onConfirm={async () => {
            const p = pendingTransfer;
            setPendingTransfer(null);
            await executeTransfer(p.target, p.amount, p.note);
          }}
          onCancel={() => {
            setPendingTransfer(null);
            setPinLockSeconds(Math.ceil(getPinLockoutRemainingMs(currentBankAccount.username) / 1000));
          }}
        />
      )}

    </div>
  );
};
