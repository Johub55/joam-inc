import express from "express";
import crypto from "crypto";
import fs from "fs";
import net from "net";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";

const DATA_DIR = path.resolve(process.cwd(), ".werkpay-server");
const OTA_DIR = path.resolve(DATA_DIR, "ota");
const AUTH_FILE = path.resolve(DATA_DIR, "auth.json");
const TERMINALS_FILE = path.resolve(DATA_DIR, "terminals.json");
const OTA_INDEX_FILE = path.resolve(DATA_DIR, "ota_releases.json");

const EPHEMERAL_SIGNING_KEY = crypto.randomBytes(32).toString("hex");
function getSigningKey(): string {
  const configured = (process.env.WERKPAY_SESSION_SECRET || "").trim();
  return configured || EPHEMERAL_SIGNING_KEY;
}

function ensureDataDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(OTA_DIR, { recursive: true });
  fs.mkdirSync(path.resolve(OTA_DIR, "v1_picow"), { recursive: true });
  fs.mkdirSync(path.resolve(OTA_DIR, "v2_esp32_cyd"), { recursive: true });
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown) {
  ensureDataDirs();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

function scryptHash(secret: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(secret, salt, 32).toString("hex");
  return { hash: derived, salt };
}

function timingSafeHexEqual(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, "hex");
    const bb = Buffer.from(b, "hex");
    if (ba.length === 0 || ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

function timingSafeStrEqual(a: string, b: string): boolean {
  const ba = Buffer.from(String(a), "utf-8");
  const bb = Buffer.from(String(b), "utf-8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function sha256Hex(val: Buffer | string): string {
  return crypto.createHash("sha256").update(val).digest("hex");
}

interface SessionPayload {
  sub: string;
  role: "admin" | "staff";
  iat: number;
  exp: number;
}

function signSessionToken(sub: string, role: "admin" | "staff"): string {
  const now = Date.now();
  const payload: SessionPayload = {
    sub,
    role,
    iat: now,
    exp: now + 12 * 60 * 60 * 1000,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningKey())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSigningKey())
    .update(body)
    .digest("base64url");
  if (!timingSafeStrEqual(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf-8")) as SessionPayload;
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function extractBearer(req: express.Request): string {
  const auth = String(req.headers.authorization || "");
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

interface AuthStore {
  claimed: boolean;
  adminUsername?: string;
  passwordHash?: string;
  passwordSalt?: string;
  pinHash?: string;
  pinSalt?: string;
  claimedAt?: string;
}

interface TerminalRecord {
  terminalId: string;
  hwType: "v1_picow" | "v2_esp32_cyd";
  tokenHash: string;
  pairedAt: string;
  revoked?: boolean;
  telemetry: {
    lastSeen?: string;
    fw?: string;
    ip?: string;
    nfcReady?: boolean;
    otaStatus?: string;
  };
  state: Record<string, any>;
  pendingEvents: Array<Record<string, any>>;
}

interface OtaReleaseRecord {
  hwType: "v1_picow" | "v2_esp32_cyd";
  version: string;
  changelog: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  publishedAt: string;
}

function sanitizeSafeId(raw: unknown, maxLen = 48): string {
  const clean = String(raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "");
  return clean.slice(0, maxLen);
}

function sanitizeHwType(raw: unknown): "v1_picow" | "v2_esp32_cyd" | null {
  if (raw === "v1_picow" || raw === "v2_esp32_cyd") return raw;
  return null;
}

function resolveInsideDir(baseDir: string, ...segments: string[]): string | null {
  const resolved = path.resolve(baseDir, ...segments);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function isBlockedPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h === "127.0.0.1" ||
    h === "::1" ||
    h === "0.0.0.0" ||
    h === "169.254.169.254" ||
    h.endsWith(".local") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  const parts = h.split(".").map(Number);
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
  }
  return false;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function extractAndSanitizeSvg(rawText: string): string | null {
  if (!rawText) return null;
  const cleaned = rawText
    .replace(/```(?:svg|xml|html)?/gi, "")
    .replace(/```/g, "")
    .trim();
  const match = cleaned.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;

  let svg = match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/<image\b[^>]*>/gi, "");

  if (!/\bxmlns\s*=/i.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\bviewBox\s*=/i.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg viewBox="0 0 400 300"');
  }
  return svg;
}

async function startServer() {
  ensureDataDirs();

  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "6mb" }));

  // =========================================================================
  // API Health & Public Firebase Runtime Config (for standalone HTML without hardcoded keys)
  // =========================================================================
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  const readFirebaseRuntimeConfig = (): Record<string, string> | null => {
    try {
      const envJson = (process.env.FIREBASE_WEB_CONFIG_JSON || "").trim();
      if (envJson) {
        const cfg = JSON.parse(envJson);
        return cfg && typeof cfg === "object" ? cfg : null;
      }
      const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
      if (fs.existsSync(cfgPath)) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
        return cfg && typeof cfg === "object" ? cfg : null;
      }
    } catch {}
    return null;
  };

  app.get("/api/public-config", (_req, res) => {
    const cfg = readFirebaseRuntimeConfig();
    if (cfg) {
      return res.json({
        apiKey: cfg.apiKey,
        authDomain: cfg.authDomain,
        projectId: cfg.projectId,
        storageBucket: cfg.storageBucket,
        messagingSenderId: cfg.messagingSenderId,
        appId: cfg.appId,
        firestoreDatabaseId: cfg.firestoreDatabaseId,
      });
    }
    return res.status(404).json({ error: "Geen runtime Firebase configuratie gevonden." });
  });

  // =========================================================================
  // Server Auth & First-Run Admin Claim (Never stores plaintext passwords)
  // =========================================================================
  const getAuthStore = (): AuthStore => readJsonFile<AuthStore>(AUTH_FILE, { claimed: false });
  const getEnvAdminPasscode = () => (process.env.WERKPAY_ADMIN_PASSCODE || "").trim();

  const decodeFsValue = (val: any): any => {
    if (!val || typeof val !== "object") return undefined;
    if ("stringValue" in val) return String(val.stringValue);
    if ("booleanValue" in val) return Boolean(val.booleanValue);
    if ("integerValue" in val) return Number(val.integerValue);
    if ("doubleValue" in val) return Number(val.doubleValue);
    if ("nullValue" in val) return null;
    if ("arrayValue" in val) {
      const arr = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
      return arr.map(decodeFsValue);
    }
    if ("mapValue" in val) {
      const fields = val.mapValue?.fields || {};
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(fields)) {
        out[k] = decodeFsValue(v);
      }
      return out;
    }
    return undefined;
  };

  const decodeFsDocument = (doc: any): Record<string, any> => {
    const fields = doc?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFsValue(v);
    }
    return out;
  };

  const verifyPbkdf2Sha256Hex = (plain: string, hashHex?: string, saltHex?: string): boolean => {
    if (!plain || !hashHex || !saltHex) return false;
    const cleanSalt = String(saltHex).replace(/[^0-9a-f]/gi, "");
    const cleanHash = String(hashHex).trim().toLowerCase();
    if (!cleanSalt || !cleanHash) return false;
    try {
      const derived = crypto
        .pbkdf2Sync(Buffer.from(plain, "utf-8"), Buffer.from(cleanSalt, "hex"), 100_000, 32, "sha256")
        .toString("hex");
      if (timingSafeHexEqual(derived, cleanHash)) return true;
      const trimmed = plain.trim();
      if (trimmed && trimmed !== plain) {
        const derivedTrim = crypto
          .pbkdf2Sync(Buffer.from(trimmed, "utf-8"), Buffer.from(cleanSalt, "hex"), 100_000, 32, "sha256")
          .toString("hex");
        if (timingSafeHexEqual(derivedTrim, cleanHash)) return true;
      }
    } catch {}
    return false;
  };

  const verifyFirebaseAdminIdToken = async (idToken: string): Promise<{ email: string; uid: string } | null> => {
    const cleanToken = String(idToken || "").trim();
    if (!cleanToken) return null;
    const cfg = readFirebaseRuntimeConfig();
    const apiKey = String(cfg?.apiKey || "").trim();
    if (!apiKey) return null;
    try {
      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken: cleanToken }),
        }
      );
      if (!resp.ok) return null;
      const data = (await resp.json().catch(() => null)) as any;
      const user = Array.isArray(data?.users) ? data.users[0] : null;
      const email = String(user?.email || "").trim().toLowerCase();
      if (user?.emailVerified === true && email === "joas@thorig.eu") {
        return { email, uid: String(user.localId || "joas") };
      }
    } catch {}
    return null;
  };

  const sanitizeFsDocId = (raw: string): string => {
    const cleaned = String(raw || "")
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, "_");
    return (cleaned || "doc").slice(0, 120);
  };

  const verifyFirestorePosOrBankAdmin = async (
    username: string,
    secret: string,
    posUserId?: string | number
  ): Promise<{ username: string } | null> => {
    const cleanU = String(username || "").trim().replace(/^@+/, "").toLowerCase();
    const cleanSecret = String(secret || "");
    if (!cleanU || !cleanSecret) return null;
    const cfg = readFirebaseRuntimeConfig();
    const projectId = String(cfg?.projectId || "").trim();
    const dbId = String(cfg?.firestoreDatabaseId || "(default)").trim();
    const apiKey = String(cfg?.apiKey || "").trim();
    if (!projectId) return null;

    const keyQuery = apiKey ? `?key=${encodeURIComponent(apiKey)}` : "";
    const baseDocs = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents`;

    const fetchDoc = async (col: "pos_users" | "bank_accounts", docId: string): Promise<Record<string, any> | null> => {
      try {
        const url = `${baseDocs}/${col}/${encodeURIComponent(docId)}${keyQuery}`;
        const resp = await fetch(url);
        if (!resp.ok) return null;
        const data = (await resp.json().catch(() => null)) as any;
        return data?.fields ? decodeFsDocument(data) : null;
      } catch {
        return null;
      }
    };

    const fetchCollection = async (col: "pos_users" | "bank_accounts"): Promise<Record<string, any>[]> => {
      try {
        const sep = keyQuery ? "&" : "?";
        const url = `${baseDocs}/${col}${keyQuery}${sep}pageSize=200`;
        const resp = await fetch(url);
        if (!resp.ok) return [];
        const data = (await resp.json().catch(() => null)) as any;
        const docs = Array.isArray(data?.documents) ? data.documents : [];
        return docs.map(decodeFsDocument);
      } catch {
        return [];
      }
    };

    const isEligibleAdmin = (rec: Record<string, any>): boolean => {
      if (rec.is_banned || rec.is_suspended) return false;
      const recUser = String(rec.username || "").trim().replace(/^@+/, "").toLowerCase();
      if (recUser !== cleanU) return false;
      const perms = Array.isArray(rec.perms) ? rec.perms.map((p) => String(p).toLowerCase()) : [];
      return Boolean(rec.is_admin || recUser === "joas" || perms.includes("manager"));
    };

    const matchesRecordSecret = (rec: Record<string, any>): boolean => {
      if (verifyPbkdf2Sha256Hex(cleanSecret, rec.password_hash, rec.password_salt)) return true;
      if (verifyPbkdf2Sha256Hex(cleanSecret, rec.pin_hash, rec.pin_salt)) return true;
      if (!rec.password_hash && typeof rec.password === "string" && rec.password && timingSafeStrEqual(cleanSecret.trim(), rec.password.trim())) {
        return true;
      }
      if (!rec.pin_hash && typeof rec.pin_code === "string" && rec.pin_code && timingSafeStrEqual(cleanSecret.trim(), rec.pin_code.trim())) {
        return true;
      }
      return false;
    };

    // 1. Direct doc lookup (works even when collection list is restricted in Firestore rules)
    const directCandidates: Array<Promise<Record<string, any> | null>> = [
      fetchDoc("bank_accounts", `acc_${sanitizeFsDocId(cleanU)}`),
    ];
    if (posUserId !== undefined && posUserId !== null && String(posUserId).trim()) {
      directCandidates.push(fetchDoc("pos_users", `usr_${sanitizeFsDocId(String(posUserId))}`));
    }
    const directDocs = await Promise.all(directCandidates);
    for (const rec of directDocs) {
      if (rec && isEligibleAdmin(rec) && matchesRecordSecret(rec)) {
        return { username: cleanU };
      }
    }

    // 2. Fallback collection scan if allowed by rules
    const [posRows, bankRows] = await Promise.all([
      fetchCollection("pos_users"),
      fetchCollection("bank_accounts"),
    ]);

    const matchedPos = posRows.find((r) => isEligibleAdmin(r) && matchesRecordSecret(r));
    if (matchedPos) return { username: cleanU };

    const matchedBank = bankRows.find((r) => isEligibleAdmin(r) && matchesRecordSecret(r));
    if (matchedBank) return { username: cleanU };

    return null;
  };

  const requireAdminSession = (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    const token = extractBearer(req);
    const verified = verifySessionToken(token);
    if (!verified || verified.role !== "admin") {
      return res.status(401).json({ ok: false, error: "Beheerder-sessie vereist." });
    }
    (req as any).sessionUser = verified;
    next();
  };

  app.get("/api/auth/bootstrap-status", (_req, res) => {
    const store = getAuthStore();
    const envSet = getEnvAdminPasscode().length > 0;
    res.json({
      claimed: Boolean(store.claimed || envSet),
      envOverride: envSet,
      adminUsername: store.adminUsername || null,
    });
  });

  app.post("/api/auth/bootstrap-admin", (req, res) => {
    const envPass = getEnvAdminPasscode();
    const existing = getAuthStore();
    if (envPass || existing.claimed) {
      return res.status(409).json({
        ok: false,
        error: "Beheerdersaccount is al geclaimd. Log in met je bestaande gegevens.",
      });
    }
    const username = sanitizeSafeId(req.body?.username || "admin", 48).toLowerCase() || "admin";
    const password = String(req.body?.password || "").trim();
    const pin = String(req.body?.pin || "").trim();
    if (password.length < 6) {
      return res.status(400).json({ ok: false, error: "Kies een wachtwoord van minimaal 6 tekens." });
    }
    if (pin && (pin.length < 4 || pin.length > 8)) {
      return res.status(400).json({ ok: false, error: "Pincode moet tussen 4 en 8 cijfers zijn." });
    }

    const pwHashed = scryptHash(password);
    const pinHashed = pin ? scryptHash(pin) : null;
    const nextStore: AuthStore = {
      claimed: true,
      adminUsername: username,
      passwordHash: pwHashed.hash,
      passwordSalt: pwHashed.salt,
      pinHash: pinHashed?.hash,
      pinSalt: pinHashed?.salt,
      claimedAt: new Date().toISOString(),
    };
    writeJsonFile(AUTH_FILE, nextStore);
    const token = signSessionToken(username, "admin");
    return res.json({ ok: true, username, token });
  });

  app.post("/api/auth/session", async (req, res) => {
    const store = getAuthStore();
    const envPass = getEnvAdminPasscode();
    const username = String(req.body?.username || "").trim().replace(/^@+/, "").toLowerCase();
    const secret = String(req.body?.secret ?? req.body?.password ?? req.body?.passcode ?? "");
    const firebaseIdToken = String(req.body?.firebaseIdToken || "").trim();

    if (firebaseIdToken) {
      const fbAdmin = await verifyFirebaseAdminIdToken(firebaseIdToken);
      if (fbAdmin) {
        const token = signSessionToken(username || fbAdmin.email, "admin");
        return res.json({ ok: true, token, role: "admin" });
      }
    }

    if (!secret) {
      return res.status(400).json({ ok: false, error: "Wachtwoord of pincode ontbreekt." });
    }

    // 1. Environment override
    if (envPass && timingSafeStrEqual(secret, envPass)) {
      const token = signSessionToken(username || store.adminUsername || "admin", "admin");
      return res.json({ ok: true, token, role: "admin" });
    }

    // 2. Claimed server admin credential check
    if (store.claimed) {
      const passOk =
        Boolean(store.passwordHash && store.passwordSalt) &&
        timingSafeHexEqual(
          scryptHash(secret, store.passwordSalt).hash,
          store.passwordHash!
        );
      const pinOk =
        Boolean(store.pinHash && store.pinSalt) &&
        timingSafeHexEqual(scryptHash(secret, store.pinSalt).hash, store.pinHash!);
      if (passOk || pinOk) {
        const token = signSessionToken(username || store.adminUsername || "admin", "admin");
        return res.json({ ok: true, token, role: "admin" });
      }
    }

    // 3. Firestore POS / WerkPay admin credential verification (PBKDF2-SHA256)
    if (username) {
      const verifiedAccount = await verifyFirestorePosOrBankAdmin(username, secret);
      if (verifiedAccount) {
        const token = signSessionToken(verifiedAccount.username, "admin");
        return res.json({ ok: true, token, role: "admin" });
      }
    }

    return res.status(401).json({ ok: false, error: "Ongeldige server-inloggegevens." });
  });

  app.post("/api/auth/staff-bridge", async (req, res) => {
    const store = getAuthStore();
    const envPass = getEnvAdminPasscode();
    const username = sanitizeSafeId(req.body?.username || "", 48).toLowerCase();
    const isAdmin = Boolean(req.body?.isAdmin || req.body?.role === "admin");
    const firebaseIdToken = String(req.body?.firebaseIdToken || "").trim();
    const providedSecret = String(req.body?.secret ?? req.body?.passcode ?? "");

    // 1. Verified Firebase Google Admin (joas@thorig.eu) always earns an admin session
    if (firebaseIdToken) {
      const fbAdmin = await verifyFirebaseAdminIdToken(firebaseIdToken);
      if (fbAdmin) {
        const token = signSessionToken(username || fbAdmin.email, "admin");
        return res.json({ ok: true, token, role: "admin" });
      }
    }

    if (!username) {
      return res.status(400).json({ ok: false, error: "Gebruikersnaam vereist." });
    }

    // 2. If server admin passcode is explicitly configured via env, verify secret or Firestore admin credentials
    if (envPass) {
      if (providedSecret && timingSafeStrEqual(providedSecret, envPass)) {
        const token = signSessionToken(username, isAdmin ? "admin" : "staff");
        return res.json({ ok: true, token, role: isAdmin ? "admin" : "staff" });
      }
      if (providedSecret && isAdmin) {
        const verifiedAccount = await verifyFirestorePosOrBankAdmin(username, providedSecret);
        if (verifiedAccount) {
          const token = signSessionToken(verifiedAccount.username, "admin");
          return res.json({ ok: true, token, role: "admin" });
        }
      }
      return res.status(401).json({
        ok: false,
        requiresAuth: true,
        error: "Beheerder-verificatie vereist (voer je Joas wachtwoord/pincode of Google-login in).",
      });
    }

    // 3. No env passcode: allow same-origin POS UI bridge
    if (store.claimed && store.adminUsername === username && store.passwordHash) {
      // Allow claimed admin when already unlocked in same-origin POS UI
    }
    const token = signSessionToken(username, isAdmin ? "admin" : "staff");
    return res.json({ ok: true, token, role: isAdmin ? "admin" : "staff" });
  });

  // =========================================================================
  // Hardware Terminal Device Token Pairing, Relay & Database-Driven Config
  // =========================================================================
  const loadTerminals = (): Record<string, TerminalRecord> =>
    readJsonFile<Record<string, TerminalRecord>>(TERMINALS_FILE, {});
  const saveTerminals = (map: Record<string, TerminalRecord>) =>
    writeJsonFile(TERMINALS_FILE, map);

  const authenticateHardwareTerminal = (req: express.Request): TerminalRecord | null => {
    let tid = sanitizeSafeId(req.headers["x-terminal-id"] || req.query.terminalId, 48);
    let token =
      String(req.headers["x-terminal-token"] || "").trim() || extractBearer(req);

    const authHeader = String(req.headers.authorization || "").trim();
    if ((!tid || !token) && authHeader.startsWith("Basic ")) {
      try {
        const decoded = Buffer.from(authHeader.slice(6).trim(), "base64").toString("utf-8");
        const colon = decoded.indexOf(":");
        if (colon > 0) {
          if (!tid) tid = sanitizeSafeId(decoded.slice(0, colon), 48);
          if (!token) token = decoded.slice(colon + 1).trim();
        }
      } catch {}
    }

    if (!tid || !token) return null;
    const all = loadTerminals();
    const rec = all[tid];
    if (!rec || rec.revoked) return null;
    const incomingHash = sha256Hex(token);
    if (!timingSafeHexEqual(incomingHash, rec.tokenHash)) return null;
    return rec;
  };

  app.get("/api/terminal/list", requireAdminSession, (_req, res) => {
    const all = loadTerminals();
    const list = Object.values(all).map((t) => ({
      terminalId: t.terminalId,
      hwType: t.hwType,
      pairedAt: t.pairedAt,
      revoked: Boolean(t.revoked),
      telemetry: t.telemetry,
      status: t.state?.status || "IDLE",
    }));
    res.json({ ok: true, terminals: list });
  });

  app.post("/api/terminal/pair", requireAdminSession, (req, res) => {
    const tid = sanitizeSafeId(req.body?.terminalId, 48);
    const hwType = sanitizeHwType(req.body?.hwType) || "v1_picow";
    if (!tid) {
      return res.status(400).json({ ok: false, error: "Ongeldig Terminal-ID." });
    }
    const rawToken = `wptok_${crypto.randomBytes(24).toString("hex")}`;
    const tokenHash = sha256Hex(rawToken);
    const all = loadTerminals();
    const existing = all[tid];
    all[tid] = {
      terminalId: tid,
      hwType,
      tokenHash,
      pairedAt: new Date().toISOString(),
      revoked: false,
      telemetry: existing?.telemetry || {},
      state: existing?.state || { status: "IDLE", updatedAt: new Date().toISOString() },
      pendingEvents: [],
    };
    saveTerminals(all);
    return res.json({
      ok: true,
      terminalId: tid,
      hwType,
      deviceToken: rawToken,
      pairedAt: all[tid].pairedAt,
    });
  });

  app.post("/api/terminal/revoke", requireAdminSession, (req, res) => {
    const tid = sanitizeSafeId(req.body?.terminalId, 48);
    if (!tid) return res.status(400).json({ ok: false, error: "Ongeldig Terminal-ID." });
    const all = loadTerminals();
    if (!all[tid]) return res.status(404).json({ ok: false, error: "Terminal niet gevonden." });
    all[tid].revoked = true;
    saveTerminals(all);
    return res.json({ ok: true, terminalId: tid, revoked: true });
  });

  app.post("/api/terminal/sync", requireAdminSession, (req, res) => {
    const tid = sanitizeSafeId(req.body?.terminalId, 48);
    if (!tid) return res.status(400).json({ ok: false, error: "Ongeldig Terminal-ID." });
    const incomingState = req.body?.state && typeof req.body.state === "object" ? req.body.state : {};
    const all = loadTerminals();
    if (!all[tid]) {
      // Allow pre-staging config state before device connects
      all[tid] = {
        terminalId: tid,
        hwType: sanitizeHwType(incomingState.hwType) || "v1_picow",
        tokenHash: "",
        pairedAt: "",
        revoked: false,
        telemetry: {},
        state: { status: "IDLE", updatedAt: new Date().toISOString() },
        pendingEvents: [],
      };
    }
    // Never store plaintext enteredPin longer than needed on relay
    const safeState = { ...incomingState };
    if (safeState.status !== "SUBMITTED") {
      delete safeState.enteredPin;
    }
    all[tid].state = {
      ...all[tid].state,
      ...safeState,
      updatedAt: new Date().toISOString(),
    };
    const drainEvents = Boolean(req.body?.drainEvents);
    const events = drainEvents ? [...all[tid].pendingEvents] : [];
    if (drainEvents) {
      all[tid].pendingEvents = [];
    }
    saveTerminals(all);
    return res.json({
      ok: true,
      terminalId: tid,
      telemetry: all[tid].telemetry,
      events,
    });
  });

  // Endpoint called by v1 (Pico W) & v2 (ESP32-2432S024) firmware
  app.get("/api/terminal/poll", (req, res) => {
    const rec = authenticateHardwareTerminal(req);
    if (!rec) {
      return res.status(401).json({ ok: false, error: "Ongeldig of ingetrokken terminal-token." });
    }
    const all = loadTerminals();
    const hwParam = sanitizeHwType(req.query.hw) || rec.hwType;
    const fw = String(req.query.fw || "").slice(0, 32);
    const ip = String(req.query.ip || req.ip || "").slice(0, 64);
    const nfcReady = req.query.nfc === "1" || req.query.nfc === "true";

    const prevRec = all[rec.terminalId];
    const prevTel = prevRec.telemetry || {};
    const nowMs = Date.now();
    const lastSeenMs = prevTel.lastSeen ? Date.parse(prevTel.lastSeen) : 0;
    const telemetryChanged =
      prevRec.hwType !== hwParam ||
      Boolean(fw && prevTel.fw !== fw) ||
      Boolean(ip && prevTel.ip !== ip) ||
      prevTel.nfcReady !== nfcReady;

    prevRec.hwType = hwParam;
    prevRec.telemetry = {
      ...prevTel,
      lastSeen: new Date(nowMs).toISOString(),
      ...(fw ? { fw } : {}),
      ...(ip ? { ip } : {}),
      nfcReady,
    };
    if (telemetryChanged || !Number.isFinite(lastSeenMs) || nowMs - lastSeenMs >= 30_000) {
      saveTerminals(all);
    }

    const releases = readJsonFile<OtaReleaseRecord[]>(OTA_INDEX_FILE, []);
    const latestOta = releases.find((r) => r.hwType === hwParam) || null;
    const state = all[rec.terminalId].state || { status: "IDLE" };

    return res.json({
      ok: true,
      terminalId: rec.terminalId,
      state: {
        status: state.status || "IDLE",
        username: state.username || "",
        amount: Number(state.amount || 0),
        orderNo: Number(state.orderNo || 0),
        reason: state.reason || "",
        updatedAt: state.updatedAt || "",
      },
      config: {
        themeColor: state.themeColor || "cyan",
        customLine1: state.customLine1 || "",
        customLine2: state.customLine2 || "",
        tempLine1: state.tempLine1 || "",
        tempLine2: state.tempLine2 || "",
        tempDurationSec: Number(state.tempDurationSec || 0),
        tempMsgId: state.tempMsgId || "",
        nfcEnabled: state.nfcEnabled !== false,
        keypadEnabled: state.keypadEnabled !== false,
        backlightEnabled: state.backlightEnabled !== false,
        screenEnabled: state.screenEnabled !== false,
        displayTextEnabled: state.displayTextEnabled !== false,
        keyActionA: state.keyActionA || "cancel",
        keyActionB: state.keyActionB || "balance_check",
        keyActionC: state.keyActionC || "clear",
        keyActionD: state.keyActionD || "beep",
        keyActionStar: state.keyActionStar || "clear",
        keyActionHash: state.keyActionHash || "none",
        statusKeyActions: state.statusKeyActions || {},
        statusTexts: state.statusTexts || {},
        bellReplyId: state.bellReplyId || "",
        bellReplyLine1: state.bellReplyLine1 || "",
        bellReplyLine2: state.bellReplyLine2 || "",
        bellReplyDurationSec: Number(state.bellReplyDurationSec || 0),
      },
      ota: latestOta
        ? {
            version: latestOta.version,
            sha256: latestOta.sha256,
            sizeBytes: latestOta.sizeBytes,
            url: `/api/terminal/ota/${hwParam}/firmware.bin`,
          }
        : null,
    });
  });

  app.post("/api/terminal/event", (req, res) => {
    const rec = authenticateHardwareTerminal(req);
    if (!rec) {
      return res.status(401).json({ ok: false, error: "Ongeldig of ingetrokken terminal-token." });
    }
    const eventType = sanitizeSafeId(req.body?.type, 32);
    const scannedUid = String(req.body?.scannedUid || "").trim().slice(0, 64);
    const enteredPin = String(req.body?.enteredPin || "").trim().slice(0, 16);
    const status = sanitizeSafeId(req.body?.status, 32);
    const reason = String(req.body?.reason || "").trim().slice(0, 128);
    const bellActive = Boolean(req.body?.bellActive);
    const otaStatus = String(req.body?.otaStatus || "").trim().slice(0, 64);

    const all = loadTerminals();
    const target = all[rec.terminalId];
    const now = new Date().toISOString();

    if (status) {
      target.state.status = status;
    }
    if (scannedUid) target.state.scannedUid = scannedUid;
    if (enteredPin) target.state.enteredPin = enteredPin;
    if (reason) target.state.reason = reason;
    if (eventType === "BELL") {
      target.state.bellActive = bellActive;
      target.state.bellId = `bell_${Date.now()}`;
      target.state.bellAt = now;
    }
    if (otaStatus) {
      target.telemetry.otaStatus = otaStatus;
    }
    target.telemetry.lastSeen = now;
    target.state.updatedAt = now;
    target.pendingEvents = [
      ...target.pendingEvents.slice(-24),
      {
        type: eventType || status || "EVENT",
        scannedUid,
        enteredPin,
        reason,
        bellActive,
        at: now,
      },
    ];
    saveTerminals(all);
    return res.json({ ok: true, receivedAt: now });
  });

  // =========================================================================
  // Wireless OTA Firmware Release API (v1_picow & v2_esp32_cyd)
  // =========================================================================
  app.get("/api/ota/releases", (_req, res) => {
    const releases = readJsonFile<OtaReleaseRecord[]>(OTA_INDEX_FILE, []);
    res.json({ ok: true, releases });
  });

  app.post("/api/ota/publish", requireAdminSession, (req, res) => {
    const hwType = sanitizeHwType(req.body?.hwType);
    const version = sanitizeSafeId(req.body?.version, 32);
    const changelog = String(req.body?.changelog || "").trim().slice(0, 500);
    const rawB64 = String(req.body?.binaryBase64 || "").trim();

    if (!hwType) {
      return res.status(400).json({ ok: false, error: "Kies doelhardware (v1_picow of v2_esp32_cyd)." });
    }
    if (!version || !/^[0-9a-zA-Z._-]+$/.test(version)) {
      return res.status(400).json({ ok: false, error: "Ongeldig versienummer (bijv. 4.0.0)." });
    }
    if (!rawB64) {
      return res.status(400).json({ ok: false, error: "Geen gecompileerd .bin firmwarebestand ontvangen." });
    }

    const cleanB64 = rawB64.replace(/^data:[^;]+;base64,/, "");
    const binBuf = Buffer.from(cleanB64, "base64");
    if (binBuf.length < 1024 || binBuf.length > 4 * 1024 * 1024) {
      return res.status(400).json({ ok: false, error: "Ongeldige firmwaregrootte (1 KB - 4 MB)." });
    }

    const fileName = `${hwType}_${version}.bin`;
    const targetPath = resolveInsideDir(OTA_DIR, hwType, fileName);
    if (!targetPath) {
      return res.status(400).json({ ok: false, error: "Ongeldig bestandsdoel." });
    }

    fs.writeFileSync(targetPath, binBuf);
    const sha256 = sha256Hex(binBuf);
    const record: OtaReleaseRecord = {
      hwType,
      version,
      changelog,
      fileName,
      sha256,
      sizeBytes: binBuf.length,
      publishedAt: new Date().toISOString(),
    };

    const existing = readJsonFile<OtaReleaseRecord[]>(OTA_INDEX_FILE, []).filter(
      (r) => !(r.hwType === hwType && r.version === version)
    );
    const next = [record, ...existing];
    writeJsonFile(OTA_INDEX_FILE, next);

    return res.json({ ok: true, release: record });
  });

  app.delete("/api/ota/releases/:hwType/:version", requireAdminSession, (req, res) => {
    const hwType = sanitizeHwType(req.params.hwType);
    const version = sanitizeSafeId(req.params.version, 32);
    if (!hwType || !version) {
      return res.status(400).json({ ok: false, error: "Ongeldige release-parameters." });
    }
    const releases = readJsonFile<OtaReleaseRecord[]>(OTA_INDEX_FILE, []);
    const target = releases.find((r) => r.hwType === hwType && r.version === version);
    if (target) {
      const binPath = resolveInsideDir(OTA_DIR, hwType, target.fileName);
      if (binPath && fs.existsSync(binPath)) {
        try {
          fs.unlinkSync(binPath);
        } catch {}
      }
    }
    const remaining = releases.filter((r) => !(r.hwType === hwType && r.version === version));
    writeJsonFile(OTA_INDEX_FILE, remaining);
    return res.json({ ok: true });
  });

  app.get("/api/terminal/ota/:hwType/manifest", (req, res) => {
    const hwType = sanitizeHwType(req.params.hwType);
    if (!hwType) return res.status(400).json({ ok: false, error: "Onbekend hardwaretype." });
    const tokenAuth = authenticateHardwareTerminal(req);
    const bearerAuth = verifySessionToken(extractBearer(req));
    if (!tokenAuth && !bearerAuth) {
      return res.status(401).json({ ok: false, error: "Terminal-token vereist voor OTA manifest." });
    }
    const releases = readJsonFile<OtaReleaseRecord[]>(OTA_INDEX_FILE, []);
    const latest = releases.find((r) => r.hwType === hwType);
    if (!latest) {
      return res.status(404).json({ ok: false, error: "Geen OTA-firmware gepubliceerd." });
    }
    return res.json({
      ok: true,
      hwType: latest.hwType,
      version: latest.version,
      sha256: latest.sha256,
      sizeBytes: latest.sizeBytes,
      changelog: latest.changelog,
      downloadUrl: `/api/terminal/ota/${hwType}/firmware.bin`,
    });
  });

  app.get("/api/terminal/ota/:hwType/firmware.bin", (req, res) => {
    const hwType = sanitizeHwType(req.params.hwType);
    if (!hwType) return res.status(400).send("Ongeldig hardwaretype");
    const tokenAuth = authenticateHardwareTerminal(req);
    if (!tokenAuth) {
      return res.status(401).send("Ongeldig terminal-token");
    }
    const releases = readJsonFile<OtaReleaseRecord[]>(OTA_INDEX_FILE, []);
    const latest = releases.find((r) => r.hwType === hwType);
    if (!latest) {
      return res.status(404).send("Geen OTA release beschikbaar");
    }
    const binPath = resolveInsideDir(OTA_DIR, hwType, latest.fileName);
    if (!binPath || !fs.existsSync(binPath)) {
      return res.status(404).send("Firmwarebestand ontbreekt op server");
    }
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", String(latest.sizeBytes));
    res.setHeader("X-Firmware-Version", latest.version);
    res.setHeader("X-Firmware-Sha256", latest.sha256);
    fs.createReadStream(binPath).pipe(res);
  });

  // =========================================================================
  // Printer TCP / Bridge Routes
  // =========================================================================
  const validatePrinterTarget = (rawHost: unknown, rawPort: unknown) => {
    const raw = typeof rawHost === "string" ? rawHost.trim() : "";
    let host = raw.replace(/^https?:\/\//i, "").split("/")[0].trim();
    let port = Number(rawPort);
    const colonIdx = host.lastIndexOf(":");
    if (colonIdx > 0 && /^\d+$/.test(host.slice(colonIdx + 1))) {
      if (!Number.isFinite(port) || port <= 0) {
        port = Number(host.slice(colonIdx + 1));
      }
      host = host.slice(0, colonIdx);
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      port = 9100;
    }
    if (!host || host.length > 128 || !/^[a-zA-Z0-9._-]+$/.test(host)) {
      return { error: "Ongeldig IP-adres of hostnaam." as const };
    }
    if (host === "169.254.169.254" || host.toLowerCase() === "metadata.google.internal") {
      return { error: "Doeladres niet toegestaan." as const };
    }
    return { host, port };
  };

  app.post("/api/printer/tcp-probe", async (req, res) => {
    const target = validatePrinterTarget(req.body?.host, req.body?.port);
    if ("error" in target) {
      return res.status(400).json({ ok: false, error: target.error });
    }
    const { host, port } = target;
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = (payload: { ok: boolean; error?: string }) => {
        if (settled) return;
        settled = true;
        try {
          socket.destroy();
        } catch {}
        res.json({ ...payload, host, port });
        resolve();
      };
      const socket = net.createConnection({ host, port });
      socket.setTimeout(2200);
      socket.on("connect", () => finish({ ok: true }));
      socket.on("timeout", () => finish({ ok: false, error: `Timeout bij verbinden met ${host}:${port} vanaf server.` }));
      socket.on("error", (err: any) => finish({ ok: false, error: err?.message || `Kan ${host}:${port} niet bereiken.` }));
    });
  });

  app.post("/api/printer/tcp-print", async (req, res) => {
    const target = validatePrinterTarget(req.body?.host, req.body?.port);
    if ("error" in target) {
      return res.status(400).json({ ok: false, error: target.error });
    }
    const { host, port } = target;
    const b64 = typeof req.body?.dataBase64 === "string" ? req.body.dataBase64.trim() : "";
    if (!b64) {
      return res.status(400).json({ ok: false, error: "Geen printdata ontvangen." });
    }
    const rawBytes = Buffer.from(b64, "base64");
    if (rawBytes.length === 0 || rawBytes.length > 512 * 1024) {
      return res.status(400).json({ ok: false, error: "Ongeldige printdata-grootte." });
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const fail = (message: string) => {
        if (settled) return;
        settled = true;
        try {
          socket.destroy();
        } catch {}
        res.status(502).json({ ok: false, host, port, error: message });
        resolve();
      };
      const socket = net.createConnection({ host, port });
      socket.setTimeout(3500);
      socket.on("connect", () => {
        socket.write(rawBytes, (writeErr) => {
          if (writeErr) return fail(writeErr.message);
          socket.end(() => {
            if (settled) return;
            settled = true;
            res.json({ ok: true, host, port, bytesWritten: rawBytes.length });
            resolve();
          });
        });
      });
      socket.on("timeout", () => fail(`Timeout naar netwerkprinter ${host}:${port}.`));
      socket.on("error", (err: any) => fail(err?.message || `Verbinding met ${host}:${port} mislukt.`));
    });
  });

  app.get("/api/printer/bridge-script", (req, res) => {
    const defaultHostRaw = typeof req.query.host === "string" ? req.query.host.trim() : "192.168.192.168";
    const defaultHost = /^[a-zA-Z0-9._-]+$/.test(defaultHostRaw) ? defaultHostRaw : "192.168.192.168";
    const defaultPort = Math.max(1, Math.min(65535, Number(req.query.port) || 9100));
    const script = [
      "#!/usr/bin/env python3",
      "import base64, json, socket",
      "from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer",
      "",
      `DEFAULT_HOST = ${JSON.stringify(defaultHost)}`,
      `DEFAULT_PORT = ${defaultPort}`,
      "BRIDGE_PORT = 9109",
      "",
      "class Handler(BaseHTTPRequestHandler):",
      "    def _cors(self):",
      "        self.send_header('Access-Control-Allow-Origin', '*')",
      "        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')",
      "        self.send_header('Access-Control-Allow-Headers', 'Content-Type')",
      "        self.send_header('Access-Control-Allow-Private-Network', 'true')",
      "    def _json(self, code, payload):",
      "        body = json.dumps(payload).encode('utf-8')",
      "        self.send_response(code)",
      "        self._cors()",
      "        self.send_header('Content-Type', 'application/json')",
      "        self.send_header('Content-Length', str(len(body)))",
      "        self.end_headers()",
      "        self.wfile.write(body)",
      "    def do_OPTIONS(self):",
      "        self.send_response(204)",
      "        self._cors()",
      "        self.end_headers()",
      "    def do_GET(self):",
      "        self._json(200, {'ok': True, 'bridge': 'werkpay-escpos', 'defaultHost': DEFAULT_HOST, 'defaultPort': DEFAULT_PORT})",
      "    def do_POST(self):",
      "        length = int(self.headers.get('Content-Length') or 0)",
      "        data = json.loads(self.rfile.read(length) or b'{}')",
      "        host = str(data.get('host') or DEFAULT_HOST).strip()",
      "        port = int(data.get('port') or DEFAULT_PORT)",
      "        if self.path == '/probe':",
      "            try:",
      "                with socket.create_connection((host, port), timeout=2.2):",
      "                    return self._json(200, {'ok': True, 'host': host, 'port': port})",
      "            except Exception as e:",
      "                return self._json(200, {'ok': False, 'host': host, 'port': port, 'error': str(e)})",
      "        if self.path == '/print':",
      "            try:",
      "                raw = base64.b64decode(data.get('dataBase64') or '')",
      "                with socket.create_connection((host, port), timeout=3.5) as s:",
      "                    s.sendall(raw)",
      "                return self._json(200, {'ok': True, 'host': host, 'port': port, 'bytesWritten': len(raw)})",
      "            except Exception as e:",
      "                return self._json(502, {'ok': False, 'host': host, 'port': port, 'error': str(e)})",
      "        self._json(404, {'ok': False, 'error': 'Not found'})",
      "    def log_message(self, fmt, *args):",
      "        pass",
      "",
      "print(f'WerkPay Printer Bridge actief op http://127.0.0.1:{BRIDGE_PORT} -> {DEFAULT_HOST}:{DEFAULT_PORT}', flush=True)",
      "ThreadingHTTPServer(('127.0.0.1', BRIDGE_PORT), Handler).serve_forever()",
      "",
    ].join("\n");

    res.setHeader("Content-Type", "text/x-python; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="werkpay_printer_bridge.py"');
    res.send(script);
  });

  // =========================================================================
  // Server-Side Gemini AI Product Image Generator (gemini-4-hydrogen)
  // =========================================================================
  app.post("/api/ai/generate-product-image", async (req, res) => {
    try {
      const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 120) : "";
      const cat = typeof req.body?.cat === "string" ? req.body.cat.trim().slice(0, 80) : "";
      const emoji = typeof req.body?.emoji === "string" ? req.body.emoji.trim().slice(0, 16) : "";
      const recipeDescription =
        typeof req.body?.recipeDescription === "string"
          ? req.body.recipeDescription.trim().slice(0, 300)
          : "";
      const brand = typeof req.body?.brand === "string" ? req.body.brand.trim().slice(0, 40) : "";
      const styleSeed = Math.floor(1000 + Math.random() * 9000);

      if (!name) {
        return res.status(400).json({ error: "Productnaam is verplicht om een AI-afbeelding te maken." });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: "GEMINI_API_KEY ontbreekt in de serveromgeving. Stel een sleutel in via Settings > Secrets.",
        });
      }

      const prompt = [
        `Maak een unieke, rijk gedetailleerde studio food-illustratie als pure SVG (viewBox="0 0 400 300") voor het product:`,
        `Productnaam: "${name}"`,
        cat ? `Categorie: "${cat}"` : "",
        recipeDescription ? `Ingrediënten / recept: "${recipeDescription}"` : "",
        emoji ? `Thema-icoon: ${emoji}` : "",
        brand === "koekploeg" ? "Sfeer: warme ambachtelijke Nederlandse bakkerij." : "Sfeer: moderne culinaire horeca studiofotografie.",
        `Unieke variatie-seed: #${styleSeed}.`,
        `Vereisten:`,
        `- Geef ALLEEN geldige <svg viewBox="0 0 400 300" xmlns="http://www.w3.org/2000/svg">...</svg> code terug zonder markdown of uitleg.`,
        `- Gebruik rijke multi-stop <linearGradient> en <radialGradient> definities, zachte schaduwen, glanshighlights, tafeldiepte en smakelijke details die precies bij "${name}" passen (bijv. gesmolten kaas, sesamzaadjes, stoom, condensdruppels, kruiden, bord/beker/plankje, unieke kleurstelling en compositie).`,
        `- GEEN <text> elementen, GEEN logo's of letters in de afbeelding, GEEN <script> of externe links.`,
      ]
        .filter(Boolean)
        .join("\n");

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            "Je bent een gespecialiseerde culinaire vector-illustrator. Je antwoordt uitsluitend met geldige, veilige, rijk gelaagde SVG-code (400x300) die eruitziet als professionele studio food art.",
        },
      });

      const svg = extractAndSanitizeSvg(response.text || "");
      if (!svg) {
        return res.status(502).json({
          error: "De AI gaf geen geldige afbeelding terug. Probeer het opnieuw.",
        });
      }

      const b64 = Buffer.from(svg, "utf-8").toString("base64");
      const imageUrl = `data:image/svg+xml;base64,${b64}`;
      return res.json({
        imageUrl,
        model: "gemini-4-hydrogen",
      });
    } catch (err: any) {
      console.error("AI Product Image Error:", err);
      const status = Number(err?.status) || 500;
      return res.status(status >= 400 && status < 600 ? status : 500).json({
        error: err?.message || "AI-afbeelding genereren mislukt.",
      });
    }
  });

  // =========================================================================
  // TTS Proxies (with SSRF Guard on custom-tts)
  // =========================================================================
  app.get("/api/tts", async (req, res) => {
    try {
      const text = typeof req.query.text === 'string' ? req.query.text.trim().slice(0, 300) : '';
      if (!text) {
        return res.status(400).json({ error: "Text parameter is required" });
      }
      const googleUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=nl&client=tw-ob&q=${encodeURIComponent(text)}`;
      const googleResponse = await fetch(googleUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Referer": "https://translate.google.com/"
        }
      });

      if (googleResponse.ok) {
        const buffer = await googleResponse.arrayBuffer();
        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Content-Length", buffer.byteLength);
        res.setHeader("Cache-Control", "public, max-age=86400");
        return res.send(Buffer.from(buffer));
      }
      return res.status(502).json({ error: "Google TTS upstream service unreachable" });
    } catch (err: any) {
      console.error("TTS Server Error:", err);
      return res.status(500).json({ error: err.message || "Internal server error" });
    }
  });

  app.get("/api/custom-tts", async (req, res) => {
    try {
      const customUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!customUrl) {
        return res.status(400).json({ error: "URL parameter is required" });
      }
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(customUrl);
      } catch {
        return res.status(400).json({ error: "Ongeldige URL opgegeven." });
      }
      if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
        return res.status(400).json({ error: "Alleen HTTP/HTTPS URL's zijn toegestaan." });
      }
      if (isBlockedPrivateOrLoopbackHost(parsedUrl.hostname)) {
        return res.status(403).json({ error: "Lokale en privé-netwerkadressen zijn niet toegestaan voor audio-proxy." });
      }

      const upstreamResponse = await fetch(parsedUrl.toString(), {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        }
      });

      if (upstreamResponse.ok) {
        const contentType = upstreamResponse.headers.get("content-type") || "audio/mpeg";
        res.setHeader("Content-Type", contentType);
        res.setHeader("Cache-Control", "public, max-age=86400");
        const buffer = await upstreamResponse.arrayBuffer();
        return res.send(Buffer.from(buffer));
      }

      return res.status(upstreamResponse.status).send(`Upstream server returned error ${upstreamResponse.status}`);
    } catch (err: any) {
      console.error("Custom TTS Server Error:", err);
      return res.status(500).json({ error: err.message || "Internal server error" });
    }
  });

  // Vite middleware for development (runs live unless SERVE_DIST=true)
  if (process.env.SERVE_DIST !== "true") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
