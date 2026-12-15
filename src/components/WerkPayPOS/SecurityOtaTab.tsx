import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  authorizedServerFetch,
  ensureAdminServerSession,
  fsSetDoc,
  initHardwareTerminalInCloud,
  isStaticDeploymentHost,
  markStaticBackendUnavailable,
  setServerSessionToken,
} from '../../services/firebase';
import { showToast } from '../../services/appToast';
import {
  Check,
  Cloud,
  Copy,
  Cpu,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';

interface PairedTerminalSummary {
  terminalId: string;
  hwType: 'v1_picow' | 'v2_esp32_cyd';
  pairedAt: string;
  revoked: boolean;
  status: string;
  telemetry?: {
    lastSeen?: string;
    fw?: string;
    ip?: string;
    nfcReady?: boolean;
    otaStatus?: string;
  };
}

interface OtaReleaseItem {
  hwType: 'v1_picow' | 'v2_esp32_cyd';
  version: string;
  changelog: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  publishedAt: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export const SecurityOtaTab: React.FC = () => {
  const {
    currentPosUser,
    canAccess,
    googleCloudUser,
    connectGoogleCloudAuth,
    disconnectGoogleCloudAuth,
    migrateLegacyCredentialHashes,
    posUsers,
    bankAccounts,
  } = useApp();

  const isPosAdmin = Boolean(
    currentPosUser &&
      (currentPosUser.is_admin ||
        currentPosUser.username?.trim().toLowerCase() === 'joas' ||
        canAccess('manager'))
  );

  const [cloudBusy, setCloudBusy] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [showServerAuthBar, setShowServerAuthBar] = useState(false);
  const [serverAuthInput, setServerAuthInput] = useState('');
  const [serverAuthBusy, setServerAuthBusy] = useState(false);

  // Paired terminals state
  const [terminals, setTerminals] = useState<PairedTerminalSummary[]>([]);
  const [loadingTerminals, setLoadingTerminals] = useState(false);
  const [newTerminalId, setNewTerminalId] = useState('pin01');
  const [newTerminalHw, setNewTerminalHw] = useState<'v1_picow' | 'v2_esp32_cyd'>('v1_picow');
  const [freshTokenInfo, setFreshTokenInfo] = useState<{ terminalId: string; token: string } | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  // OTA releases state
  const [releases, setReleases] = useState<OtaReleaseItem[]>([]);
  const [loadingOta, setLoadingOta] = useState(false);
  const [otaHw, setOtaHw] = useState<'v1_picow' | 'v2_esp32_cyd'>('v1_picow');
  const [otaVersion, setOtaVersion] = useState('4.0.0');
  const [otaChangelog, setOtaChangelog] = useState('');
  const [otaFile, setOtaFile] = useState<File | null>(null);
  const [publishingOta, setPublishingOta] = useState(false);

  const legacyUsersCount = posUsers.filter((u) => u.password && u.password.trim() && !u.password_hash).length;
  const legacyBanksCount = bankAccounts.filter((a) => (a.password && !a.password_hash) || (a.pin_code && !a.pin_hash)).length;

  const ensureServerAuth = useCallback(async (forceRefresh = false, secret?: string): Promise<boolean> => {
    const res = await ensureAdminServerSession({
      username: currentPosUser?.username,
      isAdmin: isPosAdmin,
      secret,
      forceRefresh,
    });
    if (res.ok) {
      setShowServerAuthBar(false);
      return true;
    }
    if (res.requiresAuth) {
      setShowServerAuthBar(true);
    }
    return false;
  }, [currentPosUser, isPosAdmin]);

  const authorizedFetchWithRetry = useCallback(async (url: string, init: RequestInit = {}): Promise<Response> => {
    await ensureServerAuth(false);
    let resp = await authorizedServerFetch(url, init);
    if (resp.status === 401) {
      setServerSessionToken('');
      const refreshed = await ensureServerAuth(true);
      if (refreshed) {
        resp = await authorizedServerFetch(url, init);
      } else {
        setShowServerAuthBar(true);
      }
    }
    return resp;
  }, [ensureServerAuth]);

  const loadTerminals = useCallback(async () => {
    if (isStaticDeploymentHost()) return;
    setLoadingTerminals(true);
    try {
      const resp = await authorizedFetchWithRetry('/api/terminal/list');
      const ct = String(resp.headers.get('content-type') || '').toLowerCase();
      if (resp.status === 404 || !ct.includes('application/json')) {
        markStaticBackendUnavailable();
        return;
      }
      if (resp.ok) {
        const data = await resp.json().catch(() => null);
        if (Array.isArray(data?.terminals)) {
          setTerminals(data.terminals);
        }
      }
    } finally {
      setLoadingTerminals(false);
    }
  }, [authorizedFetchWithRetry]);

  const loadReleases = useCallback(async () => {
    if (isStaticDeploymentHost()) return;
    setLoadingOta(true);
    try {
      const resp = await fetch('/api/ota/releases');
      const ct = String(resp.headers.get('content-type') || '').toLowerCase();
      if (resp.status === 404 || !ct.includes('application/json')) {
        markStaticBackendUnavailable();
        return;
      }
      if (resp.ok) {
        const data = await resp.json().catch(() => null);
        if (Array.isArray(data?.releases)) {
          setReleases(data.releases);
        }
      }
    } finally {
      setLoadingOta(false);
    }
  }, []);

  useEffect(() => {
    loadTerminals();
    loadReleases();
  }, [loadTerminals, loadReleases]);

  const handleMigrateHashes = async () => {
    setMigrating(true);
    try {
      const res = await migrateLegacyCredentialHashes();
      showToast(
        `Migratie voltooid: ${res.migratedUsers} POS-accounts en ${res.migratedBanks} bankpassen voorzien van salted PBKDF2-hashes.`,
        'success'
      );
    } catch {
      showToast('Fout bij migreren van wachtwoorden.', 'error');
    } finally {
      setMigrating(false);
    }
  };

  const handlePairTerminal = async (e: React.FormEvent) => {
    e.preventDefault();
    const tid = newTerminalId.trim();
    if (!tid) {
      showToast('Vul een geldig Terminal-ID in.', 'warning');
      return;
    }
    if (isStaticDeploymentHost()) {
      const res = await initHardwareTerminalInCloud(tid, newTerminalHw);
      showToast(res.message, res.ok ? 'success' : 'error');
      return;
    }
    try {
      const resp = await authorizedFetchWithRetry('/api/terminal/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ terminalId: tid, hwType: newTerminalHw }),
      });
      const ct = String(resp.headers.get('content-type') || '').toLowerCase();
      if (resp.status === 404 || !ct.includes('application/json')) {
        markStaticBackendUnavailable();
        const res = await initHardwareTerminalInCloud(tid, newTerminalHw);
        showToast(res.message, res.ok ? 'success' : 'error');
        return;
      }
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.deviceToken) {
        showToast(data?.error || 'Koppelen van terminal mislukt.', 'error');
        return;
      }
      setFreshTokenInfo({ terminalId: data.terminalId, token: data.deviceToken });
      showToast(`Nieuw device token aangemaakt voor "${data.terminalId}".`, 'success');
      await loadTerminals();
    } catch {
      showToast('Netwerkfout bij koppelen van terminal.', 'error');
    }
  };

  const handleRevokeTerminal = async (terminalId: string) => {
    try {
      const resp = await authorizedFetchWithRetry('/api/terminal/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ terminalId }),
      });
      if (!resp.ok) {
        showToast('Kon token niet intrekken.', 'error');
        return;
      }
      showToast(`Toegang voor "${terminalId}" ingetrokken.`, 'warning');
      await loadTerminals();
    } catch {
      showToast('Fout bij intrekken van terminal.', 'error');
    }
  };

  const handlePublishOta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otaFile) {
      showToast('Selecteer eerst een gecompileerd .bin firmwarebestand uit Arduino IDE.', 'warning');
      return;
    }
    if (!otaVersion.trim()) {
      showToast('Vul een versienummer in (bijv. 4.0.1).', 'warning');
      return;
    }
    setPublishingOta(true);
    try {
      const buf = await otaFile.arrayBuffer();
      const binaryBase64 = arrayBufferToBase64(buf);
      const resp = await authorizedFetchWithRetry('/api/ota/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hwType: otaHw,
          version: otaVersion.trim(),
          changelog: otaChangelog.trim(),
          binaryBase64,
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.release) {
        showToast(data?.error || 'Publiceren van OTA firmware mislukt.', 'error');
        return;
      }
      if (googleCloudUser) {
        await fsSetDoc('ota_releases', `${otaHw}_${otaVersion.trim()}`, {
          ...data.release,
          publishedBy: googleCloudUser.email || googleCloudUser.uid,
        }).catch(() => {});
      }
      setOtaFile(null);
      setOtaChangelog('');
      showToast(`OTA firmware v${data.release.version} (${data.release.hwType}) staat live!`, 'success');
      await loadReleases();
    } catch {
      showToast('Uploaden van .bin firmware mislukt.', 'error');
    } finally {
      setPublishingOta(false);
    }
  };

  const handleDeleteOta = async (rel: OtaReleaseItem) => {
    try {
      const resp = await authorizedFetchWithRetry(
        `/api/ota/releases/${encodeURIComponent(rel.hwType)}/${encodeURIComponent(rel.version)}`,
        { method: 'DELETE' }
      );
      if (!resp.ok) {
        showToast('Verwijderen van OTA release mislukt.', 'error');
        return;
      }
      showToast(`Release v${rel.version} verwijderd.`, 'info');
      await loadReleases();
    } catch {
      showToast('Fout bij verwijderen van release.', 'error');
    }
  };

  const handleServerAuthUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverAuthInput.trim()) return;
    setServerAuthBusy(true);
    try {
      const ok = await ensureServerAuth(true, serverAuthInput.trim());
      if (ok) {
        setServerAuthInput('');
        showToast('Server-beheersessie ontgrendeld!', 'success');
        await loadTerminals();
      } else {
        showToast('Ongeldig wachtwoord, pincode of admin-code.', 'error');
      }
    } finally {
      setServerAuthBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-black text-white">Beveiliging, Cloud-Auth &amp; Draadloze OTA</h2>
            <p className="text-xs text-slate-400">
              Beheer Google Cloud verificatie, salted wachtwoord-hashes, terminal device tokens en OTA firmware-updates.
            </p>
          </div>
        </div>
      </div>

      {showServerAuthBar && (
        <form
          onSubmit={handleServerAuthUnlock}
          className="bg-amber-950/30 border border-amber-500/40 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="space-y-0.5">
            <div className="font-black text-amber-300">
              Beheerder-verificatie voor @{currentPosUser?.username || 'joas'} vereist voor server-acties
            </div>
            <div className="text-slate-300 text-[11px]">
              Vul eenmalig je Joas wachtwoord/pincode (of server admin-code) in, of log in met Google hieronder.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="password"
              value={serverAuthInput}
              onChange={(e) => setServerAuthInput(e.target.value)}
              placeholder="Wachtwoord, pincode of admin-code..."
              className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={serverAuthBusy}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-black text-xs transition"
            >
              {serverAuthBusy ? 'Controleren...' : 'Ontgrendel'}
            </button>
          </div>
        </form>
      )}

      {/* Row 1: Google Cloud Auth + Legacy Hash Migration */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-black text-sm text-white">
              <Cloud className="w-4 h-4 text-cyan-400" />
              <span>Google Cloud Beheerderssessie</span>
            </div>
            <span
              className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold border ${
                googleCloudUser
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
            >
              {googleCloudUser ? 'Ingelogd' : 'Niet gekoppeld'}
            </span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Met Google Sign-In verifiëren beheerders zich rechtstreeks bij Firebase Auth voor beschermde instellingen en OTA-metadata.
          </p>
          {googleCloudUser ? (
            <div className="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5">
              <div className="text-xs">
                <div className="font-bold text-white">{googleCloudUser.displayName || 'Beheerder'}</div>
                <div className="text-slate-400 font-mono text-[11px]">{googleCloudUser.email || googleCloudUser.uid}</div>
              </div>
              <button
                type="button"
                disabled={cloudBusy}
                onClick={async () => {
                  setCloudBusy(true);
                  await disconnectGoogleCloudAuth().catch(() => {});
                  setCloudBusy(false);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Uitloggen</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={cloudBusy}
              onClick={async () => {
                setCloudBusy(true);
                const res = await connectGoogleCloudAuth();
                showToast(res.message, res.success ? 'success' : 'error');
                setCloudBusy(false);
              }}
              className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-black text-xs transition"
            >
              {cloudBusy ? 'Bezig met inloggen...' : 'Koppel Google Beheerder Account'}
            </button>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-black text-sm text-white">
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span>Wachtwoord &amp; PIN Hash-Migratie (PBKDF2)</span>
            </div>
            <span
              className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold border ${
                legacyUsersCount + legacyBanksCount === 0
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              }`}
            >
              {legacyUsersCount + legacyBanksCount === 0
                ? 'Alles versleuteld'
                : `${legacyUsersCount + legacyBanksCount} verouderd`}
            </span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Oude accounts met leesbare wachtwoorden of pincodes worden automatisch omgezet naar salted PBKDF2-SHA256 hashes zonder leesbaar tekstveld in de database.
          </p>
          <div className="flex items-center justify-between text-xs bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5">
            <span>Nog niet gemigreerd:</span>
            <span className="font-mono font-bold text-amber-300">
              {legacyUsersCount} POS-gebruikers · {legacyBanksCount} passen
            </span>
          </div>
          <button
            type="button"
            disabled={migrating}
            onClick={handleMigrateHashes}
            className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-black text-xs transition"
          >
            {migrating ? 'Bezig met hashen...' : 'Migreer Alle Wachtwoorden & PIN-codes Nu'}
          </button>
        </div>
      </div>

      {/* Row 2: Hardware Terminal Device Tokens */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-cyan-400" />
              <span>Gekoppelde Pinapparaten (Per-Terminal Tokens)</span>
            </h3>
            <p className="text-xs text-slate-400">
              Elke terminal praat met de server via een uniek apparaat-token zonder Firebase API-sleutels op de hardware.
            </p>
          </div>
          <button
            type="button"
            onClick={loadTerminals}
            disabled={loadingTerminals}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 border border-slate-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingTerminals ? 'animate-spin' : ''}`} />
            <span>Vernieuwen</span>
          </button>
        </div>

        <form onSubmit={handlePairTerminal} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            type="text"
            value={newTerminalId}
            onChange={(e) => setNewTerminalId(e.target.value)}
            placeholder="Terminal-ID (bijv. pin01)"
            className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs font-mono text-white"
          />
          <select
            value={newTerminalHw}
            onChange={(e) => setNewTerminalHw(e.target.value as 'v1_picow' | 'v2_esp32_cyd')}
            className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs font-bold text-white"
          >
            <option value="v1_picow">v1 Raspberry Pi Pico W</option>
            <option value="v2_esp32_cyd">v2 ESP32-2432S024 (CYD)</option>
          </select>
          <button
            type="submit"
            className="sm:col-span-2 flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs transition"
          >
            <Plus className="w-4 h-4" />
            <span>Nieuw Device Token Genereren / Vernieuwen</span>
          </button>
        </form>

        {freshTokenInfo && (
          <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5">
              <div className="font-bold text-emerald-300">
                Eenmalig token voor {freshTokenInfo.terminalId} (plak in secrets.h of Captive Portal):
              </div>
              <div className="font-mono text-white break-all">{freshTokenInfo.token}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(freshTokenInfo.token);
                setCopiedToken(true);
                setTimeout(() => setCopiedToken(false), 2000);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-black"
            >
              {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedToken ? 'Gekopieerd' : 'Kopieer Token'}</span>
            </button>
          </div>
        )}

        <div className="divide-y divide-slate-800 bg-slate-950 border border-slate-800 rounded-xl overflow-hidden">
          {terminals.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 text-center">
              Nog geen gekoppelde terminals bekend op deze server.
            </div>
          ) : (
            terminals.map((t) => (
              <div key={t.terminalId} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-black text-white">{t.terminalId}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-cyan-300 font-mono">
                      {t.hwType}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                        t.revoked
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {t.revoked ? 'Ingetrokken' : t.status || 'IDLE'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    IP: {t.telemetry?.ip || '-'} · FW: {t.telemetry?.fw || '-'}
                    {t.telemetry?.otaStatus ? ` · OTA: ${t.telemetry.otaStatus}` : ''}
                  </div>
                </div>
                {!t.revoked && (
                  <button
                    type="button"
                    onClick={() => handleRevokeTerminal(t.terminalId)}
                    className="px-3 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/40 text-rose-300 font-bold text-[11px]"
                  >
                    Token Intrekken
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Row 3: Wireless OTA Release Manager */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Upload className="w-4 h-4 text-emerald-400" />
              <span>Draadloze OTA Firmware Releases (Flash-Once Updates)</span>
            </h3>
            <p className="text-xs text-slate-400">
              Exporteer in Arduino IDE via <em>Sketch &gt; Export Compiled Binary</em> en upload hier het .bin bestand. Apparaten updaten zichzelf automatisch via Wi-Fi!
            </p>
          </div>
          <button
            type="button"
            onClick={loadReleases}
            disabled={loadingOta}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 border border-slate-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingOta ? 'animate-spin' : ''}`} />
            <span>Vernieuwen</span>
          </button>
        </div>

        <form onSubmit={handlePublishOta} className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-slate-950 border border-slate-800 rounded-xl p-4">
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-bold text-slate-400">Doelhardware</label>
            <select
              value={otaHw}
              onChange={(e) => setOtaHw(e.target.value as 'v1_picow' | 'v2_esp32_cyd')}
              className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-bold text-white"
            >
              <option value="v1_picow">v1 Pico W (.bin)</option>
              <option value="v2_esp32_cyd">v2 ESP32-2432S024 (.bin)</option>
            </select>
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-bold text-slate-400">Versie</label>
            <input
              type="text"
              value={otaVersion}
              onChange={(e) => setOtaVersion(e.target.value)}
              placeholder="4.0.1"
              className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-mono text-white"
            />
          </div>
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-bold text-slate-400">Firmware (.bin)</label>
            <input
              type="file"
              accept=".bin"
              onChange={(e) => setOtaFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-slate-300 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-800 file:text-cyan-300 file:font-bold"
            />
          </div>
          <div className="md:col-span-3 flex items-end">
            <button
              type="submit"
              disabled={publishingOta}
              className="w-full py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-black text-xs transition"
            >
              {publishingOta ? 'Uploaden...' : 'Publiceer OTA Update'}
            </button>
          </div>
          <div className="md:col-span-12">
            <input
              type="text"
              value={otaChangelog}
              onChange={(e) => setOtaChangelog(e.target.value)}
              placeholder="Optionele notitie (bijv. nieuwe animatie of extra knopacties)"
              className="w-full rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-white"
            />
          </div>
        </form>

        <div className="divide-y divide-slate-800 bg-slate-950 border border-slate-800 rounded-xl overflow-hidden">
          {releases.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 text-center">
              Nog geen OTA firmware-releases gepubliceerd.
            </div>
          ) : (
            releases.map((rel) => (
              <div key={`${rel.hwType}_${rel.version}`} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-black text-emerald-300">v{rel.version}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-cyan-300 font-mono">
                      {rel.hwType}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {(rel.sizeBytes / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {rel.changelog || rel.fileName} · SHA256: <span className="font-mono">{rel.sha256.slice(0, 12)}...</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteOta(rel)}
                  className="p-2 rounded-lg bg-slate-800 hover:bg-rose-600/30 text-slate-300 hover:text-rose-300 transition"
                  title="Release verwijderen"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
