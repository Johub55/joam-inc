import { Product, ProductOption } from '../types';

// Herbruikbare keuzemenu's voor drankjes
const COLD_SODA_OPTIONS: ProductOption[] = [
  {
    id: 'drink_size',
    name: 'Formaat',
    multipleSelection: false,
    choices: [
      { name: 'Klein (250ml)', priceAdjustment: -0.40 },
      { name: 'Medium (400ml)', priceAdjustment: 0 },
      { name: 'Groot (500ml)', priceAdjustment: 0.60 }
    ]
  },
  {
    id: 'drink_ice',
    name: 'IJs',
    multipleSelection: false,
    choices: [
      { name: 'Normaal ijs', priceAdjustment: 0 },
      { name: 'Weinig ijs', priceAdjustment: 0 },
      { name: 'Zonder ijs', priceAdjustment: 0 }
    ]
  }
];

const BOTTLED_DRINK_OPTIONS: ProductOption[] = [
  {
    id: 'bottle_serve',
    name: 'Serveren',
    multipleSelection: false,
    choices: [
      { name: 'Gekoeld (standaard)', priceAdjustment: 0 },
      { name: 'Met glas & ijs', priceAdjustment: 0 },
      { name: 'Zonder rietje', priceAdjustment: 0 }
    ]
  }
];

const ICED_COFFEE_OPTIONS: ProductOption[] = [
  {
    id: 'iced_coffee_size',
    name: 'Formaat',
    multipleSelection: false,
    choices: [
      { name: 'Medium', priceAdjustment: 0 },
      { name: 'Groot', priceAdjustment: 0.70 }
    ]
  },
  {
    id: 'iced_coffee_extra',
    name: 'Extra',
    multipleSelection: true,
    choices: [
      { name: 'Slagroom', priceAdjustment: 0.50 },
      { name: 'Extra espressoshot', priceAdjustment: 0.65 },
      { name: 'Havermelk', priceAdjustment: 0.40 }
    ]
  }
];

const HOT_COFFEE_OPTIONS: ProductOption[] = [
  {
    id: 'coffee_size',
    name: 'Formaat',
    multipleSelection: false,
    choices: [
      { name: 'Normaal', priceAdjustment: 0 },
      { name: 'Groot', priceAdjustment: 0.60 }
    ]
  },
  {
    id: 'coffee_milk',
    name: 'Melk',
    multipleSelection: false,
    choices: [
      { name: 'Volle melk', priceAdjustment: 0 },
      { name: 'Havermelk', priceAdjustment: 0.40 },
      { name: 'Lactosevrij', priceAdjustment: 0.35 },
      { name: 'Zwart / geen melk', priceAdjustment: 0 }
    ]
  },
  {
    id: 'coffee_extra',
    name: 'Extra',
    multipleSelection: true,
    choices: [
      { name: 'Suiker', priceAdjustment: 0 },
      { name: 'Extra shot', priceAdjustment: 0.65 },
      { name: 'Slagroom', priceAdjustment: 0.45 },
      { name: 'Karamelsiroop', priceAdjustment: 0.40 }
    ]
  }
];

const HOT_TEA_OPTIONS: ProductOption[] = [
  {
    id: 'tea_size',
    name: 'Formaat',
    multipleSelection: false,
    choices: [
      { name: 'Normaal', priceAdjustment: 0 },
      { name: 'Groot', priceAdjustment: 0.50 }
    ]
  },
  {
    id: 'tea_extra',
    name: 'Extra',
    multipleSelection: true,
    choices: [
      { name: 'Honing', priceAdjustment: 0 },
      { name: 'Citroen', priceAdjustment: 0 },
      { name: 'Suiker', priceAdjustment: 0 }
    ]
  }
];

const HOT_CHOCO_OPTIONS: ProductOption[] = [
  {
    id: 'choco_size',
    name: 'Formaat',
    multipleSelection: false,
    choices: [
      { name: 'Normaal', priceAdjustment: 0 },
      { name: 'Groot', priceAdjustment: 0.60 }
    ]
  },
  {
    id: 'choco_cream',
    name: 'Topping',
    multipleSelection: false,
    choices: [
      { name: 'Met slagroom', priceAdjustment: 0 },
      { name: 'Zonder slagroom', priceAdjustment: 0 },
      { name: 'Extra slagroom', priceAdjustment: 0.45 }
    ]
  }
];

const WERKSHAKE_SIZE_AND_CREAM: ProductOption[] = [
  {
    id: 'werkshake_size',
    name: 'Formaat',
    multipleSelection: false,
    choices: [
      { name: 'Medium', priceAdjustment: 0 },
      { name: 'Klein', priceAdjustment: -0.50 },
      { name: 'Groot', priceAdjustment: 0.70 }
    ]
  },
  {
    id: 'werkshake_flavor',
    name: 'Smaak',
    multipleSelection: false,
    choices: [
      { name: '🍓 Aardbei', priceAdjustment: 0 },
      { name: '🍫 Chocolade', priceAdjustment: 0 },
      { name: '🥛 Vanille', priceAdjustment: 0 },
      { name: '🍌 Banaan', priceAdjustment: 0 },
      { name: '🍮 Karamel Zeezout', priceAdjustment: 0.25 },
      { name: '🥭 Mango Passie', priceAdjustment: 0.25 },
      { name: '🍪 Oreo', priceAdjustment: 0.40 },
      { name: '🫐 Wit & Bosbes', priceAdjustment: 0.40 }
    ]
  },
  {
    id: 'werkshake_topping',
    name: 'Topping',
    multipleSelection: false,
    choices: [
      { name: 'Zonder slagroom', priceAdjustment: 0 },
      { name: 'Met slagroom', priceAdjustment: 0.45 }
    ]
  }
];

const COMBO_DRINK_CHOICES = [
  { name: '🥤 Cola Regular', priceAdjustment: 0 },
  { name: '🥤 Cola Zero', priceAdjustment: 0 },
  { name: '🍊 Fanta Orange', priceAdjustment: 0 },
  { name: '🍇 Fanta Cassis', priceAdjustment: 0 },
  { name: '🥤 Sprite Zero', priceAdjustment: 0 },
  { name: '🍑 Fuze Tea Black', priceAdjustment: 0 },
  { name: '🍵 Fuze Tea Green', priceAdjustment: 0 },
  { name: '🍒 Fernandes Rood', priceAdjustment: 0 },
  { name: '🍈 Fernandes Groen', priceAdjustment: 0 },
  { name: '💧 Spa Blauw', priceAdjustment: 0 },
  { name: '💧 Spa Rood', priceAdjustment: 0 },
  { name: '🍫 Chocomel', priceAdjustment: 0.25 },
  { name: '🍓 WerkShake Aardbei', priceAdjustment: 0.80 },
  { name: '🍫 WerkShake Choco', priceAdjustment: 0.80 },
  { name: '🥛 WerkShake Vanille', priceAdjustment: 0.80 }
];

