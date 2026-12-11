// Standard Code 128B (Subset B) encoder for thermal & browser-printed 1D barcodes.
// Generates deterministic bar-width patterns scannable by standard USB 1D laser/CCD/CMOS scanners.

const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_CODE_B = 104;
const STOP_CODE = 106;

export interface EncodedBarcode {
  text: string;
  bars: Array<{ x: number; width: number }>;
  totalModules: number;
}

export function sanitizeBarcodeText(raw: string, maxLen = 32): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^\x20-\x7E]/g, '');
  return cleaned.slice(0, Math.max(1, maxLen));
}

export function encodeCode128B(rawText: string): EncodedBarcode | null {
  const text = sanitizeBarcodeText(rawText, 36);
  if (!text) return null;

  const values: number[] = [START_CODE_B];
  let checksum = START_CODE_B;

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 32 || code > 126) continue;
    const val = code - 32;
    values.push(val);
    checksum += val * (values.length - 1);
  }

  if (values.length <= 1) return null;

  const checkVal = checksum % 103;
  values.push(checkVal);
  values.push(STOP_CODE);

  const bars: Array<{ x: number; width: number }> = [];
  let cursor = 0;

  for (const val of values) {
    const pattern = CODE128_PATTERNS[val];
    if (!pattern) continue;
    for (let j = 0; j < pattern.length; j++) {
      const w = Number(pattern[j]);
      const isBar = j % 2 === 0;
      if (isBar && w > 0) {
        bars.push({ x: cursor, width: w });
      }
      cursor += w;
    }
  }

  return {
    text,
    bars,
    totalModules: cursor,
  };
}
