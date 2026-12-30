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

import orangeSodaPhoto from '../assets/images/orange_soda_photo_1798607997962.jpg';
import clearSparklingPhoto from '../assets/images/clear_sparkling_photo_1798607999131.jpg';
import orangeJuicePhoto from '../assets/images/orange_juice_photo_1798607999514.jpg';
import energyDrinkPhoto from '../assets/images/energy_drink_photo_1798607998988.jpg';
import icedCoffeePhoto from '../assets/images/iced_coffee_photo_1798608000379.jpg';
import crispyFishBurgerPhoto from '../assets/images/crispy_fish_burger_1798608000245.jpg';
import appleSlicesPhoto from '../assets/images/apple_slices_photo_1798608000871.jpg';
import dutchBitterballenPhoto from '../assets/images/dutch_bitterballen_photo_1798608011869.jpg';
import mozzarellaSticksPhoto from '../assets/images/mozzarella_sticks_photo_1798608012637.jpg';
import onionRingsPhoto from '../assets/images/onion_rings_photo_1798608013662.jpg';
import loadedFriesPhoto from '../assets/images/loaded_fries_photo_1798608013356.jpg';
import sweetPotatoFriesPhoto from '../assets/images/sweet_potato_fries_1798608013932.jpg';
import miniPancakesPhoto from '../assets/images/mini_pancakes_photo_1798608015122.jpg';
import bosscheBolPhoto from '../assets/images/bossche_bol_photo_1798608014311.jpg';
import dutchCookiesPhoto from '../assets/images/dutch_cookies_photo_1798608026339.jpg';
import donutAssortedPhoto from '../assets/images/donut_assorted_photo_1798608027645.jpg';
import applePieSlicePhoto from '../assets/images/apple_pie_slice_photo_1798608027592.jpg';
import berrySodaPhoto from '../assets/images/berry_soda_photo_1798608027639.jpg';
import icedTeaPhoto from '../assets/images/iced_tea_photo_1798608028467.jpg';
import chocolateMilkPhoto from '../assets/images/chocolate_milk_photo_1798608028322.jpg';

import { Product } from '../types';

export type FoodPhotoPresetKey =
  | 'burger'
  | 'chicken_burger'
  | 'fish_burger'
  | 'wrap'
  | 'nuggets'
  | 'bitterballen'
  | 'cheese_sticks'
  | 'onion_rings'
  | 'fries'
  | 'loaded_fries'
  | 'sweet_fries'
  | 'salad'
  | 'apple_slices'
  | 'pancakes'
  | 'sauces'
  | 'cola'
  | 'orange_soda'
  | 'berry_soda'
  | 'clear_water'
  | 'iced_tea'
  | 'juice'
  | 'energy'
  | 'choco_milk'
  | 'iced_coffee'
  | 'drinks'
  | 'coffee'
  | 'tea_choco'
  | 'dessert'
  | 'donut'
  | 'apple_pie'
  | 'pie_donut'
  | 'bossche_bol'
  | 'cookies'
  | 'koek';