const KOEK_HOT_DRINK_CHOICES = [
  { name: '☕ Koffie Compleet', priceAdjustment: 0 },
  { name: '☕ Cappuccino', priceAdjustment: 0.35 },
  { name: '☕ Latte Karamel', priceAdjustment: 0.60 },
  { name: '🍫 Warme Chocomel', priceAdjustment: 0.45 },
  { name: '🍵 Muntthee', priceAdjustment: 0 },
  { name: '🫖 Gember-Citroen', priceAdjustment: 0 }
];

export const DEFAULT_PRODUCTS: Product[] = [
  // ==========================================
  // 🍔 BURGERS & WRAPS
  // ==========================================
  { id: 0, name: "✨ Eigen WerkBurger", price: 6.95, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 1, name: "Classic WerkBurger", price: 6.25, salePrice: 3.95, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 2, name: "Double WerkBurger", price: 8.25, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 3, name: "Triple WerkBurger", price: 9.45, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 4, name: "Giga WerkBurger", price: 10.95, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 5, name: "WerkTasty Bacon", price: 7.65, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 6, name: "Double WerkTasty", price: 9.15, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 7, name: "WerkPounder Royal", price: 6.45, salePrice: 4.25, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 8, name: "Double WerkPounder", price: 7.95, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 9, name: "BBQ WerkRib", price: 6.75, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🥩", inStock: true },
  { id: 10, name: "WerkChicken", price: 5.95, salePrice: 3.50, onSale: false, cat: "Burgers & Wraps", emoji: "🍗", inStock: true },
  { id: 11, name: "Spicy WerkChicken", price: 6.15, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🌶️", inStock: true },
  { id: 12, name: "Crispy Chicken Deluxe", price: 6.95, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍗", inStock: true },
  { id: 13, name: "Chicken Mozza Bacon", price: 7.45, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍗", inStock: true },
  { id: 14, name: "WerkFish Burger", price: 5.45, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🐟", inStock: true },
  { id: 15, name: "Double WerkFish", price: 6.95, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🐟", inStock: true },
  { id: 16, name: "WerkKroket", price: 4.25, salePrice: 2.50, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 17, name: "Double WerkKroket", price: 5.75, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 18, name: "Cheeseburger", price: 2.50, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🧀", inStock: true },
  { id: 19, name: "Double Cheeseburger", price: 4.25, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🧀", inStock: true },
  { id: 20, name: "Triple Cheeseburger", price: 5.45, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🧀", inStock: true },
  { id: 21, name: "Hamburger", price: 2.10, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 22, name: "WerkPlant Burger", price: 6.35, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🌱", inStock: true },
  { id: 23, name: "Double WerkPlant", price: 7.85, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🌱", inStock: true },
  { id: 24, name: "WerkMaster Angus", price: 8.50, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍔", inStock: true },
  { id: 25, name: "Bacon Cheese Deluxe", price: 6.85, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🥓", inStock: true },
  { id: 26, name: "Crispy Onion BBQ", price: 7.20, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🧅", inStock: true },
  { id: 27, name: "Truffel Burger", price: 7.95, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍄", inStock: true },
  { id: 28, name: "Jalapeño Smash", price: 6.95, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🌶️", inStock: true },
  { id: 29, name: "Boerenburger Ei & Spek", price: 7.50, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🍳", inStock: true },
  { id: 30, name: "Chili Cheese Burger", price: 5.95, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🧀", inStock: true },
  { id: 31, name: "Wrap Honing-Mosterd", price: 6.45, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🌯", inStock: true },
  { id: 32, name: "Wrap Sweet Chili", price: 6.45, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🌯", inStock: true },
  { id: 33, name: "Spicy Wrap Jalapeño", price: 6.65, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🌯", inStock: true },
  { id: 34, name: "Wrap Truffel Kip", price: 6.95, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🌯", inStock: true },
  { id: 35, name: "Veggie Wrap Avocado", price: 6.45, salePrice: 0, onSale: false, cat: "Burgers & Wraps", emoji: "🥑", inStock: true },

  // ==========================================
  // 🍗 CHICKEN & SNACKS
  // ==========================================
  { id: 36, name: "4 WerkNuggets", price: 3.95, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🍗", inStock: true },
  { id: 37, name: "6 WerkNuggets", price: 5.35, salePrice: 3.25, onSale: false, cat: "Chicken & Snacks", emoji: "🍗", inStock: true },
  { id: 38, name: "9 WerkNuggets", price: 6.95, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🍗", inStock: true },
  { id: 39, name: "12 WerkNuggets", price: 8.45, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🍗", inStock: true },
  { id: 40, name: "20 WerkNuggets", price: 11.95, salePrice: 8.95, onSale: false, cat: "Chicken & Snacks", emoji: "🍗", inStock: true },
  { id: 41, name: "40 WerkNuggets", price: 21.50, salePrice: 17.50, onSale: false, cat: "Chicken & Snacks", emoji: "🍗", inStock: true },
  { id: 42, name: "6 Spicy Nuggets", price: 5.65, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🌶️", inStock: true },
  { id: 43, name: "9 Spicy Nuggets", price: 7.25, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🌶️", inStock: true },
  { id: 44, name: "20 Spicy Nuggets", price: 12.95, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🌶️", inStock: true },
  { id: 45, name: "Family ShareBox", price: 17.50, salePrice: 14.50, onSale: false, cat: "Chicken & Snacks", emoji: "🎁", inStock: true },
  { id: 46, name: "3 Crispy Tenders", price: 5.75, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🍗", inStock: true },
  { id: 47, name: "5 Crispy Tenders", price: 8.25, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🍗", inStock: true },
  { id: 48, name: "8 Crispy Tenders", price: 11.25, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🍗", inStock: true },
  { id: 49, name: "12 Crispy Tenders", price: 15.95, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🍗", inStock: true },
  { id: 50, name: "Chili Cheese 6st", price: 4.25, salePrice: 2.95, onSale: false, cat: "Chicken & Snacks", emoji: "🧀", inStock: true },
  { id: 51, name: "Chili Cheese 9st", price: 5.95, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🧀", inStock: true },
  { id: 52, name: "Chili Cheese 15st", price: 8.95, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🧀", inStock: true },
  { id: 53, name: "Mozzarella Sticks 4st", price: 3.95, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🧀", inStock: true },
  { id: 54, name: "Mozzarella Sticks 8st", price: 6.75, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🧀", inStock: true },
  { id: 55, name: "Hot Wings 5st", price: 5.85, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🌶️", inStock: true },
  { id: 56, name: "Hot Wings 8st", price: 8.75, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🌶️", inStock: true },
  { id: 57, name: "Hot Wings 15st", price: 14.50, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🌶️", inStock: true },
  { id: 58, name: "Bitterballen 6st", price: 4.45, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🧆", inStock: true },
  { id: 59, name: "Kip Popcorn", price: 4.25, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🍿", inStock: true },
  { id: 60, name: "Uienringen 8st", price: 3.95, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🧅", inStock: true },
  { id: 61, name: "Kaasstengels 6st", price: 4.35, salePrice: 0, onSale: false, cat: "Chicken & Snacks", emoji: "🧀", inStock: true },

  // ==========================================
  // 🍟 FRIET & SIDES
  // ==========================================
  { id: 62, name: "Kleine WerkFriet", price: 2.85, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍟", inStock: true },
  { id: 63, name: "Medium WerkFriet", price: 3.65, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍟", inStock: true },
  { id: 64, name: "Grote WerkFriet", price: 4.15, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍟", inStock: true },
  { id: 65, name: "Twister Friet Medium", price: 4.25, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍟", inStock: true },
  { id: 66, name: "Twister Friet Groot", price: 4.85, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍟", inStock: true },
  { id: 67, name: "Zoete Aardappel Friet", price: 4.75, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍟", inStock: true },
  { id: 68, name: "WerkFriet Oorlog", price: 4.65, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍟", inStock: true },
  { id: 69, name: "WerkFriet Truffel", price: 4.95, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍟", inStock: true },
  { id: 70, name: "Loaded Friet Cheddar", price: 5.65, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍟", inStock: true },
  { id: 71, name: "Loaded Friet BBQ Kip", price: 5.95, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍟", inStock: true },
  { id: 72, name: "Boerenfrieten Mayo", price: 4.45, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍟", inStock: true },
  { id: 73, name: "Salade Krokante Kip", price: 5.95, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🥗", inStock: true },
  { id: 74, name: "Caesar Salade", price: 5.75, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🥗", inStock: true },
  { id: 75, name: "Side Salad", price: 3.25, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🥗", inStock: true },
  { id: 76, name: "Appelpartjes", price: 2.10, salePrice: 0, onSale: false, cat: "Friet & Sides", emoji: "🍏", inStock: true },

  // ==========================================
  // 🥤 KOUDE DRANKEN & WERKSHAKES
  // ==========================================
  { id: 77, name: "Coca-Cola Zero", price: 3.35, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🥤", inStock: true, options: COLD_SODA_OPTIONS },
  { id: 78, name: "Coca-Cola", price: 3.35, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🥤", inStock: true, options: COLD_SODA_OPTIONS },
  { id: 79, name: "Fanta Orange", price: 3.35, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🥤", inStock: true, options: COLD_SODA_OPTIONS },
  { id: 80, name: "Fanta Cassis", price: 3.35, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🍇", inStock: true, options: COLD_SODA_OPTIONS },
  { id: 81, name: "Sprite Zero", price: 3.35, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🥤", inStock: true, options: COLD_SODA_OPTIONS },
  { id: 82, name: "Fuze Tea Black", price: 3.35, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🥤", inStock: true, options: COLD_SODA_OPTIONS },
  { id: 83, name: "Fuze Tea Green", price: 3.35, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🥤", inStock: true, options: COLD_SODA_OPTIONS },
  { id: 84, name: "Fuze Tea Mango", price: 3.45, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🥤", inStock: true, options: COLD_SODA_OPTIONS },
  { id: 85, name: "Fernandes Rood", price: 3.25, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🍒", inStock: true, options: COLD_SODA_OPTIONS },
  { id: 86, name: "Fernandes Groen", price: 3.25, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🍈", inStock: true, options: COLD_SODA_OPTIONS },
  { id: 87, name: "Spa Blauw", price: 2.95, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "💧", inStock: true, options: BOTTLED_DRINK_OPTIONS },
  { id: 88, name: "Spa Rood", price: 2.95, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "💧", inStock: true, options: BOTTLED_DRINK_OPTIONS },
  { id: 89, name: "Jus d'Orange", price: 3.75, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🍊", inStock: true, options: COLD_SODA_OPTIONS },
  { id: 90, name: "Chocomel Koud", price: 3.25, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🍫", inStock: true, options: BOTTLED_DRINK_OPTIONS },
  { id: 91, name: "Fristi", price: 3.25, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🍓", inStock: true, options: BOTTLED_DRINK_OPTIONS },
  {
    id: 92,
    name: "WerkShake",
    price: 4.10,
    salePrice: 0,
    onSale: false,
    cat: "Koude Dranken & WerkShakes",
    emoji: "🥤",
    inStock: true,
    brand: 'werkpay',
    options: WERKSHAKE_SIZE_AND_CREAM
  },
  {
    id: 93,
    name: "Mogu Mogu",
    price: 3.50,
    salePrice: 0,
    onSale: false,
    cat: "Koude Dranken & WerkShakes",
    emoji: "🧃",
    inStock: true,
    brand: 'werkpay',
    options: [
      {
        id: 'mogumogu_flavor',
        name: 'Smaak',
        multipleSelection: false,
        choices: [
          { name: '🥭 Mango', priceAdjustment: 0 },
          { name: '🍈 Lychee', priceAdjustment: 0 },
          { name: '🍓 Aardbei', priceAdjustment: 0 },
          { name: '🍑 Perzik', priceAdjustment: 0 },
          { name: '🍈 Meloen', priceAdjustment: 0 },
          { name: '🍇 Druif', priceAdjustment: 0 }
        ]
      },
      {
        id: 'mogumogu_serve',
        name: 'Serveren',
        multipleSelection: false,
        choices: [
          { name: 'Gekoeld (standaard)', priceAdjustment: 0 },
          { name: 'Met ijsblokjes', priceAdjustment: 0 }
        ]
      }
    ]
  },

  // ==========================================
  // 🍦 DESSERTS & IJS
  // ==========================================
  { id: 100, name: "WerkFlurry Oreo", price: 4.35, salePrice: 2.95, onSale: false, cat: "Desserts & IJs", emoji: "🍨", inStock: true },
  { id: 101, name: "WerkFlurry M&M's", price: 4.35, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍦", inStock: true },
  { id: 102, name: "WerkFlurry Biscoff", price: 4.50, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍪", inStock: true },
  { id: 103, name: "WerkFlurry Stroopwafel", price: 4.50, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🧇", inStock: true },
  { id: 104, name: "WerkFlurry Karamel", price: 4.50, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍮", inStock: true },
  { id: 105, name: "WerkFlurry Framboos", price: 4.60, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍓", inStock: true },
  { id: 106, name: "WerkFlurry Smarties", price: 4.40, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍬", inStock: true },
  { id: 107, name: "WerkFlurry Pistache", price: 4.75, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🥜", inStock: true },
  { id: 108, name: "WerkSundae Aardbei", price: 3.60, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍓", inStock: true },
  { id: 109, name: "WerkSundae Choco", price: 3.60, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍫", inStock: true },
  { id: 110, name: "WerkSundae Karamel", price: 3.60, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍮", inStock: true },
  { id: 111, name: "WerkSundae Pistache", price: 3.85, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🥜", inStock: true },
  { id: 112, name: "Apple Pie", price: 2.20, salePrice: 1.50, onSale: false, cat: "Desserts & IJs", emoji: "🥧", inStock: true },
  { id: 113, name: "Choco Pie", price: 2.40, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍫", inStock: true },
  { id: 114, name: "Kersen Pie", price: 2.40, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍒", inStock: true },
  { id: 115, name: "Softijs Hoorntje", price: 1.95, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍦", inStock: true },
  { id: 116, name: "Softijs Choco Dip", price: 2.35, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍦", inStock: true },
  { id: 117, name: "Donut Roze", price: 2.25, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍩", inStock: true },
  { id: 118, name: "Donut Hazelnoot", price: 2.45, salePrice: 0, onSale: false, cat: "Desserts & IJs", emoji: "🍩", inStock: true },

  // ==========================================
  // 🎁 WERKMEAL KIDS
  // ==========================================
  { id: 119, name: "WerkMeal Hamburger", price: 5.95, salePrice: 0, onSale: false, cat: "WerkMeal Kids", emoji: "🎁", inStock: true },
  { id: 120, name: "WerkMeal Cheeseburger", price: 5.95, salePrice: 0, onSale: false, cat: "WerkMeal Kids", emoji: "🎁", inStock: true },
  { id: 121, name: "WerkMeal 4 Nuggets", price: 5.95, salePrice: 0, onSale: false, cat: "WerkMeal Kids", emoji: "🎁", inStock: true },
  { id: 122, name: "WerkMeal Kipburger", price: 5.95, salePrice: 0, onSale: false, cat: "WerkMeal Kids", emoji: "🎁", inStock: true },
  { id: 123, name: "WerkMeal Mini Wrap", price: 5.95, salePrice: 0, onSale: false, cat: "WerkMeal Kids", emoji: "🎁", inStock: true },
  { id: 124, name: "WerkMeal Visburger", price: 5.95, salePrice: 0, onSale: false, cat: "WerkMeal Kids", emoji: "🎁", inStock: true },
  { id: 125, name: "WerkMeal Pannenkoekjes", price: 5.95, salePrice: 0, onSale: false, cat: "WerkMeal Kids", emoji: "🥞", inStock: true },

  // ==========================================
  // 🥫 SAUZEN & WERKDIPS
  // ==========================================
  { id: 126, name: "Fritessaus", price: 0.80, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 127, name: "Zaanse Mayo", price: 0.80, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 128, name: "WerkSaus", price: 0.90, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 129, name: "Zoetzure Saus", price: 0.80, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 130, name: "BBQ Saus", price: 0.80, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 131, name: "Currysaus", price: 0.80, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 132, name: "Sweet Chili", price: 0.85, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 133, name: "Honing-Mosterd", price: 0.85, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 134, name: "Truffel Mayo", price: 0.95, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 135, name: "Samuraisaus", price: 0.85, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 136, name: "Knoflooksaus", price: 0.85, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 137, name: "Satésaus", price: 1.10, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥜", inStock: true },
  { id: 138, name: "Heinz Ketchup", price: 0.80, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 139, name: "Belgische Mayo", price: 0.80, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },
  { id: 140, name: "Joppiesaus", price: 0.85, salePrice: 0, onSale: false, cat: "Sauzen & WerkDips", emoji: "🥫", inStock: true },

  // ==========================================
  // ⚡ EXTRA KOUDE DRANKEN & ENERGY
  // ==========================================
  { id: 141, name: "Red Bull", price: 3.75, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "⚡", inStock: true, options: BOTTLED_DRINK_OPTIONS },
  { id: 142, name: "Red Bull Sugarfree", price: 3.75, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "⚡", inStock: true, options: BOTTLED_DRINK_OPTIONS },
  { id: 143, name: "Monster Energy", price: 3.95, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "⚡", inStock: true, options: BOTTLED_DRINK_OPTIONS },
  { id: 144, name: "Chaudfontaine Rood", price: 2.95, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "💧", inStock: true, options: BOTTLED_DRINK_OPTIONS },
  { id: 145, name: "Chaudfontaine Blauw", price: 2.95, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "💧", inStock: true, options: BOTTLED_DRINK_OPTIONS },
  { id: 146, name: "Appelsap", price: 3.25, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🍏", inStock: true, options: BOTTLED_DRINK_OPTIONS },
  { id: 147, name: "IJskoffie Karamel", price: 3.95, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🧋", inStock: true, options: ICED_COFFEE_OPTIONS },
  { id: 148, name: "IJskoffie Vanille", price: 3.95, salePrice: 0, onSale: false, cat: "Koude Dranken & WerkShakes", emoji: "🧋", inStock: true, options: ICED_COFFEE_OPTIONS },

  // ==========================================
  // ☕ WARME DRANKEN & KOFFIE
  // ==========================================
  { id: 149, name: "WerkKoffie", price: 2.65, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "☕", inStock: true, options: HOT_COFFEE_OPTIONS },
  { id: 150, name: "Cappuccino", price: 3.25, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "☕", inStock: true, options: HOT_COFFEE_OPTIONS },
  { id: 151, name: "Latte Macchiato", price: 3.65, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "☕", inStock: true, options: HOT_COFFEE_OPTIONS },
  { id: 152, name: "Espresso", price: 2.35, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "☕", inStock: true, options: [{ id: 'esp_size', name: 'Shot', multipleSelection: false, choices: [{ name: 'Enkel', priceAdjustment: 0 }, { name: 'Dubbel', priceAdjustment: 0.70 }] }] },
  { id: 153, name: "Warme Chocomel", price: 3.45, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "🍫", inStock: true, options: HOT_CHOCO_OPTIONS },
  { id: 154, name: "Muntthee", price: 3.25, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "🍵", inStock: true, options: HOT_TEA_OPTIONS },
  { id: 155, name: "Earl Grey Thee", price: 2.65, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "🫖", inStock: true, options: HOT_TEA_OPTIONS },

  // ==========================================
  // 🎁 VOORDEELMENU'S
  // ==========================================
  {
    id: 156,
    name: "WerkBurger Menu",
    price: 11.45,
    salePrice: 9.25,
    onSale: true,
    cat: "Voordeelmenu's",
    emoji: "🍔",
    inStock: true,
    brand: 'werkpay',
    options: [
      {
        id: 'vm_burger_main',
        name: '1. Burger',
        multipleSelection: false,
        choices: [
          { name: '🍔 Classic WerkBurger', priceAdjustment: 0 },
          { name: '🍔 WerkPounder Royal', priceAdjustment: 0 },
          { name: '🧀 WerkTasty Bacon', priceAdjustment: 0.95 },
          { name: '🍔 Double WerkBurger', priceAdjustment: 1.25 },
          { name: '🌱 WerkPlant Burger', priceAdjustment: 0 }
        ]
      },
      {
        id: 'vm_burger_size',
        name: '2. Formaat',
        multipleSelection: false,
        choices: [
          { name: '🍟 Medium Friet + Drank', priceAdjustment: 0 },
          { name: '🍟 Groot Friet + Drank', priceAdjustment: 0.85 },
          { name: '🌀 Twister Friet + Drank', priceAdjustment: 0.75 }
        ]
      },
      {
        id: 'vm_burger_drink',
        name: '3. Drankje',
        multipleSelection: false,
        choices: COMBO_DRINK_CHOICES
      },
      {
        id: 'vm_burger_sauce',
        name: '4. Saus',
        multipleSelection: false,
        choices: [
          { name: '🥫 Fritessaus', priceAdjustment: 0 },
          { name: '🥫 Zaanse Mayo', priceAdjustment: 0 },
          { name: '🍅 Heinz Ketchup', priceAdjustment: 0 },
          { name: '🥫 WerkSaus', priceAdjustment: 0.25 },
          { name: '🥫 Joppiesaus', priceAdjustment: 0.25 }
        ]
      }
    ]
  },
  {
    id: 157,
    name: "Kip & Wrap Menu",
    price: 11.25,
    salePrice: 8.95,
    onSale: true,
    cat: "Voordeelmenu's",
    emoji: "🍗",
    inStock: true,
    brand: 'werkpay',
    options: [
      {
        id: 'vm_chicken_main',
        name: '1. Kipburger of Wrap',
        multipleSelection: false,
        choices: [
          { name: '🍗 WerkChicken', priceAdjustment: 0 },
          { name: '🌶️ Spicy WerkChicken', priceAdjustment: 0 },
          { name: '🍗 Crispy Chicken Deluxe', priceAdjustment: 0.75 },
          { name: '🌯 Wrap Honing-Mosterd', priceAdjustment: 0 },
          { name: '🌯 Wrap Sweet Chili', priceAdjustment: 0 }
        ]
      },
      {
        id: 'vm_chicken_size',
        name: '2. Formaat',
        multipleSelection: false,
        choices: [
          { name: '🍟 Medium Friet + Drank', priceAdjustment: 0 },
          { name: '🍟 Groot Friet + Drank', priceAdjustment: 0.85 },
          { name: '🥗 Side Salad + Drank', priceAdjustment: 0 }
        ]
      },
      {
        id: 'vm_chicken_drink',
        name: '3. Drankje',
        multipleSelection: false,
        choices: COMBO_DRINK_CHOICES
      },
      {
        id: 'vm_chicken_sauce',
        name: '4. Saus',
        multipleSelection: false,
        choices: [
          { name: '🥫 Zoetzure Saus', priceAdjustment: 0 },
          { name: '🥫 Fritessaus', priceAdjustment: 0 },
          { name: '🥫 Honing-Mosterd', priceAdjustment: 0 },
          { name: '🥫 BBQ Saus', priceAdjustment: 0 }
        ]
      }
    ]
  },
  {
    id: 158,
    name: "Nuggets 9st Menu",
    price: 10.50,
    salePrice: 8.50,
    onSale: true,
    cat: "Voordeelmenu's",
    emoji: "🍗",
    inStock: true,
    brand: 'werkpay',
    options: [
      {
        id: 'vm_nugget_type',
        name: '1. Nuggets',
        multipleSelection: false,
        choices: [
          { name: '🍗 9 Classic Nuggets', priceAdjustment: 0 },
          { name: '🌶️ 9 Spicy Nuggets', priceAdjustment: 0.30 },
          { name: '🍗 6 Nuggets + 3 Tenders', priceAdjustment: 0.95 }
        ]
      },
      {
        id: 'vm_nugget_side',
        name: '2. Friet',
        multipleSelection: false,
        choices: [
          { name: '🍟 Medium WerkFriet', priceAdjustment: 0 },
          { name: '🍟 Grote WerkFriet', priceAdjustment: 0.85 },
          { name: '🍠 Zoete Aardappel Friet', priceAdjustment: 0.75 }
        ]
      },
      {
        id: 'vm_nugget_drink',
        name: '3. Drankje',
        multipleSelection: false,
        choices: COMBO_DRINK_CHOICES
      },
      {
        id: 'vm_nugget_sauces',
        name: '4. Dips (max 2)',
        multipleSelection: true,
        choices: [
          { name: '🥫 Zoetzure Saus', priceAdjustment: 0 },
          { name: '🥫 BBQ Saus', priceAdjustment: 0 },
          { name: '🥫 Fritessaus', priceAdjustment: 0 },
          { name: '🥫 Honing-Mosterd', priceAdjustment: 0 },
          { name: '🌶️ Samuraisaus', priceAdjustment: 0 }
        ]
      }
    ]
  },
  {
    id: 159,
    name: "Duo Menu (2p)",
    price: 18.50,
    salePrice: 14.95,
    onSale: true,
    cat: "Voordeelmenu's",
    emoji: "🎁",
    inStock: true,
    brand: 'werkpay',
    options: [
      {
        id: 'vm_duo_item1',
        name: '1. 1e Burger / Wrap',
        multipleSelection: false,
        choices: [
          { name: '🍔 Classic WerkBurger', priceAdjustment: 0 },
          { name: '🍗 WerkChicken', priceAdjustment: 0 },
          { name: '🧀 Double Cheeseburger', priceAdjustment: 0 },
          { name: '🌯 Wrap Sweet Chili', priceAdjustment: 0 }
        ]
      },
      {
        id: 'vm_duo_item2',
        name: '2. 2e Burger / Wrap',
        multipleSelection: false,
        choices: [
          { name: '🍔 Classic WerkBurger', priceAdjustment: 0 },
          { name: '🍗 WerkChicken', priceAdjustment: 0 },
          { name: '🍔 WerkKroket', priceAdjustment: 0 },
          { name: '🐟 WerkFish Burger', priceAdjustment: 0 }
        ]
      },
      {
        id: 'vm_duo_drink1',
        name: '3. 1e Drankje',
        multipleSelection: false,
        choices: COMBO_DRINK_CHOICES
      },
      {
        id: 'vm_duo_drink2',
        name: '4. 2e Drankje',
        multipleSelection: false,
        choices: COMBO_DRINK_CHOICES
      },
      {
        id: 'vm_duo_size',
        name: '5. Formaat friet & drank',
        multipleSelection: false,
        choices: [
          { name: '🍟 2x Medium', priceAdjustment: 0 },
          { name: '🍟 2x Groot', priceAdjustment: 1.50 }
        ]
      }
    ]
  },
  {
    id: 160,
    name: "Koffie & Gebak Menu",
    price: 5.50,
    salePrice: 4.25,
    onSale: true,
    cat: "Voordeelmenu's",
    emoji: "☕",
    inStock: true,
    brand: 'werkpay',
    options: [
      {
        id: 'vm_coffee_drink',
        name: '1. Warme drank',
        multipleSelection: false,
        choices: [
          { name: '☕ WerkKoffie', priceAdjustment: 0 },
          { name: '☕ Espresso', priceAdjustment: 0 },
          { name: '☕ Cappuccino', priceAdjustment: 0 },
          { name: '☕ Latte Macchiato', priceAdjustment: 0.40 },
          { name: '🍫 Warme Chocomel', priceAdjustment: 0.40 },
          { name: '🍵 Muntthee', priceAdjustment: 0 },
          { name: '🫖 Earl Grey Thee', priceAdjustment: 0 }
        ]
      },
      {
        id: 'vm_coffee_pastry',
        name: '2. Gebak of donut',
        multipleSelection: false,
        choices: [
          { name: '🥧 Apple Pie', priceAdjustment: 0 },
          { name: '🍫 Choco Pie', priceAdjustment: 0 },
          { name: '🍩 Donut Roze', priceAdjustment: 0 },
          { name: '🍩 Donut Hazelnoot', priceAdjustment: 0.25 }
        ]
      }
    ]
  },
  {
    id: 161,
    name: "Family Menu (4p)",
    price: 31.95,
    salePrice: 25.95,
    onSale: true,
    cat: "Voordeelmenu's",
    emoji: "📦",
    inStock: true,
    brand: 'werkpay',
    options: [
      {
        id: 'vm_fam_burgers',
        name: '1. 4 Burgers / Wraps',
        multipleSelection: false,
        choices: [
          { name: '🍔 2x Classic + 2x WerkChicken', priceAdjustment: 0 },
          { name: '🍔 4x Classic WerkBurger', priceAdjustment: 0 },
          { name: '🧀 2x Double Cheese + 2x Chicken', priceAdjustment: 1.50 },
          { name: '🌯 2x Classic + 2x Wrap', priceAdjustment: 0 }
        ]
      },
      {
        id: 'vm_fam_share',
        name: '2. ShareBox',
        multipleSelection: false,
        choices: [
          { name: '🍗 20 WerkNuggets', priceAdjustment: 0 },
          { name: '🌶️ 20 Spicy Nuggets', priceAdjustment: 1.00 },
          { name: '🍗 8 Tenders + 8 Kaasstengels', priceAdjustment: 1.50 }
        ]
      },
      {
        id: 'vm_fam_size',
        name: '3. Formaat',
        multipleSelection: false,
        choices: [
          { name: '🍟 4x Medium Friet + Drank', priceAdjustment: 0 },
          { name: '🍟 4x Groot Friet + Drank', priceAdjustment: 2.00 }
        ]
      },
      {
        id: 'vm_fam_drinks',
        name: '4. Dranken (kies tot 4)',
        multipleSelection: true,
        choices: COMBO_DRINK_CHOICES.filter(d => !d.name.includes('WerkShake'))
      }
    ]
  }
];

// ==============================================================================
// 🧇 DE KOEKPLOEG
// ==============================================================================
export const KOEKPLOEG_PRODUCTS: Product[] = [
  // 🧇 STROOPWAFELS & SPECIALS
  { id: 201, name: "Goudse Stroopwafel", price: 2.50, salePrice: 0, onSale: false, cat: "Stroopwafels & Specials", emoji: "🧇", inStock: true },
  { id: 202, name: "Stroopwafel XL", price: 3.75, salePrice: 2.95, onSale: true, cat: "Stroopwafels & Specials", emoji: "🧇", inStock: true },
  { id: 203, name: "Choco Stroopwafel", price: 3.45, salePrice: 0, onSale: false, cat: "Stroopwafels & Specials", emoji: "🍫", inStock: true },
  { id: 204, name: "Puur & Hazelnoot Wafel", price: 3.65, salePrice: 0, onSale: false, cat: "Stroopwafels & Specials", emoji: "🍫", inStock: true },
  { id: 205, name: "Wit & Smarties Wafel", price: 3.75, salePrice: 0, onSale: false, cat: "Stroopwafels & Specials", emoji: "🧇", inStock: true },
  { id: 206, name: "Kruimelzak", price: 2.00, salePrice: 0, onSale: false, cat: "Stroopwafels & Specials", emoji: "🧇", inStock: true },
  { id: 207, name: "Kruimelzak + Stroop", price: 2.75, salePrice: 0, onSale: false, cat: "Stroopwafels & Specials", emoji: "🍯", inStock: true },
  { id: 208, name: "Stroopwafel Tosti", price: 4.50, salePrice: 0, onSale: false, cat: "Stroopwafels & Specials", emoji: "🍌", inStock: true },
  { id: 209, name: "Mini Stroopwafels 12st", price: 3.50, salePrice: 0, onSale: false, cat: "Stroopwafels & Specials", emoji: "🧇", inStock: true },

  // 🥮 LUXE HOLLANDSE KOEKEN
  { id: 210, name: "Gevulde Koek", price: 2.25, salePrice: 0, onSale: false, cat: "Luxe Hollandse Koeken", emoji: "🥮", inStock: true },
  { id: 211, name: "Gevulde Koek XL", price: 3.10, salePrice: 0, onSale: false, cat: "Luxe Hollandse Koeken", emoji: "🥮", inStock: true },
  { id: 212, name: "Roze Koek", price: 1.95, salePrice: 0, onSale: false, cat: "Luxe Hollandse Koeken", emoji: "🌸", inStock: true },
  { id: 213, name: "Bakkers Kano", price: 2.10, salePrice: 0, onSale: false, cat: "Luxe Hollandse Koeken", emoji: "🛶", inStock: true },
  { id: 214, name: "Gevuld Speculaas", price: 2.65, salePrice: 0, onSale: false, cat: "Luxe Hollandse Koeken", emoji: "🪵", inStock: true },
  { id: 215, name: "Appeltaart Punt", price: 3.95, salePrice: 0, onSale: false, cat: "Luxe Hollandse Koeken", emoji: "🥧", inStock: true },
  { id: 216, name: "Appeltaart Slagroom", price: 4.50, salePrice: 0, onSale: false, cat: "Luxe Hollandse Koeken", emoji: "🥧", inStock: true },
  { id: 217, name: "Boterkoek Punt", price: 2.20, salePrice: 0, onSale: false, cat: "Luxe Hollandse Koeken", emoji: "🥮", inStock: true },
  { id: 218, name: "Bossche Bol", price: 3.85, salePrice: 0, onSale: false, cat: "Luxe Hollandse Koeken", emoji: "🍫", inStock: true },
  { id: 219, name: "Krakelingen 6st", price: 2.80, salePrice: 0, onSale: false, cat: "Luxe Hollandse Koeken", emoji: "🥨", inStock: true },

  // 🍪 KOEK BITES & CHOCOLADE
  { id: 220, name: "Bokkenpootjes 4st", price: 2.95, salePrice: 0, onSale: false, cat: "Koek Bites & Chocolade", emoji: "🐐", inStock: true },
  { id: 221, name: "Choco Chip Cookie", price: 2.50, salePrice: 0, onSale: false, cat: "Koek Bites & Chocolade", emoji: "🍪", inStock: true },
  { id: 222, name: "Dark Choco Cookie", price: 2.75, salePrice: 0, onSale: false, cat: "Koek Bites & Chocolade", emoji: "🍪", inStock: true },
  { id: 223, name: "Red Velvet Cookie", price: 2.75, salePrice: 0, onSale: false, cat: "Koek Bites & Chocolade", emoji: "🍪", inStock: true },
  { id: 224, name: "Kletskoppen", price: 2.35, salePrice: 0, onSale: false, cat: "Koek Bites & Chocolade", emoji: "🥨", inStock: true },
  { id: 225, name: "Kokosmakronen 2st", price: 2.45, salePrice: 0, onSale: false, cat: "Koek Bites & Chocolade", emoji: "🥥", inStock: true },

  // ☕ WARME DRANKEN & KOFFIE
  { id: 226, name: "Koffie Compleet", price: 3.25, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "☕", inStock: true, options: HOT_COFFEE_OPTIONS },
  { id: 227, name: "Cappuccino Kaneel", price: 3.65, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "☕", inStock: true, options: HOT_COFFEE_OPTIONS },
  { id: 228, name: "Latte Karamel", price: 4.10, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "☕", inStock: true, options: HOT_COFFEE_OPTIONS },
  { id: 229, name: "Chocomel Karamel", price: 3.85, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "🍫", inStock: true, options: HOT_CHOCO_OPTIONS },
  { id: 230, name: "Muntthee & Koek", price: 3.20, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "🍵", inStock: true, options: HOT_TEA_OPTIONS },
  { id: 231, name: "Gember-Citroenthee", price: 3.20, salePrice: 0, onSale: false, cat: "Warme Dranken & Koffie", emoji: "🫖", inStock: true, options: HOT_TEA_OPTIONS },

  // 🍦 IJS & SPECIALS
  { id: 232, name: "Softijs Karamel", price: 3.50, salePrice: 0, onSale: false, cat: "IJs & Specials", emoji: "🍦", inStock: true },
  { id: 233, name: "KoekFlurry Stroopwafel", price: 3.95, salePrice: 0, onSale: false, cat: "IJs & Specials", emoji: "🍦", inStock: true },
  { id: 234, name: "KoekFlurry Amandel", price: 3.95, salePrice: 0, onSale: false, cat: "IJs & Specials", emoji: "🍦", inStock: true },
  { id: 235, name: "Wafel met IJs", price: 4.95, salePrice: 0, onSale: false, cat: "IJs & Specials", emoji: "🍨", inStock: true },
  {
    id: 236,
    name: "KoekShake Medium",
    price: 4.25,
    salePrice: 0,
    onSale: false,
    cat: "IJs & Specials",
    emoji: "🥤",
    inStock: true,
    options: [
      { id: 'koekshake_cream_m', name: 'Topping', multipleSelection: false, choices: [{ name: 'Met slagroom', priceAdjustment: 0.45 }, { name: 'Zonder slagroom', priceAdjustment: 0 }] }
    ]
  },
  {
    id: 237,
    name: "KoekShake Groot",
    price: 4.95,
    salePrice: 0,
    onSale: false,
    cat: "IJs & Specials",
    emoji: "🥤",
    inStock: true,
    options: [
      { id: 'koekshake_cream_l', name: 'Topping', multipleSelection: false, choices: [{ name: 'Met slagroom', priceAdjustment: 0.45 }, { name: 'Zonder slagroom', priceAdjustment: 0 }] }
    ]
  },

  // 🎁 VOORDEEL & CADEAUS
  { id: 238, name: "Bewaarblik 10 Koeken", price: 14.95, salePrice: 12.50, onSale: true, cat: "Voordeel & Cadeaus", emoji: "🎁", inStock: true },
  { id: 239, name: "Cadeaupakket", price: 18.50, salePrice: 0, onSale: false, cat: "Voordeel & Cadeaus", emoji: "🎁", inStock: true },
  { id: 240, name: "Familiebox 4+4", price: 16.00, salePrice: 13.50, onSale: true, cat: "Voordeel & Cadeaus", emoji: "📦", inStock: true },

  // 🧇 VOORDEELMENU'S (DE KOEKPLOEG)
  {
    id: 241,
    name: "Wafel & Koffie Menu",
    price: 5.75,
    salePrice: 4.50,
    onSale: true,
    cat: "Voordeelmenu's",
    emoji: "🧇",
    inStock: true,
    brand: 'koekploeg',
    options: [
      {
        id: 'kp_vm_wafel',
        name: '1. Stroopwafel',
        multipleSelection: false,
        choices: [
          { name: '🧇 Goudse Stroopwafel', priceAdjustment: 0 },
          { name: '🧇 Stroopwafel XL', priceAdjustment: 0.75 },
          { name: '🍫 Choco Stroopwafel', priceAdjustment: 0.65 },
          { name: '🍫 Puur & Hazelnoot', priceAdjustment: 0.80 }
        ]
      },
      {
        id: 'kp_vm_drink',
        name: '2. Warme drank',
        multipleSelection: false,
        choices: KOEK_HOT_DRINK_CHOICES
      },
      {
        id: 'kp_vm_extra',
        name: '3. Extra',
        multipleSelection: false,
        choices: [
          { name: 'Geen extra', priceAdjustment: 0 },
          { name: '🍯 Warme Stroop', priceAdjustment: 0.50 },
          { name: '🧇 Mini Kruimelzak', priceAdjustment: 0.95 }
        ]
      }
    ]
  },
  {
    id: 242,
    name: "Koek & Drank Menu",
    price: 5.45,
    salePrice: 4.25,
    onSale: true,
    cat: "Voordeelmenu's",
    emoji: "🥮",
    inStock: true,
    brand: 'koekploeg',
    options: [
      {
        id: 'kp_vm_koek',
        name: '1. Koek of gebak',
        multipleSelection: false,
        choices: [
          { name: '🥮 Gevulde Koek', priceAdjustment: 0 },
          { name: '🪵 Gevuld Speculaas', priceAdjustment: 0 },
          { name: '🥧 Appeltaart Punt', priceAdjustment: 0.95 },
          { name: '🍫 Bossche Bol', priceAdjustment: 0.95 },
          { name: '🍪 Choco Chip Cookie', priceAdjustment: 0 }
        ]
      },
      {
        id: 'kp_vm_koekdrink',
        name: '2. Drank',
        multipleSelection: false,
        choices: [
          ...KOEK_HOT_DRINK_CHOICES,
          { name: '🥤 KoekShake Medium', priceAdjustment: 0.95 }
        ]
      }
    ]
  },
  {
    id: 243,
    name: "Zoete Pauze Menu",
    price: 7.95,
    salePrice: 6.45,
    onSale: true,
    cat: "Voordeelmenu's",
    emoji: "🍦",
    inStock: true,
    brand: 'koekploeg',
    options: [
      {
        id: 'kp_pauze_treat',
        name: '1. Koek of wafel',
        multipleSelection: false,
        choices: [
          { name: '🧇 Goudse Stroopwafel', priceAdjustment: 0 },
          { name: '🍪 Choco Chip Cookie', priceAdjustment: 0 },
          { name: '🍪 Dark Choco Cookie', priceAdjustment: 0.25 }
        ]
      },
      {
        id: 'kp_pauze_ice',
        name: '2. IJs of shake',
        multipleSelection: false,
        choices: [
          { name: '🍦 Softijs Karamel', priceAdjustment: 0 },
          { name: '🍦 KoekFlurry Stroopwafel', priceAdjustment: 0.45 },
          { name: '🥤 KoekShake Medium', priceAdjustment: 0.55 }
        ]
      },
      {
        id: 'kp_pauze_topping',
        name: '3. Topping',
        multipleSelection: false,
        choices: [
          { name: 'Geen extra', priceAdjustment: 0 },
          { name: '🍯 Warme Karamel', priceAdjustment: 0.50 },
          { name: '🥛 Slagroom & Kaneel', priceAdjustment: 0.45 }
        ]
      }
    ]
  },
  {
    id: 244,
    name: "Duo Traktatie Menu",
    price: 10.95,
    salePrice: 8.75,
    onSale: true,
    cat: "Voordeelmenu's",
    emoji: "🎁",
    inStock: true,
    brand: 'koekploeg',
    options: [
      {
        id: 'kp_duo_koeken',
        name: '1. 2x Koek / Wafel',
        multipleSelection: false,
        choices: [
          { name: '🧇 2x Goudse Stroopwafel', priceAdjustment: 0 },
          { name: '🥮 1x Wafel + 1x Gevulde Koek', priceAdjustment: 0 },
          { name: '🥧 2x Appeltaart Slagroom', priceAdjustment: 1.50 },
          { name: '🍫 2x Choco Stroopwafel', priceAdjustment: 1.20 }
        ]
      },
      {
        id: 'kp_duo_drink1',
        name: '2. 1e Warme drank',
        multipleSelection: false,
        choices: KOEK_HOT_DRINK_CHOICES
      },
      {
        id: 'kp_duo_drink2',
        name: '3. 2e Warme drank',
        multipleSelection: false,
        choices: KOEK_HOT_DRINK_CHOICES
      }
    ]
  },
  {
    id: 245,
    name: "Koffietafel Menu",
    price: 19.95,
    salePrice: 15.95,
    onSale: true,
    cat: "Voordeelmenu's",
    emoji: "📦",
    inStock: true,
    brand: 'koekploeg',
    options: [
      {
        id: 'kp_fam_assorti',
        name: '1. 4x Koek & Gebak',
        multipleSelection: false,
        choices: [
          { name: '🧇 4x Goudse Stroopwafels', priceAdjustment: 0 },
          { name: '🥮 2x Wafel + 2x Gevulde Koek', priceAdjustment: 0 },
          { name: '🥧 Mix 4 Luxe Koeken', priceAdjustment: 2.00 }
        ]
      },
      {
        id: 'kp_fam_dranken',
        name: '2. Warme dranken (tot 4)',
        multipleSelection: true,
        choices: KOEK_HOT_DRINK_CHOICES
      },
      {
        id: 'kp_fam_kruimels',
        name: '3. Extra',
        multipleSelection: false,
        choices: [
          { name: '🧇 Kruimelzak inbegrepen', priceAdjustment: 0 },
          { name: '🍯 Kruimelzak + Stroop', priceAdjustment: 0.75 }
        ]
      }
    ]
  }
];

export const ALL_DEFAULT_PRODUCTS: Product[] = [
  ...DEFAULT_PRODUCTS,
  ...KOEKPLOEG_PRODUCTS
];
