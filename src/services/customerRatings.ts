// Shared helper for touchscreen 1-5 star customer ratings (localStorage + BroadcastChannel)

export interface CustomerRatingEntry {
  orderNo: number;
  stars: number;
  terminalId: string;
  ts: number;
}

const RATINGS_KEY = 'wd_customer_ratings';

export function loadCustomerRatings(): CustomerRatingEntry[] {
  try {
    const raw = localStorage.getItem(RATINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(r => r && typeof r.stars === 'number' && r.stars >= 1 && r.stars <= 5)
      .sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0));
  } catch {
    return [];
  }
}

export function clearCustomerRatings(): void {
  try {
    localStorage.setItem(RATINGS_KEY, JSON.stringify([]));
  } catch {}
}

export function computeRatingsSummary(entries: CustomerRatingEntry[]) {
  const total = entries.length;
  const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const byTerminal: Record<string, { count: number; sum: number }> = {};
  const byDay: Record<string, { count: number; sum: number }> = {};
  let sum = 0;

  for (const e of entries) {
    const s = Math.max(1, Math.min(5, Math.round(Number(e.stars || 0))));
    distribution[s] = (distribution[s] || 0) + 1;
    sum += s;

    const term = String(e.terminalId || 'Onbekend');
    if (!byTerminal[term]) byTerminal[term] = { count: 0, sum: 0 };
    byTerminal[term].count += 1;
    byTerminal[term].sum += s;

    const dayKey = new Date(Number(e.ts || Date.now())).toISOString().slice(0, 10);
    if (!byDay[dayKey]) byDay[dayKey] = { count: 0, sum: 0 };
    byDay[dayKey].count += 1;
    byDay[dayKey].sum += s;
  }

  return {
    total,
    average: total > 0 ? sum / total : 0,
    distribution,
    byTerminal: Object.entries(byTerminal)
      .map(([terminalId, v]) => ({ terminalId, count: v.count, avg: v.sum / v.count }))
      .sort((a, b) => b.count - a.count),
    byDay: Object.entries(byDay)
      .map(([day, v]) => ({ day, count: v.count, avg: v.sum / v.count }))
      .sort((a, b) => b.day.localeCompare(a.day))
      .slice(0, 14)
  };
}
