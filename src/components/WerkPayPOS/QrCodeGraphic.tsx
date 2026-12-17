import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeGraphicProps {
  data: string;
  size?: number;
  label?: string;
  align?: 'left' | 'center' | 'right';
}

export const QrCodeGraphic: React.FC<QrCodeGraphicProps> = ({
  data,
  size = 136,
  label,
  align = 'center'
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');
  const cleanData = String(data || '').trim();

  useEffect(() => {
    let cancelled = false;
    if (!cleanData) {
      setDataUrl('');
      return;
    }

    QRCode.toDataURL(cleanData, {
      width: Math.max(88, Math.min(320, size * 2)),
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#ffffff'
      }
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [cleanData, size]);

  const alignItemsClass =
    align === 'left'
      ? 'items-start'
      : align === 'right'
      ? 'items-end'
      : 'items-center';

  return (
    <div className={`py-1.5 flex flex-col ${alignItemsClass} justify-center select-all bg-white text-slate-950`}>
      {dataUrl ? (
        <div className="p-1.5 bg-white border border-slate-200 rounded-lg inline-flex items-center justify-center">
          <img
            src={dataUrl}
            alt={label || 'QR-code'}
            style={{ width: `${size}px`, height: `${size}px`, imageRendering: 'pixelated' }}
            className="block"
          />
        </div>
      ) : (
        <div
          className="flex items-center justify-center text-[10px] font-mono text-slate-400 bg-slate-100 rounded border border-dashed border-slate-300 text-center px-2"
          style={{ width: `${size}px`, height: `${size}px` }}
        >
          {cleanData ? 'QR laden...' : 'Vul QR-tekst of link in'}
        </div>
      )}
      {label && (
        <span className="mt-1 font-mono font-bold tracking-wider text-[10px] text-slate-900 text-center max-w-[200px] break-words">
          {label}
        </span>
      )}
    </div>
  );
};
