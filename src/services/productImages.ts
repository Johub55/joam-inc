import burgerPhoto from '../assets/images/burger_photo_1795428862441.jpg';
import friesSnacksPhoto from '../assets/images/fries_snacks_photo_1795428862053.jpg';
import koekStroopwafelPhoto from '../assets/images/koek_stroopwafel_photo_1795428864030.jpg';
import drinksShakePhoto from '../assets/images/drinks_shake_photo_1795428862851.jpg';
import dessertIcecreamPhoto from '../assets/images/dessert_icecream_photo_1795428862822.jpg';
import coffeeBakeryPhoto from '../assets/images/coffee_bakery_photo_1795428862322.jpg';
import { Product } from '../types';

export type FoodPhotoPresetKey = 'burger' | 'fries' | 'koek' | 'drinks' | 'dessert' | 'coffee';

export const FOOD_PHOTO_PRESETS: Array<{
  id: FoodPhotoPresetKey;
  label: string;
  src: string;
}> = [
  { id: 'burger', label: 'Burgers & Broodjes', src: burgerPhoto },
  { id: 'fries', label: 'Friet & Snacks', src: friesSnacksPhoto },
  { id: 'drinks', label: 'Dranken & Shakes', src: drinksShakePhoto },
  { id: 'coffee', label: 'Koffie & Gebak', src: coffeeBakeryPhoto },
  { id: 'dessert', label: 'Desserts & IJs', src: dessertIcecreamPhoto },
  { id: 'koek', label: 'Koeken & Stroopwafels', src: koekStroopwafelPhoto }
];

const PRESET_SRC_MAP: Record<FoodPhotoPresetKey, string> = {
  burger: burgerPhoto,
  fries: friesSnacksPhoto,
  koek: koekStroopwafelPhoto,
  drinks: drinksShakePhoto,
  dessert: dessertIcecreamPhoto,
  coffee: coffeeBakeryPhoto
};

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

  // Bakery / Stroopwafel / Koek
  if (
    cat.includes('stroopwafel') ||
    cat.includes('koek') ||
    name.includes('stroopwafel') ||
    name.includes('gevulde koek') ||
    name.includes('boterkoek') ||
    name.includes('speculaas')
  ) {
    return koekStroopwafelPhoto;
  }

  // Hot drinks & Bakery pastries
  if (
    cat.includes('koffie') ||
    cat.includes('warme dranken') ||
    cat.includes('bakkerij') ||
    name.includes('koffie') ||
    name.includes('cappuccino') ||
    name.includes('espresso') ||
    name.includes('latte') ||
    name.includes('thee') ||
    name.includes('chocomel') ||
    name.includes('croissant') ||
    name.includes('muffin') ||
    name.includes('donut') ||
    name.includes('appelflap') ||
    name.includes('taart')
  ) {
    return coffeeBakeryPhoto;
  }

  // Desserts & Ice cream
  if (
    cat.includes('dessert') ||
    cat.includes('ijs') ||
    name.includes('sundae') ||
    name.includes('flurry') ||
    name.includes('ijs') ||
    name.includes('mcflurry') ||
    name.includes('brownie')
  ) {
    return dessertIcecreamPhoto;
  }

  // Cold drinks & Shakes
  if (
    cat.includes('koude dranken') ||
    cat.includes('shake') ||
    cat.includes('drank') ||
    name.includes('cola') ||
    name.includes('fanta') ||
    name.includes('sprite') ||
    name.includes('shake') ||
    name.includes('fris') ||
    name.includes('water') ||
    name.includes('sap') ||
    name.includes('ice tea') ||
    name.includes('red bull') ||
    name.includes('bier') ||
    name.includes('wijn')
  ) {
    return drinksShakePhoto;
  }

  // Fries, snacks, chicken, sauces
  if (
    cat.includes('friet') ||
    cat.includes('snack') ||
    cat.includes('chicken') ||
    cat.includes('kip') ||
    cat.includes('saus') ||
    cat.includes('dip') ||
    name.includes('friet') ||
    name.includes('patat') ||
    name.includes('nugget') ||
    name.includes('tender') ||
    name.includes('kroket') ||
    name.includes('frikandel') ||
    name.includes('kaassouffl') ||
    name.includes('bitterbal') ||
    name.includes('saus') ||
    name.includes('mayo') ||
    name.includes('ketchup')
  ) {
    return friesSnacksPhoto;
  }

  // Burgers, wraps, kids meals, savory mains
  if (prod.brand === 'koekploeg' || prod.id >= 200) {
    return koekStroopwafelPhoto;
  }

  return burgerPhoto;
}
