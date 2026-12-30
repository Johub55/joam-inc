import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { euro } from '../../services/store';
import { Product, ProductOption, Coupon, GiftCard, PosUser, ReceiptPrinterConfig } from '../../types';
import {
  RECEIPT_SIZE_LIST,
  getNetworkPrinterBridgeCommand,
  getNetworkPrinterBridgeScript,
  normalizeReceiptPrinterConfig,
  parseNetworkTarget,
  receiptPrinter
} from '../../services/receiptPrinter';
import {
  FOOD_PHOTO_PRESETS,
  getProductImagePresentation,
  getProductPhoto,
  isCustomProductPhotoUrl,
  requestAiProductImage
} from '../../services/productImages';
import { DiyTerminalModal } from './DiyTerminalModal';
import { SecurityOtaTab } from './SecurityOtaTab';
import { CustomerRatingsPanel, SecurityOverviewPanel, OrderArchivePanel } from './ManagerInsightsPanels';
import { OpsTrustedDevicesPanel } from './OpsTrustedDevicesPanel';
import { isJoasUser, userHasManagerPerm } from '../../services/securityPrefs';
import { RemoteMonitorModal } from './RemoteMonitorModal';
import { LinkCardModal } from './LinkCardModal';
import { LoyaltyNfcModal } from './LoyaltyNfcModal';
import { UidManagerPanel } from './UidManagerPanel';
import { VipWerkPaySubscriptionModal } from './VipWerkPaySubscriptionModal';
import { ProductOptionsEditor } from './ProductOptionsEditor';
import { TwoFactorSetupModal } from '../TwoFactorSetupModal';
import { TwoFactorChallengeModal } from '../TwoFactorChallengeModal';
import { generateTotpCode, verifyTotpCode } from '../../services/totp';
import { showToast } from '../../services/appToast';
import { AudioFX } from '../../services/audio';
import { ensureAdminServerSession } from '../../services/firebase';
import { useBarcodeScanner } from '../../hooks/useBarcodeScanner';
import { ALLERGEN_OPTIONS, normalizeAllergens } from '../../services/allergens';
import { getUserRoleBadge } from '../../services/deliveryProximity';
import { 
  getLoyaltyCustomers, 
  saveLoyaltyCustomers, 
  registerLoyaltyCustomer, 
  subscribeVipClub, 
  issueVoucherForCustomer, 
  getLoyaltyCustomerNfcUids,
  getLoyaltyRewards,
  saveLoyaltyRewards,
  resetLoyaltyRewards,
  LOYALTY_REWARDS_EVENT,
  LoyaltyCustomer,
  LoyaltyReward
} from '../../services/loyalty';
import { savePosSettingsToFirestore } from '../../services/firestoreSync';
import { 
  getNewsConfig, 
  saveNewsConfig, 
  NewsTickerConfig 
} from '../../services/newsService';
import { 
  BarChart3, 
  FileText, 
  Download, 
  Power, 
  Plus, 
  Edit3, 
  Trash2, 
  Flame, 
  ShieldCheck, 
  Key, 
  Tag, 
  Gift, 
  RotateCcw,
  X,
  Printer,
  Lock,
  Check,
  Radio,
  Sliders,
  AlertCircle,
  Database,
  Cpu,
  Crown,
  UserCheck,
  Coins,
  Link2,
  Sparkles,
  ShieldAlert,
  Laptop,
  Smartphone,
  Unlock,
  Zap,
  Tv,
  Usb,
  Bluetooth,
  Cable,
  Receipt,
  RefreshCw,
  Users,
  Wifi,
  CheckCircle2,
  Scissors,
  Copy,
  Terminal,
  Globe,
  Barcode,
  Monitor,
  Eye,
  Star,
  Archive
} from 'lucide-react';

const COMMON_POS_EMOJIS = ['🍔', '🍟', '🥤', '🍦', '🍩', '🧇', '🍕', '🌮', '🥩', '🍱', '☕', '🧁', '🍪', '🍎', '🥗', '🥘', '🥡', '🍴', '🍳', '🛑', '⚠️', '🚨', '🚫', '⛔', '🔧', '⚙️', '💻', '📢', '🔥', '✨', '💎', '👑', '✅', '❌'];

