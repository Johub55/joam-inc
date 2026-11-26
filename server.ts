import express from "express";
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