export const FOOD_PHOTO_PRESETS: Array<{
  id: FoodPhotoPresetKey;
  label: string;
  src: string;
}> = [
  { id: 'burger', label: 'Burgers', src: burgerPhoto },
  { id: 'chicken_burger', label: 'Kipburgers', src: crispyChickenBurgerPhoto },
  { id: 'fish_burger', label: 'Visburgers', src: crispyFishBurgerPhoto },
  { id: 'wrap', label: 'Wraps', src: tortillaWrapPhoto },
  { id: 'nuggets', label: 'Nuggets & Kip', src: chickenNuggetsPhoto },
  { id: 'bitterballen', label: 'Bitterballen', src: dutchBitterballenPhoto },
  { id: 'cheese_sticks', label: 'Kaasstengels & Mozzarella', src: mozzarellaSticksPhoto },
  { id: 'onion_rings', label: 'Uienringen', src: onionRingsPhoto },
  { id: 'fries', label: 'Friet', src: friesSnacksPhoto },
  { id: 'loaded_fries', label: 'Loaded Friet', src: loadedFriesPhoto },
  { id: 'sweet_fries', label: 'Zoete & Krulfriet', src: sweetPotatoFriesPhoto },
  { id: 'salad', label: 'Salades', src: caesarSaladPhoto },
  { id: 'apple_slices', label: 'Appelpartjes', src: appleSlicesPhoto },
  { id: 'pancakes', label: 'Pannenkoekjes', src: miniPancakesPhoto },
  { id: 'sauces', label: 'Sauzen & Dips', src: dippingSaucesPhoto },
  { id: 'cola', label: 'Cola', src: coldColaPhoto },
  { id: 'orange_soda', label: 'Sinas / Fanta', src: orangeSodaPhoto },
  { id: 'berry_soda', label: 'Cassis / Rood Fruit', src: berrySodaPhoto },
  { id: 'clear_water', label: 'Water & Sprite', src: clearSparklingPhoto },
  { id: 'iced_tea', label: 'IJsthee', src: icedTeaPhoto },
  { id: 'juice', label: 'Jus & Sap', src: orangeJuicePhoto },
  { id: 'energy', label: 'Energy Drink', src: energyDrinkPhoto },
  { id: 'choco_milk', label: 'Koude Chocomel', src: chocolateMilkPhoto },
  { id: 'iced_coffee', label: 'IJskoffie', src: icedCoffeePhoto },
  { id: 'drinks', label: 'Milkshakes', src: drinksShakePhoto },
  { id: 'coffee', label: 'Koffie & Gebak', src: coffeeBakeryPhoto },
  { id: 'tea_choco', label: 'Thee & Warme Choco', src: mintTeaChocoPhoto },
  { id: 'dessert', label: 'IJs & Flurry', src: dessertIcecreamPhoto },
  { id: 'donut', label: 'Donuts', src: donutAssortedPhoto },
  { id: 'apple_pie', label: 'Appeltaart & Pie', src: applePieSlicePhoto },
  { id: 'pie_donut', label: 'Taart & Donuts', src: applePieDonutPhoto },
  { id: 'bossche_bol', label: 'Bossche Bol', src: bosscheBolPhoto },
  { id: 'cookies', label: 'Koeken & Cookies', src: dutchCookiesPhoto },
  { id: 'koek', label: 'Stroopwafels', src: koekStroopwafelPhoto },
];

