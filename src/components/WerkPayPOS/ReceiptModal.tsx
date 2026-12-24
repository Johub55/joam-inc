import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { euro } from '../../services/store';
import { showToast } from '../../services/appToast';
import { RECEIPT_SIZE_PRESETS, ReceiptSizeId, receiptPrinter, resolveOrderTrackingUrl } from '../../services/receiptPrinter';
import { BarcodeGraphic } from './BarcodeGraphic';
import { QrCodeGraphic } from './QrCodeGraphic';
import { Printer, X, CheckCircle2, Clock, Usb, Bluetooth, Cable, Receipt, Zap, Lock, Wifi, Gift } from 'lucide-react';

export const ReceiptModal: React.FC = () => {
  const {
    activeReceiptOrder,
    setActiveReceiptOrder,
    activeCustomReceipt,
    setActiveCustomReceipt,
    setTrackedOrderNo,
    receiptPrinterConfig,
    currentPosUser,
    printerConnectionInfo,
    activePrinterHost,
    canAccountPrint,
    printOrderSmart,
    printCustomReceiptSmart,
    printGiftCardReceipt,
    giftCards,
    scanAndSyncPrinterHost,
    deviceId
  } = useApp();

  const isJoas = currentPosUser?.username?.trim().toLowerCase() === 'joas';
  const [printerBusy, setPrinterBusy] = useState<boolean>(false);
  const lastAutoPrintedOrderRef = useRef<number | null>(null);

  const receiptSize = receiptPrinterConfig.receiptSize || '80mm';
  const preset = RECEIPT_SIZE_PRESETS[receiptSize] || RECEIPT_SIZE_PRESETS['80mm'];
  const caps = receiptPrinter.getCapabilities();
  const receiptStyle = receiptPrinterConfig.receiptStyle || 'compact';
  const isUltra = receiptStyle === 'ultra_compact';
  const isNormal = receiptStyle === 'normal';
  const isNarrow = receiptSize === '44mm';
  const isCompactRoll = receiptSize === '44mm' || receiptSize === '58mm';
  const isA4 = receiptSize === 'a4';

  const allowedToPrint = activeReceiptOrder
    ? canAccountPrint(currentPosUser, activeReceiptOrder.paymentMethod)
    : false;

  const orderGiftCards = React.useMemo(() => {
    if (!activeReceiptOrder?.items?.length) return [];
    const results: Array<{
      code: string;
      current_balance: number;
      initial_balance: number;
      recipient_name?: string;
      sender_name?: string;
      message?: string;
    }> = [];
    const seen = new Set<string>();
    for (const item of activeReceiptOrder.items) {
      const note = String(item.itemNote || '');
      const codeMatch = note.match(/Code:\s*(GC-[A-Z0-9-]+)/i);
      const isGiftLine = Boolean(codeMatch) || /cadeaukaart/i.test(String(item.name || ''));
      if (!isGiftLine) continue;
      const code = (codeMatch?.[1] || '').toUpperCase();
      if (!code || seen.has(code)) continue;
      seen.add(code);
      const matched = giftCards.find(g => g.code.toUpperCase() === code);
      const voorMatch = note.match(/Voor:\s*([^·|]+)/i);
      const vanMatch = note.match(/Van:\s*([^·|]+)/i);
      const amount = Number(item.price || 0);
      results.push({
        code,
        current_balance: matched ? Number(matched.current_balance) : amount,
        initial_balance: matched ? Number(matched.initial_balance || matched.current_balance) : amount,
        recipient_name: matched?.recipient_name || (voorMatch?.[1]?.trim() || undefined),
        sender_name: matched?.sender_name || (vanMatch?.[1]?.trim() || undefined),
        message: matched?.notes || `Gekocht bij bestelling #${activeReceiptOrder.no}`
      });
    }
    return results;
  }, [activeReceiptOrder, giftCards]);

  const scheduleSeparateGiftCards = React.useCallback((cards: typeof orderGiftCards) => {
    cards.forEach((gc, idx) => {
      window.setTimeout(() => {
        printGiftCardReceipt(gc, { openPreviewOnFallback: false }).catch(() => {});
      }, 1400 * (idx + 1));
    });
  }, [printGiftCardReceipt]);

  useEffect(() => {
    if (!activeReceiptOrder) return;
    if (!receiptPrinterConfig.autoPrintOnOrder || !allowedToPrint) return;
    if (lastAutoPrintedOrderRef.current === activeReceiptOrder.no) return;
    const isRecentOrder =
      !activeReceiptOrder.timestamp ||
      Math.abs(Date.now() - activeReceiptOrder.timestamp) < 30_000;
    if (!isRecentOrder) return;
    lastAutoPrintedOrderRef.current = activeReceiptOrder.no;

    if (!isA4 && activePrinterHost) {
      printOrderSmart(activeReceiptOrder)
        .then((res) => {
          if (res.success) {
            showToast(res.message, 'success');
            if (orderGiftCards.length > 0) {
              scheduleSeparateGiftCards(orderGiftCards);
            }
          } else if (res.mode === 'awaiting_approval') {
            showToast(res.message, 'warning');
          } else if (receiptPrinterConfig.printMode === 'browser') {
            window.print();
          }
        })
        .catch(() => {});
    } else if (receiptPrinterConfig.printMode === 'browser') {
      const t = window.setTimeout(() => {
        try {
          window.print();
        } catch {}
      }, 250);
      return () => window.clearTimeout(t);
    }
  }, [
    activeReceiptOrder,
    receiptPrinterConfig,
    allowedToPrint,
    activePrinterHost,
    printOrderSmart,
    isA4,
    orderGiftCards,
    scheduleSeparateGiftCards
  ]);

  if (!activeReceiptOrder && !activeCustomReceipt) return null;

  if (!activeReceiptOrder && activeCustomReceipt) {
    const customSize = (activeCustomReceipt.receiptSize || receiptSize || '80mm') as ReceiptSizeId;
    const customPreset = RECEIPT_SIZE_PRESETS[customSize] || RECEIPT_SIZE_PRESETS['80mm'];
    const customCompact = customSize === '44mm' || customSize === '58mm';
    const customA4 = customSize === 'a4';

    const handleThermalCustomPrint = async () => {
      setPrinterBusy(true);
      try {
        const res = await printCustomReceiptSmart(activeCustomReceipt);
        showToast(res.message, res.success ? 'success' : 'info');
      } catch (e: any) {
        showToast(e?.message || 'Printen mislukt.', 'error');
      } finally {
        setPrinterBusy(false);
      }
    };

    return (
      <div className="fixed inset-0 z-[10050] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
        <style>{`@page { size: ${customPreset.pageCssSize}; margin: ${customA4 ? '12mm' : '1mm'}; }`}</style>
        <div
          className={`bg-slate-900 border border-slate-700 rounded-3xl w-full ${
            customA4 ? 'max-w-2xl' : 'max-w-md'
          } max-h-[94vh] overflow-hidden shadow-2xl flex flex-col`}
        >
          <div className="no-print px-4 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-300 font-bold text-xs">
              <Printer className="w-4 h-4 shrink-0" />
              <span>{activeCustomReceipt.title || 'Bon Printen'}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveCustomReceipt(null)}
              className="w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 flex items-center justify-center text-xs"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto bg-slate-800/40 p-3 sm:p-4 flex justify-center">
            <div
              style={
                {
                  maxWidth: `${customPreset.previewMaxWidthPx}px`,
                  '--wd-receipt-print-width': `${customPreset.printableWidthMm}mm`,
                } as React.CSSProperties
              }
              className={`printable-receipt-sheet w-full bg-white text-slate-950 font-mono shadow-xl select-text rounded-lg ${
                customSize === '44mm'
                  ? 'p-2.5 text-[10px] leading-tight'
                  : customCompact
                  ? 'p-3 text-[11px] leading-snug'
                  : customA4
                  ? 'p-7 text-sm leading-relaxed'
                  : 'p-4 text-xs leading-snug'
              }`}
            >
              {(activeCustomReceipt.showTitle || activeCustomReceipt.showTimestamp) && (
                <div className="text-center pb-2 mb-2 border-b border-dashed border-slate-300 space-y-0.5">
                  {activeCustomReceipt.showTitle && activeCustomReceipt.title && (
                    <h2 className={`font-black uppercase break-words ${customA4 ? 'text-lg' : customCompact ? 'text-xs' : 'text-sm'}`}>
                      {activeCustomReceipt.title}
                    </h2>
                  )}
                  {activeCustomReceipt.showTitle && activeCustomReceipt.subtitle && (
                    <p className="text-[10px] text-slate-600">{activeCustomReceipt.subtitle}</p>
                  )}
                  {activeCustomReceipt.showTimestamp && (
                    <p className="text-[10px] text-slate-500 tabular-nums">
                      {new Date(activeCustomReceipt.createdAt || Date.now()).toLocaleDateString('nl-NL')}{' '}
                      {new Date(activeCustomReceipt.createdAt || Date.now()).toLocaleTimeString('nl-NL', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                {activeCustomReceipt.lines.map((line) => {
                  if (line.type === 'separator') {
                    return <div key={line.id} className="border-b border-dashed border-slate-400 my-1.5" />;
                  }
                  if (line.type === 'spacer') {
                    return <div key={line.id} className="h-3" />;
                  }
                  if (line.type === 'barcode') {
                    return (
                      <BarcodeGraphic
                        key={line.id}
                        code={line.text || ''}
                        compact={customCompact}
                      />
                    );
                  }
                  if (line.type === 'qr') {
                    return (
                      <QrCodeGraphic
                        key={line.id}
                        data={line.text || ''}
                        label={line.rightText}
                        align={line.align || 'center'}
                        size={customCompact ? 104 : 136}
                      />
                    );
                  }
                  if (line.type === 'two_col') {
                    return (
                      <div key={line.id} className={`flex justify-between gap-2 ${line.bold ? 'font-black' : ''}`}>
                        <span className="break-words min-w-0">{line.text || '\u00A0'}</span>
                        <span className="shrink-0 text-right tabular-nums">{line.rightText || ''}</span>
                      </div>
                    );
                  }
                  const alignCls =
                    line.align === 'center' ? 'text-center' : line.align === 'right' ? 'text-right' : 'text-left';
                  return (
                    <div
                      key={line.id}
                      className={`${alignCls} ${line.bold || line.large ? 'font-black' : ''} ${
                        line.large ? (customCompact ? 'text-sm' : 'text-base') : ''
                      } whitespace-pre-wrap break-words`}
                    >
                      {line.text || '\u00A0'}
                    </div>
                  );
                })}
              </div>

              {activeCustomReceipt.showFooter && activeCustomReceipt.footerText && (
                <div className="text-center pt-2 mt-2 border-t border-dashed border-slate-300 text-[10px] text-slate-600">
                  {activeCustomReceipt.footerText}
                </div>
              )}
            </div>
          </div>

          <div className="no-print p-3.5 sm:p-4 bg-slate-950 border-t border-slate-800 space-y-2.5 text-xs">
            <div className="flex gap-2">
              {activePrinterHost && !customA4 && (
                <button
                  type="button"
                  disabled={printerBusy}
                  onClick={handleThermalCustomPrint}
                  className="flex-1 py-2.5 rounded-xl text-xs font-black bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center justify-center gap-1.5 transition"
                >
                  <Zap className="w-4 h-4" />
                  <span>Direct Printen op Bonprinter</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 flex items-center justify-center gap-1.5 transition"
              >
                <Printer className="w-4 h-4" />
                <span>Printen / PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveCustomReceipt(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              >
                Sluiten
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!activeReceiptOrder) return null;

  const showHeader = receiptPrinterConfig.showHeader !== false;
  const showFooter = receiptPrinterConfig.showFooter !== undefined ? receiptPrinterConfig.showFooter : isNormal;
  const showOrderType = receiptPrinterConfig.showOrderType !== false;
  const showItemNotes = receiptPrinterConfig.showItemNotes !== false;
  const showCustomerInfo = receiptPrinterConfig.showCustomerInfo !== false;
  const showPaymentDetails = receiptPrinterConfig.showPaymentDetails !== undefined ? receiptPrinterConfig.showPaymentDetails : isNormal;

  const handlePrintSystem = () => {
    window.print();
  };

  const handleConnectSerial = async () => {
    setPrinterBusy(true);
    try {
      const info = await receiptPrinter.connectSerial(receiptPrinterConfig.baudRate || 9600, {
        dataBits: receiptPrinterConfig.serialDataBits || 8,
        flowControl: receiptPrinterConfig.serialFlowControl || 'none'
      });
      await scanAndSyncPrinterHost(false);
      showToast(`USB-Serieel verbonden (${info.deviceName})`, 'success');
    } catch (e: any) {
      if (!String(e?.message || '').toLowerCase().includes('no port selected')) {
        showToast(e?.message || 'Kon USB-Serieel printer niet verbinden.', 'error');
      }
    } finally {
      setPrinterBusy(false);
    }
  };

  const handleConnectUsb = async () => {
    setPrinterBusy(true);
    try {
      const info = await receiptPrinter.connectUsb();
      await scanAndSyncPrinterHost(false);
      showToast(`USB Bonprinter verbonden (${info.deviceName})`, 'success');
    } catch (e: any) {
      if (!String(e?.message || '').toLowerCase().includes('no device selected')) {
        showToast(e?.message || 'Kon WebUSB printer niet verbinden.', 'error');
      }
    } finally {
      setPrinterBusy(false);
    }
  };

  const handleConnectBle = async () => {
    setPrinterBusy(true);
    try {
      const info = await receiptPrinter.connectBle();
      await scanAndSyncPrinterHost(false);
      showToast(`Bluetooth Bonprinter verbonden (${info.deviceName})`, 'success');
    } catch (e: any) {
      if (!String(e?.message || '').toLowerCase().includes('cancelled')) {
        showToast(e?.message || 'Kon Bluetooth printer niet verbinden.', 'error');
      }
    } finally {
      setPrinterBusy(false);
    }
  };

  const handleConnectNetwork = async () => {
    const host = receiptPrinterConfig.networkHost || '192.168.192.168';
    const port = receiptPrinterConfig.networkPort || 9100;
    setPrinterBusy(true);
    try {
      const info = await receiptPrinter.connectNetwork(
        host,
        port,
        receiptPrinterConfig.networkBridgeUrl || 'http://127.0.0.1:9109'
      );
      await scanAndSyncPrinterHost(false);
      showToast(`Verbonden met ${info.deviceName}`, 'success');
    } catch (e: any) {
      showToast(e?.message || `Kan ${host}:${port} niet bereiken.`, 'error');
    } finally {
      setPrinterBusy(false);
    }
  };

  const handleDisconnectPrinter = async () => {
    await receiptPrinter.disconnect();
    await scanAndSyncPrinterHost(false);
    showToast('Bonprinter losgekoppeld.', 'info');
  };

  const handleSmartPrint = async () => {
    setPrinterBusy(true);
    try {
      const res = await printOrderSmart(activeReceiptOrder);
      if (res.success) {
        showToast(res.message, 'success');
        if (orderGiftCards.length > 0) {
          scheduleSeparateGiftCards(orderGiftCards);
          showToast(
            `${orderGiftCards.length} cadeaukaart${orderGiftCards.length > 1 ? 'en worden' : ' wordt'} apart geprint.`,
            'info'
          );
        }
      } else if (res.mode === 'blocked' || res.mode === 'awaiting_approval') {
        showToast(res.message, 'warning');
      } else {
        showToast(res.message, 'info');
      }
    } catch (e: any) {
      showToast(e?.message || 'Printen mislukt.', 'error');
    } finally {
      setPrinterBusy(false);
    }
  };

  const handlePrintGiftCardsOnly = async () => {
    if (orderGiftCards.length === 0) return;
    setPrinterBusy(true);
    try {
      if (orderGiftCards.length === 1) {
        await printGiftCardReceipt(orderGiftCards[0], { openPreviewOnFallback: true });
      } else {
        for (let i = 0; i < orderGiftCards.length; i++) {
          const gc = orderGiftCards[i];
          if (i > 0) {
            await new Promise(resolve => window.setTimeout(resolve, 1400));
          }
          await printGiftCardReceipt(gc, { openPreviewOnFallback: i === 0 && !activePrinterHost });
        }
      }
    } finally {
      setPrinterBusy(false);
    }
  };

  const handleTrackLive = () => {
    const num = activeReceiptOrder.no;
    setActiveReceiptOrder(null);
    setTrackedOrderNo(num);
  };

  const isRemoteHost = Boolean(activePrinterHost && activePrinterHost.deviceId !== deviceId);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <style>{`@page { size: ${preset.pageCssSize}; margin: ${isA4 ? '12mm' : '1mm'}; }`}</style>

      <div
        className={`bg-slate-900 border border-slate-700 rounded-3xl w-full ${
          isA4 ? 'max-w-2xl' : 'max-w-md'
        } max-h-[94vh] overflow-hidden shadow-2xl flex flex-col transition-all`}
      >
        {/* Top bar */}
        <div className="no-print px-4 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {!activeReceiptOrder.timestamp || Math.abs(Date.now() - activeReceiptOrder.timestamp) < 60_000
                ? `Bestelling Geslaagd · Bon #${activeReceiptOrder.no}`
                : `Bon Bekijken & Herprinten · Bon #${activeReceiptOrder.no}`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveReceiptOrder(null)}
            className="w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 flex items-center justify-center text-xs"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Joas Read-only Profile Bar */}
        {isJoas && (
          <div className="no-print px-4 py-2 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between gap-2 text-[11px] flex-wrap">
            <span className="font-bold text-slate-300 flex items-center gap-1.5">
              <Receipt className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                {preset.shortLabel} · {isUltra ? 'Extra Kort' : isNormal ? 'Uitgebreid' : 'Compact'}
              </span>
              {activePrinterHost && (
                <>
                  <span className="text-slate-600">·</span>
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <Wifi className="w-3 h-3" />
                    {isRemoteHost ? activePrinterHost.deviceLabel : 'Lokaal verbonden'}
                  </span>
                </>
              )}
            </span>
            <span className="text-[10px] text-slate-400 flex items-center gap-1 font-semibold">
              <Lock className="w-3 h-3 text-amber-400" />
              <span>Alleen Joas</span>
            </span>
          </div>
        )}

        {/* Live Paper Preview */}
        <div className="flex-1 overflow-y-auto bg-slate-800/40 p-3 sm:p-4 flex justify-center">
          <div
            style={
              {
                maxWidth: `${preset.previewMaxWidthPx}px`,
                '--wd-receipt-print-width': `${preset.printableWidthMm}mm`,
              } as React.CSSProperties
            }
            className={`printable-receipt-sheet w-full bg-white text-slate-900 font-mono shadow-xl select-text rounded-lg ${
              isUltra || isNarrow
                ? 'p-2.5 text-[10px] leading-tight'
                : isCompactRoll
                ? 'p-3 text-[11px] leading-snug'
                : isA4
                ? 'p-7 text-sm leading-relaxed'
                : 'p-4 text-xs leading-snug'
            }`}
          >
            {isUltra ? (
              showHeader && (
                <div className="pb-1.5 border-b border-dashed border-slate-400 flex items-start justify-between font-black gap-1.5">
                  <span className="uppercase break-words min-w-0">
                    {activeReceiptOrder.paymentMeta?.brandName || 'WERKDONALDS'} #{activeReceiptOrder.no}
                  </span>
                  <span className="text-[10px] font-bold shrink-0">
                    {showOrderType
                      ? activeReceiptOrder.orderType === 'dine_in'
                        ? 'OPETEN'
                        : activeReceiptOrder.orderType === 'delivery'
                        ? 'BEZORG'
                        : 'MEENEMEN'
                      : activeReceiptOrder.time}
                  </span>
                </div>
              )
            ) : (
              <>
                {showHeader && (
                  <div className="text-center pb-2 border-b border-dashed border-slate-300">
                    <h2 className={`font-extrabold tracking-wider uppercase ${isA4 ? 'text-lg' : isNarrow ? 'text-xs' : 'text-sm'}`}>
                      {activeReceiptOrder.paymentMeta?.brandName || 'WERKDONALDS'}
                    </h2>
                    {isNormal && receiptPrinterConfig.headerSubtitle && (
                      <p className="text-[10px] text-slate-500">{receiptPrinterConfig.headerSubtitle}</p>
                    )}
                    <p className="text-[10px] text-slate-500">
                      {activeReceiptOrder.time} · {new Date().toLocaleDateString('nl-NL')}
                    </p>
                  </div>
                )}

                <div className="py-1.5 border-b border-dashed border-slate-300 flex justify-between items-center font-bold gap-1 flex-wrap">
                  <span className={`${isA4 ? 'text-base' : isNarrow ? 'text-xs' : 'text-sm'} text-slate-950`}>
                    BON #{activeReceiptOrder.no}
                  </span>
                  {showOrderType && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 border border-slate-200">
                      {activeReceiptOrder.orderType === 'dine_in'
                        ? 'Opeten'
                        : activeReceiptOrder.orderType === 'delivery'
                        ? 'Bezorg'
                        : 'Meenemen'}
                    </span>
                  )}
                </div>
              </>
            )}

            {showCustomerInfo && (
              activeReceiptOrder.orderType === 'delivery' && activeReceiptOrder.paymentMeta?.deliveryInfo ? (
                <div className="py-1.5 text-[10px] text-slate-700 space-y-0.5 border-b border-dashed border-slate-200">
                  <div>
                    Bezorgen: <strong className="text-slate-950">{activeReceiptOrder.paymentMeta.deliveryInfo.name}</strong>
                  </div>
                  <div>
                    Adres:{' '}
                    <strong className="text-slate-950">
                      {activeReceiptOrder.paymentMeta.deliveryInfo.street}{' '}
                      {activeReceiptOrder.paymentMeta.deliveryInfo.houseNumber || ''}
                    </strong>
                  </div>
                  {(activeReceiptOrder.paymentMeta.deliveryInfo.postalCode ||
                    activeReceiptOrder.paymentMeta.deliveryInfo.city) && (
                    <div>
                      Plaats:{' '}
                      {[
                        activeReceiptOrder.paymentMeta.deliveryInfo.postalCode,
                        activeReceiptOrder.paymentMeta.deliveryInfo.city
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    </div>
                  )}
                  {activeReceiptOrder.paymentMeta.deliveryInfo.phone && (
                    <div>Tel: {activeReceiptOrder.paymentMeta.deliveryInfo.phone}</div>
                  )}
                  {activeReceiptOrder.paymentMeta.deliveryInfo.note && (
                    <div className="italic text-slate-600">
                      ↳ {activeReceiptOrder.paymentMeta.deliveryInfo.note}
                    </div>
                  )}
                </div>
              ) : activeReceiptOrder.identifier ? (
                <div className="py-1 text-[10px] text-slate-700">
                  Klant: <strong className="text-slate-950">{activeReceiptOrder.identifier}</strong>
                </div>
              ) : null
            )}

            {/* Items */}
            <div className={`${isUltra ? 'py-1.5 space-y-0.5' : 'py-2 space-y-1'} border-b border-dashed border-slate-300`}>
              {activeReceiptOrder.items.map((item, idx) => (
                <div key={idx}>
                  <div className="flex justify-between font-bold gap-2">
                    <span className="break-words">{item.qty}x {item.name}</span>
                    <span className="shrink-0">{euro(item.price * item.qty)}</span>
                  </div>
                  {showItemNotes && item.itemNote && (
                    <div className="text-[10px] text-slate-500 pl-2 italic break-words">
                      ↳ {item.itemNote}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Total */}
            <div className={isUltra ? 'pt-1.5 space-y-0.5' : 'py-2 space-y-1'}>
              {activeReceiptOrder.discount > 0 && (
                <div className="flex justify-between text-rose-600 font-bold">
                  <span>Korting</span>
                  <span>-{euro(activeReceiptOrder.discount)}</span>
                </div>
              )}
              <div className={`flex justify-between font-black ${isUltra ? 'text-xs' : isA4 ? 'text-lg' : 'text-sm'}`}>
                <span>TOTAAL</span>
                <span>{euro(activeReceiptOrder.total)}</span>
              </div>
            </div>

            {showPaymentDetails && (
              <div className="pt-1.5 border-t border-slate-200 text-[10px] text-slate-600 space-y-0.5">
                <div className="flex justify-between gap-2">
                  <span>Betaald:</span>
                  <strong className="uppercase text-slate-900">
                    {activeReceiptOrder.paymentMethod === 'workpay'
                      ? 'WerkPay'
                      : activeReceiptOrder.paymentMethod === 'cash'
                      ? 'Contant'
                      : 'Cadeaubon'}
                  </strong>
                </div>
                {activeReceiptOrder.paymentMeta?.account && (
                  <div className="flex justify-between gap-2">
                    <span>Rekening:</span>
                    <span>@{activeReceiptOrder.paymentMeta.account}</span>
                  </div>
                )}
                {activeReceiptOrder.paymentMeta?.balance_after !== undefined && (
                  <div className="flex justify-between gap-2">
                    <span>Saldo:</span>
                    <span>{euro(activeReceiptOrder.paymentMeta.balance_after)}</span>
                  </div>
                )}
                {activeReceiptOrder.paymentMeta?.change > 0 && (
                  <div className="flex justify-between gap-2">
                    <span>Wisselgeld:</span>
                    <span>{euro(activeReceiptOrder.paymentMeta.change)}</span>
                  </div>
                )}
              </div>
            )}

            {receiptPrinterConfig.showOrderQr !== false && (
              <div className="pt-2 border-t border-dashed border-slate-300 mt-1.5 flex flex-col items-center gap-1">
                <QrCodeGraphic
                  data={resolveOrderTrackingUrl(
                    activeReceiptOrder.no,
                    activeReceiptOrder.total,
                    receiptPrinterConfig.orderQrText
                  )}
                  size={isCompactRoll ? 96 : 120}
                  align="center"
                />
                <div className="text-[9px] font-bold text-slate-600 text-center">
                  Scan voor bon &amp; live status
                </div>
              </div>
            )}

            {showFooter && receiptPrinterConfig.footerText && (
              <div className="text-center pt-1.5 border-t border-dashed border-slate-300 mt-1.5 text-[10px] text-slate-500">
                {receiptPrinterConfig.footerText}
              </div>
            )}
          </div>
        </div>

        {/* Action Bar */}
        <div className="no-print p-3.5 sm:p-4 bg-slate-950 border-t border-slate-800 space-y-2.5 text-xs">
          {isJoas && !isA4 && (
            <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 font-bold text-[11px]">
                  <Zap className={`w-3.5 h-3.5 ${printerConnectionInfo.connected ? 'text-emerald-400' : activePrinterHost ? 'text-cyan-400' : 'text-slate-400'}`} />
                  <span className={printerConnectionInfo.connected ? 'text-emerald-300' : activePrinterHost ? 'text-cyan-300' : 'text-slate-300'}>
                    {printerConnectionInfo.connected
                      ? `Lokaal: ${printerConnectionInfo.deviceName}`
                      : activePrinterHost
                      ? `Printer gevonden op: ${activePrinterHost.deviceLabel}`
                      : receiptPrinterConfig.networkHost
                      ? `Netwerk IP (${receiptPrinterConfig.networkHost}:${receiptPrinterConfig.networkPort || 9100})`
                      : `USB-Serieel (${receiptPrinterConfig.baudRate || 9600} baud)`}
                  </span>
                </div>
                {printerConnectionInfo.connected && (
                  <button
                    type="button"
                    onClick={handleDisconnectPrinter}
                    className="px-2 py-0.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-500/30 font-bold text-[10px]"
                  >
                    Verbreken
                  </button>
                )}
              </div>

              {!printerConnectionInfo.connected && (
                <div className="flex flex-wrap gap-1.5">
                  {(receiptPrinterConfig.networkHost || receiptPrinterConfig.connectionType === 'network') && (
                    <button
                      type="button"
                      disabled={printerBusy}
                      onClick={handleConnectNetwork}
                      className="flex-1 min-w-[110px] py-1.5 px-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 font-bold text-[11px] flex items-center justify-center gap-1"
                    >
                      <Wifi className="w-3 h-3 text-emerald-400" />
                      <span>Netwerk ({receiptPrinterConfig.networkHost || '192.168.192.168'})</span>
                    </button>
                  )}
                  {caps.hasWebSerial && (
                    <button
                      type="button"
                      disabled={printerBusy}
                      onClick={handleConnectSerial}
                      className="flex-1 min-w-[100px] py-1.5 px-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 font-bold text-[11px] flex items-center justify-center gap-1"
                    >
                      <Cable className="w-3 h-3 text-cyan-400" />
                      <span>USB-Serieel Koppelen</span>
                    </button>
                  )}
                  {caps.hasWebUsb && (
                    <button
                      type="button"
                      disabled={printerBusy}
                      onClick={handleConnectUsb}
                      className="py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-[11px] flex items-center justify-center gap-1"
                    >
                      <Usb className="w-3 h-3 text-emerald-400" />
                      <span>WebUSB</span>
                    </button>
                  )}
                  {caps.hasWebBluetooth && (
                    <button
                      type="button"
                      disabled={printerBusy}
                      onClick={handleConnectBle}
                      className="py-1.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-[11px] flex items-center justify-center gap-1"
                    >
                      <Bluetooth className="w-3 h-3 text-blue-400" />
                      <span>BT</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {!allowedToPrint && (
            <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-slate-400 text-center">
              Bon printen is uitgeschakeld voor dit account.
            </div>
          )}

          {(allowedToPrint || isJoas) && orderGiftCards.length > 0 && (
            <button
              type="button"
              disabled={printerBusy}
              onClick={handlePrintGiftCardsOnly}
              className="w-full py-2.5 rounded-xl text-xs font-black bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 flex items-center justify-center gap-1.5 transition"
            >
              <Gift className="w-4 h-4 text-amber-300" />
              <span>
                Print Cadeaukaart{orderGiftCards.length > 1 ? `en (${orderGiftCards.length})` : ''} Apart
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={handleTrackLive}
            className="w-full py-2.5 rounded-xl text-xs font-black bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center justify-center gap-1.5 transition shadow"
          >
            <Clock className="w-4 h-4" />
            <span>Bestelling volgen</span>
          </button>

          <div className="flex gap-2">
            {(allowedToPrint || isJoas) && activePrinterHost && !isA4 && (
              <button
                type="button"
                disabled={printerBusy}
                onClick={handleSmartPrint}
                className="flex-1 py-2 rounded-xl text-xs font-black bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center justify-center gap-1.5 transition"
              >
                <Zap className="w-4 h-4" />
                <span>{isRemoteHost ? 'Naar bonprinter' : 'Direct printen'}</span>
              </button>
            )}
            {(allowedToPrint || isJoas) && (
              <button
                type="button"
                onClick={handlePrintSystem}
                className="flex-1 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center gap-1.5 transition"
              >
                <Printer className="w-4 h-4" />
                <span>Printen</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveReceiptOrder(null)}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
            >
              Sluiten
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
