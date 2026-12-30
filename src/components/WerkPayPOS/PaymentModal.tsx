import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { euro, formatCardUid } from '../../services/store';
import { CashApprovalModal } from './CashApprovalModal';
import { DiyTerminalModal } from './DiyTerminalModal';
import { terminalManager } from '../../services/terminalService';
import { AudioFX } from '../../services/audio';
import { guardedPlaySpeech } from '../../services/announcementGuard';
import { showToast } from '../../services/appToast';
import { useBarcodeScanner } from '../../hooks/useBarcodeScanner';
import { TerminalSelector } from './TerminalSelector';
import {
  claimHardwareTerminalPayMode,
  extractTerminalLockOwner,
  getActiveHardwareTerminalId,
  getHardwareTerminalConnectionStatus,
  getHardwareTerminalEffectiveConfig,
  getTerminalTabSessionId,
  HARDWARE_TERMINAL_EVENT,
  HardwareTerminalState,
  isHardwareTerminalBusy,
  probeHardwareTerminal,
  releaseHardwareTerminalIfOwned,
  setHardwareTerminalResult,
  setHardwareTerminalIdle,
  subscribeHardwareTerminal,
  toPicoShortReason,
  unregisterInTabClaimToken,
  fsSubscribeDoc,
} from '../../services/firebase';
import { sessionDocId, sendCustomerPaymentInputToSession, sendQrPaymentReceiptToSession } from '../../services/firestoreSync';
import { CashPaymentRequest, CustomerDisplayPaymentInput, QrPaymentReceipt } from '../../types';
import { 
  LoyaltyCustomer, 
  LoyaltyReward,
  getLoyaltyRewards,
  LOYALTY_REWARDS_EVENT,
  findLoyaltyCustomerByPhoneOrName, 
  registerLoyaltyCustomer, 
  addCoinsToCustomer, 
  redeemRewardForCustomer,
  getLoyaltyCustomerNfcUids
} from '../../services/loyalty';
import { LoyaltyNfcModal } from './LoyaltyNfcModal';
import { 
  CreditCard, 
  Coins, 
  Gift, 
  X, 
  Check, 
  AlertCircle, 
  Sparkles, 
  ShieldCheck, 
  ArrowRight,
  Plus,
  Cpu,
  Lock,
  UserCheck,
  Radio,
  CheckCircle2,
  Clock,
  Loader2,
  Tag,
  Users,
  Star,
  Award,
  Search,
  UserPlus,
  Receipt,
  RotateCcw,
  Barcode
} from 'lucide-react';

