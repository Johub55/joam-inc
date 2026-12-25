import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { ShieldCheck, AlertCircle, X, Smartphone, Hash, Laptop, BellOff, Fingerprint } from 'lucide-react';
import { showToast } from '../services/appToast';
import { PicoCardLoginPanel } from './PicoCardLoginPanel';
import {
  is2FADeviceTrusted,
  is2FATrustPromptSuppressed,
  set2FATrustPromptSuppressed,
  trust2FADevice
} from '../services/securityPrefs';
import {
  hasBiometricCredential,
  isBiometricsSupported,
  registerBiometricForUser,
  verifyBiometricForUser
} from '../services/biometrics';

interface TwoFactorChallengeModalProps {
  username: string;
  userTitle?: string;
  noticeText?: string;
  cancelLabel?: string;
  onSuccess: () => void;
  onCancel: () => void;
}

export const TwoFactorChallengeModal: React.FC<TwoFactorChallengeModalProps> = ({
  username,
  userTitle,
  noticeText,
  cancelLabel = 'Annuleren',
  onSuccess,
  onCancel
}) => {
  const {
    confirm2FALogin,
    confirm2FALoginWithCard,
    verify2FACodeForUser,
    verify2FACardForUser,
    pending2FALogin,
    deviceId
  } = useApp();

  const [code, setCode] = useState<string>('');
  const [useBackupCode, setUseBackupCode] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [verifying, setVerifying] = useState<boolean>(false);
  const [verifiedAskTrust, setVerifiedAskTrust] = useState<boolean>(false);
  const [deviceLabel, setDeviceLabel] = useState<string>('');
  const [bioSupported, setBioSupported] = useState<boolean>(false);
  const [bioRegistered, setBioRegistered] = useState<boolean>(() => hasBiometricCredential(username));
  const [bioBusy, setBioBusy] = useState<boolean>(false);
  const [bioAutoFailed, setBioAutoFailed] = useState<boolean>(false);
  const autoBioTriggeredRef = React.useRef<string>('');

  const handleBiometricUnlock = React.useCallback(async () => {
    setBioBusy(true);
    setErrorMsg(null);
    setBioAutoFailed(false);
    try {
      const res = await verifyBiometricForUser(username);
      if (res.success) {
        showToast(res.message, 'success');
        onSuccess();
      } else {
        setBioAutoFailed(true);
        setErrorMsg(res.message);
      }
    } finally {
      setBioBusy(false);
    }
  }, [username, onSuccess]);

  React.useEffect(() => {
    let active = true;
    const registered = hasBiometricCredential(username);
    setBioRegistered(registered);
    isBiometricsSupported().then(ok => {
      if (!active) return;
      setBioSupported(ok);
      if (ok && registered && !pending2FALogin && autoBioTriggeredRef.current !== username.toLowerCase()) {
        autoBioTriggeredRef.current = username.toLowerCase();
        // Automatically launch passkey/biometric prompt instead of asking for code
        handleBiometricUnlock();
      }
    });
    return () => { active = false; };
  }, [username, pending2FALogin, handleBiometricUnlock]);

  const handleSetupBiometric = async () => {
    setBioBusy(true);
    try {
      const res = await registerBiometricForUser(username, username, deviceLabel || undefined);
      if (res.success) {
        setBioRegistered(true);
        showToast(res.message, 'success');
        onSuccess();
      } else {
        showToast(res.message, 'warning');
      }
    } finally {
      setBioBusy(false);
    }
  };

  const handleAfterVerified = () => {
    const alreadyTrusted = username ? is2FADeviceTrusted(username, deviceId) : false;
    const suppressed = username ? is2FATrustPromptSuppressed(username) : true;
    const hasBio = hasBiometricCredential(username);
    if (!username || hasBio || alreadyTrusted || suppressed) {
      onSuccess();
      return;
    }
    setVerifiedAskTrust(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = code.trim();
    if (!clean) {
      setErrorMsg('Voer de 6-cijferige Authenticator code of Noodcode in.');
      return;
    }

    setVerifying(true);
    setErrorMsg(null);

    try {
      if (pending2FALogin) {
        const res = await confirm2FALogin(clean);
        if (res.success) {
          showToast('2FA Verificatie geslaagd!', 'success');
          handleAfterVerified();
        } else {
          setErrorMsg(res.message || 'Ongeldige 2FA Authenticator code of Noodcode.');
        }
      } else {
        const isValid = await verify2FACodeForUser(username, clean);
        if (isValid) {
          showToast('2FA Verificatie geslaagd!', 'success');
          handleAfterVerified();
        } else {
          setErrorMsg('Ongeldige 2FA Authenticator code of Noodcode.');
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Fout bij verifiëren van 2FA code.');
    } finally {
      setVerifying(false);
    }
  };

  const handleCard2FA = async (
    uid: string,
    pin: string | undefined,
    style: 'pin' | 'quick'
  ): Promise<{ success: boolean; message: string }> => {
    if (style !== 'pin' || !pin || !pin.trim()) {
      return {
        success: false,
        message: 'Bij 2FA is je pincode verplicht op het pinapparaat!'
      };
    }

    if (pending2FALogin) {
      const res = await confirm2FALoginWithCard(uid, pin);
      if (res.success) {
        handleAfterVerified();
      }
      return res;
    }

    const res = await verify2FACardForUser(username, uid, pin);
    if (res.success) {
      handleAfterVerified();
    }
    return res;
  };

  if (verifiedAskTrust) {
    return (
      <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200 overflow-y-auto">
        <div className="bg-slate-900 border border-emerald-500/40 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-5 text-white my-auto">
          <div className="flex items-center gap-3 pb-3 border-b border-slate-800">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center justify-center">
              <Laptop className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-black text-base text-white">2FA geslaagd!</h3>
              <p className="text-xs text-slate-400">
                Wil je dit apparaat vertrouwen voor <strong className="text-emerald-300">@{username}</strong>?
              </p>
            </div>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            Kies alleen voor vertrouwen als <strong className="text-white">jijzelf</strong> dit apparaat gebruikt. Op een gedeelde kassa of laptop van anderen kies je het beste voor <strong className="text-white">Alleen deze keer</strong>.
          </p>

          <div>
            <label className="text-[11px] font-bold text-slate-400 block mb-1">
              Naam voor dit apparaat (optioneel)
            </label>
            <input
              type="text"
              value={deviceLabel}
              onChange={e => setDeviceLabel(e.target.value)}
              placeholder="Bijv. Joas MacBook Thuis"
              maxLength={40}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
            />
          </div>

          <div className="space-y-2">
            {bioSupported && !bioRegistered && (
              <button
                type="button"
                disabled={bioBusy}
                onClick={handleSetupBiometric}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-purple-600 hover:from-cyan-500 hover:to-purple-500 disabled:opacity-60 text-white font-black text-xs flex items-center justify-center gap-2 transition shadow-lg"
              >
                <Fingerprint className="w-4 h-4" />
                <span>{bioBusy ? 'Sensor openen...' : 'Vingerafdruk / Face ID instellen (aanrader!)'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onSuccess()}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs transition"
            >
              Nee, alleen deze keer (veiligste keuze)
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  trust2FADevice(username, 1, deviceLabel);
                  showToast('Dit apparaat wordt 24 uur vertrouwd voor 2FA.', 'info');
                  onSuccess();
                }}
                className="py-2.5 rounded-xl bg-slate-800 hover:bg-purple-600/30 border border-slate-700 hover:border-purple-400 text-slate-200 font-bold text-xs transition"
              >
                Vertrouw 24 uur
              </button>
              <button
                type="button"
                onClick={() => {
                  trust2FADevice(username, 7, deviceLabel);
                  showToast('Dit apparaat wordt 7 dagen vertrouwd voor 2FA.', 'info');
                  onSuccess();
                }}
                className="py-2.5 rounded-xl bg-slate-800 hover:bg-purple-600/30 border border-slate-700 hover:border-purple-400 text-slate-200 font-bold text-xs transition"
              >
                Vertrouw 7 dagen
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                set2FATrustPromptSuppressed(username, true);
                showToast('Oké, we vragen dit niet meer op dit apparaat. (Te resetten in Ops.)', 'info');
                onSuccess();
              }}
              className="w-full py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-200 font-bold text-[11px] flex items-center justify-center gap-1.5 transition"
            >
              <BellOff className="w-3.5 h-3.5" />
              <span>Niet meer vragen op dit apparaat</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200 overflow-y-auto">
      <div className="bg-slate-900 border border-purple-500/40 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4 text-white my-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/20 text-purple-400 border border-purple-500/30 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-base text-white flex items-center gap-2">
                <span>2FA Tweestapsverificatie</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 font-mono border border-purple-500/30">
                  Beveiligd
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                Verifiëren als <strong className="text-purple-300">@{username}</strong> {userTitle ? `(${userTitle})` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition"
            title={cancelLabel}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {noticeText && (
          <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200 font-semibold">
            {noticeText}
          </div>
        )}

        {bioSupported && bioRegistered && !pending2FALogin && (
          <div className="space-y-2">
            <button
              type="button"
              disabled={bioBusy}
              onClick={handleBiometricUnlock}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 disabled:opacity-60 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg transition"
            >
              <Fingerprint className={`w-5 h-5 ${bioBusy ? 'animate-pulse' : ''}`} />
              <span>
                {bioBusy
                  ? 'Passkey wordt gecontroleerd...'
                  : bioAutoFailed
                  ? 'Probeer Passkey / Vingerafdruk opnieuw'
                  : 'Ontgrendel met Passkey / Vingerafdruk'}
              </span>
            </button>
            <div className="flex items-center gap-2.5">
              <div className="flex-1 h-px bg-slate-800" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                of met 2FA code
              </span>
              <div className="flex-1 h-px bg-slate-800" />
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="p-3 bg-purple-950/40 border border-purple-500/30 rounded-2xl text-xs text-purple-200 space-y-1">
            <span className="font-bold flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-purple-400 shrink-0" />
              {useBackupCode
                ? 'Voer je Noodcode in (bijv. WD-8492-1042):'
                : 'Open je Authenticator App:'}
            </span>
            <p className="text-slate-300 text-[11px] leading-relaxed">
              {useBackupCode
                ? 'Gebruik één van je opgeslagen 8-cijferige Noodcodes om verder te gaan.'
                : 'Voer de huidige 6-cijferige code in of gebruik je pas + pincode hieronder.'}
            </p>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-300 mb-1.5 flex justify-between items-center">
              <span>{useBackupCode ? '8-Cijferige Noodcode' : '6-Cijferige Authenticator Code'}</span>
              <button
                type="button"
                onClick={() => {
                  setUseBackupCode(!useBackupCode);
                  setCode('');
                  setErrorMsg(null);
                }}
                className="text-[11px] text-purple-400 hover:text-purple-300 underline"
              >
                {useBackupCode ? 'Gebruik Authenticator code' : 'Gebruik Noodcode'}
              </button>
            </label>

            <div className="relative">
              <input
                type="text"
                value={code}
                onChange={e => setCode(e.target.value.toUpperCase())}
                placeholder={useBackupCode ? 'WD-8492-1042' : '123456'}
                maxLength={useBackupCode ? 12 : 7}
                autoFocus
                className="w-full bg-slate-950 border border-purple-500/40 rounded-xl px-4 py-3 text-center text-xl font-mono tracking-widest text-white focus:outline-none focus:border-purple-400 focus:ring-2 focus:ring-purple-500/30"
              />
              <Hash className="w-5 h-5 text-slate-500 absolute left-3 top-3.5" />
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 py-2.5 rounded-xl font-bold text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
            >
              {cancelLabel}
            </button>

            <button
              type="submit"
              disabled={verifying || !code.trim()}
              className="flex-1 py-2.5 rounded-xl font-black text-xs bg-purple-600 hover:bg-purple-500 text-white transition shadow-lg shadow-purple-600/20 disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{verifying ? 'Verifiëren...' : 'Verifieer'}</span>
            </button>
          </div>
        </form>

        {/* Inline Pas + Pincode (exact zoals bij regulier inloggen) */}
        <div className="flex items-center gap-2.5 pt-1">
          <div className="flex-1 h-px bg-slate-800" />
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            of met Pas + Pincode
          </span>
          <div className="flex-1 h-px bg-slate-800" />
        </div>

        <PicoCardLoginPanel
          mode="pos"
          compact
          inlineStrip
          forcePinOnly
          onCustomCardAuth={handleCard2FA}
        />
      </div>
    </div>
  );
};
