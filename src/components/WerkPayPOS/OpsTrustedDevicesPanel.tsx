import React, { useEffect, useState } from 'react';
import { Laptop, Plus, Trash2, Copy, Check, Bell, BellOff, ShieldCheck, Fingerprint } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  Trusted2FAEntry,
  listTrusted2FADevices,
  addTrusted2FADevice,
  revokeTrusted2FADeviceById,
  is2FATrustPromptSuppressed,
  set2FATrustPromptSuppressed
} from '../../services/securityPrefs';
import {
  BiometricCredentialEntry,
  isBiometricsSupported,
  listBiometricCredentials,
  registerBiometricForUser,
  removeBiometricCredential,
  verifyBiometricForUser
} from '../../services/biometrics';
import { showToast } from '../../services/appToast';

export const OpsTrustedDevicesPanel: React.FC = () => {
  const { deviceId, currentPosUser } = useApp();
  const [devices, setDevices] = useState<Trusted2FAEntry[]>(() => listTrusted2FADevices());
  const [newUsername, setNewUsername] = useState<string>(currentPosUser?.username || 'joas');
  const [newDeviceId, setNewDeviceId] = useState<string>('');
  const [newLabel, setNewLabel] = useState<string>('');
  const [newDays, setNewDays] = useState<1 | 7 | 30>(7);
  const [copiedId, setCopiedId] = useState<boolean>(false);
  const [promptSuppressed, setPromptSuppressed] = useState<boolean>(() =>
    currentPosUser ? is2FATrustPromptSuppressed(currentPosUser.username) : false
  );
  const [bioSupported, setBioSupported] = useState<boolean>(false);
  const [bioLabel, setBioLabel] = useState<string>('');
  const [bioBusy, setBioBusy] = useState<boolean>(false);
  const [bioCreds, setBioCreds] = useState<BiometricCredentialEntry[]>(() =>
    listBiometricCredentials(currentPosUser?.username)
  );

  useEffect(() => {
    let active = true;
    isBiometricsSupported().then(ok => {
      if (active) setBioSupported(ok);
    });
    setBioCreds(listBiometricCredentials(currentPosUser?.username));
    return () => { active = false; };
  }, [currentPosUser?.username]);

  const handleRegisterBio = async () => {
    if (!currentPosUser) return;
    setBioBusy(true);
    try {
      const res = await registerBiometricForUser(
        currentPosUser.username,
        currentPosUser.name || currentPosUser.username,
        bioLabel.trim() || undefined
      );
      if (res.success) {
        setBioLabel('');
        setBioCreds(listBiometricCredentials(currentPosUser.username));
        showToast(res.message, 'success');
      } else {
        showToast(res.message, 'warning');
      }
    } finally {
      setBioBusy(false);
    }
  };

  const handleTestBio = async () => {
    if (!currentPosUser) return;
    setBioBusy(true);
    try {
      const res = await verifyBiometricForUser(currentPosUser.username);
      showToast(res.message, res.success ? 'success' : 'warning');
    } finally {
      setBioBusy(false);
    }
  };

  const handleRemoveBio = (id: string) => {
    removeBiometricCredential(id);
    setBioCreds(listBiometricCredentials(currentPosUser?.username));
    showToast('Vingerafdruk / Face ID verwijderd van dit apparaat.', 'info');
  };

  const reload = () => {
    setDevices(listTrusted2FADevices());
  };

  const handleAddDevice = (e: React.FormEvent) => {
    e.preventDefault();
    const u = newUsername.trim().toLowerCase();
    const dev = newDeviceId.trim();
    if (!u || !dev) {
      showToast('Vul zowel gebruikersnaam als apparaat-ID in.', 'warning');
      return;
    }
    addTrusted2FADevice({
      username: u,
      deviceId: dev,
      label: newLabel.trim() || undefined,
      days: newDays
    });
    setNewDeviceId('');
    setNewLabel('');
    reload();
    showToast(`Vertrouwd apparaat toegevoegd voor @${u} (${newDays === 1 ? '24 uur' : `${newDays} dagen`}).`, 'success');
  };

  const handleTrustThisDevice = () => {
    if (!currentPosUser) return;
    addTrusted2FADevice({
      username: currentPosUser.username,
      deviceId,
      label: newLabel.trim() || 'Dit apparaat',
      days: newDays
    });
    setNewLabel('');
    reload();
    showToast(`Dit apparaat staat nu als vertrouwd (${newDays === 1 ? '24 uur' : `${newDays} dagen`}).`, 'success');
  };

  const handleRevoke = (id: string) => {
    revokeTrusted2FADeviceById(id);
    reload();
    showToast('Vertrouwd apparaat ingetrokken.', 'info');
  };

  const handleTogglePrompt = () => {
    if (!currentPosUser) return;
    const next = !promptSuppressed;
    set2FATrustPromptSuppressed(currentPosUser.username, next);
    setPromptSuppressed(next);
    showToast(
      next
        ? 'De vraag na 2FA wordt niet meer getoond op dit apparaat.'
        : 'De vraag na 2FA staat weer aan op dit apparaat.',
      'info'
    );
  };

  const handleCopyCurrentId = async () => {
    if (!deviceId) return;
    try {
      await navigator.clipboard.writeText(deviceId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {}
  };

  return (
    <div className="bg-slate-900 border border-purple-500/35 rounded-2xl p-5 shadow space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-purple-500/15 border border-purple-400/30 flex items-center justify-center text-purple-300">
            <Laptop className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-white">Vertrouwde 2FA-Apparaten (Ops)</h3>
            <p className="text-xs text-slate-400">
              Beheer welke apparaten tijdelijk geen extra 2FA-code hoeven in te vullen en zet de vraag na 2FA aan/uit.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleTogglePrompt}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition ${
            promptSuppressed
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-200 hover:bg-amber-500/25'
              : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25'
          }`}
        >
          {promptSuppressed ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
          <span>{promptSuppressed ? 'Vraag na 2FA: Uit (klik om aan te zetten)' : 'Vraag na 2FA: Aan'}</span>
        </button>
      </div>

      {/* Biometrics (Fingerprint / Touch ID / Face ID / Windows Hello) */}
      <div className="p-4 rounded-2xl bg-gradient-to-br from-cyan-950/40 to-slate-950 border border-cyan-500/35 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300">
              <Fingerprint className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-black text-white text-xs sm:text-sm">
                Vingerafdruk / Face ID (aanrader tegen openstaande laptop!)
              </h4>
              <p className="text-[11px] text-slate-400">
                {bioSupported
                  ? 'Dit apparaat ondersteunt biometrie. Zodra ingesteld vraagt Manager altijd jouw vinger of gezicht — ook als je laptop open staat.'
                  : 'Geen geschikte vingerafdruk-, Face ID- of Windows Hello-sensor gedetecteerd op dit apparaat/venster.'}
              </p>
            </div>
          </div>
        </div>

        {bioSupported && currentPosUser && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={bioLabel}
              onChange={e => setBioLabel(e.target.value)}
              placeholder="Naam (bijv. MacBook Touch ID)"
              maxLength={40}
              className="flex-1 min-w-[180px] bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="button"
              disabled={bioBusy}
              onClick={handleRegisterBio}
              className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-black flex items-center gap-1.5 transition"
            >
              <Fingerprint className="w-4 h-4" />
              <span>{bioBusy ? 'Bezig...' : 'Vingerafdruk toevoegen'}</span>
            </button>
            {bioCreds.length > 0 && (
              <button
                type="button"
                disabled={bioBusy}
                onClick={handleTestBio}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold border border-slate-700 transition"
              >
                Test
              </button>
            )}
          </div>
        )}

        {bioCreds.length > 0 && (
          <div className="space-y-1.5">
            {bioCreds.map(c => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-cyan-500/25"
              >
                <div className="min-w-0">
                  <div className="font-bold text-cyan-200 truncate">{c.label}</div>
                  <div className="text-[10px] text-slate-500">
                    Ingesteld {new Date(c.createdAt).toLocaleDateString('nl-NL')}
                    {c.lastUsedAt ? ` · Laatst gebruikt ${new Date(c.lastUsedAt).toLocaleDateString('nl-NL')}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveBio(c.id)}
                  className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition shrink-0"
                  title="Vingerafdruk verwijderen"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Current Device Quick Action */}
      <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase text-slate-500">Huidige Apparaat-ID</div>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="font-mono font-bold text-cyan-300 break-all">{deviceId || 'Onbekend'}</span>
            {deviceId && (
              <button
                type="button"
                onClick={handleCopyCurrentId}
                className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                title="Kopieer apparaat-ID"
              >
                {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={handleTrustThisDevice}
          className="px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-black text-xs flex items-center gap-1.5 transition shrink-0"
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Dit apparaat toevoegen</span>
        </button>
      </div>

      {/* Manual Add Form */}
      <form onSubmit={handleAddDevice} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
        <input
          type="text"
          value={newUsername}
          onChange={e => setNewUsername(e.target.value)}
          placeholder="Gebruiker (bijv. joas)"
          className="sm:col-span-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-purple-400"
        />
        <input
          type="text"
          value={newDeviceId}
          onChange={e => setNewDeviceId(e.target.value)}
          placeholder="Apparaat-ID"
          className="sm:col-span-4 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white font-mono placeholder-slate-500 focus:outline-none focus:border-purple-400"
        />
        <input
          type="text"
          value={newLabel}
          onChange={e => setNewLabel(e.target.value)}
          placeholder="Naam / label (opt.)"
          className="sm:col-span-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:outline-none focus:border-purple-400"
        />
        <select
          value={newDays}
          onChange={e => setNewDays(Number(e.target.value) as 1 | 7 | 30)}
          className="sm:col-span-2 bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-2 text-white focus:outline-none focus:border-purple-400"
        >
          <option value={1}>24 uur</option>
          <option value={7}>7 dagen</option>
          <option value={30}>30 dagen</option>
        </select>
        <button
          type="submit"
          className="sm:col-span-2 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black flex items-center justify-center gap-1 transition"
        >
          <Plus className="w-4 h-4" />
          <span>Toevoegen</span>
        </button>
      </form>

      {/* Trusted Devices List */}
      <div className="space-y-2">
        <div className="text-[11px] font-black uppercase tracking-wider text-slate-400">
          Actieve vertrouwde apparaten ({devices.length})
        </div>
        {devices.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            Geen vertrouwde apparaten opgeslagen. Elke keer dat iemand inlogt in Manager wordt 2FA gevraagd.
          </p>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto custom-scroll">
            {devices.map(d => {
              const isCurrent = Boolean(deviceId && d.deviceId && d.deviceId.toLowerCase() === deviceId.toLowerCase());
              return (
                <div
                  key={d.id}
                  className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-black text-white flex items-center gap-2 flex-wrap">
                      <span>{d.label}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                        @{d.username}
                      </span>
                      {isCurrent && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          Dit apparaat
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono truncate mt-0.5">
                      ID: {d.deviceId || 'Lokaal'} · Geldig tot {new Date(d.trustedUntil).toLocaleString('nl-NL')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRevoke(d.id)}
                    className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition shrink-0"
                    title="Vertrouwen intrekken"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
