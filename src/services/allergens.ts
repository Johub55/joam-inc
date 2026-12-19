import type { Product } from '../types';

export interface AllergenOption {
  id: string;
  label: string;
  shortLabel: string;
  emoji: string;
  /** True for positive dietary tags (e.g. Vega/Vegan); false for allergens to avoid. */
  isDietary: boolean;
  /** Label shown on the POS filter chip (e.g. "Glutenvrij" vs "Vega"). */
  filterLabel: string;
  badgeClass: string;
  filterActiveClass: string;
}

export const ALLERGEN_OPTIONS: AllergenOption[] = [
  {
    id: 'vega',
    label: 'Vegetarisch',
    shortLabel: 'Vega',
    emoji: '🌱',
    isDietary: true,
    filterLabel: 'Vega',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    filterActiveClass: 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm shadow-emerald-500/25',
  },
  {
    id: 'vegan',
    label: 'Veganistisch',
    shortLabel: 'Vegan',
    emoji: '🌿',
    isDietary: true,
    filterLabel: 'Vegan',
    badgeClass: 'bg-lime-500/20 text-lime-300 border-lime-500/40',
    filterActiveClass: 'bg-lime-400 text-slate-950 border-lime-300 shadow-sm shadow-lime-400/25',
  },
  {
    id: 'gluten',
    label: 'Gluten',
    shortLabel: 'Gluten',
    emoji: '🌾',
    isDietary: false,
    filterLabel: 'Glutenvrij',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    filterActiveClass: 'bg-amber-400 text-slate-950 border-amber-300 shadow-sm shadow-amber-400/25',
  },
  {
    id: 'lactose',
    label: 'Lactose / Melk',
    shortLabel: 'Lactose',
    emoji: '🥛',
    isDietary: false,
    filterLabel: 'Lactosevrij',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    filterActiveClass: 'bg-sky-400 text-slate-950 border-sky-300 shadow-sm shadow-sky-400/25',
  },
  {
    id: 'noten',
    label: 'Noten',
    shortLabel: 'Noten',
    emoji: '🌰',
    isDietary: false,
    filterLabel: 'Notenvrij',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    filterActiveClass: 'bg-rose-500 text-white border-rose-400 shadow-sm shadow-rose-500/25',
  },
  {
    id: 'pinda',
    label: 'Pinda',
    shortLabel: 'Pinda',
    emoji: '🥜',
    isDietary: false,
    filterLabel: 'Pindavrij',
    badgeClass: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
    filterActiveClass: 'bg-orange-400 text-slate-950 border-orange-300 shadow-sm shadow-orange-400/25',
  },
  {
    id: 'ei',
    label: 'Ei',
    shortLabel: 'Ei',
    emoji: '🥚',
    isDietary: false,
    filterLabel: 'Eivrij',
    badgeClass: 'bg-yellow-500/20 text-yellow-200 border-yellow-500/40',
    filterActiveClass: 'bg-yellow-400 text-slate-950 border-yellow-300 shadow-sm shadow-yellow-400/25',
  },
  {
    id: 'vis',
    label: 'Vis',
    shortLabel: 'Vis',
    emoji: '🐟',
    isDietary: false,
    filterLabel: 'Visvrij',
    badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
    filterActiveClass: 'bg-cyan-400 text-slate-950 border-cyan-300 shadow-sm shadow-cyan-400/25',
  },
];

const ALLERGEN_MAP = new Map(ALLERGEN_OPTIONS.map((o) => [o.id, o]));

export const ALLERGEN_FILTER_IDS = ['vega', 'vegan', 'gluten', 'lactose', 'noten'] as const;

export function getAllergenMeta(id: string): AllergenOption | undefined {
  return ALLERGEN_MAP.get(String(id || '').trim().toLowerCase());
}

export function normalizeAllergens(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const clean = String(entry || '').trim().toLowerCase().slice(0, 32);
    if (clean) seen.add(clean);
    if (seen.size >= 15) break;
  }
  return Array.from(seen);
}

/**
 * Returns true if the product passes all active dietary/allergen filters.
 * Dietary filters (vega/vegan) REQUIRE the tag on the product (vegan also satisfies vega).
 * Allergen-free filters (gluten/lactose/noten/etc.) EXCLUDE products tagged with that allergen.
 */
export function matchesDietaryFilters(product: Product, activeFilters: string[]): boolean {
  if (!activeFilters || activeFilters.length === 0) return true;
  const tags = normalizeAllergens(product.allergens);
  for (const filterId of activeFilters) {
    const meta = getAllergenMeta(filterId);
    if (!meta) continue;
    if (meta.isDietary) {
      if (filterId === 'vega') {
        if (!tags.includes('vega') && !tags.includes('vegan')) return false;
      } else if (!tags.includes(filterId)) {
        return false;
      }
    } else {
      if (tags.includes(filterId)) return false;
    }
  }
  return true;
}

export function resolveOrderItemAllergens(
  itemAllergens: string[] | undefined,
  itemName: string,
  products: Product[]
): string[] {
  if (Array.isArray(itemAllergens) && itemAllergens.length > 0) {
    return normalizeAllergens(itemAllergens);
  }
  const cleanName = String(itemName || '').trim().toLowerCase();
  if (!cleanName) return [];
  const matched = products.find((p) => p.name.trim().toLowerCase() === cleanName);
  return normalizeAllergens(matched?.allergens);
}
