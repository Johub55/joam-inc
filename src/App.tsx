import React, { useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { ShieldAlert } from 'lucide-react';
import { Header } from './components/Header';
import { PosScreen } from './components/WerkPayPOS/PosScreen';
import { ReceiptModal } from './components/WerkPayPOS/ReceiptModal';
import { PaymentModal } from './components/WerkPayPOS/PaymentModal';
import { StaffCashRequestNotifier } from './components/WerkPayPOS/StaffCashRequestNotifier';
import { StaffPaalPairingNotifier } from './components/WerkPayPOS/StaffPaalPairingNotifier';
import { TerminalBellNotifier } from './components/WerkPayPOS/TerminalBellNotifier';
import { AutoUpdateBanner } from './components/AutoUpdateBanner';
import { AppToast } from './components/AppToast';
import { TwoFactorChallengeModal } from './components/TwoFactorChallengeModal';
import { TwoFactorSetupModal } from './components/TwoFactorSetupModal';
import { SystemLockScreen } from './components/WerkPayPOS/SystemLockScreen';
import { FirstRunSetupModal } from './components/WerkPayPOS/FirstRunSetupModal';
import { KitchenScreen } from './components/WerkPayPOS/KitchenScreen';
import { PickupScreen } from './components/WerkPayPOS/PickupScreen';
import { PickupControlScreen } from './components/WerkPayPOS/PickupControlScreen';
import { InventoryScreen } from './components/WerkPayPOS/InventoryScreen';
import { ManagerScreen } from './components/WerkPayPOS/ManagerScreen';
import { CustomReceiptScreen } from './components/WerkPayPOS/CustomReceiptScreen';
import { OrderTrackingScreen } from './components/WerkPayPOS/OrderTrackingScreen';
import { LoyaltyTerminalScreen } from './components/WerkPayPOS/LoyaltyTerminalScreen';
import { SumUpTerminalScreen } from './components/WerkPayPOS/SumUpTerminalScreen';
import { MobileTerminalLoginScreen } from './components/WerkPayPOS/MobileTerminalLoginScreen';
import { WalletScreen } from './components/WerkPayBank/WalletScreen';
import { ManagerAccountsScreen } from './components/WerkPayBank/ManagerAccountsScreen';
import { CloudSyncModal } from './components/CloudSyncModal';
import { GitHubExportModal } from './components/GitHubExportModal';
import { DigitalPhone } from './components/DigitalPhone/DigitalPhone';
import { RemoteSpecialScreenOverlay } from './components/WerkPayPOS/RemoteSpecialScreenOverlay';
import { RemoteMonitorModal } from './components/WerkPayPOS/RemoteMonitorModal';
import { StaffPortoDrawer } from './components/WerkPayPOS/StaffPortoDrawer';
import type { PortoHeaderStatus } from './components/Header';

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
    setIsSystemLocked
  } = useApp();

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
  const [isSmallScreen, setIsSmallScreen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768;
  });

  const hasStaffPerms = Boolean(
    currentPosUser &&
    (currentPosUser.is_admin ||
      currentPosUser.perms?.some(p =>
        ['pos', 'kitchen', 'voorraad', 'manager', 'cash_pay', 'pickup_control'].includes(p)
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

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const syncScreen = () => setIsSmallScreen(mq.matches);
    syncScreen();
    mq.addEventListener('change', syncScreen);
    window.addEventListener('resize', syncScreen);
    return () => {
      mq.removeEventListener('change', syncScreen);
      window.removeEventListener('resize', syncScreen);
    };
  }, []);

  // Phone variant (<768px): restrict to Login + Order Lookup, and WerkPin Terminal when logged in as staff
  React.useEffect(() => {
    if (isEmbedMode) return;
    if (!isLoggedInStaff) {
      setMobileOrderLookupMode(false);
      if (posScreen === 'sumup_terminal') {
        setPosScreen('kassa');
      }
      return;
    }

    if (isSmallScreen && !mobileOrderLookupMode) {
      if (appMode !== 'pos') setAppMode('pos');
      if (posScreen !== 'sumup_terminal') setPosScreen('sumup_terminal');
    }
  }, [isEmbedMode, isLoggedInStaff, isSmallScreen, mobileOrderLookupMode, appMode, posScreen, setAppMode, setPosScreen]);

  const isLockedKioskAccount = Boolean(
    currentPosUser?.username === 'rpi' || currentPosUser?.is_terminal_locked
  );

  const showMobilePhonePortal = Boolean(
    !isEmbedMode &&
    isSmallScreen &&
    !isLockedKioskAccount &&
    (!isLoggedInStaff || mobileOrderLookupMode)
  );

  const isCompactSumUpMobileShell = Boolean(
    !isEmbedMode &&
    isSmallScreen &&
    isLoggedInStaff &&
    !mobileOrderLookupMode &&
    appMode === 'pos' &&
    posScreen === 'sumup_terminal'
  );

  const hideMainHeader = isEmbedMode || showMobilePhonePortal || isCompactSumUpMobileShell;

  const [managerSessionUnlocked, setManagerSessionUnlocked] = useState<boolean>(() => {
    if (!currentPosUser) return false;
    return sessionStorage.getItem(`wd_manager_unlocked_${currentPosUser.username.toLowerCase()}`) === 'true';
  });

  const manager2FARequired = React.useMemo(() => {
    if (!currentPosUser) return false;
    const cleanU = currentPosUser.username.toLowerCase();
    const posMatch = posUsers.find(u => u.username.toLowerCase() === cleanU);
    const bankMatch = bankAccounts.find(a => a.username.toLowerCase() === cleanU);
    return Boolean(
      (currentPosUser.is_2fa_enabled && currentPosUser.totp_secret) ||
      (posMatch?.is_2fa_enabled && posMatch?.totp_secret) ||
      (bankMatch?.is_2fa_enabled && bankMatch?.totp_secret)
    );
  }, [currentPosUser, posUsers, bankAccounts]);

  // Automatically lock manager menu whenever leaving it or switching users/app modes
  React.useEffect(() => {
    if (!currentPosUser) {
      setManagerSessionUnlocked(false);
      return;
    }
    const key = `wd_manager_unlocked_${currentPosUser.username.toLowerCase()}`;
    if (appMode !== 'pos' || posScreen !== 'manager') {
      try { sessionStorage.removeItem(key); } catch {}
      setManagerSessionUnlocked(false);
    } else {
      setManagerSessionUnlocked(sessionStorage.getItem(key) === 'true');
    }
  }, [appMode, posScreen, currentPosUser]);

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
    <div className={`min-h-screen text-slate-100 flex flex-col font-sans select-none antialiased ${currentPosUser?.theme || 'bg-slate-950'}`}>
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
      <main className="flex-1 flex flex-col overflow-hidden">
          {showMobilePhonePortal ? (
            <MobileTerminalLoginScreen
              initialTab="order"
              isStaffLoggedIn={isLoggedInStaff}
              onReturnToTerminal={() => setMobileOrderLookupMode(false)}
            />
          ) : (
          <>
          {/* Werkdonalds POS screens */}
          {appMode === 'pos' && (
            <>
              {posScreen === 'kassa' && (
                <PosScreen onOpenPaymentModal={() => setShowPaymentModal(true)} />
              )}
              {posScreen === 'keuken' && <KitchenScreen />}
              {posScreen === 'afhaal' && <PickupScreen />}
              {posScreen === 'pickup_control' && <PickupControlScreen />}
              {posScreen === 'voorraad' && <InventoryScreen />}
              {posScreen === 'manager' && (
                (!manager2FARequired || managerSessionUnlocked) ? (
                  <ManagerScreen />
                ) : (
                  <div className="flex-1 flex items-center justify-center bg-slate-950 p-4 sm:p-6">
                    <TwoFactorChallengeModal
                      username={currentPosUser?.username || ''}
                      userTitle="Manager Menu"
                      onSuccess={() => {
                        if (currentPosUser) {
                          sessionStorage.setItem(`wd_manager_unlocked_${currentPosUser.username.toLowerCase()}`, 'true');
                        }
                        setManagerSessionUnlocked(true);
                      }}
                      onCancel={() => {
                        setPosScreen('kassa');
                      }}
                    />
                  </div>
                )
              )}
              {posScreen === 'bonnen' && isLoggedInStaff && <CustomReceiptScreen />}
              {posScreen === 'volgscherm' && <OrderTrackingScreen />}
              {posScreen === 'loyalty_terminal' && <LoyaltyTerminalScreen />}
              {posScreen === 'sumup_terminal' && isLoggedInStaff && (
                <SumUpTerminalScreen
                  isCompactMobileShell={isCompactSumUpMobileShell}
                  onOpenMobileOrderLookup={
                    isCompactSumUpMobileShell ? () => setMobileOrderLookupMode(true) : undefined
                  }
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
            <div className="flex-1 flex flex-col lg:flex-row h-[calc(100vh-108px)] overflow-hidden divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
              {/* Left side: POS Kassa */}
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="px-4 py-1.5 bg-amber-500/10 border-b border-amber-500/20 text-amber-300 font-bold text-xs flex items-center justify-between">
                  <span>🍔 Werkdonalds Kassa (Bestellen &amp; Afrekenen)</span>
                  <span className="text-[10px] text-slate-400">Live Test Mode</span>
                </div>
                <div className="flex-1 overflow-hidden">
                  <PosScreen onOpenPaymentModal={() => setShowPaymentModal(true)} />
                </div>
              </div>

              {/* Right side: WerkPay Bank */}
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="px-4 py-1.5 bg-cyan-500/10 border-b border-cyan-500/20 text-cyan-300 font-bold text-xs flex items-center justify-between">
                  <span>💳 WerkPay Digitale Bank (Saldo &amp; Transacties)</span>
                  <span className="text-[10px] text-slate-400">Realtime Saldo Updates</span>
                </div>
                <div className="flex-1 overflow-hidden">
                  <WalletScreen />
                </div>
              </div>
            </div>
          )}
          </>
          )}
      </main>

      {/* Global Modals & Notifications */}
      <AppToast />
      {!isEmbedMode && <StaffCashRequestNotifier />}
      {!isEmbedMode && <StaffPaalPairingNotifier />}
      {!isEmbedMode && <TerminalBellNotifier />}
      <ReceiptModal />
      {showPaymentModal && (
        <PaymentModal onClose={() => setShowPaymentModal(false)} />
      )}
      {appMode === 'setup' && (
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
      {showRemoteMonitors && (
        <RemoteMonitorModal
          isOpen={showRemoteMonitors}
          onClose={() => setShowRemoteMonitors(false)}
        />
      )}
      {!isEmbedMode && isLoggedInStaff && (
        <StaffPortoDrawer
          isOpen={showStaffPorto}
          onClose={() => setShowStaffPorto(prev => !prev)}
          onStatusChange={setPortoStatus}
        />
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
