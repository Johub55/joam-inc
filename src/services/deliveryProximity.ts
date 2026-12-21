import type { Order, PosUser } from '../types';

export type DeliveryStatusValue = 'wachten' | 'klaar' | 'onderweg' | 'bezorgd';

export function getOrderDeliveryStatus(order: Order): DeliveryStatusValue {
  if (order.paymentMeta?.deliveryStatus) return order.paymentMeta.deliveryStatus;
  if (order.status === 'afgehaald' || order.status === 'archived') return 'bezorgd';
  if (order.status === 'klaar' || order.status === 'done') return 'klaar';
  return 'wachten';
}

export function isBezorgerUser(user?: PosUser | null): boolean {
  if (!user) return false;
  if (user.is_admin) return false;
  return Boolean(user.perms?.includes('bezorger'));
}

export function isDedicatedBezorgerAccount(user?: PosUser | null): boolean {
  if (!user || user.is_admin) return false;
  const perms = user.perms || [];
  return perms.includes('bezorger') && !perms.includes('manager') && !perms.includes('pos') && !perms.includes('kitchen');
}

export function getUserRoleBadge(user?: PosUser | null): {
  label: string;
  className: string;
} {
  if (!user) {
    return { label: 'Gast', className: 'bg-slate-700/60 text-slate-300 border-slate-600' };
  }
  if (user.is_admin) {
    return { label: 'Manager', className: 'bg-purple-500/20 text-purple-300 border-purple-500/30' };
  }
  if (user.username === 'bestel_kassa' || user.username === 'klant') {
    return { label: 'Klant', className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' };
  }
  if (isDedicatedBezorgerAccount(user)) {
    return { label: 'Bezorger', className: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
  }
  if (user.perms?.includes('bezorger')) {
    return { label: 'Medewerker · Bezorger', className: 'bg-amber-500/20 text-amber-300 border-amber-500/30' };
  }
  return { label: 'Medewerker', className: 'bg-amber-500/20 text-amber-300 border-amber-500/30' };
}

export function formatFullAddress(order: Order): string {
  const info = order.paymentMeta?.deliveryInfo;
  if (!info) return order.identifier || '';
  const line1 = [info.street, info.houseNumber].filter(Boolean).join(' ').trim();
  const line2 = [info.postalCode, info.city].filter(Boolean).join(' ').trim();
  return [line1, line2].filter(Boolean).join(', ') || order.identifier || '';
}

export function getPostalParts(order: Order): { pc4: string; pcFull: string; street: string; city: string; houseNum: number } {
  const info = order.paymentMeta?.deliveryInfo;
  const pcFull = String(info?.postalCode || '').replace(/\s+/g, '').toUpperCase();
  const pc4 = /^\d{4}/.test(pcFull) ? pcFull.slice(0, 4) : '';
  const street = String(info?.street || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const city = String(info?.city || '').trim().toLowerCase();
  const houseMatch = String(info?.houseNumber || '').match(/\d+/);
  const houseNum = houseMatch ? Number(houseMatch[0]) : NaN;
  return { pc4, pcFull, street, city, houseNum };
}

export function isOrderClaimed(order: Order): boolean {
  return Boolean(order.paymentMeta?.driverUsername || order.paymentMeta?.driverName);
}

export function isOrderClaimedByUser(order: Order, user?: PosUser | null): boolean {
  if (!user) return false;
  const driverU = String(order.paymentMeta?.driverUsername || '').trim().toLowerCase();
  const myU = String(user.username || '').trim().toLowerCase();
  if (driverU && myU) return driverU === myU;
  const driverN = String(order.paymentMeta?.driverName || '').trim().toLowerCase();
  const myN = String(user.name || '').trim().toLowerCase();
  return Boolean(driverN && myN && driverN === myN);
}

export function isOrderClaimedByOther(order: Order, user?: PosUser | null): boolean {
  if (!isOrderClaimed(order)) return false;
  if (!user) return true;
  return !isOrderClaimedByUser(order, user);
}

export interface NearbyDeliveryMatch {
  order: Order;
  score: number; // Higher = closer
  badgeLabel: string;
  estimateDriveMin: number;
  reason: string;
}

/**
 * Estimates whether unclaimed delivery orders are close enough to bundle
 * using Dutch postal code (6-char / 4-digit), street name, house number, and city.
 * Runs fully locally with zero external API calls.
 */
export function findNearbyDeliveries(
  anchorOrders: Order[],
  allOrders: Order[],
  currentUser?: PosUser | null
): NearbyDeliveryMatch[] {
  if (anchorOrders.length === 0) return [];
  const anchorNos = new Set(anchorOrders.map(o => o.no));
  const anchorParts = anchorOrders.map(getPostalParts);

  const matches: NearbyDeliveryMatch[] = [];

  for (const candidate of allOrders) {
    if (anchorNos.has(candidate.no)) continue;
    if (candidate.orderType !== 'delivery') continue;
    if (candidate.status === 'geannuleerd' || candidate.status === 'cancelled') continue;
    const dStatus = getOrderDeliveryStatus(candidate);
    if (dStatus === 'bezorgd' || dStatus === 'onderweg') continue;
    // Skip orders already claimed by someone else
    if (isOrderClaimed(candidate) && isOrderClaimedByOther(candidate, currentUser)) continue;
    if (isOrderClaimedByUser(candidate, currentUser)) continue;

    const cp = getPostalParts(candidate);
    let bestScore = 0;
    let bestBadge = '';
    let bestDrive = 99;
    let bestReason = '';

    for (let i = 0; i < anchorParts.length; i++) {
      const ap = anchorParts[i];
      const anchorNo = anchorOrders[i].no;

      if (ap.street && cp.street && ap.street === cp.street && (!ap.city || !cp.city || ap.city === cp.city)) {
        const diff = Number.isFinite(ap.houseNum) && Number.isFinite(cp.houseNum)
          ? Math.abs(ap.houseNum - cp.houseNum)
          : NaN;
        const drive = Number.isFinite(diff) && diff <= 20 ? 1 : 2;
        if (100 > bestScore) {
          bestScore = 100;
          bestBadge = `Zelfde straat · ~${drive} min`;
          bestDrive = drive;
          bestReason = `Direct naast stop #${anchorNo}`;
        }
      } else if (ap.pcFull && cp.pcFull && ap.pcFull.length === 6 && ap.pcFull === cp.pcFull) {
        if (90 > bestScore) {
          bestScore = 90;
          bestBadge = 'Zelfde postcode · ~2 min';
          bestDrive = 2;
          bestReason = `Postcode ${cp.pcFull} gelijk aan #${anchorNo}`;
        }
      } else if (ap.pc4 && cp.pc4 && ap.pc4 === cp.pc4) {
        if (70 > bestScore) {
          bestScore = 70;
          bestBadge = `Zelfde buurt (${cp.pc4}) · ~4 min`;
          bestDrive = 4;
          bestReason = `Zelfde postcodewijk als #${anchorNo}`;
        }
      } else if (ap.city && cp.city && ap.city === cp.city) {
        if (45 > bestScore) {
          bestScore = 45;
          bestBadge = 'Zelfde plaats · ~7 min';
          bestDrive = 7;
          bestReason = `Zelfde woonplaats als #${anchorNo}`;
        }
      }
    }

    if (bestScore >= 45) {
      matches.push({
        order: candidate,
        score: bestScore,
        badgeLabel: bestBadge,
        estimateDriveMin: bestDrive,
        reason: bestReason,
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score || a.order.timestamp - b.order.timestamp);
}

export function getEtaTargetMs(order: Order): number | null {
  if (typeof order.paymentMeta?.etaTargetAt === 'number' && order.paymentMeta.etaTargetAt > 0) {
    return order.paymentMeta.etaTargetAt;
  }
  const etaMin = order.paymentMeta?.deliveryEtaMin;
  if (!etaMin || etaMin <= 0) return null;
  const baseTs = order.paymentMeta?.dispatchedAt || order.paymentMeta?.claimedAt || order.timestamp;
  return baseTs + etaMin * 60 * 1000;
}

export function formatClockHHMM(timestampMs: number): string {
  return new Date(timestampMs).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
}

export function buildKeylessMapEmbedUrl(address: string): string {
  const clean = address.trim();
  if (!clean) return '';
  return `https://maps.google.com/maps?q=${encodeURIComponent(clean)}&t=&z=15&ie=UTF8&iwloc=&output=embed`;
}

export function buildExternalMapsSearchUrl(address: string): string {
  const clean = address.trim();
  if (!clean) return '';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clean)}`;
}

export function buildExternalRouteUrl(addresses: string[]): string {
  const clean = addresses.map(a => a.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return buildExternalMapsSearchUrl(clean[0]);
  const destination = clean[clean.length - 1];
  const waypoints = clean.slice(0, -1).join('|');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&waypoints=${encodeURIComponent(waypoints)}&travelmode=driving`;
}
