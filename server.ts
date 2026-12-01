import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  ALLOWED_HUMAN_VOICES,
  ALLOWED_VOICE_STYLES,
  ChatRequestPayload,
  CouncilMemberId,
  distillTrainingRule,
  generateStudioImage,
  generateStudioVideo,
  generateStudyPack,
  getDefaultModelRegistry,
  getDefaultModelRouter,
  getProvidersHealthMap,
  HumanVoiceName,
  ImageAspectRatio,
  ImageStylePreset,
  MediaStudioError,
  PersonalIntelligenceContext,
  PolishPromptMode,
  polishUserPrompt,
  reflectAndEvolveMemory,
  runNormalMode,
  runStrongDebateMode,
  sanitizeFriendlyError,
  synthesizeHumanSpeech,
  transcribeAudioBuffer,
  VideoAspectRatio,
  VideoMotionPreset,
  VoiceStylePreset,
} from './server/aiEngine.ts';
import { authorizeGenerationRequest, resolveCallerIdentity } from './server/ledger.ts';
import { resolveMediaAssetPath } from './server/mediaStore.ts';
import {
  analyzeSkillInjectionRisk,
  safeFetchText,
  sanitizeMarkdownSkill,
  stripHtmlToCleanText,
} from './server/urlSafety.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/webm;codecs=opus',
  'audio/mp4',
  'audio/ogg',
  'audio/ogg;codecs=opus',
  'audio/wav',
  'audio/mpeg',
]);

const SSE_KEEPALIVE_INTERVAL_MS = 15_000;
const RATE_BUCKET_CLEANUP_INTERVAL_MS = 5 * 60_000;
const RATE_WINDOW_MS = 60_000;

