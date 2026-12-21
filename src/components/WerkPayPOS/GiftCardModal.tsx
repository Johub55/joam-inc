import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { euro } from '../../services/store';
import { AudioFX } from '../../services/audio';
import { generateGiftCardCode } from '../../services/discountService';
import { showToast } from '../../services/appToast';
import { useBarcodeScanner } from '../../hooks/useBarcodeScanner';
import { BarcodeGraphic } from './BarcodeGraphic';
import { 
  Gift, 
  X, 
  Sparkles, 
  CreditCard, 
  Check, 
  Copy, 
  Send, 
  QrCode, 
  ShoppingBag, 
  Plus, 
  HeartHandshake,
  Search,
  Receipt,
  Printer,
  Barcode,
  Lock,
  Wallet,
  Banknote,
  AlertCircle,
  Loader2
} from 'lucide-react';

interface GiftCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSearchCode?: string | null;
}

export const GiftCardModal: React.FC<GiftCardModalProps> = ({ isOpen, onClose, initialSearchCode }) => {
  const {
    giftCards,
    purchaseGiftCard,
    topUpGiftCard,
    printGiftCardReceipt,
    currentBankAccount,
    currentPosUser,
    user,
    setAppMode
  } = useApp();

  const canManageGiftCards = Boolean(
    currentPosUser &&
    !currentPosUser.is_terminal_locked &&
    currentPosUser.username !== 'bestel_kassa' &&
    currentPosUser.username !== 'klant' &&
    currentPosUser.username !== 'rpi' &&
    (currentPosUser.is_admin ||
      currentPosUser.perms?.includes('manager') ||
      currentPosUser.perms?.includes('coupons_giftcards'))
  );

  const [activeTab, setActiveTab] = useState<'order' | 'check' | 'all'>('order');
  const [selectedAmount, setSelectedAmount] = useState<number>(25);
  const [customAmount, setCustomAmount] = useState<string>('');
  const [recipientName, setRecipientName] = useState<string>('');
  const [recipientPhone, setRecipientPhone] = useState<string>('');
  const [senderName, setSenderName] = useState<string>(user?.name || currentBankAccount?.account_holder || 'Werkdonalds Vriend');
  const [message, setMessage] = useState<string>('Eet smakelijk bij Werkdonalds! 🍔🍟');
  const [paymentMethod, setPaymentMethod] = useState<'workpay' | 'cash_counter'>('workpay');
  const [counterPaymentConfirmed, setCounterPaymentConfirmed] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [orderError, setOrderError] = useState<string>('');

  const [createdCard, setCreatedCard] = useState<{
    code: string;
    amount: number;
    recipient: string;
    sender: string;
    message: string;
    paymentLabel: string;
  } | null>(null);

  const [searchCode, setSearchCode] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    if (activeTab === 'all' && !canManageGiftCards) {
      setActiveTab('order');
    }
  }, [activeTab, canManageGiftCards]);

  useEffect(() => {
    if (!canManageGiftCards && paymentMethod === 'cash_counter') {
      setPaymentMethod('workpay');
      setCounterPaymentConfirmed(false);
    }
  }, [canManageGiftCards, paymentMethod]);

  useEffect(() => {
    if (isOpen && initialSearchCode) {
      setActiveTab('check');
      setCreatedCard(null);
      setSearchCode(initialSearchCode.trim().toUpperCase());
    }
  }, [isOpen, initialSearchCode]);

  const handleBarcodeLookup = (rawScanned: string) => {
    const clean = rawScanned.trim().toUpperCase();
    if (!clean) return;
    setActiveTab('check');
    setCreatedCard(null);
    setSearchCode(clean);
    const match = giftCards.find((g) => g.code.toUpperCase() === clean);
    try {
      if (match) AudioFX.success();
      else AudioFX.beep();
    } catch {}
    if (match) {
      showToast(`🎁 Cadeaubon ${match.code} gescand — Saldo: ${euro(match.current_balance)}`, 'success');
    } else {
      showToast(`Code "${clean}" gescand — geen cadeaukaart gevonden.`, 'warning');
    }
  };

  useBarcodeScanner({
    enabled: isOpen,
    onScan: handleBarcodeLookup,
  });

  if (!isOpen) return null;

  const finalOrderAmount = customAmount ? parseFloat(customAmount) || 0 : selectedAmount;
  const hasEnoughWerkPay = Boolean(
    currentBankAccount && (currentBankAccount.is_admin || currentBankAccount.balance >= finalOrderAmount)
  );
  const canSubmitOrder =
    finalOrderAmount >= 5 &&
    finalOrderAmount <= 500 &&
    !isSubmitting &&
    (paymentMethod === 'workpay'
      ? hasEnoughWerkPay
      : canManageGiftCards && counterPaymentConfirmed);

  const handleOrderGiftCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderError('');
    if (isNaN(finalOrderAmount) || finalOrderAmount < 5 || finalOrderAmount > 500) {
      setOrderError('Kies een cadeaukaart waarde tussen € 5,00 en € 500,00.');
      return;
    }

    const newCode = generateGiftCardCode();
    setIsSubmitting(true);
    try {
      const res = await purchaseGiftCard({
        code: newCode,
        amount: finalOrderAmount,
        paymentMethod,
        senderName: senderName.trim() || 'Werkdonalds Fan',
        recipientName: recipientName.trim() || 'Lover of Burgers',
        recipientPhone: recipientPhone.trim() || undefined,
        message: message.trim(),
        counterPaymentConfirmed
      });

      if (!res.success || !res.code) {
        setOrderError(res.message || 'Cadeaukaart kon niet worden afgerekend.');
        AudioFX.beep();
        showToast(res.message || 'Betaling mislukt.', 'error');
        return;
      }

      setCreatedCard({
        code: res.code,
        amount: finalOrderAmount,
        recipient: recipientName.trim() || 'Lover of Burgers',
        sender: senderName.trim() || 'Werkdonalds Fan',
        message: message.trim(),
        paymentLabel:
          paymentMethod === 'workpay'
            ? `Betaald via WerkPay (@${currentBankAccount?.username || ''})`
            : 'Contant / Pin ontvangen aan balie'
      });
      setCounterPaymentConfirmed(false);

      AudioFX.success();
      showToast(res.message, 'success');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    showToast('Code gekopieerd naar klembord!', 'info');
    setTimeout(() => setCopied(false), 2000);
  };

  const foundCard = giftCards.find(g => g.code.toUpperCase() === searchCode.trim().toUpperCase());

  return (
    <div className="fixed inset-0 z-[10000] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 animate-fadeIn">
      <div className="bg-slate-900 border-2 border-amber-500/50 rounded-3xl max-w-xl w-full p-5 sm:p-6 space-y-5 shadow-2xl relative max-h-[95vh] overflow-y-auto">
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-500 to-yellow-400 text-slate-950 flex items-center justify-center text-2xl font-black shadow-lg shadow-amber-500/20">
              🎁
            </div>
            <div>
              <h2 className="font-black text-lg text-white uppercase tracking-tight flex items-center gap-2">
                <span>Werkdonalds Cadeaukaart</span>
                <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-mono border border-amber-500/30">
                  GIFT CARDS
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Bestel of check digitale cadeaukaarten voor vrienden & collega’s
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex bg-slate-950 p-1 rounded-2xl border border-slate-800 text-xs font-bold gap-1">
          <button
            type="button"
            onClick={() => { setActiveTab('order'); setCreatedCard(null); }}
            className={`flex-1 py-2 rounded-xl flex items-center justify-center gap-1 transition ${
              activeTab === 'order' ? 'bg-amber-400 text-slate-950 font-black shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Bestellen</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('check')}
            className={`flex-1 py-2 rounded-xl flex items-center justify-center gap-1 transition ${
              activeTab === 'check' ? 'bg-amber-400 text-slate-950 font-black shadow' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Check Saldo</span>
          </button>
          {canManageGiftCards && (
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`flex-1 py-2 rounded-xl flex items-center justify-center gap-1 transition ${
                activeTab === 'all' ? 'bg-amber-400 text-slate-950 font-black shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Alle Cards ({giftCards.length})</span>
            </button>
          )}
        </div>

        {/* 1. ORDER TAB */}
        {activeTab === 'order' && !createdCard && (
          <form onSubmit={handleOrderGiftCard} className="space-y-4">
            
            {/* Amount Selection */}
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-2">
                Kies Cadeaukaart Waarde:
              </label>
              <div className="grid grid-cols-4 gap-2">
                {[10, 25, 50, 75].map(amt => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => { setSelectedAmount(amt); setCustomAmount(''); }}
                    className={`py-2.5 rounded-xl font-black text-sm border transition ${
                      selectedAmount === amt && !customAmount
                        ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-md shadow-amber-400/20'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {euro(amt)}
                  </button>
                ))}
              </div>

              <div className="mt-2.5">
                <input
                  type="number"
                  placeholder="Of typ eigen bedrag (€)..."
                  value={customAmount}
                  onChange={e => {
                    setCustomAmount(e.target.value);
                    if (e.target.value) setSelectedAmount(parseFloat(e.target.value) || 0);
                  }}
                  min="5"
                  max="500"
                  step="0.5"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {/* Recipient & Sender */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-300">Voor wie is het? (Ontvanger)</label>
                <input
                  type="text"
                  placeholder="Bijv. Lucas de Jong"
                  value={recipientName}
                  onChange={e => setRecipientName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>
              <div className="space-y-1">
                <label className="font-bold text-slate-300">Van wie? (Afzender)</label>
                <input
                  type="text"
                  placeholder="Jouw naam"
                  value={senderName}
                  onChange={e => setSenderName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {/* Personal Message */}
            <div className="space-y-1 text-xs">
              <label className="font-bold text-slate-300">Persoonlijk Berichtje:</label>
              <input
                type="text"
                placeholder="Bijv. Gefeliciteerd met je verjaardag! 🍔"
                value={message}
                onChange={e => setMessage(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
            </div>

            {/* Visual Preview */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-600 via-yellow-500 to-amber-700 text-slate-950 shadow-xl space-y-3 relative overflow-hidden">
              <div className="flex justify-between items-start">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider opacity-80 block">
                    Werkdonalds Gift Card
                  </span>
                  <span className="text-xl font-black font-mono">
                    {euro(customAmount ? parseFloat(customAmount) || 0 : selectedAmount)}
                  </span>
                </div>
                <span className="text-2xl">🍔</span>
              </div>

              <div className="text-xs font-semibold">
                <p className="line-clamp-1 italic">"{message || 'Geniet van heerlijke gerechten!'}"</p>
                <p className="text-[11px] opacity-80 mt-1">Voor: {recipientName || 'Klant'}</p>
              </div>

              <div className="pt-2 border-t border-slate-950/20 flex justify-between items-center text-[10px] font-mono font-bold opacity-75">
                <span>Direct inwisselbaar aan de kassa & kiosk</span>
                <span>⭐⭐⭐⭐⭐</span>
              </div>
            </div>

            {/* Payment Method (Required!) */}
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-white flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Betaling vereist vóór activatie</span>
                </span>
                <span className="text-xs font-mono font-black text-amber-300">
                  {euro(finalOrderAmount)}
                </span>
              </div>

              {canManageGiftCards && (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('workpay');
                      setOrderError('');
                    }}
                    className={`py-2 px-3 rounded-xl font-bold border flex items-center justify-center gap-1.5 transition ${
                      paymentMethod === 'workpay'
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>WerkPay Saldo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('cash_counter');
                      setOrderError('');
                    }}
                    className={`py-2 px-3 rounded-xl font-bold border flex items-center justify-center gap-1.5 transition ${
                      paymentMethod === 'cash_counter'
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Banknote className="w-3.5 h-3.5" />
                    <span>Balie (Contant/Pin)</span>
                  </button>
                </div>
              )}

              {paymentMethod === 'workpay' ? (
                currentBankAccount ? (
                  <div className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    hasEnoughWerkPay
                      ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
                      : 'bg-rose-950/30 border-rose-500/40 text-rose-200'
                  }`}>
                    <div>
                      <div className="font-bold text-white">
                        {currentBankAccount.account_holder} (@{currentBankAccount.username})
                      </div>
                      <div className="text-[11px] opacity-80">
                        {hasEnoughWerkPay
                          ? 'Bedrag wordt direct van je WerkPay saldo afgeschreven.'
                          : 'Onvoldoende saldo om deze cadeaukaart te betalen.'}
                      </div>
                    </div>
                    <span className="font-mono font-black text-sm">
                      {currentBankAccount.is_admin ? '€ ∞' : euro(currentBankAccount.balance)}
                    </span>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-500/40 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-start gap-2 text-amber-200">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                      <span>Log eerst in bij WerkPay Bank om een cadeaukaart af te rekenen.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        setAppMode('werkpay');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[11px] whitespace-nowrap"
                    >
                      Naar WerkPay
                    </button>
                  </div>
                )
              ) : (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-900 border border-emerald-500/30 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={counterPaymentConfirmed}
                    onChange={e => setCounterPaymentConfirmed(e.target.checked)}
                    className="mt-0.5 accent-emerald-400"
                  />
                  <span>
                    Ik bevestig dat de klant <strong className="text-emerald-300">{euro(finalOrderAmount)}</strong> contant of via pin aan de balie heeft betaald.
                  </span>
                </label>
              )}

              {orderError && (
                <p className="text-xs font-bold text-rose-300 bg-rose-500/15 border border-rose-500/30 p-2.5 rounded-xl">
                  {orderError}
                </p>
              )}
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={!canSubmitOrder}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-300 hover:to-yellow-300 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-black text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-xl shadow-amber-400/20 active:scale-95 transition"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>
                {paymentMethod === 'workpay'
                  ? `Betaal met WerkPay & Activeer (${euro(finalOrderAmount)})`
                  : `Bevestig Baliebetaling & Activeer (${euro(finalOrderAmount)})`}
              </span>
            </button>
          </form>
        )}

        {/* 2. ORDER CONFIRMATION / CREATED CARD */}
        {activeTab === 'order' && createdCard && (
          <div className="space-y-4 animate-fadeIn">
            <div className="p-6 rounded-3xl bg-gradient-to-tr from-amber-500 via-yellow-400 to-amber-600 text-slate-950 shadow-2xl space-y-4 text-center">
              <span className="text-4xl">🎉</span>
              <div>
                <h3 className="text-xl font-black uppercase tracking-tight">
                  Cadeaukaart Klaar voor Gebruik!
                </h3>
                <p className="text-xs font-semibold text-slate-900 mt-0.5">
                  Waarde: <strong className="text-lg">{euro(createdCard.amount)}</strong>
                </p>
                <p className="text-[11px] font-bold text-emerald-950 mt-1">
                  ✓ {createdCard.paymentLabel}
                </p>
              </div>

              <div className="p-3.5 bg-slate-950 text-white rounded-2xl border-2 border-slate-900 font-mono text-center space-y-2">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">Jouw Cadeaukaart Code &amp; Barcode</span>
                <span className="text-xl font-black text-amber-300 tracking-wider block">
                  {createdCard.code}
                </span>
                <div className="rounded-xl overflow-hidden bg-white p-1.5">
                  <BarcodeGraphic code={createdCard.code} compact showText={false} />
                </div>
              </div>

              <p className="text-xs text-slate-900 italic">
                "{createdCard.message}" — Van {createdCard.sender}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  printGiftCardReceipt({
                    code: createdCard.code,
                    current_balance: createdCard.amount,
                    initial_balance: createdCard.amount,
                    recipient_name: createdCard.recipient,
                    sender_name: createdCard.sender,
                    message: createdCard.message,
                  })
                }
                className="flex-1 min-w-[160px] py-2.5 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs flex items-center justify-center gap-2 transition shadow-lg shadow-cyan-500/20"
              >
                <Printer className="w-4 h-4" />
                <span>Print Cadeaubon</span>
              </button>
              <button
                type="button"
                onClick={() => handleCopy(createdCard.code)}
                className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center justify-center gap-2 border border-slate-700 transition"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Gekopieerd!' : 'Kopieer'}</span>
              </button>
              <button
                type="button"
                onClick={() => { setCreatedCard(null); setRecipientName(''); }}
                className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition"
              >
                Nog een bestellen
              </button>
            </div>
          </div>
        )}

        {/* 3. CHECK SALDO TAB */}
        {activeTab === 'check' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-300 flex items-center justify-between gap-2">
                <span>Scan Barcode of Voer Cadeaukaart Code in:</span>
                <span className="text-[10px] font-semibold text-cyan-300 flex items-center gap-1">
                  <Barcode className="w-3.5 h-3.5" />
                  <span>USB-scanner actief</span>
                </span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  autoFocus
                  placeholder="Scan barcode of typ code (bijv. GC-8932-XXXX)..."
                  value={searchCode}
                  onChange={e => setSearchCode(e.target.value.toUpperCase())}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && searchCode.trim()) {
                      e.preventDefault();
                      handleBarcodeLookup(searchCode);
                    }
                  }}
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white font-mono placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {foundCard ? (
              <div className="p-4 rounded-2xl bg-slate-950 border border-emerald-500/50 space-y-3 animate-fadeIn">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                    <Check className="w-4 h-4" /> Actieve Cadeaukaart
                  </span>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-bold">
                    {foundCard.code}
                  </span>
                </div>

                <div className="flex items-baseline justify-between pt-1">
                  <span className="text-xs text-slate-400">Beschikbaar Saldo:</span>
                  <span className="text-2xl font-black font-mono text-emerald-400">
                    {euro(foundCard.current_balance)}
                  </span>
                </div>

                <div className="rounded-xl overflow-hidden bg-white p-1.5">
                  <BarcodeGraphic code={foundCard.code} compact />
                </div>

                <div className="text-[11px] text-slate-400 border-t border-slate-800 pt-2 flex justify-between items-center gap-2">
                  <span>Oorspronkelijk: {euro(foundCard.initial_balance)} · {foundCard.is_active ? 'Geldig' : 'Inactief'}</span>
                  <button
                    type="button"
                    onClick={() => printGiftCardReceipt(foundCard)}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5 transition"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Cadeaubon</span>
                  </button>
                </div>
              </div>
            ) : searchCode.trim() ? (
              <div className="p-4 rounded-2xl bg-slate-950 border border-rose-500/30 text-center text-xs text-slate-400 space-y-1">
                <p className="text-rose-400 font-bold">Geen actieve cadeaukaart gevonden met deze code.</p>
                <p className="text-[11px] text-slate-500">Controleer de code of scan de barcode opnieuw.</p>
              </div>
            ) : (
              <div className="p-6 rounded-2xl bg-slate-950/60 border border-slate-800/80 text-center text-xs text-slate-400 space-y-1">
                <p>Scan met je USB barcode scanner of vul de code van de cadeaukaart in.</p>
              </div>
            )}
          </div>
        )}

        {/* 4. ALLE CARDS & PRIVÉ TAB (alleen bevoegd personeel) */}
        {activeTab === 'all' && canManageGiftCards && (
          <div className="space-y-3 animate-fadeIn">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-300">Overzicht Huidige Cadeaukaarten</span>
              <span className="text-slate-400 font-mono text-[11px]">{giftCards.length} Kaarten Totaal</span>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {giftCards.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 bg-slate-950 rounded-2xl border border-slate-800">
                  Nog geen cadeaukaarten aanwezig. Maak er een aan via 'Bestellen'.
                </div>
              ) : (
                giftCards.map(card => {
                  const isPriv = card.is_private || card.notes?.includes('Privé') || card.code.startsWith('PRV');
                  return (
                    <div key={card.id} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between text-xs hover:border-slate-700 transition">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-black text-amber-300 text-sm">{card.code}</span>
                          {isPriv && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded font-black bg-purple-500/20 text-purple-300 border border-purple-500/30">
                              🔒 Privé Card
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCopy(card.code)}
                            className="text-[10px] text-slate-400 hover:text-white underline font-mono"
                          >
                            [Kopieer Code]
                          </button>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Huidig Saldo: <strong className="text-emerald-400 font-extrabold">{euro(card.current_balance)}</strong> (Start: {euro(card.initial_balance)})
                        </div>
                        {(card.recipient_name || card.sender_name) && (
                          <div className="text-[10px] text-slate-500 italic">
                            Aan: {card.recipient_name || 'Klant'} {card.sender_name ? `• Van: ${card.sender_name}` : ''}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => printGiftCardReceipt(card)}
                          className="px-2.5 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/30 font-bold text-xs inline-flex items-center gap-1 transition"
                          title="Cadeaubon printen op bonprinter"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Print</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => topUpGiftCard(card.id, 10)}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold text-xs"
                          title="Saldo +€10"
                        >
                          +€10
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
