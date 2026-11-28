import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import path from 'node:path';
import net from 'node:net';
import dns from 'node:dns/promises';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  ipBlockMiddleware,
  registerAdminAndGuardianRoutes,
} from './server/adminAndGuardian.js';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isPrivateIp(ip: string): boolean {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm === '::') return true;
    if (norm.startsWith('fc') || norm.startsWith('fd') || norm.startsWith('fe80')) return true;
    if (norm.startsWith('::ffff:')) {
      return isPrivateIp(norm.replace('::ffff:', ''));
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Yalnızca HTTP veya HTTPS bağlantıları desteklenir.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Yerel ağ adreslerine erişim güvenlik nedeniyle engellendi.');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('Özel IP adreslerine erişim güvenlik nedeniyle engellendi.');
    }
    return parsed;
  }
  const records = await dns.lookup(hostname, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new Error('Bu alan adı güvenli genel ağ adresine çözümlenemedi.');
  }
  return parsed;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', ipBlockMiddleware);

  app.get('/api/health', (_req, res) => {
    const geminiConfigured = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    const turnConfigured = Boolean(process.env.VITE_TURN_URL);
    res.json({
      ok: true,
      geminiConfigured,
      turnConfigured,
      timestamp: Date.now(),
    });
  });

  // Safe YouTube oEmbed metadata lookup
  app.post('/api/youtube/oembed', async (req, res) => {
    try {
      const videoUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!videoUrl || videoUrl.length > 512) {
        res.status(400).json({ error: 'Geçersiz YouTube bağlantısı.' });
        return;
      }
      const parsed = new URL(videoUrl);
      const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
      if (!['youtube.com', 'm.youtube.com', 'youtu.be', 'music.youtube.com'].includes(host)) {
        res.status(400).json({ error: 'Yalnızca YouTube alan adları desteklenir.' });
        return;
      }

      const oembedEndpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(
        parsed.toString()
      )}&format=json`;
      const response = await fetch(oembedEndpoint, {
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) {
        res.status(404).json({
          error: 'Bu YouTube videosu yerleştirme (embed) veya metadata erişimine kapalı olabilir.',
        });
        return;
      }
      const data = (await response.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      res.json({
        title: data.title || 'YouTube Videosu',
        author: data.author_name || '',
        thumbnailUrl: data.thumbnail_url || '',
      });
    } catch {
      res.status(502).json({
        error: 'YouTube video başlığı alınamadı, ancak oynatmayı doğrudan deneyebilirsiniz.',
      });
    }
  });

  // Safe direct media URL reachability & format diagnostic
  app.post('/api/media/probe', async (req, res) => {
    try {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!rawUrl || rawUrl.length > 2048) {
        res.status(400).json({ ok: false, error: 'Geçersiz video bağlantısı.' });
        return;
      }
      const safeUrl = await assertSafePublicUrl(rawUrl);
      const headRes = await fetch(safeUrl.toString(), {
        method: 'HEAD',
        signal: AbortSignal.timeout(6000),
      });
      const contentType = headRes.headers.get('content-type') || '';
      const acao = headRes.headers.get('access-control-allow-origin') || '';
      if (!headRes.ok) {
        res.status(200).json({
          ok: false,
          status: headRes.status,
          error: `Video sunucusu ${headRes.status} hatası döndürdü. Bağlantı süresi dolmuş veya erişim engelli olabilir.`,
        });
        return;
      }
      res.json({
        ok: true,
        status: headRes.status,
        contentType,
        corsHeader: acao,
      });
    } catch (err) {
      res.status(200).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Video bağlantısı doğrulanamadı (CORS veya ağ engeli olabilir).',
      });
    }
  });

  // Gemini Multi-Turn Film & Date Concierge (Search Grounding + Low-Latency Flash Lite)
  app.post('/api/gemini/chat', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY yapılandırılmamış. Settings > Secrets panelinden ekleyin.',
      });
      return;
    }

    try {
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      const fastMode = Boolean(req.body?.fastMode);
      const useSearch = req.body?.useSearch !== false && !fastMode;
      const history = Array.isArray(req.body?.history) ? req.body.history.slice(-10) : [];

      if (!message || message.length > 2000) {
        res.status(400).json({ error: 'Lütfen 1-2000 karakter arasında bir mesaj yazın.' });
        return;
      }

      const model = fastMode ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';
      const formattedHistory = history
        .filter(
          (item: unknown): item is { role: string; text: string } =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as { role?: unknown }).role === 'string' &&
            typeof (item as { text?: unknown }).text === 'string'
        )
        .map((item: { role: string; text: string }) => ({
          role: item.role === 'model' ? 'model' : 'user',
          parts: [{ text: item.text.slice(0, 1500) }],
        }));

      const contents = [
        ...formattedHistory,
        { role: 'user', parts: [{ text: message }] },
      ];

      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction:
            'Sen LOVE SYNC uygulamasının zarif, romantik ve bilgili sinema asistanısın. ' +
            'Uzak mesafedeki çiftler için birlikte izlenecek filmler, diziler, sohbet soruları ve romantik film gecesi önerileri sunarsın. ' +
            'Yanıtlarını doğal, sıcak ve öz Türkçe ile ver. Çocukça olmadan premium ve duygusal bir ton kullan.',
          ...(fastMode
            ? {}
            : {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
              }),
        },
      });

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources = chunks
        .map((c: { web?: { uri?: string; title?: string } }) =>
          c.web?.uri
            ? {
                title: c.web.title || 'Web Kaynağı',
                uri: c.web.uri,
                kind: 'web' as const,
              }
            : null
        )
        .filter(Boolean);

      res.json({
        text: response.text || 'Şu anda yanıt oluşturulamadı.',
        model,
        sources,
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `Yapay zeka yanıtı alınamadı: ${err.message}`
            : 'Yapay zeka servisine ulaşılamadı.',
      });
    }
  });

  // Gemini Google Maps Grounding for Romantic Date & Cinema Spots
  app.post('/api/gemini/places', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY yapılandırılmamış. Settings > Secrets panelinden ekleyin.',
      });
      return;
    }

    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      const lat = typeof req.body?.lat === 'number' ? req.body.lat : undefined;
      const lng = typeof req.body?.lng === 'number' ? req.body.lng : undefined;

      if (!query || query.length > 500) {
        res.status(400).json({ error: 'Lütfen geçerli bir konum veya mekan sorgusu girin.' });
        return;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `${query}. Çiftler için romantik sinema, kafe veya buluşma mekanı önerileri sun.`,
        config: {
          tools: [{ googleMaps: {} }],
          ...(typeof lat === 'number' && typeof lng === 'number'
            ? {
                toolConfig: {
                  retrievalConfig: {
                    latLng: { latitude: lat, longitude: lng },
                  },
                },
              }
            : {}),
        },
      });

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const places: Array<{ title: string; uri: string; snippet?: string; kind: 'maps' }> = [];
      for (const chunk of chunks as Array<{
        maps?: {
          uri?: string;
          title?: string;
          placeAnswerSources?: { reviewSnippets?: Array<{ content?: string }> };
        };
      }>) {
        if (chunk.maps?.uri) {
          places.push({
            title: chunk.maps.title || 'Harita Mekanı',
            uri: chunk.maps.uri,
            snippet: chunk.maps.placeAnswerSources?.reviewSnippets?.[0]?.content,
            kind: 'maps',
          });
        }
      }

      res.json({
        text: response.text || '',
        places,
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `Harita önerileri alınamadı: ${err.message}`
            : 'Harita servisine ulaşılamadı.',
      });
    }
  });

  // Free-tier Gemini Art Director for Custom Room Poster & Aspect Ratio Studio
  app.post('/api/gemini/poster-concept', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY yapılandırılmamış.',
      });
      return;
    }

    try {
      const mood = typeof req.body?.mood === 'string' ? req.body.mood.trim().slice(0, 300) : 'Gece mavisi romantik sinema';
      const aspectRatio = typeof req.body?.aspectRatio === 'string' ? req.body.aspectRatio : '16:9';

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Aşağıdaki film gecesi atmosferi ve ${aspectRatio} en-boy oranı için premium bir romantik sinema afişi konsepti üret: "${mood}".`,
        config: {
          systemInstruction:
            'Sen premium bir sinema sanat yönetmenisin. Yalnızca geçerli JSON döndür. Renkler koyu lacivert, safir mavi ve gümüş tonlarıyla uyumlu olsun.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: 'Kısa romantik film gecesi başlığı' },
              subtitle: { type: Type.STRING, description: 'Şiirsel 1 cümlelik Türkçe alt başlık' },
              primaryHex: { type: Type.STRING, description: 'Hex renk kodu, örn #0c2461' },
              secondaryHex: { type: Type.STRING, description: 'Hex renk kodu, örn #38bdf8' },
              accentHex: { type: Type.STRING, description: 'Hex renk kodu, örn #e0f2fe' },
              motif: { type: Type.STRING, description: 'stars, waves, rings veya aurora' },
            },
            required: ['title', 'subtitle', 'primaryHex', 'secondaryHex', 'accentHex', 'motif'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({
        ...parsed,
        aspectRatio,
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `Afiş konsepti oluşturulamadı: ${err.message}`
            : 'Konsept oluşturulamadı.',
      });
    }
  });

  registerAdminAndGuardianRoutes(app, getGeminiClient);

  if (!isProduction) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`LOVE SYNC server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LOVE SYNC server:', err);
  process.exit(1);
});
