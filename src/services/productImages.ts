import burgerPhoto from '../assets/images/burger_photo_1795428862441.jpg';
import friesSnacksPhoto from '../assets/images/fries_snacks_photo_1795428862053.jpg';
import koekStroopwafelPhoto from '../assets/images/koek_stroopwafel_photo_1795428864030.jpg';
import drinksShakePhoto from '../assets/images/drinks_shake_photo_1795428862851.jpg';
import dessertIcecreamPhoto from '../assets/images/dessert_icecream_photo_1795428862822.jpg';
import coffeeBakeryPhoto from '../assets/images/coffee_bakery_photo_1795428862322.jpg';

import crispyChickenBurgerPhoto from '../assets/images/crispy_chicken_burger_1795685451950.jpg';
import tortillaWrapPhoto from '../assets/images/tortilla_wrap_photo_1795685452849.jpg';
import chickenNuggetsPhoto from '../assets/images/chicken_nuggets_photo_1795685453596.jpg';
import caesarSaladPhoto from '../assets/images/caesar_salad_photo_1795685453514.jpg';
import dippingSaucesPhoto from '../assets/images/dipping_sauces_photo_1795685453914.jpg';
import coldColaPhoto from '../assets/images/cold_cola_photo_1795685453240.jpg';
import mintTeaChocoPhoto from '../assets/images/mint_tea_choco_photo_1795685454994.jpg';
import applePieDonutPhoto from '../assets/images/apple_pie_donut_photo_1795685455861.jpg';

import { Product } from '../types';

export type FoodPhotoPresetKey =
  | 'burger'
  | 'chicken_burger'
  | 'wrap'
  | 'nuggets'
  | 'fries'
  | 'salad'
  | 'sauces'
  | 'cola'
  | 'drinks'
  | 'coffee'
  | 'tea_choco'
  | 'dessert'
  | 'pie_donut'
  | 'koek';

export const FOOD_PHOTO_PRESETS: Array<{
  id: FoodPhotoPresetKey;
  label: string;
  src: string;
}> = [
  { id: 'burger', label: 'Burgers', src: burgerPhoto },
  { id: 'chicken_burger', label: 'Kipburgers', src: crispyChickenBurgerPhoto },
  { id: 'wrap', label: 'Wraps', src: tortillaWrapPhoto },
  { id: 'nuggets', label: 'Nuggets & Kip', src: chickenNuggetsPhoto },
  { id: 'fries', label: 'Friet & Snacks', src: friesSnacksPhoto },
  { id: 'salad', label: 'Salades', src: caesarSaladPhoto },
  { id: 'sauces', label: 'Sauzen & Dips', src: dippingSaucesPhoto },
  { id: 'cola', label: 'Frisdrank', src: coldColaPhoto },
  { id: 'drinks', label: 'Shakes & Sap', src: drinksShakePhoto },
  { id: 'coffee', label: 'Koffie & Gebak', src: coffeeBakeryPhoto },
  { id: 'tea_choco', label: 'Thee & Chocomel', src: mintTeaChocoPhoto },
  { id: 'dessert', label: 'IJs & Flurry', src: dessertIcecreamPhoto },
  { id: 'pie_donut', label: 'Taart & Donuts', src: applePieDonutPhoto },
  { id: 'koek', label: 'Stroopwafels & Koek', src: koekStroopwafelPhoto },
];

const PRESET_SRC_MAP: Record<FoodPhotoPresetKey, string> = {
  burger: burgerPhoto,
  chicken_burger: crispyChickenBurgerPhoto,
  wrap: tortillaWrapPhoto,
  nuggets: chickenNuggetsPhoto,
  fries: friesSnacksPhoto,
  salad: caesarSaladPhoto,
  sauces: dippingSaucesPhoto,
  cola: coldColaPhoto,
  drinks: drinksShakePhoto,
  coffee: coffeeBakeryPhoto,
  tea_choco: mintTeaChocoPhoto,
  dessert: dessertIcecreamPhoto,
  pie_donut: applePieDonutPhoto,
  koek: koekStroopwafelPhoto,
};

