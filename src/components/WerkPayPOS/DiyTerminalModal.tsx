import React, { useState, useEffect, useRef } from 'react';
import {
  terminalManager,
  ARDUINO_SKETCH_CODE,
  PICO_W_SKETCH_CODE,
  PICO_W_I2C_NFC_SKETCH_CODE,
  PICO_W_V4_SKETCH_CODE,
  ESP32_CYD_V2_SKETCH_CODE,
  buildTerminalSecretsHeader,
  buildTerminalSecretsJson,
} from '../../services/terminalService';
import { showToast } from '../../services/appToast';
import { guardedPlaySpeech } from '../../services/announcementGuard';
import { useApp } from '../../context/AppContext';
import {
  findLoyaltyCustomerByPhoneOrName,
  findLoyaltyCustomerByNfcUid,
  findLoyaltyCustomerByNfcUidAsync
} from '../../services/loyalty';
import { accountMatchesUid } from '../../services/store';
import { getAllBankAccountsFromFirestore } from '../../services/firestoreSync';
import {
  authorizedServerFetch,
  ensureAdminServerSession,
  FIREBASE_REST_BASE,
  FIREBASE_WEB_API_KEY,
  getActiveHardwareTerminalId,
  getHardwareTerminalEffectiveConfig,
  getTimedMessageRemainingSec,
  HARDWARE_TERMINAL_EVENT,
  HardwareTerminalKeyAction,
  HardwareTerminalState,
  initHardwareTerminalInCloud,
  isStaticDeploymentHost,
  replyToHardwareTerminalBell,
  saveHardwareTerminalConfig,
  setHardwareTerminalIdle,
  setHardwareTerminalState,
  setServerSessionToken,
  subscribeHardwareTerminal,
  TERMINAL_KEY_ACTION_OPTIONS,
  triggerHardwareTerminalBell,
} from '../../services/firebase';
import { TerminalSelector } from './TerminalSelector';
import { TerminalCustomizationPanel } from './TerminalCustomizationPanel';
import {
  Cpu,
  Usb,
  Download,
  Copy,
  Check,
  X,
  Radio,
  Key,
  Sparkles,
  Layers,
  HelpCircle,
  Smartphone,
  ShieldAlert,
  SlidersHorizontal,
  Wifi,
  RefreshCw,
  HardDrive,
  Upload,
} from 'lucide-react';

interface DiyTerminalModalProps {
  onClose: () => void;
  onSimulateCardScan?: (uid: string, pin: string) => void;
}

