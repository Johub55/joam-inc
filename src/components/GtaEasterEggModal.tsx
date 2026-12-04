import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { showToast } from '../services/appToast';
import {
  X,
  Car,
  Volume2,
  VolumeX,
  Zap,
  Shield,
  RotateCcw,
  Heart,
  Crosshair,
  CreditCard,
  CheckCircle2,
  Wallet,
  Pause,
  Play,
  Sun,
  Moon,
  CloudRain,
  Gamepad2,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Flame,
  Wrench,
  Compass,
  KeyRound,
  Sparkles,
  Lock,
  Unlock,
} from 'lucide-react';
import { AudioFX } from '../services/audio';
import {
  ALL_VEHICLES,
  BUILDINGS,
  GtaCameraMode,
  GtaGameState,
  GtaTimeOfDay,
  GtaVehicleId,
  GtaWeaponId,
  GtaWeather,
  MAP_HEIGHT,
  MAP_WIDTH,
  ROADS,
  SECRET_VEHICLES,
  TARGET_NAMES,
  VEHICLES,
  WEAPONS,
  getWrappedDelta,
  wrapCoord,
} from './gta/gtaConfig';

interface GtaEasterEggModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface SkidMark {
  x: number;
  y: number;
  angle: number;
  life: number;
}

interface FloatingText {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

interface PowerUp {
  x: number;
  y: number;
  type: 'nitro' | 'cash' | 'golden_burger' | 'repair' | 'star' | 'ammo';
  emoji: string;
  label: string;
}

interface Pedestrian {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
}

interface TrafficCar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  color: string;
  health: number;
}

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
  isRocket?: boolean;
  fromCop?: boolean;
}

interface CopCar {
  id: number;
  x: number;
  y: number;
  speed: number;
  angle: number;
  health: number;
  maxHealth: number;
  active: boolean;
  respawnTimer: number;
  tier: 'cruiser' | 'interceptor' | 'swat';
  shootCooldown: number;
  lastSeenX: number;
  lastSeenY: number;
  searchTimer: number;
  stunTimer: number;
  ramCooldown: number;
}

interface HeliBoss {
  active: boolean;
  x: number;
  y: number;
  angle: number;
  health: number;
  maxHealth: number;
  shootCooldown: number;
  respawnTimer: number;
}

interface Tree {
  x: number;
  y: number;
  radius: number;
}

const isPointInAnyBuilding = (x: number, y: number, pad = 0): boolean => {
  const lx = wrapCoord(x, MAP_WIDTH);
  const ly = wrapCoord(y, MAP_HEIGHT);
  return BUILDINGS.some(
    (b) =>
      lx >= b.x - pad &&
      lx <= b.x + b.width + pad &&
      ly >= b.y - pad &&
      ly <= b.y + b.height + pad
  );
};

const normalizeAngleDelta = (diff: number): number => {
  let d = diff;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

const hasLineOfSight = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  maxDist = 440
): boolean => {
  const dx = getWrappedDelta(x1, x2, MAP_WIDTH);
  const dy = getWrappedDelta(y1, y2, MAP_HEIGHT);
  const dist = Math.hypot(dx, dy);
  if (dist > maxDist) return false;
  const steps = Math.max(2, Math.ceil(dist / 24));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (isPointInAnyBuilding(x1 + dx * t, y1 + dy * t, 0)) {
      return false;
    }
  }
  return true;
};