interface PaymentModalProps {
  onClose: () => void;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({ onClose }) => {
  const {
    cart,
    appliedDiscount,
    currentBankAccount,
    topUpWerkPay,
    processCheckout,
    currentPosUser,
    canAccess,
    orderNo,
    cashRequests,
    createCashRequest,
    rejectCashRequest,
    coupons,
    giftCards,
    applyCouponCode,
    removeCoupon,
    posUsers,
    managerOverride,
    authorizeCashStaffUser,
    verifyMasterPin,
    verifyPosUserSecretAsync,
    isCashStaffAvailable,
    deviceId,
    setActiveCustomerPayment
  } = useApp();

  const [paymentMethod, setPaymentMethod] = useState<'workpay' | 'cash' | 'giftcard'>('workpay');
  const [orderType, setOrderType] = useState<'dine_in' | 'takeaway' | 'delivery'>('dine_in');
  const [identifier, setIdentifier] = useState<string>('');
  const [deliveryName, setDeliveryName] = useState<string>('');
  const [deliveryStreet, setDeliveryStreet] = useState<string>('');
  const [deliveryHouseNumber, setDeliveryHouseNumber] = useState<string>('');
  const [deliveryPostalCode, setDeliveryPostalCode] = useState<string>('');
  const [deliveryCity, setDeliveryCity] = useState<string>('');
  const [deliveryPhone, setDeliveryPhone] = useState<string>('');
  const [deliveryNote, setDeliveryNote] = useState<string>('');
  const [tempCouponCode, setTempCouponCode] = useState<string>('');
  const [identifierError, setIdentifierError] = useState<boolean>(false);

  const buildDeliveryInfo = () => ({
    name: deliveryName.trim(),
    street: deliveryStreet.trim(),
    houseNumber: deliveryHouseNumber.trim() || undefined,
    postalCode: deliveryPostalCode.trim() || undefined,
    city: deliveryCity.trim() || undefined,
    phone: deliveryPhone.trim() || undefined,
    note: deliveryNote.trim() || undefined,
  });

  const buildEffectiveIdentifier = () => {
    if (orderType === 'delivery') {
      const addr = `${deliveryStreet.trim()} ${deliveryHouseNumber.trim()}`.trim();
      const loc = [addr, deliveryCity.trim()].filter(Boolean).join(', ');
      const nm = deliveryName.trim();
      if (nm && loc) return `${nm} • ${loc}`;
      return nm || loc || identifier.trim();
    }
    return identifier.trim();
  };

  const [isCouponsUnlocked, setIsCouponsUnlocked] = useState<boolean>(false);
  const [showStaffCouponUnlock, setShowStaffCouponUnlock] = useState<boolean>(false);
  const [couponUnlockPin, setCouponUnlockPin] = useState<string>('');
  const [couponUnlockError, setCouponUnlockError] = useState<string>('');

  const isStaff = Boolean(
    currentPosUser &&
    currentPosUser.username !== 'bestel_kassa' &&
    (canAccess('pos') || canAccess('coupons_giftcards'))
  );

  // WerkPay Mode: 'quick' | 'card' | 'login' | 'terminal'
  const [werkpayMode, setWerkpayMode] = useState<'quick' | 'card' | 'login' | 'terminal'>(
    currentBankAccount ? 'quick' : 'card'
  );
  const [wpUsername, setWpUsername] = useState<string>('');
  const [wpPassword, setWpPassword] = useState<string>('');
  const [wpCardUid, setWpCardUid] = useState<string>('');
  const [wpPin, setWpPin] = useState<string>('');

  // Gift Card Mode
  const [giftCardCode, setGiftCardCode] = useState<string>('');

  useBarcodeScanner({
    enabled: true,
    onScan: (rawScanned) => {
      const clean = rawScanned.trim().toUpperCase();
      if (!clean) return;
      const matchedGift = giftCards.find((g) => g.code.toUpperCase() === clean);
      if (matchedGift) {
        setPaymentMethod('giftcard');
        setGiftCardCode(matchedGift.code);
        setErrorMessage('');
        try { AudioFX.beep(); } catch {}
        showToast(
          `🎁 Cadeaubon ${matchedGift.code} gescand (Saldo: ${euro(matchedGift.current_balance)})`,
          matchedGift.is_active ? 'success' : 'warning'
        );
        return;
      }

      const couponRes = applyCouponCode(clean);
      if (couponRes.success) {
        setErrorMessage('');
        try { AudioFX.beep(); } catch {}
        showToast(`🏷️ Code ${clean} toegepast!`, 'success');
        return;
      }

      if (paymentMethod === 'giftcard' || clean.startsWith('GC-') || clean.startsWith('WD') || clean.startsWith('PRV')) {
        setPaymentMethod('giftcard');
        setGiftCardCode(clean);
        showToast(`Code "${clean}" ingevuld bij Cadeaubon.`, 'info');
      } else {
        setTempCouponCode(clean);
        setErrorMessage(couponRes.message);
      }
    },
  });

  // Cash Mode & Approval
  const [cashReceived, setCashReceived] = useState<string>('');
  const [showCashApprovalModal, setShowCashApprovalModal] = useState<boolean>(false);
  const [cashApprovalData, setCashApprovalData] = useState<{ received: number; change: number; acceptedBy: string; approvalPin?: string } | null>(null);
  const [waitingCashRequest, setWaitingCashRequest] = useState<CashPaymentRequest | null>(null);
  const cashCheckoutInFlightRef = useRef<boolean>(false);
  const spokenNoCashStaffReqIdRef = useRef<string>('');

  // DIY Terminal Modal
  const [selectedTerminalId, setSelectedTerminalId] = useState<string>(() => getActiveHardwareTerminalId());
  const selectedTerminalIdRef = useRef<string>(selectedTerminalId);
  selectedTerminalIdRef.current = selectedTerminalId;
  const [showDiyTerminalModal, setShowDiyTerminalModal] = useState<boolean>(false);
  const [terminalConnected, setTerminalConnected] = useState<boolean>(terminalManager.getIsConnected());
  const [terminalWaitingCard, setTerminalWaitingCard] = useState<boolean>(false);
  const [terminalCloudWaiting, setTerminalCloudWaiting] = useState<boolean>(false);
  const [terminalLiveState, setTerminalLiveState] = useState<HardwareTerminalState | null>(null);
  const [terminalProbing, setTerminalProbing] = useState<boolean>(false);
  const [terminalNotFoundMsg, setTerminalNotFoundMsg] = useState<string>('');
  const [, setBusyHoldTick] = useState<number>(0);
  const handledCloudSubmitRef = useRef<string>('');
  const activeClaimTokenRef = useRef<string>('');

  // Feedback & Loading
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  // Split Bill State
  const [isSplitMode, setIsSplitMode] = useState<boolean>(false);
  const [splitPersonsCount, setSplitPersonsCount] = useState<number>(2);
  const [splitPayments, setSplitPayments] = useState<Array<{ id: number; amount: number; method: 'cash' | 'card' | 'workpay'; paid: boolean }>>([
    { id: 1, amount: 0, method: 'card', paid: false },
    { id: 2, amount: 0, method: 'card', paid: false }
  ]);

  // Loyalty Program State
  const [loyaltyQuery, setLoyaltyQuery] = useState<string>('');
  const [activeLoyaltyCustomer, setActiveLoyaltyCustomer] = useState<LoyaltyCustomer | null>(null);
  const [loyaltyRewards, setLoyaltyRewards] = useState<LoyaltyReward[]>(() => getLoyaltyRewards());
  useEffect(() => {
    const refresh = () => setLoyaltyRewards(getLoyaltyRewards());
    window.addEventListener(LOYALTY_REWARDS_EVENT, refresh);
    return () => window.removeEventListener(LOYALTY_REWARDS_EVENT, refresh);
  }, []);
  const [showLoyaltyRewardsModal, setShowLoyaltyRewardsModal] = useState<boolean>(false);
  const [loyaltyFeedback, setLoyaltyFeedback] = useState<string>('');
  const [showCreateLoyaltyModal, setShowCreateLoyaltyModal] = useState<boolean>(false);
  const [newCustNameInput, setNewCustNameInput] = useState<string>('');
  const [newCustPhoneInput, setNewCustPhoneInput] = useState<string>('');
  const [newCustUidInput, setNewCustUidInput] = useState<string>('');
  const [loyaltyNfcMode, setLoyaltyNfcMode] = useState<'scan' | 'link' | null>(null);

  // Totals
  const rawSubtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  let discountAmount = 0;
  if (appliedDiscount.type === 'percent') {
    discountAmount = rawSubtotal * (appliedDiscount.val / 100);
  } else if (appliedDiscount.type === 'fixed' || appliedDiscount.type === 'threshold') {
    discountAmount = Math.min(rawSubtotal, appliedDiscount.val);
  }
  const finalTotal = Math.max(0, rawSubtotal - discountAmount);

  const lastHandledCustomerInputIdRef = useRef<string>('');
  const lastHandledQrReceiptIdRef = useRef<string>('');
  const [filledByCustomerScreen, setFilledByCustomerScreen] = useState<boolean>(false);
  const [qrPaymentReceipt, setQrPaymentReceipt] = useState<QrPaymentReceipt | null>(null);

  // Sync live payment state (plus WerkLoyalty ONLY when cashier selected a customer!) to paired Kassa Klanten Scherm
  useEffect(() => {
    let loyaltySummary: {
      name: string;
      tier: string;
      coins: number;
      availableRewards: Array<{ id: string; title: string; emoji: string; coinsCost: number }>;
      nextReward?: { title: string; emoji: string; coinsCost: number; missing: number } | null;
    } | null = null;

    if (activeLoyaltyCustomer) {
      const sorted = [...loyaltyRewards].sort((a, b) => a.coinsCost - b.coinsCost);
      const coins = Number(activeLoyaltyCustomer.coins || 0);
      const available = sorted
        .filter((r) => coins >= r.coinsCost)
        .map((r) => ({ id: r.id, title: r.title, emoji: r.emoji, coinsCost: r.coinsCost }));
      const next = sorted.find((r) => coins < r.coinsCost);
      loyaltySummary = {
        name: activeLoyaltyCustomer.name,
        tier: activeLoyaltyCustomer.tier,
        coins,
        availableRewards: available,
        nextReward: next
          ? {
              title: next.title,
              emoji: next.emoji,
              coinsCost: next.coinsCost,
              missing: Math.max(0, next.coinsCost - coins)
            }
          : null
      };
    }

    setActiveCustomerPayment({
      active: true,
      orderNo,
      subtotal: rawSubtotal,
      discount: discountAmount,
      total: finalTotal,
      orderType,
      identifier: buildEffectiveIdentifier(),
      paymentMethod,
      werkpayMode,
      wpUsername: wpUsername.trim() || undefined,
      giftCardCode: giftCardCode.trim() || undefined,
      isProcessing,
      loyalty: loyaltySummary,
      ts: Date.now()
    });
  }, [
    setActiveCustomerPayment,
    orderNo,
    rawSubtotal,
    discountAmount,
    finalTotal,
    orderType,
    identifier,
    deliveryName,
    deliveryStreet,
    deliveryHouseNumber,
    deliveryCity,
    paymentMethod,
    werkpayMode,
    wpUsername,
    giftCardCode,
    isProcessing,
    activeLoyaltyCustomer,
    loyaltyRewards
  ]);

  useEffect(() => {
    return () => setActiveCustomerPayment(null);
  }, [setActiveCustomerPayment]);

  // Listen for touchscreen payment details filled in by the customer on the paired customer display
  useEffect(() => {
    const applyCustomerInput = (input: CustomerDisplayPaymentInput | null | undefined, fromCloud: boolean) => {
      if (!input || !input.id || input.id === lastHandledCustomerInputIdRef.current) return;
      lastHandledCustomerInputIdRef.current = input.id;
      if (input.orderType) setOrderType(input.orderType);
      if (typeof input.identifier === 'string') {
        setIdentifier(input.identifier);
        setIdentifierError(false);
      }
      if (input.paymentMethod) setPaymentMethod(input.paymentMethod);
      if (input.werkpayMode) setWerkpayMode(input.werkpayMode);
      if (typeof input.wpUsername === 'string') setWpUsername(input.wpUsername);
      if (typeof input.wpPassword === 'string' && input.wpPassword.length > 0) setWpPassword(input.wpPassword);
      if (typeof input.wpCardUid === 'string') setWpCardUid(input.wpCardUid);
      if (typeof input.wpPin === 'string' && input.wpPin.length > 0) setWpPin(input.wpPin);
      if (typeof input.giftCardCode === 'string') setGiftCardCode(input.giftCardCode);
      setFilledByCustomerScreen(true);
      showToast('Gegevens ontvangen van klantenscherm!', 'info');
      if (fromCloud && deviceId) {
        // Immediately wipe transient payment input (incl. any password/PIN) from Firestore
        sendCustomerPaymentInputToSession(deviceId, null).catch(() => {});
      }
    };

    const applyQrReceipt = (receipt: QrPaymentReceipt | null | undefined, fromCloud: boolean) => {
      if (!receipt || !receipt.id || receipt.id === lastHandledQrReceiptIdRef.current) return;
      if (Date.now() - Number(receipt.ts || 0) > 600000) return;
      lastHandledQrReceiptIdRef.current = receipt.id;
      setQrPaymentReceipt(receipt);
      setPaymentMethod('workpay');
      setErrorMessage('');
      try { AudioFX.success(); } catch {}
      showToast(`WerkPay betaling ontvangen van @${receipt.fromUsername} (${euro(receipt.amount)})!`, 'success');
      if (fromCloud && deviceId) {
        sendQrPaymentReceiptToSession(deviceId, null).catch(() => {});
      }
    };

    let ch: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        ch = new BroadcastChannel('wd_customer_display_sync');
        ch.onmessage = (ev) => {
          const data = ev.data;
          if (data?.type === 'CUSTOMER_PAYMENT_INPUT' && data?.input) {
            if (!data.targetTerminalId || data.targetTerminalId === deviceId) {
              applyCustomerInput(data.input as CustomerDisplayPaymentInput, false);
            }
          } else if (data?.type === 'QR_PAYMENT_RECEIPT' && data?.receipt) {
            if (!data.targetTerminalId || data.targetTerminalId === deviceId) {
              applyQrReceipt(data.receipt as QrPaymentReceipt, false);
            }
          }
        };
      }
    } catch {}

    let active = true;
    let unsub: (() => void) | null = null;
    if (deviceId) {
      unsub = fsSubscribeDoc<Record<string, any>>(
        'pos_sessions',
        sessionDocId(deviceId),
        (docData) => {
          if (!active || !docData) return;
          const incomingInput = docData?.live_summary?.customer_payment_input as CustomerDisplayPaymentInput | undefined;
          if (incomingInput) applyCustomerInput(incomingInput, true);
          const incomingReceipt = docData?.live_summary?.qr_payment_receipt as QrPaymentReceipt | undefined;
          if (incomingReceipt) applyQrReceipt(incomingReceipt, true);
        },
        () => {}
      );
    }

    return () => {
      active = false;
      if (ch) ch.close();
      if (unsub) {
        try { unsub(); } catch {}
      }
    };
  }, [deviceId]);

  // Split calculations
  useEffect(() => {
    if (isSplitMode && finalTotal > 0) {
      const perPerson = Math.round((finalTotal / splitPersonsCount) * 100) / 100;
      const newSplits = Array.from({ length: splitPersonsCount }, (_, i) => ({
        id: i + 1,
        amount: i === splitPersonsCount - 1
          ? Math.max(0, Math.round((finalTotal - (perPerson * (splitPersonsCount - 1))) * 100) / 100)
          : perPerson,
        method: 'card' as const,
        paid: false
      }));
      setSplitPayments(newSplits);
    }
  }, [isSplitMode, splitPersonsCount, finalTotal]);

  // Cash change
  const parsedCashInput = parseFloat(cashReceived.replace(',', '.'));
  const receivedNum = Number.isFinite(parsedCashInput)
    ? parsedCashInput
    : (cashApprovalData ? cashApprovalData.received : 0);
  const changeAmount = Math.max(0, Math.round((receivedNum - finalTotal) * 100) / 100);

  // Strict cashier role check
  const isAuthorizedCashier = Boolean(
    managerOverride || authorizeCashStaffUser(currentPosUser)
  );

  // Active user check for WerkPay quick mode
  const activeBal = currentBankAccount ? (currentBankAccount.is_admin ? 999999 : currentBankAccount.balance) : 0;
  const hasEnoughQuickBalance = activeBal >= finalTotal;

  const executeTerminalCheckout = async (uid: string, pin: string) => {
    const prevToken = activeClaimTokenRef.current;
    activeClaimTokenRef.current = '';
    if (prevToken) {
      unregisterInTabClaimToken(prevToken);
    }
    setTerminalCloudWaiting(false);
    setTerminalWaitingCard(false);
    setIsProcessing(true);
    setErrorMessage('');
    try {
      const targetIdentifier = identifier.trim() || (orderType === 'dine_in' ? 'Terminal Tafel' : 'Terminal Klant');
      const meta = { mode: 'terminal', cardUid: uid, pin };
      const res = await processCheckout('workpay', orderType, targetIdentifier, meta);
      const currentTerm = selectedTerminalIdRef.current;
      if (res.success) {
        try { await setHardwareTerminalResult('APPROVED', 'Eet smakelijk!', currentTerm); } catch {}
        if (terminalManager.getIsConnected()) {
          await terminalManager.notifyApproved('Eet smakelijk!').catch(() => {});
        }
        onClose();
      } else {
        const shortReason = toPicoShortReason(res.message);
        try { await setHardwareTerminalResult('DECLINED', shortReason, currentTerm); } catch {}
        if (terminalManager.getIsConnected()) {
          await terminalManager.notifyDeclined(shortReason).catch(() => {});
        }
        setErrorMessage(res.message);
      }
    } catch (e: any) {
      const currentTerm = selectedTerminalIdRef.current;
      try { await setHardwareTerminalResult('DECLINED', 'Systeemfout', currentTerm); } catch {}
      if (terminalManager.getIsConnected()) {
        await terminalManager.notifyDeclined('Systeemfout').catch(() => {});
      }
      setErrorMessage(e?.message || 'Terminal betaling mislukt.');
    } finally {
      setIsProcessing(false);
    }
  };

  const executeTerminalCheckoutRef = useRef(executeTerminalCheckout);
  executeTerminalCheckoutRef.current = executeTerminalCheckout;

  // Listen to DIY Pinapparaat callbacks (USB Web Serial + Firebase Cloud Relay)
  useEffect(() => {
    return terminalManager.subscribe({
      onStatusChange: (status) => {
        setTerminalConnected(terminalManager.getIsConnected());
        setTerminalWaitingCard(status === 'waiting_card');
      },
      onPaymentData: async (data) => {
        setWpCardUid(data.uid);
        setWpPin(data.pin);
        await executeTerminalCheckoutRef.current(data.uid, data.pin);
      }
    });
  }, []);

  const terminalCloudWaitingRef = useRef<boolean>(false);
  terminalCloudWaitingRef.current = terminalCloudWaiting;

  const handleCancelTerminalPayment = async (notifyIdle = true) => {
    const token = activeClaimTokenRef.current;
    activeClaimTokenRef.current = '';
    setTerminalCloudWaiting(false);
    setTerminalWaitingCard(false);
    if (terminalManager.getIsConnected()) {
      terminalManager.cancel().catch(() => {});
    }
    if (notifyIdle && token) {
      releaseHardwareTerminalIfOwned(token, selectedTerminalIdRef.current).catch(() => {});
    }
  };

  useEffect(() => {
    const syncTerm = () => {
      if (!terminalCloudWaitingRef.current) {
        setSelectedTerminalId(getActiveHardwareTerminalId());
      }
    };
    window.addEventListener(HARDWARE_TERMINAL_EVENT, syncTerm);
    return () => window.removeEventListener(HARDWARE_TERMINAL_EVENT, syncTerm);
  }, []);

  const runTerminalProbe = async (id: string = selectedTerminalIdRef.current) => {
    if (!id) {
      setTerminalNotFoundMsg('');
      setTerminalProbing(false);
      return;
    }
    setTerminalProbing(true);
    setTerminalNotFoundMsg('');
    const res = await probeHardwareTerminal(id, activeClaimTokenRef.current || undefined);
    if (selectedTerminalIdRef.current !== id) return;
    setTerminalProbing(false);
    if (!res.reachable) {
      setTerminalNotFoundMsg(res.errorMessage || 'Kan Firebase Cloud niet bereiken.');
      return;
    }
    if (!res.exists) {
      setTerminalLiveState(null);
      setTerminalNotFoundMsg(res.errorMessage || `Pinapparaat "${id}" niet gevonden in Firebase Cloud.`);
      return;
    }
    setTerminalLiveState(res.state);
    setTerminalNotFoundMsg('');
  };

  const [terminalNowTickMs, setTerminalNowTickMs] = useState<number>(() => Date.now());

  // Monitor live terminal busy state & server existence when viewing DIY Pinapparaat tab
  useEffect(() => {
    if (paymentMethod !== 'workpay' || werkpayMode !== 'terminal') return;
    setTerminalNowTickMs(Date.now());
    const tickTimer = window.setInterval(() => setTerminalNowTickMs(Date.now()), 5000);
    if (selectedTerminalId) {
      runTerminalProbe(selectedTerminalId);
    } else {
      setTerminalNotFoundMsg('');
      setTerminalLiveState(null);
    }
    const unsub = subscribeHardwareTerminal(
      (state) => {
        setTerminalLiveState(state);
        setTerminalNowTickMs(Date.now());
        if (state) {
          setTerminalNotFoundMsg('');
        }
      },
      () => {},
      selectedTerminalId
    );
    return () => {
      window.clearInterval(tickTimer);
      unsub();
    };
  }, [paymentMethod, werkpayMode, selectedTerminalId]);

  useEffect(() => {
    if (
      terminalLiveState?.status === 'APPROVED' ||
      terminalLiveState?.status === 'DECLINED' ||
      terminalLiveState?.status === 'CHECK_RESULT'
    ) {
      const t = setTimeout(() => setBusyHoldTick((x) => x + 1), 1600);
      return () => clearTimeout(t);
    }
  }, [terminalLiveState?.status, terminalLiveState?.updatedAt]);

  useEffect(() => {
    if (!terminalCloudWaiting) return;
    let sawActiveCloudState = false;
    const expectedToken = activeClaimTokenRef.current;
    const unsub = subscribeHardwareTerminal(
      async (state) => {
        if (!state) return;
        setTerminalLiveState(state);
        const lockOwner = extractTerminalLockOwner(state.reason);
        const belongsToSession =
          !expectedToken || !lockOwner || lockOwner === expectedToken;

        if (
          state.status !== 'IDLE' &&
          (lockOwner === expectedToken ||
            (belongsToSession && (state.status === 'SUBMITTED' || state.status === 'CARD_SCANNED')))
        ) {
          sawActiveCloudState = true;
        }

        if (state.status === 'SUBMITTED' && state.scannedUid && state.enteredPin && belongsToSession) {
          const submitSig = `${state.scannedUid}:${state.enteredPin}:${state.updatedAt}`;
          if (handledCloudSubmitRef.current === submitSig) return;
          handledCloudSubmitRef.current = submitSig;

          const prevToken = activeClaimTokenRef.current;
          activeClaimTokenRef.current = '';
          unregisterInTabClaimToken(prevToken);
          setWpCardUid(state.scannedUid);
          setWpPin(state.enteredPin);
          setTerminalCloudWaiting(false);
          setTerminalWaitingCard(false);
          await executeTerminalCheckoutRef.current(state.scannedUid, state.enteredPin);
        } else if (state.status === 'IDLE' && sawActiveCloudState) {
          const prevToken = activeClaimTokenRef.current;
          activeClaimTokenRef.current = '';
          unregisterInTabClaimToken(prevToken);
          setTerminalCloudWaiting(false);
          setTerminalWaitingCard(false);
          setErrorMessage(state.reason && state.reason !== 'Klaar' ? state.reason : 'Betaling geannuleerd op het pinapparaat.');
        } else if (state.status === 'DECLINED' && sawActiveCloudState) {
          const prevToken = activeClaimTokenRef.current;
          activeClaimTokenRef.current = '';
          unregisterInTabClaimToken(prevToken);
          setTerminalCloudWaiting(false);
          setTerminalWaitingCard(false);
          setErrorMessage(state.reason || 'Betaling geweigerd op het pinapparaat.');
        }
      },
      (err) => {
        console.error('Firebase terminal listener error:', err);
        const prevToken = activeClaimTokenRef.current;
        activeClaimTokenRef.current = '';
        unregisterInTabClaimToken(prevToken);
        setTerminalCloudWaiting(false);
        setTerminalWaitingCard(false);
        setErrorMessage('Verbinding met Firebase terminal relay onderbroken. Probeer opnieuw.');
      },
      selectedTerminalId
    );
    return () => unsub();
  }, [terminalCloudWaiting, selectedTerminalId]);

  // If user switches payment method/mode or closes modal while waiting on Pico W, release OWN lock cleanly
  useEffect(() => {
    if (terminalCloudWaiting && (paymentMethod !== 'workpay' || werkpayMode !== 'terminal')) {
      handleCancelTerminalPayment(true);
    }
  }, [paymentMethod, werkpayMode, terminalCloudWaiting]);

  useEffect(() => {
    return () => {
      if (terminalCloudWaitingRef.current && activeClaimTokenRef.current) {
        releaseHardwareTerminalIfOwned(activeClaimTokenRef.current, selectedTerminalIdRef.current).catch(() => {});
        activeClaimTokenRef.current = '';
      }
    };
  }, []);

  const terminalBusyCheck = !terminalCloudWaiting && !isProcessing
    ? isHardwareTerminalBusy(terminalLiveState, activeClaimTokenRef.current || undefined)
    : { busy: false };

  const terminalLiveConn = selectedTerminalId
    ? getHardwareTerminalConnectionStatus(terminalLiveState, terminalNowTickMs)
    : null;
  const terminalEffectiveCfg = getHardwareTerminalEffectiveConfig(terminalLiveState);
  const terminalOfflineBlocked = Boolean(terminalLiveConn && terminalLiveConn.statusKind === 'offline_stale');
  const terminalFeatureBlocked = !terminalEffectiveCfg.nfcEnabled || !terminalEffectiveCfg.keypadEnabled;

  const handleStartTerminalPayment = async (allowCreateIfMissing = false) => {
    setErrorMessage('');
    setTerminalNotFoundMsg('');
    const simOrderNo = Number.isFinite(Number(orderNo)) && Number(orderNo) > 0
      ? Math.floor(Number(orderNo))
      : Math.floor(1000 + Math.random() * 9000);
    handledCloudSubmitRef.current = '';

    const claimToken = `${getTerminalTabSessionId()}_pospay_${Date.now()}`;
    let cloudActivated = false;
    let usbActivated = false;
    let cloudErrMessage = '';

    // 1. Atomic single-payment lock via Firebase Cloud Relay (als een Terminal-ID gekozen is)
    if (selectedTerminalIdRef.current) {
      activeClaimTokenRef.current = claimToken;
      try {
        const claimRes = await claimHardwareTerminalPayMode(
          finalTotal,
          simOrderNo,
          claimToken,
          undefined,
          selectedTerminalIdRef.current,
          { requireExisting: !allowCreateIfMissing, allowOffline: allowCreateIfMissing }
        );
        if (!claimRes.acquired) {
          activeClaimTokenRef.current = '';
          unregisterInTabClaimToken(claimToken);
          if (!terminalManager.getIsConnected()) {
            if (claimRes.notFound) {
              setTerminalNotFoundMsg(
                claimRes.busyMessage ||
                  `Pinapparaat "${selectedTerminalIdRef.current}" niet gevonden in Firebase Cloud.`
              );
              return;
            }
            setErrorMessage(
              claimRes.busyMessage || 'Pinapparaat is al bezig met een andere betaling.'
            );
            return;
          }
          cloudErrMessage = claimRes.busyMessage || 'Cloud terminal niet klaar.';
        } else {
          cloudActivated = true;
          setTerminalCloudWaiting(true);
          setTerminalWaitingCard(true);
        }
      } catch (e: any) {
        activeClaimTokenRef.current = '';
        unregisterInTabClaimToken(claimToken);
        console.warn('Firebase terminal relay warning:', e);
        cloudErrMessage = e?.message || 'Firebase terminal niet bereikbaar.';
      }
    }

    // 2. Also send over USB Web Serial if connected
    if (terminalManager.getIsConnected()) {
      try {
        usbActivated = await terminalManager.startPayment(finalTotal, simOrderNo);
        if (usbActivated) {
          setTerminalWaitingCard(true);
        }
      } catch (e) {
        console.warn('USB terminal warning:', e);
      }
    }

    if (!cloudActivated && !usbActivated) {
      setErrorMessage(`Pinapparaat kon niet worden geactiveerd: ${cloudErrMessage || 'geen Firebase- of USB-verbinding.'}`);
    }
  };

  const handleQuickTopUp = async (amt: number) => {
    await topUpWerkPay(amt);
    setErrorMessage('');
  };

  // Listen for remote cash approval from staff screen
  useEffect(() => {
    if (!waitingCashRequest || cashCheckoutInFlightRef.current) return;
    const found = cashRequests.find(r => r.id === waitingCashRequest.id);
    if (!found) return;

    if (found.status === 'approved') {
      cashCheckoutInFlightRef.current = true;
      setIsProcessing(true);
      const targetIdentifier = buildEffectiveIdentifier() || found.identifier || (orderType === 'dine_in' ? 'Eetzaal' : orderType === 'delivery' ? 'Bezorgen' : 'Meenemen');
      processCheckout('cash', orderType, targetIdentifier, {
        cashRequestId: found.id,
        received: found.received,
        change: found.change,
        cashier: found.approvedBy || 'Kassamedewerker',
        ...(orderType === 'delivery' ? { deliveryInfo: buildDeliveryInfo(), note: deliveryNote.trim() || undefined } : {}),
        ...(activeLoyaltyCustomer ? { loyaltyPhone: activeLoyaltyCustomer.phone, loyaltyCustomerName: activeLoyaltyCustomer.name } : {})
      }).then(res => {
        setIsProcessing(false);
        cashCheckoutInFlightRef.current = false;
        setWaitingCashRequest(null);
        if (res.success) {
          onClose();
        } else {
          setErrorMessage(res.message);
        }
      });
    } else if (found.status === 'rejected') {
      setErrorMessage(found.rejectedReason || 'Contant betaalverzoek is afgewezen door medewerker.');
      setWaitingCashRequest(null);
    }
  }, [cashRequests, waitingCashRequest, orderType, identifier, activeLoyaltyCustomer, processCheckout, onClose]);

  // Speak local-only (fromBroadcast=true) notification when a cash request is waiting and no cash staff is available
  useEffect(() => {
    if (!waitingCashRequest) return;
    if (!isCashStaffAvailable && spokenNoCashStaffReqIdRef.current !== waitingCashRequest.id) {
      spokenNoCashStaffReqIdRef.current = waitingCashRequest.id;
      try {
        guardedPlaySpeech(
          'Er is momenteel geen medewerker beschikbaar.',
          orderNo,
          identifier.trim() || 'kassa',
          { fromBroadcast: true }
        );
      } catch {}
    }
  }, [waitingCashRequest, isCashStaffAvailable, orderNo, identifier]);

  const handleConfirmPayment = async () => {
    setErrorMessage('');

    const effectiveIdentifier = buildEffectiveIdentifier();
    if (orderType === 'delivery') {
      if (!deliveryName.trim() || !deliveryStreet.trim() || !deliveryHouseNumber.trim()) {
        setIdentifierError(true);
        setErrorMessage('Vul bij bezorgen verplicht je naam, straatnaam en huisnummer in.');
        return;
      }
    } else if (!effectiveIdentifier) {
      setIdentifierError(true);
      setErrorMessage(
        orderType === 'dine_in'
          ? 'Voer verplicht een tafelnummer of klantnaam in.'
          : 'Voer verplicht een klantnaam of bestelcode in.'
      );
      return;
    }

    // Check if Cash requires staff authorization
    if (paymentMethod === 'cash') {
      if (!isAuthorizedCashier && !cashApprovalData) {
        // Create request for staff on another screen
        const req = createCashRequest(
          orderNo,
          finalTotal,
          orderType,
          effectiveIdentifier || (orderType === 'dine_in' ? 'Eetzaal' : orderType === 'delivery' ? 'Bezorgen' : 'Meenemen')
        );
        setWaitingCashRequest(req);
        return;
      }
      if (receivedNum < finalTotal - 0.01) {
        setErrorMessage(`Ontvangen contant (€${receivedNum.toFixed(2)}) is minder dan het totaalbedrag (${euro(finalTotal)}).`);
        return;
      }
    }

    setIsProcessing(true);

    try {
      let meta: any = { mode: werkpayMode };

      if (paymentMethod === 'workpay') {
        if (werkpayMode === 'quick') {
          if (!currentBankAccount) {
            setErrorMessage('Geen actief WerkPay account ingelogd.');
            setIsProcessing(false);
            return;
          }
          if (!wpPin.trim()) {
            setErrorMessage('Voer uw 4-cijferige pincode in om de betaling te autoriseren.');
            setIsProcessing(false);
            return;
          }
          meta = { mode: 'quick', username: currentBankAccount.username, pin: wpPin.trim() };
        } else if (werkpayMode === 'card') {
          if (!wpCardUid.trim()) {
            setErrorMessage('Vul het pasnummer (UID) in of scan je pas.');
            setIsProcessing(false);
            return;
          }
          if (!wpPin.trim()) {
            setErrorMessage('Vul de 4-cijferige pincode van de bankpas in.');
            setIsProcessing(false);
            return;
          }
          meta = { mode: 'card', cardUid: wpCardUid.trim(), pin: wpPin.trim() };
        } else if (werkpayMode === 'login') {
          if (!wpUsername.trim() || !wpPassword) {
            setErrorMessage('Vul je WerkPay gebruikersnaam en wachtwoord in.');
            setIsProcessing(false);
            return;
          }
          meta = { mode: 'login', username: wpUsername.trim(), password: wpPassword };
        } else if (werkpayMode === 'terminal') {
          if (!wpCardUid.trim() || !wpPin.trim()) {
            setErrorMessage('Houd je pas bij het DIY pinapparaat en toets je pincode in.');
            setIsProcessing(false);
            return;
          }
          meta = { mode: 'terminal', cardUid: wpCardUid.trim(), pin: wpPin.trim() };
        }
      } else if (paymentMethod === 'cash') {
        meta = {
          received: cashApprovalData ? cashApprovalData.received : receivedNum,
          change: cashApprovalData ? cashApprovalData.change : changeAmount,
          cashier: cashApprovalData ? cashApprovalData.acceptedBy : currentPosUser?.name,
          approvalPin: cashApprovalData?.approvalPin
        };
      } else if (paymentMethod === 'giftcard') {
        if (!giftCardCode.trim()) {
          setErrorMessage('Voer een cadeaubon code in.');
          setIsProcessing(false);
          return;
        }
        meta = { code: giftCardCode.trim().toUpperCase() };
      }

      if (activeLoyaltyCustomer) {
        meta.loyaltyPhone = activeLoyaltyCustomer.phone;
        meta.loyaltyCustomerName = activeLoyaltyCustomer.name;
      }

      if (orderType === 'delivery') {
        meta.deliveryInfo = buildDeliveryInfo();
        if (deliveryNote.trim()) {
          meta.note = deliveryNote.trim();
        }
      }

      const res = await processCheckout(paymentMethod, orderType, effectiveIdentifier, meta);
      if (!res.success) {
        setErrorMessage(res.message);
        setIsProcessing(false);
        return;
      }

      // Successful order
      onClose();
    } catch (e: any) {
      setErrorMessage(e.message || 'Er is een fout opgetreden.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCashApproved = async (data: { received: number; change: number; acceptedBy: string; approvalPin?: string }) => {
    setCashApprovalData(data);
    setShowCashApprovalModal(false);
    setIsProcessing(true);
    setErrorMessage('');

    try {
      const targetIdentifier = buildEffectiveIdentifier() || (orderType === 'dine_in' ? 'Tafel -' : orderType === 'delivery' ? 'Bezorgen' : 'Afhaal');
      const meta: any = {
        received: data.received,
        change: data.change,
        cashier: data.acceptedBy,
        approvalPin: data.approvalPin
      };
      if (orderType === 'delivery') {
        meta.deliveryInfo = buildDeliveryInfo();
        if (deliveryNote.trim()) meta.note = deliveryNote.trim();
      }
      if (activeLoyaltyCustomer) {
        meta.loyaltyPhone = activeLoyaltyCustomer.phone;
        meta.loyaltyCustomerName = activeLoyaltyCustomer.name;
      }
      const res = await processCheckout('cash', orderType, targetIdentifier, meta);
      if (res.success) {
        onClose();
      } else {
        setErrorMessage(res.message);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Contante betaling mislukt.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-700/80 w-[96vw] max-w-6xl rounded-3xl shadow-2xl overflow-hidden flex flex-col my-auto max-h-[94vh]">
        
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/80 shrink-0">
          <div>
            <h2 className="text-lg sm:text-xl font-black text-white flex items-center gap-2.5 flex-wrap">
              <span>Bestelling Afrekenen</span>
              {filledByCustomerScreen && (
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-[10px] text-cyan-300 border border-cyan-500/40 font-black">
                  Klantenscherm ingevuld
                </span>
              )}
              {managerOverride && (
                <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-[10px] text-emerald-400 border border-emerald-500/30 font-black">
                  <ShieldCheck className="w-3 h-3" />
                  <span>OVERRIDE</span>
                </span>
              )}
              <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30">
                {cart.reduce((s, it) => s + it.qty, 0)} {cart.reduce((s, it) => s + it.qty, 0) === 1 ? 'item' : 'items'}
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              Controleer de bestelling, koppel korting/WerkLoyalty en rond de betaling direct links of rechts af.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
            title="Sluiten"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable 2-Column Content */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* LINKER KOLOM: Bestelling, Type/Tafel, WerkLoyalty & Coupons */}
            <div className="lg:col-span-6 space-y-3.5">
              {/* Live WerkPay QR Payment Confirmation Banner */}
              {qrPaymentReceipt && (
                <div className="p-3.5 rounded-2xl bg-emerald-500/15 border-2 border-emerald-400/60 flex flex-wrap items-center justify-between gap-3 shadow-lg">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-black text-emerald-300">
                        WerkPay betaalverzoek ontvangen!
                      </div>
                      <div className="text-[11px] text-slate-200 truncate">
                        @{qrPaymentReceipt.fromUsername} betaalde <strong>{euro(qrPaymentReceipt.amount)}</strong>
                        {qrPaymentReceipt.orderNo ? ` (Bon #${qrPaymentReceipt.orderNo})` : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={async () => {
                      const effectiveId = buildEffectiveIdentifier() || qrPaymentReceipt.fromHolder || `@${qrPaymentReceipt.fromUsername}`;
                      setIsProcessing(true);
                      setErrorMessage('');
                      try {
                        const res = await processCheckout('workpay', orderType, effectiveId, {
                          mode: 'qr_paid',
                          qrTxId: qrPaymentReceipt.txId,
                          account: qrPaymentReceipt.fromUsername,
                          amount: qrPaymentReceipt.amount
                        });
                        if (res.success) {
                          setQrPaymentReceipt(null);
                          onClose();
                        } else {
                          setErrorMessage(res.message);
                        }
                      } finally {
                        setIsProcessing(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-slate-950 font-black text-xs shrink-0 shadow"
                  >
                    Bestelling Afronden
                  </button>
                </div>
              )}

              {/* Compact Besteloverzicht */}
              <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-2xl space-y-2">
                <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
                  <span className="text-xs font-black text-slate-200 flex items-center gap-1.5">
                    <Receipt className="w-4 h-4 text-blue-400" />
                    <span>Overzicht Bestelling</span>
                  </span>
                  <span className="text-[11px] font-mono font-bold text-slate-400">
                    Order #{orderNo}
                  </span>
                </div>
                <div className="max-h-36 overflow-y-auto pr-1 space-y-1.5 custom-scrollbar">
                  {cart.map((item) => (
                    <div key={item.id} className="flex items-start justify-between gap-2 text-xs py-1 border-b border-slate-900 last:border-b-0">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-100 truncate">
                          <span className="text-amber-400 font-mono mr-1.5">{item.qty}×</span>
                          {item.name}
                        </div>
                        {item.itemNote && (
                          <div className="text-[10px] text-cyan-300/90 truncate pl-5">
                            {item.itemNote}
                          </div>
                        )}
                      </div>
                      <span className="font-mono font-bold text-slate-300 shrink-0">
                        {euro(item.price * item.qty)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Order Details & Dining Mode */}
              <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-2xl space-y-3">
                <div>
                  <label className="text-xs text-slate-400 font-semibold block mb-1.5">
                    Kies Besteltype:
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setOrderType('dine_in')}
                      className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                        orderType === 'dine_in'
                          ? 'bg-blue-600 border-blue-500 text-white shadow'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <span>🍽️ Opeten</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrderType('takeaway')}
                      className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                        orderType === 'takeaway'
                          ? 'bg-blue-600 border-blue-500 text-white shadow'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <span>🥡 Afhaal</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrderType('delivery')}
                      className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                        orderType === 'delivery'
                          ? 'bg-amber-600 border-amber-500 text-white shadow'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <span>🛵 Bezorgen</span>
                    </button>
                  </div>
                </div>

          {orderType === 'delivery' ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs text-slate-300 font-bold">
                  Bezorggegevens (Geen omroep)
                </label>
                <span className="text-rose-400 text-[10px] font-black uppercase flex items-center gap-0.5">
                  <span className="w-1.5 h-1.5 bg-rose-400 rounded-full inline-block mr-1" />
                  Naam, straat &amp; nr. verplicht
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 block mb-1">Naam klant *</label>
                  <input
                    type="text"
                    value={deliveryName}
                    onChange={e => {
                      setDeliveryName(e.target.value);
                      if (e.target.value.trim()) setIdentifierError(false);
                    }}
                    placeholder="bijv. Jan Jansen"
                    className={`w-full bg-slate-900 border rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none transition ${
                      identifierError && !deliveryName.trim()
                        ? 'border-rose-500 ring-2 ring-rose-500/20'
                        : 'border-slate-800 focus:border-amber-400'
                    }`}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 block mb-1">Telefoonnummer</label>
                  <input
                    type="tel"
                    value={deliveryPhone}
                    onChange={e => setDeliveryPhone(e.target.value)}
                    placeholder="bijv. 06-12345678"
                    className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none transition"
                  />
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2">
                <div className="col-span-8">
                  <label className="text-[10px] font-bold text-slate-400 block mb-1">Straatnaam *</label>
                  <input
                    type="text"
                    value={deliveryStreet}
                    onChange={e => {
                      setDeliveryStreet(e.target.value);
                      if (e.target.value.trim()) setIdentifierError(false);
                    }}
                    placeholder="bijv. Dorpsstraat"
                    className={`w-full bg-slate-900 border rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none transition ${
                      identifierError && !deliveryStreet.trim()
                        ? 'border-rose-500 ring-2 ring-rose-500/20'
                        : 'border-slate-800 focus:border-amber-400'
                    }`}
                  />
                </div>
                <div className="col-span-4">
                  <label className="text-[10px] font-bold text-slate-400 block mb-1">Huisnr. *</label>
                  <input
                    type="text"
                    value={deliveryHouseNumber}
                    onChange={e => {
                      setDeliveryHouseNumber(e.target.value);
                      if (e.target.value.trim()) setIdentifierError(false);
                    }}
                    placeholder="bijv. 12A"
                    className={`w-full bg-slate-900 border rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none transition ${
                      identifierError && !deliveryHouseNumber.trim()
                        ? 'border-rose-500 ring-2 ring-rose-500/20'
                        : 'border-slate-800 focus:border-amber-400'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2">
                <div className="col-span-5">
                  <label className="text-[10px] font-bold text-slate-400 block mb-1">Postcode</label>
                  <input
                    type="text"
                    value={deliveryPostalCode}
                    onChange={e => setDeliveryPostalCode(e.target.value)}
                    placeholder="bijv. 1234 AB"
                    className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none transition"
                  />
                </div>
                <div className="col-span-7">
                  <label className="text-[10px] font-bold text-slate-400 block mb-1">Woonplaats</label>
                  <input
                    type="text"
                    value={deliveryCity}
                    onChange={e => setDeliveryCity(e.target.value)}
                    placeholder="bijv. Utrecht"
                    className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none transition"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-400 block mb-1">
                  Bezorginstructies / etage / bel-info (optioneel)
                </label>
                <input
                  type="text"
                  value={deliveryNote}
                  onChange={e => setDeliveryNote(e.target.value)}
                  placeholder="bijv. Bel 2e etage, achterom of niet aanbellen"
                  className="w-full bg-slate-900 border border-slate-800 focus:border-amber-400 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none transition"
                />
              </div>

              <p className="text-[11px] text-amber-400/90 font-medium">
                ℹ️ Bezorgbestellingen worden niet omgeroepen via de speakers en niet op het afhaalscherm getoond.
              </p>
            </div>
          ) : (
            <div>
              <label className="text-xs text-slate-400 font-semibold block mb-1 flex items-center justify-between">
                <span>
                  {orderType === 'dine_in'
                    ? 'Tafelnummer of Klantnaam'
                    : 'Klantnaam of Bestelcode'}
                </span>
                <span className="text-rose-400 text-[10px] font-black uppercase flex items-center gap-0.5">
                  <span className="w-1.5 h-1.5 bg-rose-400 rounded-full inline-block mr-1" />
                  * Verplicht veld
                </span>
              </label>
              <input
                type="text"
                value={identifier}
                onChange={e => {
                  setIdentifier(e.target.value);
                  if (e.target.value.trim()) {
                    setIdentifierError(false);
                  }
                }}
                placeholder={
                  orderType === 'dine_in'
                    ? 'bijv. Tafel 4 of Jan'
                    : 'bijv. Afhaal Jan'
                }
                className={`w-full bg-slate-900 border rounded-xl px-3.5 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none transition ${
                  identifierError 
                    ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500' 
                    : 'border-slate-800 focus:border-blue-500'
                }`}
              />
            </div>
          )}
          </div>

          {/* WerkLoyalty Spaarprogramma Card */}
          <div className="p-3.5 bg-gradient-to-br from-amber-950/40 via-slate-950 to-slate-950 border border-amber-500/30 rounded-2xl space-y-3 shadow-inner">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-amber-400 flex items-center gap-1.5">
                <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                <span>WerkLoyalty Spaarprogramma</span>
              </span>
              <span className="text-[10px] bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full font-bold border border-amber-500/30">
                10 WerkCoins per €1,-
              </span>
            </div>

            {!activeLoyaltyCustomer ? (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={loyaltyQuery}
                      onChange={e => {
                        setLoyaltyQuery(e.target.value);
                        setLoyaltyFeedback('');
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const found = findLoyaltyCustomerByPhoneOrName(loyaltyQuery);
                          if (found) {
                            setActiveLoyaltyCustomer(found);
                            setLoyaltyFeedback('');
                          } else {
                            setLoyaltyFeedback('Klant niet gevonden. Maak een nieuw account aan.');
                          }
                        }
                      }}
                      placeholder="Zoek 06-nummer, naam of pas-UID..."
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setLoyaltyNfcMode('scan')}
                    className="px-2.5 py-1.5 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 rounded-xl text-xs font-black transition flex items-center gap-1"
                    title="Scan WerkLoyalty of WerkPay NFC pas"
                  >
                    <Radio className="w-3.5 h-3.5 text-cyan-300" />
                    <span>NFC</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const found = findLoyaltyCustomerByPhoneOrName(loyaltyQuery);
                      if (found) {
                        setActiveLoyaltyCustomer(found);
                        setLoyaltyFeedback('');
                      } else {
                        setShowCreateLoyaltyModal(true);
                        setNewCustPhoneInput(loyaltyQuery);
                      }
                    }}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black transition flex items-center gap-1"
                  >
                    <span>Zoek / Nieuw</span>
                  </button>
                </div>

                {loyaltyFeedback && (
                  <p className="text-[11px] text-amber-300 font-medium">{loyaltyFeedback}</p>
                )}

                <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1">
                  <span>💡 Tip: Scan NFC-pas of zoek nummer — vaste klanten sparen automatisch.</span>
                  <button
                    type="button"
                    onClick={() => setShowCreateLoyaltyModal(true)}
                    className="text-amber-400 hover:underline font-bold flex items-center gap-1"
                  >
                    <UserPlus className="w-3 h-3" /> Nieuwe Klant
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-3 bg-slate-900/90 border border-amber-500/40 rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-xs text-white">{activeLoyaltyCustomer.name}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                        👑 {activeLoyaltyCustomer.tier}
                      </span>
                      {getLoyaltyCustomerNfcUids(activeLoyaltyCustomer).length > 0 && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 font-mono border border-cyan-500/30">
                          💳 {getLoyaltyCustomerNfcUids(activeLoyaltyCustomer)[0]}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-slate-400">📱 {activeLoyaltyCustomer.phone}</span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setLoyaltyNfcMode('link')}
                      className="px-2 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-[10px] font-bold text-cyan-200 flex items-center gap-1"
                    >
                      <Radio className="w-3 h-3" />
                      <span>NFC</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveLoyaltyCustomer(null)}
                      className="text-[10px] text-rose-400 hover:underline font-bold"
                    >
                      Ontkoppelen
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-slate-800 text-xs">
                  <div>
                    <span className="text-slate-400 text-[10px] block">Huidig Saldo:</span>
                    <span className="font-mono font-black text-amber-400 text-sm">
                      🪙 {activeLoyaltyCustomer.coins} WerkCoins
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-400 text-[10px] block">Verdiend op deze order:</span>
                    <span className="font-mono font-black text-emerald-400 text-xs">
                      +{Math.floor(finalTotal * 10)} Coins
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowLoyaltyRewardsModal(true)}
                    className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 text-slate-950 font-black text-xs shadow-md hover:scale-105 transition flex items-center gap-1"
                  >
                    <Gift className="w-3.5 h-3.5" />
                    <span>Inwisselen</span>
                  </button>
                </div>

                {/* Saved Active Vouchers on Customer Account */}
                {(() => {
                  const activeVouchers = (activeLoyaltyCustomer.vouchers || []).filter(v => v.status === 'active');
                  if (activeVouchers.length === 0) return null;
                  return (
                    <div className="pt-2 border-t border-slate-800 space-y-1.5">
                      <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1">
                        <span>🎟️ Opgeslagen vouchers ({activeVouchers.length})</span>
                      </span>
                      <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5 custom-scrollbar">
                        {activeVouchers.map(v => {
                          const isApplied = appliedDiscount.code === v.code;
                          const valueLabel =
                            v.discountType === 'percent_discount'
                              ? `-${v.discountVal}%`
                              : v.discountType === 'free_item'
                                ? v.freeItemName || `Gratis item`
                                : `-€${Number(v.discountVal || 0).toFixed(2)}`;
                          return (
                            <div
                              key={v.id}
                              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] transition ${
                                isApplied
                                  ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200'
                                  : 'bg-slate-900/90 border-slate-800 text-slate-200'
                              }`}
                            >
                              <div className="min-w-0 flex items-center gap-1.5">
                                <span className="text-sm shrink-0">{v.emoji || '🎟️'}</span>
                                <div className="min-w-0">
                                  <div className="font-bold truncate leading-tight">{v.title}</div>
                                  <div className="text-[9px] font-mono text-slate-400 truncate">
                                    {v.code} • {valueLabel}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (isApplied) {
                                    removeCoupon();
                                    setErrorMessage('');
                                    return;
                                  }
                                  const res = applyCouponCode(v.code);
                                  if (res.success) {
                                    setErrorMessage('');
                                    showToast(res.message, 'success');
                                    try { AudioFX.beep(); } catch {}
                                  } else {
                                    setErrorMessage(res.message);
                                    showToast(res.message, 'warning');
                                  }
                                }}
                                className={`px-2 py-1 rounded-lg font-black text-[10px] shrink-0 transition ${
                                  isApplied
                                    ? 'bg-emerald-500 text-slate-950'
                                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                                }`}
                              >
                                {isApplied ? 'Actief ✓' : 'Gebruik'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {/* Universal Coupon & Kortingscode Section inside PaymentModal */}
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-2xl space-y-3">
            <span className="text-xs text-slate-300 font-bold block flex items-center gap-1.5">
              <Tag className="w-4 h-4 text-emerald-400" />
              Coupon of Kortingscode
            </span>

            <div className="flex gap-2">
              <input
                type="text"
                value={tempCouponCode}
                onChange={e => setTempCouponCode(e.target.value.toUpperCase())}
                onKeyDown={e => {
                  if (e.key === 'Enter' && tempCouponCode.trim()) {
                    e.preventDefault();
                    const res = applyCouponCode(tempCouponCode);
                    if (!res.success) {
                      setErrorMessage(res.message);
                    } else {
                      setErrorMessage('');
                      setTempCouponCode('');
                      try { AudioFX.beep(); } catch {}
                    }
                  }
                }}
                placeholder="Scan barcode of typ kortingscode..."
                className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-emerald-300 font-mono uppercase focus:outline-none focus:border-emerald-500 placeholder:text-slate-600"
              />
              <button
                type="button"
                onClick={() => {
                  if (!tempCouponCode.trim()) return;
                  const res = applyCouponCode(tempCouponCode);
                  if (!res.success) {
                    setErrorMessage(res.message);
                  } else {
                    setErrorMessage('');
                    setTempCouponCode('');
                  }
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800 hover:border-emerald-500/50 transition"
              >
                Toepassen
              </button>
            </div>

            {/* Snelkeuze Coupons */}
            <div className="space-y-1.5">
              <span className="text-[10px] text-slate-500 font-bold block uppercase tracking-wider flex items-center justify-between">
                <span>Snelkeuze Coupons</span>
                {isCouponsUnlocked && (
                  <span className="text-[9px] text-emerald-400 font-black uppercase tracking-normal">
                    🔓 Ontgrendeld door medewerker
                  </span>
                )}
              </span>

              {(isStaff || isCouponsUnlocked) ? (
                <div className="flex flex-wrap gap-1.5">
                  {coupons && coupons.filter(c => c.is_active).map(c => {
                    const isApplied = appliedDiscount.code === c.code;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          if (isApplied) {
                            removeCoupon();
                          } else {
                            const res = applyCouponCode(c.code);
                            if (!res.success) {
                              setErrorMessage(res.message);
                            } else {
                              setErrorMessage('');
                            }
                          }
                        }}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-black border transition flex items-center gap-1.5 ${
                          isApplied
                            ? 'bg-emerald-500 border-emerald-400 text-slate-950 font-black shadow-lg shadow-emerald-500/10'
                            : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-emerald-500/40'
                        }`}
                      >
                        <span>{c.code}</span>
                        <span className="opacity-80 font-mono text-[9px] font-normal">
                          ({c.discount_type === 'percent' ? `-${c.discount_val}%` : `-€${c.discount_val.toFixed(2)}`})
                        </span>
                        {isApplied && <Check className="w-3 h-3" />}
                      </button>
                    );
                  })}
                  {coupons && coupons.filter(c => c.is_active).length === 0 && (
                    <span className="text-[11px] text-slate-600 italic">Geen actieve coupons</span>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {!showStaffCouponUnlock ? (
                    <div className="p-2.5 bg-slate-900/40 border border-slate-900/60 rounded-xl flex items-center justify-between gap-3 transition">
                      <div className="flex items-center gap-2">
                        <Lock className="w-3.5 h-3.5 text-slate-500" />
                        <span className="text-[11px] text-slate-400 font-medium">
                          Snelkeuzes beveiligd (Medewerkers-optie)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowStaffCouponUnlock(true);
                          setCouponUnlockPin('');
                          setCouponUnlockError('');
                        }}
                        className="text-[11px] font-black text-emerald-400 hover:text-emerald-300 transition"
                      >
                        Ontgrendelen
                      </button>
                    </div>
                  ) : (
                    <div className="p-2.5 bg-slate-900/60 border border-slate-800/80 rounded-xl space-y-2 animate-in fade-in zoom-in-95 duration-100">
                      <span className="text-[10px] text-slate-400 font-bold block">
                        Voer pincode van medewerker in:
                      </span>
                      <div className="flex gap-2">
                        <input
                          type="password"
                          maxLength={8}
                          placeholder="PINCODE..."
                          value={couponUnlockPin}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCouponUnlockPin(val);
                            setCouponUnlockError('');

                            if (val.length >= 4) {
                              if (verifyMasterPin(val)) {
                                setIsCouponsUnlocked(true);
                                setShowStaffCouponUnlock(false);
                                return;
                              }
                              Promise.all(
                                posUsers
                                  .filter(
                                    (u) =>
                                      !u.is_banned &&
                                      !u.is_suspended &&
                                      !u.is_terminal_locked &&
                                      !['bestel_kassa', 'klant', 'rpi'].includes(u.username.toLowerCase()) &&
                                      (u.is_admin || u.perms?.includes('coupons_giftcards'))
                                  )
                                  .map((u) => verifyPosUserSecretAsync(u, val))
                              ).then((results) => {
                                if (results.some(Boolean)) {
                                  setIsCouponsUnlocked(true);
                                  setShowStaffCouponUnlock(false);
                                }
                              });
                            }
                          }}
                          className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-center font-mono focus:outline-none focus:border-emerald-500 text-white placeholder:text-slate-700"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const val = couponUnlockPin.trim();
                            if (verifyMasterPin(val)) {
                              setIsCouponsUnlocked(true);
                              setShowStaffCouponUnlock(false);
                              return;
                            }
                            const staff = posUsers.filter(
                              (u) =>
                                !u.is_banned &&
                                !u.is_suspended &&
                                !u.is_terminal_locked &&
                                !['bestel_kassa', 'klant', 'rpi'].includes(u.username.toLowerCase()) &&
                                (u.is_admin || u.perms?.includes('coupons_giftcards'))
                            );
                            for (const u of staff) {
                              if (await verifyPosUserSecretAsync(u, val)) {
                                setIsCouponsUnlocked(true);
                                setShowStaffCouponUnlock(false);
                                return;
                              }
                            }
                            setCouponUnlockError('Ongeldige pincode!');
                          }}
                          className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-bold transition"
                        >
                          Bevestig
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowStaffCouponUnlock(false)}
                          className="px-2 py-1 text-slate-500 hover:text-slate-400 text-xs font-medium"
                        >
                          Annuleer
                        </button>
                      </div>
                      {couponUnlockError && (
                        <p className="text-[10px] text-rose-400 font-semibold">{couponUnlockError}</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {appliedDiscount.type !== 'none' && (
              <div className="flex items-center justify-between p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs mt-1.5 animate-in fade-in slide-in-from-top-1">
                <span className="text-emerald-400 font-bold flex items-center gap-1">
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Actieve korting: {appliedDiscount.label}
                </span>
                <button
                  type="button"
                  onClick={() => removeCoupon()}
                  className="text-rose-400 hover:text-rose-300 font-black"
                >
                  Verwijder
                </button>
              </div>
            )}
          </div>
            </div>

            {/* RECHTER KOLOM: Totaalbedrag, Betaalwijze, Details & Splitsen */}
            <div className="lg:col-span-6 space-y-3.5">
          {/* Amount Overview */}
          <div className="p-4 bg-gradient-to-br from-slate-950 to-slate-900 border border-blue-500/30 rounded-2xl flex items-center justify-between shadow-inner">
            <div>
              <span className="text-xs text-slate-400 block font-medium">Te betalen bedrag:</span>
              <span className="text-3xl font-black text-white tracking-tight font-mono">
                {euro(finalTotal)}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[11px] text-slate-400 block">
                Subtotaal: <strong className="text-slate-200 font-mono">{euro(rawSubtotal)}</strong>
              </span>
              {discountAmount > 0 && (
                <span className="text-xs text-emerald-400 font-bold block mt-0.5">
                  Korting: -{euro(discountAmount)}
                </span>
              )}
            </div>
          </div>

          {/* Split Bill / Groepsbestelling Toggle & Mode */}
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-2xl space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-cyan-400" />
                <span>Rekening Splitsen &amp; Groepsbestellingen</span>
              </span>
              <button
                type="button"
                onClick={() => setIsSplitMode(!isSplitMode)}
                className={`px-3 py-1 rounded-xl text-xs font-black transition ${
                  isSplitMode
                    ? 'bg-cyan-500 text-slate-950 shadow-lg'
                    : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {isSplitMode ? 'SPLITSEN AAN ✓' : 'Splitsen Inschakelen'}
              </button>
            </div>

            {isSplitMode && (
              <div className="space-y-3 pt-2 border-t border-slate-900 animate-in fade-in duration-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400 font-bold">Aantal personen in groep:</span>
                  <div className="flex gap-1.5">
                    {[2, 3, 4, 5, 6].map(num => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => setSplitPersonsCount(num)}
                        className={`w-7 h-7 rounded-lg text-xs font-bold transition ${
                          splitPersonsCount === num
                            ? 'bg-cyan-500 text-slate-950 font-black'
                            : 'bg-slate-900 text-slate-400 hover:bg-slate-800'
                        }`}
                      >
                        {num}x
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400 font-bold px-1">
                    <span>Verdeling per persoon ({euro(finalTotal)} totaal):</span>
                    <span className="text-cyan-400 font-mono">
                      €{(finalTotal / splitPersonsCount).toFixed(2)} p.p.
                    </span>
                  </div>

                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1 custom-scrollbar">
                    {splitPayments.map((p) => (
                      <div
                        key={p.id}
                        className={`p-2 rounded-xl border flex items-center justify-between text-xs transition ${
                          p.paid
                            ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                            : 'bg-slate-900 border-slate-800 text-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-slate-800 text-slate-300 text-[10px] font-mono font-black flex items-center justify-center">
                            #{p.id}
                          </span>
                          <span className="font-bold">Persoon {p.id}</span>
                          <span className="font-mono font-black text-cyan-300">
                            {euro(p.amount)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {p.paid ? (
                            <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                              <Check className="w-3 h-3" /> Betaald
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setSplitPayments(prev =>
                                  prev.map(item => (item.id === p.id ? { ...item, paid: true } : item))
                                );
                              }}
                              className="px-2.5 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[10px] transition"
                            >
                              Markeer als Betaald
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {(() => {
                    const paidTotal = splitPayments.filter(sp => sp.paid).reduce((s, sp) => s + sp.amount, 0);
                    const remaining = Math.max(0, finalTotal - paidTotal);

                    return (
                      <div className="p-2.5 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between text-xs font-bold">
                        <span className="text-slate-400">Status voldaan:</span>
                        <div className="text-right font-mono">
                          <span className={remaining <= 0.01 ? 'text-emerald-400 font-black' : 'text-amber-400'}>
                            {euro(paidTotal)} / {euro(finalTotal)}
                          </span>
                          {remaining > 0.01 && (
                            <span className="block text-[10px] text-rose-400">
                              (Nog {euro(remaining)} te voldoen)
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
          </div>

          {/* Payment Method Selector */}
          <div>
            <label className="text-xs font-bold text-slate-300 block mb-2">
              Kies Betaalwijze:
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setPaymentMethod('workpay')}
                className={`p-3 rounded-2xl border flex flex-col items-center gap-1.5 transition ${
                  paymentMethod === 'workpay'
                    ? 'border-cyan-400 bg-cyan-950/40 text-cyan-300 shadow-lg shadow-cyan-500/10 ring-1 ring-cyan-500/50'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                }`}
              >
                <CreditCard className="w-5 h-5 text-cyan-400" />
                <span className="font-black text-xs">WerkPay Bank</span>
                <span className="text-[10px] text-slate-500">Pas, PIN of DIY</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`p-3 rounded-2xl border flex flex-col items-center gap-1.5 transition ${
                  paymentMethod === 'cash'
                    ? 'border-amber-400 bg-amber-950/40 text-amber-300 shadow-lg shadow-amber-500/10 ring-1 ring-amber-500/50'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                }`}
              >
                <Coins className="w-5 h-5 text-amber-400" />
                <span className="font-black text-xs">Contant Geld</span>
                <span className="text-[10px] text-slate-500">
                  {isAuthorizedCashier ? 'Direct kassa' : 'Goedkeuring'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('giftcard')}
                className={`p-3 rounded-2xl border flex flex-col items-center gap-1.5 transition ${
                  paymentMethod === 'giftcard'
                    ? 'border-purple-400 bg-purple-950/40 text-purple-300 shadow-lg shadow-purple-500/10 ring-1 ring-purple-500/50'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                }`}
              >
                <Gift className="w-5 h-5 text-purple-400" />
                <span className="font-black text-xs">Cadeaubon</span>
                <span className="text-[10px] text-slate-500">Code inwisselen</span>
              </button>
            </div>
          </div>

          {/* METHOD 1: WERKPAY DETAILS */}
          {paymentMethod === 'workpay' && (
            <div className="bg-slate-950 border border-cyan-500/30 rounded-2xl p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black text-cyan-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  Veilig Betalen met WerkPay
                </span>

                <div className="flex bg-slate-900 p-0.5 rounded-lg border border-slate-800 text-[11px] overflow-x-auto">
                  {currentBankAccount && (
                    <button
                      type="button"
                      onClick={() => setWerkpayMode('quick')}
                      className={`px-2 py-0.5 rounded font-bold transition ${
                        werkpayMode === 'quick' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
                      }`}
                    >
                      Mijn Rekening
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setWerkpayMode('card')}
                    className={`px-2 py-0.5 rounded font-bold transition ${
                      werkpayMode === 'card' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
                    }`}
                  >
                    Pas / UID
                  </button>
                  <button
                    type="button"
                    onClick={() => setWerkpayMode('terminal')}
                    className={`px-2 py-0.5 rounded font-bold transition flex items-center gap-1 ${
                      werkpayMode === 'terminal' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
                    }`}
                  >
                    <Cpu className="w-3 h-3" />
                    <span>DIY Pinapparaat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWerkpayMode('login')}
                    className={`px-2 py-0.5 rounded font-bold transition ${
                      werkpayMode === 'login' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
                    }`}
                  >
                    Login
                  </button>
                </div>
              </div>

              {/* MODE A: Quick mode (Requires PIN verification!) */}
              {werkpayMode === 'quick' && currentBankAccount && (
                <div className="space-y-3">
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex items-center justify-between">
                    <div>
                      <div className="font-bold text-white text-xs">
                        {currentBankAccount.account_holder}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {formatCardUid(currentBankAccount.card_uid)}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-400 block">Huidig saldo:</span>
                      <span className={`text-sm font-black ${hasEnoughQuickBalance ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {currentBankAccount.is_admin ? '€ ∞ (God Mode)' : euro(currentBankAccount.balance)}
                      </span>
                    </div>
                  </div>

                  {/* PIN Verification Input */}
                  <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-1.5">
                    <label className="text-xs font-bold text-slate-300 block flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-cyan-400" />
                      Voer je 4-cijferige pincode in ter autorisatie:
                    </label>
                    <input
                      type="password"
                      maxLength={6}
                      value={wpPin}
                      onChange={e => setWpPin(e.target.value)}
                      placeholder="••••"
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-center text-lg font-mono tracking-widest text-white focus:outline-none focus:border-cyan-400"
                    />
                    <span className="text-[10px] text-slate-400 block">
                      🔒 Beveiligd: Niemand mag zonder jouw pincode op jouw rekening betalen.
                    </span>
                  </div>

                  {!hasEnoughQuickBalance && !currentBankAccount.is_admin && (
                    <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl space-y-2">
                      <p className="text-xs text-rose-300 font-bold flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4" />
                        Onvoldoende WerkPay saldo voor deze aankoop!
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleQuickTopUp(10)}
                          className="flex-1 py-1.5 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 flex items-center justify-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" /> + € 10 Opwaarderen
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickTopUp(25)}
                          className="flex-1 py-1.5 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 flex items-center justify-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" /> + € 25 Opwaarderen
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* MODE B: Pas UID & PIN */}
              {werkpayMode === 'card' && (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-slate-400 font-semibold block mb-1">
                      WerkPay Bankpas / Kaart UID
                    </label>
                    <input
                      type="text"
                      value={wpCardUid}
                      onChange={e => setWpCardUid(e.target.value)}
                      placeholder="Scan pas of typ pasnummer..."
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-400 font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 font-semibold block mb-1">
                      4-cijferige Kaart Pincode
                    </label>
                    <input
                      type="password"
                      maxLength={6}
                      value={wpPin}
                      onChange={e => setWpPin(e.target.value)}
                      placeholder="••••"
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-400 font-mono text-center tracking-widest text-base"
                    />
                  </div>
                </div>
              )}

              {/* MODE C: DIY Pinapparaat (Firebase Wi-Fi / USB) */}
              {werkpayMode === 'terminal' && (
                <div className="space-y-3">
                  <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white flex items-center gap-1.5">
                        <Cpu className="w-4 h-4 text-cyan-400" />
                        DIY Pinapparaat (Pico W Wi-Fi / USB)
                      </span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                        terminalCloudWaiting || terminalWaitingCard
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 animate-pulse'
                          : terminalOfflineBlocked || terminalNotFoundMsg
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                          : terminalLiveConn?.statusKind === 'no_heartbeat'
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                          : terminalConnected
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          : 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30'
                      }`}>
                        {terminalCloudWaiting || terminalWaitingCard
                          ? '📡 Wachten op Pas & PIN...'
                          : terminalOfflineBlocked
                          ? '● Offline (Geen stroom/WiFi)'
                          : terminalNotFoundMsg
                          ? '● Niet gevonden'
                          : terminalLiveConn?.statusKind === 'no_heartbeat'
                          ? '● Geen hartslag'
                          : terminalConnected
                          ? '● USB + Cloud Online'
                          : '☁️ Cloud Online'}
                      </span>
                    </div>

                    <TerminalSelector
                      compact
                      disabled={terminalCloudWaiting || terminalWaitingCard}
                      value={selectedTerminalId}
                      onChange={setSelectedTerminalId}
                    />

                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      Klik op <strong>Activeer Pinapparaat</strong> om het bedrag draadloos naar het gekozen Pico W pinapparaat (via Firebase Cloud) en/of USB te sturen. Maximaal 1 betaling tegelijk actief.
                    </p>

                    {terminalOfflineBlocked && !terminalCloudWaiting && !terminalNotFoundMsg && (
                      <div className="p-2 rounded-xl bg-amber-950/35 border border-amber-500/35 text-amber-200 text-[11px] flex items-center justify-between gap-2">
                        <span>Geen recente hartslag ({terminalLiveConn?.lastSeenLabel}). Activeer om signaal alsnog te sturen.</span>
                        <button
                          type="button"
                          onClick={() => runTerminalProbe(selectedTerminalIdRef.current)}
                          className="shrink-0 py-1 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 font-bold text-[10px]"
                        >
                          Check
                        </button>
                      </div>
                    )}

                    {!terminalOfflineBlocked && !terminalNotFoundMsg && terminalFeatureBlocked && !terminalCloudWaiting && (
                      <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-[11px] font-semibold flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          {!terminalEffectiveCfg.nfcEnabled
                            ? 'NFC-lezer is uitgeschakeld op dit pinapparaat. Schakel NFC weer in via het tandwiel/schuifje.'
                            : 'Keypad is uitgeschakeld op dit pinapparaat (vereist voor pincode).'}
                        </span>
                      </div>
                    )}

                    {terminalNotFoundMsg && !terminalCloudWaiting && (
                      <div className="p-2 rounded-xl bg-cyan-950/35 border border-cyan-500/35 text-cyan-200 text-[11px] flex items-center justify-between gap-2">
                        <span>Terminal &quot;{selectedTerminalIdRef.current}&quot; wordt automatisch aangemaakt zodra je activeert.</span>
                        <button
                          type="button"
                          onClick={() => runTerminalProbe(selectedTerminalIdRef.current)}
                          className="shrink-0 py-1 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 font-bold text-[10px]"
                        >
                          Zoek
                        </button>
                      </div>
                    )}

                    {terminalBusyCheck.busy && !terminalCloudWaiting && !terminalNotFoundMsg && !terminalOfflineBlocked && (
                      <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-[11px] space-y-1.5">
                        <div className="font-bold flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>{terminalBusyCheck.reason}</span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await setHardwareTerminalIdle(selectedTerminalIdRef.current).catch(() => {});
                            setErrorMessage('');
                          }}
                          className="w-full py-1 px-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-bold text-[10px] flex items-center justify-center gap-1 transition"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Forceer Vrijgeven (IDLE)</span>
                        </button>
                      </div>
                    )}

                    {!selectedTerminalId && !terminalConnected && (
                      <div className="p-2.5 rounded-xl bg-amber-950/35 border border-amber-500/35 text-amber-200 text-[11px] font-semibold">
                        Nog geen pinapparaat ingesteld. Voeg hierboven eerst zelf een pinapparaat toe of verbind via USB.
                      </div>
                    )}

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={
                          (!selectedTerminalId && !terminalConnected) ||
                          terminalCloudWaiting ||
                          terminalWaitingCard ||
                          terminalProbing ||
                          (!terminalConnected && (Boolean(terminalBusyCheck.busy) || terminalFeatureBlocked))
                        }
                        onClick={() => handleStartTerminalPayment(true)}
                        className="flex-1 py-2 px-3 rounded-xl text-xs font-black bg-cyan-500 hover:bg-cyan-400 disabled:opacity-45 text-slate-950 flex items-center justify-center gap-1.5 transition"
                      >
                        <Radio className="w-3.5 h-3.5" />
                        <span>
                          {terminalProbing
                            ? 'Pinapparaat zoeken...'
                            : terminalWaitingCard || terminalCloudWaiting
                            ? 'Wachten op Pas & PIN...'
                            : 'Activeer Pinapparaat'}
                        </span>
                      </button>

                      {(terminalWaitingCard || terminalCloudWaiting) && (
                        <button
                          type="button"
                          onClick={() => handleCancelTerminalPayment(true)}
                          className="py-2 px-3 rounded-xl text-xs font-bold bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-500/30 transition"
                        >
                          Annuleren
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setShowDiyTerminalModal(true)}
                        className="py-2 px-3 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                      >
                        Terminal / Simulator
                      </button>
                    </div>

                    {wpCardUid && (
                      <div className="p-2 bg-slate-950 border border-cyan-500/30 rounded-lg text-xs font-mono text-cyan-300">
                        Kaart: {wpCardUid} | PIN: {'*'.repeat(wpPin.length)}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* MODE D: Gebruikersnaam & Wachtwoord */}
              {werkpayMode === 'login' && (
                <div className="space-y-2.5">
                  <div>
                    <label className="text-xs text-slate-400 font-semibold block mb-1">
                      WerkPay Gebruikersnaam
                    </label>
                    <input
                      type="text"
                      value={wpUsername}
                      onChange={e => setWpUsername(e.target.value)}
                      placeholder="Voer WerkPay gebruikersnaam in..."
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-400 font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 font-semibold block mb-1">
                      Wachtwoord of Pincode
                    </label>
                    <input
                      type="password"
                      value={wpPassword}
                      onChange={e => setWpPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>
              )}

            </div>
          )}

          {/* METHOD 2: CASH DETAILS */}
          {paymentMethod === 'cash' && (
            <div className="bg-slate-950 border border-amber-500/30 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-amber-400 flex items-center gap-1.5">
                  <Coins className="w-4 h-4" />
                  Contante Betaling
                </span>
                {isAuthorizedCashier && (
                  <span className="text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full font-bold">
                    Kassamedewerker Ingelogd
                  </span>
                )}
              </div>

              {!isAuthorizedCashier ? (
                waitingCashRequest ? (
                  <div className={`p-4 border-2 rounded-2xl space-y-3 text-xs text-center ${
                    !isCashStaffAvailable
                      ? 'bg-rose-950/45 border-rose-500/70'
                      : 'bg-amber-950/40 border-amber-500/60'
                  }`}>
                    <div className={`w-12 h-12 rounded-full border flex items-center justify-center mx-auto ${
                      !isCashStaffAvailable
                        ? 'bg-rose-500/20 text-rose-400 border-rose-500/40'
                        : 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                    }`}>
                      {!isCashStaffAvailable ? (
                        <AlertCircle className="w-6 h-6 text-rose-400" />
                      ) : (
                        <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                      )}
                    </div>
                    {!isCashStaffAvailable ? (
                      <div>
                        <h4 className="font-black text-sm text-rose-300">
                          Geen medewerker beschikbaar!
                        </h4>
                        <p className="text-slate-200 text-xs mt-1 leading-relaxed">
                          Er is momenteel <strong>geen medewerker beschikbaar</strong> om contant geld van <strong>{euro(finalTotal)}</strong> aan te nemen. Kies eventueel een andere betaalmethode of wacht tot een medewerker inlogt.
                        </p>
                      </div>
                    ) : (
                      <div>
                        <h4 className="font-black text-sm text-amber-300">
                          Betaalverzoek verstuurd naar medewerker!
                        </h4>
                        <p className="text-slate-300 text-xs mt-1 leading-relaxed">
                          Ga naar de kassa of wacht tot een medewerker op het kassa- of managerscherm je contante betaling van <strong>{euro(finalTotal)}</strong> accepteert.
                        </p>
                      </div>
                    )}
                    <div className="bg-slate-900/80 p-2.5 rounded-xl border border-slate-800 text-[11px] text-slate-400">
                      Bestelnummer: <strong className="text-white font-mono tabular-nums">#{orderNo}</strong> · Status:{' '}
                      <span className={!isCashStaffAvailable ? 'text-rose-400 font-bold' : 'text-amber-400 font-bold'}>
                        {!isCashStaffAvailable ? 'Geen medewerker beschikbaar' : 'Wachten op kassa-goedkeuring...'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        rejectCashRequest(waitingCashRequest.id, 'Geannuleerd door klant');
                        setWaitingCashRequest(null);
                      }}
                      className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-rose-600 hover:text-white text-rose-400 text-xs font-bold transition border border-slate-700"
                    >
                      Betaalverzoek Annuleren
                    </button>
                  </div>
                ) : (
                  <div className="p-3 bg-amber-950/20 border border-amber-500/30 rounded-xl space-y-2.5 text-xs">
                    <p className="text-slate-300 leading-relaxed">
                      Contante betaling vereist autorisatie van een bevoegde kassamedewerker (<strong>cash_pay</strong>). Verstuur het verzoek naar de kassa of laat een medewerker hier direct zijn/haar PIN invoeren.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (!identifier.trim()) {
                          setIdentifierError(true);
                          setErrorMessage(
                            orderType === 'dine_in'
                              ? 'Voer eerst een tafelnummer of klantnaam in.'
                              : orderType === 'delivery'
                              ? 'Voer eerst een bezorgadres en naam in.'
                              : 'Voer eerst een klantnaam of bestelcode in.'
                          );
                          return;
                        }
                        setErrorMessage('');
                        const req = createCashRequest(
                          orderNo,
                          finalTotal,
                          orderType,
                          identifier.trim() || (orderType === 'dine_in' ? 'Eetzaal' : 'Meenemen')
                        );
                        setWaitingCashRequest(req);
                      }}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center gap-2 transition active:scale-95 shadow-lg shadow-amber-500/20"
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>Verstuur Contant Verzoek naar Medewerker ({euro(finalTotal)})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!identifier.trim()) {
                          setIdentifierError(true);
                          setErrorMessage(
                            orderType === 'dine_in'
                              ? 'Voer eerst een tafelnummer of klantnaam in.'
                              : orderType === 'delivery'
                              ? 'Voer eerst een bezorgadres en naam in.'
                              : 'Voer eerst een klantnaam of bestelcode in.'
                          );
                          return;
                        }
                        setErrorMessage('');
                        setShowCashApprovalModal(true);
                      }}
                      className="w-full min-h-[44px] py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 font-bold text-xs flex items-center justify-center gap-2 border border-amber-500/30 transition"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Medewerker PIN ter plekke invoeren</span>
                    </button>
                  </div>
                )
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">Ontvangen contant (€)</label>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        step="0.05"
                        value={cashReceived}
                        onChange={e => setCashReceived(e.target.value)}
                        placeholder="0.00"
                        className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 text-base font-bold text-white focus:outline-none focus:border-amber-400"
                      />
                      {[5, 10, 20, 50].map(amt => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setCashReceived(String(amt))}
                          className="px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-800 text-xs font-bold text-slate-300 hover:border-amber-400"
                        >
                          €{amt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {receivedNum > 0 && (
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex justify-between items-center text-xs">
                      <span className="text-slate-400 font-bold">Terug te geven wisselgeld:</span>
                      <span className={`text-base font-black ${changeAmount >= 0 && receivedNum >= finalTotal ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {receivedNum >= finalTotal ? euro(changeAmount) : 'Nog te weinig ontvangen'}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* METHOD 3: GIFT CARD DETAILS */}
          {paymentMethod === 'giftcard' && (() => {
            const cleanGc = giftCardCode.trim().toUpperCase();
            const scannedCard = cleanGc
              ? giftCards.find((g) => g.code.toUpperCase() === cleanGc)
              : undefined;
            return (
              <div className="bg-slate-950 border border-purple-500/30 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-purple-400 flex items-center gap-1.5">
                    <Gift className="w-4 h-4" />
                    Cadeaubon Inwisselen
                  </span>
                  <span className="text-[10px] font-semibold text-cyan-300 flex items-center gap-1">
                    <Barcode className="w-3.5 h-3.5" />
                    <span>USB-scanner actief</span>
                  </span>
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Cadeaubon Code (scan of typ)</label>
                  <input
                    type="text"
                    autoFocus
                    value={giftCardCode}
                    onChange={e => setGiftCardCode(e.target.value.toUpperCase())}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && giftCardCode.trim() && !isProcessing) {
                        e.preventDefault();
                        const matched = giftCards.find(
                          (g) => g.code.toUpperCase() === giftCardCode.trim().toUpperCase() && g.is_active
                        );
                        if (matched && matched.current_balance >= finalTotal) {
                          handleConfirmPayment();
                        } else if (!matched) {
                          setErrorMessage('Ongeldige of niet-gevonden cadeaubon.');
                        } else {
                          setErrorMessage(`Onvoldoende saldo op cadeaubon (${euro(matched.current_balance)}).`);
                        }
                      }
                    }}
                    placeholder="Scan barcode of typ code (bijv. GC-...)..."
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm font-mono text-purple-300 focus:outline-none focus:border-purple-400 uppercase"
                  />
                </div>
                {scannedCard && (
                  <div className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${
                    scannedCard.is_active && scannedCard.current_balance >= finalTotal
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                  }`}>
                    <span>Gevonden: <strong>{scannedCard.code}</strong></span>
                    <span className="font-mono font-black">Saldo: {euro(scannedCard.current_balance)}</span>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Error Message */}
          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{errorMessage}</span>
            </div>
          )}
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-5 py-3.5 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400">
            <span>Totaal te betalen:</span>
            <strong className="text-base font-black font-mono text-emerald-400">{euro(finalTotal)}</strong>
          </div>

          <div className="flex gap-3 flex-1 sm:flex-initial sm:min-w-[380px]">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 px-4 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
            >
              Annuleren
            </button>
            
            <button
              type="button"
              disabled={isProcessing || Boolean(waitingCashRequest) || (paymentMethod === 'workpay' && werkpayMode === 'terminal' && terminalCloudWaiting && (!wpCardUid.trim() || !wpPin.trim()))}
              onClick={handleConfirmPayment}
              className={`flex-[2] py-3 px-6 rounded-xl text-sm font-black flex items-center justify-center gap-2 transition-all shadow-lg ${
                isProcessing || Boolean(waitingCashRequest) || (paymentMethod === 'workpay' && werkpayMode === 'terminal' && terminalCloudWaiting && (!wpCardUid.trim() || !wpPin.trim()))
                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-emerald-500/20 active:translate-y-0.5'
              }`}
            >
              {isProcessing ? (
                <span>Bezig met verwerken...</span>
              ) : waitingCashRequest ? (
                <span>Wachten op medewerker...</span>
              ) : paymentMethod === 'workpay' && werkpayMode === 'terminal' && terminalCloudWaiting && (!wpCardUid.trim() || !wpPin.trim()) ? (
                <span>Wachten op Pas &amp; PIN op terminal...</span>
              ) : (
                <>
                  <span>{paymentMethod === 'cash' && !isAuthorizedCashier ? 'Verstuur Verzoek naar Medewerker' : `Betaling Bevestigen (${euro(finalTotal)})`}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </div>

      </div>

      {/* Cash Approval Modal */}
      {showCashApprovalModal && (
        <CashApprovalModal
          orderNo={orderNo}
          totalAmount={finalTotal}
          onApprove={handleCashApproved}
          onCancel={() => setShowCashApprovalModal(false)}
        />
      )}

      {/* DIY Terminal Modal */}
      {showDiyTerminalModal && (
        <DiyTerminalModal
          onClose={() => setShowDiyTerminalModal(false)}
          onSimulateCardScan={async (uid, pin) => {
            setWpCardUid(uid);
            setWpPin(pin);
            setShowDiyTerminalModal(false);
            await executeTerminalCheckout(uid, pin);
          }}
        />
      )}

      {/* Loyalty Rewards Modal */}
      {showLoyaltyRewardsModal && activeLoyaltyCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-amber-500/40 w-full max-w-md rounded-3xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Gift className="w-5 h-5 text-amber-400" />
                <h3 className="font-black text-sm text-white">WerkLoyalty Beloningen</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowLoyaltyRewardsModal(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center justify-between text-xs">
              <div>
                <span className="font-bold text-white block">{activeLoyaltyCustomer.name}</span>
                <span className="text-amber-300 font-mono text-[11px]">📱 {activeLoyaltyCustomer.phone}</span>
              </div>
              <span className="font-mono font-black text-amber-400 text-sm">
                🪙 {activeLoyaltyCustomer.coins} Coins
              </span>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1 custom-scrollbar">
              {loyaltyRewards.map(reward => {
                const canAfford = activeLoyaltyCustomer.coins >= reward.coinsCost;
                return (
                  <div
                    key={reward.id}
                    className={`p-3 rounded-2xl border flex items-center justify-between transition ${
                      canAfford
                        ? 'bg-slate-950 border-amber-500/30 hover:border-amber-400'
                        : 'bg-slate-950/50 border-slate-800 opacity-60'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">{reward.emoji}</span>
                      <div>
                        <div className="font-bold text-xs text-white">{reward.title}</div>
                        <div className="text-[10px] text-slate-400">{reward.description}</div>
                        <div className="text-[10px] font-mono font-bold text-amber-400 mt-0.5">
                          🪙 {reward.coinsCost} WerkCoins
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => {
                        const result = redeemRewardForCustomer(activeLoyaltyCustomer.phone, reward);
                        if (result.error || !result.customer || !result.voucher) {
                          showToast(result.error || 'Kon beloning niet inwisselen.', 'warning');
                          return;
                        }
                        setActiveLoyaltyCustomer(result.customer);
                        const applyRes = applyCouponCode(result.voucher.code);
                        if (applyRes.success) {
                          setErrorMessage('');
                          showToast(`${reward.emoji} ${reward.title} toegevoegd aan bestelling! (${result.voucher.code})`, 'success');
                          try { AudioFX.chime(); } catch {}
                        } else {
                          showToast(
                            `Voucher ${result.voucher.code} opgeslagen op account (${applyRes.message})`,
                            'warning'
                          );
                        }
                        setShowLoyaltyRewardsModal(false);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black transition ${
                        canAfford
                          ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {canAfford ? 'Inwisselen' : 'Te weinig Coins'}
                    </button>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowLoyaltyRewardsModal(false)}
              className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl text-xs transition"
            >
              Sluiten
            </button>
          </div>
        </div>
      )}

      {/* Create Loyalty Customer Modal */}
      {showCreateLoyaltyModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 w-full max-w-sm rounded-3xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-amber-400" />
                <h3 className="font-black text-sm text-white">Nieuwe WerkLoyalty Klant</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateLoyaltyModal(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 font-semibold block mb-1">
                  Volledige Naam
                </label>
                <input
                  type="text"
                  value={newCustNameInput}
                  onChange={e => setNewCustNameInput(e.target.value)}
                  placeholder="bijv. Jan Jansen"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 font-semibold block mb-1">
                  Mobiel Telefoonnummer
                </label>
                <input
                  type="text"
                  value={newCustPhoneInput}
                  onChange={e => setNewCustPhoneInput(e.target.value)}
                  placeholder="bijv. 0612345678"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 font-semibold block mb-1">
                  NFC Pas UID (Optioneel)
                </label>
                <input
                  type="text"
                  value={newCustUidInput}
                  onChange={e => setNewCustUidInput(e.target.value.toUpperCase())}
                  placeholder="bijv. 04A1B2C3"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-cyan-300 font-mono focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-[11px] text-amber-300 font-bold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Inclusief +50 Gratis Welkomst-WerkCoins bij aanmelding!</span>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateLoyaltyModal(false)}
                className="flex-1 py-2.5 bg-slate-800 text-slate-300 font-bold rounded-xl text-xs hover:bg-slate-700 transition"
              >
                Annuleren
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!newCustPhoneInput.trim()) {
                    setErrorMessage('Voer een mobiel telefoonnummer in.');
                    return;
                  }
                  const nameToUse = newCustNameInput.trim() || 'Vaste Klant';
                  const newCust = registerLoyaltyCustomer(
                    nameToUse,
                    newCustPhoneInput.trim(),
                    undefined,
                    newCustUidInput.trim() || undefined
                  );
                  setActiveLoyaltyCustomer(newCust);
                  setShowCreateLoyaltyModal(false);
                  setNewCustNameInput('');
                  setNewCustPhoneInput('');
                  setNewCustUidInput('');
                  setErrorMessage('');
                }}
                className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-xs transition"
              >
                Opslaan &amp; Koppelen
              </button>
            </div>
          </div>
        </div>
      )}

      {loyaltyNfcMode && (
        <LoyaltyNfcModal
          mode={loyaltyNfcMode}
          customer={loyaltyNfcMode === 'link' ? activeLoyaltyCustomer : null}
          onClose={() => setLoyaltyNfcMode(null)}
          onCustomerFound={(cust) => {
            setActiveLoyaltyCustomer(cust);
            setLoyaltyFeedback('');
          }}
          onCustomerUpdated={(updated) => {
            setActiveLoyaltyCustomer(updated);
          }}
        />
      )}

    </div>
  );
};
