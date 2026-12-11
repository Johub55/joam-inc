import React, { useMemo } from 'react';
import { encodeCode128B } from '../../services/barcode';

interface BarcodeGraphicProps {
  code: string;
  height?: number;
  compact?: boolean;
  showText?: boolean;
}

/**
 * Renders a genuine scannable 1D Code 128B barcode in crisp black-on-white SVG.
 * Scans reliably with standard USB 1D laser/CCD/CMOS barcode scanners both on paper and screen.
 */
export const BarcodeGraphic: React.FC<BarcodeGraphicProps> = ({
  code,
  height = 48,
  compact = false,
  showText = true,
}) => {
  const encoded = useMemo(() => encodeCode128B(code), [code]);

  if (!encoded) {
    return (
      <div className="py-2 text-center text-[10px] font-mono text-slate-400 italic">
        (Geen geldige barcode-tekst)
      </div>
    );
  }

  const quietModules = 10;
  const totalWidth = encoded.totalModules + quietModules * 2;
  const barHeight = compact ? Math.min(38, height) : height;

  return (
    <div className="py-1.5 px-1 bg-white text-slate-950 flex flex-col items-center justify-center select-all">
      <svg
        viewBox={`0 0 ${totalWidth} ${barHeight}`}
        preserveAspectRatio="none"
        className="w-full max-w-[260px]"
        style={{ height: `${barHeight}px` }}
        shapeRendering="crispEdges"
        role="img"
        aria-label={`Barcode ${encoded.text}`}
      >
        <rect x={0} y={0} width={totalWidth} height={barHeight} fill="#ffffff" />
        {encoded.bars.map((bar, i) => (
          <rect
            key={i}
            x={bar.x + quietModules}
            y={0}
            width={bar.width}
            height={barHeight}
            fill="#000000"
          />
        ))}
      </svg>
      {showText && (
        <span className="mt-1 font-mono font-bold tracking-[0.16em] text-[10px] text-slate-950">
          {encoded.text}
        </span>
      )}
    </div>
  );
};
