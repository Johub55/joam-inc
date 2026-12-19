import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { AudioFX } from '../../services/audio';
import { showToast } from '../../services/appToast';
import { Printer, ShieldAlert, Check, X } from 'lucide-react';

export const StaffPrintApprovalNotifier: React.FC = () => {
  const {
    pendingPrintApprovals,
    approvePrintJob,
    rejectPrintJob,
    currentPosUser,
    managerOverride,
  } = useApp();

  const [lastNotifiedId, setLastNotifiedId] = useState<string>('');
  const [busyId, setBusyId] = useState<string>('');

  const isStaff = Boolean(
    managerOverride ||
      (currentPosUser &&
        currentPosUser.username !== 'bestel_kassa' &&
        currentPosUser.username !== 'gast')
  );

  const activeJob = pendingPrintApprovals.length > 0 ? pendingPrintApprovals[0] : null;

  useEffect(() => {
    if (isStaff && activeJob && activeJob.jobId !== lastNotifiedId) {
      setLastNotifiedId(activeJob.jobId);
      try {
        AudioFX.bell();
      } catch {}
    }
  }, [isStaff, activeJob, lastNotifiedId]);

  if (!isStaff || !activeJob) return null;

  const handleApprove = async () => {
    setBusyId(activeJob.jobId);
    try {
      const res = await approvePrintJob(activeJob.jobId);
      showToast(res.message, res.success ? 'success' : 'error');
    } finally {
      setBusyId('');
    }
  };

  const handleReject = async () => {
    setBusyId(activeJob.jobId);
    try {
      await rejectPrintJob(activeJob.jobId);
      showToast('Printverzoek geweigerd.', 'info');
    } finally {
      setBusyId('');
    }
  };

  const isCustom = activeJob.jobType === 'custom' || Boolean(activeJob.customReceipt);
  const itemCount = activeJob.order
    ? activeJob.order.items.reduce((sum, it) => sum + (it.qty || 1), 0)
    : activeJob.customReceipt?.lines?.length || 0;

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:right-auto sm:bottom-6 sm:left-6 z-[10040] max-w-md sm:w-full">
      <div className="bg-slate-900 border-2 border-amber-400 rounded-3xl shadow-2xl overflow-hidden p-5 text-slate-100 flex flex-col gap-3 ring-4 ring-amber-400/20">
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-300 border border-amber-400/40 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-black text-xs sm:text-sm text-amber-300 uppercase tracking-wide">
                  Print Goedkeuring Nodig
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-200 font-mono font-bold">
                  {isCustom ? 'Custom Bon' : `Bon #${activeJob.orderNo}`}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Anti-spam controle voor apparaat{' '}
                <strong className="text-slate-200 font-mono">
                  {(activeJob.requestedByDeviceId || 'onbekend').slice(0, 12)}
                </strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busyId === activeJob.jobId}
            onClick={handleReject}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800"
            title="Weigeren"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800 text-xs space-y-1.5">
          <div className="text-amber-300 font-bold flex items-center gap-1.5">
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>{activeJob.approvalReason || 'Verdacht of lang printverzoek'}</span>
          </div>
          <div className="text-slate-300 flex items-center justify-between text-[11px]">
            <span>
              Aanvrager: <strong>{activeJob.requestedBy || 'Klant'}</strong>
            </span>
            <span className="font-mono text-slate-400">
              {isCustom ? `${itemCount} regel(s)` : `${itemCount} item(s)`}
            </span>
          </div>

          {activeJob.order && activeJob.order.items.length > 0 && (
            <div className="pt-1.5 border-t border-slate-800/80 text-[10px] text-slate-400 max-h-20 overflow-y-auto space-y-0.5">
              {activeJob.order.items.slice(0, 6).map((it, i) => (
                <div key={i} className="truncate">
                  {it.qty}× {it.name}
                </div>
              ))}
              {activeJob.order.items.length > 6 && (
                <div className="text-slate-500 italic">
                  + nog {activeJob.order.items.length - 6} andere regels...
                </div>
              )}
            </div>
          )}

          {isCustom && activeJob.customReceipt && (
            <div className="pt-1.5 border-t border-slate-800/80 text-[10px] text-slate-400 max-h-20 overflow-y-auto">
              <div className="font-bold text-slate-200 truncate">
                {activeJob.customReceipt.title || 'Zonder titel'}
              </div>
              {activeJob.customReceipt.lines.slice(0, 3).map((l, i) => (
                <div key={i} className="truncate">
                  {l.text || l.rightText || (l.type === 'separator' ? '---' : '')}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={busyId === activeJob.jobId}
            onClick={handleReject}
            className="px-4 min-h-[42px] rounded-xl bg-slate-800 hover:bg-rose-600 hover:text-white text-rose-400 text-xs font-bold transition border border-slate-700 hover:border-rose-500 flex items-center gap-1.5"
          >
            <X className="w-4 h-4" />
            <span>Weigeren</span>
          </button>
          <button
            type="button"
            disabled={busyId === activeJob.jobId}
            onClick={handleApprove}
            className="flex-1 min-h-[42px] rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 text-xs font-black transition shadow-lg shadow-amber-400/20 flex items-center justify-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>Accepteren &amp; Printen</span>
          </button>
        </div>

        {pendingPrintApprovals.length > 1 && (
          <p className="text-[11px] text-center text-slate-400 tabular-nums">
            Nog {pendingPrintApprovals.length - 1} ander(e) printverzoek(en) in de wachtrij
          </p>
        )}
      </div>
    </div>
  );
};
