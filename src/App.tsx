import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { ShieldAlert, Bluetooth, X, AlertTriangle, CheckCircle2, Database, RefreshCw, Lock } from 'lucide-react';
import { Header } from './components/Header';
import { PosScreen } from './components/WerkPayPOS/PosScreen';
import { ReceiptModal } from './components/WerkPayPOS/ReceiptModal';
import { PaymentModal } from './components/WerkPayPOS/PaymentModal';
import { StaffCashRequestNotifier } from './components/WerkPayPOS/StaffCashRequestNotifier';
import { StaffPrintApprovalNotifier } from './components/WerkPayPOS/StaffPrintApprovalNotifier';
import { StaffPaalPairingNotifier } from './components/WerkPayPOS/StaffPaalPairingNotifier';
import { TerminalBellNotifier } from './components/WerkPayPOS/TerminalBellNotifier';
import { AutoUpdateBanner } from './components/AutoUpdateBanner';
import { AppToast } from './components/AppToast';
import { TwoFactorChallengeModal } from './components/TwoFactorChallengeModal';
import { TwoFactorSetupModal } from './components/TwoFactorSetupModal';
import { SystemLockScreen } from './components/WerkPayPOS/SystemLockScreen';
import { FirstRunSetupModal } from './components/WerkPayPOS/FirstRunSetupModal';
import { MobileTerminalLoginScreen } from './components/WerkPayPOS/MobileTerminalLoginScreen';
import { CloudSyncModal } from './components/CloudSyncModal';
import { GitHubExportModal } from './components/GitHubExportModal';
import { DigitalPhone } from './components/DigitalPhone/DigitalPhone';
import { RemoteSpecialScreenOverlay } from './components/WerkPayPOS/RemoteSpecialScreenOverlay';
import { RemoteDeviceLockOverlay } from './components/WerkPayPOS/RemoteDeviceLockOverlay';
import { RemoteMonitorModal } from './components/WerkPayPOS/RemoteMonitorModal';
import { StaffPortoDrawer } from './components/WerkPayPOS/StaffPortoDrawer';
import { is2FADeviceTrusted } from './services/securityPrefs';
import { hasBiometricCredential } from './services/biometrics';
import type { PortoHeaderStatus } from './components/Header';

// On-demand lazy loading for heavy screens so older devices keep only the active screen in memory
const KitchenScreen = lazy(() => import('./components/WerkPayPOS/KitchenScreen').then(m => ({ default: m.KitchenScreen })));
const DeliveryScreen = lazy(() => import('./components/WerkPayPOS/DeliveryScreen').then(m => ({ default: m.DeliveryScreen })));
const PickupScreen = lazy(() => import('./components/WerkPayPOS/PickupScreen').then(m => ({ default: m.PickupScreen })));
const PickupControlScreen = lazy(() => import('./components/WerkPayPOS/PickupControlScreen').then(m => ({ default: m.PickupControlScreen })));
const InventoryScreen = lazy(() => import('./components/WerkPayPOS/InventoryScreen').then(m => ({ default: m.InventoryScreen })));
const ManagerScreen = lazy(() => import('./components/WerkPayPOS/ManagerScreen').then(m => ({ default: m.ManagerScreen })));
const CustomReceiptScreen = lazy(() => import('./components/WerkPayPOS/CustomReceiptScreen').then(m => ({ default: m.CustomReceiptScreen })));
const OrderTrackingScreen = lazy(() => import('./components/WerkPayPOS/OrderTrackingScreen').then(m => ({ default: m.OrderTrackingScreen })));
const LoyaltyTerminalScreen = lazy(() => import('./components/WerkPayPOS/LoyaltyTerminalScreen').then(m => ({ default: m.LoyaltyTerminalScreen })));
const SumUpTerminalScreen = lazy(() => import('./components/WerkPayPOS/SumUpTerminalScreen').then(m => ({ default: m.SumUpTerminalScreen })));
const CounterCustomerDisplayScreen = lazy(() => import('./components/WerkPayPOS/CounterCustomerDisplayScreen').then(m => ({ default: m.CounterCustomerDisplayScreen })));
const WalletScreen = lazy(() => import('./components/WerkPayBank/WalletScreen').then(m => ({ default: m.WalletScreen })));
const ManagerAccountsScreen = lazy(() => import('./components/WerkPayBank/ManagerAccountsScreen').then(m => ({ default: m.ManagerAccountsScreen })));
const MobileManagerScreen = lazy(() => import('./components/WerkPayPOS/MobileManagerScreen').then(m => ({ default: m.MobileManagerScreen })));