export const GtaEasterEggModal: React.FC<GtaEasterEggModalProps> = ({ isOpen, onClose }) => {
  const { currentBankAccount, claimGtaReward } = useApp();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Game Flow & Settings
  const [gameState, setGameState] = useState<GtaGameState>('TITLE_MENU');
  const [titleTab, setTitleTab] = useState<'garage' | 'secrets'>('garage');
  const [selectedVehicleId, setSelectedVehicleId] = useState<GtaVehicleId>('bezorgbus');
  const [timeOfDay, setTimeOfDay] = useState<GtaTimeOfDay>('day');
  const [weather, setWeather] = useState<GtaWeather>('clear');
  const [cameraMode, setCameraMode] = useState<GtaCameraMode>('rotate');
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [showTouchControls, setShowTouchControls] = useState<boolean>(false);
  const [runId, setRunId] = useState<number>(0);

  // Persistent High Score & Secret Vehicles
  const [highScore, setHighScore] = useState<number>(() => {
    return parseInt(localStorage.getItem('wd_gta_high_score') || '0', 10);
  });
  const [unlockedSecrets, setUnlockedSecrets] = useState<GtaVehicleId[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('wd_gta_secret_vehicles') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [secretCodeInput, setSecretCodeInput] = useState<string>('');
  const [secretFeedback, setSecretFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Live HUD State
  const [score, setScore] = useState<number>(0);
  const [wantedLevel, setWantedLevel] = useState<number>(1);
  const [escapeProgress, setEscapeProgress] = useState<number>(0);
  const [isSpotted, setIsSpotted] = useState<boolean>(false);
  const [burgersDelivered, setBurgersDelivered] = useState<number>(0);
  const [health, setHealth] = useState<number>(100);
  const [maxHealth, setMaxHealth] = useState<number>(100);
  const [nitro, setNitro] = useState<number>(100);
  const [combo, setCombo] = useState<number>(1);
  const [lives, setLives] = useState<number>(5);
  const [activeWeapon, setActiveWeapon] = useState<GtaWeaponId>('pistol');
  const [shotgunAmmo, setShotgunAmmo] = useState<number>(16);
  const [bazookaAmmo, setBazookaAmmo] = useState<number>(4);
  const [targetDistanceM, setTargetDistanceM] = useState<number>(0);
  const [speedKmh, setSpeedKmh] = useState<number>(0);
  const [statusMsg, setStatusMsg] = useState<string>(
    'Rijd naar de groene bezorgzone en houd politie op afstand!'
  );
  const [hasClaimedReward, setHasClaimedReward] = useState<boolean>(false);
  const [claimStatus, setClaimStatus] = useState<string>('');

  // Refs synced into the animation loop without tearing down the canvas
  const gameStateRef = useRef<GtaGameState>(gameState);
  const timeOfDayRef = useRef<GtaTimeOfDay>(timeOfDay);
  const weatherRef = useRef<GtaWeather>(weather);
  const cameraModeRef = useRef<GtaCameraMode>(cameraMode);
  const isMutedRef = useRef<boolean>(isMuted);
  const activeWeaponRef = useRef<GtaWeaponId>(activeWeapon);
  const virtualKeysRef = useRef<Record<string, boolean>>({});
  const highScoreRef = useRef<number>(highScore);

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);
  useEffect(() => {
    timeOfDayRef.current = timeOfDay;
  }, [timeOfDay]);
  useEffect(() => {
    weatherRef.current = weather;
  }, [weather]);
  useEffect(() => {
    cameraModeRef.current = cameraMode;
  }, [cameraMode]);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);
  useEffect(() => {
    activeWeaponRef.current = activeWeapon;
  }, [activeWeapon]);
  useEffect(() => {
    highScoreRef.current = highScore;
  }, [highScore]);

  // Reset to title menu whenever modal closes/reopens cleanly
  useEffect(() => {
    if (!isOpen) {
      setGameState('TITLE_MENU');
      virtualKeysRef.current = {};
    }
  }, [isOpen]);

  // Web Audio Helpers
  const getAudioCtx = useCallback((): AudioContext | null => {
    if (isMutedRef.current) return null;
    try {
      if (!audioCtxRef.current) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) audioCtxRef.current = new AudioCtx();
      }
      if (!audioCtxRef.current) return null;
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  const playRetroTone = useCallback(
    (freq: number, type: OscillatorType, duration: number, vol = 0.12) => {
      const ctx = getAudioCtx();
      if (!ctx) return;
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        gain.gain.setValueAtTime(vol, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + duration);
      } catch {}
    },
    [getAudioCtx]
  );

  const playHornSound = useCallback(() => {
    const ctx = getAudioCtx();
    if (!ctx) return;
    try {
      [340, 425].forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, ctx.currentTime);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.18);
      });
    } catch {}
  }, [getAudioCtx]);

  const playGunshotSound = useCallback(
    (weapon: GtaWeaponId) => {
      const ctx = getAudioCtx();
      if (!ctx) return;
      try {
        const dur = weapon === 'bazooka' ? 0.25 : weapon === 'shotgun' ? 0.16 : 0.09;
        const bufferSize = Math.floor(ctx.sampleRate * dur);
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = Math.random() * 2 - 1;
        }

        const noiseNode = ctx.createBufferSource();
        noiseNode.buffer = buffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(
          weapon === 'bazooka' ? 420 : weapon === 'shotgun' ? 850 : 1200,
          ctx.currentTime
        );

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(weapon === 'shotgun' ? 0.34 : 0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);

        noiseNode.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        noiseNode.start();
      } catch {}
    },
    [getAudioCtx]
  );

  const playExplosionSound = useCallback(() => {
    const ctx = getAudioCtx();
    if (!ctx) return;
    try {
      const bufferSize = Math.floor(ctx.sampleRate * 0.42);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const noiseNode = ctx.createBufferSource();
      noiseNode.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(240, ctx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(32, ctx.currentTime + 0.42);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.45, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.42);

      noiseNode.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noiseNode.start();
    } catch {}
  }, [getAudioCtx]);

  const handleRedeemSecretCode = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      const cleaned = secretCodeInput.trim().toUpperCase();
      if (!cleaned) return;

      const matchedVehicle = SECRET_VEHICLES.find((v) => v.secretCode === cleaned);
      if (matchedVehicle) {
        if (unlockedSecrets.includes(matchedVehicle.id)) {
          setSelectedVehicleId(matchedVehicle.id);
          setSecretFeedback({
            ok: true,
            text: `${matchedVehicle.name} was al ontgrendeld en is nu geselecteerd!`,
          });
          setSecretCodeInput('');
          return;
        }
        const nextUnlocked = [...unlockedSecrets, matchedVehicle.id];
        setUnlockedSecrets(nextUnlocked);
        localStorage.setItem('wd_gta_secret_vehicles', JSON.stringify(nextUnlocked));
        setSelectedVehicleId(matchedVehicle.id);
        setSecretFeedback({
          ok: true,
          text: `GEHEIM VOERTUIG ONTGRENDELD: ${matchedVehicle.name}!`,
        });
        setSecretCodeInput('');
        if (!isMutedRef.current) {
          try {
            AudioFX.success();
          } catch {}
        }
        return;
      }

      setSecretFeedback({
        ok: false,
        text: `Onbekende geheime code "${cleaned}". Probeer een andere code!`,
      });
      playRetroTone(180, 'sawtooth', 0.14, 0.1);
    },
    [secretCodeInput, unlockedSecrets, playRetroTone]
  );

  const startNewRun = useCallback(
    (vehicleId: GtaVehicleId = selectedVehicleId) => {
      const spec = ALL_VEHICLES.find((v) => v.id === vehicleId) || VEHICLES[0];
      const startMaxHp = spec.maxHealth;
      const startShotgun = 16;
      const startBazooka = 4 + (spec.bonusRocketAmmo || 0);

      setHealth(startMaxHp);
      setMaxHealth(startMaxHp);
      setLives(spec.lives);
      setNitro(100);
      setScore(0);
      setBurgersDelivered(0);
      setWantedLevel(1);
      setEscapeProgress(0);
      setIsSpotted(false);
      setCombo(1);
      setActiveWeapon('pistol');
      activeWeaponRef.current = 'pistol';
      setShotgunAmmo(startShotgun);
      setBazookaAmmo(startBazooka);
      setHasClaimedReward(false);
      setClaimStatus('');
      setStatusMsg('Rijd naar de groene bezorgzone en breek de zichtlijn om politie af te schudden!');
      setGameState('PLAYING');
      gameStateRef.current = 'PLAYING';
      setRunId((prev) => prev + 1);
      if (!isMutedRef.current) {
        try {
          AudioFX.success();
        } catch {}
      }
    },
    [selectedVehicleId]
  );

  // Global ESC, P & C keyboard handling even on Title/Pause/Game Over screens
  useEffect(() => {
    if (!isOpen) return;
    const onGlobalKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Escape') {
        e.preventDefault();
        if (gameStateRef.current === 'PLAYING') {
          setGameState('PAUSED');
        } else {
          onClose();
        }
      } else if (e.code === 'KeyP') {
        if (gameStateRef.current === 'PLAYING') {
          setGameState('PAUSED');
        } else if (gameStateRef.current === 'PAUSED') {
          setGameState('PLAYING');
        }
      } else if (e.code === 'KeyC' && gameStateRef.current === 'PLAYING') {
        setCameraMode((m) => (m === 'rotate' ? 'fixed' : 'rotate'));
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [isOpen, onClose]);

  // Main Canvas Game Loop (Initialized per runId while modal is open & game started)
  useEffect(() => {
    if (!isOpen || runId === 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const vehicleSpec = ALL_VEHICLES.find((v) => v.id === selectedVehicleId) || VEHICLES[0];
    const effectiveMaxHealth = vehicleSpec.maxHealth;
    const effectiveRamMult = vehicleSpec.ramMultiplier;
    const stealthSightScale = vehicleSpec.stealthFactor ?? 1;

    let animationFrameId = 0;
    let lastFrameTime = performance.now();
    let lastHudSyncTime = 0;

    let localScore = 0;
    let localDelivered = 0;
    let localHealth = effectiveMaxHealth;
    let localNitro = 100;
    let localWanted = 1;
    let localCombo = 1;
    let localLives = vehicleSpec.lives;
    let localShotgunAmmo = 16;
    let localBazookaAmmo = 4 + (vehicleSpec.bonusRocketAmmo || 0);
    let screenShake = 0;
    let invulnerableTimer = 0;
    let shootCooldown = 0;
    let hornCooldown = 0;
    let deliveryStreakTimer = 30 * 60; // ~30 seconds in 60fps frames for rush bonus
    let camAngle = 0;
    let localEscapeProgress = 0;
    let localSpotted = false;

    // Start player on a clear central avenue intersection (never inside a building)
    const player = {
      x: 1590,
      y: 1210,
      angle: 0,
      speed: 0,
      vx: 0,
      vy: 0,
      maxSpeed: vehicleSpec.maxSpeed,
      accel: vehicleSpec.accel,
      friction: 0.945,
      rotSpeed: vehicleSpec.rotSpeed,
      driftGrip: vehicleSpec.driftGrip,
      width: vehicleSpec.id === 'megatank' ? 32 : vehicleSpec.id === 'pantser' ? 28 : 24,
      height: vehicleSpec.id === 'megatank' ? 48 : vehicleSpec.id === 'pantser' ? 46 : 42,
    };

    const addArcadeEarnings = (amount: number) => {
      localScore += amount;
      setScore(localScore);
      if (localScore > highScoreRef.current) {
        highScoreRef.current = localScore;
        setHighScore(localScore);
        localStorage.setItem('wd_gta_high_score', String(localScore));
      }
    };

    const keys: Record<string, boolean> = {};
    const mousePos = { x: canvas.width / 2, y: canvas.height / 2 - 80 };
    let isMouseDown = false;
    let mouseMoved = false;

    const handleMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mousePos.x = (e.clientX - rect.left) * (canvas.width / rect.width);
      mousePos.y = (e.clientY - rect.top) * (canvas.height / rect.height);
      mouseMoved = true;
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button === 0) {
        const rect = canvas.getBoundingClientRect();
        mousePos.x = (e.clientX - rect.left) * (canvas.width / rect.width);
        mousePos.y = (e.clientY - rect.top) * (canvas.height / rect.height);
        mouseMoved = true;
        isMouseDown = true;
      }
    };

    const handleMouseUp = () => {
      isMouseDown = false;
    };

    canvas.addEventListener('mousemove', handleMouseMove);
    canvas.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);

    // Entities
    const particles: Particle[] = [];
    const skidMarks: SkidMark[] = [];
    const floatingTexts: FloatingText[] = [];
    const bullets: Bullet[] = [];
    const trees: Tree[] = [];
    const rainDrops: Array<{ x: number; y: number; len: number; speed: number }> = Array.from(
      { length: 75 },
      () => ({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        len: 10 + Math.random() * 14,
        speed: 8 + Math.random() * 6,
      })
    );

    // Spawn 45 trees safely on grass only
    let treeAttempts = 0;
    while (trees.length < 45 && treeAttempts < 1000) {
      treeAttempts++;
      const radius = 12 + Math.random() * 8;
      const x = 140 + Math.random() * (MAP_WIDTH - 280);
      const y = 140 + Math.random() * (MAP_HEIGHT - 280);
      const hitsBuilding = isPointInAnyBuilding(x, y, radius + 16);
      const hitsRoad = ROADS.some(
        (r) =>
          x >= r.x - radius - 16 &&
          x <= r.x + r.w + radius + 16 &&
          y >= r.y - radius - 16 &&
          y <= r.y + r.h + radius + 16
      );
      const nearStart = Math.hypot(x - player.x, y - player.y) < 200;
      if (!hitsBuilding && !hitsRoad && !nearStart) {
        trees.push({ x, y, radius });
      }
    }

    const target = {
      x: 1190,
      y: 800,
      radius: 42,
      name: 'Werkdonalds Megastore Drive-In',
    };

    const spawnNewTarget = () => {
      let valid = false;
      let newX = 1190;
      let newY = 800;
      let tries = 0;
      while (!valid && tries < 120) {
        tries++;
        const rd = ROADS[Math.floor(Math.random() * ROADS.length)];
        newX = rd.x + (rd.w === MAP_WIDTH ? Math.random() * (MAP_WIDTH - 240) + 120 : rd.w / 2);
        newY = rd.y + (rd.h === MAP_HEIGHT ? Math.random() * (MAP_HEIGHT - 240) + 120 : rd.h / 2);
        const distFromPlayer = Math.hypot(
          getWrappedDelta(player.x, newX, MAP_WIDTH),
          getWrappedDelta(player.y, newY, MAP_HEIGHT)
        );
        if (!isPointInAnyBuilding(newX, newY, 52) && distFromPlayer > 380) {
          valid = true;
        }
      }
      target.x = newX;
      target.y = newY;
      target.name = TARGET_NAMES[Math.floor(Math.random() * TARGET_NAMES.length)];
      deliveryStreakTimer = 30 * 60;
    };
    spawnNewTarget();

    // Cops (spawned outside immediate sight so player has room to maneuver)
    const cops: CopCar[] = [
      {
        id: 1,
        x: 420,
        y: 380,
        speed: 3.65,
        angle: 0,
        health: 100,
        maxHealth: 100,
        active: true,
        respawnTimer: 0,
        tier: 'cruiser',
        shootCooldown: 110,
        lastSeenX: 1590,
        lastSeenY: 1210,
        searchTimer: 0,
        stunTimer: 0,
        ramCooldown: 0,
      },
    ];

    const heli: HeliBoss = {
      active: false,
      x: 400,
      y: 400,
      angle: 0,
      health: 260,
      maxHealth: 260,
      shootCooldown: 70,
      respawnTimer: 0,
    };

    const handleRespawnCop = (cop: CopCar) => {
      let nx = 420;
      let ny = 380;
      for (let attempt = 0; attempt < 24; attempt++) {
        const dist = 560 + Math.random() * 140;
        const angle = Math.random() * Math.PI * 2;
        const cx = wrapCoord(player.x + Math.cos(angle) * dist, MAP_WIDTH);
        const cy = wrapCoord(player.y + Math.sin(angle) * dist, MAP_HEIGHT);
        if (!isPointInAnyBuilding(cx, cy, 26)) {
          nx = cx;
          ny = cy;
          break;
        }
      }
      cop.x = nx;
      cop.y = ny;
      cop.health = cop.maxHealth;
      cop.active = true;
      cop.respawnTimer = 0;
      cop.shootCooldown = 95;
      cop.searchTimer = 0;
      cop.stunTimer = 0;
      cop.ramCooldown = 0;
    };

    // Civilian Road Traffic
    const trafficColors = ['#cbd5e1', '#38bdf8', '#fbbf24', '#a78bfa', '#34d399', '#f472b6'];
    const trafficCars: TrafficCar[] = [];
    for (let i = 0; i < 12; i++) {
      const isHoriz = i % 2 === 0;
      if (isHoriz) {
        const horizRoads = ROADS.filter((r) => r.w === MAP_WIDTH);
        const r = horizRoads[i % horizRoads.length];
        const laneDir = i % 4 === 0 ? 1 : -1;
        trafficCars.push({
          x: Math.random() * MAP_WIDTH,
          y: r.y + (laneDir > 0 ? 58 : 22),
          vx: laneDir * (1.8 + Math.random() * 0.9),
          vy: 0,
          angle: laneDir > 0 ? Math.PI / 2 : -Math.PI / 2,
          color: trafficColors[i % trafficColors.length],
          health: 60,
        });
      } else {
        const vertRoads = ROADS.filter((r) => r.h === MAP_HEIGHT);
        const r = vertRoads[i % vertRoads.length];
        const laneDir = i % 4 === 1 ? 1 : -1;
        trafficCars.push({
          x: r.x + (laneDir > 0 ? 22 : 58),
          y: Math.random() * MAP_HEIGHT,
          vx: 0,
          vy: laneDir * (1.8 + Math.random() * 0.9),
          angle: laneDir > 0 ? Math.PI : 0,
          color: trafficColors[i % trafficColors.length],
          health: 60,
        });
      }
    }

    // Powerups safely spawned off buildings
    const powerUps: PowerUp[] = [
      { x: 1190, y: 1210, type: 'nitro', emoji: '⚡', label: '+NITRO BOOST' },
      { x: 1590, y: 800, type: 'cash', emoji: '💰', label: '+€ 150 CASH' },
      { x: 2190, y: 1210, type: 'ammo', emoji: '🔫', label: '+MUNITIE' },
    ];

    const spawnRandomPowerUp = () => {
      if (powerUps.length >= 9 || gameStateRef.current !== 'PLAYING') return;
      const types: PowerUp['type'][] = ['nitro', 'cash', 'golden_burger', 'repair', 'star', 'ammo'];
      const emojis: Record<PowerUp['type'], string> = {
        nitro: '⚡',
        cash: '💰',
        golden_burger: '🍔',
        repair: '🛠️',
        star: '⭐',
        ammo: '🔫',
      };
      const labels: Record<PowerUp['type'], string> = {
        nitro: '+NITRO BOOST',
        cash: '+€ 150 CASH',
        golden_burger: 'MEGA BURGER +€300',
        repair: '+45 HP REPARATIE',
        star: '-1 WANTED STER',
        ammo: '+SHOTGUN & BAZOOKA',
      };
      const t = types[Math.floor(Math.random() * types.length)];
      for (let attempt = 0; attempt < 25; attempt++) {
        const rd = ROADS[Math.floor(Math.random() * ROADS.length)];
        const px =
          rd.x + (rd.w === MAP_WIDTH ? Math.random() * (MAP_WIDTH - 200) + 100 : rd.w / 2);
        const py =
          rd.y + (rd.h === MAP_HEIGHT ? Math.random() * (MAP_HEIGHT - 200) + 100 : rd.h / 2);
        if (!isPointInAnyBuilding(px, py, 28)) {
          powerUps.push({ x: px, y: py, type: t, emoji: emojis[t], label: labels[t] });
          break;
        }
      }
    };

    // Pedestrians placed safely on sidewalks / roadsides
    const pedestrians: Pedestrian[] = [
      { x: 470, y: 328, vx: 0.5, vy: 0, color: '#38bdf8' },
      { x: 1245, y: 745, vx: -0.45, vy: 0, color: '#f43f5e' },
      { x: 1645, y: 1155, vx: 0.55, vy: 0, color: '#a855f7' },
      { x: 2138, y: 1638, vx: 0, vy: 0.5, color: '#34d399' },
      { x: 1135, y: 1635, vx: 0, vy: -0.5, color: '#fbbf24' },
      { x: 2770, y: 750, vx: 0.45, vy: 0, color: '#f97316' },
    ];

    const addFloatingText = (x: number, y: number, text: string, color = '#fef08a') => {
      floatingTexts.push({
        id: Math.random(),
        x: wrapCoord(x, MAP_WIDTH),
        y: wrapCoord(y, MAP_HEIGHT),
        text,
        color,
        life: 1.0,
      });
    };

    const spawnExplosion = (wx: number, wy: number, count = 24, radiusScale = 1) => {
      for (let i = 0; i < count; i++) {
        particles.push({
          x: wrapCoord(wx, MAP_WIDTH),
          y: wrapCoord(wy, MAP_HEIGHT),
          vx: (Math.random() - 0.5) * 9 * radiusScale,
          vy: (Math.random() - 0.5) * 9 * radiusScale,
          life: 1,
          maxLife: 0.75,
          color: Math.random() > 0.35 ? '#ef4444' : Math.random() > 0.5 ? '#f97316' : '#fde047',
          size: (5 + Math.random() * 8) * radiusScale,
        });
      }
    };

    const fireWeapon = (aimAngle: number) => {
      if (gameStateRef.current !== 'PLAYING' || shootCooldown > 0) return;

      let chosen = activeWeaponRef.current;
      if (chosen === 'shotgun' && localShotgunAmmo <= 0) {
        chosen = 'pistol';
        activeWeaponRef.current = 'pistol';
        setActiveWeapon('pistol');
      } else if (chosen === 'bazooka' && localBazookaAmmo <= 0) {
        chosen = 'pistol';
        activeWeaponRef.current = 'pistol';
        setActiveWeapon('pistol');
      }

      const spec = WEAPONS[chosen];
      shootCooldown = spec.cooldownFrames;
      playGunshotSound(chosen);

      // Firing when cops are nearby triggers a 1-star alert
      if (localWanted === 0) {
        const anyNearCop = cops.some(
          (c) =>
            c.active &&
            Math.hypot(
              getWrappedDelta(player.x, c.x, MAP_WIDTH),
              getWrappedDelta(player.y, c.y, MAP_HEIGHT)
            ) < 420
        );
        if (anyNearCop) {
          localWanted = 1;
          setWantedLevel(1);
          localEscapeProgress = 0;
          addFloatingText(player.x, player.y - 34, 'SCHOT GEHOORD! 1★', '#fbbf24');
        }
      }

      const bx = wrapCoord(player.x + Math.cos(aimAngle) * 24, MAP_WIDTH);
      const by = wrapCoord(player.y + Math.sin(aimAngle) * 24, MAP_HEIGHT);

      const scaledDamage = spec.damage;
      if (chosen === 'shotgun') {
        localShotgunAmmo = Math.max(0, localShotgunAmmo - 1);
        setShotgunAmmo(localShotgunAmmo);
        [-0.14, 0, 0.14].forEach((offset) => {
          const a = aimAngle + offset;
          bullets.push({
            x: bx,
            y: by,
            vx: Math.cos(a) * spec.speed,
            vy: Math.sin(a) * spec.speed,
            life: 40,
            damage: scaledDamage,
          });
        });
      } else if (chosen === 'bazooka') {
        localBazookaAmmo = Math.max(0, localBazookaAmmo - 1);
        setBazookaAmmo(localBazookaAmmo);
        bullets.push({
          x: bx,
          y: by,
          vx: Math.cos(aimAngle) * spec.speed,
          vy: Math.sin(aimAngle) * spec.speed,
          life: 70,
          damage: scaledDamage,
          isRocket: true,
        });
        screenShake = Math.max(screenShake, 4);
      } else {
        bullets.push({
          x: bx,
          y: by,
          vx: Math.cos(aimAngle) * spec.speed,
          vy: Math.sin(aimAngle) * spec.speed,
          life: 55,
          damage: scaledDamage,
        });
      }

      particles.push({
        x: bx,
        y: by,
        vx: Math.cos(aimAngle) * 2 + (Math.random() - 0.5) * 2,
        vy: Math.sin(aimAngle) * 2 + (Math.random() - 0.5) * 2,
        life: 1,
        maxLife: 0.16,
        color: '#fcd34d',
        size: chosen === 'bazooka' ? 8 : 5,
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      keys[e.code] = true;

      if (e.code === 'Digit1') {
        activeWeaponRef.current = 'pistol';
        setActiveWeapon('pistol');
      } else if (e.code === 'Digit2') {
        activeWeaponRef.current = 'shotgun';
        setActiveWeapon('shotgun');
      } else if (e.code === 'Digit3') {
        activeWeaponRef.current = 'bazooka';
        setActiveWeapon('bazooka');
      } else if (e.code === 'KeyH' && hornCooldown <= 0 && gameStateRef.current === 'PLAYING') {
        hornCooldown = 25;
        playHornSound();
        addFloatingText(player.x, player.y - 26, 'TOET!', '#fef08a');
        pedestrians.forEach((ped) => {
          const d = Math.hypot(
            getWrappedDelta(player.x, ped.x, MAP_WIDTH),
            getWrappedDelta(player.y, ped.y, MAP_HEIGHT)
          );
          if (d < 170) {
            ped.vx *= -1.4;
            ped.vy *= -1.4;
          }
        });
      } else if ((e.code === 'KeyF' || e.code === 'Enter') && gameStateRef.current === 'PLAYING') {
        fireWeapon(player.angle - Math.PI / 2);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    const powerUpTimer = setInterval(spawnRandomPowerUp, 5500);

    const damageCop = (cop: CopCar, dmg: number) => {
      if (localWanted === 0) {
        localWanted = 1;
        setWantedLevel(1);
        localEscapeProgress = 0;
        addFloatingText(player.x, player.y - 34, 'POLITIE GEWAARSCHUWD! 1★', '#fbbf24');
      }
      cop.health -= dmg;
      addFloatingText(cop.x, cop.y - 16, `-${dmg} HP`, '#fcd34d');
      if (cop.health <= 0 && cop.active) {
        cop.active = false;
        cop.respawnTimer = 210;
        playExplosionSound();
        const bounty = cop.tier === 'swat' ? 400 : cop.tier === 'interceptor' ? 300 : 250;
        addArcadeEarnings(bounty);
        addFloatingText(cop.x, cop.y, `UITGESCHAKELD! +€${bounty}`, '#34d399');
        setStatusMsg(`Politie uitgeschakeld! +€ ${bounty},00 bonus!`);
        spawnExplosion(cop.x, cop.y, 26, 1.15);
      }
    };

    const triggerRocketBlast = (rx: number, ry: number) => {
      playExplosionSound();
      screenShake = Math.max(screenShake, 11);
      spawnExplosion(rx, ry, 34, 1.45);
      cops.forEach((cop) => {
        if (!cop.active) return;
        const d = Math.hypot(
          getWrappedDelta(rx, cop.x, MAP_WIDTH),
          getWrappedDelta(ry, cop.y, MAP_HEIGHT)
        );
        if (d < 95) {
          damageCop(cop, Math.round(105 * (1 - d / 115)));
        }
      });
      if (heli.active) {
        const dh = Math.hypot(
          getWrappedDelta(rx, heli.x, MAP_WIDTH),
          getWrappedDelta(ry, heli.y, MAP_HEIGHT)
        );
        if (dh < 105) {
          heli.health -= 110;
          addFloatingText(heli.x, heli.y - 20, `-110 HP HELI`, '#fbbf24');
        }
      }
    };

    const render = (now: number) => {
      const rawDt = (now - lastFrameTime) / 16.667;
      lastFrameTime = now;
      const dt = Math.min(2.2, Math.max(0.25, rawDt));

      const isPlaying = gameStateRef.current === 'PLAYING';
      const vKeys = virtualKeysRef.current;
      const isKey = (code: string) => Boolean(keys[code] || vKeys[code]);

      if (isPlaying) {
        // 1. Evaluate player crash / lives
        if (localHealth <= 0) {
          if (localLives > 1) {
            localLives -= 1;
            setLives(localLives);
            localHealth = effectiveMaxHealth;
            setHealth(localHealth);
            invulnerableTimer = 120;
            playExplosionSound();
            spawnExplosion(player.x, player.y, 26, 1.2);
            player.x = 1590;
            player.y = 1210;
            player.speed = 0;
            player.vx = 0;
            player.vy = 0;
            player.angle = 0;
            camAngle = 0;
            localEscapeProgress = 0;
            cops.forEach((cop, idx) => {
              cop.x = 420 + idx * 140;
              cop.y = 380;
              cop.health = cop.maxHealth;
              cop.searchTimer = 0;
              cop.stunTimer = 0;
              cop.ramCooldown = 0;
            });
            addFloatingText(player.x, player.y - 30, 'CRASH! -1 AUTO', '#f43f5e');
            setStatusMsg(`Auto total-loss! Nog ${localLives} bezorgwagens over.`);
            screenShake = 14;
          } else {
            localLives = 0;
            setLives(0);
            setHealth(0);
            setGameState('GAME_OVER');
            gameStateRef.current = 'GAME_OVER';
            setStatusMsg('Alle bezorgwagens zijn vernield!');
            playExplosionSound();
          }
        }

        if (gameStateRef.current === 'PLAYING') {
          if (invulnerableTimer > 0) invulnerableTimer = Math.max(0, invulnerableTimer - dt);
          if (shootCooldown > 0) shootCooldown = Math.max(0, shootCooldown - dt);
          if (hornCooldown > 0) hornCooldown = Math.max(0, hornCooldown - dt);
          if (deliveryStreakTimer > 0) deliveryStreakTimer = Math.max(0, deliveryStreakTimer - dt);

          const isRotatingCam = cameraModeRef.current === 'rotate';
          const screenAnchorX = canvas.width / 2;
          const screenAnchorY = isRotatingCam ? canvas.height * 0.58 : canvas.height / 2;
          const currentCamAngle = isRotatingCam ? camAngle : 0;

          // Mouse & touch shooting (properly accounts for rotated camera!)
          if ((isMouseDown || vKeys['Fire']) && shootCooldown <= 0) {
            if (isMouseDown && mouseMoved) {
              const aimX = mousePos.x - screenAnchorX;
              const aimY = mousePos.y - screenAnchorY;
              fireWeapon(Math.atan2(aimY, aimX) + currentCamAngle);
            } else {
              fireWeapon(player.angle - Math.PI / 2);
            }
          }

          // Nitro logic
          const nitroActive =
            (isKey('Space') || isKey('ShiftLeft') || isKey('ShiftRight') || isKey('Nitro')) &&
            localNitro > 0.5;
          let effectiveMaxSpeed = player.maxSpeed;
          let effectiveAccel = player.accel;
          if (nitroActive) {
            effectiveMaxSpeed *= 1.55;
            effectiveAccel *= 2.0;
            localNitro = Math.max(0, localNitro - 0.55 * dt);
            particles.push({
              x: wrapCoord(player.x - Math.sin(player.angle) * 20, MAP_WIDTH),
              y: wrapCoord(player.y + Math.cos(player.angle) * 20, MAP_HEIGHT),
              vx: -Math.sin(player.angle) * 2.5 + (Math.random() - 0.5) * 1.5,
              vy: Math.cos(player.angle) * 2.5 + (Math.random() - 0.5) * 1.5,
              life: 1,
              maxLife: 0.35,
              color:
                vehicleSpec.id === 'frikandel'
                  ? '#fbbf24'
                  : vehicleSpec.id === 'interceptor_vip'
                  ? '#34d399'
                  : Math.random() > 0.35
                  ? '#38bdf8'
                  : '#0284c7',
              size: 4 + Math.random() * 4,
            });
          } else if (localNitro < 100) {
            localNitro = Math.min(100, localNitro + 0.09 * dt);
          }

          // Driving Physics with responsive turning, standstill pivot & power-slide cornering
          const isAccelerating = isKey('KeyW') || isKey('ArrowUp');
          const isBraking = isKey('KeyS') || isKey('ArrowDown');
          if (isAccelerating) {
            player.speed = Math.min(player.speed + effectiveAccel * dt, effectiveMaxSpeed);
          } else if (isBraking) {
            player.speed = Math.max(player.speed - effectiveAccel * 1.15 * dt, -effectiveMaxSpeed * 0.55);
          } else {
            player.speed *= Math.pow(player.friction, dt);
            if (Math.abs(player.speed) < 0.03) player.speed = 0;
          }

          const turnLeft = isKey('KeyA') || isKey('ArrowLeft');
          const turnRight = isKey('KeyD') || isKey('ArrowRight');
          const isTurning = turnLeft || turnRight;
          const handbrakeSlide = isBraking && player.speed > 1.8 && isTurning;

          let steerFactor = 0;
          if (Math.abs(player.speed) < 0.15) {
            steerFactor = 0.42; // Gentle pivot from standstill
          } else if (player.speed > 0) {
            steerFactor = Math.max(0.55, Math.min(1.08, 0.5 + Math.abs(player.speed) / 3.4));
            if (handbrakeSlide) steerFactor *= 1.24;
          } else {
            steerFactor = -Math.max(0.45, Math.min(0.8, Math.abs(player.speed) / 2.4));
          }

          if (turnLeft) player.angle -= player.rotSpeed * steerFactor * dt;
          if (turnRight) player.angle += player.rotSpeed * steerFactor * dt;

          // Lateral drift blending (responsive grip + crisp corner slides)
          const targetVx = Math.sin(player.angle) * player.speed;
          const targetVy = -Math.cos(player.angle) * player.speed;
          let grip = weatherRef.current === 'rain' ? player.driftGrip * 0.88 : player.driftGrip;
          if (handbrakeSlide) grip *= 0.86;
          const blend = 1 - Math.pow(1 - grip, dt);
          player.vx += (targetVx - player.vx) * blend;
          player.vy += (targetVy - player.vy) * blend;

          if ((Math.abs(player.speed) > 2.9 || handbrakeSlide) && isTurning) {
            if (skidMarks.length > 140) skidMarks.shift();
            skidMarks.push({
              x: player.x,
              y: player.y,
              angle: player.angle,
              life: 1.0,
            });
          }

          player.x = wrapCoord(player.x + player.vx * dt, MAP_WIDTH);
          player.y = wrapCoord(player.y + player.vy * dt, MAP_HEIGHT);

          // Snappy camera chase rotation so W always points straight ahead with zero lag
          const targetCamAngle = cameraModeRef.current === 'rotate' ? player.angle : 0;
          const camDiff = normalizeAngleDelta(targetCamAngle - camAngle);
          camAngle += camDiff * (1 - Math.pow(0.58, dt));

          // Building Collisions
          BUILDINGS.forEach((b) => {
            if (
              player.x >= b.x - 13 &&
              player.x <= b.x + b.width + 13 &&
              player.y >= b.y - 13 &&
              player.y <= b.y + b.height + 13
            ) {
              if (Math.abs(player.speed) > 2.2 && invulnerableTimer <= 0) {
                playRetroTone(140, 'sawtooth', 0.2, 0.14);
                const wallDmg = Math.max(3, Math.round(10 / effectiveRamMult));
                localHealth = Math.max(0, localHealth - wallDmg);
                setHealth(localHealth);
                screenShake = 7;
                addFloatingText(player.x, player.y, `-${wallDmg} HP`, '#f43f5e');
              }
              player.speed *= -0.4;
              player.vx *= -0.4;
              player.vy *= -0.4;
              const distL = Math.abs(player.x - (b.x - 13));
              const distR = Math.abs(player.x - (b.x + b.width + 13));
              const distT = Math.abs(player.y - (b.y - 13));
              const distB = Math.abs(player.y - (b.y + b.height + 13));
              const m = Math.min(distL, distR, distT, distB);
              if (m === distL) player.x = b.x - 15;
              else if (m === distR) player.x = b.x + b.width + 15;
              else if (m === distT) player.y = b.y - 15;
              else player.y = b.y + b.height + 15;
            }
          });

          // Tree Collisions
          trees.forEach((tr) => {
            const tdx = getWrappedDelta(tr.x, player.x, MAP_WIDTH);
            const tdy = getWrappedDelta(tr.y, player.y, MAP_HEIGHT);
            const dist = Math.hypot(tdx, tdy);
            if (dist < tr.radius + 12) {
              if (Math.abs(player.speed) > 2.6 && invulnerableTimer <= 0) {
                playRetroTone(120, 'triangle', 0.16, 0.1);
                localHealth = Math.max(0, localHealth - 5);
                setHealth(localHealth);
                screenShake = 4;
                addFloatingText(player.x, player.y, '-5 HP BOOM', '#4ade80');
              }
              player.speed *= -0.35;
              const ang = Math.atan2(tdy, tdx);
              player.x = wrapCoord(player.x + Math.cos(ang) * (tr.radius + 14 - dist), MAP_WIDTH);
              player.y = wrapCoord(player.y + Math.sin(ang) * (tr.radius + 14 - dist), MAP_HEIGHT);
            }
          });

          // Traffic Cars update & collisions
          trafficCars.forEach((car) => {
            car.x = wrapCoord(car.x + car.vx * dt, MAP_WIDTH);
            car.y = wrapCoord(car.y + car.vy * dt, MAP_HEIGHT);
            const tdx = getWrappedDelta(car.x, player.x, MAP_WIDTH);
            const tdy = getWrappedDelta(car.y, player.y, MAP_HEIGHT);
            const dist = Math.hypot(tdx, tdy);
            if (dist < 28 && dist > 0.01) {
              const pushAngle = Math.atan2(tdy, tdx);
              player.x = wrapCoord(player.x + Math.cos(pushAngle) * (29 - dist), MAP_WIDTH);
              player.y = wrapCoord(player.y + Math.sin(pushAngle) * (29 - dist), MAP_HEIGHT);
              if (Math.abs(player.speed) > 2.5 && invulnerableTimer <= 0) {
                playRetroTone(180, 'sawtooth', 0.15, 0.1);
                localHealth = Math.max(0, localHealth - 6);
                setHealth(localHealth);
                player.speed *= 0.45;
                addFloatingText(car.x, car.y, 'PAS OP!', '#fbbf24');
              }
            }
          });

          // Wanted Level Cop Spawning (Escalating tiers; 1 passive cruiser at 0★)
          const targetCopCount =
            localWanted === 0
              ? 1
              : localWanted >= 5
              ? 4
              : localWanted >= 3
              ? 3
              : localWanted >= 2
              ? 2
              : 1;
          while (cops.length < targetCopCount) {
            const tier: CopCar['tier'] =
              cops.length >= 3 ? 'swat' : cops.length >= 1 && localWanted >= 3 ? 'interceptor' : 'cruiser';
            cops.push({
              id: Date.now() + Math.random(),
              x: 420,
              y: 380,
              speed: tier === 'interceptor' ? 4.45 : tier === 'swat' ? 3.35 : 3.65,
              angle: 0,
              health: tier === 'swat' ? 185 : 105,
              maxHealth: tier === 'swat' ? 185 : 105,
              active: true,
              respawnTimer: 0,
              tier,
              shootCooldown: 95,
              lastSeenX: player.x,
              lastSeenY: player.y,
              searchTimer: 0,
              stunTimer: 0,
              ramCooldown: 0,
            });
          }

          // Trim excess inactive/far cops when wanted drops to 0
          if (localWanted === 0 && cops.length > 1) {
            cops.splice(1);
          }

          // Helicopter at Wanted 5★
          if (localWanted >= 5 && !heli.active && heli.respawnTimer <= 0) {
            heli.active = true;
            heli.health = heli.maxHealth;
            heli.x = wrapCoord(player.x + 620, MAP_WIDTH);
            heli.y = wrapCoord(player.y - 420, MAP_HEIGHT);
            setStatusMsg('WAARSCHUWING: Politiehelikopter in de lucht (5 sterren)!');
          } else if (localWanted < 5 && heli.active) {
            heli.active = false;
          }

          let playerSpottedThisFrame = false;

          if (heli.respawnTimer > 0) heli.respawnTimer -= dt;
          if (heli.active) {
            const hdx = getWrappedDelta(heli.x, player.x, MAP_WIDTH);
            const hdy = getWrappedDelta(heli.y, player.y, MAP_HEIGHT);
            const hDist = Math.hypot(hdx, hdy) || 1;
            if (hDist < 520 * stealthSightScale) {
              playerSpottedThisFrame = true;
            }
            const targetOrbitX = (hdx / hDist) * 2.8 - (hdy / hDist) * 1.5;
            const targetOrbitY = (hdy / hDist) * 2.8 + (hdx / hDist) * 1.5;
            heli.x = wrapCoord(heli.x + targetOrbitX * dt, MAP_WIDTH);
            heli.y = wrapCoord(heli.y + targetOrbitY * dt, MAP_HEIGHT);
            heli.angle = Math.atan2(hdy, hdx) + Math.PI / 2;

            heli.shootCooldown -= dt;
            if (heli.shootCooldown <= 0 && hDist < 400) {
              heli.shootCooldown = 62;
              const aim = Math.atan2(hdy, hdx);
              bullets.push({
                x: heli.x,
                y: heli.y,
                vx: Math.cos(aim) * 6.8,
                vy: Math.sin(aim) * 6.8,
                life: 68,
                damage: 9,
                fromCop: true,
              });
            }
            if (heli.health <= 0) {
              heli.active = false;
              heli.respawnTimer = 460;
              playExplosionSound();
              spawnExplosion(heli.x, heli.y, 40, 1.5);
              addArcadeEarnings(500);
              addFloatingText(heli.x, heli.y, 'HELIKOPTER NEER! +€500', '#34d399');
              setStatusMsg('Helikopter neergehaald! +€ 500,00 bonus!');
            }
          }

          // Update Cops with Goldilocks Speed, Corner Search Memory & Fair Ramming
          cops.forEach((cop) => {
            if (!cop.active) {
              cop.respawnTimer -= dt;
              if (cop.respawnTimer <= 0) handleRespawnCop(cop);
              return;
            }

            if (cop.ramCooldown > 0) cop.ramCooldown = Math.max(0, cop.ramCooldown - dt);
            if (cop.stunTimer > 0) {
              cop.stunTimer = Math.max(0, cop.stunTimer - dt);
            }

            const cdx = getWrappedDelta(cop.x, player.x, MAP_WIDTH);
            const cdy = getWrappedDelta(cop.y, player.y, MAP_HEIGHT);
            const distToPlayer = Math.hypot(cdx, cdy) || 1;

            let moveSpeed = cop.speed + Math.max(0, localWanted - 1) * 0.14;
            if (localWanted === 0) {
              // Passive patrol: gentle wandering, no pursuit
              moveSpeed = 1.6;
              cop.angle += Math.sin(now / 1500 + cop.id) * 0.014 * dt;
              cop.searchTimer = 0;
            } else {
              const sightDist = 560 * stealthSightScale;
              const closeSense = 175 * stealthSightScale;
              const canSeePlayer =
                distToPlayer < closeSense ||
                (distToPlayer < sightDist && hasLineOfSight(cop.x, cop.y, player.x, player.y, sightDist));

              if (canSeePlayer) {
                cop.lastSeenX = player.x;
                cop.lastSeenY = player.y;
                cop.searchTimer = 280;
                playerSpottedThisFrame = true;
              } else if (cop.searchTimer > 0) {
                cop.searchTimer = Math.max(0, cop.searchTimer - dt);
              }

              if (cop.stunTimer > 0) {
                moveSpeed *= 0.25;
              } else if (canSeePlayer || cop.searchTimer > 0) {
                const targetX = canSeePlayer ? player.x : cop.lastSeenX;
                const targetY = canSeePlayer ? player.y : cop.lastSeenY;
                const tdx = getWrappedDelta(cop.x, targetX, MAP_WIDTH);
                const tdy = getWrappedDelta(cop.y, targetY, MAP_HEIGHT);
                const targetDist = Math.hypot(tdx, tdy);

                if (targetDist > 18) {
                  const desiredAngle = Math.atan2(tdy, tdx) + Math.PI / 2;
                  const turnDiff = normalizeAngleDelta(desiredAngle - cop.angle);
                  const maxTurn = 0.115 * dt;
                  cop.angle += Math.max(-maxTurn, Math.min(maxTurn, turnDiff));
                }
              } else {
                // Lost trail: sweep area while escape bar ticks up
                moveSpeed *= 0.62;
                cop.angle += Math.sin(now / 950 + cop.id) * 0.024 * dt;
              }
            }

            const moveX = Math.sin(cop.angle) * moveSpeed * dt;
            const moveY = -Math.cos(cop.angle) * moveSpeed * dt;

            const nextX = wrapCoord(cop.x + moveX, MAP_WIDTH);
            const nextY = wrapCoord(cop.y + moveY, MAP_HEIGHT);

            const blockedX = isPointInAnyBuilding(nextX, cop.y, 14);
            const blockedY = isPointInAnyBuilding(cop.x, nextY, 14);

            if (!blockedX) {
              cop.x = nextX;
            } else if (localWanted === 0) {
              cop.angle += Math.PI * 0.5;
            } else {
              cop.y = wrapCoord(cop.y + (cdy >= 0 ? 1 : -1) * moveSpeed * 0.78 * dt, MAP_HEIGHT);
            }

            if (!blockedY) {
              cop.y = wrapCoord(cop.y + moveY, MAP_HEIGHT);
            } else if (localWanted === 0) {
              cop.angle += Math.PI * 0.5;
            } else if (!blockedX) {
              cop.x = wrapCoord(cop.x + (cdx >= 0 ? 1 : -1) * moveSpeed * 0.78 * dt, MAP_WIDTH);
            }

            // Cops shoot when in clear line of sight (cruisers at 2★+, interceptors/SWAT faster)
            const canCopShoot =
              localWanted >= 2 &&
              (localWanted >= 3 || cop.tier !== 'cruiser' || localWanted === 2) &&
              cop.stunTimer <= 0;
            if (canCopShoot) {
              cop.shootCooldown -= dt;
              if (
                cop.shootCooldown <= 0 &&
                distToPlayer < 320 &&
                distToPlayer > 55 &&
                hasLineOfSight(cop.x, cop.y, player.x, player.y, 320)
              ) {
                cop.shootCooldown = cop.tier === 'swat' ? 65 : cop.tier === 'interceptor' ? 85 : 130;
                const aim = Math.atan2(cdy, cdx);
                bullets.push({
                  x: cop.x,
                  y: cop.y,
                  vx: Math.cos(aim) * 6.3,
                  vy: Math.sin(aim) * 6.3,
                  life: 56,
                  damage: cop.tier === 'swat' ? 11 : cop.tier === 'interceptor' ? 9 : 7,
                  fromCop: true,
                });
              }
            }

            // Fair Cop Ram Collision (impactful without infinite stunlock)
            if (
              distToPlayer < 28 &&
              cop.ramCooldown <= 0 &&
              cop.stunTimer <= 0 &&
              invulnerableTimer <= 0
            ) {
              if (localWanted === 0) {
                localWanted = 1;
                setWantedLevel(1);
                localEscapeProgress = 0;
                addFloatingText(player.x, player.y - 34, 'POLITIE AANGEREDEN! 1★', '#fbbf24');
              }

              cop.ramCooldown = 38;
              cop.stunTimer = 24;
              invulnerableTimer = 18;
              playRetroTone(105, 'sawtooth', 0.25, 0.18);

              const playerSpeedRatio = Math.abs(player.speed) / player.maxSpeed;
              // Armored truck, Megatank or Nitro ram deals strong damage back to cop!
              if ((effectiveRamMult > 1.4 || nitroActive) && playerSpeedRatio > 0.45) {
                damageCop(cop, Math.round(45 * effectiveRamMult));
              }

              const baseRamDmg = cop.tier === 'swat' ? 19 : cop.tier === 'interceptor' ? 15 : 13;
              const takenDmg = nitroActive
                ? Math.max(2, Math.round((baseRamDmg * 0.45) / effectiveRamMult))
                : Math.max(4, Math.round(baseRamDmg / effectiveRamMult));
              localHealth = Math.max(0, localHealth - takenDmg);
              setHealth(localHealth);
              screenShake = 10;

              // Impact slows car down meaningfully while keeping forward escape control
              player.speed *= nitroActive ? 0.84 : 0.45;
              const pushX = wrapCoord(cop.x - (cdx / distToPlayer) * 46, MAP_WIDTH);
              const pushY = wrapCoord(cop.y - (cdy / distToPlayer) * 46, MAP_HEIGHT);
              if (!isPointInAnyBuilding(pushX, pushY, 14)) {
                cop.x = pushX;
                cop.y = pushY;
              }
              addFloatingText(player.x, player.y, `-${takenDmg} HP`, '#f43f5e');
              spawnExplosion(player.x, player.y, 10, 0.7);
            }
          });

          // Wanted Escape Cooldown Progress (1★ step-by-step out of sight down to 0★)
          localSpotted = playerSpottedThisFrame;
          if (localWanted > 0) {
            if (playerSpottedThisFrame) {
              localEscapeProgress = Math.max(0, localEscapeProgress - 3.2 * dt);
            } else {
              const baseRate = localWanted >= 4 ? 0.2 : localWanted >= 2 ? 0.24 : 0.27;
              localEscapeProgress = Math.min(100, localEscapeProgress + baseRate * dt);
              if (localEscapeProgress >= 100) {
                if (localWanted > 1) {
                  localWanted -= 1;
                  setWantedLevel(localWanted);
                  localEscapeProgress = 18;
                  addFloatingText(player.x, player.y - 36, `1★ AFGESCHUD! (${localWanted}★ OVER)`, '#38bdf8');
                  setStatusMsg(`1 Wanted-ster afgeschud! Blijf uit zicht voor de laatste ${localWanted}★.`);
                  playRetroTone(620, 'sine', 0.14, 0.12);
                } else {
                  localWanted = 0;
                  setWantedLevel(0);
                  localEscapeProgress = 0;
                  heli.active = false;
                  addArcadeEarnings(100);
                  addFloatingText(player.x, player.y - 36, 'ONTSNAPT! +€100', '#34d399');
                  setStatusMsg('Politie volledig afgeschud! +€ 100,00 ontsnappingsbonus.');
                  playRetroTone(760, 'sine', 0.16, 0.14);
                }
              }
            }
          } else {
            localEscapeProgress = 0;
          }

          // Update Bullets (wrapped coordinates & wrapped hit checks)
          for (let bIdx = bullets.length - 1; bIdx >= 0; bIdx--) {
            const bul = bullets[bIdx];
            bul.x = wrapCoord(bul.x + bul.vx * dt, MAP_WIDTH);
            bul.y = wrapCoord(bul.y + bul.vy * dt, MAP_HEIGHT);
            bul.life -= dt;

            if (bul.life <= 0) {
              if (bul.isRocket) triggerRocketBlast(bul.x, bul.y);
              bullets.splice(bIdx, 1);
              continue;
            }

            if (isPointInAnyBuilding(bul.x, bul.y, 0)) {
              if (bul.isRocket) triggerRocketBlast(bul.x, bul.y);
              bullets.splice(bIdx, 1);
              continue;
            }

            if (bul.fromCop) {
              const dp = Math.hypot(
                getWrappedDelta(bul.x, player.x, MAP_WIDTH),
                getWrappedDelta(bul.y, player.y, MAP_HEIGHT)
              );
              if (dp < 20) {
                if (invulnerableTimer <= 0) {
                  const bulletDmg = vehicleSpec.id === 'pantser' ? 3 : bul.damage;
                  localHealth = Math.max(0, localHealth - bulletDmg);
                  setHealth(localHealth);
                  screenShake = Math.max(screenShake, 4);
                  addFloatingText(player.x, player.y - 18, `-${bulletDmg} HP`, '#fb7185');
                }
                bullets.splice(bIdx, 1);
              }
              continue;
            }

            let bulletHit = false;
            for (let c = 0; c < cops.length; c++) {
              const cop = cops[c];
              if (!cop.active) continue;
              const dist = Math.hypot(
                getWrappedDelta(bul.x, cop.x, MAP_WIDTH),
                getWrappedDelta(bul.y, cop.y, MAP_HEIGHT)
              );
              if (dist < 26) {
                bulletHit = true;
                if (bul.isRocket) {
                  triggerRocketBlast(bul.x, bul.y);
                } else {
                  playRetroTone(260, 'sawtooth', 0.08, 0.1);
                  damageCop(cop, bul.damage);
                }
                break;
              }
            }

            if (!bulletHit && heli.active) {
              const dh = Math.hypot(
                getWrappedDelta(bul.x, heli.x, MAP_WIDTH),
                getWrappedDelta(bul.y, heli.y, MAP_HEIGHT)
              );
              if (dh < 32) {
                bulletHit = true;
                if (bul.isRocket) {
                  triggerRocketBlast(bul.x, bul.y);
                } else {
                  heli.health -= bul.damage;
                  playRetroTone(320, 'square', 0.07, 0.1);
                  addFloatingText(heli.x, heli.y - 18, `-${bul.damage} HELI`, '#fde047');
                }
              }
            }

            if (bulletHit) {
              bullets.splice(bIdx, 1);
            }
          }

          // Delivery Target Zone Check
          const tdxTarget = getWrappedDelta(player.x, target.x, MAP_WIDTH);
          const tdyTarget = getWrappedDelta(player.y, target.y, MAP_HEIGHT);
          const distToTarget = Math.hypot(tdxTarget, tdyTarget);
          if (distToTarget < target.radius) {
            playRetroTone(580, 'sine', 0.12);
            setTimeout(() => playRetroTone(880, 'sine', 0.18), 90);
            const rushBonus = deliveryStreakTimer > 0 ? 40 : 0;
            const earned = 75 * localCombo + rushBonus;
            localDelivered += 1;
            setBurgersDelivered(localDelivered);
            addArcadeEarnings(earned);

            addFloatingText(
              target.x,
              target.y,
              rushBonus > 0 ? `SNEL BEZORGD! +€${earned}` : `BEZORGD! +€${earned}`,
              '#34d399'
            );
            setStatusMsg(`Bezorgd bij ${target.name}! +€ ${earned},00. Op naar de volgende klant!`);
            screenShake = 5;
            spawnNewTarget();

            if (localWanted === 0 || localDelivered % 2 === 0) {
              localWanted = Math.min(5, localWanted + 1);
              setWantedLevel(localWanted);
              localCombo = Math.min(5, localCombo + 1);
              setCombo(localCombo);
              addFloatingText(player.x, player.y - 38, `WANTED ${localWanted} STER`, '#fbbf24');
            }
          }

          // PowerUps Pickup (wrapped check)
          for (let i = powerUps.length - 1; i >= 0; i--) {
            const pu = powerUps[i];
            const distToPu = Math.hypot(
              getWrappedDelta(player.x, pu.x, MAP_WIDTH),
              getWrappedDelta(player.y, pu.y, MAP_HEIGHT)
            );
            if (distToPu < 32) {
              playRetroTone(680, 'square', 0.16, 0.12);
              addFloatingText(pu.x, pu.y, pu.label, '#38bdf8');
              if (pu.type === 'nitro') {
                localNitro = 100;
              } else if (pu.type === 'cash') {
                addArcadeEarnings(150);
              } else if (pu.type === 'golden_burger') {
                localDelivered += 1;
                setBurgersDelivered(localDelivered);
                addArcadeEarnings(300);
              } else if (pu.type === 'repair') {
                localHealth = Math.min(effectiveMaxHealth, localHealth + 45);
                setHealth(localHealth);
              } else if (pu.type === 'star') {
                localWanted = Math.max(0, localWanted - 1);
                setWantedLevel(localWanted);
                if (localWanted === 0) {
                  localEscapeProgress = 0;
                  heli.active = false;
                }
              } else if (pu.type === 'ammo') {
                localShotgunAmmo = Math.min(99, localShotgunAmmo + 10);
                localBazookaAmmo = Math.min(20, localBazookaAmmo + 3);
                setShotgunAmmo(localShotgunAmmo);
                setBazookaAmmo(localBazookaAmmo);
              }
              powerUps.splice(i, 1);
            }
          }

          // Pedestrians
          pedestrians.forEach((ped) => {
            ped.x = wrapCoord(ped.x + ped.vx * dt, MAP_WIDTH);
            ped.y = wrapCoord(ped.y + ped.vy * dt, MAP_HEIGHT);
            if (isPointInAnyBuilding(ped.x, ped.y, 6)) {
              ped.vx *= -1;
              ped.vy *= -1;
            }
            const dist = Math.hypot(
              getWrappedDelta(player.x, ped.x, MAP_WIDTH),
              getWrappedDelta(player.y, ped.y, MAP_HEIGHT)
            );
            if (dist < 22) {
              ped.vx = -Math.sign(ped.vx || 1) * 0.9;
              ped.vy = -Math.sign(ped.vy || 1) * 0.9;
              addFloatingText(ped.x, ped.y, 'PAS OP!', '#fbbf24');
            }
          });

          // Throttled HUD sync (~10Hz for continuous gauges)
          if (now - lastHudSyncTime >= 100) {
            lastHudSyncTime = now;
            setNitro(Math.round(localNitro));
            setSpeedKmh(Math.round(Math.abs(player.speed) * 26));
            setTargetDistanceM(Math.round(distToTarget / 6));
            setEscapeProgress(Math.round(localEscapeProgress));
            setIsSpotted(localSpotted);
          }
        }
      }

      // ================= RENDER PASS =================
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const isRotatingCam = cameraModeRef.current === 'rotate';
      const activeCamAngle = isRotatingCam ? camAngle : 0;
      const screenAnchorX = canvas.width / 2;
      const screenAnchorY = isRotatingCam ? canvas.height * 0.58 : canvas.height / 2;

      ctx.save();
      if (screenShake > 0) {
        ctx.translate((Math.random() - 0.5) * screenShake, (Math.random() - 0.5) * screenShake);
        screenShake = Math.max(0, screenShake - 0.55 * dt);
      }

      ctx.translate(screenAnchorX, screenAnchorY);
      ctx.rotate(-activeCamAngle);
      ctx.translate(-player.x, -player.y);

      const viewRadius = Math.hypot(canvas.width, canvas.height) * 0.68;
      const minTileX = Math.floor((player.x - viewRadius) / MAP_WIDTH);
      const maxTileX = Math.floor((player.x + viewRadius) / MAP_WIDTH);
      const minTileY = Math.floor((player.y - viewRadius) / MAP_HEIGHT);
      const maxTileY = Math.floor((player.y + viewRadius) / MAP_HEIGHT);

      const isNight = timeOfDayRef.current === 'night';
      const isRain = weatherRef.current === 'rain';

      for (let tx = minTileX; tx <= maxTileX; tx++) {
        for (let ty = minTileY; ty <= maxTileY; ty++) {
          const ox = tx * MAP_WIDTH;
          const oy = ty * MAP_HEIGHT;

          // Base park grass
          ctx.fillStyle = isNight ? '#052e22' : '#065f46';
          ctx.fillRect(ox, oy, MAP_WIDTH, MAP_HEIGHT);

          ctx.fillStyle = isNight ? '#064e3b' : '#047857';
          for (let x = 0; x < MAP_WIDTH; x += 160) {
            for (let y = 0; y < MAP_HEIGHT; y += 160) {
              if ((x + y) % 320 === 0) {
                ctx.fillRect(ox + x, oy + y, 80, 80);
              }
            }
          }

          // Sidewalks & Roads
          ROADS.forEach((r) => {
            // Sidewalk border
            ctx.fillStyle = isNight ? '#334155' : '#475569';
            ctx.fillRect(ox + r.x - 10, oy + r.y - 10, r.w + 20, r.h + 20);

            // Asphalt road surface
            ctx.fillStyle = isRain ? '#0f172a' : '#1e293b';
            ctx.fillRect(ox + r.x, oy + r.y, r.w, r.h);

            // Center dashed line
            ctx.save();
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 3;
            ctx.setLineDash([18, 18]);
            ctx.beginPath();
            if (r.w === MAP_WIDTH) {
              ctx.moveTo(ox + r.x, oy + r.y + r.h / 2);
              ctx.lineTo(ox + r.x + r.w, oy + r.y + r.h / 2);
            } else {
              ctx.moveTo(ox + r.x + r.w / 2, oy + r.y);
              ctx.lineTo(ox + r.x + r.w / 2, oy + r.y + r.h);
            }
            ctx.stroke();
            ctx.restore();
          });

          // Buildings with 2.5D rooftop trim
          BUILDINGS.forEach((b) => {
            // Shadow
            ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
            ctx.fillRect(ox + b.x + 8, oy + b.y + 8, b.width, b.height);

            // Main block
            ctx.fillStyle = b.color;
            ctx.fillRect(ox + b.x, oy + b.y, b.width, b.height);

            // Inner roof inset
            ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
            ctx.fillRect(ox + b.x + 12, oy + b.y + 12, b.width - 24, b.height - 24);

            // Outer roof rim
            ctx.strokeStyle = b.roofAccent || '#475569';
            ctx.lineWidth = b.roofAccent ? 3 : 2;
            ctx.strokeRect(ox + b.x, oy + b.y, b.width, b.height);

            // AC rooftop detail
            ctx.fillStyle = '#334155';
            ctx.fillRect(ox + b.x + 18, oy + b.y + 18, 28, 22);

            // Building Name (counter-rotated so text stays upright)
            ctx.save();
            ctx.translate(ox + b.x + b.width / 2, oy + b.y + b.height / 2);
            ctx.rotate(activeCamAngle);
            ctx.fillStyle = isNight ? '#e2e8f0' : '#cbd5e1';
            ctx.font = 'bold 12px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(b.name, 0, 0);
            ctx.restore();
          });

          // Trees
          trees.forEach((tr) => {
            ctx.fillStyle = 'rgba(0,0,0,0.22)';
            ctx.beginPath();
            ctx.arc(ox + tr.x + 4, oy + tr.y + 4, tr.radius, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#78350f';
            ctx.beginPath();
            ctx.arc(ox + tr.x, oy + tr.y, 5, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = isNight ? '#14532d' : '#15803d';
            ctx.beginPath();
            ctx.arc(ox + tr.x, oy + tr.y - 2, tr.radius, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = isNight ? '#166534' : '#22c55e';
            ctx.beginPath();
            ctx.arc(ox + tr.x - 3, oy + tr.y - 4, tr.radius * 0.65, 0, Math.PI * 2);
            ctx.fill();
          });
        }
      }

      // Helper for wrapped draw position near player
      const drawAtWrapped = (wx: number, wy: number) => ({
        x: player.x + getWrappedDelta(player.x, wx, MAP_WIDTH),
        y: player.y + getWrappedDelta(player.y, wy, MAP_HEIGHT),
      });

      // Skid Marks
      for (let i = skidMarks.length - 1; i >= 0; i--) {
        const sm = skidMarks[i];
        const pos = drawAtWrapped(sm.x, sm.y);
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(sm.angle);
        ctx.fillStyle = `rgba(15, 23, 42, ${sm.life * 0.4})`;
        ctx.fillRect(-10, -12, 4, 24);
        ctx.fillRect(6, -12, 4, 24);
        ctx.restore();
        if (isPlaying) {
          sm.life -= 0.002 * dt;
          if (sm.life <= 0) skidMarks.splice(i, 1);
        }
      }

      // Pedestrians
      pedestrians.forEach((ped) => {
        const pos = drawAtWrapped(ped.x, ped.y);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = ped.color;
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });

      // Traffic Cars
      trafficCars.forEach((car) => {
        const pos = drawAtWrapped(car.x, car.y);
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(car.angle);
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(-9, -15, 20, 32);
        ctx.fillStyle = car.color;
        ctx.fillRect(-10, -16, 20, 32);
        ctx.fillStyle = '#bae6fd';
        ctx.fillRect(-8, -10, 16, 7);
        if (isNight) {
          ctx.fillStyle = 'rgba(254, 240, 138, 0.16)';
          ctx.beginPath();
          ctx.moveTo(-7, -16);
          ctx.lineTo(-22, -75);
          ctx.lineTo(22, -75);
          ctx.lineTo(7, -16);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      });

      // PowerUps
      powerUps.forEach((pu) => {
        const pos = drawAtWrapped(pu.x, pu.y);
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(activeCamAngle);
        const floatOffset = Math.sin(now / 180) * 4;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.beginPath();
        ctx.arc(0, floatOffset, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.font = '19px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pu.emoji, 0, floatOffset);
        ctx.restore();
      });

      // Delivery Target Zone
      const tPos = drawAtWrapped(target.x, target.y);
      const pulseRadius = target.radius + Math.sin(now / 130) * 5;
      ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
      ctx.beginPath();
      ctx.arc(tPos.x, tPos.y, pulseRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      ctx.save();
      ctx.translate(tPos.x, tPos.y);
      ctx.rotate(activeCamAngle);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(target.name, 0, -14);
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 11px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('BEZORGZONE', 0, 16);
      ctx.restore();

      // Bullets
      bullets.forEach((bul) => {
        const pos = drawAtWrapped(bul.x, bul.y);
        ctx.fillStyle = bul.fromCop ? '#fb7185' : bul.isRocket ? '#f97316' : '#fcd34d';
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, bul.isRocket ? 6 : 3.8, 0, Math.PI * 2);
        ctx.fill();
      });

      // Police Cars
      cops.forEach((cop) => {
        if (!cop.active) return;
        const pos = drawAtWrapped(cop.x, cop.y);
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(cop.angle);

        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(-10, -17, 22, 36);

        ctx.fillStyle =
          cop.tier === 'swat' ? '#0f172a' : cop.tier === 'interceptor' ? '#172554' : '#1e3a8a';
        const cw = cop.tier === 'swat' ? 24 : 20;
        const ch = cop.tier === 'swat' ? 42 : 36;
        ctx.fillRect(-cw / 2, -ch / 2, cw, ch);

        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(-cw / 2 + 2, -ch / 2 + 6, cw - 4, 8);

        // Siren lights active only when Wanted > 0
        if (localWanted > 0) {
          const flashRed = Math.floor(now / 110) % 2 === 0;
          ctx.fillStyle = flashRed ? '#ef4444' : '#3b82f6';
          ctx.fillRect(-6, -3, 12, 6);

          if (isNight) {
            ctx.fillStyle = flashRed ? 'rgba(239, 68, 68, 0.2)' : 'rgba(59, 130, 246, 0.2)';
            ctx.beginPath();
            ctx.arc(0, 0, 42, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          ctx.fillStyle = '#64748b';
          ctx.fillRect(-6, -3, 12, 5);
        }
        ctx.restore();

        // Upright Health bar
        if (cop.health < cop.maxHealth || localWanted > 0) {
          ctx.save();
          ctx.translate(pos.x, pos.y);
          ctx.rotate(activeCamAngle);
          ctx.fillStyle = '#334155';
          ctx.fillRect(-15, -30, 30, 4);
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(-15, -30, (cop.health / cop.maxHealth) * 30, 4);
          ctx.restore();
        }
      });

      // Player Car
      const drawPlayer = invulnerableTimer <= 0 || Math.floor(invulnerableTimer / 6) % 2 === 0;
      if (drawPlayer) {
        ctx.save();
        ctx.translate(player.x, player.y);
        ctx.rotate(player.angle);

        // Headlight beams in night mode
        if (isNight) {
          ctx.fillStyle = 'rgba(254, 249, 195, 0.22)';
          ctx.beginPath();
          ctx.moveTo(-player.width / 2 + 2, -player.height / 2);
          ctx.lineTo(-42, -165);
          ctx.lineTo(42, -165);
          ctx.lineTo(player.width / 2 - 2, -player.height / 2);
          ctx.closePath();
          ctx.fill();
        }

        // Night neon underglow for Stealth VIP
        if (vehicleSpec.id === 'interceptor_vip' && isNight) {
          ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
          ctx.beginPath();
          ctx.ellipse(0, 0, player.width * 0.9, player.height * 0.7, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // Shadow
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect(-player.width / 2 + 3, -player.height / 2 + 3, player.width, player.height);

        // Tank armored treads
        if (vehicleSpec.id === 'megatank') {
          ctx.fillStyle = '#1a2e05';
          ctx.fillRect(-player.width / 2 - 4, -player.height / 2 + 2, 5, player.height - 4);
          ctx.fillRect(player.width / 2 - 1, -player.height / 2 + 2, 5, player.height - 4);
        }

        // Vehicle body
        ctx.fillStyle = vehicleSpec.bodyColor;
        ctx.fillRect(-player.width / 2, -player.height / 2, player.width, player.height);

        // Accent racing / armor stripe
        ctx.fillStyle = vehicleSpec.accentColor;
        if (vehicleSpec.id === 'rally' || vehicleSpec.id === 'frikandel') {
          ctx.fillRect(-3, -player.height / 2, 6, player.height);
        } else if (vehicleSpec.id === 'interceptor_vip') {
          ctx.fillRect(-player.width / 2, player.height / 2 - 6, player.width, 5);
          ctx.fillRect(-2, -player.height / 2, 4, player.height);
        } else {
          ctx.fillRect(-player.width / 2, -player.height / 2, player.width, 5);
        }

        // Windshield or Tank Turret
        if (vehicleSpec.id === 'megatank') {
          ctx.fillStyle = '#4d7c0f';
          ctx.beginPath();
          ctx.arc(0, 2, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#a3e635';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          // Main cannon barrel
          ctx.fillStyle = '#3f6212';
          ctx.fillRect(-3, -player.height / 2 - 14, 6, 22);
        } else {
          ctx.fillStyle = vehicleSpec.id === 'interceptor_vip' ? '#6ee7b7' : '#bae6fd';
          ctx.fillRect(-player.width / 2 + 3, -player.height / 2 + 7, player.width - 6, 9);
        }

        // Roof emblem
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(vehicleSpec.badgeText, 0, vehicleSpec.id === 'megatank' ? 3 : 8);

        // Headlights & brake lights
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(-player.width / 2 + 1, -player.height / 2 - 2, 4, 3);
        ctx.fillRect(player.width / 2 - 5, -player.height / 2 - 2, 4, 3);

        if (isKey('KeyS') || isKey('ArrowDown')) {
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(-player.width / 2 + 1, player.height / 2 - 1, 5, 3);
          ctx.fillRect(player.width / 2 - 6, player.height / 2 - 1, 5, 3);
        }

        ctx.restore();
      }

      // Navigation Arrow towards Delivery Zone
      const navAngle = Math.atan2(
        getWrappedDelta(player.y, target.y, MAP_HEIGHT),
        getWrappedDelta(player.x, target.x, MAP_WIDTH)
      );
      ctx.save();
      ctx.translate(player.x, player.y);
      ctx.rotate(navAngle);
      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.moveTo(36, 0);
      ctx.lineTo(25, -6);
      ctx.lineTo(25, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Police Helicopter (overhead above cars)
      if (heli.active) {
        const hPos = drawAtWrapped(heli.x, heli.y);
        ctx.save();
        ctx.translate(hPos.x, hPos.y);
        // Searchlight cone
        ctx.fillStyle = isNight ? 'rgba(254, 240, 138, 0.25)' : 'rgba(254, 240, 138, 0.12)';
        ctx.beginPath();
        ctx.arc(0, 0, 52, 0, Math.PI * 2);
        ctx.fill();

        ctx.rotate(heli.angle);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-10, -18, 20, 34);
        ctx.fillRect(-3, 14, 6, 18);
        ctx.fillStyle = '#60a5fa';
        ctx.fillRect(-7, -14, 14, 10);

        // Spinning rotor blades
        ctx.rotate((now / 28) % (Math.PI * 2));
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-30, 0);
        ctx.lineTo(30, 0);
        ctx.moveTo(0, -30);
        ctx.lineTo(0, 30);
        ctx.stroke();
        ctx.restore();

        // Heli HP bar (upright)
        ctx.save();
        ctx.translate(hPos.x, hPos.y);
        ctx.rotate(activeCamAngle);
        ctx.fillStyle = '#334155';
        ctx.fillRect(-22, -38, 44, 5);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(-22, -38, (heli.health / heli.maxHealth) * 44, 5);
        ctx.restore();
      }

      // Particles
      for (let pIdx = particles.length - 1; pIdx >= 0; pIdx--) {
        const pt = particles[pIdx];
        const pos = drawAtWrapped(pt.x, pt.y);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, Math.max(0.5, pt.size * pt.life), 0, Math.PI * 2);
        ctx.fill();
        if (isPlaying) {
          pt.x = wrapCoord(pt.x + pt.vx * dt, MAP_WIDTH);
          pt.y = wrapCoord(pt.y + pt.vy * dt, MAP_HEIGHT);
          pt.life -= 0.032 * dt;
          if (pt.life <= 0) particles.splice(pIdx, 1);
        }
      }

      // Floating Texts (upright relative to camera)
      for (let fIdx = floatingTexts.length - 1; fIdx >= 0; fIdx--) {
        const ft = floatingTexts[fIdx];
        const pos = drawAtWrapped(ft.x, ft.y);
        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(activeCamAngle);
        ctx.fillStyle = ft.color;
        ctx.font = 'bold 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.globalAlpha = Math.max(0, ft.life);
        ctx.fillText(ft.text, 0, 0);
        ctx.restore();
        if (isPlaying) {
          ft.y = wrapCoord(ft.y - 0.7 * dt, MAP_HEIGHT);
          ft.life -= 0.02 * dt;
          if (ft.life <= 0) floatingTexts.splice(fIdx, 1);
        }
      }

      ctx.restore(); // end camera transform

      // Night atmospheric dim overlay
      if (isNight) {
        ctx.fillStyle = 'rgba(2, 6, 23, 0.24)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      // Rain effect overlay
      if (isRain) {
        ctx.save();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        rainDrops.forEach((rd) => {
          ctx.moveTo(rd.x, rd.y);
          ctx.lineTo(rd.x - 4, rd.y + rd.len);
          if (isPlaying) {
            rd.x -= 2.5 * dt;
            rd.y += rd.speed * dt;
            if (rd.y > canvas.height) {
              rd.y = -20;
              rd.x = Math.random() * (canvas.width + 80);
            }
            if (rd.x < -20) rd.x = canvas.width + 20;
          }
        });
        ctx.stroke();
        ctx.restore();
      }

      // 9. WANTED ESCAPE BANNER (Top-center on canvas)
      if (localWanted > 0) {
        ctx.save();
        const pillW = 240;
        const pillH = 34;
        const pillX = canvas.width / 2 - pillW / 2;
        const pillY = 12;
        ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 10);
        ctx.fill();
        ctx.strokeStyle = localSpotted ? 'rgba(244, 63, 94, 0.7)' : 'rgba(16, 185, 129, 0.7)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.font = 'bold 11px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = localSpotted ? '#fda4af' : '#6ee7b7';
        ctx.fillText(
          localSpotted ? 'GEZIEN DOOR POLITIE — BREEK ZICHTLIJN!' : `ONTSNAPPEN... ${Math.round(localEscapeProgress)}%`,
          canvas.width / 2,
          pillY + 14
        );

        // Progress bar track
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(pillX + 14, pillY + 21, pillW - 28, 5);
        ctx.fillStyle = localSpotted ? '#f43f5e' : '#10b981';
        ctx.fillRect(
          pillX + 14,
          pillY + 21,
          ((pillW - 28) * Math.max(0, Math.min(100, localEscapeProgress))) / 100,
          5
        );
        ctx.restore();
      }

      // 10. MINIMAP (Bottom-Right, rotates seamlessly with activeCamAngle)
      const mmRadius = 62;
      const mmX = canvas.width - mmRadius - 18;
      const mmY = canvas.height - mmRadius - 18;

      ctx.save();
      ctx.beginPath();
      ctx.arc(mmX, mmY, mmRadius, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = '#064e3b';
      ctx.fillRect(mmX - mmRadius, mmY - mmRadius, mmRadius * 2, mmRadius * 2);

      // Rotate radar map around player center to match screen camera
      ctx.save();
      ctx.translate(mmX, mmY);
      ctx.rotate(-activeCamAngle);
      ctx.translate(-mmX, -mmY);

      const mmZoom = 0.082;
      ctx.fillStyle = '#334155';
      ROADS.forEach((r) => {
        const rx = mmX + getWrappedDelta(player.x, r.x, MAP_WIDTH) * mmZoom;
        const ry = mmY + getWrappedDelta(player.y, r.y, MAP_HEIGHT) * mmZoom;
        ctx.fillRect(rx, ry, Math.max(1.5, r.w * mmZoom), Math.max(1.5, r.h * mmZoom));
      });

      BUILDINGS.forEach((b) => {
        const bx = mmX + getWrappedDelta(player.x, b.x, MAP_WIDTH) * mmZoom;
        const by = mmY + getWrappedDelta(player.y, b.y, MAP_HEIGHT) * mmZoom;
        ctx.fillStyle = b.color === '#b91c1c' ? '#991b1b' : '#1e293b';
        ctx.fillRect(bx, by, b.width * mmZoom, b.height * mmZoom);
      });

      // Powerups on minimap
      powerUps.forEach((pu) => {
        const px = mmX + getWrappedDelta(player.x, pu.x, MAP_WIDTH) * mmZoom;
        const py = mmY + getWrappedDelta(player.y, pu.y, MAP_HEIGHT) * mmZoom;
        if (Math.hypot(px - mmX, py - mmY) < mmRadius - 4) {
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
        }
      });

      // Target beacon (clamped inside rotated radar circle)
      const tdxMm = getWrappedDelta(player.x, target.x, MAP_WIDTH) * mmZoom;
      const tdyMm = getWrappedDelta(player.y, target.y, MAP_HEIGHT) * mmZoom;
      const tDistMm = Math.hypot(tdxMm, tdyMm) || 1;
      const clampedT = Math.min(tDistMm, mmRadius - 6);
      const tmx = mmX + (tdxMm / tDistMm) * clampedT;
      const tmy = mmY + (tdyMm / tDistMm) * clampedT;
      ctx.fillStyle = Math.floor(now / 180) % 2 === 0 ? '#10b981' : '#34d399';
      ctx.beginPath();
      ctx.arc(tmx, tmy, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Cops & Heli on minimap
      cops.forEach((cop) => {
        if (!cop.active) return;
        const cdxMm = getWrappedDelta(player.x, cop.x, MAP_WIDTH) * mmZoom;
        const cdyMm = getWrappedDelta(player.y, cop.y, MAP_HEIGHT) * mmZoom;
        const cDist = Math.hypot(cdxMm, cdyMm) || 1;
        const clampedC = Math.min(cDist, mmRadius - 4);
        ctx.fillStyle =
          localWanted === 0
            ? '#60a5fa'
            : Math.floor(now / 150) % 2 === 0
            ? '#ef4444'
            : '#3b82f6';
        ctx.beginPath();
        ctx.arc(mmX + (cdxMm / cDist) * clampedC, mmY + (cdyMm / cDist) * clampedC, 3.8, 0, Math.PI * 2);
        ctx.fill();
      });

      if (heli.active) {
        const hdxMm = getWrappedDelta(player.x, heli.x, MAP_WIDTH) * mmZoom;
        const hdyMm = getWrappedDelta(player.y, heli.y, MAP_HEIGHT) * mmZoom;
        const hDistMm = Math.hypot(hdxMm, hdyMm) || 1;
        const clampedH = Math.min(hDistMm, mmRadius - 5);
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(mmX + (hdxMm / hDistMm) * clampedH, mmY + (hdyMm / hDistMm) * clampedH, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Player triangle
      ctx.save();
      ctx.translate(mmX, mmY);
      ctx.rotate(player.angle);
      ctx.fillStyle = '#f43f5e';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(-4, 4);
      ctx.lineTo(4, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.restore(); // end rotated radar transform
      ctx.restore(); // end circular clip

      // Minimap outline & rotating North compass marker
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(mmX, mmY, mmRadius, 0, Math.PI * 2);
      ctx.stroke();

      const compassPoints: Array<{ label: string; worldAngle: number; color: string }> = [
        { label: 'N', worldAngle: -Math.PI / 2, color: '#fef08a' },
        { label: 'E', worldAngle: 0, color: '#94a3b8' },
        { label: 'S', worldAngle: Math.PI / 2, color: '#94a3b8' },
        { label: 'W', worldAngle: Math.PI, color: '#94a3b8' },
      ];
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      compassPoints.forEach((cp) => {
        const a = cp.worldAngle - activeCamAngle;
        const cx = mmX + Math.cos(a) * (mmRadius + 9);
        const cy = mmY + Math.sin(a) * (mmRadius + 9);
        ctx.fillStyle = cp.color;
        ctx.fillText(cp.label, cx, cy);
      });

      animationFrameId = requestAnimationFrame(render);
    };

    animationFrameId = requestAnimationFrame(render);

    return () => {
      clearInterval(powerUpTimer);
      canvas.removeEventListener('mousemove', handleMouseMove);
      canvas.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      cancelAnimationFrame(animationFrameId);
    };
  }, [isOpen, runId, selectedVehicleId, playRetroTone, playHornSound, playGunshotSound, playExplosionSound]);

  // Revert transient status message after 3 seconds
  useEffect(() => {
    const defaultMsg = 'Rijd naar de groene bezorgzone en houd politie op afstand!';
    if (statusMsg !== defaultMsg && gameState === 'PLAYING') {
      const t = setTimeout(() => setStatusMsg(defaultMsg), 3000);
      return () => clearTimeout(t);
    }
  }, [statusMsg, gameState]);

  const setVirtualKey = (key: string, pressed: boolean) => {
    virtualKeysRef.current[key] = pressed;
  };

  if (!isOpen) return null;

  const estimatedWerkPayReward = Math.min(15.0, Math.max(0.25, Math.round(score * 0.01 * 100) / 100));

  return (
    <div className="fixed inset-0 z-[10000] bg-slate-950/92 backdrop-blur-md flex items-center justify-center p-2 sm:p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-5xl w-full p-3 sm:p-5 space-y-3 shadow-2xl relative max-h-[96vh] overflow-y-auto">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center justify-center shrink-0">
              <Car className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-base sm:text-lg text-white tracking-tight truncate">
                Werkdonalds City: Bezorg &amp; Ontsnap
              </h2>
              <p className="text-xs text-slate-400 truncate">
                WASD / Pijltjes rijden · Spatie / Shift nitro · Klik / F schieten · 1/2/3 wapen · H claxon
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCameraMode((m) => (m === 'rotate' ? 'fixed' : 'rotate'))}
              className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                cameraMode === 'rotate'
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
              }`}
              title="Wissel tussen meedraaiende camera (W = vooruit) en vaste noord-camera (toets C)"
            >
              <Compass className="w-4 h-4" />
              <span className="hidden sm:inline">
                {cameraMode === 'rotate' ? 'Meedraai-cam' : 'Vaste cam'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
              title={isMuted ? 'Geluid aanzetten' : 'Geluid dempen'}
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
              <span className="hidden sm:inline">{isMuted ? 'Gedempt' : 'Geluid'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowTouchControls((prev) => !prev)}
              className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                showTouchControls
                  ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
              }`}
              title="Schermknoppen tonen voor mobiel/tablet"
            >
              <Gamepad2 className="w-4 h-4" />
              <span className="hidden sm:inline">Touchpad</span>
            </button>

            {(gameState === 'PLAYING' || gameState === 'PAUSED') && (
              <button
                type="button"
                onClick={() => setGameState((s) => (s === 'PLAYING' ? 'PAUSED' : 'PLAYING'))}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
              >
                {gameState === 'PAUSED' ? (
                  <>
                    <Play className="w-4 h-4 text-emerald-400" />
                    <span>Hervatten</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-4 h-4 text-amber-400" />
                    <span>Pauze</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
            >
              <X className="w-4 h-4 text-rose-400" />
              <span>Sluiten</span>
            </button>
          </div>
        </div>

        {/* HUD Metrics Bar (only during active/paused/gameover play) */}
        {gameState !== 'TITLE_MENU' && (
          <>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center font-mono tabular-nums">
              <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Omzet</span>
                <span className="text-sm sm:text-base font-bold text-emerald-400">€ {score}</span>
              </div>
              <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Record</span>
                <span className="text-sm sm:text-base font-bold text-amber-300">€ {highScore}</span>
              </div>
              <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Bezorgd</span>
                <span className="text-sm sm:text-base font-bold text-amber-400">
                  {burgersDelivered} · {targetDistanceM}m
                </span>
              </div>
              <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">
                  {wantedLevel === 0 ? 'Status' : isSpotted ? 'Gezien' : `Ontsnappen ${escapeProgress}%`}
                </span>
                {wantedLevel === 0 ? (
                  <span className="text-xs sm:text-sm font-bold text-emerald-400">Vrij (0★)</span>
                ) : (
                  <span className="text-sm font-bold text-rose-400">
                    {'★'.repeat(wantedLevel)}
                    <span className="text-slate-700">{'★'.repeat(5 - wantedLevel)}</span>
                  </span>
                )}
              </div>
              <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Combo / Snelheid</span>
                <span className="text-sm sm:text-base font-bold text-cyan-400">
                  {combo}x · {speedKmh} km/u
                </span>
              </div>
              <div className="p-2 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Wapen ({WEAPONS[activeWeapon].keyLabel})</span>
                <span className="text-sm sm:text-base font-bold text-yellow-400">
                  {activeWeapon === 'pistol'
                    ? '∞ Pistool'
                    : activeWeapon === 'shotgun'
                    ? `${shotgunAmmo} Shotg.`
                    : `${bazookaAmmo} Bazooka`}
                </span>
              </div>
            </div>

            {/* Gauges + Weapon Selector */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs">
              <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between">
                <span className="text-slate-400 font-semibold text-xs">Wagens</span>
                <div className="flex gap-1">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <Heart
                      key={idx}
                      className={`w-4 h-4 ${idx < lives ? 'text-rose-500 fill-rose-600' : 'text-slate-800'}`}
                    />
                  ))}
                </div>
              </div>

              <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 space-y-1">
                <div className="flex justify-between text-[11px] font-semibold tabular-nums">
                  <span className="text-slate-300 flex items-center gap-1">
                    <Shield className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Pantser</span>
                  </span>
                  <span className={health < 35 ? 'text-rose-400 font-mono' : 'text-emerald-400 font-mono'}>
                    HP {health}/{maxHealth}
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className={`h-full transition-all duration-150 ${health < 35 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                    style={{ width: `${Math.max(0, Math.min(100, (health / maxHealth) * 100))}%` }}
                  />
                </div>
              </div>

              <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 space-y-1">
                <div className="flex justify-between text-[11px] font-semibold tabular-nums">
                  <span className="text-slate-300 flex items-center gap-1">
                    <Zap className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Nitro</span>
                  </span>
                  <span className="text-cyan-400 font-mono">{nitro}%</span>
                </div>
                <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-all duration-150"
                    style={{ width: `${nitro}%` }}
                  />
                </div>
              </div>

              {/* Weapon Switcher */}
              <div className="p-1.5 bg-slate-950 rounded-xl border border-slate-800 grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    activeWeaponRef.current = 'pistol';
                    setActiveWeapon('pistol');
                  }}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition whitespace-nowrap ${
                    activeWeapon === 'pistol'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  1. Pistool
                </button>
                <button
                  type="button"
                  disabled={shotgunAmmo <= 0}
                  onClick={() => {
                    activeWeaponRef.current = 'shotgun';
                    setActiveWeapon('shotgun');
                  }}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition whitespace-nowrap disabled:opacity-40 ${
                    activeWeapon === 'shotgun'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  2. Shot ({shotgunAmmo})
                </button>
                <button
                  type="button"
                  disabled={bazookaAmmo <= 0}
                  onClick={() => {
                    activeWeaponRef.current = 'bazooka';
                    setActiveWeapon('bazooka');
                  }}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition whitespace-nowrap disabled:opacity-40 ${
                    activeWeapon === 'bazooka'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  3. RPG ({bazookaAmmo})
                </button>
              </div>
            </div>
          </>
        )}

        {/* Main Viewport: Title Garage / Secrets OR Game Canvas */}
        {gameState === 'TITLE_MENU' ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 sm:p-6 space-y-5">
            {/* Title Menu Navigation Tabs + Highscore */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="inline-flex flex-wrap gap-1.5 p-1 bg-slate-900 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => setTitleTab('garage')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                    titleTab === 'garage'
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  <Car className="w-3.5 h-3.5" />
                  <span>Garage &amp; Rit</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTitleTab('secrets')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                    titleTab === 'secrets'
                      ? 'bg-purple-400 text-slate-950'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Geheime Codes ({unlockedSecrets.length}/{SECRET_VEHICLES.length})</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-xs">
                <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-amber-500/40 text-amber-300 font-bold">
                  Record: € {highScore}
                </div>
              </div>
            </div>

            {titleTab === 'garage' && (
              <>
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <h3 className="text-xl sm:text-2xl font-extrabold text-white">Kies je bezorgwagen &amp; stad</h3>
                    <p className="text-xs sm:text-sm text-slate-400 mt-1">
                      Breek zichtlijnen om politie af te schudden, bezorg warm en ontgrendel geheime voertuigen met codes.
                    </p>
                  </div>

                  {/* Environment selectors */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex p-1 bg-slate-900 rounded-xl border border-slate-800 text-xs">
                      <button
                        type="button"
                        onClick={() => setTimeOfDay('day')}
                        className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition ${
                          timeOfDay === 'day' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Sun className="w-3.5 h-3.5" />
                        <span>Daglicht</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTimeOfDay('night')}
                        className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition ${
                          timeOfDay === 'night' ? 'bg-indigo-500 text-white' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <Moon className="w-3.5 h-3.5" />
                        <span>Nachtstad</span>
                      </button>
                    </div>

                    <div className="inline-flex p-1 bg-slate-900 rounded-xl border border-slate-800 text-xs">
                      <button
                        type="button"
                        onClick={() => setWeather('clear')}
                        className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                          weather === 'clear' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        Droog
                      </button>
                      <button
                        type="button"
                        onClick={() => setWeather('rain')}
                        className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition ${
                          weather === 'rain' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <CloudRain className="w-3.5 h-3.5" />
                        <span>Regenbui</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Vehicle Cards (Standard + Unlocked Secret Vehicles) */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[...VEHICLES, ...SECRET_VEHICLES.filter((sv) => unlockedSecrets.includes(sv.id))].map((v) => {
                    const selected = selectedVehicleId === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSelectedVehicleId(v.id)}
                        className={`text-left p-4 rounded-2xl border transition flex flex-col justify-between gap-3 ${
                          selected
                            ? 'bg-slate-900 border-amber-400 ring-2 ring-amber-400/25'
                            : 'bg-slate-900/50 border-slate-800 hover:border-slate-600'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-sm text-white flex items-center gap-1.5">
                              {v.isSecret && <Sparkles className="w-3.5 h-3.5 text-purple-400 shrink-0" />}
                              <span>{v.name}</span>
                            </span>
                            <span
                              className="w-7 h-7 rounded-lg text-[11px] font-black text-white flex items-center justify-center border border-white/20 shrink-0"
                              style={{ backgroundColor: v.bodyColor }}
                            >
                              {v.badgeText}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{v.subtitle}</p>
                        </div>

                        <div className="space-y-1.5 text-[11px] font-mono tabular-nums pt-2 border-t border-slate-800">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400">Snelheid</span>
                            <span className="text-cyan-300">{'■'.repeat(v.speedRating)}{'□'.repeat(5 - v.speedRating)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400">Pantser ({v.maxHealth} HP)</span>
                            <span className="text-emerald-300">{'■'.repeat(v.armorRating)}{'□'.repeat(5 - v.armorRating)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400">Bochten</span>
                            <span className="text-amber-300">{'■'.repeat(v.handlingRating)}{'□'.repeat(5 - v.handlingRating)}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
                  <div className="text-xs text-slate-400">
                    Tip: Voer een geheime code in bij <button type="button" onClick={() => setTitleTab('secrets')} className="text-purple-300 underline font-semibold">Geheime Codes</button> om speciale voertuigen vrij te spelen.
                  </div>
                  <button
                    type="button"
                    onClick={() => startNewRun(selectedVehicleId)}
                    className="w-full sm:w-auto px-6 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg transition whitespace-nowrap shrink-0"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Start Rit</span>
                  </button>
                </div>
              </>
            )}

            {titleTab === 'secrets' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-xl font-extrabold text-white flex items-center gap-2">
                    <KeyRound className="w-5 h-5 text-purple-400" />
                    <span>Geheime Voertuigen &amp; Codes</span>
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-400 mt-1">
                    Voer een geheime code in om exclusieve geheime voertuigen blijvend vrij te spelen in je garage.
                  </p>
                </div>

                <form onSubmit={handleRedeemSecretCode} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={secretCodeInput}
                    onChange={(e) => setSecretCodeInput(e.target.value)}
                    placeholder="Voer geheime code in..."
                    className="flex-1 px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-sm uppercase tracking-wider focus:outline-none focus:border-purple-400"
                  />
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-purple-500 hover:bg-purple-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 transition shrink-0"
                  >
                    <Unlock className="w-4 h-4" />
                    <span>Code Activeren</span>
                  </button>
                </form>

                {secretFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold ${
                      secretFeedback.ok
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                    }`}
                  >
                    {secretFeedback.text}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {SECRET_VEHICLES.map((sv) => {
                    const isUnlocked = unlockedSecrets.includes(sv.id);
                    return (
                      <div
                        key={sv.id}
                        className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                          isUnlocked
                            ? 'bg-slate-900 border-purple-400/50'
                            : 'bg-slate-900/40 border-slate-800'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm text-white flex items-center gap-1.5">
                              {isUnlocked ? (
                                <Unlock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              )}
                              <span>{isUnlocked ? sv.name : 'Geheim Voertuig'}</span>
                            </div>
                            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                              {isUnlocked
                                ? sv.subtitle
                                : 'Vergrendeld. Ontgrendel dit geheime voertuig met de juiste geheime code hierboven.'}
                            </p>
                          </div>
                        </div>

                        {isUnlocked ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedVehicleId(sv.id);
                              setTitleTab('garage');
                            }}
                            className="w-full py-2 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 text-purple-200 font-bold text-xs transition"
                          >
                            Selecteren in Garage
                          </button>
                        ) : (
                          <div className="text-[11px] font-mono text-slate-500 border-t border-slate-800 pt-2">
                            Status: Vergrendeld (Code vereist)
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="relative rounded-2xl overflow-hidden border border-slate-800 bg-slate-950 flex justify-center shadow-inner">
            <canvas
              ref={canvasRef}
              width={860}
              height={500}
              className="w-full max-w-[860px] h-auto object-contain block cursor-crosshair select-none"
            />

            {/* Pause Overlay */}
            {gameState === 'PAUSED' && (
              <div className="absolute inset-0 bg-slate-950/88 backdrop-blur-sm flex flex-col items-center justify-center p-4 sm:p-6 text-center space-y-4 overflow-y-auto">
                <h3 className="text-2xl font-black text-white tracking-tight">Spel gepauzeerd</h3>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTimeOfDay((t) => (t === 'day' ? 'night' : 'day'))}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5"
                  >
                    {timeOfDay === 'day' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                    <span>Wissel naar {timeOfDay === 'day' ? 'Nacht' : 'Dag'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeather((w) => (w === 'clear' ? 'rain' : 'clear'))}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5"
                  >
                    <CloudRain className="w-3.5 h-3.5" />
                    <span>{weather === 'clear' ? 'Regen aan' : 'Regen uit'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setGameState('PLAYING')}
                    className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-1.5"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Hervatten</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => startNewRun(selectedVehicleId)}
                    className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Opnieuw beginnen</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGameState('TITLE_MENU')}
                    className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5"
                  >
                    <Wrench className="w-4 h-4" />
                    <span>Naar Garage &amp; Codes</span>
                  </button>
                </div>
              </div>
            )}

            {/* Game Over Screen */}
            {gameState === 'GAME_OVER' && (
              <div className="absolute inset-0 bg-slate-950/92 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-4 overflow-y-auto">
                <h3 className="text-3xl font-black text-rose-500 uppercase tracking-tight">
                  Wasted / Busted
                </h3>
                <p className="text-xs sm:text-sm text-slate-300 max-w-md leading-relaxed">
                  Al je bezorgwagens zijn total-loss! Je hebt <strong>{burgersDelivered} bestellingen</strong> bezorgd met een totale arcade-omzet van:
                </p>
                <div className="px-6 py-2.5 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 text-2xl font-black font-mono tabular-nums">
                  € {score},00
                </div>

                {score > 0 && (
                  <div className="p-4 rounded-2xl bg-slate-900 border border-emerald-500/40 text-emerald-200 max-w-sm w-full space-y-2 text-xs">
                    <div className="font-bold flex items-center justify-center gap-1.5 text-emerald-400 text-sm">
                      <Wallet className="w-4 h-4 text-emerald-400" />
                      <span>Verdiend WerkPay Saldo: € {estimatedWerkPayReward.toFixed(2)}</span>
                    </div>

                    {currentBankAccount ? (
                      !hasClaimedReward ? (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await claimGtaReward(score);
                            setHasClaimedReward(res.success);
                            setClaimStatus(res.message);
                            showToast(res.message, res.success ? 'success' : 'error');
                          }}
                          className="w-full py-2.5 px-4 rounded-xl font-black bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition flex items-center justify-center gap-2 text-xs"
                        >
                          <CreditCard className="w-4 h-4" />
                          <span>Uitkeren op WerkPay ({currentBankAccount.account_holder})</span>
                        </button>
                      ) : (
                        <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300 font-bold text-center border border-emerald-500/30 text-[11px] flex items-center justify-center gap-1">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          <span>{claimStatus || 'Winst overgemaakt op je WerkPay rekening!'}</span>
                        </div>
                      )
                    ) : (
                      <p className="text-[11px] text-amber-300">
                        Tip: Log in bij WerkPay om je verdiende € {estimatedWerkPayReward.toFixed(2)} direct op je rekening te storten.
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => startNewRun(selectedVehicleId)}
                    className="px-6 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-2 transition"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Opnieuw spelen</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGameState('TITLE_MENU')}
                    className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs flex items-center gap-2 transition"
                  >
                    <Wrench className="w-4 h-4" />
                    <span>Andere wagen kiezen</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Optional On-Screen Touch Pad */}
        {showTouchControls && gameState === 'PLAYING' && (
          <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-950 border border-slate-800 select-none">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onPointerDown={() => setVirtualKey('KeyA', true)}
                onPointerUp={() => setVirtualKey('KeyA', false)}
                onPointerLeave={() => setVirtualKey('KeyA', false)}
                className="w-12 h-12 rounded-xl bg-slate-800 active:bg-amber-400 active:text-slate-950 text-white flex items-center justify-center border border-slate-700"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onPointerDown={() => setVirtualKey('KeyW', true)}
                  onPointerUp={() => setVirtualKey('KeyW', false)}
                  onPointerLeave={() => setVirtualKey('KeyW', false)}
                  className="w-12 h-10 rounded-xl bg-emerald-600/80 active:bg-emerald-400 text-white flex items-center justify-center"
                >
                  <ArrowUp className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onPointerDown={() => setVirtualKey('KeyS', true)}
                  onPointerUp={() => setVirtualKey('KeyS', false)}
                  onPointerLeave={() => setVirtualKey('KeyS', false)}
                  className="w-12 h-10 rounded-xl bg-rose-600/80 active:bg-rose-400 text-white flex items-center justify-center"
                >
                  <ArrowDown className="w-5 h-5" />
                </button>
              </div>
              <button
                type="button"
                onPointerDown={() => setVirtualKey('KeyD', true)}
                onPointerUp={() => setVirtualKey('KeyD', false)}
                onPointerLeave={() => setVirtualKey('KeyD', false)}
                className="w-12 h-12 rounded-xl bg-slate-800 active:bg-amber-400 active:text-slate-950 text-white flex items-center justify-center border border-slate-700"
              >
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onPointerDown={() => setVirtualKey('Nitro', true)}
                onPointerUp={() => setVirtualKey('Nitro', false)}
                onPointerLeave={() => setVirtualKey('Nitro', false)}
                className="px-4 h-12 rounded-xl bg-cyan-600 active:bg-cyan-400 text-slate-950 font-black text-xs flex items-center gap-1"
              >
                <Flame className="w-4 h-4" />
                <span>NITRO</span>
              </button>
              <button
                type="button"
                onPointerDown={() => setVirtualKey('Fire', true)}
                onPointerUp={() => setVirtualKey('Fire', false)}
                onPointerLeave={() => setVirtualKey('Fire', false)}
                className="px-4 h-12 rounded-xl bg-amber-500 active:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-1"
              >
                <Crosshair className="w-4 h-4" />
                <span>SCHIET</span>
              </button>
            </div>
          </div>
        )}

        {/* Footer Info Bar */}
        <div className="px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs flex flex-col sm:flex-row items-center justify-between gap-2">
          <span className="font-semibold text-amber-300 truncate">{statusMsg}</span>
          <span className="text-slate-400 text-[11px] shrink-0">
            C = Camera · P = Pauze · 1/2/3 = Wapen · H = Claxon · ESC = Sluiten
          </span>
        </div>
      </div>
    </div>
  );
};