export const DiyTerminalModal: React.FC<DiyTerminalModalProps> = ({ onClose, onSimulateCardScan }) => {
  const { bankAccounts, isBellStaffAvailable, currentPosUser, canAccess, connectGoogleCloudAuth, googleCloudUser } = useApp();
  const isPosAdmin = Boolean(
    currentPosUser &&
      (currentPosUser.is_admin ||
        currentPosUser.username?.trim().toLowerCase() === 'joas' ||
        canAccess('manager'))
  );
  const [selectedBoard, setSelectedBoard] = useState<'pico_w' | 'esp32_cyd' | 'arduino'>('pico_w');
  const [nfcMode, setNfcMode] = useState<'i2c' | 'spi'>('i2c');
  const [isConnected, setIsConnected] = useState<boolean>(terminalManager.getIsConnected());
  const [terminalStatus, setTerminalStatus] = useState<string>('idle');
  const [logs, setLogs] = useState<string[]>([]);
  const [copied, setCopied] = useState<boolean>(false);
  const [downloaded, setDownloaded] = useState<boolean>(false);
  const [secretsCopied, setSecretsCopied] = useState<boolean>(false);
  const [secretsDownloaded, setSecretsDownloaded] = useState<boolean>(false);
  const [secretsJsonCopied, setSecretsJsonCopied] = useState<boolean>(false);
  const [secretsJsonDownloaded, setSecretsJsonDownloaded] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'code' | 'wiring' | 'guide' | 'connect' | 'customize' | 'simulator'>('code');
  const [activeTerminalId, setActiveTerminalId] = useState<string>(() => getActiveHardwareTerminalId());
  const [liveTerminalState, setLiveTerminalState] = useState<HardwareTerminalState | null>(null);

  // Flash-Once Pairing & 4-slot Wi-Fi/Hotspot generator state
  // Standaard op Direct Firestore ('github_firestore'): werkt altijd zonder extra server-token
  const [secretsConnectionMode, setSecretsConnectionMode] = useState<'github_firestore' | 'server_relay'>('github_firestore');
  const [pairedDeviceToken, setPairedDeviceToken] = useState<string>('');
  const [pairingBusy, setPairingBusy] = useState<boolean>(false);
  const [usbConfigBusy, setUsbConfigBusy] = useState<boolean>(false);
  const [uf2FlashBusy, setUf2FlashBusy] = useState<boolean>(false);
  const uf2InputRef = useRef<HTMLInputElement | null>(null);
  const [showServerAuthPrompt, setShowServerAuthPrompt] = useState<boolean>(false);
  const [serverAuthSecret, setServerAuthSecret] = useState<string>('');
  const [serverOriginUrl, setServerOriginUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [wifiSlots, setWifiSlots] = useState<Array<{ ssid: string; password: string }>>([
    { ssid: 'WerkPay-Hotspot', password: '' },
    { ssid: '', password: '' },
    { ssid: '', password: '' },
    { ssid: '', password: '' },
  ]);

  // Simulator State
  const [simLcdLine1, setSimLcdLine1] = useState<string>('WerkPay Terminal');
  const [simLcdLine2, setSimLcdLine2] = useState<string>('');
  const [simUid, setSimUid] = useState<string>('04A1B2C3');
  const [simPin, setSimPin] = useState<string>('');
  const [simState, setSimState] = useState<'idle' | 'check_card' | 'card_scanned' | 'submitting' | 'approved' | 'declined'>('idle');
  const [simBacklight, setSimBacklight] = useState<boolean>(true);
  const [simTempClearedId, setSimTempClearedId] = useState<string>('');
  const [simLastReceipt, setSimLastReceipt] = useState<string>('');
  const [simTransientMsg, setSimTransientMsg] = useState<{ line1: string; line2: string; untilMs: number } | null>(null);
  const simTimeoutRef = useRef<number | null>(null);
  const lastCloudSigRef = useRef<string>('');

  const clearSimTimeout = () => {
    if (simTimeoutRef.current !== null) {
      window.clearTimeout(simTimeoutRef.current);
      simTimeoutRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearSimTimeout();
  }, []);

  const currentSketchCode =
    selectedBoard === 'esp32_cyd'
      ? ESP32_CYD_V2_SKETCH_CODE
      : selectedBoard === 'pico_w'
      ? (nfcMode === 'i2c' ? PICO_W_V4_SKETCH_CODE : PICO_W_SKETCH_CODE)
      : ARDUINO_SKETCH_CODE;
  const currentFilename =
    selectedBoard === 'esp32_cyd'
      ? 'WerkPay_ESP32_CYD_v2.ino'
      : selectedBoard === 'pico_w'
      ? (nfcMode === 'i2c' ? 'WerkPay_PicoW_I2C_NFC_Terminal.ino' : 'WerkPay_PicoW_Terminal.ino')
      : 'WerkPay_DIY_Terminal.ino';

  useEffect(() => {
    const unsubscribe = terminalManager.subscribe({
      onStatusChange: (status) => {
        setTerminalStatus(status);
        setIsConnected(terminalManager.getIsConnected());
      },
      onLog: (msg) => {
        setLogs(prev => [msg, ...prev.slice(0, 40)]);
      },
      ...(onSimulateCardScan
        ? {
            onPaymentData: (data) => {
              onSimulateCardScan(data.uid, data.pin);
            }
          }
        : {})
    });
    return unsubscribe;
  }, [onSimulateCardScan]);

  useEffect(() => {
    const sync = () => setActiveTerminalId(getActiveHardwareTerminalId());
    window.addEventListener(HARDWARE_TERMINAL_EVENT, sync);
    return () => window.removeEventListener(HARDWARE_TERMINAL_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!activeTerminalId) {
      setLiveTerminalState(null);
      return;
    }
    return subscribeHardwareTerminal(
      (st) => setLiveTerminalState(st),
      () => {},
      activeTerminalId
    );
  }, [activeTerminalId]);

  const effectiveCfg = getHardwareTerminalEffectiveConfig(liveTerminalState);
  const [simNowMs, setSimNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setSimNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setSimBacklight(effectiveCfg.backlightEnabled);
  }, [effectiveCfg.backlightEnabled]);

  useEffect(() => {
    const st = liveTerminalState?.status || 'IDLE';
    const sig = `${st}:${liveTerminalState?.amount ?? ''}:${liveTerminalState?.orderNo ?? ''}:${liveTerminalState?.reason || ''}:${liveTerminalState?.updatedAt || ''}`;
    if (lastCloudSigRef.current === sig) return;
    lastCloudSigRef.current = sig;

    if (st === 'PAY' || st === 'LINK' || st === 'APPROVED' || st === 'DECLINED' || st === 'CHECK_RESULT') {
      clearSimTimeout();
      setSimTransientMsg(null);
      setSimPin('');
      setSimState('idle');
    } else if (st === 'IDLE') {
      setSimPin('');
      setSimState((prev) => (prev === 'check_card' ? prev : 'idle'));
    }
  }, [
    liveTerminalState?.status,
    liveTerminalState?.amount,
    liveTerminalState?.orderNo,
    liveTerminalState?.reason,
    liveTerminalState?.updatedAt,
  ]);

  useEffect(() => {
    if (simState !== 'idle') return;

    const now = Date.now();
    if (simTransientMsg && now < simTransientMsg.untilMs) {
      setSimLcdLine1(simTransientMsg.line1.slice(0, 16));
      setSimLcdLine2(simTransientMsg.line2.slice(0, 16));
      return;
    }
    if (simTransientMsg && now >= simTransientMsg.untilMs) {
      setSimTransientMsg(null);
    }

    const cloudStatus = liveTerminalState?.status;
    if (cloudStatus === 'PAY') {
      const amtStr = Number(liveTerminalState?.amount || 0).toFixed(2);
      const ordStr = String(liveTerminalState?.orderNo || '');
      const l1 = (effectiveCfg.statusTexts.payCard.line1 || 'Te betalen: E{bedrag}')
        .replace(/\{bedrag\}/g, amtStr)
        .replace(/\{order\}/g, ordStr);
      const l2 = (effectiveCfg.statusTexts.payCard.line2 || 'Houd pas  #{order}')
        .replace(/\{bedrag\}/g, amtStr)
        .replace(/\{order\}/g, ordStr);
      setSimLcdLine1(l1.slice(0, 16));
      setSimLcdLine2(l2.slice(0, 16));
      return;
    }

    if (cloudStatus === 'LINK') {
      const nameStr = (liveTerminalState?.username || 'Klant').trim();
      const l1 = (effectiveCfg.statusTexts.link.line1 || 'Pas Koppelen:').replace(/\{naam\}/g, nameStr);
      const l2 = (effectiveCfg.statusTexts.link.line2 || '{naam}').replace(/\{naam\}/g, nameStr);
      setSimLcdLine1(l1.slice(0, 16));
      setSimLcdLine2(l2.slice(0, 16));
      return;
    }

    if (cloudStatus === 'APPROVED') {
      const amtStr = Number(liveTerminalState?.amount || 0).toFixed(2);
      const l1 = (effectiveCfg.statusTexts.approved.line1 || 'Betaald! Bedankt').replace(/\{bedrag\}/g, amtStr);
      const l2 = (effectiveCfg.statusTexts.approved.line2 || (liveTerminalState?.reason || 'Betaling OK')).replace(/\{bedrag\}/g, amtStr);
      setSimLcdLine1(l1.slice(0, 16));
      setSimLcdLine2(l2.slice(0, 16));
      return;
    }

    if (cloudStatus === 'DECLINED') {
      const reasonStr = (liveTerminalState?.reason || 'Geweigerd').trim();
      const l1 = (effectiveCfg.statusTexts.declined.line1 || 'Geweigerd!').replace(/\{reden\}/g, reasonStr);
      const l2 = (effectiveCfg.statusTexts.declined.line2 || '{reden}').replace(/\{reden\}/g, reasonStr);
      setSimLcdLine1(l1.slice(0, 16));
      setSimLcdLine2(l2.slice(0, 16));
      return;
    }

    if (cloudStatus === 'CHECK_RESULT') {
      const tierStr = String(liveTerminalState?.reason || '').replace(/^OK\|/, '') || 'Brons';
      const l1 = `${liveTerminalState?.username || 'WerkPay'} [${tierStr}]`.slice(0, 16);
      const l2 = `EUR ${Number(liveTerminalState?.amount || 0).toFixed(2)} ${Number(liveTerminalState?.orderNo || 0)}C`.slice(0, 16);
      setSimLcdLine1(l1);
      setSimLcdLine2(l2);
      return;
    }

    const bellTiming = getTimedMessageRemainingSec(
      liveTerminalState?.bellReplyId,
      liveTerminalState?.bellReplyDurationSec ?? 8,
      simNowMs
    );
    const hasBellReply = Boolean(
      bellTiming.active &&
      liveTerminalState?.bellReplyId !== simTempClearedId &&
      (liveTerminalState?.bellReplyLine1 || liveTerminalState?.bellReplyLine2)
    );
    if (hasBellReply) {
      setSimLcdLine1((liveTerminalState?.bellReplyLine1 || '').slice(0, 16));
      setSimLcdLine2((liveTerminalState?.bellReplyLine2 || '').slice(0, 16));
      return;
    }

    const tempTiming = getTimedMessageRemainingSec(
      effectiveCfg.tempMsgId,
      effectiveCfg.tempDurationSec,
      simNowMs
    );
    const hasTemp = Boolean(
      tempTiming.active &&
      effectiveCfg.tempMsgId !== simTempClearedId &&
      (effectiveCfg.tempLine1 || effectiveCfg.tempLine2)
    );
    if (hasTemp) {
      setSimLcdLine1(effectiveCfg.tempLine1.slice(0, 16));
      setSimLcdLine2(effectiveCfg.tempLine2.slice(0, 16));
      return;
    }
    if (effectiveCfg.customLine1 || effectiveCfg.customLine2) {
      setSimLcdLine1(effectiveCfg.customLine1.slice(0, 16));
      setSimLcdLine2(effectiveCfg.customLine2.slice(0, 16));
    } else {
      setSimLcdLine1('WerkPay Terminal');
      setSimLcdLine2('B=Saldo/PasCheck');
    }
  }, [
    simState,
    simNowMs,
    simTransientMsg,
    liveTerminalState?.status,
    liveTerminalState?.amount,
    liveTerminalState?.orderNo,
    liveTerminalState?.username,
    liveTerminalState?.reason,
    effectiveCfg.customLine1,
    effectiveCfg.customLine2,
    effectiveCfg.tempMsgId,
    effectiveCfg.tempLine1,
    effectiveCfg.tempLine2,
    effectiveCfg.tempDurationSec,
    effectiveCfg.statusTexts,
    liveTerminalState?.bellReplyId,
    liveTerminalState?.bellReplyLine1,
    liveTerminalState?.bellReplyLine2,
    liveTerminalState?.bellReplyDurationSec,
    simTempClearedId,
  ]);

  const handleConnectUsb = async () => {
    const res = await terminalManager.connect();
    setIsConnected(terminalManager.getIsConnected());
    if (!res.success) {
      showToast(res.message, 'error');
    }
  };

  const handleDisconnectUsb = async () => {
    await terminalManager.disconnect();
    setIsConnected(false);
  };

  const handleCopyCode = () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(currentSketchCode);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = currentSketchCode;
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
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadIno = () => {
    const blob = new Blob([currentSketchCode], { type: 'text/plain;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = currentFilename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2000);
  };

  const isGithubFirestoreMode = secretsConnectionMode === 'github_firestore';
  const secretsInput = {
    terminalId: activeTerminalId || 'pin01',
    serverUrl: isGithubFirestoreMode ? '' : serverOriginUrl,
    deviceToken: isGithubFirestoreMode ? '' : pairedDeviceToken || 'KOPPEL_EERST_VIA_KNOP',
    wifiNetworks: wifiSlots,
    firestoreDocBase: isGithubFirestoreMode ? `${FIREBASE_REST_BASE}/hardware_terminals` : '',
    firebaseApiKey: isGithubFirestoreMode ? FIREBASE_WEB_API_KEY : '',
  };
  const secretsHeaderCode = buildTerminalSecretsHeader(secretsInput);
  const secretsJsonCode = buildTerminalSecretsJson(secretsInput);

  const handlePairTerminalToken = async (overrideSecret?: string) => {
    const tid = (activeTerminalId || 'pin01').trim();
    const hwType = selectedBoard === 'esp32_cyd' ? 'v2_esp32_cyd' : 'v1_picow';
    setPairingBusy(true);
    try {
      // In Direct Cloud (GitHub Pages / standaard) modus of op statische hosting direct in Firestore klaarzetten
      if (isGithubFirestoreMode || isStaticDeploymentHost()) {
        if (isStaticDeploymentHost() && !isGithubFirestoreMode) {
          setSecretsConnectionMode('github_firestore');
        }
        const cloudInit = await initHardwareTerminalInCloud(tid, hwType);
        if (cloudInit.ok) {
          setActiveTerminalId(cloudInit.terminalId);
          setShowServerAuthPrompt(false);
          showToast(`${cloudInit.message} Upload of stuur nu je secrets via USB.`, 'success');
        } else {
          showToast(cloudInit.message, 'error');
        }
        return;
      }

      const authRes = await ensureAdminServerSession({
        username: currentPosUser?.username,
        isAdmin: isPosAdmin,
        secret: overrideSecret,
        forceRefresh: Boolean(overrideSecret),
      });
      if (!authRes.ok) {
        if (authRes.notSupported) {
          setSecretsConnectionMode('github_firestore');
          const cloudInit = await initHardwareTerminalInCloud(tid, hwType);
          showToast(
            cloudInit.ok
              ? 'Geen losse server nodig — overgeschakeld naar Direct Cloud en terminal klaargezet!'
              : cloudInit.message,
            cloudInit.ok ? 'success' : 'error'
          );
          return;
        }
        if (authRes.requiresAuth) {
          setShowServerAuthPrompt(true);
          if (overrideSecret) {
            showToast(authRes.error || 'Ongeldige gegevens. Controleer je wachtwoord of pincode.', 'error');
          } else {
            showToast('Bevestig eenmalig je Joas-wachtwoord of schakel over naar Direct Cloud modus.', 'info');
          }
          return;
        }
        showToast(authRes.error || 'Kon geen beheerder-sessie starten.', 'error');
        return;
      }

      let resp = await authorizedServerFetch('/api/terminal/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ terminalId: tid, hwType }),
      });

      // Als de server tussentijds is herstart was het in-memory token verouderd: eenmalig verversen
      if (resp.status === 401) {
        setServerSessionToken('');
        const retryAuth = await ensureAdminServerSession({
          username: currentPosUser?.username,
          isAdmin: isPosAdmin,
          secret: overrideSecret,
          forceRefresh: true,
        });
        if (retryAuth.ok) {
          resp = await authorizedServerFetch('/api/terminal/pair', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ terminalId: tid, hwType }),
          });
        } else if (retryAuth.requiresAuth) {
          setShowServerAuthPrompt(true);
          showToast('Bevestig even je Joas-wachtwoord of Google-login om opnieuw te koppelen.', 'info');
          return;
        } else if (retryAuth.error) {
          showToast(retryAuth.error, 'error');
          return;
        }
      }

      const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        showToast(
          'Geen WerkPay-server bereikbaar op dit adres. Open WerkPay via de AI Studio server-URL (niet GitHub Pages).',
          'error'
        );
        return;
      }

      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.deviceToken) {
        if (resp.status === 401) {
          setShowServerAuthPrompt(true);
        }
        showToast(data?.error || 'Koppelen mislukt. Log eerst in als beheerder.', 'error');
        return;
      }

      setPairedDeviceToken(data.deviceToken);
      setShowServerAuthPrompt(false);
      setServerAuthSecret('');
      await saveHardwareTerminalConfig(tid, { hwType }).catch(() => {});
      showToast(`Device token voor "${tid}" aangemaakt en klaar in secrets.h!`, 'success');
    } catch {
      showToast('Kon geen device token aanmaken. Controleer de serververbinding.', 'error');
    } finally {
      setPairingBusy(false);
    }
  };

  const handleSubmitServerAuthAndPair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverAuthSecret.trim()) {
      showToast('Vul je wachtwoord, pincode of server admin-code in.', 'warning');
      return;
    }
    await handlePairTerminalToken(serverAuthSecret.trim());
  };

  const handleGoogleVerifyAndPair = async () => {
    setPairingBusy(true);
    try {
      const res = await connectGoogleCloudAuth();
      if (!res.success) {
        showToast(res.message, 'error');
        return;
      }
      await handlePairTerminalToken();
    } finally {
      setPairingBusy(false);
    }
  };

  const copyPlainText = (text: string) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = text;
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
    } catch {}
  };

  const downloadPlainFile = (content: string, filename: string, mime = 'text/plain;charset=utf-8') => {
    const blob = new Blob([content], { type: mime });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCopySecretsH = () => {
    copyPlainText(secretsHeaderCode);
    setSecretsCopied(true);
    setTimeout(() => setSecretsCopied(false), 2000);
  };

  const handleDownloadSecretsH = () => {
    downloadPlainFile(secretsHeaderCode, 'secrets.h');
    setSecretsDownloaded(true);
    setTimeout(() => setSecretsDownloaded(false), 2000);
  };

  const handleCopySecretsJson = () => {
    copyPlainText(secretsJsonCode);
    setSecretsJsonCopied(true);
    setTimeout(() => setSecretsJsonCopied(false), 2000);
  };

  const handleDownloadSecretsJson = () => {
    downloadPlainFile(secretsJsonCode, 'secrets.json', 'application/json;charset=utf-8');
    setSecretsJsonDownloaded(true);
    setTimeout(() => setSecretsJsonDownloaded(false), 2000);
  };

  const handlePushSecretsViaUsb = async () => {
    if (selectedBoard === 'arduino') {
      showToast('Kies eerst Pinapparaat v1 (Pico W) of v2 (ESP32) om instellingen via USB te sturen.', 'info');
      return;
    }
    setUsbConfigBusy(true);
    try {
      if (!terminalManager.getIsConnected()) {
        const res = await terminalManager.connect();
        setIsConnected(terminalManager.getIsConnected());
        if (!res.success) {
          showToast(res.message, 'error');
          return;
        }
      }
      const cleanWifi = wifiSlots
        .map((w) => ({ ssid: w.ssid.trim(), password: w.password }))
        .filter((w) => w.ssid.length > 0 && w.ssid !== 'JOUW_WIFI_NAAM');
      const payload = {
        terminalId: (activeTerminalId || 'pin01').trim(),
        serverUrl: isGithubFirestoreMode ? '' : serverOriginUrl.trim(),
        deviceToken: isGithubFirestoreMode ? '' : pairedDeviceToken.trim(),
        firestoreDocBase: isGithubFirestoreMode ? `${FIREBASE_REST_BASE}/hardware_terminals` : '',
        firebaseApiKey: isGithubFirestoreMode ? FIREBASE_WEB_API_KEY : '',
        ...(cleanWifi.length > 0 ? { wifiList: cleanWifi } : {}),
      };
      const ok = await terminalManager.sendLine(`SET_CONFIG:${JSON.stringify(payload)}`);
      if (!ok) {
        showToast('Kon instellingen niet via USB versturen. Controleer de COM-poort.', 'error');
        return;
      }
      showToast(
        `Instellingen (${payload.terminalId}) via USB verstuurd! Je pinapparaat slaat ze op en herstart.`,
        'success'
      );
    } finally {
      setUsbConfigBusy(false);
    }
  };

  const handleUf2FileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.uf2')) {
      showToast('Kies een geldig .uf2 bestand (geëxporteerd uit Arduino IDE).', 'error');
      return;
    }
    const picker = (window as any)?.showDirectoryPicker;
    if (typeof picker !== 'function') {
      showToast('Sleep dit .uf2 bestand handmatig naar de RPI-RP2 USB-schijf op je computer.', 'info');
      return;
    }
    setUf2FlashBusy(true);
    try {
      const dirHandle = await picker({ mode: 'readwrite' });
      const targetHandle = await dirHandle.getFileHandle(file.name, { create: true });
      const writable = await targetHandle.createWritable();
      await writable.write(file);
      await writable.close();
      showToast(`"${file.name}" naar USB-schijf geschreven! De Pico W herstart nu automatisch.`, 'success');
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        showToast('Kon niet naar de RPI-RP2 map schrijven. Sleep het .uf2 bestand handmatig naar RPI-RP2.', 'error');
      }
    } finally {
      setUf2FlashBusy(false);
    }
  };

  // Simulator actions
  const normalizeSimUid = (val: string) => val.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

  const restoreSimIdleScreen = () => {
    clearSimTimeout();
    setSimTransientMsg(null);
    setSimState('idle');
  };

  const showSimTransient = (line1: string, line2: string, durationMs = 2400) => {
    clearSimTimeout();
    const clean1 = String(line1 || '').slice(0, 16);
    const clean2 = String(line2 || '').slice(0, 16);
    setSimState('idle');
    setSimTransientMsg({ line1: clean1, line2: clean2, untilMs: Date.now() + durationMs });
    setSimLcdLine1(clean1);
    setSimLcdLine2(clean2);
    simTimeoutRef.current = window.setTimeout(() => {
      setSimTransientMsg(null);
    }, durationMs);
  };

  const handleSimTapCard = async () => {
    if (!effectiveCfg.nfcEnabled) {
      showSimTransient('NFC Uitgeschak.', 'Zet aan in web', 2000);
      return;
    }

    const cleanUid = normalizeSimUid(simUid) || simUid.trim();
    if (!cleanUid) {
      showSimTransient('Geen Pas UID!', 'Vul UID in rechts', 2000);
      return;
    }

    if (simState === 'check_card') {
      clearSimTimeout();
      setSimState('submitting');
      setSimLcdLine1('Pas checken...');
      setSimLcdLine2('Even geduld...');

      let match = bankAccounts.find((acc) => accountMatchesUid(acc, cleanUid));
      if (!match) {
        try {
          const dbAccs = await getAllBankAccountsFromFirestore();
          match = dbAccs.find((acc) => accountMatchesUid(acc, cleanUid));
        } catch {}
      }

      if (!match) {
        const loyaltyOnly =
          findLoyaltyCustomerByNfcUid(cleanUid) ||
          (await findLoyaltyCustomerByNfcUidAsync(cleanUid).catch(() => null));
        if (loyaltyOnly) {
          const line1 = `${loyaltyOnly.name} [${loyaltyOnly.tier}]`.slice(0, 16);
          const line2 = `EUR 0.00 ${loyaltyOnly.coins ?? 0}C`.slice(0, 16);
          showSimTransient(line1, line2, 4200);
          return;
        }
        showSimTransient(
          effectiveCfg.statusTexts.declined.line1 || 'Geweigerd!',
          (effectiveCfg.statusTexts.declined.line2 || 'Pas onbekend!').replace(/\{reden\}/g, 'Pas onbekend!'),
          2800
        );
        return;
      }

      const loyalty =
        findLoyaltyCustomerByNfcUid(cleanUid) ||
        findLoyaltyCustomerByPhoneOrName(match.account_holder) ||
        findLoyaltyCustomerByPhoneOrName(match.username);
      const coins = loyalty?.coins ?? 0;
      const tier = loyalty?.tier ?? (match.is_admin ? 'VIP' : 'Brons');
      const bal = match.is_admin ? 99999 : Number(match.balance || 0);
      const line1 = `${match.account_holder} [${tier}]`.slice(0, 16);
      const line2 = `EUR ${bal.toFixed(2)} ${coins}C`.slice(0, 16);
      showSimTransient(line1, line2, 4200);
      return;
    }

    // Cloud LINK mode (LinkCardModal, LoyaltyNfcModal, PicoCardLoginPanel login, SumUp Refund)
    if (activeTerminalId && liveTerminalState?.status === 'LINK') {
      clearSimTimeout();
      setSimTransientMsg(null);
      setSimState('submitting');
      setSimLcdLine1('Pas gelezen!');
      setSimLcdLine2('Verwerken...');
      try {
        await setHardwareTerminalState(
          {
            status: 'CARD_SCANNED',
            username: liveTerminalState.username || '',
            amount: 0,
            orderNo: 0,
            scannedUid: cleanUid,
            enteredPin: '',
            reason: liveTerminalState.reason || '',
            updatedAt: new Date().toISOString(),
          },
          activeTerminalId
        );
        showSimTransient('Pas gescand!', cleanUid, 2200);
      } catch {
        showSimTransient('Fout bij scan', 'Probeer opnieuw', 2000);
      }
      return;
    }

    clearSimTimeout();
    setSimTransientMsg(null);
    setSimState('card_scanned');
    setSimLcdLine1((effectiveCfg.statusTexts.payPin.line1 || '#OK *Wis  A=Stop').slice(0, 16));
    setSimLcdLine2((effectiveCfg.statusTexts.payPin.line2 || 'PIN: ').slice(0, 10));
    setSimPin('');
  };

  const submitSimPin = () => {
    if (simPin.length < 4) {
      showSimTransient('Pincode te kort', 'Min. 4 cijfers', 1600);
      return;
    }
    const cleanUid = normalizeSimUid(simUid) || simUid.trim();
    const entered = simPin;
    clearSimTimeout();
    setSimTransientMsg(null);
    setSimState('submitting');
    setSimLcdLine1('Controleren...');
    setSimLcdLine2('Even geduld...');

    simTimeoutRef.current = window.setTimeout(async () => {
      if (onSimulateCardScan) {
        setSimPin('');
        setSimState('idle');
        await Promise.resolve(onSimulateCardScan(cleanUid, entered));
        return;
      }

      if (activeTerminalId && liveTerminalState?.status === 'PAY') {
        try {
          await setHardwareTerminalState(
            {
              status: 'SUBMITTED',
              username: liveTerminalState.username || '',
              amount: Number(liveTerminalState.amount || 0),
              orderNo: Number(liveTerminalState.orderNo || 0),
              scannedUid: cleanUid,
              enteredPin: entered,
              reason: liveTerminalState.reason || '',
              updatedAt: new Date().toISOString(),
            },
            activeTerminalId
          );
          setSimLastReceipt(`Bon #SIM-${String(liveTerminalState.orderNo || Date.now()).slice(-4)}`);
          setSimPin('');
          setSimState('idle');
        } catch {
          setSimPin('');
          showSimTransient('Cloud Fout', 'Probeer opnieuw', 2200);
        }
        return;
      }

      setSimLastReceipt(`Bon #SIM-${String(Date.now()).slice(-4)}`);
      setSimPin('');
      const app1 = (effectiveCfg.statusTexts.approved.line1 || 'Betaald! Bedankt').replace(/\{bedrag\}/g, '0.00');
      const app2 = (effectiveCfg.statusTexts.approved.line2 || 'Betaling OK').replace(/\{bedrag\}/g, '0.00');
      showSimTransient(app1, app2, 2500);
    }, 550);
  };

  const executeSimCustomKeyAction = (action: HardwareTerminalKeyAction) => {
    if (action === 'none') return;
    if (action === 'cancel') {
      const isCloudActive =
        Boolean(activeTerminalId) &&
        (liveTerminalState?.status === 'PAY' || liveTerminalState?.status === 'LINK');
      if (isCloudActive && activeTerminalId) {
        setHardwareTerminalIdle(activeTerminalId).catch(() => {});
      }
      if (simState !== 'idle' || isCloudActive) {
        setSimPin('');
        showSimTransient('Geannuleerd!', 'Terug naar start', 1200);
      }
      return;
    }
    if (action === 'clear') {
      if (simState === 'card_scanned') {
        setSimPin((prev) => prev.slice(0, -1));
      } else if (simState === 'idle') {
        if (liveTerminalState?.bellReplyId && liveTerminalState.bellReplyId !== simTempClearedId) {
          setSimTempClearedId(liveTerminalState.bellReplyId);
        } else if (effectiveCfg.tempMsgId && effectiveCfg.tempMsgId !== simTempClearedId) {
          setSimTempClearedId(effectiveCfg.tempMsgId);
        }
        restoreSimIdleScreen();
      }
      return;
    }
    if (action === 'confirm') {
      if (simState === 'card_scanned') {
        submitSimPin();
      }
      return;
    }
    if (action === 'balance_check') {
      clearSimTimeout();
      setSimTransientMsg(null);
      setSimState('check_card');
      setSimLcdLine1((effectiveCfg.statusTexts.check.line1 || 'Scan pas: Saldo').slice(0, 16));
      setSimLcdLine2((effectiveCfg.statusTexts.check.line2 || 'Houd pas  A=Stop').slice(0, 16));
      return;
    }
    if (action === 'receipt') {
      showSimTransient(
        simLastReceipt ? 'Laatste Bon:' : 'Geen recente bon',
        simLastReceipt || 'Nog niet betaald',
        2400
      );
      return;
    }
    if (action === 'wifi_info') {
      showSimTransient(
        `ID: ${activeTerminalId || 'SIM'}`,
        liveTerminalState?.picoIp || 'Browser Sim v4.0',
        3200
      );
      return;
    }
    if (action === 'backlight') {
      setSimBacklight((prev) => !prev);
      return;
    }
    if (action === 'beep') {
      if (!isBellStaffAvailable) {
        guardedPlaySpeech(
          'Er is momenteel geen medewerker beschikbaar.',
          0,
          activeTerminalId || 'pinapparaat',
          { fromBroadcast: true }
        );
        showToast('Geen medewerker beschikbaar voor de balie bel.', 'warning');
        if (activeTerminalId) {
          replyToHardwareTerminalBell(activeTerminalId, 'Geen medewerker', 'beschikbaar!', 8).catch(() => {});
        }
        if (simState === 'idle') {
          showSimTransient('Geen medewerker', 'beschikbaar!', 4000);
        }
        return;
      }
      if (activeTerminalId) {
        triggerHardwareTerminalBell(activeTerminalId).catch(() => {});
      }
      if (simState === 'idle') {
        showSimTransient('Balie Bel!', 'Hulp onderweg...', 2200);
      } else {
        showToast('Balie Bel signaal verstuurd naar kassa!', 'info');
      }
      return;
    }
    if (action === 'custom_msg') {
      showSimTransient(
        effectiveCfg.customLine1 || 'Welkom bij',
        effectiveCfg.customLine2 || 'WerkPay POS!',
        3000
      );
      return;
    }
  };

  const handleSimKeyPress = (char: string) => {
    if (!effectiveCfg.keypadEnabled) {
      showSimTransient('Keypad Geblok.', 'Zet aan in web', 1800);
      return;
    }

    if (simState === 'idle' || simState === 'approved' || simState === 'declined') {
      if (char === 'A') return executeSimCustomKeyAction(effectiveCfg.keyActionA);
      if (char === 'B') return executeSimCustomKeyAction(effectiveCfg.keyActionB);
      if (char === 'C') return executeSimCustomKeyAction(effectiveCfg.keyActionC);
      if (char === 'D') return executeSimCustomKeyAction(effectiveCfg.keyActionD);
      if (char === '*') return executeSimCustomKeyAction(effectiveCfg.keyActionStar);
      if (char === '#') return executeSimCustomKeyAction(effectiveCfg.keyActionHash);
      return;
    }

    if (simState === 'check_card') {
      if (char === 'A' || char === 'B' || char === 'C' || char === 'D') {
        return executeSimCustomKeyAction(effectiveCfg.statusKeyActions.scan[char]);
      }
      return;
    }

    if (simState === 'card_scanned') {
      if (char === 'A' || char === 'B' || char === 'C' || char === 'D') {
        return executeSimCustomKeyAction(effectiveCfg.statusKeyActions.pin[char]);
      }
      if (char === '*') {
        setSimPin(prev => prev.slice(0, -1));
        return;
      }
      if (char === '#') {
        submitSimPin();
        return;
      }
      if (/^[0-9]$/.test(char) && simPin.length < 6) {
        setSimPin(prev => prev + char);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5">
      <div className="bg-slate-900 border border-slate-800 w-full max-w-4xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <Cpu className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white flex items-center gap-2">
                <span>DIY Pinapparaat (Hardware Terminal)</span>
                <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold border ${
                  isConnected 
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' 
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}>
                  {isConnected ? '● USB Verbonden' : '○ Standby / Niet Verbonden'}
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Ondersteunt v1 Raspberry Pi Pico W (16×2 LCD), v2 ESP32-2432S024 CYD (2.4" TFT + OTA) &amp; Arduino Uno/Nano.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Board Selection Bar */}
        <div className="px-5 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-300">Board:</span>
              <div className="inline-flex flex-wrap p-1 bg-slate-950 rounded-xl border border-slate-800 gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedBoard('pico_w')}
                  className={`px-3 py-1 rounded-lg text-xs font-black transition flex items-center gap-1.5 ${
                    selectedBoard === 'pico_w'
                      ? 'bg-cyan-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span>v1 Pico W (16×2)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBoard('esp32_cyd')}
                  className={`px-3 py-1 rounded-lg text-xs font-black transition flex items-center gap-1.5 ${
                    selectedBoard === 'esp32_cyd'
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span>v2 ESP32-2432S024 (CYD)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBoard('arduino')}
                  className={`px-3 py-1 rounded-lg text-xs font-black transition ${
                    selectedBoard === 'arduino'
                      ? 'bg-cyan-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Arduino Uno / Nano
                </button>
              </div>
            </div>

            {selectedBoard === 'pico_w' && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-300">NFC Type:</span>
                <div className="inline-flex p-1 bg-slate-950 rounded-xl border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setNfcMode('i2c')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 ${
                      nfcMode === 'i2c'
                        ? 'bg-purple-500 text-white shadow font-black'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <span>I2C Bus (SDA/SCL)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNfcMode('spi')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 ${
                      nfcMode === 'spi'
                        ? 'bg-purple-500 text-white shadow font-black'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <span>SPI Bus</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="text-xs text-cyan-400 font-medium hidden lg:block">
            {selectedBoard === 'esp32_cyd'
              ? '⚡ 3.3V ESP32 · 2.4" TFT + PN532 I2C + OTA'
              : selectedBoard === 'pico_w'
              ? `⚡ 3.3V Logic · RP2040 Chip · NFC via ${nfcMode.toUpperCase()} + OTA`
              : '⚡ 5V Logic · ATmega328P · 16 MHz'}
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="px-5 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center gap-2 text-xs font-bold overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('code')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl transition whitespace-nowrap ${
              activeTab === 'code' ? 'bg-cyan-500 text-slate-950 font-black shadow' : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>
              {selectedBoard === 'esp32_cyd'
                ? 'v2 CYD .INO + Flash-Once'
                : selectedBoard === 'pico_w'
                ? 'v1 Pico W .INO + Flash-Once'
                : 'Arduino .INO Code'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('wiring')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl transition whitespace-nowrap ${
              activeTab === 'wiring' ? 'bg-cyan-500 text-slate-950 font-black shadow' : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Aansluitschema</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('guide')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl transition whitespace-nowrap ${
              activeTab === 'guide' ? 'bg-cyan-500 text-slate-950 font-black shadow' : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Arduino IDE v2 Handleiding</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('connect')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl transition whitespace-nowrap ${
              activeTab === 'connect' ? 'bg-cyan-500 text-slate-950 font-black shadow' : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            <Usb className="w-3.5 h-3.5" />
            <span>USB Koppeling &amp; Serial Monitor</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('customize')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl transition whitespace-nowrap ${
              activeTab === 'customize' ? 'bg-purple-500 text-white font-black shadow' : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Scherm &amp; Knoppen</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('simulator')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl transition whitespace-nowrap ${
              activeTab === 'simulator' ? 'bg-cyan-500 text-slate-950 font-black shadow' : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Browser Simulator</span>
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeTab === 'customize' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <TerminalSelector
                  hideCustomizeButton
                  value={activeTerminalId}
                  onChange={setActiveTerminalId}
                />
              </div>
              <TerminalCustomizationPanel
                terminalId={activeTerminalId}
                liveState={liveTerminalState}
              />
            </div>
          )}
          
          {/* TAB: WIRING */}
          {activeTab === 'wiring' && (
            <div className="space-y-4">
              {selectedBoard === 'esp32_cyd' ? (
                <>
                  <div className="p-4 rounded-2xl bg-emerald-950/30 border border-emerald-500/40 flex items-start gap-3 text-xs">
                    <ShieldAlert className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 text-slate-300">
                      <strong className="text-emerald-300 block font-bold">
                        Pinapparaat v2 — ESP32-2432S024 (CYD 2.4&quot;) JST-connectoren
                      </strong>
                      <p>
                        Je CYD-bord heeft rondom de printplaat meerdere JST-connectoren naast het scherm en de USB-C poort. De 4-pins I2C connector (<strong>P3</strong> of <strong>CN1</strong>) levert direct 3.3V, GND, SDA en SCL voor zowel de PN532 NFC-lezer als het 4×4 membraan-keypad (via PCF8574 I2C-expander op adres <code>0x20</code>).
                      </p>
                    </div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
                    <h3 className="font-black text-sm text-emerald-300">Aansluittabel: ESP32-2432S024 (CYD 2.4&quot;)</h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400">
                            <th className="py-2 px-3 font-bold">Module / Poort</th>
                            <th className="py-2 px-3 font-bold">Pin op Module</th>
                            <th className="py-2 px-3 font-bold">CYD Connector / GPIO</th>
                            <th className="py-2 px-3 font-bold">Opmerking</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-850 text-slate-300 font-mono text-[11px]">
                          <tr>
                            <td className="py-2 px-3 text-purple-300 font-sans font-bold">PN532 NFC (I2C 0x24)</td>
                            <td className="py-2 px-3">VCC, GND, SDA, SCL</td>
                            <td className="py-2 px-3 text-emerald-400">P3 / CN1 · 3.3V, GND, IO21, IO22</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Zet schakelaar op PN532 op I2C (Switch 1=ON, Switch 2=OFF)</td>
                          </tr>
                          <tr>
                            <td className="py-2 px-3 text-amber-300 font-sans font-bold">4×4 Membraan Keypad</td>
                            <td className="py-2 px-3">PCF8574 I2C (0x20)</td>
                            <td className="py-2 px-3 text-emerald-400">Zelfde I2C-bus (IO21/IO22)</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Deelt dezelfde 4 draden met de PN532! (Standaard V2_KEYPAD_MODE 1)</td>
                          </tr>
                          <tr>
                            <td className="py-2 px-3 text-rose-300 font-sans font-bold">Mini Speaker / Buzzer</td>
                            <td className="py-2 px-3">+ / - (2-pins naast USB-C)</td>
                            <td className="py-2 px-3 text-rose-300">P4 · IO26 &amp; GND</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Direct plug &amp; play piepjes / fouttoon</td>
                          </tr>
                          <tr>
                            <td className="py-2 px-3 text-cyan-300 font-sans font-bold">2.4&quot; ILI9341 TFT + Backlight</td>
                            <td className="py-2 px-3">Ingebouwd op CYD</td>
                            <td className="py-2 px-3 text-cyan-300">BL = IO27</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Kleurthema en teksten komen uit de database</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : selectedBoard === 'pico_w' ? (
                <>
                  {/* Warning banner */}
                  <div className="p-4 rounded-2xl bg-amber-950/30 border border-amber-500/40 flex items-start gap-3 text-xs">
                    <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 text-slate-300">
                      <strong className="text-amber-300 block font-bold">
                        Scherp opgemerkt: Spanning (3.3V) &amp; I2C Pull-ups op Raspberry Pi Pico W!
                      </strong>
                      <p>
                        De Raspberry Pi Pico W werkt op <strong>3.3V logica</strong>! Sluit <strong>nooit</strong> 5V aan op de GPIO pinnen (GP0 t/m GP28).
                      </p>
                      <div className="mt-2 space-y-1.5 text-slate-400">
                        <p>
                          • <strong>RC522 RFID lezer:</strong> Sluit altijd aan op <strong>Pin 36 (3V3_OUT)</strong>. Zowel de Pico W als de RC522 zijn native 3.3V, dus dat sluit direct en veilig op elkaar aan.
                        </p>
                        <p>
                          • <strong>I2C LCD Scherm (Veiligste optie):</strong> Sluit VCC van het LCD aan op <strong>Pin 36 (3V3_OUT)</strong>! Vrijwel alle PCF8574 backpacks werken op 3.3V. Draai even met een kleine schroevendraaier aan de <em>blauwe contrast-potmeter</em> achterop het LCD om de letters scherp te stellen. De pull-up weerstandjes trekken dan veilig naar 3.3V!
                        </p>
                        <p>
                          • <strong>LCD op 5V (Pin 40 / VBUS)?</strong> Als je het LCD per se op 5V wilt voor een fellere achtergrond, trekken de ingebouwde pull-up weerstandjes op het I2C-rugzakje de lijnen naar 5V. Gebruik in dat geval een <em>bi-directionele I2C logic level shifter</em> (3.3V &lt;-&gt; 5V) tussen de Pico en het display, of desoldeer de twee pull-up weerstandjes van het I2C-bordje.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Breadboard Setup Tip */}
                  <div className="p-4 rounded-2xl bg-cyan-950/20 border border-cyan-500/30 text-xs text-slate-300 space-y-2">
                    <h4 className="font-black text-cyan-300 flex items-center gap-2">
                      <Sparkles className="w-4 h-4" />
                      Plaatsing op het breadboard (sketchboard)
                    </h4>
                    <p>
                      Druk de Raspberry Pi Pico W over de <strong>centrale middengleuf</strong> van je breadboard, met de Micro-USB poort naar boven gericht. Zo heb je aan weerszijden van de Pico (links pinnen 1-20, rechts pinnen 21-40) voldoende gaatjes voor je jumper wires!
                    </p>
                  </div>

                  {/* Pinout Table */}
                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-black text-sm text-cyan-300">
                        Aansluittabel: Raspberry Pi Pico W (2022) op Breadboard
                      </h3>
                      <span className="text-[11px] text-slate-400 font-mono">Microcontroller: RP2040</span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400 font-bold">
                            <th className="py-2.5 px-3">Module</th>
                            <th className="py-2.5 px-3">Pin op Module</th>
                            <th className="py-2.5 px-3">Fysieke Pico Pin #</th>
                            <th className="py-2.5 px-3">Pico GPIO Naam</th>
                            <th className="py-2.5 px-3">Instructie / Opmerking</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-850 text-slate-300 font-mono text-[11px]">
                          {/* LCD */}
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3 text-cyan-400 font-sans font-bold" rowSpan={4}>
                              I2C LCD Display<br />
                              <span className="text-[10px] text-slate-400 font-normal">(1602 of 2004)</span>
                            </td>
                            <td className="py-2 px-3">VCC</td>
                            <td className="py-2 px-3 text-emerald-400 font-bold">Pin 36 (of Pin 40)</td>
                            <td className="py-2 px-3 text-emerald-400 font-bold">3V3_OUT (Aanbevolen)</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">
                              Op 3.3V zijn de I2C pull-ups 100% veilig! Draai potmeter achterop voor contrast. (Alleen 5V Pin 40 gebruiken met level shifter).
                            </td>
                          </tr>
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3">GND</td>
                            <td className="py-2 px-3 text-slate-400">Pin 38 of Pin 8</td>
                            <td className="py-2 px-3 text-slate-400">GND</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Massa</td>
                          </tr>
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3">SDA</td>
                            <td className="py-2 px-3 text-emerald-400 font-bold">Pin 6</td>
                            <td className="py-2 px-3 text-emerald-400 font-bold">GP4 (I2C0 SDA)</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Data signaal (I2C)</td>
                          </tr>
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3">SCL</td>
                            <td className="py-2 px-3 text-emerald-400 font-bold">Pin 7</td>
                            <td className="py-2 px-3 text-emerald-400 font-bold">GP5 (I2C0 SCL)</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Klok signaal (I2C)</td>
                          </tr>

                          {/* RFID NFC Lezer */}
                          {nfcMode === 'i2c' ? (
                            <>
                              <tr>
                                <td className="py-2 px-3 text-purple-400 font-sans font-bold" rowSpan={4}>
                                  I2C NFC/RFID Lezer<br />
                                  <span className="text-[10px] text-slate-400 font-normal">(PN532 of RC522 I2C)</span>
                                </td>
                                <td className="py-2 px-3 text-rose-400 font-bold">VCC (3.3V)</td>
                                <td className="py-2 px-3 text-rose-400 font-bold">Pin 36</td>
                                <td className="py-2 px-3 text-rose-400 font-bold">3V3_OUT</td>
                                <td className="py-2 px-3 text-slate-400 font-sans">3.3V voeding (zelfde als LCD)</td>
                              </tr>
                              <tr>
                                <td className="py-2 px-3">GND</td>
                                <td className="py-2 px-3 text-slate-400">Pin 38 of Pin 23</td>
                                <td className="py-2 px-3 text-slate-400">GND</td>
                                <td className="py-2 px-3 text-slate-400 font-sans">Massa</td>
                              </tr>
                              <tr>
                                <td className="py-2 px-3 text-emerald-400 font-bold">SDA</td>
                                <td className="py-2 px-3 text-emerald-400 font-bold">Pin 6</td>
                                <td className="py-2 px-3 text-emerald-400 font-bold">GP4 (I2C0 SDA)</td>
                                <td className="py-2 px-3 text-slate-400 font-sans">Gedeelde I2C Data (samen met LCD op Pin 6!)</td>
                              </tr>
                              <tr>
                                <td className="py-2 px-3 text-emerald-400 font-bold">SCL</td>
                                <td className="py-2 px-3 text-emerald-400 font-bold">Pin 7</td>
                                <td className="py-2 px-3 text-emerald-400 font-bold">GP5 (I2C0 SCL)</td>
                                <td className="py-2 px-3 text-slate-400 font-sans">Gedeelde I2C Klok (samen met LCD op Pin 7!)</td>
                              </tr>
                            </>
                          ) : (
                            <>
                              <tr>
                                <td className="py-2 px-3 text-purple-400 font-sans font-bold" rowSpan={7}>
                                  RC522 RFID Lezer<br />
                                  <span className="text-[10px] text-slate-400 font-normal">(13.56 MHz SPI NFC)</span>
                                </td>
                                <td className="py-2 px-3 text-rose-400 font-bold">3.3V (VCC)</td>
                                <td className="py-2 px-3 text-rose-400 font-bold">Pin 36</td>
                                <td className="py-2 px-3 text-rose-400 font-bold">3V3_OUT</td>
                                <td className="py-2 px-3 text-rose-400 font-sans font-bold">LET OP: ALLEEN 3.3V! Nooit op 5V!</td>
                              </tr>
                              <tr>
                                <td className="py-2 px-3">RST</td>
                                <td className="py-2 px-3 text-purple-300">Pin 26</td>
                                <td className="py-2 px-3 text-purple-300">GP20</td>
                                <td className="py-2 px-3 text-slate-400 font-sans">Reset pin van RFID chip</td>
                              </tr>
                              <tr>
                                <td className="py-2 px-3">GND</td>
                                <td className="py-2 px-3 text-slate-400">Pin 23 of Pin 18</td>
                                <td className="py-2 px-3 text-slate-400">GND</td>
                                <td className="py-2 px-3 text-slate-400 font-sans">Massa</td>
                              </tr>
                              <tr>
                                <td className="py-2 px-3">MISO</td>
                                <td className="py-2 px-3 text-purple-300">Pin 21</td>
                                <td className="py-2 px-3 text-purple-300">GP16 (SPI0 RX)</td>
                                <td className="py-2 px-3 text-slate-400 font-sans">SPI Data van RFID naar Pico</td>
                              </tr>
                              <tr>
                                <td className="py-2 px-3">MOSI</td>
                                <td className="py-2 px-3 text-purple-300">Pin 25</td>
                                <td className="py-2 px-3 text-purple-300">GP19 (SPI0 TX)</td>
                                <td className="py-2 px-3 text-slate-400 font-sans">SPI Data van Pico naar RFID</td>
                              </tr>
                              <tr>
                                <td className="py-2 px-3">SCK</td>
                                <td className="py-2 px-3 text-purple-300">Pin 24</td>
                                <td className="py-2 px-3 text-purple-300">GP18 (SPI0 SCK)</td>
                                <td className="py-2 px-3 text-slate-400 font-sans">SPI Klok signaal</td>
                              </tr>
                              <tr>
                                <td className="py-2 px-3">SDA (SS / CS)</td>
                                <td className="py-2 px-3 text-purple-300">Pin 22</td>
                                <td className="py-2 px-3 text-purple-300">GP17 (SPI0 CSn)</td>
                                <td className="py-2 px-3 text-slate-400 font-sans">Chip Select</td>
                              </tr>
                            </>
                          )}

                          {/* 4x4 Keypad */}
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3 text-amber-400 font-sans font-bold" rowSpan={8}>
                              4x4 Matrix Keypad<br />
                              <span className="text-[10px] text-slate-400 font-normal">(Ghost-vrije pinout)</span>
                            </td>
                            <td className="py-2 px-3">Rij 1 (R1)</td>
                            <td className="py-2 px-3 text-amber-300">Pin 17</td>
                            <td className="py-2 px-3 text-amber-300">GP13</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Rij 1 (toetsen 1, 2, 3, A)</td>
                          </tr>
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3">Rij 2 (R2)</td>
                            <td className="py-2 px-3 text-amber-300">Pin 16</td>
                            <td className="py-2 px-3 text-amber-300">GP12</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Rij 2 (toetsen 4, 5, 6, B)</td>
                          </tr>
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3">Rij 3 (R3)</td>
                            <td className="py-2 px-3 text-amber-300">Pin 15</td>
                            <td className="py-2 px-3 text-amber-300">GP11</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Rij 3 (toetsen 7, 8, 9, C)</td>
                          </tr>
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3">Rij 4 (R4)</td>
                            <td className="py-2 px-3 text-amber-300">Pin 14</td>
                            <td className="py-2 px-3 text-amber-300">GP10</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Rij 4 (toetsen *, 0, #, D)</td>
                          </tr>
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3">Kolom 1 (C1)</td>
                            <td className="py-2 px-3 text-amber-300">Pin 12</td>
                            <td className="py-2 px-3 text-amber-300">GP9</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Kolom 1 (toetsen 1, 4, 7, *)</td>
                          </tr>
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3">Kolom 2 (C2)</td>
                            <td className="py-2 px-3 text-amber-300">Pin 11</td>
                            <td className="py-2 px-3 text-amber-300">GP8</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Kolom 2 (toetsen 2, 5, 8, 0)</td>
                          </tr>
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3">Kolom 3 (C3)</td>
                            <td className="py-2 px-3 text-amber-300">Pin 10</td>
                            <td className="py-2 px-3 text-amber-300">GP7</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Kolom 3 (toetsen 3, 6, 9, #)</td>
                          </tr>
                          <tr className="bg-slate-900/40">
                            <td className="py-2 px-3">Kolom 4 (C4)</td>
                            <td className="py-2 px-3 text-amber-300">Pin 9</td>
                            <td className="py-2 px-3 text-amber-300">GP6</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Kolom 4 (toetsen A, B, C, D)</td>
                          </tr>

                          {/* Buzzer */}
                          <tr>
                            <td className="py-2 px-3 text-rose-400 font-sans font-bold" rowSpan={2}>
                              Zoemer / Buzzer<br />
                              <span className="text-[10px] text-slate-400 font-normal">(Optioneel)</span>
                            </td>
                            <td className="py-2 px-3">+ (Positief)</td>
                            <td className="py-2 px-3 text-rose-300">Pin 19</td>
                            <td className="py-2 px-3 text-rose-300">GP14</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Audio piepjes</td>
                          </tr>
                          <tr>
                            <td className="py-2 px-3">- (Negatief)</td>
                            <td className="py-2 px-3 text-slate-400">Pin 18 of Pin 13</td>
                            <td className="py-2 px-3 text-slate-400">GND</td>
                            <td className="py-2 px-3 text-slate-400 font-sans">Massa</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : (
                /* Arduino Uno / Nano wiring */
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h3 className="font-black text-sm text-cyan-300">Aansluittabel voor Arduino Uno / Nano</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-2 px-3 font-bold">Component</th>
                          <th className="py-2 px-3 font-bold">Pin op Component</th>
                          <th className="py-2 px-3 font-bold">Arduino Pin</th>
                          <th className="py-2 px-3 font-bold">Opmerking</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-850 text-slate-300 font-mono text-[11px]">
                        <tr>
                          <td className="py-2 px-3 text-white font-sans font-bold">5V I2C LCD (1602/2004)</td>
                          <td className="py-2 px-3">VCC &amp; GND</td>
                          <td className="py-2 px-3 text-amber-400">5V &amp; GND</td>
                          <td className="py-2 px-3 text-slate-400 font-sans">Voeding display</td>
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-white font-sans font-bold">5V I2C LCD (1602/2004)</td>
                          <td className="py-2 px-3">SDA &amp; SCL</td>
                          <td className="py-2 px-3 text-cyan-400">A4 (SDA) &amp; A5 (SCL)</td>
                          <td className="py-2 px-3 text-slate-400 font-sans">I2C bus (adres 0x27 of 0x3F)</td>
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-white font-sans font-bold">RFID-RC522 (NFC/RFID)</td>
                          <td className="py-2 px-3">3.3V &amp; GND</td>
                          <td className="py-2 px-3 text-rose-400">3.3V (NIET 5V!) &amp; GND</td>
                          <td className="py-2 px-3 text-slate-400 font-sans">RC522 vereist 3.3V spanning</td>
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-white font-sans font-bold">RFID-RC522 (NFC/RFID)</td>
                          <td className="py-2 px-3">RST, SDA (SS)</td>
                          <td className="py-2 px-3 text-cyan-400">D9 (RST) &amp; D10 (SS)</td>
                          <td className="py-2 px-3 text-slate-400 font-sans">Reset &amp; Chip Select</td>
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-white font-sans font-bold">RFID-RC522 (NFC/RFID)</td>
                          <td className="py-2 px-3">MOSI, MISO, SCK</td>
                          <td className="py-2 px-3 text-cyan-400">D11, D12, D13</td>
                          <td className="py-2 px-3 text-slate-400 font-sans">Hardware SPI pinnen</td>
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-white font-sans font-bold">4x4 Matrix Keypad</td>
                          <td className="py-2 px-3">Rij 1, 2, 3, 4 (R1-R4)</td>
                          <td className="py-2 px-3 text-cyan-400">D2, D3, D4, D5</td>
                          <td className="py-2 px-3 text-slate-400 font-sans">Digitale rijen</td>
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-white font-sans font-bold">4x4 Matrix Keypad</td>
                          <td className="py-2 px-3">Kol 1, 2, 3, 4 (C1-C4)</td>
                          <td className="py-2 px-3 text-cyan-400">D6, D7, D8, A0</td>
                          <td className="py-2 px-3 text-slate-400 font-sans">Digitale kolommen</td>
                        </tr>
                        <tr>
                          <td className="py-2 px-3 text-white font-sans font-bold">Zoemer / Buzzer</td>
                          <td className="py-2 px-3">+ en -</td>
                          <td className="py-2 px-3 text-cyan-400">A1 &amp; GND</td>
                          <td className="py-2 px-3 text-slate-400 font-sans">Audio feedback bij pas &amp; toetsen</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: GUIDE (ARDUINO IDE V2) */}
          {activeTab === 'guide' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-cyan-950/30 border border-cyan-500/30 space-y-2">
                <h3 className="font-extrabold text-sm text-cyan-200 flex items-center gap-2">
                  <Cpu className="w-4 h-4" />
                  <span>
                    {selectedBoard === 'esp32_cyd'
                      ? 'Eenmalig Flashen: ESP32-2432S024 (CYD 2.4") met Arduino IDE v2'
                      : 'Eenmalig Flashen: Raspberry Pi Pico W met Arduino IDE v2'}
                  </span>
                </h3>
                <p className="text-xs text-slate-300">
                  Je hoeft het bordje maar <strong>1 keer via USB</strong> te flashen. Alle instellingen, Wi-Fi/hotspot-lijsten en nieuwe functies (via draadloze OTA) komen voortaan automatisch uit WerkPay!
                </p>
              </div>

              {selectedBoard === 'esp32_cyd' ? (
                <div className="space-y-3 text-xs">
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="font-bold text-emerald-400">1. ESP32 Board Package installeren</div>
                    <p className="text-slate-300">
                      Voeg in <strong>Bestand &gt; Voorkeuren</strong> toe: <code className="text-cyan-300">https://espressif.github.io/arduino-esp32/package_esp32_index.json</code> en installeer <strong>esp32 by Espressif Systems</strong> in Boards Manager. Kies board <strong>ESP32 Dev Module</strong> met <em>Partition Scheme: Minimal SPIFFS / Default 4MB with spiffs</em> (nodig voor OTA!).
                    </p>
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="font-bold text-emerald-400">2. Libraries installeren</div>
                    <ul className="list-disc list-inside space-y-1 text-slate-300 font-mono text-[11px]">
                      <li><strong>TFT_eSPI</strong> (Bodmer) — stel voor CYD 2.4&quot; driver <code>ILI9341_2_DRIVER</code> of <code>ILI9341_DRIVER</code> in via <code>User_Setup.h</code> (BL op GPIO 27, 240×320).</li>
                      <li><strong>ArduinoJson</strong> (Benoit Blanchon v7+)</li>
                    </ul>
                  </div>
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="font-bold text-emerald-400">3. secrets.h toevoegen &amp; 1× uploaden</div>
                    <p className="text-slate-300">
                      Genereer in het tabblad <strong>Code</strong> een device token, vul eventueel je hotspots in en plak <code>secrets.h</code> als tweede tabblad in Arduino IDE v2. Klik daarna op <strong>Uploaden</strong>. Nieuwe functies publiceer je voortaan in <em>Manager &gt; Beveiliging &amp; OTA</em>!
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="flex items-center gap-2 text-cyan-400 font-bold">
                      <span className="w-5 h-5 rounded-full bg-cyan-500/20 flex items-center justify-center text-xs">1</span>
                      <span>Board URL toevoegen in Arduino IDE v2</span>
                    </div>
                    <p className="text-slate-300">
                      Open <strong>Bestand &gt; Voorkeuren</strong> en voeg toe aan <em>Additional boards manager URLs</em>:
                    </p>
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 font-mono text-[11px] text-cyan-300 break-all select-all">
                      https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="flex items-center gap-2 text-cyan-400 font-bold">
                      <span className="w-5 h-5 rounded-full bg-cyan-500/20 flex items-center justify-center text-xs">2</span>
                      <span>Libraries &amp; Flash Size (2MB / LittleFS + OTA)</span>
                    </div>
                    <p className="text-slate-300">
                      Installeer <strong>LiquidCrystal I2C</strong> en <strong>ArduinoJson</strong>. Kies <em>Tools &gt; Board &gt; Raspberry Pi Pico W</em> en <em>Tools &gt; Flash Size: 2MB (Sketch: 1MB, FS: 64KB, OTA enabled)</em> zodat zowel <code>/secrets.json</code> als draadloze OTA updates werken!
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="flex items-center gap-2 text-cyan-400 font-bold">
                      <span className="w-5 h-5 rounded-full bg-cyan-500/20 flex items-center justify-center text-xs">3</span>
                      <span>Backup Captive Portal (WerkPay-Setup)</span>
                    </div>
                    <p className="text-slate-300">
                      Geen bekend Wi-Fi of hotspot in de buurt? De terminal start automatisch een Wi-Fi netwerk genaamd <strong>WerkPay-Setup</strong> (open <code>192.168.4.1</code> op je telefoon). Je kunt dit instelportaal ook geforceerd openen door toets <strong>#</strong> ingedrukt te houden tijdens het opstarten.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: CODE */}
          {activeTab === 'code' && (
            <div className="space-y-3">
              {selectedBoard !== 'arduino' && (
                <div className="p-4 rounded-2xl bg-cyan-950/30 border border-cyan-500/35 text-xs text-slate-200 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="font-black text-cyan-300 flex items-center gap-1.5">
                      <Key className="w-4 h-4 shrink-0" />
                      <span>Flash-Once Pairing &amp; 4-Slot Wi-Fi / Hotspot Secrets (GitHub-Safe)</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePairTerminalToken()}
                        disabled={pairingBusy}
                        className="flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-black bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 transition shadow"
                      >
                        <RefreshCw className={`w-3 h-3 ${pairingBusy ? 'animate-spin' : ''}`} />
                        <span>
                          {isGithubFirestoreMode
                            ? 'Koppel & Reset in Cloud'
                            : pairedDeviceToken
                            ? 'Nieuwe Device Token'
                            : 'Koppel Terminal & Genereer Token'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadSecretsH}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                      >
                        {secretsDownloaded ? <Check className="w-3 h-3 text-emerald-400" /> : <Download className="w-3 h-3" />}
                        <span>{secretsDownloaded ? 'secrets.h!' : 'Download secrets.h'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopySecretsH}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 transition"
                      >
                        {secretsCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{secretsCopied ? 'Gekopieerd!' : 'Kopieer secrets.h'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadSecretsJson}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                      >
                        {secretsJsonDownloaded ? <Check className="w-3 h-3 text-emerald-400" /> : <Download className="w-3 h-3" />}
                        <span>secrets.json</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCopySecretsJson}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                      >
                        {secretsJsonCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>Kopieer JSON</span>
                      </button>
                      <button
                        type="button"
                        onClick={handlePushSecretsViaUsb}
                        disabled={usbConfigBusy}
                        className="flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-black bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white transition shadow"
                        title="Stuur Terminal ID, Wi-Fi en GitHub/Firestore direct via USB naar v4.0.1+ zonder secrets.h opnieuw te flashen"
                      >
                        <Usb className="w-3 h-3" />
                        <span>{usbConfigBusy ? 'Versturen...' : 'Stuur Secrets via USB'}</span>
                      </button>
                    </div>
                  </div>

                  {showServerAuthPrompt && (
                    <form
                      onSubmit={handleSubmitServerAuthAndPair}
                      className="p-3 rounded-xl bg-slate-900/95 border border-amber-500/50 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-amber-300">
                          Beheerder-verificatie voor @{currentPosUser?.username || 'joas'} (server-koppeling)
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowServerAuthPrompt(false)}
                          className="text-slate-400 hover:text-white text-xs px-1.5"
                        >
                          Sluiten
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-300">
                        Bevestig met je {currentPosUser?.username || 'Joas'} wachtwoord/pincode (of server admin-code), of koppel met je Google-beheerderaccount.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="password"
                          autoFocus
                          value={serverAuthSecret}
                          onChange={(e) => setServerAuthSecret(e.target.value)}
                          placeholder="Wachtwoord, pincode of admin-code..."
                          className="flex-1 min-w-[180px] rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
                        />
                        <button
                          type="submit"
                          disabled={pairingBusy}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-black text-[11px] transition"
                        >
                          {pairingBusy ? 'Bezig...' : 'Bevestigen & Koppelen'}
                        </button>
                        {!googleCloudUser && (
                          <button
                            type="button"
                            disabled={pairingBusy}
                            onClick={handleGoogleVerifyAndPair}
                            className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 font-bold text-[11px] transition"
                          >
                            Koppel via Google
                          </button>
                        )}
                      </div>
                    </form>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-[11px] font-bold text-slate-300">WerkPay Versie:</span>
                    <button
                      type="button"
                      onClick={() => setSecretsConnectionMode('github_firestore')}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold border transition ${
                        isGithubFirestoreMode
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-black'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:text-white'
                      }`}
                    >
                      GitHub Pages (Standaard / Direct Firestore)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSecretsConnectionMode('server_relay')}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold border transition ${
                        !isGithubFirestoreMode
                          ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-black'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:text-white'
                      }`}
                    >
                      WerkPay Server Relay (+ Draadloze OTA)
                    </button>
                  </div>

                  {isGithubFirestoreMode ? (
                    <div className="p-2.5 rounded-xl bg-emerald-950/35 border border-emerald-500/35 text-[11px] text-emerald-100 leading-relaxed">
                      <strong>GitHub Pages modus (Standaard):</strong> <code className="text-emerald-300">SECRET_SERVER_URL</code> en{' '}
                      <code className="text-emerald-300">SECRET_DEVICE_TOKEN</code> blijven bewust leeg (<code className="text-emerald-300">&quot;&quot;</code>).{' '}
                      <code className="text-emerald-300">SECRET_FIRESTORE_DOC_BASE</code> &amp; <code className="text-emerald-300">SECRET_FIRESTORE_API_KEY</code> worden automatisch ingevuld in jouw lokale{' '}
                      <code className="text-emerald-300">secrets.h</code> (terminal: <span className="font-mono font-bold">{activeTerminalId || 'pin01'}</span>).
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] font-bold text-slate-400 block mb-1">Server URL (WerkPay Backend)</label>
                        <input
                          type="text"
                          value={serverOriginUrl}
                          onChange={(e) => setServerOriginUrl(e.target.value)}
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-slate-400 block mb-1">
                          Device Token (Terminal: <span className="text-cyan-300 font-mono">{activeTerminalId || 'pin01'}</span>)
                        </label>
                        <input
                          type="text"
                          value={pairedDeviceToken}
                          onChange={(e) => setPairedDeviceToken(e.target.value)}
                          placeholder="Klik op 'Koppel Terminal & Genereer Token'"
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-emerald-300"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                      <Wifi className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Vaste Wi-Fi &amp; Mobiele Hotspot Lijst (max. 4 slots — plus Captive Portal als backup):</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {wifiSlots.map((slot, idx) => (
                        <div key={idx} className="grid grid-cols-2 gap-1.5 bg-slate-900/80 border border-slate-800 rounded-xl p-2">
                          <input
                            type="text"
                            placeholder={`Netwerk ${idx + 1} SSID`}
                            value={slot.ssid}
                            onChange={(e) =>
                              setWifiSlots((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, ssid: e.target.value } : it))
                              )
                            }
                            className="rounded-lg bg-slate-950 border border-slate-800 px-2 py-1 text-[11px] text-white"
                          />
                          <input
                            type="password"
                            placeholder={`Netwerk ${idx + 1} Wachtwoord`}
                            value={slot.password}
                            onChange={(e) =>
                              setWifiSlots((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, password: e.target.value } : it))
                              )
                            }
                            className="rounded-lg bg-slate-950 border border-slate-800 px-2 py-1 text-[11px] text-white"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    De <code className="text-cyan-300">.ino</code> firmware bevat <strong>geen Firebase API-sleutels of Firestore-URL&apos;s</strong> en is dus 100% veilig voor een openbare GitHub repository. Plaats <code className="text-emerald-300">secrets.h</code> als tweede tabblad in Arduino IDE v2 (lokaal, nooit pushen naar GitHub) of stel het later draadloos in via <strong>WerkPay-Setup (192.168.4.1)</strong>.
                  </p>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-300 flex items-center gap-2 flex-wrap">
                  <span>
                    Code voor {selectedBoard === 'esp32_cyd' ? 'ESP32-2432S024 (v2 CYD)' : selectedBoard === 'pico_w' ? 'Raspberry Pi Pico W' : 'Arduino Uno/Nano'}:
                  </span>
                  <span className="font-mono text-cyan-400 bg-slate-950 px-2 py-0.5 rounded text-[11px] border border-slate-800">
                    {currentFilename}
                  </span>
                  {selectedBoard !== 'arduino' && (
                    <span className="font-mono text-emerald-300 bg-emerald-950/60 px-2 py-0.5 rounded text-[11px] border border-emerald-500/40 font-black">
                      v4.0 (Flash-Once + OTA + 4-Slot Wi-Fi + Captive Portal + Zero-Secret)
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadIno}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
                  >
                    {downloaded ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Download className="w-3.5 h-3.5" />}
                    <span>{downloaded ? 'Gedownload!' : 'Download .ino'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-black transition"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Gekopieerd!' : 'Kopieer Code'}</span>
                  </button>
                </div>
              </div>

              <div className="relative">
                <pre className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-[11px] text-slate-300 font-mono h-96 overflow-y-auto whitespace-pre">
                  {currentSketchCode}
                </pre>
              </div>
            </div>
          )}

          {/* TAB: CONNECT */}
          {activeTab === 'connect' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-cyan-950/30 border border-cyan-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <h3 className="font-extrabold text-sm text-cyan-200 flex items-center gap-2">
                    <Usb className="w-4 h-4" />
                    Directe Web Serial koppeling via USB
                  </h3>
                  <p className="text-xs text-slate-300 mt-1 max-w-xl leading-relaxed">
                    Sluit je {selectedBoard === 'pico_w' ? 'Raspberry Pi Pico W' : 'Arduino'} met een USB-kabel aan op je computer. Klik op de knop hiernaast en selecteer de COM-poort (bijv. <em>RaspberryPi Pico Serial</em> of <em>USB Serial CDC</em>). De kassa stuurt live bedragen en ontvangt pas-UID's en pincodes!
                  </p>
                </div>

                {isConnected ? (
                  <button
                    type="button"
                    onClick={handleDisconnectUsb}
                    className="px-4 py-2.5 rounded-xl font-black text-xs bg-rose-600 hover:bg-rose-500 text-white transition shadow shrink-0"
                  >
                    Koppeling Verbreken
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleConnectUsb}
                    className="px-4 py-2.5 rounded-xl font-black text-xs bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition shadow-lg shadow-cyan-500/20 shrink-0 flex items-center gap-2"
                  >
                    <Usb className="w-4 h-4" />
                    <span>Verbind via USB</span>
                  </button>
                )}
              </div>

              {selectedBoard !== 'arduino' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-4 rounded-2xl bg-indigo-950/30 border border-indigo-500/35 space-y-2.5">
                    <h4 className="font-extrabold text-xs text-indigo-200 flex items-center gap-2">
                      <Key className="w-4 h-4 text-indigo-400" />
                      <span>Secrets &amp; Wi-Fi via USB instellen (zonder secrets.h)</span>
                    </h4>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      Staat de firmware (<code className="text-indigo-200">v4.0.1+</code>) al 1× op je pinapparaat? Dan hoef je <code className="text-emerald-300">secrets.h</code> <strong>nooit meer aan te passen</strong>. Vul op het tabblad <strong>Code</strong> je Terminal ID, WerkPay-modus en Wi-Fi in en stuur alles via USB rechtstreeks naar het geheugen van het apparaat.
                    </p>
                    <button
                      type="button"
                      onClick={handlePushSecretsViaUsb}
                      disabled={usbConfigBusy}
                      className="w-full py-2 px-3 rounded-xl font-black text-xs bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white transition flex items-center justify-center gap-2"
                    >
                      <Usb className="w-4 h-4" />
                      <span>
                        {usbConfigBusy
                          ? 'Bezig met versturen...'
                          : isConnected
                          ? `Stuur Instellingen (${activeTerminalId || 'pin01'}) via USB`
                          : 'Verbind & Stuur Instellingen via USB'}
                      </span>
                    </button>
                  </div>

                  {selectedBoard === 'pico_w' && (
                    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
                      <h4 className="font-extrabold text-xs text-amber-300 flex items-center gap-2">
                        <HardDrive className="w-4 h-4 text-amber-400" />
                        <span>Pico W USB-opslag modus (BOOTSEL / RPI-RP2)</span>
                      </h4>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        In BOOTSEL-modus (<code className="text-amber-200">RPI-RP2</code> USB-schijf) werkt <strong>alleen een gecompileerd <code>.uf2</code>-bestand</strong> (geen losse <code>.ino</code> of <code>secrets.h</code>, want GitHub Pages kan geen C++ compileren). Exporteer 1× een <code>.uf2</code> in Arduino IDE (<em>Schets &gt; Gecompileerd binair bestand exporteren</em>); daarna schrijf je dat <code>.uf2</code> hier direct naar <code>RPI-RP2</code>.
                      </p>
                      <input
                        ref={uf2InputRef}
                        type="file"
                        accept=".uf2"
                        onChange={handleUf2FileSelected}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uf2FlashBusy}
                        onClick={() => uf2InputRef.current?.click()}
                        className="w-full py-2 px-3 rounded-xl font-bold text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-amber-200 border border-amber-500/35 transition flex items-center justify-center gap-2"
                      >
                        <Upload className="w-4 h-4" />
                        <span>{uf2FlashBusy ? 'Schrijven naar RPI-RP2...' : 'Kies .uf2 & schrijf naar RPI-RP2 schijf'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Status and logs */}
              <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-300">Seriële Terminal Monitor (115200 Baud):</span>
                  <span className="text-[11px] font-mono text-cyan-400">
                    Status: {terminalStatus}
                  </span>
                </div>
                <div className="h-44 overflow-y-auto bg-slate-900 border border-slate-800/80 rounded-xl p-3 font-mono text-[11px] text-emerald-400 space-y-1">
                  {logs.length === 0 ? (
                    <span className="text-slate-500 italic">Geen seriële activiteit. Verbind je hardware om berichten te zien...</span>
                  ) : (
                    logs.map((l, i) => <div key={i}>{l}</div>)
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: SIMULATOR */}
          {activeTab === 'simulator' && (
            <div className="space-y-4">
              <div className="p-3 bg-slate-950 border border-slate-800 rounded-2xl text-xs text-slate-400">
                💡 <strong>Interactieve Simulator:</strong> Hiermee test je het 5V I2C LCD scherm en het 4x4 matrix keypad direct in de browser vóórdat je de fysieke hardware aansluit!
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                {/* Visual Pinapparaat */}
                <div className="bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-700 p-5 rounded-3xl shadow-2xl space-y-4 max-w-sm mx-auto w-full">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <span className="text-xs font-black text-cyan-400 tracking-wider">WERKPAY TERMINAL</span>
                    <div className="flex items-center gap-2">
                      {activeTerminalId && (
                        <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border font-bold ${
                          liveTerminalState?.status === 'PAY'
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 animate-pulse'
                            : liveTerminalState?.status === 'LINK'
                            ? 'bg-purple-500/20 text-purple-300 border-purple-500/40 animate-pulse'
                            : 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}>
                          {liveTerminalState?.status === 'PAY'
                            ? `PAY €${Number(liveTerminalState.amount || 0).toFixed(2)}`
                            : liveTerminalState?.status || 'IDLE'}
                        </span>
                      )}
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    </div>
                  </div>

                  {/* 16x2 I2C LCD Emulatie */}
                  <div
                    className={`border-4 border-slate-800 p-3.5 rounded-xl shadow-inner font-mono space-y-1 select-none transition-colors ${
                      !effectiveCfg.screenEnabled
                        ? 'bg-black text-transparent'
                        : simBacklight
                        ? 'bg-[#003882] text-cyan-100'
                        : 'bg-slate-900 text-slate-400'
                    }`}
                  >
                    <div className={`text-xs font-bold tracking-widest h-4 overflow-hidden whitespace-pre ${(!effectiveCfg.screenEnabled || !effectiveCfg.displayTextEnabled) ? 'opacity-0' : ''}`}>
                      {simLcdLine1.padEnd(16, ' ')}
                    </div>
                    <div className={`text-xs font-bold tracking-widest h-4 overflow-hidden whitespace-pre flex items-center ${(!effectiveCfg.screenEnabled || !effectiveCfg.displayTextEnabled) ? 'opacity-0' : ''}`}>
                      <span>{simLcdLine2}</span>
                      {simState === 'card_scanned' && (
                        <span className="tracking-widest text-amber-300 font-bold">
                          {'*'.repeat(simPin.length)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* RFID Tap Zone */}
                  <div
                    onClick={handleSimTapCard}
                    className={`p-3 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                      !effectiveCfg.nfcEnabled
                        ? 'border-rose-500/40 bg-rose-950/25 text-rose-300'
                        : simState === 'card_scanned'
                        ? 'border-emerald-500 bg-emerald-950/30 text-emerald-300'
                        : 'border-cyan-500/40 bg-cyan-950/20 text-cyan-300 hover:border-cyan-400'
                    }`}
                  >
                    <Radio className={`w-6 h-6 ${effectiveCfg.nfcEnabled ? 'animate-pulse' : 'opacity-50'}`} />
                    <span className="text-xs font-black">
                      {!effectiveCfg.nfcEnabled
                        ? 'NFC Uitgeschakeld'
                        : simState === 'card_scanned'
                        ? '✓ Pas Aangeboden (Toets PIN + #)'
                        : liveTerminalState?.status === 'LINK'
                        ? 'Houd Pas Hier (Scan voor Koppelen/Login)'
                        : 'Houd Pas Hier (Klik om te scannen)'}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">UID: {simUid}</span>
                  </div>

                  {/* 4x4 Matrix Keypad */}
                  <div className={`grid grid-cols-4 gap-2 ${!effectiveCfg.keypadEnabled ? 'opacity-45' : ''}`}>
                    {[
                      '1','2','3','A',
                      '4','5','6','B',
                      '7','8','9','C',
                      '*','0','#','D'
                    ].map(key => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleSimKeyPress(key)}
                        className={`h-10 rounded-xl font-mono font-black text-sm transition shadow flex items-center justify-center ${
                          key === '#' || key === 'A'
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            : key === '*' || key === 'D'
                            ? 'bg-rose-600 hover:bg-rose-500 text-white'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                        }`}
                      >
                        {key === '#' ? (simState === 'card_scanned' ? 'OK' : '#') : key === '*' ? (simState === 'card_scanned' ? 'DEL' : '*') : key}
                      </button>
                    ))}
                  </div>
                  <div className="text-[10px] text-slate-400 text-center flex flex-col gap-1">
                    {!effectiveCfg.keypadEnabled && (
                      <div className="text-amber-300 font-bold">Keypad uitgeschakeld via Scherm &amp; Knoppen</div>
                    )}
                    <div className="grid grid-cols-2 gap-1 text-left bg-slate-950/80 border border-slate-800 rounded-lg p-2">
                      <div><strong>A:</strong> {TERMINAL_KEY_ACTION_OPTIONS.find(o => o.value === effectiveCfg.keyActionA)?.label}</div>
                      <div><strong>B:</strong> {TERMINAL_KEY_ACTION_OPTIONS.find(o => o.value === effectiveCfg.keyActionB)?.label}</div>
                      <div><strong>C:</strong> {TERMINAL_KEY_ACTION_OPTIONS.find(o => o.value === effectiveCfg.keyActionC)?.label}</div>
                      <div><strong>D:</strong> {TERMINAL_KEY_ACTION_OPTIONS.find(o => o.value === effectiveCfg.keyActionD)?.label}</div>
                      <div><strong>* (IDLE):</strong> {TERMINAL_KEY_ACTION_OPTIONS.find(o => o.value === effectiveCfg.keyActionStar)?.label}</div>
                      <div><strong># (IDLE):</strong> {TERMINAL_KEY_ACTION_OPTIONS.find(o => o.value === effectiveCfg.keyActionHash)?.label}</div>
                    </div>
                  </div>
                </div>

                {/* Simulator Settings */}
                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3 text-xs">
                  <h4 className="font-extrabold text-slate-200">Simuleer Klant Pas &amp; Rekening</h4>
                  <div>
                    <label className="text-slate-400 block mb-1">Simulatie Pas-UID (Hex of Kaartnummer):</label>
                    <input
                      type="text"
                      value={simUid}
                      onChange={e => setSimUid(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-white font-mono text-xs"
                    />
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Deze simulator gebruikt live de instellingen van <strong>{activeTerminalId || 'standaard'}</strong> (custom tekst, tijdelijke berichten, NFC/keypad schakelaars en A/B/C/D knopacties).
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('customize')}
                    className="w-full py-2 px-3 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/40 text-purple-200 font-bold text-xs flex items-center justify-center gap-1.5 transition"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Open Scherm &amp; Knoppen Aanpassen</span>
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-950 border-t border-slate-800 flex items-center justify-between">
          <span className="text-xs text-slate-400">
            DIY Pinapparaat klaar voor gebruik via USB (Chrome / Edge) of als standalone hardware terminal.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-black bg-slate-800 hover:bg-slate-700 text-white transition"
          >
            Sluiten
          </button>
        </div>

      </div>
    </div>
  );
};