function attachSseKeepalive(
  res: express.Response,
  intervalMs = SSE_KEEPALIVE_INTERVAL_MS,
): () => void {
  let cleared = false;
  const timer = setInterval(() => {
    if (cleared || res.writableEnded || res.destroyed) {
      cleanup();
      return;
    }
    try {
      res.write(': keepalive\n\n');
    } catch {
      cleanup();
    }
  }, intervalMs);

  const cleanup = () => {
    if (cleared) return;
    cleared = true;
    clearInterval(timer);
  };

  res.on('close', cleanup);
  res.on('finish', cleanup);
  return cleanup;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  const polishRateBuckets = new Map<string, number[]>();
  const trainRateBuckets = new Map<string, number[]>();
  const ttsRateBuckets = new Map<string, number[]>();
  const evolveRateBuckets = new Map<string, number[]>();

  // Periodically prune stale caller keys every 5 minutes to prevent unbounded memory growth
  const rateCleanupTimer = setInterval(() => {
    const cutoff = Date.now() - RATE_WINDOW_MS;
    for (const bucketMap of [
      polishRateBuckets,
      trainRateBuckets,
      ttsRateBuckets,
      evolveRateBuckets,
    ]) {
      for (const [key, timestamps] of bucketMap.entries()) {
        const fresh = timestamps.filter((ts) => ts > cutoff);
        if (fresh.length === 0) {
          bucketMap.delete(key);
        } else if (fresh.length !== timestamps.length) {
          bucketMap.set(key, fresh);
        }
      }
    }
  }, RATE_BUCKET_CLEANUP_INTERVAL_MS);
  rateCleanupTimer.unref?.();

  app.get('/api/health', (_req, res) => {
    const router = getDefaultModelRouter();
    const registry = getDefaultModelRegistry();
    const providers = getProvidersHealthMap();
    const providerSnapshots = router.getHealthSnapshots();
    const models = registry.listModels().map((m) => ({
      modelId: m.modelId,
      displayName: m.displayName,
      providerId: m.providerId,
      modelOrigin: m.modelOrigin,
      isDynamicRoute: m.isDynamicRoute,
      executionMode: m.executionMode,
      enabled: m.enabled,
      speedClass: m.speedClass,
      qualityClass: m.qualityClass,
      supportedTasks: m.supportedTasks,
      supportedOperations: m.supportedOperations,
      contextWindow: m.contextWindow,
      maxOutputTokens: m.maxOutputTokens,
      effectiveCapabilities: m.effectiveCapabilities,
      verificationStatus: m.verificationStatus,
      verifiedCapabilities: m.verifiedCapabilities,
      lastVerifiedAt: m.lastVerifiedAt,
      lastErrorCode: m.lastErrorCode,
    }));
    const telemetryStats = router.getAllModelPerformanceStats();

    res.json({
      ok: true,
      providers,
      providerSnapshots,
      models,
      telemetryStats,
    });
  });

  // Exam & Concept Study Pack Generator
  app.post('/api/study-pack', async (req, res) => {
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
    const level = typeof req.body?.level === 'string' ? req.body.level.trim() : 'University';
    const sourceContext =
      typeof req.body?.sourceContext === 'string' ? req.body.sourceContext.slice(0, 4000) : undefined;

    if (topic.length < 2 || topic.length > 500) {
      res.status(400).json({ error: 'Study topic must be between 2 and 500 characters.' });
      return;
    }

    const authz = await authorizeGenerationRequest(req);
    if (!authz.ok) {
      res.status(authz.status).json({ error: authz.error });
      return;
    }

    try {
      const pack = await generateStudyPack({ topic, level, sourceContext });
      res.json(pack);
    } catch (err) {
      res.status(503).json({ error: sanitizeFriendlyError(err) });
    }
  });

  // Streaming Chat & 4-AI Strong Debate Endpoint (SSE)
  app.post('/api/chat', async (req, res) => {
    const body = req.body as Partial<ChatRequestPayload>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';

    if (!prompt || prompt.length > 50_000) {
      res.status(400).json({ error: 'Prompt must be between 1 and 50,000 characters.' });
      return;
    }

    const mode: 'normal' | 'fast' | 'debate' =
      body.mode === 'debate' ? 'debate' : body.mode === 'fast' ? 'fast' : 'normal';
    const authz = await authorizeGenerationRequest(req);
    if (!authz.ok) {
      res.status(authz.status).json({ error: authz.error });
      return;
    }
    const history = Array.isArray(body.history)
      ? body.history
          .filter(
            (h): h is { sender: 'user' | 'assistant'; content: string } =>
              (h?.sender === 'user' || h?.sender === 'assistant') &&
              typeof h?.content === 'string',
          )
          .slice(-12)
      : [];

    const skills = Array.isArray(body.skills)
      ? body.skills
          .filter(
            (s): s is { name: string; content: string } =>
              typeof s?.name === 'string' && typeof s?.content === 'string',
          )
          .slice(0, 6)
      : [];

    const attachments = Array.isArray(body.attachments)
      ? body.attachments
          .filter(
            (a): a is { name: string; content: string; type: 'file' | 'url' } =>
              typeof a?.name === 'string' &&
              typeof a?.content === 'string' &&
              (a?.type === 'file' || a?.type === 'url'),
          )
          .slice(0, 8)
      : [];

    const rawPi = body.personalIntelligence;
    const personalIntelligence: PersonalIntelligenceContext | undefined =
      rawPi && typeof rawPi === 'object'
        ? {
            interests: typeof rawPi.interests === 'string' ? rawPi.interests.slice(0, 1000) : '',
            learningStyle: typeof rawPi.learningStyle === 'string' ? rawPi.learningStyle.slice(0, 200) : '',
            preferredTone: typeof rawPi.preferredTone === 'string' ? rawPi.preferredTone.slice(0, 200) : '',
            customInstructions:
              typeof rawPi.customInstructions === 'string' ? rawPi.customInstructions.slice(0, 4000) : '',
            memories: Array.isArray(rawPi.memories)
              ? rawPi.memories.filter((m): m is string => typeof m === 'string').slice(0, 40)
              : [],
          }
        : undefined;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    const stopKeepalive = attachSseKeepalive(res);

    const clientAbortController = new AbortController();
    res.on('close', () => {
      stopKeepalive();
      if (!res.writableEnded) {
        clientAbortController.abort();
      }
    });

    const writer = {
      send: (event: string, data: unknown) => {
        if (!res.writableEnded && !clientAbortController.signal.aborted) {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        }
      },
      isClosed: () => res.writableEnded || clientAbortController.signal.aborted,
    };

    const payload: ChatRequestPayload = {
      prompt,
      history,
      mode,
      roleName: typeof body.roleName === 'string' ? body.roleName.slice(0, 100) : undefined,
      roleRules: typeof body.roleRules === 'string' ? body.roleRules.slice(0, 8000) : undefined,
      skills,
      attachments,
      personalIntelligence,
      useWebSearch: typeof body.useWebSearch === 'boolean' ? body.useWebSearch : undefined,
    };

    try {
      if (mode === 'debate') {
        await runStrongDebateMode(payload, writer, undefined, clientAbortController.signal);
      } else {
        await runNormalMode(payload, writer, undefined, clientAbortController.signal);
      }
    } catch (err) {
      if (!clientAbortController.signal.aborted) {
        writer.send('error', {
          message: sanitizeFriendlyError(err),
          retryable: true,
        });
      }
    } finally {
      stopKeepalive();
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Audio Transcription Backup Endpoint (MediaRecorder -> Gemini)
  app.post('/api/transcribe', async (req, res) => {
    const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : 'audio/webm';
    const baseMime = rawMime.split(';')[0] || 'audio/webm';

    if (!audioBase64 || audioBase64.length > 6_500_000) {
      res.status(400).json({ error: 'Audio recording is empty or too large (max ~5MB).' });
      return;
    }
    if (!ALLOWED_AUDIO_MIMES.has(rawMime) && !ALLOWED_AUDIO_MIMES.has(baseMime)) {
      res.status(400).json({ error: 'Unsupported audio recording format.' });
      return;
    }

    const caller = await resolveCallerIdentity(req);
    if (caller.authFailed) {
      res.status(401).json({ error: caller.authError || 'Invalid or expired authentication token.' });
      return;
    }

    try {
      const result = await transcribeAudioBuffer(audioBase64, baseMime);
      res.json(result);
    } catch (err) {
      res.status(503).json({ error: sanitizeFriendlyError(err) });
    }
  });

  // Fast Smart Prompt Editor, Auto-Fix & Strong Debate Prompt Emphasizer Endpoint
  app.post('/api/polish-prompt', async (req, res) => {
    const rawPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const mode: PolishPromptMode =
      req.body?.mode === 'autofix'
        ? 'autofix'
        : req.body?.mode === 'emphasize'
          ? 'emphasize'
          : 'polish';

    if (!rawPrompt || rawPrompt.length > 8000) {
      res.status(400).json({ error: 'Prompt must be between 1 and 8,000 characters.' });
      return;
    }

    const caller = await resolveCallerIdentity(req);
    if (caller.authFailed) {
      res.status(401).json({ error: caller.authError || 'Invalid or expired authentication token.' });
      return;
    }
    const now = Date.now();
    const recent = (polishRateBuckets.get(caller.key) || []).filter((ts) => ts > now - 60_000);
    if (recent.length >= 45) {
      res.status(429).json({ error: 'Prompt polish rate limit reached. Please wait a moment.' });
      return;
    }
    recent.push(now);
    polishRateBuckets.set(caller.key, recent);

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const result = await polishUserPrompt({
        prompt: rawPrompt,
        mode,
        signal: abortController.signal,
      });
      res.json(result);
    } catch (err) {
      if (abortController.signal.aborted) return;
      res.status(503).json({ error: sanitizeFriendlyError(err) });
    }
  });

  // Interactive Response Style Trainer Endpoint (distills user coaching or ideal examples into permanent rules)
  app.post('/api/train-style', async (req, res) => {
    const feedback = typeof req.body?.feedback === 'string' ? req.body.feedback.trim() : '';
    const idealExample =
      typeof req.body?.idealExample === 'string' ? req.body.idealExample.trim() : '';
    const sampleResponse =
      typeof req.body?.sampleResponse === 'string' ? req.body.sampleResponse.trim() : '';
    const userPrompt =
      typeof req.body?.userPrompt === 'string' ? req.body.userPrompt.trim() : '';

    if (!feedback && !idealExample) {
      res.status(400).json({ error: 'Provide coaching feedback or an example response to train Ultron.' });
      return;
    }
    if (feedback.length > 1500 || idealExample.length > 2500) {
      res.status(400).json({ error: 'Training input is too long.' });
      return;
    }

    const caller = await resolveCallerIdentity(req);
    if (caller.authFailed) {
      res.status(401).json({ error: caller.authError || 'Invalid or expired authentication token.' });
      return;
    }
    const now = Date.now();
    const recent = (trainRateBuckets.get(caller.key) || []).filter((ts) => ts > now - 60_000);
    if (recent.length >= 30) {
      res.status(429).json({ error: 'Training rate limit reached. Please wait a moment.' });
      return;
    }
    recent.push(now);
    trainRateBuckets.set(caller.key, recent);

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const result = await distillTrainingRule({
        feedback,
        idealExample,
        sampleResponse,
        userPrompt,
        signal: abortController.signal,
      });
      res.json(result);
    } catch (err) {
      if (abortController.signal.aborted) return;
      res.status(503).json({ error: sanitizeFriendlyError(err) });
    }
  });

  // Non-blocking Autonomous Self-Learning & Memory Consolidation Endpoint (gemini-3.1-flash-lite)
  app.post('/api/evolve-memory', async (req, res) => {
    const recentTurns = Array.isArray(req.body?.recentTurns)
      ? req.body.recentTurns
          .filter(
            (t: unknown): t is { sender: 'user' | 'assistant'; content: string } =>
              Boolean(t) &&
              typeof t === 'object' &&
              ((t as { sender?: unknown }).sender === 'user' ||
                (t as { sender?: unknown }).sender === 'assistant') &&
              typeof (t as { content?: unknown }).content === 'string',
          )
          .slice(-10)
          .map((t: { sender: 'user' | 'assistant'; content: string }) => ({
            sender: t.sender,
            content: t.content.slice(0, 1600),
          }))
      : [];

    const existingMemories = Array.isArray(req.body?.existingMemories)
      ? req.body.existingMemories
          .filter((m: unknown): m is string => typeof m === 'string')
          .slice(0, 50)
          .map((m: string) => m.slice(0, 1400))
      : [];

    const mode: 'normal' | 'fast' | 'debate' =
      req.body?.mode === 'debate' ? 'debate' : req.body?.mode === 'fast' ? 'fast' : 'normal';
    const verdictExcerpt =
      typeof req.body?.verdictExcerpt === 'string'
        ? req.body.verdictExcerpt.trim().slice(0, 1500)
        : undefined;

    if (recentTurns.length === 0 && !verdictExcerpt && existingMemories.length <= 30) {
      res.json({
        newMemories: [],
        didConsolidate: false,
        modelUsed: 'skipped',
      });
      return;
    }

    const caller = await resolveCallerIdentity(req);
    if (caller.authFailed) {
      res.status(401).json({ error: caller.authError || 'Invalid or expired authentication token.' });
      return;
    }
    const now = Date.now();
    const recent = (evolveRateBuckets.get(caller.key) || []).filter((ts) => ts > now - RATE_WINDOW_MS);
    if (recent.length >= 20) {
      res.status(429).json({ error: 'Memory evolution rate limit reached briefly.' });
      return;
    }
    recent.push(now);
    evolveRateBuckets.set(caller.key, recent);

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const result = await reflectAndEvolveMemory({
        recentTurns,
        existingMemories,
        mode,
        verdictExcerpt,
        signal: abortController.signal,
      });
      res.json(result);
    } catch (err) {
      if (abortController.signal.aborted) return;
      res.status(503).json({ error: sanitizeFriendlyError(err) });
    }
  });

  // Dedicated generous per-caller sliding-window rate limit for neural TTS chunks (60/min)
  const ALLOWED_SPEAKER_IDS = new Set<CouncilMemberId>([
    'fast',
    'logic',
    'challenger',
    'verifier',
    'judge',
  ]);

  // Human-like Neural Text-to-Speech Endpoint (Gemini 3.8 TTS -> 24kHz WAV)
  app.post('/api/tts', async (req, res) => {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!rawText || rawText.length > 1500) {
      res.status(400).json({ error: 'Text must be between 1 and 1,500 characters.' });
      return;
    }

    const caller = await resolveCallerIdentity(req);
    if (caller.authFailed) {
      res.status(401).json({ error: caller.authError || 'Invalid or expired authentication token.' });
      return;
    }
    const now = Date.now();
    const recent = (ttsRateBuckets.get(caller.key) || []).filter((ts) => ts > now - 60_000);
    if (recent.length >= 60) {
      res.status(429).json({ error: 'Voice synthesis rate limit reached. Please wait a moment.' });
      return;
    }
    recent.push(now);
    ttsRateBuckets.set(caller.key, recent);

    const rawSpeaker = typeof req.body?.speakerId === 'string' ? req.body.speakerId.trim() : 'fast';
    const speakerId: CouncilMemberId = ALLOWED_SPEAKER_IDS.has(rawSpeaker as CouncilMemberId)
      ? (rawSpeaker as CouncilMemberId)
      : 'fast';

    const rawVoice = typeof req.body?.voiceName === 'string' ? req.body.voiceName.trim() : '';
    const voiceName: HumanVoiceName | undefined = ALLOWED_HUMAN_VOICES.has(rawVoice as HumanVoiceName)
      ? (rawVoice as HumanVoiceName)
      : undefined;

    const rawStyle = typeof req.body?.stylePreset === 'string' ? req.body.stylePreset.trim() : 'conversational';
    const stylePreset: VoiceStylePreset = ALLOWED_VOICE_STYLES.has(rawStyle as VoiceStylePreset)
      ? (rawStyle as VoiceStylePreset)
      : 'conversational';

    const pitchOffset =
      typeof req.body?.pitchOffset === 'number' && Number.isFinite(req.body.pitchOffset)
        ? Math.max(-0.4, Math.min(0.4, req.body.pitchOffset))
        : 0;

    try {
      const result = await synthesizeHumanSpeech({
        text: rawText,
        speakerId,
        voiceName,
        stylePreset,
        pitchOffset,
      });

      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('X-TTS-Voice', result.voiceName);
      res.setHeader('X-TTS-Model', result.modelUsed);
      res.send(result.wavBuffer);
    } catch (err) {
      res.status(503).json({ error: sanitizeFriendlyError(err) });
    }
  });

  const ALLOWED_IMAGE_ASPECTS = new Set<ImageAspectRatio>(['16:9', '1:1', '9:16', '4:3']);
  const ALLOWED_IMAGE_STYLES = new Set<ImageStylePreset>([
    'photorealistic',
    'cinematic',
    'studio-product',
    '3d-render',
    'anime-art',
    'diagram',
  ]);
  const ALLOWED_VIDEO_ASPECTS = new Set<VideoAspectRatio>(['16:9', '9:16']);
  const ALLOWED_VIDEO_MOTIONS = new Set<VideoMotionPreset>([
    'cinematic-pan',
    'smooth-tracking',
    'natural-handheld',
    'time-lapse',
  ]);

  // Serve cached HD image & MP4 binary assets with Range support (keeps Firestore mediaPayload ~54 chars)
  app.get('/api/media/assets/:assetId', (req, res) => {
    const resolved = resolveMediaAssetPath(req.params.assetId);
    if (!resolved) {
      res.status(404).json({ error: 'Media asset not found.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.setHeader('Accept-Ranges', 'bytes');

    if (req.query.download === '1') {
      const shortId = resolved.assetId.slice(0, 10);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="ultron-studio-${shortId}.${resolved.ext}"`,
      );
    }

    const rangeHeader = req.headers.range;
    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
      const start = startStr ? Math.max(0, Number.parseInt(startStr, 10)) : 0;
      const end = endStr
        ? Math.min(resolved.size - 1, Number.parseInt(endStr, 10))
        : resolved.size - 1;

      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= resolved.size) {
        res.status(416).setHeader('Content-Range', `bytes */${resolved.size}`).end();
        return;
      }

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${resolved.size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(resolved.filePath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(resolved.size));
    fs.createReadStream(resolved.filePath).pipe(res);
  });

  // Image & Diagram Creation Studio Endpoint (supports JSON and SSE progress streaming)
  app.post('/api/media/image', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const preferSvgDiagram = Boolean(req.body?.preferSvgDiagram);
    const rawAspect = typeof req.body?.aspectRatio === 'string' ? req.body.aspectRatio.trim() : '16:9';
    const aspectRatio: ImageAspectRatio = ALLOWED_IMAGE_ASPECTS.has(rawAspect as ImageAspectRatio)
      ? (rawAspect as ImageAspectRatio)
      : '16:9';
    const rawStyle = typeof req.body?.stylePreset === 'string' ? req.body.stylePreset.trim() : 'photorealistic';
    const stylePreset: ImageStylePreset = preferSvgDiagram
      ? 'diagram'
      : ALLOWED_IMAGE_STYLES.has(rawStyle as ImageStylePreset)
        ? (rawStyle as ImageStylePreset)
        : 'photorealistic';
    const autoEnhance = req.body?.autoEnhance !== false;
    const wantsStream =
      req.body?.stream === true ||
      (req.header('accept') || '').toLowerCase().includes('text/event-stream');

    if (!prompt || prompt.length > 4000) {
      res.status(400).json({ error: 'Image prompt must be between 1 and 4,000 characters.' });
      return;
    }

    const authz = await authorizeGenerationRequest(req);
    if (!authz.ok) {
      res.status(authz.status).json({ error: authz.error });
      return;
    }

    // Paid-key raster image generation is paused until the next version (free SVG Diagram mode remains available)
    const paidMediaPaused = process.env.ENABLE_PAID_MEDIA_STUDIO !== 'true';
    if (paidMediaPaused && stylePreset !== 'diagram') {
      const pausedPayload = {
        error: 'HD Image Generation is paused and coming soon in the next version. Free SVG Diagrams remain available.',
        message: 'HD Image Generation is paused and coming soon in the next version. Free SVG Diagrams remain available.',
        comingSoon: true,
        paused: true,
        tierRestricted: true,
        canDiagramFallback: true,
      };
      if (wantsStream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
        res.write(`event: error\ndata: ${JSON.stringify(pausedPayload)}\n\n`);
        res.end();
        return;
      }
      res.status(503).json(pausedPayload);
      return;
    }

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
      const stopKeepalive = attachSseKeepalive(res);

      const sendEvent = (event: string, data: unknown) => {
        if (!res.writableEnded) {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        }
      };

      try {
        const result = await generateStudioImage(prompt, {
          preferSvgDiagram,
          aspectRatio,
          stylePreset,
          autoEnhance,
          onProgress: (ev) => sendEvent('progress', ev),
        });
        sendEvent('done', result);
      } catch (err) {
        if (err instanceof MediaStudioError) {
          sendEvent('error', {
            message: err.message,
            tierRestricted: err.tierRestricted,
            enhancedPrompt: err.enhancedPrompt,
            canDiagramFallback: err.canDiagramFallback,
          });
        } else {
          sendEvent('error', {
            message: sanitizeFriendlyError(err),
            tierRestricted: false,
          });
        }
      } finally {
        stopKeepalive();
        if (!res.writableEnded) res.end();
      }
      return;
    }

    try {
      const result = await generateStudioImage(prompt, {
        preferSvgDiagram,
        aspectRatio,
        stylePreset,
        autoEnhance,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof MediaStudioError) {
        res.status(err.statusCode).json({
          error: err.message,
          tierRestricted: err.tierRestricted,
          enhancedPrompt: err.enhancedPrompt,
          canDiagramFallback: err.canDiagramFallback,
        });
        return;
      }
      res.status(503).json({ error: sanitizeFriendlyError(err) });
    }
  });

  // Video Creation Studio Endpoint (Omni Flash + async polling + SSE progress streaming)
  app.post('/api/media/video', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const rawAspect = typeof req.body?.aspectRatio === 'string' ? req.body.aspectRatio.trim() : '16:9';
    const aspectRatio: VideoAspectRatio = ALLOWED_VIDEO_ASPECTS.has(rawAspect as VideoAspectRatio)
      ? (rawAspect as VideoAspectRatio)
      : '16:9';
    const rawMotion =
      typeof req.body?.motionPreset === 'string' ? req.body.motionPreset.trim() : 'cinematic-pan';
    const motionPreset: VideoMotionPreset = ALLOWED_VIDEO_MOTIONS.has(rawMotion as VideoMotionPreset)
      ? (rawMotion as VideoMotionPreset)
      : 'cinematic-pan';
    const autoEnhance = req.body?.autoEnhance !== false;
    const wantsStream =
      req.body?.stream === true ||
      (req.header('accept') || '').toLowerCase().includes('text/event-stream');

    if (!prompt || prompt.length > 4000) {
      res.status(400).json({ error: 'Video prompt must be between 1 and 4,000 characters.' });
      return;
    }

    const authz = await authorizeGenerationRequest(req);
    if (!authz.ok) {
      res.status(authz.status).json({ error: authz.error });
      return;
    }

    // Paid-key AI video generation is paused until the next version
    const paidMediaPaused = process.env.ENABLE_PAID_MEDIA_STUDIO !== 'true';
    if (paidMediaPaused) {
      const pausedPayload = {
        error: 'AI Video Generation is paused and coming soon in the next version.',
        message: 'AI Video Generation is paused and coming soon in the next version.',
        comingSoon: true,
        paused: true,
        tierRestricted: true,
        canStoryboardFallback: false,
      };
      if (wantsStream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
        res.write(`event: error\ndata: ${JSON.stringify(pausedPayload)}\n\n`);
        res.end();
        return;
      }
      res.status(503).json(pausedPayload);
      return;
    }

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
      const stopKeepalive = attachSseKeepalive(res);

      const sendEvent = (event: string, data: unknown) => {
        if (!res.writableEnded) {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        }
      };

      try {
        const result = await generateStudioVideo(prompt, {
          aspectRatio,
          motionPreset,
          autoEnhance,
          onProgress: (ev) => sendEvent('progress', ev),
        });
        sendEvent('done', result);
      } catch (err) {
        if (err instanceof MediaStudioError) {
          sendEvent('error', {
            message: err.message,
            tierRestricted: err.tierRestricted,
            enhancedPrompt: err.enhancedPrompt,
            storyboardPrompt: err.storyboardPrompt,
            canStoryboardFallback: err.canStoryboardFallback,
          });
        } else {
          sendEvent('error', {
            message: sanitizeFriendlyError(err),
            tierRestricted: false,
          });
        }
      } finally {
        stopKeepalive();
        if (!res.writableEnded) res.end();
      }
      return;
    }

    try {
      const result = await generateStudioVideo(prompt, {
        aspectRatio,
        motionPreset,
        autoEnhance,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof MediaStudioError) {
        res.status(err.statusCode).json({
          error: err.message,
          tierRestricted: err.tierRestricted,
          enhancedPrompt: err.enhancedPrompt,
          storyboardPrompt: err.storyboardPrompt,
          canStoryboardFallback: err.canStoryboardFallback,
        });
        return;
      }
      res.status(503).json({ error: sanitizeFriendlyError(err) });
    }
  });

  // Dynamic GitHub Skill Loader Endpoint (SSRF-Hardened + Injection Scan)
  app.post('/api/fetch-skill', async (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!url || url.length > 500) {
      res.status(400).json({ error: 'Please provide a valid GitHub Markdown URL.' });
      return;
    }

    const caller = await resolveCallerIdentity(req);
    if (caller.authFailed) {
      res.status(401).json({ error: caller.authError || 'Invalid or expired authentication token.' });
      return;
    }

    try {
      const { text, finalUrl } = await safeFetchText(url, { githubOnly: true });
      const content = sanitizeMarkdownSkill(text);
      if (!content) {
        res.status(422).json({ error: 'The fetched GitHub file was empty.' });
        return;
      }

      const h1Match = content.match(/^#\s+(.+)$/m);
      const nameFromUrl = finalUrl.split('/').filter(Boolean).pop()?.replace(/\.md$/i, '') || 'GitHub Skill';
      const derivedName = (h1Match ? h1Match[1] : nameFromUrl).replace(/[*_`#]/g, '').trim().slice(0, 80);
      const injectionWarnings = analyzeSkillInjectionRisk(content);

      res.json({
        name: derivedName || 'GitHub Skill',
        sourceUrl: finalUrl,
        content,
        charCount: content.length,
        injectionWarnings,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch GitHub skill.';
      res.status(400).json({ error: message });
    }
  });

  // Web URL Reader Connector Endpoint (SSRF-Hardened)
  app.post('/api/fetch-url', async (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!url || url.length > 800) {
      res.status(400).json({ error: 'Please provide a valid public webpage URL.' });
      return;
    }

    const caller = await resolveCallerIdentity(req);
    if (caller.authFailed) {
      res.status(401).json({ error: caller.authError || 'Invalid or expired authentication token.' });
      return;
    }

    try {
      const { text, finalUrl, contentType } = await safeFetchText(url, { githubOnly: false });
      const isHtml = contentType.includes('text/html') || text.trimStart().startsWith('<');
      const parsed = isHtml
        ? stripHtmlToCleanText(text)
        : { title: new URL(finalUrl).hostname, content: text.slice(0, 18_000) };

      if (!parsed.content) {
        res.status(422).json({ error: 'No readable text could be extracted from this page.' });
        return;
      }

      res.json({
        title: parsed.title || new URL(finalUrl).hostname,
        url: finalUrl,
        content: parsed.content,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read webpage.';
      res.status(400).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ultron AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Ultron AI server:', err);
  process.exit(1);
});
