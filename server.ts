import express from "express";
import net from "net";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";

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
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: "2mb" }));

  // API Health Check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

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

  // Server-Side Gemini AI Product Image Generator (gemini-4-hydrogen)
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

  /**
   * Server-Side Robust TTS Proxy:
   * Solves all browser CORS, iframe sandboxing, Opera adblocker & 403 hotlinking issues.
   * Delivers pure, reliable Google Translate Dutch TTS audio stream directly from the same origin (/api/tts).
   */
  app.get("/api/tts", async (req, res) => {
    try {
      const text = typeof req.query.text === 'string' ? req.query.text.trim() : '';

      if (!text) {
        return res.status(400).json({ error: "Text parameter is required" });
      }

      // Google Translate Natural Dutch Audio Stream - 100% Free, Reliable, No API Key Required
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

  /**
   * Server-Side Custom TTS Proxy:
   * Proxies custom third-party TTS audio requests through the backend.
   * Completely bypasses CORS restrictions and Opera adblockers on Linux/Windows.
   */
  app.get("/api/custom-tts", async (req, res) => {
    try {
      const customUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!customUrl) {
        return res.status(400).json({ error: "URL parameter is required" });
      }

      const upstreamResponse = await fetch(customUrl, {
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

      console.warn(`Custom TTS upstream returned error code ${upstreamResponse.status} for URL: ${customUrl}`);
      return res.status(upstreamResponse.status).send(`Upstream server returned error ${upstreamResponse.status}`);
    } catch (err: any) {
      console.error("Custom TTS Server Error:", err);
      return res.status(500).json({ error: err.message || "Internal server error" });
    }
  });


  // In-memory state
  let linkModeUsername: string | null = null;
  let payModeActive: boolean = false;

  // Middleware voor debuggen van hardware API verzoeken
  app.use((req, res, next) => {
    if (req.url.startsWith('/api/hardware/')) {
      console.log(`[Hardware API] Request: ${req.method} ${req.url}`);
    }
    next();
  });

  // Hardware routes - EXPLICIT PUBLIC en ZONDER REDIRECTS
  app.post("/api/hardware/set-link-mode", (req, res) => {
    linkModeUsername = req.body.username;
    res.json({ status: "ok", mode: "LINK", username: linkModeUsername });
  });

  app.post("/api/hardware/set-pay-mode", (req, res) => {
    payModeActive = true;
    res.json({ status: "ok", mode: "PAY" });
  });

  app.get("/api/hardware/status", (req, res) => {
    if (linkModeUsername) {
      res.json({ status: "LINK", username: linkModeUsername });
      linkModeUsername = null; // Consume
    } else if (payModeActive) {
      res.json({ status: "PAY" });
      payModeActive = false; // Consume
    } else {
      res.json({ status: "IDLE" });
    }
  });

  app.post("/api/hardware/link-card", async (req, res) => {
    const { username, uid } = req.body;
    try {
      const { db } = await import('./src/services/firebase');
      const { collection, query, where, getDocs, updateDoc, doc, arrayUnion, addDoc } = await import('firebase/firestore');
      
      const q = query(collection(db, 'bank_accounts'), where('username', '==', username));
      const querySnapshot = await getDocs(q);
      
      if (!querySnapshot.empty) {
        const userDoc = querySnapshot.docs[0];
        await updateDoc(doc(db, 'bank_accounts', userDoc.id), { 
            card_uids: arrayUnion(uid) 
        });
        
        // Log in Firebase
        await addDoc(collection(db, 'pos_audit_logs'), {
            action: 'NFC_LINK_SUCCESS',
            user_name: username,
            details: `Pas ${uid} gekoppeld`,
            timestamp: new Date().toISOString()
        });
        
        res.json({ status: "ok", message: `Pas ${uid} toegevoegd aan ${username}` });
      } else {
        await addDoc(collection(db, 'pos_audit_logs'), {
            action: 'NFC_LINK_FAIL',
            user_name: username,
            details: `Gebruiker niet gevonden voor UID ${uid}`,
            timestamp: new Date().toISOString()
        });
        res.status(404).json({ status: "fail", message: "Gebruiker niet gevonden" });
      }
    } catch (e: any) {
      res.status(500).json({ status: "fail", message: e.message });
    }
  });
  
  app.post("/api/hardware/verify-payment", async (req, res) => {
    const { uid, pin } = req.body;
    try {
      const { db } = await import('./src/services/firebase');
      const { collection, query, where, getDocs } = await import('firebase/firestore');
      
      // Zoek naar bank_account waarbij card_uids (array) de uid bevat
      const q = query(collection(db, 'bank_accounts'), where('card_uids', 'array-contains', uid));
      const querySnapshot = await getDocs(q);
      
      if (!querySnapshot.empty) {
        const userDoc = querySnapshot.docs[0].data();
        if (userDoc.pin_code === pin) {
          res.json({ status: "ok", message: "Betaling geautoriseerd" });
        } else {
          res.status(401).json({ status: "fail", message: "Onjuiste PIN" });
        }
      } else {
        res.status(404).json({ status: "fail", message: "Kaart niet herkend" });
      }
    } catch (e) {
      res.status(500).json({ status: "fail", message: "Server fout" });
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
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
