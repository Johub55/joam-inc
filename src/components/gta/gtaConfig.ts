export type GtaGameState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';
export type GtaTimeOfDay = 'day' | 'night';
export type GtaWeather = 'clear' | 'rain';
export type GtaCameraMode = 'rotate' | 'fixed';
export type GtaVehicleId =
  | 'bezorgbus'
  | 'rally'
  | 'pantser'
  | 'frikandel'
  | 'interceptor_vip'
  | 'megatank';
export type GtaWeaponId = 'pistol' | 'shotgun' | 'bazooka';

export interface VehicleSpec {
  id: GtaVehicleId;
  name: string;
  subtitle: string;
  maxSpeed: number;
  accel: number;
  rotSpeed: number;
  driftGrip: number;
  maxHealth: number;
  lives: number;
  ramMultiplier: number;
  bodyColor: string;
  accentColor: string;
  badgeText: string;
  speedRating: number;
  armorRating: number;
  handlingRating: number;
  isSecret?: boolean;
  secretCode?: string;
  stealthFactor?: number;
  bonusRocketAmmo?: number;
}

export const VEHICLES: VehicleSpec[] = [
  {
    id: 'bezorgbus',
    name: 'Werkdonalds Bezorgbus',
    subtitle: 'Allround bezorgwagen met evenwichtige drift en sterke nitro.',
    maxSpeed: 5.2,
    accel: 0.22,
    rotSpeed: 0.074,
    driftGrip: 0.9,
    maxHealth: 100,
    lives: 5,
    ramMultiplier: 1.0,
    bodyColor: '#dc2626',
    accentColor: '#f59e0b',
    badgeText: 'WD',
    speedRating: 4,
    armorRating: 3,
    handlingRating: 4,
  },
  {
    id: 'rally',
    name: 'Koekploeg Turbo GT',
    subtitle: 'Supersnelle en wendbare rallywagen voor krappe ontsnappingen.',
    maxSpeed: 6.25,
    accel: 0.28,
    rotSpeed: 0.088,
    driftGrip: 0.87,
    maxHealth: 85,
    lives: 5,
    ramMultiplier: 0.85,
    bodyColor: '#ea580c',
    accentColor: '#fef08a',
    badgeText: 'GT',
    speedRating: 5,
    armorRating: 2,
    handlingRating: 5,
  },
  {
    id: 'pantser',
    name: 'WerkPay Pantser Truck',
    subtitle: 'Zware geldwagen: extra pantser en verplettert politiewagens bij rammen.',
    maxSpeed: 4.55,
    accel: 0.18,
    rotSpeed: 0.062,
    driftGrip: 0.93,
    maxHealth: 150,
    lives: 5,
    ramMultiplier: 2.2,
    bodyColor: '#0f172a',
    accentColor: '#38bdf8',
    badgeText: 'WP',
    speedRating: 3,
    armorRating: 5,
    handlingRating: 3,
  },
];

export const SECRET_VEHICLES: VehicleSpec[] = [
  {
    id: 'frikandel',
    name: 'Gouden Frikandel Express',
    subtitle: 'Geheim snack-raketvoertuig met razendsnelle topsnelheid en gouden lak.',
    maxSpeed: 6.75,
    accel: 0.31,
    rotSpeed: 0.092,
    driftGrip: 0.91,
    maxHealth: 115,
    lives: 5,
    ramMultiplier: 1.35,
    bodyColor: '#ca8a04',
    accentColor: '#fef08a',
    badgeText: 'FE',
    speedRating: 5,
    armorRating: 3,
    handlingRating: 5,
    isSecret: true,
    secretCode: 'FRIKANDEL',
  },
  {
    id: 'interceptor_vip',
    name: 'WerkPay Stealth X',
    subtitle: 'Geheime stealth-supercar: neon chassis en 28% lastiger te spotten voor politie.',
    maxSpeed: 7.0,
    accel: 0.3,
    rotSpeed: 0.098,
    driftGrip: 0.94,
    maxHealth: 130,
    lives: 5,
    ramMultiplier: 1.25,
    bodyColor: '#090d16',
    accentColor: '#10b981',
    badgeText: 'VIP',
    speedRating: 5,
    armorRating: 4,
    handlingRating: 5,
    isSecret: true,
    secretCode: 'WERKPAYVIP',
    stealthFactor: 0.72,
  },
  {
    id: 'megatank',
    name: 'Joas Megatank MK-II',
    subtitle: 'Geheime gevechtstank: 260 HP pantser, vermorzelt politiecars en start met +4 RPG.',
    maxSpeed: 4.4,
    accel: 0.16,
    rotSpeed: 0.068,
    driftGrip: 0.96,
    maxHealth: 260,
    lives: 5,
    ramMultiplier: 4.0,
    bodyColor: '#365314',
    accentColor: '#a3e635',
    badgeText: 'MK2',
    speedRating: 3,
    armorRating: 5,
    handlingRating: 4,
    isSecret: true,
    secretCode: 'TANKMODUS',
    bonusRocketAmmo: 4,
  },
];