function hashProductSeed(prod: Pick<Product, 'id' | 'name' | 'cat'>): number {
  const raw = `${prod.id || 0}:${(prod.name || '').toLowerCase()}:${(prod.cat || '').toLowerCase()}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function isCustomProductPhotoUrl(imageUrl?: string): boolean {
  const customUrl = String(imageUrl || '').trim();
  if (!customUrl || customUrl.startsWith('preset:')) return false;
  return /^(https?:|data:image\/|\/)/i.test(customUrl);
}

export function getProductPhoto(prod: Pick<Product, 'name' | 'cat' | 'brand' | 'id' | 'imageUrl'>): string {
  const customUrl = String(prod.imageUrl || '').trim();
  if (customUrl) {
    if (customUrl.startsWith('preset:')) {
      const key = customUrl.replace('preset:', '') as FoodPhotoPresetKey;
      if (PRESET_SRC_MAP[key]) return PRESET_SRC_MAP[key];
    }
    if (/^(https?:|data:image\/|\/)/i.test(customUrl)) {
      return customUrl;
    }
  }

  const name = (prod.name || '').toLowerCase();
  const cat = (prod.cat || '').toLowerCase();

  // 0. Koekploeg brand photo priority for Voordeelmenu's
  if (prod.brand === 'koekploeg' || prod.id >= 200) {
    if (name.includes('ijs') || name.includes('flurry') || name.includes('sundae') || name.includes('bossche bol') || name.includes('zoete pauze')) {
      return dessertIcecreamPhoto;
    }
    if (name.includes('milkshake') || name.includes('shake')) {
      return drinksShakePhoto;
    }
    if (name.includes('appeltaart') || name.includes('taart')) {
      return applePieDonutPhoto;
    }
    if (cat.includes('voordeel') || name.includes('stroopwafel') || name.includes('koek')) {
      return koekStroopwafelPhoto;
    }
  }

  // 1. Wraps
  if (name.includes('wrap') && !cat.includes('voordeel')) {
    return tortillaWrapPhoto;
  }

  // 2. Sauzen & Dips (prioriteit boven andere woorden zoals 'saté' / 'kip' / 'chili')
  if (
    cat.includes('saus') ||
    cat.includes('dip') ||
    name.includes('mayo') ||
    name.includes('ketchup') ||
    name.includes('fritessaus') ||
    name.includes('joppiesaus') ||
    name.includes('satésaus') ||
    name.includes('satesaus') ||
    name.includes('werkpound') === false && (name.endsWith('saus') || name.endsWith('dip') || name.includes(' saus'))
  ) {
    return dippingSaucesPhoto;
  }

  // 3. Salades
  if (cat.includes('salade') || name.includes('salade') || name.includes('salad') || name.includes('appelpartjes')) {
    return caesarSaladPhoto;
  }

  // 4. Pie, Appeltaart & Donuts
  if (
    name.includes('donut') ||
    name.includes('apple pie') ||
    name.includes('choco pie') ||
    name.includes('kersen pie') ||
    name.includes('appeltaart') ||
    name.includes('taart')
  ) {
    return applePieDonutPhoto;
  }

  // 5. Thee & Warme Chocomel
  if (
    name.includes('thee') ||
    name.includes('muntthee') ||
    name.includes('earl grey') ||
    name.includes('warme chocomel') ||
    name.includes('warme werkchocomel')
  ) {
    return mintTeaChocoPhoto;
  }

  // 6. Koffie & Warme Dranken / Gebak
  if (
    cat.includes('koffie') ||
    cat.includes('warme dranken') ||
    cat.includes('bakkerij') ||
    name.includes('koffie') ||
    name.includes('cappuccino') ||
    name.includes('espresso') ||
    name.includes('latte') ||
    name.includes('croissant') ||
    name.includes('muffin') ||
    name.includes('appelflap')
  ) {
    return coffeeBakeryPhoto;
  }

  // 7. Desserts & IJs
  if (
    cat.includes('dessert') ||
    cat.includes('ijs') ||
    name.includes('sundae') ||
    name.includes('flurry') ||
    name.includes('softijs') ||
    name.includes(' ijs') ||
    name.includes('mcflurry') ||
    name.includes('brownie') ||
    name.includes('bossche bol')
  ) {
    return dessertIcecreamPhoto;
  }

  // 8. Shakes, Smoothies & Zuiveldranken
  if (
    name.includes('shake') ||
    name.includes('milkshake') ||
    name.includes('mogu') ||
    name.includes('jus') ||
    name.includes('chocomel') ||
    name.includes('fristi') ||
    name.includes('frappé') ||
    name.includes('frappe') ||
    name.includes('ijskoffie') ||
    name.includes('appelsap')
  ) {
    return drinksShakePhoto;
  }

  // 9. Koude Frisdranken, Water & Energy
  if (
    cat.includes('koude dranken') ||
    cat.includes('drank') ||
    name.includes('cola') ||
    name.includes('fanta') ||
    name.includes('sprite') ||
    name.includes('fuze tea') ||
    name.includes('fernandes') ||
    name.includes('spa ') ||
    name.includes('chaudfontaine') ||
    name.includes('red bull') ||
    name.includes('monster') ||
    name.includes('water') ||
    name.includes('fris')
  ) {
    return coldColaPhoto;
  }

  // 10. Chicken Nuggets, Tenders, Wings & Krokante Kip Snacks
  if (
    name.includes('nugget') ||
    name.includes('tender') ||
    name.includes('wing') ||
    name.includes('popcorn') ||
    name.includes('sharebox') ||
    name.includes('bitterbal') ||
    name.includes('kaasstengel') ||
    name.includes('mozzarella') ||
    name.includes('kaas tops') ||
    name.includes('uienringen')
  ) {
    return chickenNuggetsPhoto;
  }

  // 11. Friet & Sides
  if (
    cat.includes('friet') ||
    cat.includes('sides') ||
    name.includes('friet') ||
    name.includes('patat') ||
    name.includes('kroket') ||
    name.includes('frikandel') ||
    name.includes('pannenkoek')
  ) {
    return friesSnacksPhoto;
  }

  // 12. Kipburgers & Fishburgers
  if (
    name.includes('chicken') ||
    name.includes('kip') ||
    name.includes('fish') ||
    name.includes('vis')
  ) {
    return crispyChickenBurgerPhoto;
  }

  // 13. Koekploeg, Stroopwafels & Hollandse Koeken
  if (
    cat.includes('stroopwafel') ||
    cat.includes('koek') ||
    cat.includes('cadeau') ||
    name.includes('stroopwafel') ||
    name.includes('gevulde koek') ||
    name.includes('amandelkoek') ||
    name.includes('glazuurkoek') ||
    name.includes('kano') ||
    name.includes('boterkoek') ||
    name.includes('speculaas') ||
    name.includes('cookie') ||
    name.includes('bokkenpoot') ||
    name.includes('kletskop') ||
    name.includes('makron') ||
    name.includes('krakeling') ||
    name.includes('bewaarblik') ||
    name.includes('familiebox') ||
    prod.brand === 'koekploeg' ||
    prod.id >= 200
  ) {
    return koekStroopwafelPhoto;
  }

  // 14. Burgers & overige hoofdgerechten
  return burgerPhoto;
}

export interface ProductImagePresentation {
  src: string;
  isCustomAi: boolean;
  imgClassName: string;
}

const CROP_POSITIONS = [
  'object-center',
  'object-[35%_45%]',
  'object-[65%_45%]',
  'object-[50%_30%]',
  'object-[50%_70%]',
  'object-[28%_55%]',
  'object-[72%_55%]',
  'object-[42%_35%]',
];

const SCALE_CLASSES = [
  'scale-100',
  'scale-110',
  'scale-115',
  'scale-125',
];

export function getProductImagePresentation(
  prod: Pick<Product, 'name' | 'cat' | 'brand' | 'id' | 'imageUrl'>
): ProductImagePresentation {
  const src = getProductPhoto(prod);
  const customAi = isCustomProductPhotoUrl(prod.imageUrl);

  if (customAi) {
    return {
      src,
      isCustomAi: true,
      imgClassName: 'object-cover object-center',
    };
  }

  const name = (prod.name || '').toLowerCase();
  const seed = hashProductSeed(prod);

  // Gerichte camera-focus bij multi-item studiofoto's zodat elk item zijn eigen onderwerp toont
  if (src === dippingSaucesPhoto) {
    if (name.includes('ketchup') || name.includes('chili') || name.includes('samurai') || name.includes('curry') || name.includes('zoetzuur')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-center scale-150 saturate-125',
      };
    }
    if (name.includes('bbq') || name.includes('barbecue') || name.includes('saté') || name.includes('sate')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-[86%_56%] scale-150 contrast-110',
      };
    }
    // Mayo / fritessaus / knoflook / truffel / joppie -> linker bakje
    return {
      src,
      isCustomAi: false,
      imgClassName: `object-cover object-[14%_56%] scale-150 ${name.includes('joppie') ? 'hue-rotate-15 saturate-125' : ''}`,
    };
  }

  if (src === mintTeaChocoPhoto) {
    if (name.includes('choco')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-[82%_55%] scale-135 contrast-105',
      };
    }
    return {
      src,
      isCustomAi: false,
      imgClassName: 'object-cover object-[24%_58%] scale-135 saturate-110',
    };
  }

  if (src === applePieDonutPhoto) {
    if (name.includes('donut')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: `object-cover object-[76%_58%] scale-140 ${name.includes('choco') ? '-hue-rotate-30 brightness-90 saturate-75' : 'saturate-115'}`,
      };
    }
    return {
      src,
      isCustomAi: false,
      imgClassName: `object-cover object-[28%_58%] scale-135 ${name.includes('kersen') ? '-hue-rotate-15 saturate-125' : name.includes('choco') ? 'brightness-90 contrast-110' : ''}`,
    };
  }

  // Smaak- & kleuraccenten zodat smaken/varianten onderling zichtbaar verschillen
  let toneClass = '';
  if (name.includes('spicy') || name.includes('hot') || name.includes('jalapeño') || name.includes('chili') || name.includes('aardbei') || name.includes('framboos') || name.includes('rood') || name.includes('cherry')) {
    toneClass = 'saturate-125 contrast-105 -hue-rotate-15';
  } else if (name.includes('fanta orange') || name.includes('mango') || name.includes('jus') || name.includes('karamel') || name.includes('goud')) {
    toneClass = 'saturate-125 hue-rotate-15 brightness-105';
  } else if (name.includes('vegan') || name.includes('groen') || name.includes('munt') || name.includes('avocado') || name.includes('pistache')) {
    toneClass = 'hue-rotate-30 saturate-115';
  } else if (name.includes('zero') || name.includes('pure') || name.includes('dark') || name.includes('espresso') || name.includes('truffel')) {
    toneClass = 'contrast-115 brightness-95';
  } else if (name.includes('cassis') || name.includes('druif') || name.includes('bosbes') || name.includes('red bull') || name.includes('blauw')) {
    toneClass = '-hue-rotate-30 saturate-115';
  } else if (name.includes('double') || name.includes('triple') || name.includes('giga') || name.includes('mega') || name.includes('groot') || name.includes('xl')) {
    toneClass = 'contrast-110 saturate-110';
  } else {
    const tonePool = ['', 'brightness-105', 'contrast-105', 'saturate-115', 'brightness-95 contrast-105'];
    toneClass = tonePool[seed % tonePool.length];
  }

  const posClass = CROP_POSITIONS[seed % CROP_POSITIONS.length];
  const scaleClass = SCALE_CLASSES[(seed >>> 3) % SCALE_CLASSES.length];

  return {
    src,
    isCustomAi: false,
    imgClassName: `object-cover ${posClass} ${scaleClass} ${toneClass}`.trim(),
  };
}

export async function requestAiProductImage(params: {
  name: string;
  cat?: string;
  emoji?: string;
  recipeDescription?: string;
  brand?: string;
}): Promise<{ imageUrl: string; model: string }> {
  const res = await fetch('/api/ai/generate-product-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.imageUrl) {
    throw new Error(data?.error || 'Kon geen AI-afbeelding genereren voor dit product.');
  }

  return {
    imageUrl: data.imageUrl,
    model: data.model || 'gemini-4-hydrogen',
  };
}
