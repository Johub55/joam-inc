import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeGraphicProps {
  data: string;
  size?: number;
  label?: string;
}

export const QrCodeGraphic: React.FC<QrCodeGraphicProps> = ({
  data,
  size = 140,
  label
}) => {
  const [svgString, setSvgString] = useState<string>('');

  useEffect(() => {
    if (!data) return;
    QRCode.toString(data, {
      type: 'svg',
      margin: 1,
      width: size,
      color: {
        dark: '#000000',
        light: '#ffffff'
      }
    })
      .then(svg => {
        setSvgString(svg);
      })
      .catch(() => {
        setSvgString('');
      });
  }, [data, size]);

  return (
    <div className="py-2 px-2 bg-white text-slate-950 flex flex-col items-center justify-center select-all rounded-xl shadow-inner border border-slate-200">
      {svgString ? (
        <div
          dangerouslySetInnerHTML={{ __html: svgString }}
          className="flex items-center justify-center"
          style={{ width: `${size}px`, height: `${size}px` }}
        />
      ) : (
        <div
          className="flex items-center justify-center text-[10px] font-mono text-slate-400 bg-slate-100 rounded"
          style={{ width: `${size}px`, height: `${size}px` }}
        >
          QR Laden...
        </div>
      )}
      {label && (
        <span className="mt-1.5 font-mono font-bold tracking-wider text-[10px] text-slate-950 text-center max-w-[160px] truncate">
          {label}
        </span>
      )}
    </div>
  );
};