const PRESET_SRC_MAP: Record<FoodPhotoPresetKey, string> = {
  burger: burgerPhoto,
  chicken_burger: crispyChickenBurgerPhoto,
  fish_burger: crispyFishBurgerPhoto,
  wrap: tortillaWrapPhoto,
  nuggets: chickenNuggetsPhoto,
  bitterballen: dutchBitterballenPhoto,
  cheese_sticks: mozzarellaSticksPhoto,
  onion_rings: onionRingsPhoto,
  fries: friesSnacksPhoto,
  loaded_fries: loadedFriesPhoto,
  sweet_fries: sweetPotatoFriesPhoto,
  salad: caesarSaladPhoto,
  apple_slices: appleSlicesPhoto,
  pancakes: miniPancakesPhoto,
  sauces: dippingSaucesPhoto,
  cola: coldColaPhoto,
  orange_soda: orangeSodaPhoto,
  berry_soda: berrySodaPhoto,
  clear_water: clearSparklingPhoto,
  iced_tea: icedTeaPhoto,
  juice: orangeJuicePhoto,
  energy: energyDrinkPhoto,
  choco_milk: chocolateMilkPhoto,
  iced_coffee: icedCoffeePhoto,
  drinks: drinksShakePhoto,
  coffee: coffeeBakeryPhoto,
  tea_choco: mintTeaChocoPhoto,
  dessert: dessertIcecreamPhoto,
  donut: donutAssortedPhoto,
  apple_pie: applePieSlicePhoto,
  pie_donut: applePieDonutPhoto,
  bossche_bol: bosscheBolPhoto,
  cookies: dutchCookiesPhoto,
  koek: koekStroopwafelPhoto,
};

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

  // =========================================================================
  // CATEGORIE-EERST LOGICA
  // Voorkomt dat ingrediënten/toppings (zoals 'mozzarella', 'mayo', 'saus'
  // of 'stroopwafel') een compleet ander hoofdgerecht overschrijven.
  // =========================================================================

  // A. Sauzen & Dips (alleen échte sauscategorie of als het geen gerecht/dessert/friet is)
  if (cat.includes('saus') || cat.includes('dip')) {
    return dippingSaucesPhoto;
  }

  // B. Burgers & Wraps (bijv. 'WerkChicken Mozzarella & Bacon' blijft altijd kipburger!)
  if (cat.includes('burger') || cat.includes('wrap')) {
    if (name.includes('wrap')) return tortillaWrapPhoto;
    if (name.includes('fish') || name.includes('vis')) return crispyFishBurgerPhoto;
    if (name.includes('chicken') || name.includes('kip')) return crispyChickenBurgerPhoto;
    return burgerPhoto;
  }

  // C. Friet & Sides (bijv. 'Boeren WerkFriet Mayo & Bieslook' en 'Friet Oorlog' blijven altijd friet!)
  if (cat.includes('friet') || cat.includes('sides')) {
    if (name.includes('appelpartje')) return appleSlicesPhoto;
    if (name.includes('salade') || name.includes('salad')) return caesarSaladPhoto;
    if (
      name.includes('loaded') ||
      name.includes('oorlog') ||
      name.includes('truffel') ||
      name.includes('boeren')
    ) {
      return loadedFriesPhoto;
    }
    if (name.includes('zoete aardappel') || name.includes('twister') || name.includes('krulfriet')) {
      return sweetPotatoFriesPhoto;
    }
    return friesSnacksPhoto;
  }

  // D. Chicken & Snacks
  if (cat.includes('chicken') || cat.includes('snacks')) {
    if (name.includes('bitterbal')) return dutchBitterballenPhoto;
    if (name.includes('mozzarella') || name.includes('kaasstengel') || name.includes('kaas tops')) {
      return mozzarellaSticksPhoto;
    }
    if (name.includes('uienringen')) return onionRingsPhoto;
    return chickenNuggetsPhoto;
  }

  // E. Desserts & IJs / IJs & Specials (bijv. 'WerkSundae Aardbeiensaus' blijft altijd ijs!)
  if (cat.includes('dessert') || cat.includes('ijs')) {
    if (name.includes('donut')) return donutAssortedPhoto;
    if (name.includes('apple pie') || name.includes('choco pie') || name.includes('kersen pie') || name.includes('appeltaart') || name.includes('taart')) {
      return applePieSlicePhoto;
    }
    if (name.includes('milkshake') || name.includes('shake')) return drinksShakePhoto;
    if (name.includes('bossche bol')) return bosscheBolPhoto;
    if (name.includes('pannenkoek') || name.includes('poffertje')) return miniPancakesPhoto;
    return dessertIcecreamPhoto;
  }

  // F. WerkMeal Kids
  if (cat.includes('werkmeal') || cat.includes('kids')) {
    if (name.includes('pannenkoek') || name.includes('poffertje')) return miniPancakesPhoto;
    if (name.includes('vis') || name.includes('fish')) return crispyFishBurgerPhoto;
    if (name.includes('wrap')) return tortillaWrapPhoto;
    if (name.includes('nugget')) return chickenNuggetsPhoto;
    if (name.includes('kip') || name.includes('chicken')) return crispyChickenBurgerPhoto;
    return burgerPhoto;
  }

  // G. Koude Dranken & WerkShakes
  if (cat.includes('koude dranken') || cat.includes('energy')) {
    if (name.includes('ijskoffie') || name.includes('frappé') || name.includes('frappe')) return icedCoffeePhoto;
    if (name.includes('chocomel')) return chocolateMilkPhoto;
    if (name.includes('shake') || name.includes('milkshake')) return drinksShakePhoto;
    if (name.includes('fanta orange')) return orangeSodaPhoto;
    if (name.includes('red bull') || name.includes('monster') || name.includes('energy')) return energyDrinkPhoto;
    if (name.includes('fuze tea') || name.includes('ice tea')) return icedTeaPhoto;
    if (name.includes('jus') || name.includes('appelsap')) return orangeJuicePhoto;
    if (name.includes('fanta cassis') || name.includes('fernandes rood') || name.includes('fristi') || name.includes('mogu mogu')) {
      return berrySodaPhoto;
    }
    if (name.includes('sprite') || name.includes('spa ') || name.includes('chaudfontaine') || name.includes('fernandes groen') || name.includes('water')) {
      return clearSparklingPhoto;
    }
    return coldColaPhoto;
  }

  // H. Warme Dranken & Koffie
  if (cat.includes('warme dranken') || cat.includes('koffie')) {
    if (name.includes('thee') || name.includes('muntthee') || name.includes('earl grey') || name.includes('gember') || name.includes('chocomel')) {
      return mintTeaChocoPhoto;
    }
    return coffeeBakeryPhoto;
  }

  // I. Koekploeg: Stroopwafels, Luxe Hollandse Koeken, Koek Bites, Cadeaus
  if (cat.includes('luxe hollandse koeken') || cat.includes('koek bites')) {
    if (name.includes('bossche bol')) return bosscheBolPhoto;
    if (name.includes('appeltaart') || name.includes('taart')) return applePieSlicePhoto;
    return dutchCookiesPhoto;
  }
  if (cat.includes('stroopwafel') || cat.includes('voordeel & cadeaus') || cat.includes('cadeau')) {
    return koekStroopwafelPhoto;
  }

  // J. Voordeelmenu's (per merk en inhoud)
  if (cat.includes('voordeel')) {
    if (prod.brand === 'koekploeg' || prod.id >= 200) {
      if (name.includes('zoete pauze')) return dessertIcecreamPhoto;
      if (name.includes('koffietafel')) return coffeeBakeryPhoto;
      if (name.includes('hollandse koek')) return dutchCookiesPhoto;
      return koekStroopwafelPhoto;
    }
    if (name.includes('koffie')) return coffeeBakeryPhoto;
    if (name.includes('nugget')) return chickenNuggetsPhoto;
    if (name.includes('chicken') || name.includes('kip')) return crispyChickenBurgerPhoto;
    return burgerPhoto;
  }

  // K. Fallback voor custom/overige categorieën (bijv. eigen producten uit Manager-scherm)
  if (name.includes('appelpartje')) return appleSlicesPhoto;
  if (name.includes('pannenkoek') || name.includes('poffertje')) return miniPancakesPhoto;
  if (name.includes('bossche bol')) return bosscheBolPhoto;
  if (name.includes('donut')) return donutAssortedPhoto;
  if (name.includes('appeltaart') || name.includes('apple pie') || name.includes('kersen pie') || name.includes('choco pie') || name.includes('taart')) return applePieSlicePhoto;
  if (name.includes('salade') || name.includes('salad')) return caesarSaladPhoto;
  if (name.includes('burger')) {
    if (name.includes('fish') || name.includes('vis')) return crispyFishBurgerPhoto;
    if (name.includes('chicken') || name.includes('kip')) return crispyChickenBurgerPhoto;
    return burgerPhoto;
  }
  if (name.includes('wrap')) return tortillaWrapPhoto;
  if (name.includes('friet') || name.includes('patat')) {
    if (name.includes('loaded') || name.includes('oorlog') || name.includes('truffel') || name.includes('boeren')) return loadedFriesPhoto;
    if (name.includes('zoete aardappel') || name.includes('twister') || name.includes('krulfriet')) return sweetPotatoFriesPhoto;
    return friesSnacksPhoto;
  }
  if (name.includes('sundae') || name.includes('flurry') || name.includes('softijs') || name.includes(' ijs')) return dessertIcecreamPhoto;
  if (name.includes('shake') || name.includes('milkshake')) return drinksShakePhoto;
  if (name.includes('ijskoffie') || name.includes('frappé') || name.includes('frappe')) return icedCoffeePhoto;
  if (name.includes('warme chocomel') || name.includes('thee') || name.includes('muntthee') || name.includes('earl grey')) return mintTeaChocoPhoto;
  if (name.includes('koffie') || name.includes('cappuccino') || name.includes('espresso') || name.includes('latte')) return coffeeBakeryPhoto;
  if (name.includes('chocomel')) return chocolateMilkPhoto;
  if (name.includes('fanta orange')) return orangeSodaPhoto;
  if (name.includes('red bull') || name.includes('monster') || name.includes('energy')) return energyDrinkPhoto;
  if (name.includes('fuze tea') || name.includes('ice tea')) return icedTeaPhoto;
  if (name.includes('jus') || name.includes('appelsap')) return orangeJuicePhoto;
  if (name.includes('fanta cassis') || name.includes('fernandes rood') || name.includes('fristi') || name.includes('mogu mogu')) return berrySodaPhoto;
  if (name.includes('sprite') || name.includes('spa ') || name.includes('chaudfontaine') || name.includes('water')) return clearSparklingPhoto;
  if (name.includes('cola')) return coldColaPhoto;
  if (name.includes('bitterbal')) return dutchBitterballenPhoto;
  if (name.includes('mozzarella') || name.includes('kaasstengel') || name.includes('kaas tops')) return mozzarellaSticksPhoto;
  if (name.includes('uienringen')) return onionRingsPhoto;
  if (name.includes('nugget') || name.includes('tender') || name.includes('wing')) return chickenNuggetsPhoto;
  if (name.includes('mayo') || name.includes('ketchup') || name.includes('fritessaus') || name.includes('joppiesaus') || name.includes('satésaus') || name.includes('satesaus')) return dippingSaucesPhoto;
  if (name.includes('stroopwafel') || prod.brand === 'koekploeg' || prod.id >= 200) return koekStroopwafelPhoto;
  if (name.includes('koek') || name.includes('cookie')) return dutchCookiesPhoto;

  return burgerPhoto;
}