const QuickEmojiSelector: React.FC<{ onSelect: (emoji: string) => void; current?: string }> = ({ onSelect, current }) => {
  return (
    <div className="flex flex-wrap gap-1 p-2 bg-slate-900/50 border border-slate-800 rounded-xl max-h-32 overflow-y-auto custom-scrollbar">
      {COMMON_POS_EMOJIS.map(emoji => (
        <button
          key={emoji}
          type="button"
          onClick={() => onSelect(emoji)}
          className={`w-8 h-8 flex items-center justify-center rounded-lg hover:bg-slate-800 transition-colors text-lg ${current === emoji ? 'bg-blue-600/30 border border-blue-500/50 ring-1 ring-blue-500/30' : 'border border-transparent'}`}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
};

const USER_THEME_OPTIONS = [
  { id: 'bg-slate-950', label: 'Standaard Donker', swatch: 'bg-slate-800 border-slate-500' },
  { id: 'bg-blue-950', label: 'Werkdonalds Blauw', swatch: 'bg-blue-700 border-blue-400' },
  { id: 'bg-amber-950', label: 'Koekploeg Goud', swatch: 'bg-amber-600 border-amber-300' },
  { id: 'bg-emerald-950', label: 'Emerald Groen', swatch: 'bg-emerald-700 border-emerald-400' },
  { id: 'bg-purple-950', label: 'Paars Luxe', swatch: 'bg-purple-700 border-purple-400' },
  { id: 'bg-rose-950', label: 'Rood Accent', swatch: 'bg-rose-700 border-rose-400' }
];

const ShiftElapsedBadge: React.FC<{ clockInTime: number }> = React.memo(({ clockInTime }) => {
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const elapsedSec = Math.max(0, Math.floor((now - clockInTime) / 1000));
  const hrs = Math.floor(elapsedSec / 3600);
  const mins = Math.floor((elapsedSec % 3600) / 60);
  const secs = elapsedSec % 60;
  const durationStr = `${hrs > 0 ? `${hrs}u ` : ''}${mins}m ${secs}s`;
  return (
    <span className="text-[10px] font-mono font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-md">
      ⏱️ {durationStr}
    </span>
  );
});

export const ManagerScreen: React.FC = () => {
  const {
    currentPosUser,
    orders,
    products,
    totalExpenses,
    orderStopActive,
    orderStopText,
    orderStopConfig,
    customBranding,
    updateCustomBranding,
    managerOverride,
    activateManagerOverride,
    deactivateManagerOverride,
    setOrderStopActiveWithText,
    toggleOrderStop,
    pickupClosed,
    togglePickupClosed,
    giftCards,
    createGiftCard,
    topUpGiftCard,
    deleteGiftCard,
    printGiftCardReceipt,
    coupons,
    createCoupon,
    toggleCouponActive,
    createProduct,
    updateProduct,
    deleteProduct,
    toggleProductSale,
    resetProductsToDefault,
    syncProducts,
    posUsers,
    createPosUser,
    updatePosUser,
    deletePosUser,
    canAccess,
    blockedDevices,
    blockDeviceOrIp,
    unblockDeviceOrIp,
    blockAllOtherDevices,
    activeSessions,
    clientIp,
    deviceId,
    masterPin,
    verifyMasterPin,
    updateMasterPin,
    banAndSuspendUser,
    unbanUser,
    toggleShadowbanUser,
    disable2FAForUser,
    tablesFrozen,
    toggleTablesFrozen,
    saveDisasterRecoverySnapshot,
    restoreDisasterRecoverySnapshot,
    auditLogs,
    logAuditAction,
    receiptPrinterConfig,
    updateReceiptPrinterConfig,
    printerConnectionInfo,
    localPrinterHardware,
    printerHosts,
    activePrinterHost,
    scanAndSyncPrinterHost,
    setActiveReceiptOrder,
    printOrderSmart,
    setPosScreen,
    brandProducts,
    setRealRestaurantMode,
    clearRealRestaurantProducts,
    verifyPosUserSecretAsync
  } = useApp();

  const isJoas = currentPosUser?.username?.trim().toLowerCase() === 'joas';
  const isRealRestaurant = Boolean(customBranding?.realRestaurantMode);
  const activeMenuProducts = isRealRestaurant ? brandProducts : products;

  // Master PIN Security Modal State & 2FA Setup State
  const [setup2FAUser, setSetup2FAUser] = useState<string | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState<boolean>(false);
  const [pinModalTitle, setPinModalTitle] = useState<string>('');
  const [pinModalInput, setPinModalInput] = useState<string>('');
  const [pinModalAction, setPinModalAction] = useState<(() => void) | null>(null);
  const [showEditMasterPinModal, setShowEditMasterPinModal] = useState<boolean>(false);
  const [newMasterPinVal, setNewMasterPinVal] = useState<string>('');
  const [remoteMonitorTarget, setRemoteMonitorTarget] = useState<string | null>(null);
  const [showRemoteMonitorModal, setShowRemoteMonitorModal] = useState<boolean>(false);

  // Bestelstop Customization & Live Preview States
  const [showBestelstopModal, setShowBestelstopModal] = useState<boolean>(false);
  const [selectedBestelstopTemplate, setSelectedBestelstopTemplate] = useState<string>('drukte');
  const [customBestelstopText, setCustomBestelstopText] = useState<string>(orderStopText || '');
  
  // New Layout States
  const [stopTitle, setStopTitle] = useState<string>(orderStopConfig?.title || 'Tijdelijk geen bestellingen');
  const [stopTheme, setStopTheme] = useState<string>(orderStopConfig?.theme || 'rose');
  const [stopShowClock, setStopShowClock] = useState<boolean>(orderStopConfig?.showClock ?? true);
  const [stopShowNews, setStopShowNews] = useState<boolean>(orderStopConfig?.showNews ?? true);
  const [stopBlockPickup, setStopBlockPickup] = useState<boolean>(orderStopConfig?.blockPickup ?? true);
  const [stopIcon, setStopIcon] = useState<string>(orderStopConfig?.icon || '🛑');

  // Branding Customization States
  const [brandName, setBrandName] = useState<string>(customBranding?.storeName || 'Werkdonalds');
  const [brandTagline, setBrandTagline] = useState<string>(customBranding?.tagline || 'Vers Bereid • Snelle Kassa & Keuken');
  const [brandEmoji, setBrandEmoji] = useState<string>(customBranding?.logoEmoji || '🍔');
  const [brandColor, setBrandColor] = useState<string>(customBranding?.primaryColor || '#2563eb');
  const [brandGradient, setBrandGradient] = useState<string>(customBranding?.headerGradient || 'from-blue-600 via-blue-500 to-cyan-400');
  const [useCustomBranding, setUseCustomBranding] = useState<boolean>(customBranding?.useCustomBranding ?? false);
  const [tvAutoStart, setTvAutoStart] = useState<boolean>(customBranding?.tvAutoStart ?? false);
  const [tvStartTime, setTvStartTime] = useState<string>(customBranding?.tvStartTime || '08:00');
  const [newsConfig, setNewsConfig] = useState<NewsTickerConfig>(getNewsConfig());
  const [tvLayout, setTvLayout] = useState<'split_50' | 'menu_focus' | 'pickup_focus'>(customBranding?.tvLayout || 'split_50');
  const [tvWidgets, setTvWidgets] = useState(customBranding?.tvWidgets || {
    prep: true, ready: true, menu: true, ticker: true, deal: true, waitTime: true, stats: true
  });
  const [nosCategory, setNosCategory] = useState<'general' | 'sport' | 'tech' | 'binnenland'>(customBranding?.nosCategory || 'general');

  // Tijdelijke "Echt Restaurant" modus instellingen
  const [realRestName, setRealRestName] = useState<string>(() =>
    customBranding?.realRestaurantMode && customBranding?.storeName ? customBranding.storeName : 'Mijn Restaurant'
  );
  const [realRestTagline, setRealRestTagline] = useState<string>(() =>
    customBranding?.realRestaurantMode && customBranding?.tagline ? customBranding.tagline : 'Dagvers • Eigen Menukaart'
  );
  const [realRestEmoji, setRealRestEmoji] = useState<string>(() =>
    customBranding?.realRestaurantMode && customBranding?.logoEmoji ? customBranding.logoEmoji : '🍽️'
  );

  // Sync local states if global orderStopConfig changes
  useEffect(() => {
    if (orderStopConfig) {
      setStopTitle(orderStopConfig.title);
      setStopTheme(orderStopConfig.theme);
      setStopShowClock(orderStopConfig.showClock);
      setStopShowNews(orderStopConfig.showNews);
      setStopBlockPickup(orderStopConfig.blockPickup);
      setStopIcon(orderStopConfig.icon);
    }
  }, [orderStopConfig]);

  // Sync local states if global branding changes
  useEffect(() => {
    if (customBranding) {
      setBrandName(customBranding.storeName);
      setBrandTagline(customBranding.tagline);
      setBrandEmoji(customBranding.logoEmoji);
      setBrandColor(customBranding.primaryColor);
      setBrandGradient(customBranding.headerGradient);
      setUseCustomBranding(customBranding.useCustomBranding);
      setTvAutoStart(customBranding.tvAutoStart);
      setTvStartTime(customBranding.tvStartTime);
      if (customBranding.realRestaurantMode) {
        if (customBranding.storeName) setRealRestName(customBranding.storeName);
        if (customBranding.tagline) setRealRestTagline(customBranding.tagline);
        if (customBranding.logoEmoji) setRealRestEmoji(customBranding.logoEmoji);
      }
    }
  }, [customBranding]);

  // Global Receipt Printer Settings Draft (Synchronizes to Firestore pos_settings/default for everyone)
  const [printerDraft, setPrinterDraft] = useState<ReceiptPrinterConfig>(receiptPrinterConfig);
  const [printerHardwareBusy, setPrinterHardwareBusy] = useState<boolean>(false);
  const [savingPrinterConfig, setSavingPrinterConfig] = useState<boolean>(false);
  const [showNetworkBridgeGuide, setShowNetworkBridgeGuide] = useState<boolean>(false);
  const [networkErrorHint, setNetworkErrorHint] = useState<string>('');
  const lastSavedPrinterUpdatedAtRef = useRef<string>(receiptPrinterConfig.updatedAt || '');

  const hasUnsavedPrinterChanges = useMemo(() => {
    const a = { ...normalizeReceiptPrinterConfig(printerDraft), updatedAt: undefined };
    const b = { ...normalizeReceiptPrinterConfig(receiptPrinterConfig), updatedAt: undefined };
    return JSON.stringify(a) !== JSON.stringify(b);
  }, [printerDraft, receiptPrinterConfig]);

  const hasUnsavedPrinterChangesRef = useRef<boolean>(false);
  useEffect(() => {
    hasUnsavedPrinterChangesRef.current = hasUnsavedPrinterChanges;
  }, [hasUnsavedPrinterChanges]);

  useEffect(() => {
    const incomingUpdatedAt = receiptPrinterConfig.updatedAt || '';
    if (!hasUnsavedPrinterChangesRef.current || incomingUpdatedAt !== lastSavedPrinterUpdatedAtRef.current) {
      lastSavedPrinterUpdatedAtRef.current = incomingUpdatedAt;
      setPrinterDraft(receiptPrinterConfig);
    }
  }, [receiptPrinterConfig]);

  const handleSavePrinterSettings = async (andTestPrint = false) => {
    setSavingPrinterConfig(true);
    try {
      const normalizedDraft = normalizeReceiptPrinterConfig(printerDraft);
      const res = await updateReceiptPrinterConfig(normalizedDraft);
      if (res.success) {
        lastSavedPrinterUpdatedAtRef.current = normalizedDraft.updatedAt || '';
      }
      if (andTestPrint && receiptPrinter.getConnectionInfo().connected) {
        await receiptPrinter.printTestPage(normalizedDraft.receiptSize, normalizedDraft);
        showToast(
          res.success
            ? `Instellingen (${normalizedDraft.receiptSize}) opgeslagen & testbon verstuurd!`
            : `${res.message} (testbon wel verstuurd)`,
          res.success ? 'success' : 'warning'
        );
      } else {
        showToast(res.message, res.success ? 'success' : 'error');
      }
    } catch (e: any) {
      showToast(e?.message || 'Opslaan of testen mislukt.', 'error');
    } finally {
      setSavingPrinterConfig(false);
    }
  };

  // Manager Menu 2FA Security Gate State (2FA is optional unless enabled on user account)
  const [managerUnlocked, setManagerUnlocked] = useState<boolean>(() => {
    if (!currentPosUser) return false;
    if (!currentPosUser.is_2fa_enabled) return true;
    const sessionKey = `wd_manager_unlocked_${currentPosUser.username.toLowerCase()}`;
    return sessionStorage.getItem(sessionKey) === 'true';
  });
  const [manager2FAInput, setManager2FAInput] = useState<string>('');
  const [manager2FAError, setManager2FAError] = useState<string | null>(null);
  const [verifyingManager2FA, setVerifyingManager2FA] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>(''); // Zoekfunctie

  useEffect(() => {
    if (!currentPosUser) {
      setManagerUnlocked(false);
      return;
    }
    if (!currentPosUser.is_2fa_enabled) {
      setManagerUnlocked(true);
      return;
    }
    const sessionKey = `wd_manager_unlocked_${currentPosUser.username.toLowerCase()}`;
    setManagerUnlocked(sessionStorage.getItem(sessionKey) === 'true');
  }, [currentPosUser?.username, currentPosUser?.is_2fa_enabled]);

  const availableCategories = useMemo(() => {
    const defaults = isRealRestaurant
      ? ['Voorgerechten', 'Hoofdgerechten', 'Bijgerechten', 'Dranken', 'Desserts']
      : [
          'Burgers & Wraps',
          'Chicken & Snacks',
          'Friet & Sides',
          'Koude Dranken & WerkShakes',
          'Warme Dranken & Koffie',
          'Desserts & IJs',
          'WerkMeal Kids',
          'Sauzen & Dips',
          'Stroopwafels & Koeken',
          'Bakkerij Specialiteiten'
        ];
    const fromProds = activeMenuProducts.map(p => p.cat).filter(Boolean);
    return Array.from(new Set([...defaults, ...fromProds]));
  }, [isRealRestaurant, activeMenuProducts]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeMenuProducts;
    const idQ = q.replace(/^#/, '');
    return activeMenuProducts.filter(p =>
      p.name.toLowerCase().includes(q) || (idQ.length > 0 && p.id.toString().includes(idQ))
    );
  }, [activeMenuProducts, searchQuery]);

  const markManagerUnlocked = (method: string) => {
    setManagerUnlocked(true);
    if (currentPosUser) {
      sessionStorage.setItem(`wd_manager_unlocked_${currentPosUser.username.toLowerCase()}`, 'true');
    }
  };

  const handleUnlockManagerWith2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manager2FAInput.trim();
    if (!clean) {
      setManager2FAError('Voer je 2FA code, wachtwoord of Master PIN in.');
      return;
    }
    setVerifyingManager2FA(true);
    setManager2FAError(null);

    try {
      const userHas2FA = Boolean(currentPosUser?.is_2fa_enabled);

      // 1. Check 2FA TOTP code or Backup code if user has 2FA enabled
      if (userHas2FA && currentPosUser && currentPosUser.totp_secret) {
        const isValid2FA = await verifyTotpCode(currentPosUser.totp_secret, clean, currentPosUser.backup_codes);
        if (isValid2FA) {
          markManagerUnlocked('2FA');
          showToast('🔐 2FA Geverifieerd! Welkom in het Manager Menu.', 'success');
          logAuditAction('MANAGER_2FA_UNLOCK', `Manager menu ontgrendeld met 2FA door @${currentPosUser.username}`);
          return;
        }
      }

      // 2. Only allow user's own account password fallback IF the user does NOT have 2FA enabled!
      if (!userHas2FA && currentPosUser && (await verifyPosUserSecretAsync(currentPosUser, clean))) {
        ensureAdminServerSession({
          username: currentPosUser.username,
          secret: clean,
          isAdmin: Boolean(currentPosUser.is_admin || currentPosUser.username?.toLowerCase() === 'joas'),
          forceRefresh: true,
        }).catch(() => {});
        markManagerUnlocked('PASSWORD');
        showToast('🔓 Account Wachtwoord Geverifieerd! Manager Menu Ontgrendeld.', 'success');
        logAuditAction('MANAGER_PASS_UNLOCK', `Manager menu ontgrendeld met wachtwoord door @${currentPosUser.username}`);
        return;
      }

      // 3. Check Master Security PIN (always allowed as emergency admin bypass)
      if (verifyMasterPin(clean)) {
        markManagerUnlocked('MASTER_PIN');
        showToast('🔑 Master PIN Geverifieerd! Manager Menu Ontgrendeld.', 'success');
        logAuditAction('MANAGER_PIN_UNLOCK', `Manager menu ontgrendeld met Master PIN door @${currentPosUser?.username || 'manager'}`);
        return;
      }

      if (userHas2FA) {
        setManager2FAError('❌ Ongeldige 2FA code of Master Security PIN. (Omdat 2FA actief is op dit account, is je normale wachtwoord hier geweigerd!)');
      } else {
        setManager2FAError('Ongeldige code, wachtwoord of Master PIN. Probeer opnieuw.');
      }
      logAuditAction('MANAGER_2FA_FOUT', `Foutieve ontgrendelpoging bij Manager Menu voor @${currentPosUser?.username}`);
    } catch (err: any) {
      setManager2FAError(err?.message || 'Fout bij verifiëren van code.');
    } finally {
      setVerifyingManager2FA(false);
    }
  };

  const handleLaptopAutoFillManager = async () => {
    if (currentPosUser && currentPosUser.totp_secret) {
      const code = await generateTotpCode(currentPosUser.totp_secret);
      setManager2FAInput(code);
      showToast(`💻 Laptop 2FA Code '${code}' automatisch ingevuld!`, 'success');
    }
  };

  const executeWithMasterPin = (title: string, action: () => void) => {
    setPinModalTitle(title);
    setPinModalAction(() => action);
    setPinModalInput('');
    setPinModalOpen(true);
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (verifyMasterPin(pinModalInput)) {
      setPinModalOpen(false);
      showToast('🔑 Master Security PIN Bevestigd!', 'success');
      if (pinModalAction) pinModalAction();
    } else {
      showToast('❌ Onjuiste Master Security PIN! Actie geblokkeerd.', 'error');
      logAuditAction('MASTER_PIN_FOUT', `Foutieve PIN poging ingevoerd bij ${pinModalTitle}`);
    }
  };

  // NFC Pairing State
  const [showPairingModal, setShowPairingModal] = useState<boolean>(false);
  const [pairingUser, setPairingUser] = useState<PosUser | null>(null);

  // Device & IP Block Form State
  const [blockType, setBlockType] = useState<'ip' | 'device'>('ip');
  const [blockValue, setBlockValue] = useState<string>('');
  const [blockReasonInput, setBlockReasonInput] = useState<string>('');

  // Keuzemenu voor zelfgemaakte dingen
  const [showSelfMadeMenu, setShowSelfMadeMenu] = useState<boolean>(false);
  const selfMadeItems = [
    { id: 'terminal', label: 'Hardware Diagnose & DIY Pinapparaat' },
    { id: 'sync', label: 'Live Producten Synchroniseren' },
    { id: 'snapshot', label: 'Noodherstel Snapshot Opslaan' },
    { id: 'logs', label: 'Systeem Audit Info Tonen' }
  ];

  // Active Manager Tab: 'dashboard' | 'ops' | 'branding' | 'security'
  const [activeTab, setActiveTab] = useState<'dashboard' | 'ratings' | 'archive' | 'ops' | 'branding' | 'security'>('dashboard');
  const actorIsJoas = isJoasUser(currentPosUser?.username);

  const jumpToSection = (sectionId: string, tab: 'dashboard' | 'ops' = 'dashboard') => {
    setActiveTab(tab);
    setTimeout(() => {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  // Z-Report Modal
  const [showZReport, setShowZReport] = useState<boolean>(false);

  // DIY Pinapparaat Modal State
  const [showDiyTerminalModal, setShowDiyTerminalModal] = useState<boolean>(false);

  // New Product State
  const [newProdName, setNewProdName] = useState<string>('');
  const [newProdPrice, setNewProdPrice] = useState<string>('');
  const [newProdSalePrice, setNewProdSalePrice] = useState<string>('');
  const [newProdCat, setNewProdCat] = useState<string>('Burgers & Wraps');
  const [newProdEmoji, setNewProdEmoji] = useState<string>('🍔');
  const [newProdBrand, setNewProdBrand] = useState<'werkpay' | 'koekploeg' | 'both'>('both');
  const [newProdRecipe, setNewProdRecipe] = useState<string>('');
  const [newProdImageUrl, setNewProdImageUrl] = useState<string>('');
  const [newProdAutoAiPhoto, setNewProdAutoAiPhoto] = useState<boolean>(true);
  const [generatingNewProdAi, setGeneratingNewProdAi] = useState<boolean>(false);
  const [newProdOptions, setNewProdOptions] = useState<ProductOption[]>([]);
  const [newProdIsDonation, setNewProdIsDonation] = useState<boolean>(false);
  const [newProdCustomFormPrice, setNewProdCustomFormPrice] = useState<boolean>(false);
  const [newProdMinPrice, setNewProdMinPrice] = useState<string>('');
  const [newProdAllergens, setNewProdAllergens] = useState<string[]>([]);

  // Edit Product Modal State
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [generatingEditProdAi, setGeneratingEditProdAi] = useState<boolean>(false);

  // Batch AI Product Image Generator State
  const [batchAiProgress, setBatchAiProgress] = useState<{
    running: boolean;
    done: number;
    total: number;
    currentName: string;
  } | null>(null);
  const batchAiAbortRef = useRef<boolean>(false);

  // New Gift Card State
  const [newGiftCode, setNewGiftCode] = useState<string>('');
  const [newGiftAmount, setNewGiftAmount] = useState<string>('');
  const [newGiftRecipient, setNewGiftRecipient] = useState<string>('');
  const [newGiftRecipientPhone, setNewGiftRecipientPhone] = useState<string>('');
  const [newGiftIsPrivate, setNewGiftIsPrivate] = useState<boolean>(false);
  const [giftCardSearch, setGiftCardSearch] = useState<string>('');
  const [giftCardFilter, setGiftCardFilter] = useState<'all' | 'private' | 'active'>('all');

  useBarcodeScanner({
    enabled: true,
    onScan: (rawScanned) => {
      const clean = rawScanned.trim().toUpperCase();
      if (!clean) return;
      const match = giftCards.find((g) => g.code.toUpperCase() === clean);
      if (match || clean.startsWith('GC-') || clean.startsWith('PRV') || clean.startsWith('WD')) {
        setGiftCardFilter('all');
        setGiftCardSearch(clean);
        try {
          if (match) AudioFX.success();
          else AudioFX.beep();
        } catch {}
        if (match) {
          showToast(`🎁 Cadeaubon ${match.code} gescand — Saldo: ${euro(match.current_balance)}`, 'success');
        } else {
          showToast(`Barcode "${clean}" ingevuld bij Cadeaubonnen zoekveld.`, 'info');
        }
      }
    },
  });

  // WerkLoyalty Accounts Manager State
  const [loyaltyCustomers, setLoyaltyCustomers] = useState<LoyaltyCustomer[]>([]);
  const [loyaltySearch, setLoyaltySearch] = useState<string>('');
  const [newLoyaltyName, setNewLoyaltyName] = useState<string>('');
  const [newLoyaltyPhone, setNewLoyaltyPhone] = useState<string>('');
  const [newLoyaltyUid, setNewLoyaltyUid] = useState<string>('');
  const [nfcLinkLoyaltyCustomer, setNfcLinkLoyaltyCustomer] = useState<LoyaltyCustomer | null>(null);
  const [vipModalCustomer, setVipModalCustomer] = useState<{ phone: string; name: string } | null>(null);
  const [editableRewards, setEditableRewards] = useState<LoyaltyReward[]>(() => getLoyaltyRewards());
  const [savingRewards, setSavingRewards] = useState<boolean>(false);

  useEffect(() => {
    const syncRewards = () => setEditableRewards(getLoyaltyRewards());
    window.addEventListener(LOYALTY_REWARDS_EVENT, syncRewards);
    return () => window.removeEventListener(LOYALTY_REWARDS_EVENT, syncRewards);
  }, []);

  const handleOpenBestelstop = () => {
    setStopTitle(orderStopConfig?.title || 'Tijdelijk geen bestellingen');
    setStopTheme(orderStopConfig?.theme || 'rose');
    setStopShowClock(orderStopConfig?.showClock ?? true);
    setStopShowNews(orderStopConfig?.showNews ?? true);
    setStopBlockPickup(orderStopConfig?.blockPickup ?? true);
    setStopIcon(orderStopConfig?.icon || '🛑');
    setCustomBestelstopText(orderStopText || 'Beste gast, wegens extreme drukte in onze keuken hebben we tijdelijk een bestelstop ingelast. We bereiden momenteel de lopende bestellingen voor. Excuses voor de vertraging!');
    setShowBestelstopModal(true);
  };

  const handleUpdateBestelstop = async () => {
    // Call only the specialized function that handles state AND database correctly, 
    // without calling toggleOrderStop which causes a race condition/conflict.
    await setOrderStopActiveWithText(true, customBestelstopText, {
      title: stopTitle,
      theme: stopTheme as any,
      showClock: stopShowClock,
      showNews: stopShowNews,
      blockPickup: stopBlockPickup,
      icon: stopIcon
    });
    setShowBestelstopModal(false);
    showToast('⚠️ Bestelstop actief: ' + customBestelstopText, 'warning');
  };

  useEffect(() => {
    const refreshLoyalty = () => {
      setLoyaltyCustomers(getLoyaltyCustomers());
    };
    refreshLoyalty();
    window.addEventListener('wd_loyalty_updated', refreshLoyalty);
    return () => window.removeEventListener('wd_loyalty_updated', refreshLoyalty);
  }, []);

  // New Coupon State
  const [newCouponCode, setNewCouponCode] = useState<string>('');
  const [newCouponType, setNewCouponType] = useState<'percent' | 'fixed'>('percent');
  const [newCouponVal, setNewCouponVal] = useState<string>('');

  // New Employee State
  const [newUserName, setNewUserName] = useState<string>('');
  const [newUserUsername, setNewUserUsername] = useState<string>('');
  const [newUserPass, setNewUserPass] = useState<string>('');
  const [newUserIsAdmin, setNewUserIsAdmin] = useState<boolean>(false);
  const [newUserPerms, setNewUserPerms] = useState<string[]>(['pos', 'kitchen', 'pickup', 'cash_pay']);
  const [newUserTheme, setNewUserTheme] = useState<string>('bg-slate-950');

  // Edit Employee State
  const [editingUser, setEditingUser] = useState<PosUser | null>(null);
  const [editUserPass, setEditUserPass] = useState<string>('');

  // Clock-In Shift Timer State for Staff
  const [clockedInStaff, setClockedInStaff] = useState<{ username: string; clockInTime: number }[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('wd_clocked_in_staff');
        return saved ? JSON.parse(saved) : [];
      } catch (e) {
        return [];
      }
    }
    return [];
  });


  const toggleClockIn = (username: string) => {
    let updated;
    const existing = clockedInStaff.find(c => c.username.toLowerCase() === username.toLowerCase());
    if (existing) {
      updated = clockedInStaff.filter(c => c.username.toLowerCase() !== username.toLowerCase());
    } else {
      updated = [...clockedInStaff, { username, clockInTime: Date.now() }];
    }
    setClockedInStaff(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem('wd_clocked_in_staff', JSON.stringify(updated));
    }
  };

  const PERMISSION_OPTIONS = [
    { id: 'pos', label: 'Kassa & Bestellen', desc: 'Bestelscherm & kassa bedienen' },
    { id: 'kitchen', label: 'Keukenscherm (KDS)', desc: 'Keukendisplay inzien en bestellingen afronden' },
    { id: 'bezorger', label: 'Bezorger (Bezorgingen & Telefoon)', desc: 'Bestellingen nemen, route & kaart beheren, telefoonversie & Porto' },
    { id: 'pickup', label: 'Afhaalscherm', desc: 'Gereed bestellingen bekijken' },
    { id: 'voorraad', label: 'Voorraad & Inkoop', desc: 'Voorraad inzien en inkoop beheren' },
    { id: 'manager', label: 'Manager Dashboard', desc: 'Omzet, instellingen en kassa beheer' },
    { id: 'medewerkers', label: 'Medewerkers Aanpassen', desc: 'Gebruikers toevoegen, rechten en accounts beheren' },
    { id: 'producten', label: 'Producten Aanpassen', desc: 'Menu items, prijzen en acties aanpassen' },
    { id: 'coupons_giftcards', label: 'Coupons & Cadeaubonnen', desc: 'Kortingscodes en cadeaubonnen toekennen' },
    { id: 'cash_pay', label: 'Contant Geld Autoriseren', desc: 'Contante bestellingen goedkeuren' },
    { id: 'manager_override', label: 'Manager Override', desc: 'Globale override om restricties en PIN-verzoeken te omzeilen' },
  ];

  // Stats
  const validOrders = orders.filter(o => o.status !== 'cancelled');
  const totalRevenue = validOrders.reduce((sum, o) => sum + o.total, 0);
  const totalItems = validOrders.reduce((sum, o) => sum + o.items.reduce((s, it) => s + it.qty, 0), 0);
  const totalDiscounts = validOrders.reduce((sum, o) => sum + o.discount, 0);
  const netProfit = Math.max(0, totalRevenue - totalExpenses);

  const workPayRevenue = validOrders.filter(o => o.paymentMethod === 'workpay').reduce((sum, o) => sum + o.total, 0);
  const cashRevenue = validOrders.filter(o => o.paymentMethod === 'cash').reduce((sum, o) => sum + o.total, 0);
  const pinRevenue = validOrders.filter(o => (o.paymentMethod as string) === 'pin' || (o.paymentMethod as string) === 'card').reduce((sum, o) => sum + o.total, 0);
  const giftCardRevenue = validOrders.filter(o => o.paymentMethod === 'giftcard').reduce((sum, o) => sum + o.total, 0);
  const idealRevenue = validOrders.filter(o => (o.paymentMethod as string) === 'ideal' || (o.paymentMethod as string) === 'online').reduce((sum, o) => sum + o.total, 0);

  // Top 5 Selling Products Calculation
  const productSalesMap: Record<string, { name: string; emoji: string; qty: number; totalRev: number }> = {};
  validOrders.forEach(o => {
    o.items.forEach(it => {
      if (!productSalesMap[it.name]) {
        productSalesMap[it.name] = { name: it.name, emoji: '🍔', qty: 0, totalRev: 0 };
      }
      productSalesMap[it.name].qty += it.qty;
      productSalesMap[it.name].totalRev += (it.price || 0) * it.qty;
    });
  });
  const topProducts = Object.values(productSalesMap).sort((a, b) => b.qty - a.qty).slice(0, 5);
  const maxQty = topProducts.length > 0 ? topProducts[0].qty : 1;

  // Export CSV
  const handleExportCSV = () => {
    if (orders.length === 0) {
      showToast('Geen bestellingen om te exporteren.', 'warning');
      return;
    }
    let csv = 'OrderNr;Tijd;Totaal;Korting;Type;Klant_Tafel;Betaalmethode;Kassier;Status\n';
    orders.forEach(o => {
      csv += `${o.no};${o.time};${o.total.toFixed(2)};${o.discount.toFixed(2)};${o.orderType};${o.identifier};${o.paymentMethod};${o.cashier};${o.status}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `werkpay_orders_${new Date().toISOString().slice(0,10)}.csv`;
    link.click();
  };

  const handleGenerateNewProductAiPhoto = async () => {
    const cleanName = newProdName.trim();
    if (!cleanName) {
      showToast('Vul eerst een productnaam in om een AI-foto te maken.', 'warning');
      return;
    }
    setGeneratingNewProdAi(true);
    try {
      const res = await requestAiProductImage({
        name: cleanName,
        cat: newProdCat.trim() || (isRealRestaurant ? 'Hoofdgerechten' : 'Burgers & Wraps'),
        emoji: newProdEmoji || '🍔',
        recipeDescription: newProdRecipe.trim(),
        brand: isRealRestaurant ? 'real' : newProdBrand,
      });
      setNewProdImageUrl(res.imageUrl);
      showToast(`Unieke AI-foto gemaakt voor ${cleanName}!`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'AI-foto maken mislukt.', 'error');
    } finally {
      setGeneratingNewProdAi(false);
    }
  };

  const handleGenerateEditProductAiPhoto = async () => {
    if (!editingProduct) return;
    const cleanName = editingProduct.name.trim();
    if (!cleanName) {
      showToast('Productnaam ontbreekt.', 'warning');
      return;
    }
    setGeneratingEditProdAi(true);
    try {
      const res = await requestAiProductImage({
        name: cleanName,
        cat: editingProduct.cat,
        emoji: editingProduct.emoji,
        recipeDescription: editingProduct.recipeDescription,
        brand: isRealRestaurant ? 'real' : editingProduct.brand,
      });
      setEditingProduct(prev => (prev ? { ...prev, imageUrl: res.imageUrl } : null));
      showToast(`Nieuwe AI-foto gemaakt voor ${cleanName}!`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'AI-foto maken mislukt.', 'error');
    } finally {
      setGeneratingEditProdAi(false);
    }
  };

  const handleBatchGenerateAiPhotos = async (forceRegenerateAll: boolean = false) => {
    const targets = forceRegenerateAll
      ? activeMenuProducts
      : activeMenuProducts.filter(p => !isCustomProductPhotoUrl(p.imageUrl));

    if (targets.length === 0) {
      showToast('Alle producten hebben al een eigen unieke foto!', 'info');
      return;
    }

    batchAiAbortRef.current = false;
    setBatchAiProgress({
      running: true,
      done: 0,
      total: targets.length,
      currentName: targets[0].name,
    });

    let successCount = 0;
    let firstError: string | null = null;

    for (let i = 0; i < targets.length; i++) {
      if (batchAiAbortRef.current) break;
      const prod = targets[i];
      setBatchAiProgress({
        running: true,
        done: i,
        total: targets.length,
        currentName: prod.name,
      });
      try {
        const res = await requestAiProductImage({
          name: prod.name,
          cat: prod.cat,
          emoji: prod.emoji,
          recipeDescription: prod.recipeDescription,
          brand: isRealRestaurant ? 'real' : prod.brand,
        });
        await updateProduct({ ...prod, imageUrl: res.imageUrl });
        successCount++;
      } catch (err: any) {
        firstError = firstError || err?.message || 'AI fout';
        if (String(firstError).toLowerCase().includes('gemini_api_key')) {
          break;
        }
      }
      setBatchAiProgress({
        running: true,
        done: i + 1,
        total: targets.length,
        currentName: prod.name,
      });
      await new Promise(r => setTimeout(r, 250));
    }

    setBatchAiProgress(null);
    if (firstError && successCount === 0) {
      showToast(firstError, 'error');
    } else if (batchAiAbortRef.current) {
      showToast(`AI-foto genereren gestopt (${successCount} opgeslagen).`, 'info');
    } else {
      showToast(`${successCount} unieke AI-productfoto's opgeslagen!`, 'success');
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const isFlexiblePrice = newProdIsDonation || newProdCustomFormPrice;
    const rawPr = parseFloat(newProdPrice);
    const pr = isFlexiblePrice && isNaN(rawPr) ? 0 : rawPr;
    const minPr = parseFloat(newProdMinPrice);
    if (!newProdName.trim() || isNaN(pr) || (isFlexiblePrice ? pr < 0 : pr <= 0)) {
      showToast('Vul geldige productgegevens in.', 'warning');
      return;
    }
    const cleanName = newProdName.trim();
    const cleanCat = newProdCat.trim() || (isRealRestaurant ? 'Hoofdgerechten' : 'Burgers & Wraps');
    const cleanEmoji = newProdEmoji || '🍔';
    const cleanRecipe = newProdRecipe.trim();
    const sale = parseFloat(newProdSalePrice) || 0;
    const cleanedOptions = newProdOptions
      .filter(opt => opt.name.trim())
      .map(opt => ({
        ...opt,
        name: opt.name.trim(),
        choices: opt.choices.filter(c => c.name.trim()).map(c => ({
          name: c.name.trim(),
          priceAdjustment: Number(c.priceAdjustment) || 0
        }))
      }));

    let finalImageUrl = newProdImageUrl.trim();
    if (!finalImageUrl && newProdAutoAiPhoto) {
      setGeneratingNewProdAi(true);
      try {
        const aiRes = await requestAiProductImage({
          name: cleanName,
          cat: cleanCat,
          emoji: cleanEmoji,
          recipeDescription: cleanRecipe,
          brand: isRealRestaurant ? 'real' : newProdBrand,
        });
        finalImageUrl = aiRes.imageUrl;
      } catch (err: any) {
        showToast(err?.message || 'AI-foto kon niet automatisch gemaakt worden; standaardfoto gebruikt.', 'warning');
      } finally {
        setGeneratingNewProdAi(false);
      }
    }

    await createProduct({
      name: cleanName,
      price: pr,
      salePrice: sale,
      onSale: sale > 0,
      cat: cleanCat,
      emoji: cleanEmoji,
      imageUrl: finalImageUrl || undefined,
      inStock: true,
      brand: newProdBrand,
      recipeDescription: cleanRecipe || undefined,
      options: cleanedOptions.length > 0 ? cleanedOptions : undefined,
      isDonation: newProdIsDonation || undefined,
      customFormPrice: newProdCustomFormPrice || undefined,
      minPrice: isFlexiblePrice && Number.isFinite(minPr) && minPr >= 0 ? minPr : undefined,
      allergens: newProdAllergens.length > 0 ? normalizeAllergens(newProdAllergens) : undefined
    });
    setNewProdName('');
    setNewProdPrice('');
    setNewProdSalePrice('');
    setNewProdRecipe('');
    setNewProdImageUrl('');
    setNewProdOptions([]);
    setNewProdIsDonation(false);
    setNewProdCustomFormPrice(false);
    setNewProdMinPrice('');
    setNewProdAllergens([]);
    showToast(`Product ${cleanName} toegevoegd!`, 'success');
  };

  const handleSaveEditProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    const cleanedOptions = (editingProduct.options || [])
      .filter(opt => opt.name.trim())
      .map(opt => ({
        ...opt,
        name: opt.name.trim(),
        choices: opt.choices.filter(c => c.name.trim()).map(c => ({
          name: c.name.trim(),
          priceAdjustment: Number(c.priceAdjustment) || 0
        }))
      }));
    const cleanedAllergens = normalizeAllergens(editingProduct.allergens);
    updateProduct({
      ...editingProduct,
      options: cleanedOptions.length > 0 ? cleanedOptions : undefined,
      allergens: cleanedAllergens
    });
    setEditingProduct(null);
  };

  const handleCreateGiftCard = (e: React.FormEvent, alsoPrint = false) => {
    e.preventDefault();
    const amt = parseFloat(newGiftAmount);
    const cleanCode = newGiftCode.trim().toUpperCase();
    if (!cleanCode || isNaN(amt) || amt <= 0) {
      showToast('Vul een geldige code en bedrag in.', 'warning');
      return;
    }
    const sender = currentPosUser?.name || 'Manager Ops';
    const recipient = newGiftRecipient.trim() || undefined;
    const phone = newGiftRecipientPhone.trim() || undefined;
    const notes = newGiftIsPrivate ? '🔒 Privé Card / Personeelsvrijkaart' : undefined;
    createGiftCard(cleanCode, amt, sender, recipient, phone, notes);
    setNewGiftCode('');
    setNewGiftAmount('');
    setNewGiftRecipient('');
    setNewGiftRecipientPhone('');
    setNewGiftIsPrivate(false);
    showToast(`Cadeaubon ${cleanCode} (${euro(amt)}) aangemaakt!`, 'success');
    if (alsoPrint) {
      printGiftCardReceipt({
        code: cleanCode,
        current_balance: amt,
        initial_balance: amt,
        recipient_name: recipient,
        sender_name: sender,
        notes,
      });
    }
  };

  const handleCreateLoyaltyCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLoyaltyName.trim() || !newLoyaltyPhone.trim()) {
      showToast('Vul een naam en telefoonnummer in.', 'warning');
      return;
    }
    const created = registerLoyaltyCustomer(
      newLoyaltyName.trim(),
      newLoyaltyPhone.trim(),
      undefined,
      newLoyaltyUid.trim() || undefined
    );
    setNewLoyaltyName('');
    setNewLoyaltyPhone('');
    setNewLoyaltyUid('');
    setLoyaltyCustomers(getLoyaltyCustomers());
    showToast(`WerkLoyalty account '${created.name}' (${created.phone}) aangemaakt!`, 'success');
  };

  const handleUpdateLoyaltyReward = (idx: number, patch: Partial<LoyaltyReward>) => {
    setEditableRewards(prev => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleAddLoyaltyReward = () => {
    const id = `custom_${Date.now()}`;
    setEditableRewards(prev => [
      ...prev,
      {
        id,
        title: 'Nieuwe Beloning',
        description: 'Korte omschrijving',
        coinsCost: 150,
        emoji: '🎁',
        discountVal: 2.0
      }
    ]);
  };

  const handleRemoveLoyaltyReward = (idx: number) => {
    setEditableRewards(prev => prev.filter((_, i) => i !== idx));
  };

  const handleSaveLoyaltyRewards = async () => {
    if (editableRewards.length === 0) {
      showToast('Voeg minimaal 1 beloning toe.', 'warning');
      return;
    }
    setSavingRewards(true);
    try {
      const saved = saveLoyaltyRewards(editableRewards);
      setEditableRewards(saved);
      await savePosSettingsToFirestore({
        custom_branding: { loyaltyRewards: saved },
        branding_config: { loyaltyRewards: saved }
      });
      showToast('WerkLoyalty beloningen opgeslagen en gesynchroniseerd!', 'success');
    } catch {
      showToast('Lokaal opgeslagen, maar cloud-sync mislukte.', 'warning');
    } finally {
      setSavingRewards(false);
    }
  };

  const handleResetLoyaltyRewards = async () => {
    setSavingRewards(true);
    try {
      const restored = resetLoyaltyRewards();
      setEditableRewards(restored);
      await savePosSettingsToFirestore({
        custom_branding: { loyaltyRewards: restored },
        branding_config: { loyaltyRewards: restored }
      });
      showToast('Standaard WerkLoyalty beloningen hersteld.', 'info');
    } catch {
      showToast('Lokaal hersteld, maar cloud-sync mislukte.', 'warning');
    } finally {
      setSavingRewards(false);
    }
  };

  const handleCreateCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(newCouponVal);
    if (!newCouponCode.trim() || isNaN(val) || val <= 0) {
      showToast('Vul een code en waarde in.', 'warning');
      return;
    }
    createCoupon({
      code: newCouponCode.trim().toUpperCase(),
      discount_type: newCouponType,
      discount_val: val,
      is_active: true
    });
    setNewCouponCode('');
    setNewCouponVal('');
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName.trim() || !newUserUsername.trim() || !newUserPass.trim()) {
      showToast('Vul alle velden in.', 'warning');
      return;
    }
    if ((newUserIsAdmin || userHasManagerPerm(newUserPerms)) && !isJoasUser(currentPosUser?.username)) {
      showToast('Alleen hoofdbeheerder Joas kan iemand Manager of Admin maken.', 'error');
      return;
    }
    const effectivePerms = newUserIsAdmin 
      ? ['pos', 'kitchen', 'pickup', 'voorraad', 'manager', 'medewerkers', 'producten', 'coupons_giftcards', 'cash_pay']
      : (isJoasUser(currentPosUser?.username) ? newUserPerms : newUserPerms.filter(p => p !== 'manager'));

    const res = await createPosUser({
      name: newUserName.trim(),
      username: newUserUsername.trim().toLowerCase(),
      password: newUserPass.trim(),
      perms: effectivePerms,
      is_admin: newUserIsAdmin,
      theme: newUserTheme
    });
    setNewUserName('');
    setNewUserUsername('');
    setNewUserPass('');
    setNewUserIsAdmin(false);
    setNewUserPerms(['pos', 'kitchen', 'pickup', 'cash_pay']);
    setNewUserTheme('bg-slate-950');
    showToast(res.message, res.success ? 'success' : 'error');
  };

  const handleStartEditUser = (u: PosUser) => {
    // Joas can only be edited by Joas
    if (u.username.toLowerCase() === 'joas' && currentPosUser?.username.toLowerCase() !== 'joas') {
      showToast('Joas kan je alleen aanpassen als je zelf als Joas bent ingelogd.', 'warning');
      return;
    }
    setEditingUser({ ...u, perms: [...(u.perms || [])] });
    setEditUserPass('');
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    if (editingUser.username.toLowerCase() === 'joas' && currentPosUser?.username.toLowerCase() !== 'joas') {
      showToast('Joas kan je alleen aanpassen als je zelf als Joas bent ingelogd.', 'warning');
      return;
    }
    const orig = posUsers.find(u => u.id === editingUser.id);
    const changesAdminOrManager =
      Boolean(editingUser.is_admin) !== Boolean(orig?.is_admin) ||
      userHasManagerPerm(editingUser.perms) !== userHasManagerPerm(orig?.perms);
    if (changesAdminOrManager && !isJoasUser(currentPosUser?.username)) {
      showToast('Alleen hoofdbeheerder Joas kan Manager- of Adminrechten wijzigen.', 'error');
      return;
    }

    const effectivePerms = editingUser.is_admin
      ? ['pos', 'kitchen', 'pickup', 'voorraad', 'manager', 'medewerkers', 'producten', 'coupons_giftcards', 'cash_pay']
      : (editingUser.perms || []);

    const res = await updatePosUser({
      ...editingUser,
      perms: effectivePerms,
      password: editUserPass.trim() || undefined
    });

    showToast(res.message, res.success ? 'success' : 'error');
    if (res.success) {
      setEditingUser(null);
    }
  };

  const handleDeleteUser = async (u: PosUser) => {
    if (u.username.toLowerCase() === 'joas') {
      showToast('De hoofdbeheerder Joas kan niet worden verwijderd!', 'error');
      return;
    }
    if (u.username === 'bestel_kassa') {
      showToast('Het standaard bestelaccount kan niet worden verwijderd.', 'error');
      return;
    }
    if (confirm(`Weet je zeker dat je medewerker "${u.name}" wilt verwijderen?`)) {
      const res = await deletePosUser(u.id);
      showToast(res.message, res.success ? 'success' : 'error');
    }
  };

  if (!managerUnlocked) {
    const userHas2FA = Boolean(currentPosUser?.is_2fa_enabled);

    return (
      <div className="flex-1 flex items-center justify-center bg-slate-950 p-4 sm:p-6">
        <div className="bg-slate-900 border border-purple-500/40 rounded-3xl w-full max-w-lg p-6 sm:p-8 shadow-2xl space-y-6 text-white text-center">
          <div className="w-16 h-16 rounded-2xl bg-purple-500/20 text-purple-400 border border-purple-500/30 flex items-center justify-center mx-auto shadow-lg shadow-purple-950/50">
            <ShieldCheck className="w-8 h-8 animate-pulse text-purple-300" />
          </div>

          {!userHas2FA ? (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h2 className="text-xl font-black text-purple-400 flex items-center justify-center gap-2">
                  <span>🔒 2FA Setup Verplicht</span>
                </h2>
                <p className="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
                  Om toegang te krijgen tot de managerinstellingen is tweestapsverificatie (2FA) verplicht gesteld door de beheerder. Stel nu 2FA in om door te gaan.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSetup2FAUser(currentPosUser?.username || 'manager')}
                className="w-full py-3.5 rounded-2xl font-black text-sm bg-purple-600 hover:bg-purple-500 text-white transition shadow-lg shadow-purple-600/25 flex items-center justify-center gap-2"
              >
                <span>🔑 Start 2FA Inschakelen</span>
              </button>
              <form onSubmit={handleUnlockManagerWith2FA} className="space-y-3 text-left">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-purple-400" />
                  <span>Of open met je accountwachtwoord</span>
                </label>
                <input
                  type="password"
                  value={manager2FAInput}
                  onChange={e => setManager2FAInput(e.target.value)}
                  placeholder="Accountwachtwoord of pincode..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-2xl px-4 py-3 text-center text-sm font-mono text-white focus:outline-none focus:border-purple-400"
                />
                {manager2FAError && (
                  <p className="text-rose-300 text-xs font-bold">{manager2FAError}</p>
                )}
                <button
                  type="submit"
                  disabled={verifyingManager2FA || !manager2FAInput.trim()}
                  className="w-full py-3 rounded-2xl font-black text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-45 text-white transition"
                >
                  {verifyingManager2FA ? 'Verifiëren...' : 'Open Manager Menu met wachtwoord'}
                </button>
              </form>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <h2 className="text-xl font-black text-white flex items-center justify-center gap-2">
                  <span>🔐 Manager Menu Beveiligd</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 font-mono border border-purple-500/30">
                    2FA Active
                  </span>
                </h2>
                <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                  Het Manager Menu bevat gevoelige gegevens (omzet, prijzen, personeel &amp; instellingen). Voer je 2FA code of Master Security PIN in om het menu te openen.
                </p>
              </div>

              <form onSubmit={handleUnlockManagerWith2FA} className="space-y-4 text-left">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-purple-400" />
                      <span>2FA Code of Master PIN</span>
                    </label>
                  </div>

                  <div className="relative">
                    <input
                      type="password"
                      value={manager2FAInput}
                      onChange={e => setManager2FAInput(e.target.value)}
                      placeholder="Voer 2FA code of Master PIN in..."
                      maxLength={16}
                      autoFocus
                      className="w-full bg-slate-950 border border-purple-500/40 rounded-2xl px-4 py-3 text-center text-xl font-mono tracking-widest text-purple-300 focus:outline-none focus:border-purple-400 focus:ring-2 focus:ring-purple-500/30"
                    />
                  </div>
                </div>

                {manager2FAError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                    <span>{manager2FAError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={verifyingManager2FA || !manager2FAInput.trim()}
                  className="w-full py-3.5 rounded-2xl font-black text-sm bg-purple-600 hover:bg-purple-500 text-white transition shadow-lg shadow-purple-600/25 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-5 h-5" />
                  <span>{verifyingManager2FA ? 'Verifiëren...' : 'Verifieer & Open Manager Menu'}</span>
                </button>
              </form>
            </>
          )}

          {/* 🔑 2FA Setup Modal inside gate */}
          {setup2FAUser && (
            <TwoFactorSetupModal
              username={setup2FAUser}
              onClose={() => setSetup2FAUser(null)}
              onSuccess={() => {
                setSetup2FAUser(null);
              }}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-slate-950">
      {/* Persistent Left Sidebar (slim tabs & quick-jump) */}
      <aside className="lg:w-40 shrink-0 bg-slate-900/90 border-b lg:border-b-0 lg:border-r border-slate-800 p-1.5 flex flex-row lg:flex-col gap-0.5 overflow-x-auto lg:overflow-x-hidden lg:overflow-y-auto custom-scroll">
        <div className="hidden lg:block px-2 pb-1 mb-0.5 border-b border-slate-800">
          <div className="text-[10px] font-black uppercase tracking-wider text-amber-400">Manager</div>
          <div className="text-[10px] text-slate-400 truncate">{currentPosUser?.name || 'Manager'}</div>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition text-left min-w-0 ${
            activeTab === 'dashboard'
              ? 'bg-amber-400 text-slate-950 shadow-sm font-black'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Overzicht</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ratings')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition text-left min-w-0 ${
            activeTab === 'ratings'
              ? 'bg-amber-500 text-slate-950 shadow-sm font-black'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <Star className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Reviews</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('archive')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition text-left min-w-0 ${
            activeTab === 'archive'
              ? 'bg-cyan-500 text-slate-950 shadow-sm font-black'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <Archive className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Archief</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('branding')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition text-left min-w-0 ${
            activeTab === 'branding'
              ? 'bg-blue-600 text-white shadow-sm font-black'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Branding</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('security')}
          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition text-left min-w-0 ${
            activeTab === 'security'
              ? 'bg-emerald-600 text-white shadow-sm font-black'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Beveiliging &amp; OTA</span>
        </button>

        {actorIsJoas && (
          <button
            type="button"
            onClick={() => setActiveTab('ops')}
            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition text-left min-w-0 ${
              activeTab === 'ops'
                ? 'bg-purple-600 text-white shadow-sm font-black'
                : 'text-purple-200 hover:bg-purple-500/20 hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Ops (Joas)</span>
          </button>
        )}

        {/* Slim vertical quick-jump links (no wrapping/clipping) */}
        <div className="hidden lg:flex flex-col gap-0.5 pt-2 mt-1.5 border-t border-slate-800">
          <div className="px-2 pb-0.5 text-[9px] font-black uppercase tracking-wider text-slate-500">
            Snel naar
          </div>
          {[
            { id: 'sec-omzet', label: 'Omzet', tab: 'dashboard' as const },
            { id: 'sec-giftcards', label: 'Cadeaukaarten', tab: 'dashboard' as const },
            { id: 'sec-loyalty', label: 'Loyalty', tab: 'dashboard' as const },
            { id: 'sec-menu', label: 'Menu', tab: 'dashboard' as const },
            { id: 'sec-coupons', label: 'Coupons', tab: 'dashboard' as const },
            ...(actorIsJoas ? [{ id: 'sec-personeel', label: 'Accounts', tab: 'ops' as const }] : [])
          ].map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => jumpToSection(item.id, item.tab)}
              className="w-full px-2 py-1 rounded-md text-left text-[10px] font-semibold text-slate-400 hover:text-amber-300 hover:bg-slate-800/70 transition truncate"
            >
              {item.label}
            </button>
          ))}
        </div>
      </aside>

      {/* Main Scrollable Area */}
      <main className="flex-1 min-w-0 min-h-0 overflow-y-auto custom-scroll p-4 sm:p-6 space-y-6">
      
      {/* Top Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div>
          <h1 className="text-xl font-black text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-amber-400" />
            <span>Manager</span>
          </h1>
          <p className="text-xs text-slate-400">
            Omzet, reviews, archief, menu, coupons en personeel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">

          <button
            onClick={() => {
              executeWithMasterPin(
                tablesFrozen ? 'Tabellen Ontgrendelen' : '0-Veranderingen Tabel-Slot Activeren',
                async () => {
                  const res = await toggleTablesFrozen();
                  showToast(res.message, !tablesFrozen ? 'warning' : 'success');
                }
              );
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black border transition shadow ${
              tablesFrozen
                ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-400 animate-pulse'
                : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/40'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>{tablesFrozen ? 'Tabellen bevroren' : 'Bevries tabellen'}</span>
          </button>

          <button
            onClick={() => setShowZReport(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
          >
            <FileText className="w-4 h-4 text-amber-400" />
            <span>Z-Rapport / Dagafsluiting</span>
          </button>

          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
          >
            <Download className="w-4 h-4 text-cyan-400" />
            <span>Exporteer CSV</span>
          </button>
        </div>
      </div>

      {activeTab === 'ops' ? (
        /* Ops Tab - Dedicated Operations & Store Controls for Manager */
        <div className="space-y-6">
          <div className="bg-gradient-to-r from-purple-950/40 via-slate-900 to-slate-900 border border-purple-500/30 rounded-2xl p-5 shadow-xl">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-purple-500/20 border border-purple-500/30 flex items-center justify-center text-purple-400">
                  <Sliders className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-white flex items-center gap-2">
                    <span>Operations &amp; Store Master Control (Ops)</span>
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300 font-bold border border-purple-500/30">
                      Exclusief voor Manager
                    </span>
                  </h2>
                  <p className="text-xs text-slate-400">
                    Live operationele schakelaars, noodknoppen, kassa-veiligheid en restaurant status.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Operational Toggles */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-white text-sm flex items-center gap-2">
                    <Power className="w-4 h-4 text-rose-400" />
                    <span>Noodstop Kassa (Bestelstop)</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Blokkeer direct alle nieuwe bestellingen en afrekeningen bij extreme drukte of incidenten.
                  </p>
                </div>
                <button
                  onClick={toggleOrderStop}
                  className={`px-4 py-2 rounded-xl font-black text-xs transition ${
                    orderStopActive 
                      ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/30 animate-pulse' 
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {orderStopActive ? '⛔ BESTELSTOP ACTIEF' : '🟢 Kassa Open'}
                </button>
              </div>
              <div className="text-[11px] text-slate-500 border-t border-slate-800/80 pt-2 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                <span>Huidige status: {orderStopActive ? 'Klanten kunnen geen bestelling afronden.' : 'Bestellingen worden direct doorgestuurd naar de keuken.'}</span>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-white text-sm flex items-center gap-2">
                    <Radio className="w-4 h-4 text-blue-400" />
                    <span>Afhaalbalie TV Scherm</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Schakel het publieke afhaalscherm om naar 'Balie Gesloten' of 'Bestellingen Afhalen'.
                  </p>
                </div>
                <button
                  onClick={togglePickupClosed}
                  className={`px-4 py-2 rounded-xl font-black text-xs transition ${
                    pickupClosed 
                      ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/30' 
                      : 'bg-emerald-600 text-white hover:bg-emerald-500'
                  }`}
                >
                  {pickupClosed ? '🔴 BALIE GESLOTEN' : '🟢 Balie Geopend'}
                </button>
              </div>
              <div className="text-[11px] text-slate-500 border-t border-slate-800/80 pt-2 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-blue-400" />
                <span>Huidige status: {pickupClosed ? 'TV toont gesloten mededeling.' : 'TV toont nummers "In Bereiding" en "Gereed".'}</span>
              </div>
            </div>

            {/* TV Beheer */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-3">
              <h3 className="font-bold text-white text-sm flex items-center gap-2">
                <Tv className="w-4 h-4 text-cyan-400" />
                <span>TV Beheer</span>
              </h3>
              <p className="text-xs text-slate-400">
                Beheer live de TV-indeling, actieve widgets en nieuwscategorie voor het afhaalscherm.
              </p>

              <div className="grid grid-cols-2 gap-3 pt-2">
                 <div className="space-y-1">
                   <label className="text-xs font-bold text-slate-400">Indeling</label>
                   <select 
                     value={newsConfig.layout || 'split_50'}
                     onChange={e => setNewsConfig(prev => ({ ...prev, layout: e.target.value as any }))}
                     className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2 py-1.5 text-white text-[11px]"
                   >
                     <option value="split_50">Split 50/50</option>
                     <option value="menu_focus">Menu Focus</option>
                     <option value="pickup_focus">Pickup Focus</option>
                   </select>
                 </div>
                 <div className="space-y-1">
                   <label className="text-xs font-bold text-slate-400">Nieuwscategorie</label>
                   <select 
                     value={newsConfig.category}
                     onChange={e => setNewsConfig(prev => ({ ...prev, category: e.target.value as any }))}
                     className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2 py-1.5 text-white text-[11px]"
                   >
                     <option value="general">Algemeen</option>
                     <option value="sport">Sport</option>
                     <option value="tech">Tech</option>
                     <option value="binnenland">Binnenland</option>
                   </select>
                 </div>
              </div>

              <div className="space-y-1 pt-1">
                <label className="text-xs font-bold text-slate-400">Actieve Widgets</label>
                <div className="grid grid-cols-2 gap-1">
                  {Object.entries(newsConfig.widgets).map(([key, value]) => (
                    <div key={key} className="flex items-center justify-between bg-slate-950 px-2 py-1 rounded-lg">
                      <span className="text-[9px] text-slate-500 uppercase">{key}</span>
                      <input 
                        type="checkbox" 
                        className="toggle toggle-xs" 
                        checked={value as boolean} 
                        onChange={e => setNewsConfig(prev => ({ ...prev, widgets: { ...prev.widgets, [key]: e.target.checked } }))} 
                      />
                    </div>
                  ))}
                </div>
              </div>
              
              <button
                onClick={() => {
                  saveNewsConfig({
                    ...getNewsConfig(),
                    layout: newsConfig.layout,
                    category: newsConfig.category,
                    widgets: { ...getNewsConfig().widgets, ...newsConfig.widgets },
                    lastUpdated: Date.now()
                  });
                  showToast('TV & Nieuws instellingen live bijgewerkt!', 'success');
                }}
                className="w-full mt-2 py-2 rounded-lg font-bold bg-cyan-600 hover:bg-cyan-500 text-white text-xs"
              >
                Live Instellingen Toepassen
              </button>
            </div>
          </div>

          {/* Hardware & Pinapparaat Terminal Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center font-bold">
                  <Cpu className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-sm flex items-center gap-2">
                    <span>DIY Pinapparaat &amp; Betaalterminal Hardware</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800 font-mono">
                      Arduino / NFC / LCD
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Virtueel of fysiek pinapparaat testen, NFC-kaarten scannen en pinterminal instellingen beheren.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowDiyTerminalModal(true)}
                className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs transition shadow-lg shadow-cyan-500/20 flex items-center gap-2"
              >
                <Cpu className="w-4 h-4" />
                <span>Open Pinapparaat Terminal</span>
              </button>
            </div>
          </div>

          {/* Gekoppelde NFC UID's & Zelfgemaakte Hardware Tools Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-white text-sm flex items-center gap-2">
                  <Radio className="w-4 h-4 text-purple-400" />
                  <span>Gekoppelde NFC Pasjes &amp; UID&apos;s Beheren (Cloud + Pico W)</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Bekijk alle gekoppelde UID&apos;s, koppel nieuwe hoofdpassen of extra tags via de Pico W, bewerk handmatig of ontkoppel direct.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSelfMadeMenu(prev => !prev)}
                className="text-xs bg-cyan-600 hover:bg-cyan-500 font-bold px-3 py-1.5 rounded-xl text-white transition"
              >
                Zelfgemaakte Dingen
              </button>
            </div>

            {showSelfMadeMenu && (
              <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-2">
                {selfMadeItems.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={async () => {
                      if (item.id === 'terminal') setShowDiyTerminalModal(true);
                      if (item.id === 'sync') await syncProducts();
                      if (item.id === 'snapshot') {
                        const res = await saveDisasterRecoverySnapshot();
                        showToast(res.message, res.success ? 'success' : 'error');
                      }
                      if (item.id === 'logs') {
                        showToast(`Actieve sessies: ${activeSessions.length} • Audit logs: ${auditLogs.length}`, 'info');
                      }
                    }}
                    className="w-full text-left text-xs text-white font-semibold p-2.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg transition"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            <UidManagerPanel compact />
          </div>

          {/* 🛡️ Tamper-Proof Veiligheid, Audit Trail & Noodherstel Card */}
          <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-5 shadow space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center font-bold">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-sm flex items-center gap-2">
                    <span>🛡️ Tamper-Proof Beveiliging, Audit Trail &amp; Noodherstel</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800 font-mono">
                      Master Shield
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Beveilig je kassa tegen sabotages, wisacties en uitgeschakelde accounts.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    executeWithMasterPin('Noodherstel Uitvoeren', async () => {
                      const res = await restoreDisasterRecoverySnapshot();
                      showToast(res.message, res.success ? 'success' : 'error');
                    });
                  }}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow flex items-center gap-1.5 transition"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>🚨 Noodherstel (Herstel Back-up Snapshot)</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800 space-y-2">
                <strong className="text-amber-300 block font-bold flex items-center gap-1.5">
                  <Key className="w-4 h-4 text-amber-400" />
                  Master Security PIN
                </strong>
                <p className="text-slate-400 text-[11px]">
                  Master Security PIN beveiligt alle gevoelige acties (gebruikers verwijderen, menu wissen, back-up herstellen).
                </p>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-slate-400 font-mono">Opslag: <strong className="text-emerald-400">Beveiligd in Firebase Cloud (pos_settings)</strong></span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        executeWithMasterPin('Master PIN naar 8008 wijzigen', () => {
                          updateMasterPin('8008');
                          showToast('Master Security PIN succesvol ingesteld op 8008!', 'success');
                        });
                      }}
                      className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black shadow"
                      title="Stel direct in op master PIN 8008 (vereist 2FA/wachtwoord)"
                    >
                      Zet op 8008
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        executeWithMasterPin('Master PIN Wijzigen', () => {
                          const newPin = prompt('Voer de NIEUWE 4-cijferige Master Security PIN in:', '8008');
                          if (newPin && newPin.trim().length >= 4) {
                            updateMasterPin(newPin.trim());
                            showToast(`Master Security PIN succesvol bijgewerkt naar ${newPin.trim()}!`, 'success');
                          }
                        });
                      }}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold"
                    >
                      Ander PIN...
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800 space-y-2">
                <strong className="text-emerald-300 block font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  1-Klik 0-Veranderingen Tabel-Slot &amp; Automatische Nep-Rechten
                </strong>
                <p className="text-slate-400 text-[11px]">
                  <strong>Nep-Rechten (👻 Shadowban)</strong> en <strong>Blokkades</strong> werken 100% automatisch live via Firebase Cloud Firestore. Met de knop hieronder bevries je direct alle product- en voorraadwijzigingen:
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      executeWithMasterPin(
                        tablesFrozen ? 'Tabellen Ontgrendelen' : '0-Veranderingen Tabel-Slot Activeren',
                        async () => {
                          const res = await toggleTablesFrozen();
                          showToast(res.message, !tablesFrozen ? 'warning' : 'success');
                        }
                      );
                    }}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition ${
                      tablesFrozen
                        ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                        : 'bg-rose-600 hover:bg-rose-500 text-white'
                    }`}
                  >
                    {tablesFrozen ? '🔓 Ontgrendel Tabellen Nu' : '🔒 Bevries Tabellen Nu (0 Veranderingen)'}
                  </button>
                </div>
              </div>
            </div>

            {/* Audit Log Table */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <h4 className="font-bold text-white text-xs flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-amber-400" />
                <span>🕵️ Veiligheids &amp; Audit Logboek (Laatste {auditLogs.length} acties)</span>
              </h4>
              <div className="max-h-40 overflow-y-auto bg-slate-950 border border-slate-800 rounded-xl p-2 space-y-1 font-mono text-[11px]">
                {auditLogs.length > 0 ? (
                  auditLogs.map((log, idx) => (
                    <div key={log.id || idx} className="p-1.5 rounded bg-slate-900/60 flex items-center justify-between gap-2 border border-slate-800/60">
                      <div className="flex items-center gap-2">
                        <span className="text-amber-400 font-bold">[{log.timestamp}]</span>
                        <span className="text-emerald-300 font-bold">{log.action}:</span>
                        <span className="text-slate-300">{log.details}</span>
                      </div>
                      <span className="text-slate-500 text-[10px]">{log.user_name}</span>
                    </div>
                  ))
                ) : (
                  <div className="text-slate-500 italic p-2 text-center text-[11px]">
                    Nog geen veiligheidsacties geregistreerd.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Live Ingelogde Apparaten List (Realtime Presence) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div>
                <h3 className="font-extrabold text-white text-base flex items-center gap-2">
                  <Laptop className="w-5 h-5 text-cyan-400" />
                  <span>📱 Live Ingelogde Apparaten ({activeSessions.length} Actief Online)</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Realtime overzicht van alle actieve schermen, telefoons &amp; kiosks. Klik op <strong>Blokkeer</strong> om een apparaat of IP direct live uit te sluiten (geen herlaad nodig).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRemoteMonitorTarget(null);
                    setShowRemoteMonitorModal(true);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs transition shadow flex items-center gap-1.5"
                >
                  <Monitor className="w-4 h-4" />
                  <span>Monitor Beheer &amp; Live Preview</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    if (confirm('Weet je zeker dat je ALLE overige ingelogde apparaten direct wilt blokkeren?')) {
                      const res = await blockAllOtherDevices();
                      showToast(res.message, res.success ? 'success' : 'error');
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs transition shadow flex items-center gap-1.5"
                >
                  <ShieldAlert className="w-4 h-4" />
                  <span>🚨 Noodknop: Blokkeer Alle Overige Apparaten</span>
                </button>
              </div>
            </div>

            {/* Active Connected Sessions Table */}
            <div className="space-y-2.5">
              {activeSessions.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-center text-xs text-slate-500 space-y-1">
                  <p className="font-bold text-slate-400">Verbinding maken met actieve apparaten...</p>
                  <p className="text-[11px]">Huidige apparaat ID: <code className="text-cyan-300">{deviceId}</code> ({clientIp || 'Lokaal'})</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5">
                  {activeSessions.map((s) => {
                    const isCurrentDevice = s.device_id === deviceId;
                    const isBlockedDevice = blockedDevices.some(b => b.value.toLowerCase() === s.device_id.toLowerCase() || (b.type === 'ip' && b.value === s.ip_address));

                    return (
                      <div
                        key={s.device_id}
                        className={`p-3.5 rounded-xl border transition flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs ${
                          isCurrentDevice
                            ? 'bg-slate-950 border-cyan-500/40 shadow-sm shadow-cyan-950/30'
                            : isBlockedDevice
                            ? 'bg-rose-950/20 border-rose-500/40'
                            : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold ${
                            isCurrentDevice ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30' : 'bg-slate-900 text-slate-400 border border-slate-800'
                          }`}>
                            {s.user_agent.toLowerCase().includes('mobiel') ? (
                              <Smartphone className="w-5 h-5 text-cyan-400" />
                            ) : (
                              <Laptop className="w-5 h-5 text-cyan-400" />
                            )}
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-black text-white text-sm">
                                {s.device_label ? `${s.device_label} (${s.user_name})` : s.user_name}
                              </span>
                              {s.tv_mode && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                  📺 TV Stand
                                </span>
                              )}
                              {s.special_screen?.active && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                  ✨ Speciaal Beeld
                                </span>
                              )}
                              {isCurrentDevice && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                                  ⚡ Dit Is Jouw Huidige Apparaat
                                </span>
                              )}
                              {isBlockedDevice && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-500/20 text-rose-400 border border-rose-500/30">
                                  🚫 Live Geblokkeerd
                                </span>
                              )}
                              <span className="text-[10px] px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400 font-mono">
                                {s.viewport || s.user_agent}
                              </span>
                            </div>

                            <div className="flex items-center gap-3 text-[11px] text-slate-400 font-mono flex-wrap">
                              <span>IP: <strong className="text-amber-300">{s.ip_address}</strong></span>
                              <span>•</span>
                              <span>ID: <strong className="text-cyan-300">{s.device_id}</strong></span>
                              <span>•</span>
                              <span>Scherm: <span className="text-purple-300 uppercase font-bold">{s.app_mode} / {s.pos_screen}</span></span>
                              <span>•</span>
                              <span className="text-emerald-400 font-bold flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping inline-block" />
                                🟢 Live Nu
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-center gap-2 flex-wrap pt-2 md:pt-0 border-t md:border-t-0 border-slate-800">
                          <button
                            type="button"
                            onClick={() => {
                              setRemoteMonitorTarget(s.device_id);
                              setShowRemoteMonitorModal(true);
                            }}
                            className="px-3 py-1.5 rounded-xl font-black bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 text-[11px] transition flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Live Preview &amp; Speciaal Beeld</span>
                          </button>

                          {!isCurrentDevice && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await blockDeviceOrIp('device', s.device_id, `Blokkade via Ops Menu op ${s.user_name}`);
                                  showToast(res.message, res.success ? 'success' : 'error');
                                }}
                                className="px-3 py-1.5 rounded-xl font-bold bg-rose-600 hover:bg-rose-500 text-white text-[11px] shadow transition flex items-center gap-1"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                <span>Blokkeer Apparaat</span>
                              </button>

                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await blockDeviceOrIp('ip', s.ip_address, `IP Blokkade via Ops Menu op ${s.user_name}`);
                                  showToast(res.message, res.success ? 'success' : 'error');
                                }}
                                className="px-3 py-1.5 rounded-xl font-bold bg-amber-600 hover:bg-amber-500 text-white text-[11px] shadow transition flex items-center gap-1"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                <span>Blokkeer IP ({s.ip_address})</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Blacklist Control Form & List */}
            <div className="pt-3 border-t border-slate-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="font-extrabold text-rose-400 text-xs flex items-center gap-1.5">
                    <Lock className="w-4 h-4 text-rose-500" />
                    <span>🛡️ Zwarte Lijst Beheer ({blockedDevices.length} Actieve Blokkades)</span>
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    Handmatige IP-adressen of apparaten toevoegen of bestaande blokkades weer deblokkeren.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!blockValue) return;
                    const res = await blockDeviceOrIp(blockType, blockValue, blockReasonInput);
                    showToast(res.message, res.success ? 'success' : 'error');
                    if (res.success) {
                      setBlockValue('');
                      setBlockReasonInput('');
                    }
                  }}
                  className="lg:col-span-5 bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-2.5"
                >
                  <div className="font-bold text-slate-300 text-[11px]">
                    + Handmatige Blokkade Toevoegen
                  </div>
                  <div className="flex gap-2">
                    <select
                      value={blockType}
                      onChange={e => setBlockType(e.target.value as 'ip' | 'device')}
                      className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white outline-none font-bold"
                    >
                      <option value="ip">IP-adres</option>
                      <option value="device">Apparaat ID</option>
                    </select>
                    <input
                      type="text"
                      required
                      value={blockValue}
                      onChange={e => setBlockValue(e.target.value)}
                      placeholder={blockType === 'ip' ? 'Bijv. 123.45.67.89' : 'Bijv. dev_x7a9k2'}
                      className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white font-mono placeholder-slate-600 outline-none focus:border-rose-500"
                    />
                  </div>

                  <input
                    type="text"
                    value={blockReasonInput}
                    onChange={e => setBlockReasonInput(e.target.value)}
                    placeholder="Reden (bijv. Misbruik / Verdacht gedrag)"
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white placeholder-slate-600 outline-none"
                  />

                  <div className="flex gap-2 pt-1">
                    {clientIp && (
                      <button
                        type="button"
                        onClick={() => {
                          setBlockType('ip');
                          setBlockValue(clientIp);
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold"
                      >
                        Mijn IP
                      </button>
                    )}
                    {deviceId && (
                      <button
                        type="button"
                        onClick={() => {
                          setBlockType('device');
                          setBlockValue(deviceId);
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold"
                      >
                        Mijn Apparaat ID
                      </button>
                    )}
                    <button
                      type="submit"
                      className="flex-1 py-1.5 rounded-lg font-bold bg-rose-600 hover:bg-rose-500 text-white shadow"
                    >
                      Blokkeer Live
                    </button>
                  </div>
                </form>

                <div className="lg:col-span-7 bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-2 max-h-56 overflow-y-auto">
                  <div className="font-bold text-slate-400 text-[11px] flex justify-between">
                    <span>Actieve Zwarte Lijst ({blockedDevices.length})</span>
                    <span className="text-[10px] text-emerald-400">🟢 Realtime Sync</span>
                  </div>

                  {blockedDevices.length === 0 ? (
                    <p className="text-[11px] text-slate-500 py-4 text-center">Er zijn momenteel geen apparaten of IP's geblokkeerd.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {blockedDevices.map(b => (
                        <div key={b.id || b.value} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between text-[11px]">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase ${b.type === 'ip' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'}`}>
                                {b.type.toUpperCase()}
                              </span>
                              <span className="font-mono font-bold text-white">{b.value}</span>
                            </div>
                            <div className="text-[10px] text-slate-400 italic mt-0.5">
                              {b.reason || 'Geen reden opgegeven'}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={async () => {
                              const res = await unblockDeviceOrIp(b.value);
                              showToast(res.message, res.success ? 'success' : 'error');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/30 font-bold text-[10px] transition"
                          >
                            🔓 Deblokkeer
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Quick Operations Telemetry */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider block">
                Actieve Bestellingen
              </span>
              <div className="text-2xl font-black text-amber-400 mt-1">
                {orders.filter(o => o.status === 'prep').length} in de keuken
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">
                {orders.filter(o => o.status === 'ready').length} wachten op afhaal
              </span>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider block">
                Geannuleerde Bestellingen
              </span>
              <div className="text-2xl font-black text-rose-400 mt-1">
                {orders.filter(o => o.status === 'cancelled').length} orders
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">Uitval &amp; retouren</span>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider block">
                Ingelogd Manager Profiel
              </span>
              <div className="text-lg font-black text-purple-300 mt-1 truncate">
                {currentPosUser?.name || 'Onbekend'}
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block font-mono">
                @{currentPosUser?.username || 'gast'} (Admin)
              </span>
            </div>
          </div>

          {/* Bonprinter instellingen verplaatst naar Algemeen Overzicht (alleen zichtbaar voor Joas) */}

          {/* Store Ops Quick Actions */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-4">
            <h3 className="font-bold text-white text-sm flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-cyan-400" />
              <span>Systeemacties, Database &amp; Menureset</span>
            </h3>

            {/* Firebase Cloud Firestore Info */}
            <div className="p-4 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-2 text-xs">
              <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                <Database className="w-4 h-4 text-emerald-400" />
                <span>Firebase Cloud Firestore Live Synchronisatie Actief</span>
              </div>
              <p className="text-slate-400 text-[11px]">
                Alle producten, keuzemenu&apos;s, bestellingen, keukenupdates, voorraad, spaarpunten en WerkPay bankrekeningen worden direct en automatisch live gesynchroniseerd via Firebase Firestore. Handmatige SQL scripts zijn niet meer nodig.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs">
              <div>
                <div className="font-bold text-slate-200">Herstel Standaard Menukaart</div>
                <p className="text-slate-400 text-[11px]">
                  Zet alle 50+ gerechten en actieprijzen terug naar fabrieksinstellingen.
                </p>
              </div>
              <button
                onClick={() => {
                  if (confirm('Weet je zeker dat je alle producten wilt resetten naar de standaardlijst?')) {
                    resetProductsToDefault();
                    showToast('Menu succesvol gereset!', 'success');
                  }
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
              >
                Menu Resetten
              </button>
            </div>
          </div>

      {/* Account Instellingen & Rechten (verplaatst naar Ops) */}
      <div id="sec-personeel" className="bg-slate-900 border border-purple-500/35 rounded-2xl p-5 shadow space-y-4 scroll-mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-sm text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-purple-400" />
              <span>Account Instellingen, Rollen &amp; 2FA (Ops) ({posUsers.length})</span>
            </h2>
            <p className="text-xs text-slate-400">
              Beheer alle accounts, rollen, toegangsrechten en 2FA QR-codes op één veilige plek in Ops. Klik op 2FA bij een account om (na de 2FA-code) de QR-code te bekijken.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* User List */}
          <div className="lg:col-span-7 space-y-2.5">
            {posUsers.map(u => {
              const isJoas = u.username.toLowerCase() === 'joas';
              const canEditThisUser = !isJoas || currentPosUser?.username.toLowerCase() === 'joas';

              return (
                <div key={u.id} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-col gap-2.5 text-xs transition hover:border-slate-700">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-white text-sm flex items-center gap-2 flex-wrap">
                        <span>{u.name}</span>
                        {isJoas && (
                          <span className="text-[10px] px-2 py-0.2 rounded-full font-black bg-purple-500/20 text-purple-300 border border-purple-500/40">
                            Eigenaar
                          </span>
                        )}
                        {u.is_banned && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-black bg-rose-500/20 text-rose-300 border border-rose-500/40">
                            ⛔ Account Geblokkeerd (Rechten Zichtbaar)
                          </span>
                        )}
                        {u.is_shadowbanned && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-black bg-purple-500/20 text-purple-300 border border-purple-500/40">
                            👻 Nep-Rechten (Shadowban Sandbox)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">@{u.username}</div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {(() => {
                        const badge = getUserRoleBadge(u);
                        return (
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${badge.className}`}>
                            {badge.label}
                          </span>
                        );
                      })()}

                      {(u.is_admin || u.username === 'joas' || (u.perms && u.perms.includes('manager'))) && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSetup2FAUser(u.username)}
                            className={`px-2 py-1 rounded-lg font-extrabold text-[11px] border flex items-center gap-1 transition ${
                              u.is_2fa_enabled
                                ? 'bg-emerald-950/60 hover:bg-emerald-900/80 text-emerald-300 border-emerald-500/40 shadow-sm'
                                : 'bg-purple-950/50 hover:bg-purple-900/70 text-purple-300 border-purple-500/40'
                            }`}
                            title="Stel 2FA Tweestapsverificatie in (QR Code & Authenticator)"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{u.is_2fa_enabled ? '🔐 2FA Actief' : '🔐 2FA Instellen'}</span>
                          </button>

                          {u.is_2fa_enabled && (
                            <button
                              type="button"
                              onClick={() => {
                                executeWithMasterPin(`2FA Tweestapsverificatie Verwijderen voor @${u.username}`, async () => {
                                  const res = await disable2FAForUser(u.username);
                                  showToast(res.message, res.success ? 'success' : 'error');
                                });
                              }}
                              className="px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 font-extrabold text-[11px] border border-rose-500/40 flex items-center gap-1 transition"
                              title={`Verwijder 2FA voor @${u.username} (vereist Master Security PIN)`}
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                              <span>2FA Verwijderen</span>
                            </button>
                          )}
                        </div>
                      )}

                      {canEditThisUser ? (
                        <button
                          type="button"
                          onClick={() => handleStartEditUser(u)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 flex items-center gap-1 transition"
                        >
                          <Edit3 className="w-3 h-3 text-blue-400" />
                          <span>Bewerken</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => showToast('Joas kan je alleen aanpassen als je zelf als Joas bent ingelogd.', 'warning')}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 text-slate-400 font-medium text-xs border border-slate-800 flex items-center gap-1 cursor-not-allowed"
                          title="Alleen Joas kan het account van Joas bewerken"
                        >
                          <Lock className="w-3 h-3 text-amber-400" />
                          <span>Alleen Joas</span>
                        </button>
                      )}

                      {!isJoas && u.username !== 'bestel_kassa' && (
                        <div className="flex items-center gap-1 flex-wrap">
                          <button
                            type="button"
                            onClick={() => {
                              executeWithMasterPin(
                                u.is_shadowbanned
                                  ? `Nep-Rechten (Shadowban) Uitzetten voor @${u.username}`
                                  : `👻 Nep-Rechten (Shadowban) Aanzetten voor @${u.username}`,
                                async () => {
                                  const res = await toggleShadowbanUser(u.username);
                                  showToast(res.message, 'success');
                                }
                              );
                            }}
                            className={`px-2 py-1 rounded-lg font-extrabold text-[11px] border flex items-center gap-1 transition ${
                              u.is_shadowbanned
                                ? 'bg-purple-600 text-white border-purple-400 shadow-sm'
                                : 'bg-purple-950/50 hover:bg-purple-900/70 text-purple-300 border-purple-500/40'
                            }`}
                            title="Geef hem zichtbaar alle rechten waar hij om vraagt, maar negeer op de achtergrond alles wat hij probeert te wissen of slopen!"
                          >
                            <span>{u.is_shadowbanned ? '👻 Nep-Rechten AAN' : '👻 Nep-Rechten'}</span>
                          </button>

                          {u.is_banned ? (
                            <button
                              type="button"
                              onClick={() => {
                                executeWithMasterPin(`Account @${u.username} Deblokkeren`, async () => {
                                  const res = await unbanUser(u.username);
                                  showToast(res.message, 'success');
                                });
                              }}
                              className="px-2 py-1 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/80 text-emerald-300 font-extrabold text-[11px] border border-emerald-500/40 flex items-center gap-1 transition"
                              title="Hef blokkade voor dit account op"
                            >
                              <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                              <span>🔓 Deblokkeer</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                executeWithMasterPin(`Account @${u.username} Schorsen & Blokkeren (Toestemmingen blijven zichtbaar staan)`, async () => {
                                  const res = await banAndSuspendUser(u.username, 'Account geblokkeerd met behoud van zichtbare rechten');
                                  showToast(res.message, res.success ? 'success' : 'error');
                                });
                              }}
                              className="px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 font-extrabold text-[11px] border border-rose-500/40 flex items-center gap-1 transition"
                              title="Blokkeer account direct terwijl zijn aangevinkte toestemmingen gewoon zichtbaar blijven staan"
                            >
                              <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                              <span>🚷 Schors &amp; Blokkeer</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              executeWithMasterPin(`Medewerker ${u.name} Verwijderen`, () => {
                                handleDeleteUser(u);
                              });
                            }}
                            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 transition"
                            title="Medewerker verwijderen"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Permissions pills & Manager 3 Dienst-Timer Inkloksysteem */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-900">
                    <div className="flex flex-wrap gap-1">
                      <span className="text-[10px] text-slate-500 font-bold self-center mr-1">Toegang:</span>
                      {u.perms && u.perms.length > 0 ? (
                        u.perms.map(p => {
                          const opt = PERMISSION_OPTIONS.find(o => o.id === p);
                          return (
                            <span
                              key={p}
                              className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-900 border border-slate-800 text-slate-300"
                            >
                              {opt ? opt.label.split(' ')[0] : p}
                            </span>
                          );
                        })
                      ) : (
                        <span className="text-[10px] text-slate-500 italic">Geen extra rechten</span>
                      )}
                    </div>

                    {/* Manager 3: Live Inklok & Dienst-Timer Button */}
                    {u.username !== 'bestel_kassa' && u.username !== 'klant' && (() => {
                      const clockRecord = clockedInStaff.find(c => c.username.toLowerCase() === u.username.toLowerCase());
                      const isClockedIn = !!clockRecord;

                      return (
                        <div className="flex items-center gap-2">
                          {isClockedIn && clockRecord && (
                            <ShiftElapsedBadge clockInTime={clockRecord.clockInTime} />
                          )}
                          <button
                            type="button"
                            onClick={() => toggleClockIn(u.username)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition ${
                              isClockedIn 
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30' 
                                : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30'
                            }`}
                            title={isClockedIn ? 'Meld medewerker af (Uitklokken)' : 'Meld medewerker aan voor dienst (Inklokken)'}
                          >
                            <span>{isClockedIn ? '🔴 Uitklokken' : '🟢 Inklokken'}</span>
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              );
            })}
          </div>

          {/* New Employee Form with Granular Permissions */}
          <div className="lg:col-span-5">
            <form onSubmit={handleCreateUser} className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3 text-xs">
              <h3 className="font-extrabold text-sm text-slate-200 flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-400" />
                <span>Nieuwe Medewerker Aanmaken</span>
              </h3>

              <div>
                <label className="text-slate-400 block mb-1">Volledige Naam</label>
                <input
                  type="text"
                  required
                  value={newUserName}
                  onChange={e => setNewUserName(e.target.value)}
                  placeholder="Volledige Naam"
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Gebruikersnaam</label>
                <input
                  type="text"
                  required
                  value={newUserUsername}
                  onChange={e => setNewUserUsername(e.target.value)}
                  placeholder="Gebruikersnaam"
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Wachtwoord of Pincode</label>
                <input
                  type="password"
                  required
                  value={newUserPass}
                  onChange={e => setNewUserPass(e.target.value)}
                  placeholder="Wachtwoord"
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1.5">
                <span className="font-bold text-slate-300 block">Accounttype snel kiezen:</span>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setNewUserIsAdmin(false);
                      setNewUserPerms(['pos', 'kitchen', 'pickup']);
                    }}
                    className={`py-2 px-2 rounded-lg font-bold border transition ${
                      !newUserIsAdmin && !newUserPerms.includes('bezorger')
                        ? 'bg-blue-600/20 border-blue-500/50 text-blue-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Medewerker
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewUserIsAdmin(false);
                      setNewUserPerms(['bezorger', 'pickup']);
                    }}
                    className={`py-2 px-2 rounded-lg font-bold border transition ${
                      !newUserIsAdmin && newUserPerms.includes('bezorger') && !newUserPerms.includes('pos')
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Bezorger
                  </button>
                  <button
                    type="button"
                    disabled={!actorIsJoas}
                    onClick={() => {
                      if (!actorIsJoas) return;
                      setNewUserIsAdmin(true);
                    }}
                    title={!actorIsJoas ? 'Alleen Joas mag iemand Manager maken' : undefined}
                    className={`py-2 px-2 rounded-lg font-bold border transition ${
                      !actorIsJoas
                        ? 'opacity-40 cursor-not-allowed bg-slate-950 border-slate-800 text-slate-500'
                        : newUserIsAdmin
                        ? 'bg-purple-500/20 border-purple-400/50 text-purple-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Manager
                  </button>
                </div>
              </div>

              <label className={`flex items-center gap-2 p-2.5 rounded-xl bg-slate-900 border border-slate-800 ${actorIsJoas ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                <input
                  type="checkbox"
                  disabled={!actorIsJoas}
                  checked={newUserIsAdmin}
                  onChange={e => setNewUserIsAdmin(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-950 text-blue-500"
                />
                <span className="font-bold text-slate-200">
                  Is Manager / Beheerder {!actorIsJoas ? '(alleen Joas)' : '(alle rechten)'}
                </span>
              </label>

              {/* Granular Permissions Checkboxes */}
              <div className="space-y-1.5 pt-1">
                <span className="font-bold text-slate-300 block">Kies Schermen &amp; Bevoegdheden:</span>
                <div className="grid grid-cols-1 gap-1 max-h-48 overflow-y-auto pr-1">
                  {PERMISSION_OPTIONS.map(opt => {
                    const isChecked = newUserIsAdmin || newUserPerms.includes(opt.id);
                    const lockedByJoas = opt.id === 'manager' && !actorIsJoas;
                    return (
                      <label
                        key={opt.id}
                        className={`flex items-center gap-2 p-2 rounded-lg border text-xs transition ${
                          lockedByJoas ? 'opacity-50 cursor-not-allowed bg-slate-950 border-slate-800 text-slate-500' :
                          isChecked 
                            ? 'cursor-pointer bg-blue-500/10 border-blue-500/30 text-white' 
                            : 'cursor-pointer bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={newUserIsAdmin || lockedByJoas}
                          checked={isChecked}
                          onChange={e => {
                            if (lockedByJoas) return;
                            if (e.target.checked) {
                              setNewUserPerms(prev => [...prev, opt.id]);
                            } else {
                              setNewUserPerms(prev => prev.filter(p => p !== opt.id));
                            }
                          }}
                          className="rounded border-slate-700 bg-slate-950 text-blue-500"
                        />
                        <div className="flex-1">
                          <span className="font-bold block text-slate-200">
                            {opt.label}{lockedByJoas ? ' (alleen Joas)' : ''}
                          </span>
                          <span className="text-[10px] text-slate-400 block">{opt.desc}</span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <span className="font-bold text-slate-300 block">🎨 Persoonlijk Thema (achtergrond):</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {USER_THEME_OPTIONS.map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setNewUserTheme(t.id)}
                      className={`flex items-center gap-2 p-2 rounded-lg border text-[11px] font-bold transition ${
                        newUserTheme === t.id
                          ? 'bg-blue-500/15 border-blue-500/40 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full border ${t.swatch}`} />
                      <span className="truncate">{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl font-black bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/20 transition"
              >
                + Medewerker Opslaan
              </button>
            </form>
          </div>
        </div>
      </div>

          <OpsTrustedDevicesPanel />
        </div>
      ) : activeTab === 'branding' ? (
        /* Branding & Layout Customization Tab */
        <div className="space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-400">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-white flex items-center gap-3">
                    <span>Branding & Layout Customization</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-bold border border-slate-700">
                      Live Preview
                    </span>
                  </h2>
                  <p className="text-xs text-slate-400">
                    Pas de naam, kleuren en het uiterlijk van je kassa en afhaalschermen aan.
                  </p>
                </div>
              </div>
              <button
                onClick={async () => {
                  await updateCustomBranding({
                    storeName: brandName,
                    tagline: brandTagline,
                    logoEmoji: brandEmoji,
                    primaryColor: brandColor,
                    headerGradient: brandGradient,
                    useCustomBranding: useCustomBranding,
                    tvAutoStart: tvAutoStart,
                    tvStartTime: tvStartTime,
                    tvLayout: tvLayout,
                    tvWidgets: tvWidgets,
                    nosCategory: nosCategory
                  });
                }}
                className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-sm transition shadow-lg shadow-blue-600/25 flex items-center gap-2"
              >
                <Database className="w-4 h-4" />
                <span>Instellingen Opslaan naar Cloud</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Inputs */}
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-5">
                <h3 className="font-bold text-white text-sm flex items-center gap-2 border-b border-slate-800 pb-3">
                  <Edit3 className="w-4 h-4 text-blue-400" />
                  <span>Winkelgegevens & Branding</span>
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-400">Winkel Naam</label>
                    <input 
                      value={brandName}
                      onChange={e => setBrandName(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:border-blue-500 outline-none transition"
                      placeholder="Bijv. Werkdonalds"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-400">Logo Icoontje (Emoji)</label>
                    <div className="flex gap-2">
                      <input 
                        value={brandEmoji}
                        onChange={e => setBrandEmoji(e.target.value)}
                        className="w-20 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:border-blue-500 outline-none transition text-center text-xl"
                        placeholder="Bijv. 🍔"
                      />
                      <div className="flex-1">
                        <QuickEmojiSelector onSelect={setBrandEmoji} current={brandEmoji} />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-400">Tagline / Ondertiteling</label>
                  <input 
                    value={brandTagline}
                    onChange={e => setBrandTagline(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-white text-sm focus:border-blue-500 outline-none transition"
                    placeholder="Bijv. Vers Bereid • Snelle Kassa"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-400">Themakleur (Hex)</label>
                    <div className="flex gap-2">
                      <input 
                        type="color"
                        value={brandColor}
                        onChange={e => setBrandColor(e.target.value)}
                        className="h-10 w-12 bg-slate-950 border border-slate-800 rounded-xl p-1 cursor-pointer"
                      />
                      <input 
                        value={brandColor}
                        onChange={e => setBrandColor(e.target.value)}
                        className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white font-mono text-sm focus:border-blue-500 outline-none transition"
                        placeholder="#2563eb"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-400">Header Gradiënt (Tailwind Classes)</label>
                    <input 
                      value={brandGradient}
                      onChange={e => setBrandGradient(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-white font-mono text-xs focus:border-blue-500 outline-none transition"
                      placeholder="from-blue-600 via-blue-500 to-cyan-400"
                    />
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-800 pt-4">
                  <label className="text-sm font-black text-white">TV Instellingen</label>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs text-slate-400">TV Auto-start bij opstart</span>
                    <input 
                      type="checkbox" 
                      className="toggle toggle-sm" 
                      checked={tvAutoStart} 
                      onChange={e => setTvAutoStart(e.target.checked)} 
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs text-slate-400">Starttijd (24u)</span>
                    <input 
                      type="time" 
                      className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-white text-xs"
                      value={tvStartTime} 
                      onChange={e => setTvStartTime(e.target.value)} 
                    />
                  </div>
                  
                  <div className="pt-2">
                     <label className="text-xs font-bold text-slate-400">Nieuwscategorie</label>
                     <select 
                       value={nosCategory}
                       onChange={e => setNosCategory(e.target.value as any)}
                       className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white text-xs mt-1"
                     >
                       <option value="general">Algemeen</option>
                       <option value="sport">Sport</option>
                       <option value="tech">Tech</option>
                       <option value="binnenland">Binnenland</option>
                     </select>
                  </div>
                  
                  <div className="pt-2">
                     <label className="text-xs font-bold text-slate-400">Indeling</label>
                     <select 
                       value={tvLayout}
                       onChange={e => setTvLayout(e.target.value as any)}
                       className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white text-xs mt-1"
                     >
                       <option value="split_50">Split 50/50</option>
                       <option value="menu_focus">Menu Focus</option>
                       <option value="pickup_focus">Pickup Focus</option>
                     </select>
                  </div>

                  <div className="pt-2 space-y-1">
                    <label className="text-xs font-bold text-slate-400">Actieve Widgets</label>
                    {Object.entries(tvWidgets).map(([key, value]) => (
                      <div key={key} className="flex items-center justify-between">
                        <span className="text-[10px] text-slate-500 uppercase">{key}</span>
                        <input 
                          type="checkbox" 
                          className="toggle toggle-xs" 
                          checked={value} 
                          onChange={e => setTvWidgets(prev => ({ ...prev, [key]: e.target.checked }))} 
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-2">
                  <label className="flex items-center gap-3 p-4 rounded-2xl bg-blue-500/5 border border-blue-500/20 cursor-pointer group hover:bg-blue-500/10 transition">
                    <div className={`w-10 h-6 rounded-full transition-colors relative ${useCustomBranding ? 'bg-blue-600' : 'bg-slate-700'}`}>
                      <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform ${useCustomBranding ? 'translate-x-4' : 'translate-x-0'}`} />
                    </div>
                    <input 
                      type="checkbox"
                      checked={useCustomBranding}
                      onChange={e => setUseCustomBranding(e.target.checked)}
                      className="hidden"
                    />
                    <div>
                      <span className="text-sm font-black text-white block">Activeer Aangepaste Branding</span>
                      <span className="text-[10px] text-slate-400 uppercase tracking-wider font-bold">Overschrijft de standaard merk-instellingen op alle schermen</span>
                    </div>
                  </label>
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-4">
                <h3 className="font-bold text-white text-sm flex items-center gap-2 border-b border-slate-800 pb-3">
                  <Smartphone className="w-4 h-4 text-cyan-400" />
                  <span>Voorbeeld & Voorvertoning</span>
                </h3>
                
                <div className="space-y-4">
                  <p className="text-[11px] text-slate-400 italic">Dit is hoe je kassa-header eruit komt te zien met de huidige instellingen:</p>
                  
                  {/* Fake Preview Header */}
                  <div className={`h-16 rounded-2xl bg-gradient-to-r ${brandGradient} p-4 flex items-center justify-between shadow-lg`}>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center text-2xl shadow-inner">
                        {brandEmoji}
                      </div>
                      <div>
                        <h4 className="font-black text-white text-sm uppercase tracking-tighter">{brandName}</h4>
                        <p className="text-[10px] text-white/80 font-bold">{brandTagline}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                       <div className="w-8 h-8 rounded-full bg-white/20 border border-white/30" />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Information */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-slate-950 border border-slate-800 rounded-2xl p-6 space-y-5">
                <div className="w-14 h-14 rounded-2xl bg-amber-500/20 flex items-center justify-center text-amber-400 mb-2">
                  <AlertCircle className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-black text-white leading-tight">Hoe werkt branding?</h3>
                <div className="space-y-4 text-sm text-slate-400 leading-relaxed">
                  <p>
                    Wanneer je <strong>"Activeer Aangepaste Branding"</strong> inschakelt, zal de applicatie niet langer kijken naar het geselecteerde merk (Werkdonalds of Koekploeg) voor het uiterlijk.
                  </p>
                  <ul className="space-y-3">
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-blue-500 mt-2 shrink-0" />
                      <span><strong>Kassa Header:</strong> De naam en tagline worden overal bovenaan getond.</span>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-blue-500 mt-2 shrink-0" />
                      <span><strong>Afhaalscherm:</strong> De TV-interface past zich direct aan aan jouw kleuren en logo.</span>
                    </li>
                    <li className="flex gap-3">
                      <div className="w-1.5 h-1.5 rounded-full bg-blue-500 mt-2 shrink-0" />
                      <span><strong>Themakleuren:</strong> Knoppen en accenten gebruiken je primaire themakleur.</span>
                    </li>
                  </ul>
                  <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 text-xs font-mono">
                    💡 Tip: Gebruik <a href="https://tailwindcss.com/docs/gradient-color-stops" target="_blank" rel="noreferrer" className="text-blue-400 underline">Tailwind Gradients</a> voor de header.
                  </div>
                </div>
              </div>
              
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-3">
                 <h4 className="font-bold text-slate-200 text-xs uppercase tracking-widest">Sneltoetsen</h4>
                 <div className="grid grid-cols-1 gap-2">
                    <button 
                      onClick={() => {
                        setBrandName('Werkdonalds');
                        setBrandTagline('Vers Bereid • Snelle Kassa & Keuken');
                        setBrandEmoji('🍔');
                        setBrandColor('#2563eb');
                        setBrandGradient('from-blue-600 via-blue-500 to-cyan-400');
                      }}
                      className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-left hover:border-blue-500 transition flex items-center justify-between"
                    >
                      <span className="text-[11px] font-bold text-slate-300">Zet terug naar Werkdonalds Blauw</span>
                      <span className="text-xs">🍔</span>
                    </button>
                    <button 
                      onClick={() => {
                        setBrandName('De Koekploeg');
                        setBrandTagline('Ambachtelijke Stroopwafels & Verse Bakkerij');
                        setBrandEmoji('🧇');
                        setBrandColor('#f59e0b');
                        setBrandGradient('from-amber-500 via-yellow-400 to-amber-600');
                      }}
                      className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-left hover:border-amber-500 transition flex items-center justify-between"
                    >
                      <span className="text-[11px] font-bold text-slate-300">Zet terug naar Koekploeg Goud</span>
                      <span className="text-xs">🧇</span>
                    </button>
                 </div>
              </div>

              {/* Order Stop Defaults Section */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-4">
                <h3 className="font-bold text-white text-sm flex items-center gap-2 border-b border-slate-800 pb-3">
                  <ShieldAlert className="w-4 h-4 text-rose-500" />
                  <span>Bestelstop Standaard Layout</span>
                </h3>
                
                <p className="text-[11px] text-slate-400">
                  Stel hier in hoe het scherm er standaard uit moet zien wanneer je een bestelstop activeert op dit apparaat.
                </p>

                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-500 uppercase">Standaard Titel</label>
                      <input 
                        value={stopTitle}
                        onChange={e => setStopTitle(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white text-xs outline-none focus:border-rose-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-500 uppercase">Standaard Icoon</label>
                      <input 
                        value={stopIcon}
                        onChange={e => setStopIcon(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white text-xs text-center outline-none focus:border-rose-500"
                      />
                    </div>
                  </div>
                  
                  <QuickEmojiSelector onSelect={setStopIcon} current={stopIcon} />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-500 uppercase">Thema Kleur</label>
                      <select
                        value={stopTheme}
                        onChange={e => setStopTheme(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white text-xs font-bold outline-none focus:border-rose-500"
                      >
                        <option value="rose">Rose (Alert)</option>
                        <option value="amber">Amber (Warning)</option>
                        <option value="emerald">Emerald (Success)</option>
                        <option value="blue">Blue (System)</option>
                        <option value="slate">Slate (Neutral)</option>
                      </select>
                    </div>
                    <div className="flex flex-col justify-end">
                      <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer hover:bg-slate-900 transition">
                        <input 
                          type="checkbox"
                          checked={stopBlockPickup}
                          onChange={e => setStopBlockPickup(e.target.checked)}
                          className="rounded border-slate-700 bg-slate-950 text-rose-500"
                        />
                        <span className="font-bold text-slate-300 text-[10px]">Blokkeer Afhaalscherm</span>
                      </label>
                    </div>
                  </div>

                  <button
                    onClick={async () => {
                      await setOrderStopActiveWithText(orderStopActive, orderStopText, {
                        title: stopTitle,
                        theme: stopTheme as any,
                        showClock: stopShowClock,
                        showNews: stopShowNews,
                        blockPickup: stopBlockPickup,
                        icon: stopIcon
                      });
                      showToast('Bestelstop configuratie opgeslagen!', 'success');
                    }}
                    className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-black text-[11px] border border-slate-700 transition shadow-lg"
                  >
                    Opslaan als Standaard Layout
                  </button>
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-4">
                <h3 className="font-bold text-white text-sm flex items-center gap-2 border-b border-slate-800 pb-3">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Manager Systeem-Override</span>
                </h3>
                
                <div className="space-y-4">
                  <p className="text-[11px] text-slate-400">
                    Activeer een globale override om restricties (zoals PIN-verzoeken bij contant geld of bestelstops) tijdelijk te omzeilen op dit apparaat.
                  </p>
                  
                  <button
                    onClick={() => {
                      if (managerOverride && !canAccess('manager_override')) {
                        deactivateManagerOverride();
                      } else if (!managerOverride) {
                        const pin = prompt('Voer de Master Security PIN in om globale override te activeren:');
                        if (pin) {
                          const res = activateManagerOverride(pin);
                          if (!res.success) showToast(res.message, 'error');
                        }
                      } else if (canAccess('manager_override')) {
                        showToast('Manager Override is al actief via jouw gebruikersrechten.', 'info');
                      }
                    }}
                    className={`w-full py-3 px-4 rounded-xl font-black text-xs transition flex items-center justify-center gap-2 shadow-lg ${
                      managerOverride 
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/20' 
                        : 'bg-slate-800 hover:bg-slate-750 text-slate-300 border border-slate-700'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>{managerOverride ? 'OVERRIDE ACTIEF (Klik om te deactiveren)' : 'ACTIVEER MANAGER OVERRIDE'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : activeTab === 'ratings' ? (
        <CustomerRatingsPanel />
      ) : activeTab === 'archive' ? (
        <OrderArchivePanel />
      ) : activeTab === 'security' ? (
        <div className="space-y-6">
          <SecurityOverviewPanel />
          <SecurityOtaTab />
        </div>
      ) : (
        /* Algemeen Dashboard Tab */
        <>

      {/* Financial KPIs */}
      <div id="sec-omzet" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5 scroll-mt-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 shadow">
          <span className="text-[11px] font-bold uppercase text-slate-400">Totale Omzet</span>
          <div className="text-xl font-black text-emerald-400 mt-1">{euro(totalRevenue)}</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 shadow">
          <span className="text-[11px] font-bold uppercase text-slate-400">Inkoopkosten</span>
          <div className="text-xl font-black text-rose-400 mt-1">{euro(totalExpenses)}</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 shadow">
          <span className="text-[11px] font-bold uppercase text-slate-400">Nettowinst</span>
          <div className="text-xl font-black text-blue-400 mt-1">{euro(netProfit)}</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 shadow">
          <span className="text-[11px] font-bold uppercase text-slate-400">Bestellingen</span>
          <div className="text-xl font-black text-white mt-1">{validOrders.length}</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 shadow">
          <span className="text-[11px] font-bold uppercase text-slate-400">Items Verkocht</span>
          <div className="text-xl font-black text-amber-400 mt-1">{totalItems}</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 shadow">
          <span className="text-[11px] font-bold uppercase text-slate-400">Gem. Bestelwaarde</span>
          <div className="text-xl font-black text-cyan-400 mt-1">
            {euro(validOrders.length > 0 ? totalRevenue / validOrders.length : 0)}
          </div>
        </div>
      </div>

      {/* Manager 1 & 2: Live Payment Method Monitor & Top 5 Product Heatmap */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Manager 1: Live Payment Breakdown */}
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                <span>💳 Omzet per betaalmethode</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">Live verdeling vandaag</p>
            </div>
            <span className="text-xs font-mono font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 rounded-xl">
              Totaal: {euro(totalRevenue)}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl space-y-1">
              <span className="text-[10px] text-slate-400 uppercase font-bold flex items-center gap-1">
                💳 Pin / Kaart
              </span>
              <div className="text-sm font-black text-blue-400">{euro(pinRevenue)}</div>
              <div className="w-full bg-slate-800 h-1 rounded-full overflow-hidden">
                <div 
                  className="bg-blue-500 h-full rounded-full" 
                  style={{ width: `${totalRevenue > 0 ? (pinRevenue / totalRevenue) * 100 : 0}%` }} 
                />
              </div>
            </div>

            <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl space-y-1">
              <span className="text-[10px] text-slate-400 uppercase font-bold flex items-center gap-1">
                💵 Contant Geld
              </span>
              <div className="text-sm font-black text-emerald-400">{euro(cashRevenue)}</div>
              <div className="w-full bg-slate-800 h-1 rounded-full overflow-hidden">
                <div 
                  className="bg-emerald-500 h-full rounded-full" 
                  style={{ width: `${totalRevenue > 0 ? (cashRevenue / totalRevenue) * 100 : 0}%` }} 
                />
              </div>
            </div>

            <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl space-y-1">
              <span className="text-[10px] text-slate-400 uppercase font-bold flex items-center gap-1">
                📱 WerkPay App
              </span>
              <div className="text-sm font-black text-purple-400">{euro(workPayRevenue)}</div>
              <div className="w-full bg-slate-800 h-1 rounded-full overflow-hidden">
                <div 
                  className="bg-purple-500 h-full rounded-full" 
                  style={{ width: `${totalRevenue > 0 ? (workPayRevenue / totalRevenue) * 100 : 0}%` }} 
                />
              </div>
            </div>

            <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl space-y-1">
              <span className="text-[10px] text-slate-400 uppercase font-bold flex items-center gap-1">
                🎁 Cadeaubonnen
              </span>
              <div className="text-sm font-black text-amber-400">{euro(giftCardRevenue)}</div>
              <div className="w-full bg-slate-800 h-1 rounded-full overflow-hidden">
                <div 
                  className="bg-amber-400 h-full rounded-full" 
                  style={{ width: `${totalRevenue > 0 ? (giftCardRevenue / totalRevenue) * 100 : 0}%` }} 
                />
              </div>
            </div>
          </div>
        </div>

        {/* Manager 2: Populairste Producten Top 5 */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
              <span>🔥 Top 5 producten</span>
            </h2>
            <span className="text-[10px] uppercase font-mono font-bold text-slate-500">Verkocht</span>
          </div>

          {topProducts.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">Nog geen verkopen geregistreerd vandaag.</p>
          ) : (
            <div className="space-y-2.5">
              {topProducts.map((tp, idx) => {
                const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
                const pct = Math.round((tp.qty / maxQty) * 100);

                return (
                  <div key={tp.name} className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 font-bold text-white">
                        <span className="font-mono text-amber-400 text-sm">{medal}</span>
                        <span className="truncate max-w-[180px]">{tp.name}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-mono font-black text-amber-400">{tp.qty}x</span>
                        <span className="text-[10px] text-slate-400 ml-1.5 font-mono">({euro(tp.totalRev)})</span>
                      </div>
                    </div>
                    <div className="w-full bg-slate-900 h-1.5 rounded-full overflow-hidden border border-slate-800">
                      <div 
                        className="bg-gradient-to-r from-amber-500 to-amber-300 h-full rounded-full transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bonnen Herprinten & Custom Bonnen Snelkoppeling */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-black text-sm text-white flex items-center gap-2">
              <Receipt className="w-4 h-4 text-cyan-400" />
              <span>Recente bonnen</span>
            </h2>
            <p className="text-xs text-slate-400">
              Herprint een bon of open custom bonnen.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPosScreen('bonnen')}
            className="px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs flex items-center gap-1.5 whitespace-nowrap transition"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Open bonnen</span>
          </button>
        </div>

        {orders.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400 text-center">
            Nog geen bestellingen beschikbaar om te herprinten.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {[...orders]
              .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
              .slice(0, 8)
              .map((o) => (
                <div
                  key={`${o.no}_${o.timestamp}`}
                  className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-col justify-between gap-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-black text-amber-400 tabular-nums">
                      #{o.no}
                    </span>
                    <span className="font-mono font-bold text-emerald-400 tabular-nums">
                      {euro(o.total)}
                    </span>
                  </div>
                  <div className="text-slate-300 font-semibold truncate">
                    {o.identifier || 'Balie'} · {o.time || ''}
                  </div>
                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await printOrderSmart(o);
                          if (res.success) {
                            showToast(`Herprint: ${res.message}`, 'success');
                          } else {
                            showToast(res.message, 'info');
                            setActiveReceiptOrder(o);
                          }
                        } catch (err: any) {
                          showToast(err?.message || 'Herprinten mislukt.', 'error');
                        }
                      }}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[11px] flex items-center justify-center gap-1 transition"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Herprint</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveReceiptOrder(o)}
                      className="py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] border border-slate-700 transition"
                    >
                      Bekijk
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Systeemregie & Controle Paneel */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow space-y-4">
        <h2 className="font-black text-sm text-white flex items-center gap-2">
          <Zap className="w-4 h-4 text-amber-400" />
          <span>Systeemregie &amp; Controle (Live)</span>
        </h2>
        
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          {/* Bestelstop Regie */}
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-200">⛔ Bestelstop</span>
              <button
                onClick={() => {
                  if (orderStopActive) {
                    toggleOrderStop();
                    showToast('🎉 Bestelstop opgeheven.', 'success');
                  } else {
                    handleOpenBestelstop();
                  }
                }}
                className={`px-3 py-1 rounded-lg font-bold transition ${orderStopActive ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'}`}
              >
                {orderStopActive ? 'Stop Opheffen' : 'Activeren...'}
              </button>
            </div>
            <p className="text-[10px] text-slate-400">Status: {orderStopActive ? 'Actief' : 'Inactief'}</p>
          </div>

          {/* Keuken Blokkeren */}
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-200">👨‍🍳 Keuken (Intern)</span>
              <button className="px-3 py-1 rounded-lg bg-slate-800 text-slate-300 font-bold">
                Blokkeren
              </button>
            </div>
            <p className="text-[10px] text-slate-400">Blokkeer keuken-interface (KDS).</p>
          </div>

          {/* TV-Afhaalbalie Regie */}
          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-200">🔴 Afhaalbalie</span>
              <button
                onClick={togglePickupClosed}
                className={`px-3 py-1 rounded-lg font-bold transition ${pickupClosed ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'}`}
              >
                {pickupClosed ? 'Balie Openen' : 'Balie Sluiten'}
              </button>
            </div>
            <p className="text-[10px] text-slate-400">Schermt de TV af voor gasten.</p>
          </div>
        </div>
      </div>

      {/* Tijdelijke Echt Restaurant Modus */}
      <div className={`border rounded-2xl p-5 shadow space-y-4 ${
        isRealRestaurant
          ? 'bg-emerald-950/20 border-emerald-500/40'
          : 'bg-slate-900 border-slate-800'
      }`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-sm text-white flex items-center gap-2">
              <span>🍽️ Echt Restaurant Modus (Tijdelijk)</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full font-black border ${
                isRealRestaurant
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}>
                {isRealRestaurant ? 'Actief' : 'Uit'}
              </span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Gebruik tijdelijk je eigen restaurantnaam en eigen menu zonder Werkdonalds of Koekploeg items.
            </p>
          </div>
          {isRealRestaurant && (
            <button
              type="button"
              onClick={() => setRealRestaurantMode(false)}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700 transition"
            >
              Terug naar Werkdonalds &amp; Koekploeg
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs items-end">
          <div className="sm:col-span-4 space-y-1">
            <label className="text-[11px] font-bold text-slate-400">Restaurantnaam</label>
            <input
              type="text"
              value={realRestName}
              onChange={e => setRealRestName(e.target.value)}
              placeholder="Bijv. Bistro Het Plein"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
            />
          </div>
          <div className="sm:col-span-4 space-y-1">
            <label className="text-[11px] font-bold text-slate-400">Ondertitel</label>
            <input
              type="text"
              value={realRestTagline}
              onChange={e => setRealRestTagline(e.target.value)}
              placeholder="Dagvers • Eigen Menukaart"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
            />
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label className="text-[11px] font-bold text-slate-400">Icoon</label>
            <input
              type="text"
              value={realRestEmoji}
              onChange={e => setRealRestEmoji(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-center text-base text-white"
            />
          </div>
          <div className="sm:col-span-2 flex gap-2">
            <button
              type="button"
              onClick={() =>
                setRealRestaurantMode(true, {
                  storeName: realRestName.trim() || 'Mijn Restaurant',
                  tagline: realRestTagline.trim() || 'Dagvers • Eigen Menukaart',
                  logoEmoji: realRestEmoji.trim() || '🍽️'
                })
              }
              className={`w-full py-2 px-3 rounded-xl font-black text-xs transition ${
                isRealRestaurant
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                  : 'bg-blue-600 hover:bg-blue-500 text-white'
              }`}
            >
              {isRealRestaurant ? 'Bijwerken' : 'Starten'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span>Snel icoon:</span>
            {['🍽️', '🍕', '🍝', '🍔', '🌮', '🍣', '☕', '🥐'].map(em => (
              <button
                key={em}
                type="button"
                onClick={() => setRealRestEmoji(em)}
                className={`w-7 h-7 rounded-lg border flex items-center justify-center transition ${
                  realRestEmoji === em ? 'bg-blue-600/30 border-blue-400' : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                }`}
              >
                {em}
              </button>
            ))}
          </div>
          {isRealRestaurant && (
            <button
              type="button"
              onClick={() => {
                if (confirm('Alle eigen restaurantproducten wissen?')) {
                  clearRealRestaurantProducts();
                }
              }}
              className="text-rose-400 hover:text-rose-300 font-bold"
            >
              Eigen menu wissen ({brandProducts.length})
            </button>
          )}
        </div>
      </div>

      {/* Bonprinter Instellingen (Alleen Joas, geldt voor iedereen) */}
      {isJoas && (
        <div className="bg-slate-900 border border-cyan-500/30 rounded-2xl p-5 shadow space-y-5">
          {/* Header + Opslaan */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 flex items-center justify-center">
                <Printer className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-white text-sm flex items-center gap-2 flex-wrap">
                  <span>Bonprinter &amp; USB-Serieel Regie</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-950 text-cyan-300 border border-cyan-800 font-bold">
                    Alleen Joas • Voor iedereen
                  </span>
                </h3>
                <p className="text-xs text-slate-400">
                  Compacte bonnen, per-account regels en automatische apparaatdetectie over alle kassa&apos;s.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={savingPrinterConfig}
              onClick={() => handleSavePrinterSettings(false)}
              className={`px-4 py-2 rounded-xl disabled:opacity-50 font-black text-xs shadow flex items-center gap-1.5 transition ${
                hasUnsavedPrinterChanges
                  ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 ring-2 ring-amber-300/60'
                  : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
              }`}
            >
              <Database className="w-4 h-4" />
              <span>
                {savingPrinterConfig
                  ? 'Opslaan...'
                  : hasUnsavedPrinterChanges
                  ? 'Wijzigingen opslaan'
                  : 'Opslaan voor iedereen'}
              </span>
            </button>
          </div>

          {/* 1. Auto Apparaat-Detectie & USB-Serieel Status */}
          <div className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center border ${
                    activePrinterHost
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                  }`}
                >
                  <Wifi className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-black text-white">
                    {activePrinterHost
                      ? `Actieve printer: ${activePrinterHost.printerName || 'Thermische Printer'}`
                      : 'Geen verbonden bonprinter gedetecteerd'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {activePrinterHost
                      ? `Host: ${activePrinterHost.deviceLabel} (${activePrinterHost.userName}) • ${
                          activePrinterHost.deviceId === deviceId
                            ? 'Dit apparaat'
                            : 'Printopdrachten gaan automatisch naar dit apparaat'
                        }`
                      : 'Koppel op één kassa via Netwerk IP (poort 9100) of USB-Serieel; andere kassa’s printen dan automatisch via dit apparaat.'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={printerHardwareBusy}
                onClick={async () => {
                  setPrinterHardwareBusy(true);
                  try {
                    await scanAndSyncPrinterHost(true);
                    showToast('Hardware & printer-netwerk opnieuw gescand.', 'info');
                  } finally {
                    setPrinterHardwareBusy(false);
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-[11px] flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${printerHardwareBusy ? 'animate-spin' : ''}`} />
                <span>Nu Scannen</span>
              </button>
            </div>

            {/* Lokale koppeling acties */}
            <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <Zap className={`w-4 h-4 ${printerConnectionInfo.connected ? 'text-emerald-400' : 'text-slate-400'}`} />
                <span className={printerConnectionInfo.connected ? 'text-emerald-300 font-bold' : 'text-slate-300 font-semibold'}>
                  {printerConnectionInfo.connected
                    ? `Lokaal verbonden: ${printerConnectionInfo.deviceName}`
                    : localPrinterHardware?.hasPairedSerial
                    ? `Gekoppelde USB-Serieel poort klaar (${localPrinterHardware.pairedSerialLabel || 'Poort'})`
                    : printerDraft.networkHost
                    ? `Netwerkprinter ingesteld (${printerDraft.networkHost}:${printerDraft.networkPort || 9100}) — nog niet verbonden`
                    : 'Dit apparaat heeft nog geen actieve netwerk- of USB-printer'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {printerConnectionInfo.connected ? (
                  <>
                    <button
                      type="button"
                      disabled={printerHardwareBusy}
                      onClick={async () => {
                        setPrinterHardwareBusy(true);
                        try {
                          if (hasUnsavedPrinterChanges) {
                            await updateReceiptPrinterConfig(printerDraft);
                          }
                          await receiptPrinter.printTestPage(printerDraft.receiptSize, printerDraft);
                          showToast(
                            hasUnsavedPrinterChanges
                              ? `Instellingen (${printerDraft.receiptSize}) opgeslagen & testbon verstuurd!`
                              : `Korte testbon (${printerDraft.receiptSize}) verstuurd!`,
                            'success'
                          );
                        } catch (e: any) {
                          showToast(e?.message || 'Testbon versturen mislukt.', 'error');
                        } finally {
                          setPrinterHardwareBusy(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[11px]"
                    >
                      {hasUnsavedPrinterChanges ? 'Opslaan & Testbon' : 'Korte Testbon'}
                    </button>
                    <button
                      type="button"
                      disabled={printerHardwareBusy}
                      onClick={async () => {
                        setPrinterHardwareBusy(true);
                        try {
                          await receiptPrinter.openCashDrawerOnly();
                          showToast('Kassalade puls verstuurd!', 'success');
                        } catch (e: any) {
                          showToast(e?.message || 'Kassalade openen mislukt.', 'error');
                        } finally {
                          setPrinterHardwareBusy(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-[11px]"
                    >
                      Kassalade Open
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await receiptPrinter.disconnect();
                        await scanAndSyncPrinterHost(false);
                        showToast('Bonprinter losgekoppeld.', 'info');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-500/30 font-bold text-[11px]"
                    >
                      Verbreken
                    </button>
                  </>
                ) : (
                  <>
                    {receiptPrinter.getCapabilities().hasWebSerial && (
                      <button
                        type="button"
                        disabled={printerHardwareBusy}
                        onClick={async () => {
                          setPrinterHardwareBusy(true);
                          try {
                            const info = await receiptPrinter.connectSerial(printerDraft.baudRate || 9600, {
                              dataBits: printerDraft.serialDataBits,
                              flowControl: printerDraft.serialFlowControl,
                            });
                            await scanAndSyncPrinterHost(false);
                            showToast(`USB-Serieel verbonden: ${info.deviceName}`, 'success');
                          } catch (e: any) {
                            if (!String(e?.message || '').toLowerCase().includes('no port selected')) {
                              showToast(e?.message || 'Kon USB-Serieel printer niet verbinden.', 'error');
                            }
                          } finally {
                            setPrinterHardwareBusy(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-[11px] flex items-center gap-1"
                      >
                        <Cable className="w-3.5 h-3.5" />
                        <span>USB-Serieel Koppelen</span>
                      </button>
                    )}
                    {receiptPrinter.getCapabilities().hasWebUsb && (
                      <button
                        type="button"
                        disabled={printerHardwareBusy}
                        onClick={async () => {
                          setPrinterHardwareBusy(true);
                          try {
                            const info = await receiptPrinter.connectUsb();
                            await scanAndSyncPrinterHost(false);
                            showToast(`Verbonden: ${info.deviceName}`, 'success');
                          } catch (e: any) {
                            if (!String(e?.message || '').toLowerCase().includes('no device selected')) {
                              showToast(e?.message || 'Kon WebUSB printer niet verbinden.', 'error');
                            }
                          } finally {
                            setPrinterHardwareBusy(false);
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] flex items-center gap-1"
                      >
                        <Usb className="w-3.5 h-3.5 text-emerald-400" />
                        <span>WebUSB</span>
                      </button>
                    )}
                    {receiptPrinter.getCapabilities().hasWebBluetooth && (
                      <button
                        type="button"
                        disabled={printerHardwareBusy}
                        onClick={async () => {
                          setPrinterHardwareBusy(true);
                          try {
                            const info = await receiptPrinter.connectBle();
                            await scanAndSyncPrinterHost(false);
                            showToast(`Verbonden: ${info.deviceName}`, 'success');
                          } catch (e: any) {
                            if (!String(e?.message || '').toLowerCase().includes('cancelled')) {
                              showToast(e?.message || 'Kon Bluetooth printer niet verbinden.', 'error');
                            }
                          } finally {
                            setPrinterHardwareBusy(false);
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] flex items-center gap-1"
                      >
                        <Bluetooth className="w-3.5 h-3.5 text-blue-400" />
                        <span>Bluetooth</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Netwerk LAN Bonprinter (Raw TCP Poort 9100 + Lokale Bridge) */}
            <div className="p-3.5 rounded-xl bg-slate-900/90 border border-cyan-500/25 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-cyan-400" />
                  <div>
                    <div className="font-black text-white text-xs">
                      Netwerk Bonprinter (LAN IP · Poort 9100)
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Voor Wi-Fi / LAN thermische printers (zoals 192.168.192.168 op poort 9100)
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      localPrinterHardware?.networkBridgeOnline
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    {localPrinterHardware?.networkBridgeOnline
                      ? 'Lokale Bridge actief (127.0.0.1:9109)'
                      : 'Lokale Bridge uit'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNetworkBridgeGuide((prev) => !prev)}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 font-bold text-[10px] flex items-center gap-1"
                  >
                    <Terminal className="w-3 h-3" />
                    <span>{showNetworkBridgeGuide ? 'Verberg Bridge Hulp' : 'Terminal Bridge'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <div className="sm:col-span-5 space-y-1">
                  <label className="text-[10px] font-bold text-slate-400">Printer IP-adres</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={printerDraft.networkHost || ''}
                      onChange={(e) => {
                        setNetworkErrorHint('');
                        setPrinterDraft((prev) => ({
                          ...prev,
                          networkHost: e.target.value,
                          connectionType: 'network',
                        }));
                      }}
                      placeholder="192.168.192.168"
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono text-xs"
                    />
                    {!printerDraft.networkHost && (
                      <button
                        type="button"
                        onClick={() =>
                          setPrinterDraft((prev) => ({
                            ...prev,
                            networkHost: '192.168.192.168',
                            networkPort: prev.networkPort || 9100,
                            connectionType: 'network',
                          }))
                        }
                        className="shrink-0 px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 font-mono text-[10px] font-bold"
                        title="Vul 192.168.192.168 in"
                      >
                        192.168.192.168
                      </button>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[10px] font-bold text-slate-400">TCP Poort</label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={printerDraft.networkPort || 9100}
                    onChange={(e) =>
                      setPrinterDraft((prev) => ({
                        ...prev,
                        networkPort: Math.max(1, Math.min(65535, Number(e.target.value) || 9100)),
                      }))
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-white font-mono text-xs"
                  />
                </div>

                <div className="sm:col-span-3 space-y-1">
                  <label className="text-[10px] font-bold text-slate-400">Bridge URL (optioneel)</label>
                  <input
                    type="text"
                    value={printerDraft.networkBridgeUrl || 'http://127.0.0.1:9109'}
                    onChange={(e) =>
                      setPrinterDraft((prev) => ({ ...prev, networkBridgeUrl: e.target.value }))
                    }
                    placeholder="http://127.0.0.1:9109"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-slate-300 font-mono text-[11px]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <button
                    type="button"
                    disabled={printerHardwareBusy}
                    onClick={async () => {
                      const target = parseNetworkTarget(
                        printerDraft.networkHost || '192.168.192.168',
                        printerDraft.networkPort || 9100
                      );
                      if (!target.host) {
                        showToast('Vul eerst een geldig IP-adres in.', 'warning');
                        return;
                      }
                      setPrinterHardwareBusy(true);
                      setNetworkErrorHint('');
                      try {
                        const info = await receiptPrinter.connectNetwork(
                          target.host,
                          target.port,
                          printerDraft.networkBridgeUrl || 'http://127.0.0.1:9109'
                        );
                        const nextCfg: ReceiptPrinterConfig = {
                          ...printerDraft,
                          connectionType: 'network',
                          networkHost: target.host,
                          networkPort: target.port,
                        };
                        setPrinterDraft(nextCfg);
                        await updateReceiptPrinterConfig(nextCfg);
                        await scanAndSyncPrinterHost(false);
                        showToast(`Verbonden met ${info.deviceName}!`, 'success');
                      } catch (e: any) {
                        const msg = e?.message || `Kan ${target.host}:${target.port} niet bereiken.`;
                        setNetworkErrorHint(msg);
                        setShowNetworkBridgeGuide(true);
                        showToast(msg, 'error');
                      } finally {
                        setPrinterHardwareBusy(false);
                      }
                    }}
                    className="w-full py-2 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-black text-xs shadow flex items-center justify-center gap-1"
                  >
                    <Wifi className="w-3.5 h-3.5" />
                    <span>Verbind IP</span>
                  </button>
                </div>
              </div>

              {networkErrorHint && (
                <div className="p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200 text-[11px] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <span>{networkErrorHint}</span>
                </div>
              )}

              {(showNetworkBridgeGuide || (!localPrinterHardware?.networkBridgeOnline && !printerConnectionInfo.connected)) && (
                <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2 text-[11px]">
                  <div className="text-slate-300 leading-relaxed">
                    <span className="font-black text-cyan-300">Waarom ziet de cloud-website {printerDraft.networkHost || '192.168.192.168'} niet direct?</span>{' '}
                    Een website op internet mag uit veiligheid geen directe TCP-verbinding naar een privé LAN-IP openen en draait niet op jouw Wi-Fi. Start op je Linux/Ubuntu-laptop (waarmee <code className="text-amber-300">nc {printerDraft.networkHost || '192.168.192.168'} {printerDraft.networkPort || 9100}</code> al werkt) één keer deze lokale bridge:
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const cmd = getNetworkPrinterBridgeCommand(
                          printerDraft.networkHost || '192.168.192.168',
                          printerDraft.networkPort || 9100
                        );
                        try {
                          await navigator.clipboard.writeText(cmd);
                          showToast('Terminal-commando gekopieerd! Plak in Ubuntu terminal.', 'success');
                        } catch {
                          showToast('Kopiëren mislukt; selecteer de tekst hieronder.', 'warning');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 font-bold text-[11px] flex items-center gap-1.5"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Kopieer Terminal Commando</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const script = getNetworkPrinterBridgeScript(
                          printerDraft.networkHost || '192.168.192.168',
                          printerDraft.networkPort || 9100
                        );
                        const blob = new Blob([script], { type: 'text/x-python;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = 'werkpay_printer_bridge.py';
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        URL.revokeObjectURL(url);
                        showToast('werkpay_printer_bridge.py gedownload (start met: python3 werkpay_printer_bridge.py)', 'info');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-[11px] flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download bridge.py</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPrinterDraft((prev) => ({
                          ...prev,
                          autoConnectNetwork: prev.autoConnectNetwork === false,
                        }))
                      }
                      className={`ml-auto px-2.5 py-1 rounded-lg border text-[10px] font-bold ${
                        printerDraft.autoConnectNetwork !== false
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      Auto-verbinden IP: {printerDraft.autoConnectNetwork !== false ? 'AAN' : 'UIT'}
                    </button>
                  </div>
                  <pre className="p-2.5 rounded-lg bg-black/70 border border-slate-800 text-[10px] text-emerald-300 font-mono overflow-x-auto max-h-28 select-all">
                    {getNetworkPrinterBridgeCommand(
                      printerDraft.networkHost || '192.168.192.168',
                      printerDraft.networkPort || 9100
                    )}
                  </pre>
                </div>
              )}
            </div>

            {/* Host Mode & Apparatenlijst */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-400">Printer-routing over apparaten</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'auto', label: 'Automatisch', desc: 'Zoek verbonden PC' },
                    { id: 'specific', label: 'Vast apparaat', desc: 'Kies host-apparaat' },
                    { id: 'local_only', label: 'Alleen lokaal', desc: 'Geen netwerk-print' },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() =>
                        setPrinterDraft((prev) => ({
                          ...prev,
                          printerHostMode: mode.id as any,
                        }))
                      }
                      className={`p-2 rounded-xl border text-left transition ${
                        printerDraft.printerHostMode === mode.id
                          ? 'bg-cyan-500/20 border-cyan-400 text-white'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="font-bold text-[11px]">{mode.label}</div>
                      <div className="text-[10px] text-slate-400 leading-tight mt-0.5">{mode.desc}</div>
                    </button>
                  ))}
                </div>

                {printerDraft.printerHostMode === 'specific' && (
                  <select
                    value={printerDraft.preferredPrinterDeviceId}
                    onChange={(e) =>
                      setPrinterDraft((prev) => ({ ...prev, preferredPrinterDeviceId: e.target.value }))
                    }
                    className="w-full mt-1.5 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white text-xs font-semibold"
                  >
                    <option value="">-- Kies voorkeursapparaat --</option>
                    {printerHosts.map((h) => (
                      <option key={h.deviceId} value={h.deviceId}>
                        {h.deviceLabel} ({h.userName}) {h.connected ? `• ${h.printerName}` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-400">
                  Online Apparaten ({printerHosts.length})
                </label>
                <div className="max-h-28 overflow-y-auto space-y-1.5 pr-1">
                  {printerHosts.length === 0 ? (
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-slate-500">
                      Nog geen apparaten aangemeld. Klik op &quot;Nu Scannen&quot;.
                    </div>
                  ) : (
                    printerHosts.map((h) => (
                      <div
                        key={h.deviceId}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-200 truncate flex items-center gap-1.5">
                            <span>{h.deviceLabel}</span>
                            {h.deviceId === deviceId && (
                              <span className="px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 text-[9px] font-black">
                                Dit apparaat
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {h.userName} · {h.posScreen}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full font-bold text-[10px] ${
                            h.connected
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : h.hasPairedSerial || h.hasPairedUsb
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {h.connected
                            ? `Printer (${h.transport === 'network' ? 'LAN IP' : h.transport?.toUpperCase() || 'OK'})`
                            : h.hasPairedSerial
                            ? 'Poort klaar'
                            : 'Geen printer'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 2. Bon-lengte & Compactheid (Geen 15 meter bon!) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Scissors className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Bon-lengte / Compactheid (voorkomt 15-meter bonnen)</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'ultra_compact',
                      title: 'Extra Kort',
                      desc: 'Alleen #nr, items & totaal (geen witruimte)',
                    },
                    {
                      id: 'compact',
                      title: 'Compact (Aanbevolen)',
                      desc: 'Korte bon met besteltype & klantnaam',
                    },
                    {
                      id: 'normal',
                      title: 'Uitgebreid',
                      desc: 'Met subtitel, alle betaaldetails & voettekst',
                    },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setPrinterDraft((prev) => ({ ...prev, receiptStyle: st.id as any }))}
                      className={`p-2.5 rounded-xl border text-left transition ${
                        printerDraft.receiptStyle === st.id
                          ? 'bg-cyan-500/20 border-cyan-400 text-white shadow'
                          : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="font-black text-xs">{st.title}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">{st.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Papierbreedte / Rolformaat</span>
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {RECEIPT_SIZE_LIST.map((sz) => (
                    <button
                      key={sz.id}
                      type="button"
                      onClick={() => setPrinterDraft((prev) => ({ ...prev, receiptSize: sz.id }))}
                      className={`p-2 rounded-xl border text-left transition ${
                        printerDraft.receiptSize === sz.id
                          ? 'bg-cyan-500/20 border-cyan-400 text-white shadow'
                          : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="font-black text-xs">{sz.shortLabel}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{sz.description}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-200">
                      Horizontale uitlijning (Links ← → Rechts verschuiven)
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Zakt de bon/barcode te ver naar rechts of wordt hij rechts afgekapt? Schuif naar links (-2 of -4).
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setPrinterDraft((prev) => ({
                          ...prev,
                          leftOffsetCols: Math.max(-8, (prev.leftOffsetCols ?? 0) - 1),
                        }))
                      }
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-black text-xs border border-slate-700"
                    >
                      ← -1
                    </button>
                    <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-cyan-300 font-mono font-bold text-xs min-w-[54px] text-center">
                      {(printerDraft.leftOffsetCols ?? 0) > 0
                        ? `+${printerDraft.leftOffsetCols}`
                        : printerDraft.leftOffsetCols ?? 0}{' '}
                      kol
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPrinterDraft((prev) => ({
                          ...prev,
                          leftOffsetCols: Math.min(6, (prev.leftOffsetCols ?? 0) + 1),
                        }))
                      }
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-black text-xs border border-slate-700"
                    >
                      +1 →
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { val: -4, label: '⬅️ Veel naar links (-4)' },
                    { val: -2, label: '⬅️ Iets naar links (-2)' },
                    { val: 0, label: '⬛ Standaard (0)' },
                    { val: 2, label: '➡️ Iets naar rechts (+2)' },
                  ].map((preset) => {
                    const active = (printerDraft.leftOffsetCols ?? 0) === preset.val;
                    return (
                      <button
                        key={preset.val}
                        type="button"
                        onClick={() => setPrinterDraft((prev) => ({ ...prev, leftOffsetCols: preset.val }))}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                          active
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-400">Witregels voor afsnijden</label>
                  <select
                    value={printerDraft.feedLines}
                    onChange={(e) => setPrinterDraft((prev) => ({ ...prev, feedLines: Number(e.target.value) }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-white font-semibold"
                  >
                    <option value={0}>0 regels (super kort)</option>
                    <option value={1}>1 regel</option>
                    <option value={2}>2 regels (standaard)</option>
                    <option value={3}>3 regels</option>
                    <option value={4}>4 regels</option>
                    <option value={5}>5 regels</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-400">Kopieën</label>
                  <select
                    value={printerDraft.copies}
                    onChange={(e) => setPrinterDraft((prev) => ({ ...prev, copies: Number(e.target.value) }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-white font-semibold"
                  >
                    <option value={1}>1× Bon</option>
                    <option value={2}>2× Bon (dubbel)</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setPrinterDraft((prev) => ({ ...prev, cutPaper: !prev.cutPaper }))}
                  className={`p-2 rounded-xl border text-left flex items-center justify-between gap-2 ${
                    printerDraft.cutPaper
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <span className="text-[11px] font-bold">Papier afsnijden</span>
                  <span className="text-[10px] font-black">{printerDraft.cutPaper ? 'AAN' : 'UIT'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPrinterDraft((prev) => ({ ...prev, compactText: !prev.compactText }))}
                  className={`p-2 rounded-xl border text-left flex items-center justify-between gap-2 ${
                    printerDraft.compactText
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <span className="text-[11px] font-bold">Strakke regels</span>
                  <span className="text-[10px] font-black">{printerDraft.compactText ? 'AAN' : 'UIT'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                {[
                  { key: 'showHeader', label: 'Winkelkop tonen' },
                  { key: 'showOrderType', label: 'Afhalen/Tafel tonen' },
                  { key: 'showItemNotes', label: 'Extra opties/notities' },
                  { key: 'showCustomerInfo', label: 'Klant op bon' },
                  { key: 'showPaymentDetails', label: 'Betaalinfo op bon' },
                  { key: 'showFooter', label: 'Voettekst tonen' },
                  { key: 'showOrderQr', label: 'QR-code op bestelbon' },
                ].map((toggle) => {
                  const active = Boolean((printerDraft as any)[toggle.key]);
                  return (
                    <button
                      key={toggle.key}
                      type="button"
                      onClick={() =>
                        setPrinterDraft((prev) => ({
                          ...prev,
                          [toggle.key]: !active,
                        }))
                      }
                      className={`px-2.5 py-2 rounded-xl border text-left font-bold flex items-center justify-between gap-2 transition ${
                        active
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      <span className="text-[11px] leading-tight">{toggle.label}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                          active ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {active ? 'AAN' : 'UIT'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-400">Koptekst (onder naam)</label>
                  <input
                    value={printerDraft.headerSubtitle}
                    onChange={(e) => setPrinterDraft((prev) => ({ ...prev, headerSubtitle: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                    placeholder="Filiaal #1"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-400">Voettekst (alleen als voettekst AAN staat)</label>
                  <input
                    value={printerDraft.footerText}
                    onChange={(e) => setPrinterDraft((prev) => ({ ...prev, footerText: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                    placeholder="Bedankt!"
                  />
                </div>
              </div>

              {printerDraft.showOrderQr && (
                <div className="space-y-1 text-xs">
                  <label className="text-[11px] font-bold text-emerald-300">
                    QR-code link volgwebsite (leeg = automatisch huidige GitHub Pages site + {'?screen=volgscherm&track={orderNo}'})
                  </label>
                  <input
                    value={printerDraft.orderQrText || ''}
                    onChange={(e) => setPrinterDraft((prev) => ({ ...prev, orderQrText: e.target.value }))}
                    className="w-full bg-slate-950 border border-emerald-500/40 rounded-xl px-3 py-2 text-white font-mono"
                    placeholder="https://jouw-naam.github.io/jouw-repo/?screen=volgscherm&track={orderNo}"
                  />
                  <p className="text-[10px] text-slate-400">
                    Tip: gebruik {'{orderNo}'} voor het bonnummer. Laat leeg om automatisch de huidige website-URL (zoals je GitHub Pages link) te gebruiken.
                  </p>
                </div>
              )}
            </div>

            {/* Live Mini Bon Preview */}
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col justify-between">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2">
                Live Bon Voorbeeld ({printerDraft.receiptSize})
              </div>
              <div className="bg-white text-slate-900 rounded-lg p-3 font-mono text-[10px] leading-tight shadow-inner mx-auto w-full max-w-[210px] space-y-1">
                {printerDraft.showHeader && (
                  <div className="text-center border-b border-dashed border-slate-400 pb-1">
                    <div className="font-black text-xs">{brandName || 'Werkdonalds'}</div>
                    {printerDraft.receiptStyle === 'normal' && printerDraft.headerSubtitle && (
                      <div className="text-[9px] text-slate-600">{printerDraft.headerSubtitle}</div>
                    )}
                  </div>
                )}
                <div className="flex justify-between font-bold">
                  <span>BON #104</span>
                  <span>14:32</span>
                </div>
                {printerDraft.showOrderType && printerDraft.receiptStyle !== 'ultra_compact' && (
                  <div className="text-[9px]">Afhalen · {printerDraft.showCustomerInfo ? 'Joas' : ''}</div>
                )}
                <div className="border-t border-dashed border-slate-400 pt-1 space-y-0.5">
                  <div className="flex justify-between">
                    <span>1x Cheeseburger</span>
                    <span>€4,50</span>
                  </div>
                  {printerDraft.showItemNotes && printerDraft.receiptStyle !== 'ultra_compact' && (
                    <div className="text-[9px] text-slate-500 pl-2">+ Extra saus</div>
                  )}
                  <div className="flex justify-between">
                    <span>1x Friet Groot</span>
                    <span>€3,00</span>
                  </div>
                </div>
                <div className="border-t border-dashed border-slate-400 pt-1 flex justify-between font-black text-[11px]">
                  <span>TOTAAL</span>
                  <span>€7,50</span>
                </div>
                {printerDraft.showPaymentDetails && printerDraft.receiptStyle !== 'ultra_compact' && (
                  <div className="text-[9px] text-slate-600">Betaald: WerkPay</div>
                )}
                {printerDraft.showOrderQr && (
                  <div className="flex flex-col items-center py-1 border-t border-dashed border-slate-300 gap-0.5">
                    <div className="w-10 h-10 border-2 border-slate-900 rounded bg-slate-100 flex items-center justify-center text-[8px] font-black text-slate-900">
                      QR
                    </div>
                    <div className="text-[7px] text-slate-600 text-center">Scan voor bon &amp; status</div>
                  </div>
                )}
                {printerDraft.showFooter && printerDraft.footerText && (
                  <div className="text-center text-[9px] text-slate-500 border-t border-dashed border-slate-300 pt-1">
                    {printerDraft.footerText}
                  </div>
                )}
              </div>
              <div className="text-[10px] text-slate-500 text-center mt-2">
                Feed: {printerDraft.feedLines} regel(s) · {printerDraft.cutPaper ? 'Snijden' : 'Niet snijden'}
              </div>
              <button
                type="button"
                disabled={savingPrinterConfig}
                onClick={() => handleSavePrinterSettings(false)}
                className={`w-full mt-3 py-2 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition ${
                  hasUnsavedPrinterChanges
                    ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-lg'
                    : 'bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200'
                }`}
              >
                <Database className="w-3.5 h-3.5" />
                <span>
                  {savingPrinterConfig
                    ? 'Opslaan...'
                    : hasUnsavedPrinterChanges
                    ? `Bon-formaat (${printerDraft.receiptSize}) opslaan`
                    : `Opgeslagen (${printerDraft.receiptSize})`}
                </span>
              </button>
            </div>
          </div>

          {/* 3. USB-Serieel Hardware & Printmethode */}
          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
            <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
              <Cable className="w-3.5 h-3.5 text-cyan-400" />
              <span>USB-Serieel &amp; Verbinding</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-400">Printmethode</label>
                <select
                  value={printerDraft.printMode}
                  onChange={(e) => setPrinterDraft((prev) => ({ ...prev, printMode: e.target.value as any }))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-white font-semibold"
                >
                  <option value="auto_escpos">Direct Thermisch</option>
                  <option value="ask">Kiezen in pop-up</option>
                  <option value="browser">Systeem / PDF</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-400">Type</label>
                <select
                  value={printerDraft.connectionType}
                  onChange={(e) => setPrinterDraft((prev) => ({ ...prev, connectionType: e.target.value as any }))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-white font-semibold"
                >
                  <option value="network">Netwerk (IP:9100)</option>
                  <option value="serial">USB-Serieel</option>
                  <option value="usb">WebUSB</option>
                  <option value="ble">Bluetooth</option>
                  <option value="browser">Systeem / PDF</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-400">Baudrate</label>
                <select
                  value={printerDraft.baudRate}
                  onChange={(e) => setPrinterDraft((prev) => ({ ...prev, baudRate: Number(e.target.value) }))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-white font-mono"
                >
                  <option value={9600}>9600</option>
                  <option value={19200}>19200</option>
                  <option value={38400}>38400</option>
                  <option value={57600}>57600</option>
                  <option value={115200}>115200</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-400">Databits</label>
                <select
                  value={printerDraft.serialDataBits}
                  onChange={(e) =>
                    setPrinterDraft((prev) => ({ ...prev, serialDataBits: Number(e.target.value) === 7 ? 7 : 8 }))
                  }
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-white font-mono"
                >
                  <option value={8}>8N1 (Standaard)</option>
                  <option value={7}>7N1</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-400">Flow Control</label>
                <select
                  value={printerDraft.serialFlowControl}
                  onChange={(e) =>
                    setPrinterDraft((prev) => ({
                      ...prev,
                      serialFlowControl: e.target.value === 'hardware' ? 'hardware' : 'none',
                    }))
                  }
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-white font-semibold"
                >
                  <option value="none">Geen</option>
                  <option value="hardware">Hardware (RTS/CTS)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-400">Tekenset</label>
                <select
                  value={printerDraft.characterSet}
                  onChange={(e) =>
                    setPrinterDraft((prev) => ({
                      ...prev,
                      characterSet: e.target.value === 'pc858' ? 'pc858' : 'ascii',
                    }))
                  }
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-2 text-white font-semibold"
                >
                  <option value="ascii">ASCII (EUR)</option>
                  <option value="pc858">PC858 (€ teken)</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                setPrinterDraft((prev) => ({ ...prev, autoReconnectSerial: !prev.autoReconnectSerial }))
              }
              className={`px-3 py-2 rounded-xl border text-left font-bold flex items-center justify-between gap-3 text-xs ${
                printerDraft.autoReconnectSerial
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                  : 'bg-slate-900 border-slate-800 text-slate-400'
              }`}
            >
              <span>USB-Serieel automatisch herverbinden bij openen of inpluggen</span>
              <span className="text-[10px] font-black">{printerDraft.autoReconnectSerial ? 'AAN' : 'UIT'}</span>
            </button>
          </div>

          {/* 4. Wie mag/moet printen? (Accounts & Betaalmethoden) */}
          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-cyan-400" />
                <span>Welke accounts mogen een bon printen?</span>
              </div>
              <span className="text-[10px] text-slate-400">
                Geldt voor auto-print én printknop
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              {[
                { id: 'all', title: 'Alle accounts', desc: 'Iedereen (incl. gasten)' },
                { id: 'only_selected', title: 'Alleen gekozen', desc: 'Whitelist van accounts' },
                { id: 'except_selected', title: 'Iedereen behalve gekozen', desc: 'Blacklist van accounts' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPrinterDraft((prev) => ({ ...prev, accountFilterMode: m.id as any }))}
                  className={`p-2.5 rounded-xl border text-left transition ${
                    printerDraft.accountFilterMode === m.id
                      ? 'bg-cyan-500/20 border-cyan-400 text-white'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="font-black text-xs">{m.title}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{m.desc}</div>
                </button>
              ))}
            </div>

            {printerDraft.accountFilterMode !== 'all' && (
              <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-300">
                    {printerDraft.accountFilterMode === 'only_selected'
                      ? 'Aangevinkte accounts MOGEN printen:'
                      : 'Aangevinkte accounts MOGEN NIET printen:'}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setPrinterDraft((prev) => ({
                          ...prev,
                          accountFilterMode: 'only_selected',
                          selectedAccounts: ['joas'],
                        }))
                      }
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-cyan-300"
                    >
                      Alleen Joas
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPrinterDraft((prev) => ({
                          ...prev,
                          accountFilterMode: 'only_selected',
                          selectedAccounts: posUsers.map((u) => u.username.trim().toLowerCase()),
                        }))
                      }
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-emerald-300"
                    >
                      Alleen Personeel (geen gast)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrinterDraft((prev) => ({ ...prev, selectedAccounts: [] }))}
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-300"
                    >
                      Leegmaken
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    { key: 'gast', label: 'Gast / Klant zonder login' },
                    ...posUsers.map((u) => ({
                      key: u.username.trim().toLowerCase(),
                      label: `${u.name || u.username} (@${u.username})`,
                    })),
                  ].map((acc) => {
                    const checked = (printerDraft.selectedAccounts || []).includes(acc.key);
                    return (
                      <button
                        key={acc.key}
                        type="button"
                        onClick={() =>
                          setPrinterDraft((prev) => {
                            const cur = new Set(prev.selectedAccounts || []);
                            if (cur.has(acc.key)) cur.delete(acc.key);
                            else cur.add(acc.key);
                            return { ...prev, selectedAccounts: Array.from(cur) };
                          })
                        }
                        className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition ${
                          checked
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {checked && <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />}
                        <span>{acc.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Betaalmethodes */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-bold text-slate-400 mr-1">Printen bij betaalmethode:</span>
              {[
                { id: 'workpay', label: 'WerkPay' },
                { id: 'cash', label: 'Contant' },
                { id: 'giftcard', label: 'Cadeaubon' },
              ].map((pm) => {
                const active = (printerDraft.allowedPaymentMethods || []).includes(pm.id as any);
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() =>
                      setPrinterDraft((prev) => {
                        const cur = new Set(prev.allowedPaymentMethods || []);
                        if (cur.has(pm.id as any)) {
                          if (cur.size > 1) cur.delete(pm.id as any);
                        } else {
                          cur.add(pm.id as any);
                        }
                        return { ...prev, allowedPaymentMethods: Array.from(cur) as any };
                      })
                    }
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold transition ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    {pm.label} {active ? '✓' : ''}
                  </button>
                );
              })}
            </div>

            {/* Gedrag toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs pt-1">
              {[
                { key: 'autoPrintOnOrder', label: 'Auto printen na order' },
                { key: 'showReceiptPopup', label: 'Bon pop-up tonen' },
                { key: 'hidePopupForBlockedAccounts', label: 'Pop-up verbergen bij blok' },
                { key: 'openCashDrawer', label: 'Kassalade openen' },
              ].map((toggle) => {
                const active = Boolean((printerDraft as any)[toggle.key]);
                return (
                  <button
                    key={toggle.key}
                    type="button"
                    onClick={() =>
                      setPrinterDraft((prev) => ({
                        ...prev,
                        [toggle.key]: !active,
                      }))
                    }
                    className={`p-2.5 rounded-xl border text-left font-bold flex items-center justify-between gap-2 transition ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <span className="text-[11px] leading-tight">{toggle.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                        active ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {active ? 'AAN' : 'UIT'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Anti-spam bonbeveiliging (alleen voor niet-medewerker apparaten) */}
            <div className="p-3 rounded-xl bg-slate-900/90 border border-amber-500/30 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-amber-300 text-[11px]">
                    Anti-spam bonbeveiliging (medewerkers vrijgesteld)
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Vraagt eerst toestemming aan een medewerker bij vaak printen of extra lange bonnen.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPrinterDraft((prev) => ({
                      ...prev,
                      antiSpamEnabled: prev.antiSpamEnabled === false ? true : false,
                    }))
                  }
                  className={`px-3 py-1 rounded-lg border text-[11px] font-black transition ${
                    printerDraft.antiSpamEnabled !== false
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  {printerDraft.antiSpamEnabled !== false ? 'AAN' : 'UIT'}
                </button>
              </div>
              {printerDraft.antiSpamEnabled !== false && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div>
                    <label className="text-slate-400 block mb-0.5">Max prints / periode</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={printerDraft.antiSpamMaxPrintsPerWindow ?? 3}
                      onChange={(e) =>
                        setPrinterDraft((prev) => ({
                          ...prev,
                          antiSpamMaxPrintsPerWindow: Math.max(1, Math.min(20, Number(e.target.value) || 3)),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 block mb-0.5">Periode (sec)</label>
                    <input
                      type="number"
                      min={30}
                      max={600}
                      step={10}
                      value={printerDraft.antiSpamWindowSec ?? 120}
                      onChange={(e) =>
                        setPrinterDraft((prev) => ({
                          ...prev,
                          antiSpamWindowSec: Math.max(30, Math.min(600, Number(e.target.value) || 120)),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 block mb-0.5">Max items per bon</label>
                    <input
                      type="number"
                      min={4}
                      max={100}
                      value={printerDraft.antiSpamMaxOrderItems ?? 10}
                      onChange={(e) =>
                        setPrinterDraft((prev) => ({
                          ...prev,
                          antiSpamMaxOrderItems: Math.max(4, Math.min(100, Number(e.target.value) || 10)),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 block mb-0.5">Max regels vrije bon</label>
                    <input
                      type="number"
                      min={5}
                      max={60}
                      value={printerDraft.antiSpamMaxCustomLines ?? 15}
                      onChange={(e) =>
                        setPrinterDraft((prev) => ({
                          ...prev,
                          antiSpamMaxCustomLines: Math.max(5, Math.min(60, Number(e.target.value) || 15)),
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-white"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 5. Duidelijke Opslaan-balk onderaan */}
          <div
            className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
              hasUnsavedPrinterChanges
                ? 'bg-amber-500/10 border-amber-400/50'
                : 'bg-slate-950/90 border-slate-800'
            }`}
          >
            <div className="text-xs">
              <div className={`font-black ${hasUnsavedPrinterChanges ? 'text-amber-300' : 'text-emerald-300'}`}>
                {hasUnsavedPrinterChanges
                  ? 'Je hebt nog niet-opgeslagen bon-instellingen'
                  : 'Alle bon-instellingen zijn opgeslagen voor iedereen'}
              </div>
              <div className="text-[11px] text-slate-400">
                Formaat: {printerDraft.receiptSize} · Stijl:{' '}
                {printerDraft.receiptStyle === 'ultra_compact'
                  ? 'Extra Kort'
                  : printerDraft.receiptStyle === 'normal'
                  ? 'Uitgebreid'
                  : 'Compact'}{' '}
                · Auto-print: {printerDraft.autoPrintOnOrder ? 'AAN' : 'UIT'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {printerConnectionInfo.connected && (
                <button
                  type="button"
                  disabled={savingPrinterConfig || printerHardwareBusy}
                  onClick={() => handleSavePrinterSettings(true)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-cyan-300 border border-cyan-500/30 font-bold text-xs flex items-center gap-1.5 transition"
                >
                  <Printer className="w-4 h-4" />
                  <span>Opslaan &amp; Testbon</span>
                </button>
              )}
              <button
                type="button"
                disabled={savingPrinterConfig}
                onClick={() => handleSavePrinterSettings(false)}
                className={`px-5 py-2 rounded-xl disabled:opacity-50 font-black text-xs shadow flex items-center gap-1.5 transition ${
                  hasUnsavedPrinterChanges
                    ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                    : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                }`}
              >
                <Database className="w-4 h-4" />
                <span>{savingPrinterConfig ? 'Opslaan...' : 'Bon-instellingen Opslaan'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bestelstop Config Modal */}
      {showBestelstopModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm p-5 space-y-4">
            <h3 className="font-bold text-white">Bestelstop Instellen</h3>
            
            <div className="space-y-2">
              <label className="text-xs text-slate-400">Status bericht:</label>
              <textarea 
                value={customBestelstopText} 
                onChange={e => setCustomBestelstopText(e.target.value)} 
                className="w-full bg-slate-950 border border-slate-800 p-2 text-white rounded-lg text-sm h-20"
                placeholder="Bijv: 🛑 Tijdelijke bestelstop..."
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs text-slate-400">Snelle templates:</label>
              <div className="flex flex-wrap gap-2">
                {[
                  '🛑 Drukte: Wegens extreme drukte tijdelijk gesloten.', 
                  '🛠️ Onderhoud: Systeem onderhoud, even geduld.', 
                  '🔌 Storing: Tijdelijke technische storing.', 
                  '🍔 Voorraad: Voorraad op, helaas.',
                  '📢 Vakantie: Even eruit, tot snel!'
                ].map(template => (
                  <button 
                    key={template}
                    onClick={() => setCustomBestelstopText(template)}
                    className="px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded text-[10px] text-slate-300 text-left"
                  >
                    {template}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-4 pt-4 border-t border-slate-800">
              <h4 className="font-bold text-slate-200 text-sm">Layout Customization</h4>
              
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] text-slate-400">Titel</label>
                  <input 
                    value={stopTitle}
                    onChange={e => setStopTitle(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 p-2 text-white rounded-lg text-xs"
                    placeholder="Titel bovenin"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-slate-400">Thema Kleur</label>
                  <select 
                    value={stopTheme}
                    onChange={e => setStopTheme(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 p-2 text-white rounded-lg text-xs"
                  >
                    <option value="rose">Rood (Standaard)</option>
                    <option value="amber">Oranje/Amber</option>
                    <option value="emerald">Groen</option>
                    <option value="blue">Blauw</option>
                    <option value="slate">Donker Grijs</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] text-slate-400">Icoontje (Emoji)</label>
                  <div className="space-y-2">
                    <input 
                      value={stopIcon}
                      onChange={e => setStopIcon(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 p-2 text-white rounded-lg text-xs"
                      placeholder="Bijv: 🛑 of 🛠️"
                    />
                    <QuickEmojiSelector onSelect={setStopIcon} current={stopIcon} />
                  </div>
                </div>
                <div className="flex flex-col justify-end">
                   <div className="flex items-center justify-between text-[11px] text-slate-300 mb-2">
                    <span>Blokkeer Afhaal</span>
                    <input 
                      type="checkbox" 
                      className="toggle toggle-xs" 
                      checked={stopBlockPickup} 
                      onChange={e => setStopBlockPickup(e.target.checked)} 
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Toon Klok</span>
                <input 
                  type="checkbox" 
                  className="toggle toggle-sm" 
                  checked={stopShowClock} 
                  onChange={e => setStopShowClock(e.target.checked)} 
                />
              </div>

              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Toon Nieuwsbalk</span>
                <input 
                  type="checkbox" 
                  className="toggle toggle-sm" 
                  checked={stopShowNews} 
                  onChange={e => setStopShowNews(e.target.checked)} 
                />
              </div>
            </div>

            <button onClick={handleUpdateBestelstop} className="w-full bg-blue-600 hover:bg-blue-500 text-white p-2.5 rounded-xl font-bold text-sm transition">
              Bestelstop Activeren
            </button>
            <button 
              onClick={() => setShowBestelstopModal(false)}
              className="w-full bg-slate-800 hover:bg-slate-700 text-slate-300 p-2.5 rounded-xl font-bold text-sm transition"
            >
              Annuleren
            </button>
          </div>
        </div>
      )}

      {/* Cadeaubonnen & Privé Cards Beheer */}
      <div id="sec-giftcards" className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-4 scroll-mt-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-sm text-white flex items-center gap-2">
              <Gift className="w-4 h-4 text-purple-400" />
              <span>💳 Alle Cadeaukaarten &amp; Privé Cards ({giftCards.length})</span>
            </h2>
            <p className="text-xs text-slate-400">Bekijk alle huidige cadeaukaarten, ook privé/personeelskaarten en vouchers</p>
          </div>

          {/* Filter Toggles */}
          <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setGiftCardFilter('all')}
              className={`px-2.5 py-1 rounded-lg font-bold transition ${giftCardFilter === 'all' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              Alle ({giftCards.length})
            </button>
            <button
              type="button"
              onClick={() => setGiftCardFilter('private')}
              className={`px-2.5 py-1 rounded-lg font-bold transition ${giftCardFilter === 'private' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              🔒 Privé
            </button>
            <button
              type="button"
              onClick={() => setGiftCardFilter('active')}
              className={`px-2.5 py-1 rounded-lg font-bold transition ${giftCardFilter === 'active' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              🟢 Actief Saldo
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* List / Search View */}
          <div className="lg:col-span-7 space-y-2.5">
            <div className="relative">
              <input
                type="text"
                value={giftCardSearch}
                onChange={e => setGiftCardSearch(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && giftCardSearch.trim()) {
                    e.preventDefault();
                    const clean = giftCardSearch.trim().toUpperCase();
                    const match = giftCards.find(g => g.code.toUpperCase() === clean);
                    if (match) {
                      try { AudioFX.success(); } catch {}
                      showToast(`🎁 ${match.code} — Saldo: ${euro(match.current_balance)}`, 'success');
                    } else {
                      showToast(`Geen exacte cadeaubon voor "${clean}".`, 'info');
                    }
                  }
                }}
                placeholder="🔍 Scan barcode (USB) of zoek code, ontvanger, afzender..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-3 pr-28 py-2 text-xs text-white placeholder-slate-500 focus:border-purple-500 outline-none"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-cyan-300 flex items-center gap-1 pointer-events-none">
                <Barcode className="w-3.5 h-3.5" />
                <span>USB-scan</span>
              </span>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {giftCards
                .filter(card => {
                  if (giftCardFilter === 'private' && !card.is_private && !card.notes?.includes('Privé') && !card.code.includes('PRV')) return false;
                  if (giftCardFilter === 'active' && card.current_balance <= 0) return false;
                  if (giftCardSearch) {
                    const q = giftCardSearch.toLowerCase();
                    return card.code.toLowerCase().includes(q) ||
                           (card.recipient_name && card.recipient_name.toLowerCase().includes(q)) ||
                           (card.sender_name && card.sender_name.toLowerCase().includes(q)) ||
                           (card.notes && card.notes.toLowerCase().includes(q));
                  }
                  return true;
                })
                .map(card => {
                  const isPrivate = card.is_private || card.notes?.includes('Privé') || card.code.startsWith('PRV');
                  return (
                    <div key={card.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between text-xs hover:border-slate-700 transition">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold font-mono text-purple-300 text-sm">{card.code}</span>
                          {isPrivate && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded font-black bg-purple-500/20 text-purple-300 border border-purple-500/30">
                              🔒 Privé Card
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                navigator.clipboard.writeText(card.code);
                                showToast(`Code ${card.code} gekopieerd!`, 'success');
                              } catch {
                                showToast(`Code: ${card.code}`, 'info');
                              }
                            }}
                            className="text-[10px] text-slate-400 hover:text-white underline font-mono"
                            title="Kopieer Code"
                          >
                            [Kopieer]
                          </button>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Saldo: <strong className="text-emerald-400 font-bold">{euro(card.current_balance)}</strong> / Start: {euro(card.initial_balance)}
                        </div>
                        {(card.recipient_name || card.sender_name) && (
                          <div className="text-[10px] text-slate-500 italic">
                            Voor: {card.recipient_name || 'Anoniem'} {card.sender_name ? `(Van: ${card.sender_name})` : ''}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        <button
                          type="button"
                          onClick={() => printGiftCardReceipt(card)}
                          className="px-2 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/30 font-bold text-[11px] inline-flex items-center gap-1"
                          title="Cadeaubon printen op bonprinter"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Print</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => topUpGiftCard(card.id, 5)}
                          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-[11px]"
                          title="Saldo ophogen met €5"
                        >
                          +€5
                        </button>
                        <button
                          type="button"
                          onClick={() => topUpGiftCard(card.id, 10)}
                          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-[11px]"
                          title="Saldo ophogen met €10"
                        >
                          +€10
                        </button>
                        <button
                          type="button"
                          onClick={() => topUpGiftCard(card.id, 25)}
                          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-[11px]"
                          title="Saldo ophogen met €25"
                        >
                          +€25
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteGiftCard(card.id)}
                          className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20"
                          title="Cadeaukaart Verwijderen"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Create Form */}
          <form onSubmit={(e) => handleCreateGiftCard(e, false)} className="lg:col-span-5 bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-200">+ Nieuwe Cadeaukaart / Vrijkaart</h3>
              <button
                type="button"
                onClick={() => {
                  const rand = 'GC-' + Math.floor(1000 + Math.random() * 9000) + '-' + Math.floor(1000 + Math.random() * 9000);
                  setNewGiftCode(rand);
                }}
                className="text-[10px] text-purple-400 hover:underline font-bold"
              >
                Genereer Code
              </button>
            </div>

            <input
              type="text"
              required
              value={newGiftCode}
              onChange={e => setNewGiftCode(e.target.value.toUpperCase())}
              onKeyDown={e => {
                if (e.key === 'Enter' && !newGiftAmount.trim()) {
                  e.preventDefault();
                }
              }}
              placeholder="Scan barcode of typ code (bijv. GC-...)"
              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white uppercase font-mono"
            />

            <input
              type="number"
              required
              step="1"
              value={newGiftAmount}
              onChange={e => setNewGiftAmount(e.target.value)}
              placeholder="Startsaldo in euro (€)"
              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white"
            />

            {/* Koppel aan Bestaand WerkLoyalty Account */}
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-amber-300 flex items-center gap-1">
                <Link2 className="w-3 h-3" />
                <span>Koppel aan WerkLoyalty Account:</span>
              </label>
              <select
                value={newGiftRecipientPhone}
                onChange={e => {
                  const selectedPhone = e.target.value;
                  setNewGiftRecipientPhone(selectedPhone);
                  const found = loyaltyCustomers.find(c => c.phone === selectedPhone);
                  if (found) {
                    setNewGiftRecipient(found.name);
                  }
                }}
                className="w-full bg-slate-900 border border-amber-500/30 rounded-lg px-3 py-2 text-white focus:border-amber-400 outline-none"
              >
                <option value="">-- Geen Koppeling (Losse Card) --</option>
                {loyaltyCustomers.map(cust => (
                  <option key={cust.id} value={cust.phone}>
                    {cust.name} ({cust.phone}) • {cust.tier} {cust.vipSubscriptionActive ? '👑 VIP' : ''}
                  </option>
                ))}
              </select>
            </div>

            <input
              type="text"
              value={newGiftRecipient}
              onChange={e => setNewGiftRecipient(e.target.value)}
              placeholder="Ontvanger naam (bijv. Jan de Vries)"
              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white"
            />

            <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900 border border-slate-800 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={newGiftIsPrivate}
                onChange={e => setNewGiftIsPrivate(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-purple-500"
              />
              <span className="font-bold">🔒 Markeer als Privé Card (Exclusief)</span>
            </label>

            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-lg font-extrabold bg-purple-600 hover:bg-purple-500 text-white shadow-lg shadow-purple-600/20"
              >
                + Cadeaukaart Opslaan
              </button>
              <button
                type="button"
                onClick={(e) => handleCreateGiftCard(e, true)}
                className="px-3.5 py-2.5 rounded-lg font-extrabold bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center gap-1.5 shadow-lg shadow-cyan-500/20"
                title="Opslaan en direct afdrukken met barcode"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>&amp; Print</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* 👑 WerkLoyalty Klantaccounts & VIP Leden Beheer */}
      <div id="sec-loyalty" className="bg-slate-900 border border-amber-500/30 rounded-2xl p-5 shadow space-y-4 scroll-mt-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h2 className="font-black text-base text-white flex items-center gap-2">
              <Crown className="w-5 h-5 text-amber-400" />
              <span>👑 WerkLoyalty Klantaccounts &amp; VIP Leden ({loyaltyCustomers.length})</span>
            </h2>
            <p className="text-xs text-slate-400">
              Beheer alle klantedatabase accounts, geef WerkCoins, activeer VIP abonnementen en bekijk gekoppelde cadeaukaarten.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20 text-xs font-bold font-mono">
              ⚡ Live Firebase Sync
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Account List / Search */}
          <div className="lg:col-span-8 space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={loyaltySearch}
                onChange={e => setLoyaltySearch(e.target.value)}
                placeholder="🔍 Zoek klant op naam, telefoonnummer, NFC UID of tier..."
                className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 outline-none"
              />
            </div>

            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {loyaltyCustomers
                .filter(cust => {
                  if (!loyaltySearch) return true;
                  const q = loyaltySearch.toLowerCase();
                  const uids = getLoyaltyCustomerNfcUids(cust);
                  return cust.name.toLowerCase().includes(q) ||
                         cust.phone.toLowerCase().includes(q) ||
                         cust.tier.toLowerCase().includes(q) ||
                         uids.some(u => u.toLowerCase().includes(q));
                })
                .map(cust => {
                  const isVip = cust.vipSubscriptionActive || cust.tier.includes('VIP');
                  const custUids = getLoyaltyCustomerNfcUids(cust);
                  return (
                    <div key={cust.id} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 hover:border-slate-700 transition">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-base">{isVip ? '💎' : cust.tier === 'Goud' ? '🥇' : cust.tier === 'Zilver' ? '🥈' : '🥉'}</span>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-extrabold text-white text-sm">{cust.name}</span>
                              <span className="font-mono text-xs text-slate-400">({cust.phone})</span>
                              {custUids.map((u, idx) => (
                                <span
                                  key={u}
                                  className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-mono text-[10px] font-bold"
                                >
                                  {idx === 0 ? '💳 ' : '🏷️ '}
                                  {u}
                                </span>
                              ))}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              Lid sinds: {cust.joinedDate || '2026'} • Total spent: <strong className="text-emerald-400">{euro(cust.totalSpent)}</strong>
                            </div>
                          </div>
                        </div>

                        {/* Tier & VIP Badge */}
                        <div className="flex items-center gap-1.5">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                            isVip ? 'bg-cyan-950 text-cyan-300 border-cyan-500/40' :
                            cust.tier === 'Goud' ? 'bg-amber-950 text-amber-300 border-amber-500/40' :
                            cust.tier === 'Zilver' ? 'bg-slate-800 text-slate-300 border-slate-600' :
                            'bg-amber-950/40 text-amber-600 border-amber-800/40'
                          }`}>
                            {cust.tier}
                          </span>

                          {isVip && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-black bg-amber-400 text-slate-950 flex items-center gap-1">
                              <Sparkles className="w-3 h-3" /> VIP Club
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Stats & Quick Actions Bar */}
                      <div className="flex flex-wrap items-center justify-between pt-2 border-t border-slate-900 gap-2 text-xs">
                        <div className="flex items-center gap-3">
                          <span className="font-bold text-amber-400 flex items-center gap-1">
                            🪙 {cust.coins} Coins
                          </span>
                          <span className="text-slate-400 text-[11px]">
                            🎟️ {cust.vouchers?.length || 0} Vouchers
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setNfcLinkLoyaltyCustomer(cust)}
                            className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 font-bold border border-cyan-500/30 text-[11px] flex items-center gap-1"
                          >
                            <Radio className="w-3 h-3" />
                            <span>{custUids.length > 0 ? 'NFC Beheren' : 'Koppel NFC Pas'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const updated = loyaltyCustomers.map(c => c.id === cust.id ? { ...c, coins: c.coins + 50 } : c);
                              saveLoyaltyCustomers(updated);
                              setLoyaltyCustomers(getLoyaltyCustomers());
                              showToast(`+50 Coins gegeven aan ${cust.name}!`, 'success');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-bold border border-amber-500/20 text-[11px]"
                          >
                            +50 Coins
                          </button>

                          {!isVip ? (
                            <button
                              type="button"
                              onClick={() => {
                                setVipModalCustomer({ phone: cust.phone, name: cust.name });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-[11px] shadow flex items-center gap-1"
                            >
                              <Crown className="w-3 h-3" />
                              <span>👑 VIP Activeren (WerkPay)</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-emerald-400 font-bold flex items-center gap-1">
                              <Check className="w-3 h-3" /> VIP Actief
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setNewGiftRecipientPhone(cust.phone);
                              setNewGiftRecipient(cust.name);
                              setNewGiftIsPrivate(true);
                              showToast(`Geselecteerd: Koppel cadeaukaart aan ${cust.name}`, 'info');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold text-[11px] flex items-center gap-1"
                          >
                            <Link2 className="w-3 h-3" />
                            <span>Koppel Card</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Create Account Form */}
          <form onSubmit={handleCreateLoyaltyCustomer} className="lg:col-span-4 bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3 text-xs">
            <h3 className="font-extrabold text-white text-sm flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-emerald-400" />
              <span>+ Nieuw WerkLoyalty Account</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Meld een nieuwe vaste klant handmatig aan vanuit het kassasysteem. Ontvangt direct 50 Welkomstmunten!
            </p>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-300 font-bold block">Klantnaam:</label>
              <input
                type="text"
                required
                value={newLoyaltyName}
                onChange={e => setNewLoyaltyName(e.target.value)}
                placeholder="Bijv. Mark de Jong"
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white outline-none focus:border-amber-400"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-300 font-bold block">Telefoonnummer:</label>
              <input
                type="tel"
                required
                value={newLoyaltyPhone}
                onChange={e => setNewLoyaltyPhone(e.target.value)}
                placeholder="0612345678"
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono outline-none focus:border-amber-400"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-300 font-bold block">NFC Pas UID (Optioneel):</label>
              <input
                type="text"
                value={newLoyaltyUid}
                onChange={e => setNewLoyaltyUid(e.target.value.toUpperCase())}
                placeholder="Bijv. 04A1B2C3"
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-cyan-300 font-mono outline-none focus:border-cyan-400"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl font-black bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-lg shadow-amber-400/20"
            >
              + Klant Account Aanmaken &amp; Syncen
            </button>
          </form>
        </div>

        {/* Editable WerkLoyalty Rewards & Point Costs */}
        <div className="bg-slate-950 border border-amber-500/30 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-extrabold text-amber-300 text-sm flex items-center gap-1.5">
                <Coins className="w-4 h-4" />
                <span>Beloningen &amp; Punten Aanpassen</span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Pas aan welke beloningen klanten krijgen en hoeveel WerkCoins ze kosten. Wordt live gesynchroniseerd naar alle schermen.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAddLoyaltyReward}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                <span>Beloning</span>
              </button>
              <button
                type="button"
                disabled={savingRewards}
                onClick={handleResetLoyaltyRewards}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs flex items-center gap-1 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Herstel</span>
              </button>
              <button
                type="button"
                disabled={savingRewards}
                onClick={handleSaveLoyaltyRewards}
                className="px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-1 shadow disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{savingRewards ? 'Opslaan...' : 'Opslaan & Syncen'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {editableRewards.map((rew, idx) => (
              <div
                key={rew.id}
                className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={rew.emoji}
                    onChange={e => handleUpdateLoyaltyReward(idx, { emoji: e.target.value })}
                    className="w-10 h-8 text-center rounded-lg bg-slate-950 border border-slate-700 text-base outline-none focus:border-amber-400"
                    title="Emoji"
                  />
                  <input
                    type="text"
                    value={rew.title}
                    onChange={e => handleUpdateLoyaltyReward(idx, { title: e.target.value })}
                    placeholder="Naam beloning"
                    className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-white font-bold outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveLoyaltyReward(idx)}
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15"
                    title="Verwijder beloning"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <input
                  type="text"
                  value={rew.description}
                  onChange={e => handleUpdateLoyaltyReward(idx, { description: e.target.value })}
                  placeholder="Omschrijving"
                  className="w-full h-7 px-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-300 outline-none focus:border-amber-400"
                />

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5 block">
                    <span className="text-[10px] font-bold text-amber-400">Punten (Coins)</span>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={rew.coinsCost}
                      onChange={e => handleUpdateLoyaltyReward(idx, { coinsCost: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-full h-7 px-2 rounded-lg bg-slate-950 border border-slate-700 text-amber-300 font-mono font-bold outline-none focus:border-amber-400"
                    />
                  </label>
                  <label className="space-y-0.5 block">
                    <span className="text-[10px] font-bold text-emerald-400">Waarde (€)</span>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      step={0.1}
                      value={rew.discountVal}
                      onChange={e => handleUpdateLoyaltyReward(idx, { discountVal: Math.max(0, Number(e.target.value) || 0) })}
                      className="w-full h-7 px-2 rounded-lg bg-slate-950 border border-slate-700 text-emerald-300 font-mono font-bold outline-none focus:border-emerald-400"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Menu & Product Management */}
      <div id="sec-menu" className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-4 scroll-mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-sm text-white flex items-center gap-2 flex-wrap">
              <span>{isRealRestaurant ? `${customBranding?.logoEmoji || '🍽️'} Eigen Menulijst` : '🍔 Menulijst'} ({activeMenuProducts.length})</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                isRealRestaurant
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-slate-800 text-slate-300 border-slate-700'
              }`}>
                {isRealRestaurant ? (customBranding?.storeName || 'Eigen Restaurant') : 'Werkdonalds & Koekploeg'}
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              {isRealRestaurant
                ? 'Voeg eigen gerechten, prijzen en foto&apos;s toe voor dit restaurant.'
                : 'Prijzen, actieprijzen en productfoto&apos;s beheren.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {batchAiProgress ? (
              <button
                type="button"
                onClick={() => {
                  batchAiAbortRef.current = true;
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-500 text-white"
              >
                <X className="w-3.5 h-3.5" />
                <span>Stop AI ({batchAiProgress.done}/{batchAiProgress.total})</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleBatchGenerateAiPhotos(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 text-white shadow-lg shadow-violet-600/20"
                title="Laat AI voor elk product zonder eigen foto een unieke afbeelding maken"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Unieke Foto&apos;s Maken</span>
              </button>
            )}
            {!isRealRestaurant && (
              <>
                <button
                  onClick={() => {
                    if (confirm('Menulijst herstellen naar de standaard Werkdonalds & Koekploeg gerechten?')) {
                      resetProductsToDefault();
                    }
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Standaardlijst</span>
                </button>
                <button
                  onClick={async () => {
                    await syncProducts();
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/20"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Syncen</span>
                </button>
              </>
            )}
          </div>
        </div>

        {batchAiProgress && (
          <div className="p-3 rounded-xl bg-violet-950/40 border border-violet-500/40 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-violet-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-fuchsia-400 animate-pulse" />
                <span>AI genereert unieke foto: {batchAiProgress.currentName}</span>
              </span>
              <span className="font-mono font-bold text-violet-300">
                {batchAiProgress.done} / {batchAiProgress.total}
              </span>
            </div>
            <progress
              value={batchAiProgress.done}
              max={Math.max(1, batchAiProgress.total)}
              className="w-full h-2 rounded-full overflow-hidden accent-fuchsia-500 bg-slate-900"
            />
          </div>
        )}

        {isRealRestaurant && activeMenuProducts.length === 0 && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 font-semibold">
            Eigen restaurant is actief en leeg. Voeg hieronder je eigen producten toe.
          </div>
        )}

        <datalist id="pos-categories-list">
          {availableCategories.map(cat => (
            <option key={cat} value={cat} />
          ))}
        </datalist>

        {/* Add Product Form */}
        <form onSubmit={handleCreateProduct} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
            <div className={isRealRestaurant ? 'sm:col-span-3' : 'sm:col-span-2'}>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                Productnaam
              </label>
              <input
                type="text"
                required
                value={newProdName}
                onChange={e => setNewProdName(e.target.value)}
                placeholder={isRealRestaurant ? 'Bijv. Pasta Carbonara' : 'Bijv. Dubbele Kaasburger'}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white placeholder:text-slate-400/45"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                Prijs (€)
              </label>
              <input
                type="number"
                required
                step="0.05"
                value={newProdPrice}
                onChange={e => setNewProdPrice(e.target.value)}
                placeholder="Bijv. 5.95"
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white placeholder:text-slate-400/45"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                Actieprijs
              </label>
              <input
                type="number"
                step="0.05"
                value={newProdSalePrice}
                onChange={e => setNewProdSalePrice(e.target.value)}
                placeholder="Optioneel"
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white placeholder:text-slate-400/45"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                Categorie
              </label>
              <input
                type="text"
                list="pos-categories-list"
                required
                value={newProdCat}
                onChange={e => setNewProdCat(e.target.value)}
                placeholder="Kies of typ categorie"
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white placeholder:text-slate-400/45"
              />
            </div>
            {!isRealRestaurant && (
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                  Winkel
                </label>
                <select
                  value={newProdBrand}
                  onChange={e => setNewProdBrand(e.target.value as any)}
                  className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white"
                >
                  <option value="both">Allebei</option>
                  <option value="werkpay">Werkdonalds</option>
                  <option value="koekploeg">Koekploeg</option>
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-2">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                Emoji
              </label>
              <input
                type="text"
                value={newProdEmoji}
                onChange={e => setNewProdEmoji(e.target.value)}
                placeholder="🍔"
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2 py-1.5 text-center text-base text-white placeholder:text-slate-400/45"
              />
            </div>
            <div className="sm:col-span-7">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                Recept / Ingrediënten
              </label>
              <input
                type="text"
                value={newProdRecipe}
                onChange={e => setNewProdRecipe(e.target.value)}
                placeholder="Optioneel"
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white placeholder:text-slate-400/45"
              />
            </div>
            <button
              type="submit"
              disabled={generatingNewProdAi}
              className="sm:col-span-3 py-2 rounded-lg font-bold bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{generatingNewProdAi ? 'AI foto maken...' : 'Product toevoegen'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-2.5 rounded-xl bg-slate-900/70 border border-slate-800">
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={newProdIsDonation}
                onChange={e => setNewProdIsDonation(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-emerald-400"
              />
              <span className="font-bold">💝 Donatie (zelf bedrag kiezen)</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={newProdCustomFormPrice}
                onChange={e => setNewProdCustomFormPrice(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-cyan-400"
              />
              <span className="font-bold">📝 Formulier / eigen prijs</span>
            </label>
            <div>
              <input
                type="number"
                step="0.05"
                min="0"
                disabled={!newProdIsDonation && !newProdCustomFormPrice}
                value={newProdMinPrice}
                onChange={e => setNewProdMinPrice(e.target.value)}
                placeholder="Min. bedrag (€)"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white disabled:opacity-40 placeholder:text-slate-500"
              />
            </div>
          </div>

          {/* Allergenen & Dieettags */}
          <div className="p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Allergenen &amp; Dieetlabels
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGEN_OPTIONS.map(opt => {
                const selected = newProdAllergens.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setNewProdAllergens(prev =>
                        prev.includes(opt.id) ? prev.filter(id => id !== opt.id) : [...prev, opt.id]
                      )
                    }
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                      selected
                        ? opt.badgeClass
                        : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {opt.emoji} {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Productfoto selector + AI generator */}
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Foto (AI maakt automatisch een unieke afbeelding als je niets kiest)
              </label>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-violet-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newProdAutoAiPhoto}
                    onChange={e => setNewProdAutoAiPhoto(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-900 text-violet-500"
                  />
                  <span>Auto AI-foto bij toevoegen</span>
                </label>
                <button
                  type="button"
                  disabled={generatingNewProdAi}
                  onClick={handleGenerateNewProductAiPhoto}
                  className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-50 text-white font-black text-[11px] flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{generatingNewProdAi ? 'Genereren...' : 'Nu AI Foto maken'}</span>
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {newProdImageUrl && isCustomProductPhotoUrl(newProdImageUrl) && (
                <div className="flex items-center gap-1.5 pr-2 p-1 rounded-lg border border-violet-400 bg-violet-500/15">
                  <img
                    src={newProdImageUrl}
                    alt="AI voorbeeld"
                    referrerPolicy="no-referrer"
                    className="w-10 h-7 rounded object-cover"
                  />
                  <span className="text-[10px] font-bold text-violet-200">✨ AI Foto</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => setNewProdImageUrl('')}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                  !newProdImageUrl
                    ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                Auto
              </button>
              {FOOD_PHOTO_PRESETS.map(preset => {
                const token = `preset:${preset.id}`;
                const selected = newProdImageUrl === token;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setNewProdImageUrl(token)}
                    className={`flex items-center gap-1.5 pr-2.5 p-1 rounded-lg border transition ${
                      selected
                        ? 'bg-amber-400/20 border-amber-400 text-white'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <img
                      src={preset.src}
                      alt={preset.label}
                      referrerPolicy="no-referrer"
                      className="w-8 h-6 rounded object-cover"
                    />
                    <span className="text-[10px] font-semibold">{preset.label.split(' & ')[0]}</span>
                  </button>
                );
              })}
              <input
                type="url"
                value={newProdImageUrl.startsWith('preset:') || newProdImageUrl.startsWith('data:image/') ? '' : newProdImageUrl}
                onChange={e => setNewProdImageUrl(e.target.value)}
                placeholder="Of eigen foto URL (https://...)"
                className="flex-1 min-w-[180px] bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white placeholder:text-slate-500 text-[11px]"
              />
            </div>
          </div>

          {/* Optional Keuzemenu Builder with Presets for New Product */}
          <div className="pt-3 border-t border-slate-800/80">
            <ProductOptionsEditor
              options={newProdOptions}
              onChange={setNewProdOptions}
            />
          </div>
        </form>

        {/* Product Search */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            type="text"
            placeholder="🔍 Zoek product..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="flex-1 min-w-[220px] bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
          />
          <span className="text-[11px] text-slate-400 font-mono">
            {filteredProducts.length} / {activeMenuProducts.length} producten
          </span>
        </div>

        {/* Product Table */}
        <div className="overflow-x-auto max-h-72 border border-slate-800 rounded-xl">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-slate-950 text-slate-400 font-mono text-[11px] sticky top-0 border-b border-slate-800">
              <tr>
                <th className="p-2.5">ID</th>
                <th className="p-2.5">Foto</th>
                <th className="p-2.5">Product</th>
                <th className="p-2.5">Categorie</th>
                <th className="p-2.5">Prijs</th>
                <th className="p-2.5">Actieprijs</th>
                <th className="p-2.5">Actie</th>
                <th className="p-2.5 text-right">Beheer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredProducts.map(p => {
                const photo = getProductImagePresentation(p);
                return (
                <tr key={p.id} className="hover:bg-slate-800/30">
                  <td className="p-2.5 text-xs text-slate-500 font-mono">#{p.id}</td>
                  <td className="p-2.5">
                    <div className="flex items-center gap-1.5">
                      <div className="w-10 h-8 rounded-lg overflow-hidden border border-slate-700 shrink-0 bg-slate-950">
                        <img
                          src={photo.src}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          className={`w-full h-full ${photo.imgClassName}`}
                        />
                      </div>
                      <span className="text-sm">{p.emoji}</span>
                      {photo.isCustomAi && (
                        <span className="text-[9px] px-1 rounded bg-violet-500/20 text-violet-300 border border-violet-500/30 font-bold">
                          AI
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-2.5 font-bold text-white">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>{p.name}</span>
                      {p.options && p.options.length > 0 && (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-bold">
                          Opties ({p.options.length})
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-2.5 text-slate-400">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>{p.cat}</span>
                      {!isRealRestaurant && (
                        <span className={`text-[9px] px-1.5 py-0.2 rounded border font-bold ${
                          p.brand === 'koekploeg'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            : p.brand === 'werkpay'
                            ? 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}>
                          {p.brand === 'koekploeg' ? 'Koekploeg' : p.brand === 'werkpay' ? 'Werkdonalds' : 'Beide'}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-2.5 font-mono">{euro(p.price)}</td>
                  <td className="p-2.5 font-mono">{p.salePrice > 0 ? euro(p.salePrice) : '—'}</td>
                  <td className="p-2.5">
                    <button
                      onClick={() => toggleProductSale(p.id)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        p.onSale ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {p.onSale ? '🔥 Actie' : 'Uit'}
                    </button>
                  </td>
                  <td className="p-2.5 text-right flex items-center justify-end gap-1">
                    <button
                      onClick={() => setEditingProduct({
                        ...p,
                        options: p.options ? p.options.map(o => ({ ...o, choices: o.choices.map(c => ({ ...c })) })) : []
                      })}
                      className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                      title="Bewerken"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-blue-400" />
                    </button>
                    <button
                      onClick={async () => {
                        if (confirm(`Weet je zeker dat je "${p.name}" wilt verwijderen?`)) {
                          await deleteProduct(p.id);
                        }
                      }}
                      className="p-1.5 rounded bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 transition"
                      title="Verwijderen"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Kortingscoupons Beheer */}
      <div id="sec-coupons" className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow space-y-4 scroll-mt-4">
        <h2 className="font-bold text-sm text-white flex items-center gap-2">
          <Tag className="w-4 h-4 text-emerald-400" />
          <span>🏷️ Kortingscoupons Beheren</span>
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2 overflow-y-auto max-h-48 pr-1">
            {coupons.map(c => (
              <div key={c.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold font-mono text-emerald-300">{c.code}</span>
                  <div className="text-[11px] text-slate-400">
                    Korting: {c.discount_type === 'percent' ? `${c.discount_val}%` : euro(c.discount_val)}
                  </div>
                </div>
                <button
                  onClick={() => toggleCouponActive(c.id)}
                  className={`px-2.5 py-1 rounded text-xs font-bold ${
                    c.is_active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-500'
                  }`}
                >
                  {c.is_active ? '🟢 Actief' : '🔴 Uit'}
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateCoupon} className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-2.5 text-xs">
            <h3 className="font-bold text-slate-300">+ Nieuwe Coupon Aanmaken</h3>
            <input
              type="text"
              required
              value={newCouponCode}
              onChange={e => setNewCouponCode(e.target.value.toUpperCase())}
              placeholder="Couponcode"
              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white uppercase font-mono"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newCouponType}
                onChange={e => setNewCouponType(e.target.value as any)}
                className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white"
              >
                <option value="percent">Percentage (%)</option>
                <option value="fixed">Vast Bedrag (€)</option>
              </select>
              <input
                type="number"
                required
                step="0.05"
                value={newCouponVal}
                onChange={e => setNewCouponVal(e.target.value)}
                placeholder="Kortingswaarde"
                className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-lg font-bold bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              + Coupon Opslaan
            </button>
          </form>
        </div>
      </div>

      </>
      )}
      </main>

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-lg p-6 space-y-5 shadow-2xl overflow-y-auto max-h-[90vh]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center font-bold">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-white text-base">Medewerker Aanpassen</h3>
                  <p className="text-xs text-slate-400">Wijzig gegevens, rollen en toegangsrechten voor {editingUser.name}</p>
                </div>
              </div>
              <button 
                onClick={() => setEditingUser(null)} 
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditUser} className="space-y-4 text-xs">
              <div>
                <label className="text-slate-300 font-bold block mb-1">Volledige Naam</label>
                <input
                  type="text"
                  required
                  value={editingUser.name}
                  onChange={e => setEditingUser({ ...editingUser, name: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white text-sm focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-slate-300 font-bold block mb-1">Gebruikersnaam</label>
                <input
                  type="text"
                  required
                  disabled={editingUser.username.toLowerCase() === 'joas'}
                  value={editingUser.username}
                  onChange={e => setEditingUser({ ...editingUser, username: e.target.value.toLowerCase() })}
                  className={`w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white font-mono text-sm focus:outline-none focus:border-blue-500 ${
                    editingUser.username.toLowerCase() === 'joas' ? 'opacity-60 cursor-not-allowed' : ''
                  }`}
                />
                {editingUser.username.toLowerCase() === 'joas' && (
                  <p className="text-[11px] text-amber-400 mt-1">Gebruikersnaam 'joas' is beschermd en kan niet worden gewijzigd.</p>
                )}
              </div>

              <div>
                <label className="text-slate-300 font-bold block mb-1">Wachtwoord Wijzigen (optioneel)</label>
                <input
                  type="password"
                  value={editUserPass}
                  onChange={e => setEditUserPass(e.target.value)}
                  placeholder="Laat leeg om het huidige wachtwoord te behouden"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white text-sm focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1.5">
                <span className="font-bold text-slate-200 block">Accounttype snel kiezen:</span>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingUser({ ...editingUser, is_admin: false, perms: ['pos', 'kitchen', 'pickup'] });
                    }}
                    className={`py-2 px-2 rounded-lg font-bold border transition ${
                      !editingUser.is_admin && !(editingUser.perms || []).includes('bezorger')
                        ? 'bg-blue-600/20 border-blue-500/50 text-blue-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Medewerker
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingUser({ ...editingUser, is_admin: false, perms: ['bezorger', 'pickup'] });
                    }}
                    className={`py-2 px-2 rounded-lg font-bold border transition ${
                      !editingUser.is_admin && (editingUser.perms || []).includes('bezorger') && !(editingUser.perms || []).includes('pos')
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Bezorger
                  </button>
                  <button
                    type="button"
                    disabled={!actorIsJoas}
                    onClick={() => {
                      if (!actorIsJoas) return;
                      setEditingUser({ ...editingUser, is_admin: true });
                    }}
                    title={!actorIsJoas ? 'Alleen Joas mag iemand Manager maken' : undefined}
                    className={`py-2 px-2 rounded-lg font-bold border transition ${
                      !actorIsJoas
                        ? 'opacity-40 cursor-not-allowed bg-slate-950 border-slate-800 text-slate-500'
                        : editingUser.is_admin
                        ? 'bg-purple-500/20 border-purple-400/50 text-purple-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    Manager
                  </button>
                </div>
              </div>

              <label className={`flex items-center gap-2.5 p-3 rounded-xl bg-slate-950 border border-slate-800 ${actorIsJoas ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}>
                <input
                  type="checkbox"
                  disabled={!actorIsJoas}
                  checked={Boolean(editingUser.is_admin)}
                  onChange={e => setEditingUser({ ...editingUser, is_admin: e.target.checked })}
                  className="rounded border-slate-700 bg-slate-900 text-blue-500"
                />
                <span className="font-bold text-slate-200">
                  Manager / Beheerder Status {!actorIsJoas ? '(alleen Joas)' : '(geeft volledige admin rechten)'}
                </span>
              </label>

              {/* Granular Permissions Selection */}
              <div className="space-y-2">
                <span className="font-bold text-slate-200 block">Kies Toegangsrechten &amp; Schermen:</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PERMISSION_OPTIONS.map(opt => {
                    const isChecked = Boolean(editingUser.is_admin || editingUser.perms?.includes(opt.id));
                    const lockedByJoas = opt.id === 'manager' && !actorIsJoas;
                    return (
                      <label
                        key={opt.id}
                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition ${
                          lockedByJoas ? 'opacity-50 cursor-not-allowed bg-slate-950 border-slate-800 text-slate-500' :
                          isChecked
                            ? 'cursor-pointer bg-blue-500/10 border-blue-500/30 text-white'
                            : 'cursor-pointer bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={Boolean(editingUser.is_admin) || lockedByJoas}
                          checked={isChecked}
                          onChange={e => {
                            if (lockedByJoas) return;
                            const current = editingUser.perms || [];
                            if (e.target.checked) {
                              setEditingUser({ ...editingUser, perms: [...current, opt.id] });
                            } else {
                              setEditingUser({ ...editingUser, perms: current.filter(p => p !== opt.id) });
                            }
                          }}
                          className="mt-0.5 rounded border-slate-700 bg-slate-900 text-blue-500"
                        />
                        <div>
                          <span className="font-bold text-slate-200 block text-xs">
                            {opt.label}{lockedByJoas ? ' (alleen Joas)' : ''}
                          </span>
                          <span className="text-[10px] text-slate-400 block leading-tight">{opt.desc}</span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="font-bold text-slate-200 block">🎨 Persoonlijk Thema:</span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {USER_THEME_OPTIONS.map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setEditingUser({ ...editingUser, theme: t.id })}
                      className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-bold transition ${
                        (editingUser.theme || 'bg-slate-950') === t.id
                          ? 'bg-blue-500/15 border-blue-500/40 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span className={`w-3.5 h-3.5 rounded-full border ${t.swatch}`} />
                      <span className="truncate">{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="flex-1 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 font-bold text-slate-300 transition text-sm"
                >
                  Annuleren
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 font-black text-white transition shadow-lg shadow-blue-600/25 text-sm"
                >
                  Wijzigingen Opslaan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Product Modal */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="font-bold text-white text-sm">✏️ Product Bewerken (#{editingProduct.id})</h3>
              <button onClick={() => setEditingProduct(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditProduct} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-400 block mb-1">Productnaam</label>
                  <input
                    type="text"
                    required
                    value={editingProduct.name}
                    onChange={e => setEditingProduct({ ...editingProduct, name: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Emoji (Icoon)</label>
                  <input
                    type="text"
                    value={editingProduct.emoji}
                    onChange={e => setEditingProduct({ ...editingProduct, emoji: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white"
                  />
                </div>
              </div>

              <QuickEmojiSelector
                current={editingProduct.emoji}
                onSelect={(emoji) => setEditingProduct({ ...editingProduct, emoji })}
              />

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-400 block mb-1">Regulier (€)</label>
                  <input
                    type="number"
                    step="0.05"
                    required
                    value={editingProduct.price}
                    onChange={e => setEditingProduct({ ...editingProduct, price: parseFloat(e.target.value) || 0 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Actieprijs (€)</label>
                  <input
                    type="number"
                    step="0.05"
                    value={editingProduct.salePrice || ''}
                    onChange={e => setEditingProduct({ ...editingProduct, salePrice: parseFloat(e.target.value) || 0 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className={isRealRestaurant ? 'col-span-2' : ''}>
                  <label className="text-slate-400 block mb-1">Categorie</label>
                  <input
                    type="text"
                    list="pos-categories-list"
                    required
                    value={editingProduct.cat}
                    onChange={e => setEditingProduct({ ...editingProduct, cat: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white"
                  />
                </div>
                {!isRealRestaurant && (
                  <div>
                    <label className="text-slate-400 block mb-1">Beschikbaar in</label>
                    <select
                      value={editingProduct.brand || 'both'}
                      onChange={e => setEditingProduct({ ...editingProduct, brand: e.target.value as any })}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white"
                    >
                      <option value="werkpay">Werkdonalds</option>
                      <option value="koekploeg">Koekploeg</option>
                      <option value="both">Allebei</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 pt-1 border-t border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-slate-400">Productfoto</label>
                  <button
                    type="button"
                    disabled={generatingEditProdAi}
                    onClick={handleGenerateEditProductAiPhoto}
                    className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-50 text-white font-black text-[11px] flex items-center gap-1"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{generatingEditProdAi ? 'AI foto maken...' : 'Nieuwe AI Foto maken'}</span>
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-16 h-12 rounded-xl overflow-hidden border border-slate-700 shrink-0 bg-slate-950">
                    <img
                      src={getProductPhoto(editingProduct)}
                      alt={editingProduct.name}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full ${getProductImagePresentation(editingProduct).imgClassName}`}
                    />
                  </div>
                  <div className="flex-1 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingProduct({ ...editingProduct, imageUrl: '' })}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-bold ${
                        !editingProduct.imageUrl
                          ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      Auto
                    </button>
                    {FOOD_PHOTO_PRESETS.map(preset => {
                      const token = `preset:${preset.id}`;
                      const selected = editingProduct.imageUrl === token;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setEditingProduct({ ...editingProduct, imageUrl: token })}
                          className={`flex items-center gap-1 pr-2 p-0.5 rounded-lg border ${
                            selected
                              ? 'bg-amber-400/20 border-amber-400 text-white'
                              : 'bg-slate-950 border-slate-800 text-slate-400'
                          }`}
                        >
                          <img
                            src={preset.src}
                            alt={preset.label}
                            referrerPolicy="no-referrer"
                            className="w-7 h-5 rounded object-cover"
                          />
                          <span className="text-[10px] font-semibold">{preset.label.split(' & ')[0]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <input
                  type="url"
                  value={
                    (editingProduct.imageUrl || '').startsWith('preset:') ||
                    (editingProduct.imageUrl || '').startsWith('data:image/')
                      ? ''
                      : (editingProduct.imageUrl || '')
                  }
                  onChange={e => setEditingProduct({ ...editingProduct, imageUrl: e.target.value })}
                  placeholder="Of eigen foto URL (https://...)"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white text-[11px]"
                />
              </div>

              <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingProduct.onSale}
                  onChange={e => setEditingProduct({ ...editingProduct, onSale: e.target.checked })}
                  className="rounded border-slate-700 bg-slate-900 text-amber-400"
                />
                <span className="font-bold text-slate-300">🔥 Actieprijs</span>
              </label>

              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex items-center gap-2 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={Boolean(editingProduct.isDonation)}
                      onChange={e => setEditingProduct({ ...editingProduct, isDonation: e.target.checked })}
                      className="rounded border-slate-700 bg-slate-900 text-emerald-400"
                    />
                    <span className="font-bold text-emerald-300">💝 Zelfgekozen donatie</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={Boolean(editingProduct.customFormPrice)}
                      onChange={e => setEditingProduct({ ...editingProduct, customFormPrice: e.target.checked })}
                      className="rounded border-slate-700 bg-slate-900 text-cyan-400"
                    />
                    <span className="font-bold text-cyan-300">📝 Formulier / eigen prijs</span>
                  </label>
                </div>
                {(editingProduct.isDonation || editingProduct.customFormPrice) && (
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Minimum bedrag (€)</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      value={editingProduct.minPrice ?? ''}
                      onChange={e =>
                        setEditingProduct({
                          ...editingProduct,
                          minPrice: e.target.value === '' ? undefined : parseFloat(e.target.value) || 0
                        })
                      }
                      placeholder="Bijv. 1.00"
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-white text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Allergenen & Dieetlabels bewerken */}
              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Allergenen &amp; Dieetlabels
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGEN_OPTIONS.map(opt => {
                    const currentTags = normalizeAllergens(editingProduct.allergens);
                    const selected = currentTags.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          const next = selected
                            ? currentTags.filter(id => id !== opt.id)
                            : [...currentTags, opt.id];
                          setEditingProduct({ ...editingProduct, allergens: next });
                        }}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                          selected
                            ? opt.badgeClass
                            : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {opt.emoji} {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Product Opties Aanpassen (Volledig Keuzemenu Editor + Presets) */}
              <div className="pt-3 border-t border-slate-800">
                <ProductOptionsEditor
                  options={editingProduct.options || []}
                  onChange={nextOptions => setEditingProduct(prev => prev ? { ...prev, options: nextOptions } : null)}
                />
              </div>

              {/* Recept & Ingrediënten Aanpassen */}
              <div className="space-y-1.5 pt-1 border-t border-slate-800">
                <label className="text-amber-400 font-extrabold block text-xs flex items-center gap-1">
                  <span>👨‍🍳 Recept &amp; Benodigde Ingrediënten</span>
                </label>
                <textarea
                  rows={2}
                  value={editingProduct.recipeDescription || ''}
                  onChange={e => setEditingProduct({ ...editingProduct, recipeDescription: e.target.value })}
                  placeholder="Bijv. 1x Sesam Bunge, 2x Rundvlees Patty, 1x Cheddar Kaas, Augurk & Speciaalsaus"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-white placeholder-slate-600 focus:border-amber-400 outline-none"
                />
                <p className="text-[10px] text-slate-500 italic">
                  Hiermee weet de keuken precies welke ingrediënten en hoeveelheden nodig zijn voor dit product.
                </p>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="flex-1 py-2 rounded-lg bg-slate-800 font-bold text-slate-300"
                >
                  Annuleren
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-lg bg-amber-400 font-bold text-slate-950"
                >
                  Opslaan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Z-Report Modal */}
      {showZReport && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl flex flex-col">
            <div className="p-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
              <span className="font-black text-sm text-white">📊 Dagafsluiting Z-Rapport</span>
              <button onClick={() => setShowZReport(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 bg-white text-slate-950 font-mono text-xs space-y-2 select-text">
              <div className="text-center pb-2 border-b-2 border-dashed border-slate-300">
                <h3 className="font-black text-base">WERKDONALDS POS</h3>
                <p className="text-[10px] text-slate-500">Z-RAPPORT / FINANCIËLE DAGAFSLUITING</p>
                <p className="text-[10px] text-slate-500">{new Date().toLocaleString('nl-NL')}</p>
              </div>

              <div className="space-y-1 py-2 border-b-2 border-dashed border-slate-300">
                <div className="flex justify-between">
                  <span>Aantal bestellingen:</span>
                  <strong>{validOrders.length}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Verkochte items:</span>
                  <strong>{totalItems}</strong>
                </div>
              </div>

              <div className="space-y-1 py-2 border-b-2 border-dashed border-slate-300">
                <div className="flex justify-between">
                  <span>Omzet WerkPay:</span>
                  <strong>{euro(workPayRevenue)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Omzet Contant:</span>
                  <strong>{euro(cashRevenue)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Omzet Cadeaubon:</span>
                  <strong>{euro(giftCardRevenue)}</strong>
                </div>
                <div className="flex justify-between text-rose-600">
                  <span>Gegeven kortingen:</span>
                  <strong>- {euro(totalDiscounts)}</strong>
                </div>
              </div>

              <div className="pt-2 font-bold text-sm space-y-1">
                <div className="flex justify-between text-slate-950">
                  <span>BRUTO OMZET:</span>
                  <span>{euro(totalRevenue)}</span>
                </div>
                <div className="flex justify-between text-rose-600 text-xs">
                  <span>Inkoopkosten:</span>
                  <span>- {euro(totalExpenses)}</span>
                </div>
                <div className="flex justify-between text-emerald-600 font-black pt-1 border-t border-slate-300">
                  <span>NETTOWINST:</span>
                  <span>{euro(netProfit)}</span>
                </div>
              </div>
            </div>

            <div className="p-4 bg-slate-950 border-t border-slate-800 flex gap-2">
              <button
                onClick={() => window.print()}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                <span>Print Z-Rapport</span>
              </button>
              <button
                onClick={() => setShowZReport(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-black bg-amber-400 hover:bg-amber-300 text-slate-950"
              >
                Sluiten
              </button>
            </div>
          </div>
        </div>
      )}

      {showDiyTerminalModal && (
        <DiyTerminalModal onClose={() => setShowDiyTerminalModal(false)} />
      )}

      {showPairingModal && pairingUser && (
        <LinkCardModal
          onClose={() => setShowPairingModal(false)}
          username={pairingUser.username}
        />
      )}

      {nfcLinkLoyaltyCustomer && (
        <LoyaltyNfcModal
          mode="link"
          customer={nfcLinkLoyaltyCustomer}
          onClose={() => setNfcLinkLoyaltyCustomer(null)}
          onCustomerUpdated={(updated) => {
            setLoyaltyCustomers(getLoyaltyCustomers());
            setNfcLinkLoyaltyCustomer(updated);
          }}
        />
      )}

      {vipModalCustomer && (
        <VipWerkPaySubscriptionModal
          customerPhone={vipModalCustomer.phone}
          customerName={vipModalCustomer.name}
          onClose={() => setVipModalCustomer(null)}
          onSuccess={() => {
            setLoyaltyCustomers(getLoyaltyCustomers());
            setVipModalCustomer(null);
          }}
        />
      )}

      {/* 🔑 Master PIN Security Gate Modal */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <form onSubmit={handlePinSubmit} className="bg-slate-900 border border-amber-500/40 rounded-3xl w-full max-w-sm p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center shrink-0">
                <Lock className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-extrabold text-white text-base">🔑 Master Security PIN</h3>
                <p className="text-xs text-slate-400">{pinModalTitle || 'Geautoriseerde actie'}</p>
              </div>
            </div>

            <div className="p-3 bg-amber-950/30 border border-amber-500/20 rounded-xl text-xs text-amber-200">
              Voer de 4-cijferige Master Security PIN in om deze actie uit te voeren.
            </div>

            <input
              type="password"
              maxLength={8}
              autoFocus
              required
              value={pinModalInput}
              onChange={e => setPinModalInput(e.target.value)}
              placeholder="****"
              className="w-full bg-slate-950 border border-slate-700 rounded-xl py-3 text-center text-2xl tracking-[0.5em] font-mono text-amber-400 focus:border-amber-400 outline-none"
            />

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl font-bold bg-slate-800 text-slate-300 hover:bg-slate-700 text-xs"
              >
                Annuleren
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl font-black bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs shadow-lg shadow-amber-400/20"
              >
                Bevestigen &amp; Uitvoeren
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 🔑 2FA Setup Modal */}
      {setup2FAUser && (
        <TwoFactorSetupModal
          username={setup2FAUser}
          onClose={() => setSetup2FAUser(null)}
        />
      )}

      {/* ⛔ Bestelstop Customization & Live Preview Modal */}
      {showBestelstopModal && (
        <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border-2 border-rose-500/50 rounded-3xl w-full max-w-lg p-6 sm:p-8 shadow-2xl space-y-6 text-white text-left animate-in fade-in zoom-in-95 duration-200">
            
            {/* Header */}
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-rose-500/20 border border-rose-500/30 text-rose-400 flex items-center justify-center font-bold text-lg shrink-0">
                  ⛔
                </div>
                <div>
                  <h3 className="font-extrabold text-white text-base">⛔ Bestelstop Instellen &amp; Regisseren</h3>
                  <p className="text-xs text-slate-400">Kies een reden en bekijk direct de live TV preview</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBestelstopModal(false)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Template Selection */}
            <div className="space-y-2">
              <label className="text-xs font-black uppercase tracking-wider text-rose-400">
                1. Selecteer Reden / Sjabloon
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBestelstopTemplate('drukte');
                    setCustomBestelstopText('Beste gast, wegens extreme drukte in onze keuken hebben we tijdelijk een bestelstop ingelast. We bereiden momenteel de lopende bestellingen voor. Excuses voor de vertraging!');
                  }}
                  className={`p-2.5 rounded-xl border text-center transition flex flex-col items-center justify-center gap-1 ${
                    selectedBestelstopTemplate === 'drukte' ? 'bg-rose-950/60 border-rose-500 text-white' : 'bg-slate-950/50 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="text-lg">🍳</span>
                  <span className="text-[10px] font-bold">Extreme Drukte</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedBestelstopTemplate('storing');
                    setCustomBestelstopText('Beste gast, wegens een tijdelijke storing in ons kassasysteem kunnen er momenteel geen nieuwe bestellingen worden geplaatst. Onze excuses voor het ongemak!');
                  }}
                  className={`p-2.5 rounded-xl border text-center transition flex flex-col items-center justify-center gap-1 ${
                    selectedBestelstopTemplate === 'storing' ? 'bg-rose-950/60 border-rose-500 text-white' : 'bg-slate-950/50 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="text-lg">💻</span>
                  <span className="text-[10px] font-bold">Systeem Storing</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedBestelstopTemplate('custom');
                  }}
                  className={`p-2.5 rounded-xl border text-center transition flex flex-col items-center justify-center gap-1 ${
                    selectedBestelstopTemplate === 'custom' ? 'bg-rose-950/60 border-rose-500 text-white' : 'bg-slate-950/50 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span className="text-lg">✍️</span>
                  <span className="text-[10px] font-bold">Eigen Tekst</span>
                </button>
              </div>
            </div>

            {/* Custom Text Area */}
            <div className="space-y-2">
              <label className="text-xs font-black uppercase tracking-wider text-rose-400 flex justify-between items-center">
                <span>2. Bewerk Aankondiging Tekst</span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {customBestelstopText.length} tekens
                </span>
              </label>
              <textarea
                value={customBestelstopText}
                onChange={(e) => {
                  setCustomBestelstopText(e.target.value);
                  setSelectedBestelstopTemplate('custom');
                }}
                rows={3}
                placeholder="Typ hier de tekst die op het scherm getoond moet worden..."
                className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-white text-xs placeholder-slate-600 focus:outline-none focus:border-rose-500 font-medium"
              />
            </div>

            {/* Custom Layout Settings */}
            <div className="bg-slate-950/40 border border-slate-800 rounded-2xl p-4 space-y-4">
              <label className="text-xs font-black uppercase tracking-wider text-rose-400 block border-b border-slate-800 pb-2 mb-3">
                3. Layout & Scherm Instellingen
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5">
                  <label className="text-slate-400 font-bold">Koptekst (Titel)</label>
                  <input 
                    value={stopTitle}
                    onChange={e => setStopTitle(e.target.value)}
                    placeholder="Bijv. Tijdelijk geen bestellingen"
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white focus:border-rose-500 outline-none transition"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-slate-400 font-bold">Icoontje (Emoji)</label>
                  <div className="flex flex-col gap-2">
                    <input 
                      value={stopIcon}
                      onChange={e => setStopIcon(e.target.value)}
                      placeholder="Bijv. ⚠️"
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white text-center text-lg focus:border-rose-500 outline-none transition"
                    />
                    <QuickEmojiSelector onSelect={setStopIcon} current={stopIcon} />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5">
                  <label className="text-slate-400 font-bold">Thema Kleur</label>
                  <select
                    value={stopTheme}
                    onChange={e => setStopTheme(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-white font-bold focus:border-rose-500 outline-none transition"
                  >
                    <option value="rose">🔴 Rose (Alert)</option>
                    <option value="amber">🟠 Amber (Warning)</option>
                    <option value="emerald">🟢 Emerald (Success/Info)</option>
                    <option value="blue">🔵 Blue (System)</option>
                    <option value="slate">⚪ Slate (Neutral)</option>
                  </select>
                </div>
                <div className="flex flex-col justify-end">
                  <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-900 border border-slate-800 cursor-pointer hover:bg-slate-850 transition">
                    <input 
                      type="checkbox"
                      checked={stopBlockPickup}
                      onChange={e => setStopBlockPickup(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-rose-500"
                    />
                    <div className="flex flex-col">
                      <span className="font-bold text-white text-[10px]">Blokkeer Afhaalscherm</span>
                      <span className="text-[9px] text-slate-500">Toon stop-melding over de hele TV</span>
                    </div>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-900 border border-slate-800 cursor-pointer hover:bg-slate-850 transition">
                  <input 
                    type="checkbox"
                    checked={stopShowClock}
                    onChange={e => setStopShowClock(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950 text-rose-500"
                  />
                  <span className="font-bold text-white text-[10px]">Toon Klok</span>
                </label>
                <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-900 border border-slate-800 cursor-pointer hover:bg-slate-850 transition">
                  <input 
                    type="checkbox"
                    checked={stopShowNews}
                    onChange={e => setStopShowNews(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950 text-rose-500"
                  />
                  <span className="font-bold text-white text-[10px]">Toon Nieuwsbar</span>
                </label>
              </div>
            </div>

            {/* Live TV Screen Mockup Preview */}
            <div className="space-y-2">
              <label className="text-xs font-black uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
                <span>4. Live TV Scherm Preview</span>
                <span className="text-[9px] bg-rose-500/20 text-rose-300 font-bold border border-rose-500/40 px-1.5 py-0.2 rounded animate-pulse">
                  PREVIEW
                </span>
              </label>
              
              {/* Giant TV Screen Frame Mockup */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 shadow-inner space-y-4 relative overflow-hidden">
                <div className="absolute top-2 left-2 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping" />
                  <span className="text-[8px] font-mono text-slate-500 uppercase tracking-widest font-black">Live feed</span>
                </div>
                
                <div className="text-center space-y-3 py-2">
                  <div className={`mx-auto w-10 h-10 rounded-full flex items-center justify-center text-sm shadow animate-pulse ${
                    stopTheme === 'amber' ? 'bg-amber-500/20 border-2 border-amber-500 text-amber-400' :
                    stopTheme === 'emerald' ? 'bg-emerald-500/20 border-2 border-emerald-500 text-emerald-400' :
                    stopTheme === 'blue' ? 'bg-blue-500/20 border-2 border-blue-500 text-blue-400' :
                    stopTheme === 'slate' ? 'bg-slate-500/20 border-2 border-slate-500 text-slate-400' :
                    'bg-rose-500/20 border-2 border-rose-500 text-rose-400'
                  }`}>
                    {stopIcon}
                  </div>
                  
                  <div className="space-y-1">
                    <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase border ${
                      stopTheme === 'amber' ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' :
                      stopTheme === 'emerald' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' :
                      stopTheme === 'blue' ? 'bg-blue-500/20 text-blue-300 border-blue-500/40' :
                      stopTheme === 'slate' ? 'bg-slate-500/20 text-slate-300 border-slate-500/40' :
                      'bg-rose-500/20 text-rose-300 border-rose-500/40'
                    }`}>
                      {stopIcon} {stopTitle}
                    </span>
                    <h4 className="text-sm font-black text-white uppercase tracking-tight">
                      {stopTitle}
                    </h4>
                    <p className="text-[10px] text-slate-400 leading-normal max-w-sm mx-auto font-medium italic">
                      "{customBestelstopText || '...'}"
                    </p>
                  </div>
                  
                  {stopShowClock && (
                    <div className="text-[9px] font-mono text-slate-600 font-bold pt-1">
                      {new Date().toLocaleTimeString('nl-NL', {hour:'2-digit', minute:'2-digit'})}
                    </div>
                  )}
                </div>

                {/* News bar ticker mockup inside the preview */}
                {stopShowNews && (
                  <div className="border-t border-slate-900 pt-2.5 flex items-center justify-between text-[8px] font-bold text-slate-500 shrink-0">
                    <div className="flex items-center gap-1 shrink-0 bg-[#E3000F] text-white px-1.5 py-0.5 rounded font-black font-sans tracking-widest">
                      NOS
                    </div>
                    <div className="flex-1 overflow-hidden mx-2 relative h-3 flex items-center text-slate-400 text-[8px] font-medium font-mono">
                      <span className="animate-marquee whitespace-nowrap">
                        ● [NOS Binnenland] Kabinet presenteert verduurzamingssubsidies voor de Nederlandse horeca ● [NOS Weer] Zonnig & droog in NL (18°C)
                      </span>
                    </div>
                    <div className="shrink-0 font-mono text-[8px] text-amber-400">
                      NOS LIVE
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowBestelstopModal(false)}
                className="flex-1 py-3 rounded-xl font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs transition"
              >
                Annuleren
              </button>
              <button
                type="button"
                onClick={handleUpdateBestelstop}
                className={`flex-1 py-3 rounded-xl font-black text-white text-xs shadow-lg transition flex items-center justify-center gap-1.5 ${
                  stopTheme === 'amber' ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/35' :
                  stopTheme === 'emerald' ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/35' :
                  stopTheme === 'blue' ? 'bg-blue-600 hover:bg-blue-500 shadow-blue-600/35' :
                  stopTheme === 'slate' ? 'bg-slate-700 hover:bg-slate-600 shadow-slate-700/35' :
                  'bg-rose-600 hover:bg-rose-500 shadow-rose-600/35'
                }`}
              >
                <span>⛔ Activeer Bestelstop</span>
              </button>
            </div>

          </div>
        </div>
      )}

      <RemoteMonitorModal
        isOpen={showRemoteMonitorModal}
        onClose={() => setShowRemoteMonitorModal(false)}
        initialDeviceId={remoteMonitorTarget}
        bypassPairing={true}
      />
    </div>
  );
};
