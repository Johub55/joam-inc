import { useEffect, useRef } from 'react';

export interface UseBarcodeScannerOptions {
  enabled?: boolean;
  minLength?: number;
  maxIntervalMs?: number;
  /**
   * When false (default), fast scanner bursts typed while an <input>/<textarea>
   * already has focus will be left to that input's own onChange/onKeyDown handlers.
   * Set to true to also trigger `onScan` directly when scanning inside any input.
   */
  allowInsideInputs?: boolean;
  onScan: (code: string) => void;
}

const MODIFIER_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

function isEditableElement(el: EventTarget | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}

/**
 * Listens for USB HID Keyboard-Wedge barcode scanners.
 * Scanners emit printable characters in rapid succession (< 75ms/char)
 * followed by Enter (or Tab). Normal human typing is ignored.
 */
export function useBarcodeScanner({
  enabled = true,
  minLength = 4,
  maxIntervalMs = 85,
  allowInsideInputs = false,
  onScan,
}: UseBarcodeScannerOptions): void {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const bufferRef = useRef<string>('');
  const lastKeyTimeRef = useRef<number>(0);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const reset = () => {
      bufferRef.current = '';
      lastKeyTimeRef.current = 0;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (MODIFIER_KEYS.has(e.key)) return;

      const insideEditable = isEditableElement(e.target);
      if (insideEditable && !allowInsideInputs) {
        reset();
        return;
      }

      const now = performance.now();
      const delta = lastKeyTimeRef.current > 0 ? now - lastKeyTimeRef.current : 0;

      if (e.key === 'Enter' || e.key === 'Tab') {
        const scanned = bufferRef.current.trim();
        const looksLikeScannerBurst =
          scanned.length >= minLength && (delta === 0 || delta <= maxIntervalMs * 1.5);
        reset();
        if (looksLikeScannerBurst) {
          e.preventDefault();
          e.stopPropagation();
          onScanRef.current(scanned);
        }
        return;
      }

      if (e.key.length === 1) {
        if (lastKeyTimeRef.current === 0 || delta <= maxIntervalMs) {
          bufferRef.current += e.key;
        } else {
          // Slow gap between keys -> start fresh candidate buffer
          bufferRef.current = e.key;
        }
        lastKeyTimeRef.current = now;
        return;
      }

      reset();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      reset();
    };
  }, [enabled, minLength, maxIntervalMs, allowInsideInputs]);
}