export interface ProductImagePresentation {
  src: string;
  isCustomAi: boolean;
  imgClassName: string;
}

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

  // Gerichte camera-focus alleen bij bewuste duo-studiofoto's (zonder onnatuurlijke hue-rotate!)
  if (src === dippingSaucesPhoto) {
    if (name.includes('ketchup') || name.includes('chili') || name.includes('samurai') || name.includes('curry') || name.includes('zoetzuur')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-center scale-145',
      };
    }
    if (name.includes('bbq') || name.includes('barbecue') || name.includes('saté') || name.includes('sate')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-[86%_56%] scale-145',
      };
    }
    return {
      src,
      isCustomAi: false,
      imgClassName: 'object-cover object-[14%_56%] scale-145',
    };
  }

  if (src === mintTeaChocoPhoto) {
    if (name.includes('choco')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-[82%_55%] scale-130',
      };
    }
    return {
      src,
      isCustomAi: false,
      imgClassName: 'object-cover object-[24%_58%] scale-130',
    };
  }

  if (src === donutAssortedPhoto) {
    if (name.includes('choco') || name.includes('hazelnoot')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-[78%_54%] scale-125',
      };
    }
    if (name.includes('roze')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-[24%_54%] scale-125',
      };
    }
  }

  if (src === dutchCookiesPhoto) {
    if (name.includes('cookie')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-[78%_60%] scale-125',
      };
    }
    if (name.includes('gevulde') || name.includes('amandel') || name.includes('kano') || name.includes('boterkoek')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-[26%_58%] scale-120',
      };
    }
  }

  if (src === sweetPotatoFriesPhoto) {
    if (name.includes('twister') || name.includes('krulfriet')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-[70%_50%] scale-115',
      };
    }
    if (name.includes('zoete aardappel')) {
      return {
        src,
        isCustomAi: false,
        imgClassName: 'object-cover object-[32%_50%] scale-115',
      };
    }
  }

  // Zuivere, gecentreerde presentatie zonder kleurvervormende filters of willekeurige uitsnedes
  return {
    src,
    isCustomAi: false,
    imgClassName: 'object-cover object-center',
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