const ScreenLoadingFallback: React.FC = () => (
  <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400 text-xs font-bold gap-2">
    <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
    <span>Scherm wordt geladen...</span>
  </div>
);

const MainLayout: React.FC = () => {
  const { 
    isEmbedMode,
    appMode, 
    setAppMode, 
    posScreen, 
    setPosScreen,
    werkpayScreen,
    isBlocked,
    blockedReason,
    clientIp,
    deviceId,
    pending2FALogin,
    setPending2FALogin,
    currentPosUser,
    posUsers,
    bankAccounts,
    logoutPos,
    isSystemLocked,
    setIsSystemLocked,
    myLiveSession,
    myPairingCode,
    dismissMyPairingRequest,
    acceptMyPairingRequest,
    rejectMyPairingRequest,
    firestoreQuotaBlocked,
    retryCloudConnection,
    portoEmergencyAlert,
    clearPortoEmergencyAlert,
    activeSessions,
    verifyPosUserSecretAsync
  } = useApp();

  const [dismissedPairingTs, setDismissedPairingTs] = useState<number>(0);
  const [dismissedEmergencyId, setDismissedEmergencyId] = useState<string>('');
  const lastEmergencyChimeRef = useRef<string>('');

  const [showGithubModal, setShowGithubModal] = useState<boolean>(false);
  const [showPaymentModal, setShowPaymentModal] = useState<boolean>(false);
  const [showSetup2FA, setShowSetup2FA] = useState<boolean>(false);
  const [showRemoteMonitors, setShowRemoteMonitors] = useState<boolean>(false);
  const [showStaffPorto, setShowStaffPorto] = useState<boolean>(false);
  const [portoStatus, setPortoStatus] = useState<PortoHeaderStatus>({
    connected: false,
    channelLabel: 'Algemeen',
    transmitting: false,
    onlineCount: 0,
    anyoneSpeaking: false
  });
  const [mobileOrderLookupMode, setMobileOrderLookupMode] = useState<boolean>(false);
  const [mobileWerkPayMode, setMobileWerkPayMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const p = new URLSearchParams(window.location.search);
      const m = (p.get('mode') || '').toLowerCase();
      return m === 'werkpay' || m === 'bank' || Number(p.get('pay_amount') || 0) > 0;
    } catch {
      return false;
    }
  });
  const [mobileManagerMode, setMobileManagerMode] = useState<boolean>(false);
  const [isSmallScreen, setIsSmallScreen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 520;
  });

  const hasStaffPerms = Boolean(
    currentPosUser &&
    (currentPosUser.is_admin ||
      currentPosUser.perms?.some(p =>
        ['pos', 'kitchen', 'voorraad', 'manager', 'cash_pay', 'pickup_control', 'bezorger'].includes(p)
      ))
  );

  const isLoggedInStaff = Boolean(
    currentPosUser &&
    currentPosUser.username !== 'bestel_kassa' &&
    currentPosUser.username !== 'klant' &&
    currentPosUser.username !== 'rpi' &&
    !currentPosUser.is_terminal_locked &&
    hasStaffPerms
  );

  const canAccessCloudSetup = Boolean(
    isLoggedInStaff &&
    (currentPosUser?.is_admin || currentPosUser?.perms?.includes('manager'))
  );

  React.useEffect(() => {
    if (appMode === 'setup' && !canAccessCloudSetup) {
      setAppMode('pos');
    }
  }, [appMode, canAccessCloudSetup, setAppMode]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 519px)');
    const syncScreen = () => setIsSmallScreen(mq.matches);
    syncScreen();
    mq.addEventListener('change', syncScreen);
    window.addEventListener('resize', syncScreen);
    return () => {
      mq.removeEventListener('change', syncScreen);
      window.removeEventListener('resize', syncScreen);
    };
  }, []);

  React.useEffect(() => {
    if (!isSmallScreen && mobileWerkPayMode) {
      setMobileWerkPayMode(false);
    }
    if ((!isSmallScreen || !canAccessCloudSetup) && mobileManagerMode) {
      setMobileManagerMode(false);
    }
  }, [isSmallScreen, mobileWerkPayMode, mobileManagerMode, canAccessCloudSetup]);

  // Phone variant (<520px): restrict to Login + Order Lookup + WerkPay Bank, and WerkPin Terminal when logged in as staff; 7-inch tablets (>=520px) get full POS!
  React.useEffect(() => {
    if (isEmbedMode) return;
    if ((mobileWerkPayMode || mobileManagerMode) && isSmallScreen) return;
    if (!isLoggedInStaff) {
      setMobileOrderLookupMode(false);
      setMobileManagerMode(false);
      if (posScreen === 'sumup_terminal') {
        setPosScreen('kassa');
      }
      return;
    }

    if (isSmallScreen && !mobileOrderLookupMode) {
      if (appMode !== 'pos') setAppMode('pos');
      if (posScreen !== 'sumup_terminal') setPosScreen('sumup_terminal');
    }
  }, [isEmbedMode, isLoggedInStaff, isSmallScreen, mobileOrderLookupMode, mobileWerkPayMode, mobileManagerMode, appMode, posScreen, setAppMode, setPosScreen]);

  const isLockedKioskAccount = Boolean(
    currentPosUser?.username === 'rpi' || currentPosUser?.is_terminal_locked
  );

  const showMobileManagerShell = Boolean(
    !isEmbedMode &&
    isSmallScreen &&
    !isLockedKioskAccount &&
    canAccessCloudSetup &&
    mobileManagerMode
  );

  const showMobileWerkPayShell = Boolean(
    !isEmbedMode &&
    isSmallScreen &&
    !isLockedKioskAccount &&
    !showMobileManagerShell &&
    mobileWerkPayMode
  );

  const showMobilePhonePortal = Boolean(
    !isEmbedMode &&
    isSmallScreen &&
    !isLockedKioskAccount &&
    !mobileWerkPayMode &&
    !showMobileManagerShell &&
    (!isLoggedInStaff || mobileOrderLookupMode)
  );

  const isCompactSumUpMobileShell = Boolean(
    !isEmbedMode &&
    isSmallScreen &&
    isLoggedInStaff &&
    !mobileOrderLookupMode &&
    !mobileWerkPayMode &&
    !showMobileManagerShell &&
    appMode === 'pos' &&
    posScreen === 'sumup_terminal'
  );

  const hideMainHeader = isEmbedMode || showMobilePhonePortal || isCompactSumUpMobileShell || showMobileWerkPayShell || showMobileManagerShell;

  const [managerSessionUnlocked, setManagerSessionUnlocked] = useState<boolean>(() => {
    if (!currentPosUser) return false;
    return sessionStorage.getItem(`wd_manager_unlocked_${currentPosUser.username.toLowerCase()}`) === 'true';
  });

  const manager2FARequired = React.useMemo(() => {
    if (!currentPosUser) return false;
    const cleanU = currentPosUser.username.toLowerCase();
    // If fingerprint/Face ID is registered on this device, ALWAYS verify the person (protects unlocked laptops!)
    if (hasBiometricCredential(cleanU)) return true;
    if (is2FADeviceTrusted(cleanU, deviceId)) return false;
    const posMatch = posUsers.find(u => u.username.toLowerCase() === cleanU);
    const bankMatch = bankAccounts.find(a => a.username.toLowerCase() === cleanU);
    return Boolean(
      (currentPosUser.is_2fa_enabled && currentPosUser.totp_secret) ||
      (posMatch?.is_2fa_enabled && posMatch?.totp_secret) ||
      (bankMatch?.is_2fa_enabled && bankMatch?.totp_secret)
    );
  }, [currentPosUser, posUsers, bankAccounts, deviceId]);

  const [managerAutoLockNotice, setManagerAutoLockNotice] = useState<string>('');
  const [managerReopenPass, setManagerReopenPass] = useState<string>('');
  const [managerReopenErr, setManagerReopenErr] = useState<string>('');

  // Automatically lock manager menu whenever leaving it or switching users/app modes
  React.useEffect(() => {
    if (!currentPosUser) {
      setManagerSessionUnlocked(false);
      setManagerAutoLockNotice('');
      return;
    }
    const key = `wd_manager_unlocked_${currentPosUser.username.toLowerCase()}`;
    if (appMode !== 'pos' || posScreen !== 'manager') {
      try { sessionStorage.removeItem(key); } catch {}
      setManagerSessionUnlocked(false);
      setManagerAutoLockNotice('');
    } else {
      setManagerSessionUnlocked(sessionStorage.getItem(key) === 'true');
    }
  }, [appMode, posScreen, currentPosUser]);

  // Scoped Manager auto-lock: locks ONLY the manager screen with choice to go back to Kassa or re-verify
  React.useEffect(() => {
    const onManagerAutoLock = (evt: Event) => {
      const detail = (evt as CustomEvent<{ username?: string; minutes?: number }>).detail;
      const mins = detail?.minutes;
      setManagerSessionUnlocked(false);
      setManagerAutoLockNotice(
        mins
          ? `Manager scherm automatisch vergrendeld na ${mins} minuten inactiviteit.`
          : 'Manager scherm automatisch vergrendeld wegens inactiviteit.'
      );
    };
    window.addEventListener('wd_manager_autolock', onManagerAutoLock);
    return () => window.removeEventListener('wd_manager_autolock', onManagerAutoLock);
  }, []);

  // Global keyboard shortcut to instantly lock the manager screen & block the system (NumpadEnter only)
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'NumpadEnter') {
        e.preventDefault();
        if (currentPosUser) {
          sessionStorage.removeItem(`wd_manager_unlocked_${currentPosUser.username.toLowerCase()}`);
          setManagerSessionUnlocked(false);
          setIsSystemLocked(true);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPosUser, setIsSystemLocked]);

  const activePairingRequest = React.useMemo(() => {
    const req = myLiveSession?.pairing_request;
    if (!req || !req.requested_at) return null;
    if (req.accepted || req.rejected) return null;
    if (Date.now() - Number(req.requested_at) > 90000) return null;
    if (dismissedPairingTs === Number(req.requested_at)) return null;
    return req;
  }, [myLiveSession, dismissedPairingTs]);

  const activeEmergencyAlert = React.useMemo(() => {
    if (isEmbedMode || !isLoggedInStaff || !portoEmergencyAlert) return null;
    if (Date.now() - Number(portoEmergencyAlert.ts || 0) > 180000) return null;
    if (dismissedEmergencyId === portoEmergencyAlert.id) return null;
    return portoEmergencyAlert;
  }, [isEmbedMode, isLoggedInStaff, portoEmergencyAlert, dismissedEmergencyId]);

  useEffect(() => {
    if (!activeEmergencyAlert) return;
    if (lastEmergencyChimeRef.current === activeEmergencyAlert.id) return;
    lastEmergencyChimeRef.current = activeEmergencyAlert.id;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [0, 0.18, 0.36].forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(idx % 2 === 0 ? 960 : 1220, ctx.currentTime + offset);
        gain.gain.setValueAtTime(0.08, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.14);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.15);
      });
      setTimeout(() => ctx.close().catch(() => {}), 700);
    } catch {}
  }, [activeEmergencyAlert]);

  if (firestoreQuotaBlocked) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex items-center justify-center p-6 text-center z-[999999]">
        <div className="max-w-md w-full bg-slate-900 border-2 border-amber-500/60 rounded-3xl p-8 space-y-6 shadow-2xl shadow-amber-950/40 animate-fadeIn">
          <div className="w-20 h-20 bg-amber-500/15 border border-amber-500/40 rounded-full flex items-center justify-center mx-auto">
            <Database className="w-10 h-10 text-amber-400" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-amber-400 uppercase tracking-tight mb-2">
              Cloud-limiet Bereikt
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              Dit nieuwe apparaat heeft nog geen opgeslagen lokale sessiegegevens (cookies/cache) en het dagelijkse Firestore-databaselimiet is op dit moment bereikt.
            </p>
          </div>

          <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 text-left text-xs text-slate-400 space-y-1.5">
            <p className="font-bold text-slate-200">Waarom is dit scherm geblokkeerd?</p>
            <p>
              Zonder opgeslagen browsergegevens kan de app de actuele accounts, producten en bestellingen niet veilig laden zolang de clouddatabase op de limiet zit.
            </p>
          </div>

          <button
            type="button"
            onClick={() => retryCloudConnection()}
            className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center gap-2 transition shadow-lg"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Opnieuw Verbinding Maken</span>
          </button>
        </div>
      </div>
    );
  }

  if (isBlocked) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex items-center justify-center p-6 text-center z-[999999]">
        <div className="max-w-md w-full bg-slate-900 border-2 border-rose-500/50 rounded-3xl p-8 space-y-6 shadow-2xl shadow-rose-950/50 animate-fadeIn">
          <div className="w-20 h-20 bg-rose-500/10 border border-rose-500/30 rounded-full flex items-center justify-center mx-auto animate-pulse">
            <ShieldAlert className="w-10 h-10 text-rose-500" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-rose-500 uppercase tracking-tight mb-2">
              🚫 Toegang Geblokkeerd
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              Dit apparaat of IP-adres is door de beheerder op de zwarte lijst geplaatst en kan momenteel geen acties of bestellingen uitvoeren.
            </p>
          </div>

          <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800 text-left font-mono text-[11px] space-y-2">
            <div className="flex justify-between">
              <span className="text-slate-500">IP-adres:</span>
              <span className="text-amber-300 font-bold">{clientIp || 'Detecteren...'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Apparaat ID:</span>
              <span className="text-cyan-300 font-bold">{deviceId}</span>
            </div>
            <div className="pt-2 border-t border-slate-800 text-rose-400">
              <span className="text-slate-500 block mb-0.5">Reden van blokkade:</span>
              <span>{blockedReason}</span>
            </div>
          </div>

          <p className="text-[10px] text-slate-500">
            Neem contact op met de beheerder of kassaverantwoordelijke als je denkt dat dit een vergissing is.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`h-[100dvh] overflow-hidden text-slate-100 flex flex-col font-sans select-none antialiased ${currentPosUser?.theme || 'bg-slate-950'}`}>
      {/* GitHub Deployment Auto-Update Listener & Banner */}
      <AutoUpdateBanner />

      {/* Universal Top Header (verborgen op klein scherm in WerkPin Terminal / Mobiele Login stand) */}
      <Header
        onOpenGithub={() => setShowGithubModal(true)}
        onOpenRemoteMonitors={() => setShowRemoteMonitors(true)}
        onTogglePorto={() => setShowStaffPorto(prev => !prev)}
        portoStatus={portoStatus}
        hideHeader={hideMainHeader}
      />

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {showMobileManagerShell ? (
            <Suspense fallback={<ScreenLoadingFallback />}>
              <MobileManagerScreen onBack={() => setMobileManagerMode(false)} />
            </Suspense>
          ) : showMobileWerkPayShell ? (
            <Suspense fallback={<ScreenLoadingFallback />}>
              <WalletScreen
                compactMobile
                onBack={() => setMobileWerkPayMode(false)}
              />
            </Suspense>
          ) : showMobilePhonePortal ? (
            <MobileTerminalLoginScreen
              initialTab="order"
              isStaffLoggedIn={isLoggedInStaff}
              onReturnToTerminal={() => setMobileOrderLookupMode(false)}
              onOpenMobileWerkPay={() => setMobileWerkPayMode(true)}
            />
          ) : (
          <>
          {/* Werkdonalds POS screens */}
          <Suspense fallback={<ScreenLoadingFallback />}>
          {appMode === 'pos' && (
            <>
              {posScreen === 'kassa' && (
                <PosScreen onOpenPaymentModal={() => setShowPaymentModal(true)} />
              )}
              {posScreen === 'keuken' && <KitchenScreen />}
              {posScreen === 'bezorgers' && isLoggedInStaff && <DeliveryScreen />}
              {posScreen === 'afhaal' && <PickupScreen />}
              {posScreen === 'pickup_control' && <PickupControlScreen />}
              {posScreen === 'voorraad' && <InventoryScreen />}
              {posScreen === 'manager' && (
                (!manager2FARequired && !managerAutoLockNotice) || managerSessionUnlocked ? (
                  <ManagerScreen />
                ) : manager2FARequired ? (
                  <div className="flex-1 flex items-center justify-center bg-slate-950 p-4 sm:p-6">
                    <TwoFactorChallengeModal
                      username={currentPosUser?.username || ''}
                      userTitle="Manager Menu"
                      noticeText={managerAutoLockNotice || undefined}
                      cancelLabel="Terug naar kassa"
                      onSuccess={() => {
                        if (currentPosUser) {
                          sessionStorage.setItem(`wd_manager_unlocked_${currentPosUser.username.toLowerCase()}`, 'true');
                        }
                        setManagerAutoLockNotice('');
                        setManagerSessionUnlocked(true);
                      }}
                      onCancel={() => {
                        setManagerAutoLockNotice('');
                        setPosScreen('kassa');
                      }}
                    />
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center bg-slate-950 p-4 sm:p-6">
                    <div className="w-full max-w-md bg-slate-900 border border-amber-500/40 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
                      <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-300 flex items-center justify-center mx-auto">
                        <Lock className="w-7 h-7" />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-lg font-black text-white">Manager scherm vergrendeld</h3>
                        <p className="text-xs text-slate-400">
                          {managerAutoLockNotice || 'Het manager scherm is tijdelijk vergrendeld voor beveiliging.'}
                        </p>
                      </div>
                      <form
                        className="space-y-3 pt-1"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!currentPosUser) return;
                          const ok = await verifyPosUserSecretAsync(currentPosUser, managerReopenPass);
                          if (!ok) {
                            setManagerReopenPass('');
                            setManagerReopenErr('Onjuist wachtwoord of pincode.');
                            return;
                          }
                          sessionStorage.setItem(`wd_manager_unlocked_${currentPosUser.username.toLowerCase()}`, 'true');
                          setManagerReopenPass('');
                          setManagerReopenErr('');
                          setManagerAutoLockNotice('');
                          setManagerSessionUnlocked(true);
                        }}
                      >
                        <input
                          type="password"
                          autoFocus
                          value={managerReopenPass}
                          onChange={e => setManagerReopenPass(e.target.value)}
                          placeholder="Voer je wachtwoord of pincode in"
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-center text-white font-mono text-sm focus:outline-none focus:border-amber-400"
                        />
                        {managerReopenErr && (
                          <p className="text-xs font-bold text-rose-300">{managerReopenErr}</p>
                        )}
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              setManagerReopenPass('');
                              setManagerReopenErr('');
                              setManagerAutoLockNotice('');
                              setPosScreen('kassa');
                            }}
                            className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs transition"
                          >
                            Terug naar kassa
                          </button>
                          <button
                            type="submit"
                            className="py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs transition"
                          >
                            Heropen manager
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )
              )}
              {posScreen === 'bonnen' && isLoggedInStaff && <CustomReceiptScreen />}
              {posScreen === 'volgscherm' && <OrderTrackingScreen />}
              {posScreen === 'kassa_klanten_scherm' && <CounterCustomerDisplayScreen />}
              {posScreen === 'loyalty_terminal' && <LoyaltyTerminalScreen />}
              {posScreen === 'sumup_terminal' && isLoggedInStaff && (
                <SumUpTerminalScreen
                  isCompactMobileShell={isCompactSumUpMobileShell}
                  onOpenMobileOrderLookup={
                    isCompactSumUpMobileShell ? () => setMobileOrderLookupMode(true) : undefined
                  }
                  onOpenMobileWerkPay={
                    isCompactSumUpMobileShell ? () => setMobileWerkPayMode(true) : undefined
                  }
                  onOpenMobileManager={
                    isCompactSumUpMobileShell && canAccessCloudSetup
                      ? () => setMobileManagerMode(true)
                      : undefined
                  }
                  onTogglePorto={() => setShowStaffPorto(prev => !prev)}
                  onOpenRemoteMonitors={() => setShowRemoteMonitors(true)}
                  portoStatus={portoStatus}
                  activeSessionsCount={activeSessions.length}
                />
              )}
            </>
          )}

          {/* WerkPay Bank screens */}
          {appMode === 'werkpay' && (
            <>
              {(werkpayScreen === 'wallet' || werkpayScreen === 'overboeken') && <WalletScreen />}
              {werkpayScreen === 'accounts' && <ManagerAccountsScreen />}
            </>
          )}

          {/* Split screen testing mode: POS left, WerkPay Bank right */}
          {appMode === 'split' && (
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
              {/* Left side: POS Kassa */}
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="px-4 py-1.5 bg-amber-500/10 border-b border-amber-500/20 text-amber-300 font-bold text-xs flex items-center justify-between shrink-0">
                  <span>🍔 Werkdonalds Kassa (Bestellen &amp; Afrekenen)</span>
                  <span className="text-[10px] text-slate-400">Live Test Mode</span>
                </div>
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <PosScreen onOpenPaymentModal={() => setShowPaymentModal(true)} />
                </div>
              </div>

              {/* Right side: WerkPay Bank */}
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="px-4 py-1.5 bg-cyan-500/10 border-b border-cyan-500/20 text-cyan-300 font-bold text-xs flex items-center justify-between shrink-0">
                  <span>💳 WerkPay Digitale Bank (Saldo &amp; Transacties)</span>
                  <span className="text-[10px] text-slate-400">Realtime Saldo Updates</span>
                </div>
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <WalletScreen />
                </div>
              </div>
            </div>
          )}
          </Suspense>
          </>
          )}
      </main>

      {/* Global Modals & Notifications */}
      <AppToast />
      {!isEmbedMode && <StaffCashRequestNotifier />}
      {!isEmbedMode && <StaffPrintApprovalNotifier />}
      {!isEmbedMode && <StaffPaalPairingNotifier />}
      {!isEmbedMode && <TerminalBellNotifier />}
      <ReceiptModal />
      {showPaymentModal && (
        <PaymentModal onClose={() => setShowPaymentModal(false)} />
      )}
      {appMode === 'setup' && canAccessCloudSetup && (
        <CloudSyncModal onClose={() => setAppMode('pos')} />
      )}
      {showGithubModal && (
        <GitHubExportModal isOpen={showGithubModal} onClose={() => setShowGithubModal(false)} />
      )}
      {!isEmbedMode && !isSmallScreen && <DigitalPhone />}
      {showSetup2FA && currentPosUser && (
        <TwoFactorSetupModal
          username={currentPosUser.username}
          onClose={() => setShowSetup2FA(false)}
          onSuccess={() => {
            setShowSetup2FA(false);
          }}
        />
      )}
      {pending2FALogin && (
        <TwoFactorChallengeModal
          username={pending2FALogin.user.username}
          userTitle={pending2FALogin.loginType === 'pos' ? 'POS Kassa' : 'WerkPay Bank'}
          onSuccess={() => {}}
          onCancel={() => setPending2FALogin(null)}
        />
      )}
      {!isEmbedMode && <SystemLockScreen />}
      {!isEmbedMode && <FirstRunSetupModal />}
      <RemoteSpecialScreenOverlay />
      <RemoteDeviceLockOverlay />
      {showRemoteMonitors && (
        <RemoteMonitorModal
          isOpen={showRemoteMonitors}
          onClose={() => setShowRemoteMonitors(false)}
          bypassPairing={isLoggedInStaff}
        />
      )}
      {!isEmbedMode && isLoggedInStaff && (
        <StaffPortoDrawer
          isOpen={showStaffPorto}
          onClose={() => setShowStaffPorto(prev => !prev)}
          onStatusChange={setPortoStatus}
        />
      )}

      {/* Bluetooth-style Monitor Pairing Code + Explicit Accept/Reject Overlay */}
      {activePairingRequest && (
        <div className="fixed inset-0 z-[220] bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border-2 border-cyan-400 rounded-3xl p-6 sm:p-8 shadow-2xl text-center space-y-5 animate-fadeIn">
            <div className="w-16 h-16 rounded-2xl bg-cyan-500/20 border border-cyan-400/50 flex items-center justify-center text-cyan-300 mx-auto animate-pulse">
              <Bluetooth className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-black uppercase tracking-widest text-cyan-300">
                Monitor Koppelingsverzoek
              </p>
              <h2 className="text-xl font-black text-white">
                Bluetooth-koppelcode
              </h2>
              <p className="text-xs text-slate-400">
                <strong className="text-slate-200">{activePairingRequest.from_name}</strong> wil dit scherm op afstand bekijken of beheren. Klik op <strong className="text-emerald-300">Accepteren</strong> en bevestig deze code op het andere apparaat:
              </p>
            </div>

            <div className="py-5 px-4 rounded-2xl bg-slate-950 border-2 border-cyan-500/40 font-mono text-4xl sm:text-5xl font-black tracking-[0.22em] text-cyan-300 select-text">
              {myPairingCode.slice(0, 3)} {myPairingCode.slice(3)}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  setDismissedPairingTs(Number(activePairingRequest.requested_at));
                  await rejectMyPairingRequest();
                }}
                className="py-3 rounded-xl bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/50 text-rose-200 font-black text-xs flex items-center justify-center gap-1.5 transition"
              >
                <X className="w-4 h-4" />
                <span>Weigeren</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  setDismissedPairingTs(Number(activePairingRequest.requested_at));
                  await acceptMyPairingRequest();
                }}
                className="py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg transition"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Accepteren</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setDismissedPairingTs(Number(activePairingRequest.requested_at));
                dismissMyPairingRequest();
              }}
              className="w-full py-2 rounded-xl bg-slate-800/70 hover:bg-slate-800 text-slate-400 font-bold text-[11px] transition"
            >
              Annuleren / Sluiten
            </button>
          </div>
        </div>
      )}

      {/* Global Staff Porto Emergency Text Alert Banner */}
      {activeEmergencyAlert && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[210] w-[calc(100vw-2rem)] max-w-2xl bg-rose-950/95 backdrop-blur-md border-2 border-rose-500 rounded-2xl p-4 shadow-[0_0_40px_rgba(244,63,94,0.45)] animate-fadeIn">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500 text-white flex items-center justify-center shrink-0 animate-pulse">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-rose-300">
                  🚨 PORTO NOODMELDING — {activeEmergencyAlert.senderName} ({activeEmergencyAlert.senderRole})
                </span>
                <span className="text-[10px] font-mono text-rose-300/80">
                  {new Date(activeEmergencyAlert.ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <p className="text-sm sm:text-base font-black text-white leading-snug break-words">
                {activeEmergencyAlert.text}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDismissedEmergencyId(activeEmergencyAlert.id)}
                  className="px-3 py-1.5 rounded-xl bg-white text-rose-950 hover:bg-rose-100 font-black text-xs flex items-center gap-1.5 transition"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Gelezen / Sluit</span>
                </button>
                {(currentPosUser?.is_admin || currentPosUser?.perms?.includes('manager')) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDismissedEmergencyId(activeEmergencyAlert.id);
                      clearPortoEmergencyAlert();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-rose-900/70 hover:bg-rose-800 border border-rose-400/50 text-rose-100 font-bold text-xs transition"
                  >
                    Wis voor iedereen
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <MainLayout />
    </AppProvider>
  );
}