export const ALL_VEHICLES: VehicleSpec[] = [...VEHICLES, ...SECRET_VEHICLES];

export interface WeaponSpec {
  id: GtaWeaponId;
  keyLabel: string;
  name: string;
  cooldownFrames: number;
  damage: number;
  speed: number;
}

export const WEAPONS: Record<GtaWeaponId, WeaponSpec> = {
  pistol: {
    id: 'pistol',
    keyLabel: '1',
    name: 'Pistool',
    cooldownFrames: 12,
    damage: 25,
    speed: 12,
  },
  shotgun: {
    id: 'shotgun',
    keyLabel: '2',
    name: 'Shotgun',
    cooldownFrames: 26,
    damage: 24,
    speed: 11.5,
  },
  bazooka: {
    id: 'bazooka',
    keyLabel: '3',
    name: 'Bazooka',
    cooldownFrames: 42,
    damage: 95,
    speed: 9.5,
  },
};

export interface Building {
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  color: string;
  roofAccent?: string;
}

export interface Road {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MAP_WIDTH = 3600;
export const MAP_HEIGHT = 2700;

export const getWrappedDelta = (from: number, to: number, max: number): number => {
  let d = to - from;
  while (d > max / 2) d -= max;
  while (d < -max / 2) d += max;
  return d;
};

export const wrapCoord = (val: number, max: number): number => {
  return ((val % max) + max) % max;
};

export const BUILDINGS: Building[] = [
  // ROW 1: y = 100
  { x: 100, y: 100, width: 250, height: 180, name: 'Burger Fabriek West', color: '#1e293b', roofAccent: '#f59e0b' },
  { x: 480, y: 100, width: 200, height: 180, name: 'Saus Depot', color: '#334155', roofAccent: '#ef4444' },
  { x: 800, y: 100, width: 320, height: 180, name: 'Woonblok Noord', color: '#1e293b' },
  { x: 1260, y: 100, width: 260, height: 180, name: 'Friet Kantoor', color: '#1e293b', roofAccent: '#eab308' },
  { x: 1680, y: 100, width: 350, height: 180, name: 'Supermarkt XL', color: '#111827', roofAccent: '#38bdf8' },
  { x: 2260, y: 100, width: 300, height: 180, name: 'Snelweg Tolpoort', color: '#1e293b' },
  { x: 2880, y: 100, width: 420, height: 180, name: 'De Koekploeg Bakkerij', color: '#7c2d12', roofAccent: '#fdba74' },

  // ROW 2: y = 450
  { x: 100, y: 450, width: 250, height: 220, name: 'Appartementen West', color: '#1e293b' },
  { x: 500, y: 450, width: 520, height: 220, name: 'Werkdonalds Megastore', color: '#b91c1c', roofAccent: '#facc15' },
  { x: 1260, y: 450, width: 260, height: 220, name: 'Politiebureau Centrum', color: '#1e3a8a', roofAccent: '#60a5fa' },
  { x: 1680, y: 450, width: 380, height: 220, name: 'Joas Security Mansion', color: '#111827', roofAccent: '#a855f7' },
  { x: 2260, y: 450, width: 450, height: 220, name: 'Winkelboulevard Noord', color: '#1e293b' },
  { x: 2880, y: 450, width: 420, height: 220, name: 'Saus Distributie', color: '#334155' },

  // ROW 3: y = 890
  { x: 100, y: 890, width: 250, height: 210, name: 'Bedrijvenpark', color: '#1e293b' },
  { x: 500, y: 890, width: 260, height: 210, name: 'Mini Mall', color: '#334155' },
  { x: 840, y: 890, width: 280, height: 210, name: 'Centrum Plaza', color: '#1e293b' },
  { x: 1260, y: 890, width: 260, height: 210, name: 'WerkPay Bank HQ', color: '#0f172a', roofAccent: '#10b981' },
  { x: 1680, y: 890, width: 400, height: 210, name: 'Stadhuis / City Hall', color: '#1e3a8a', roofAccent: '#93c5fd' },
  { x: 2260, y: 890, width: 420, height: 210, name: 'Stadspark Paviljoen', color: '#064e3b', roofAccent: '#34d399' },
  { x: 2880, y: 890, width: 420, height: 210, name: 'Sports Arena', color: '#1e293b', roofAccent: '#38bdf8' },

  // ROW 4: y = 1320
  { x: 100, y: 1320, width: 250, height: 240, name: 'Parkwijk Villa’s', color: '#1e293b' },
  { x: 500, y: 1320, width: 520, height: 240, name: 'Industrieel Haven Depot', color: '#334155' },
  { x: 1260, y: 1320, width: 260, height: 240, name: 'Logistiek Hub', color: '#1e293b' },
  { x: 1680, y: 1320, width: 400, height: 240, name: 'Strandboulevard', color: '#1e293b', roofAccent: '#38bdf8' },
  { x: 2260, y: 1320, width: 250, height: 240, name: 'Rivalen Kwartier', color: '#7f1d1d' },
  { x: 2880, y: 1320, width: 420, height: 240, name: 'Werkdonalds Haven', color: '#b91c1c', roofAccent: '#facc15' },

  // ROW 5: y = 1780
  { x: 100, y: 1780, width: 250, height: 200, name: 'Nieuwbouwwijk West', color: '#1e293b' },
  { x: 500, y: 1780, width: 320, height: 200, name: 'Saus Silo Complex', color: '#334155' },
  { x: 880, y: 1780, width: 240, height: 200, name: 'Appartementen Oost', color: '#1e293b' },
  { x: 1260, y: 1780, width: 260, height: 200, name: 'Mega Bioscoop', color: '#111827', roofAccent: '#f43f5e' },
  { x: 1680, y: 1780, width: 400, height: 200, name: 'WerkPay Cloud Farm', color: '#0f172a', roofAccent: '#22d3ee' },
  { x: 2260, y: 1780, width: 420, height: 200, name: 'Friet Snijderij', color: '#1e293b' },
  { x: 2880, y: 1780, width: 420, height: 200, name: 'Kustwacht Post', color: '#1e3a8a' },

  // ROW 6: y = 2190
  { x: 100, y: 2190, width: 250, height: 280, name: 'Buitenwijk Zuid', color: '#1e293b' },
  { x: 500, y: 2190, width: 520, height: 280, name: 'Winkelcentrum Zuid', color: '#1e293b' },
  { x: 1260, y: 2190, width: 260, height: 280, name: 'Training Center', color: '#b91c1c', roofAccent: '#facc15' },
  { x: 1680, y: 2190, width: 400, height: 280, name: 'Containeroverslag', color: '#334155' },
  { x: 2260, y: 2190, width: 420, height: 280, name: 'Jachthaven Clubhuis', color: '#0f172a', roofAccent: '#38bdf8' },
  { x: 2880, y: 2190, width: 420, height: 280, name: 'Vuurtoren Kwartier', color: '#1e293b', roofAccent: '#fef08a' },
];

export const ROADS: Road[] = [
  // Horizontal highways
  { x: 0, y: 340, w: MAP_WIDTH, h: 80 },
  { x: 0, y: 760, w: MAP_WIDTH, h: 80 },
  { x: 0, y: 1170, w: MAP_WIDTH, h: 80 },
  { x: 0, y: 1650, w: MAP_WIDTH, h: 80 },
  { x: 0, y: 2060, w: MAP_WIDTH, h: 80 },
  { x: 0, y: 2560, w: MAP_WIDTH, h: 80 },
  // Vertical highways
  { x: 380, y: 0, w: 80, h: MAP_HEIGHT },
  { x: 1150, y: 0, w: 80, h: MAP_HEIGHT },
  { x: 1550, y: 0, w: 80, h: MAP_HEIGHT },
  { x: 2150, y: 0, w: 80, h: MAP_HEIGHT },
  { x: 2780, y: 0, w: 80, h: MAP_HEIGHT },
  { x: 3380, y: 0, w: 80, h: MAP_HEIGHT },
];

export const TARGET_NAMES = [
  'Fam. De Vries (Kantoor Noord)',
  'Joas (Skyscraper Suite)',
  'Bouwplaats Oost',
  'Havenkade Bezorging',
  'Centraal Station VIP',
  'Strandvilla Zuid',
  'Politiebureau Nachtdienst',
  'Appartementenblok C',
  'Saus Depot Medewerker',
  'Winkelcentrum Zuid',
  'De Koekploeg Bakkerij',
  'Stadhuis Burgemeester',
  'Jachthaven Clubhuis',
  'Vuurtoren Kwartier',
];
