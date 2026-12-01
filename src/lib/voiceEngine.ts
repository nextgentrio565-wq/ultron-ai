import { jsPDF } from 'jspdf';
import type { CouncilMemberId, StudyPackData, ThinkingStep } from '../types/ultron';
import { sanitizeSpeechText } from './cleanText';
import { stripMentorBlocksForPlainText } from './mentorBlocks';

export const MIN_PLAYBACK_SPEED = 0.6;
export const MAX_PLAYBACK_SPEED = 1.4;
export const DEFAULT_PLAYBACK_SPEED = 1.0;

export type HumanVoiceName = 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';
export type VoiceStylePreset = 'conversational' | 'warm-calm' | 'expressive' | 'studio';
export type VoiceEngineMode = 'neural' | 'browser';

export interface VoiceStudioPrefs {
  engine: VoiceEngineMode;
  primaryVoice: HumanVoiceName;
  stylePreset: VoiceStylePreset;
}

export interface HumanVoiceOption {
  id: HumanVoiceName;
  label: string;
  tone: string;
  description: string;
}

export const HUMAN_VOICE_OPTIONS: HumanVoiceOption[] = [
  {
    id: 'Zephyr',
    label: 'Zephyr',
    tone: 'Warm & Natural',
    description: 'Relaxed, friendly everyday human conversation',
  },
  {
    id: 'Kore',
    label: 'Kore',
    tone: 'Clear & Expressive',
    description: 'Crisp, articulate voice with natural warmth',
  },
  {
    id: 'Puck',
    label: 'Puck',
    tone: 'Bright & Lively',
    description: 'Upbeat, energetic conversational presence',
  },
  {
    id: 'Charon',
    label: 'Charon',
    tone: 'Calm & Thoughtful',
    description: 'Measured, grounded human analytical tone',
  },
  {
    id: 'Fenrir',
    label: 'Fenrir',
    tone: 'Deep & Resonant',
    description: 'Warm, composed, studio-grade narrator voice',
  },
];

export interface VoiceStyleOption {
  id: VoiceStylePreset;
  label: string;
  hint: string;
}

export const VOICE_STYLE_OPTIONS: VoiceStyleOption[] = [
  { id: 'conversational', label: 'Natural Chat', hint: 'Warm & relaxed like a real person' },
  { id: 'warm-calm', label: 'Warm & Calm', hint: 'Unhurried, gentle mentor cadence' },
  { id: 'expressive', label: 'Expressive', hint: 'Lively inflection & natural energy' },
  { id: 'studio', label: 'Studio Host', hint: 'Clear, polished podcast delivery' },
];

const VOICE_STUDIO_PREFS_KEY = 'ultron_voice_studio_prefs_v1';

export const DEFAULT_VOICE_STUDIO_PREFS: VoiceStudioPrefs = {
  engine: 'neural',
  primaryVoice: 'Zephyr',
  stylePreset: 'conversational',
};

const VALID_HUMAN_VOICES = new Set<HumanVoiceName>(['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir']);
const VALID_VOICE_STYLES = new Set<VoiceStylePreset>([
  'conversational',
  'warm-calm',
  'expressive',
  'studio',
]);

export function getVoiceStudioPrefs(): VoiceStudioPrefs {
  if (typeof window === 'undefined') return DEFAULT_VOICE_STUDIO_PREFS;
  try {
    const raw = window.localStorage.getItem(VOICE_STUDIO_PREFS_KEY);
    if (!raw) return DEFAULT_VOICE_STUDIO_PREFS;
    const parsed = JSON.parse(raw) as Partial<VoiceStudioPrefs>;
    const engine: VoiceEngineMode = parsed.engine === 'browser' ? 'browser' : 'neural';
    const primaryVoice: HumanVoiceName =
      parsed.primaryVoice && VALID_HUMAN_VOICES.has(parsed.primaryVoice)
        ? parsed.primaryVoice
        : DEFAULT_VOICE_STUDIO_PREFS.primaryVoice;
    const stylePreset: VoiceStylePreset =
      parsed.stylePreset && VALID_VOICE_STYLES.has(parsed.stylePreset)
        ? parsed.stylePreset
        : DEFAULT_VOICE_STUDIO_PREFS.stylePreset;
    return { engine, primaryVoice, stylePreset };
  } catch {
    return DEFAULT_VOICE_STUDIO_PREFS;
  }
}

export function saveVoiceStudioPrefs(prefs: Partial<VoiceStudioPrefs>): VoiceStudioPrefs {
  const current = getVoiceStudioPrefs();
  const next: VoiceStudioPrefs = {
    engine: prefs.engine === 'browser' ? 'browser' : prefs.engine === 'neural' ? 'neural' : current.engine,
    primaryVoice:
      prefs.primaryVoice && VALID_HUMAN_VOICES.has(prefs.primaryVoice)
        ? prefs.primaryVoice
        : current.primaryVoice,
    stylePreset:
      prefs.stylePreset && VALID_VOICE_STYLES.has(prefs.stylePreset)
        ? prefs.stylePreset
        : current.stylePreset,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(VOICE_STUDIO_PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export interface VoiceTuning {
  playbackSpeed?: number;
  rateOffset?: number;
  pitchOffset?: number;
  voiceName?: HumanVoiceName;
  stylePreset?: VoiceStylePreset;
  engine?: VoiceEngineMode;
}

export function clampPlaybackSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return DEFAULT_PLAYBACK_SPEED;
  return Math.max(
    MIN_PLAYBACK_SPEED,
    Math.min(MAX_PLAYBACK_SPEED, Number(speed.toFixed(2))),
  );
}

export function rateOffsetToPlaybackSpeed(rateOffset: number): number {
  if (!Number.isFinite(rateOffset)) return DEFAULT_PLAYBACK_SPEED;
  return clampPlaybackSpeed(DEFAULT_PLAYBACK_SPEED + rateOffset);
}

export function playbackSpeedToRateOffset(playbackSpeed: number): number {
  const clamped = clampPlaybackSpeed(playbackSpeed);
  return Number((clamped - DEFAULT_PLAYBACK_SPEED).toFixed(2));
}

export function computeEffectiveVoiceRate(
  profileRate: number,
  tuning: VoiceTuning = {},
): number {
  const baseRate = Number.isFinite(profileRate) ? profileRate : 1.0;
  if (typeof tuning.playbackSpeed === 'number' && Number.isFinite(tuning.playbackSpeed)) {
    const speed = clampPlaybackSpeed(tuning.playbackSpeed);
    return Math.max(0.5, Math.min(2.0, Number((baseRate * speed).toFixed(2))));
  }
  const offset =
    typeof tuning.rateOffset === 'number' && Number.isFinite(tuning.rateOffset)
      ? tuning.rateOffset
      : 0;
  return Math.max(0.6, Math.min(1.6, Number((baseRate + offset).toFixed(2))));
}

interface VoiceProfile {
  label: string;
  neuralVoice: HumanVoiceName;
  neuralRoleHint: string;
  pitch: number;
  rate: number;
  preferredKeywords: string[];
}

export const VOICE_PROFILES: Record<CouncilMemberId, VoiceProfile> = {
  fast: {
    label: 'Ultron Human Voice',
    neuralVoice: 'Zephyr',
    neuralRoleHint: 'Warm & Natural',
    pitch: 1.0,
    rate: 1.0,
    preferredKeywords: [
      'Aria Online (Natural)',
      'Jenny Online (Natural)',
      'Guy Online (Natural)',
      'Natural',
      'Enhanced',
      'Premium',
      'Google US English',
      'Samantha',
      'Aria',
      'Jenny',
      'Google UK English Female',
      'English',
    ],
  },
  logic: {
    label: 'Logic Checker',
    neuralVoice: 'Charon',
    neuralRoleHint: 'Calm & Thoughtful',
    pitch: 1.0,
    rate: 1.0,
    preferredKeywords: [
      'Ryan Online (Natural)',
      'Guy Online (Natural)',
      'Natural',
      'Enhanced',
      'Daniel',
      'Google UK English Male',
      'Guy',
      'Alex',
      'English',
    ],
  },
  challenger: {
    label: 'Critical Challenger',
    neuralVoice: 'Puck',
    neuralRoleHint: 'Bright & Lively',
    pitch: 1.06,
    rate: 1.03,
    preferredKeywords: [
      'Sonia Online (Natural)',
      'Libby Online (Natural)',
      'Natural',
      'Enhanced',
      'Victoria',
      'Karen',
      'Google UK English Female',
      'Zira',
      'English',
    ],
  },
  verifier: {
    label: 'Fact & Code Verifier',
    neuralVoice: 'Kore',
    neuralRoleHint: 'Clear & Expressive',
    pitch: 0.96,
    rate: 1.0,
    preferredKeywords: [
      'Ava Online (Natural)',
      'Emma Online (Natural)',
      'Natural',
      'Enhanced',
      'Moira',
      'Rishi',
      'Google US English',
      'David',
      'English',
    ],
  },
  judge: {
    label: 'Final Judge (Ultron)',
    neuralVoice: 'Fenrir',
    neuralRoleHint: 'Deep & Resonant',
    pitch: 0.92,
    rate: 0.98,
    preferredKeywords: [
      'Andrew Online (Natural)',
      'Brian Online (Natural)',
      'Natural',
      'Enhanced',
      'Aaron',
      'Arthur',
      'Google UK English Male',
      'Daniel',
      'David',
    ],
  },
};

export function resolveNeuralVoiceForSpeaker(
  speakerId: CouncilMemberId,
  tuning?: VoiceTuning,
): HumanVoiceName {
  if (tuning?.voiceName && VALID_HUMAN_VOICES.has(tuning.voiceName)) {
    return tuning.voiceName;
  }
  const prefs = getVoiceStudioPrefs();
  if (speakerId === 'fast') {
    return prefs.primaryVoice;
  }
  return VOICE_PROFILES[speakerId]?.neuralVoice || prefs.primaryVoice;
}

// Cached browser voice list populated early via getVoices() + voiceschanged
let cachedVoices: SpeechSynthesisVoice[] = [];
let voicesListenerBound = false;

export function preloadVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return [];
  }

  const refresh = () => {
    try {
      const list = window.speechSynthesis.getVoices();
      if (list && list.length > 0) {
        cachedVoices = list;
      }
    } catch {
      // Ignore browser voice API quirks
    }
  };

  refresh();

  if (!voicesListenerBound) {
    voicesListenerBound = true;
    try {
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', refresh);
      } else {
        window.speechSynthesis.onvoiceschanged = refresh;
      }
    } catch {
      // Ignore if event listener binding isn't supported
    }
  }

  return cachedVoices;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  preloadVoices();
}

let unicodeWordCharRegex: RegExp | null = null;
try {
  unicodeWordCharRegex = new RegExp('[\\p{L}\\p{N}]', 'u');
} catch {
  unicodeWordCharRegex = null;
}

/**
 * Cleans speech-recognition transcripts by stripping zero-width characters,
 * stray leading/trailing apostrophes or punctuation artifacts, and returning
 * an empty string whenever no real words/digits were captured.
 */
export function sanitizeSpokenTranscript(raw: string): string {
  if (!raw) return '';

  const normalized = raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return '';

  const hasRealWord = unicodeWordCharRegex
    ? unicodeWordCharRegex.test(normalized)
    : /[a-zA-Z0-9]/.test(normalized);

  if (!hasRealWord) {
    return '';
  }

  const trimmed = normalized
    .replace(/^[\s'"‘’“”`´.,;:~\-_]+/, '')
    .replace(/(?:^|\s)['"‘’“”`´]+(?=\s|$)/g, ' ')
    .replace(/['"‘’“”`´`]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  const stillHasRealWord = unicodeWordCharRegex
    ? unicodeWordCharRegex.test(trimmed)
    : /[a-zA-Z0-9]/.test(trimmed);

  return stillHasRealWord ? trimmed : '';
}

/**
 * Converts Markdown/technical replies into smooth, natural spoken English prose
 * so human neural and browser TTS speak fluidly without emojis, raw tags, URLs, or formatting symbols.
 */
export function cleanTextForSpeech(raw: string): string {
  return sanitizeSpeechText(raw);
}

export const stripMarkdownForSpeech = cleanTextForSpeech;

/**
 * Splits text into sentence chunks sized for either low-latency browser TTS
 * or flowing multi-sentence neural human speech.
 */
function splitIntoSpeechChunks(text: string, mode: 'browser' | 'neural' = 'browser'): string[] {
  if (!text) return [];

  const firstMax = mode === 'neural' ? 210 : 185;
  const chunkMax = mode === 'neural' ? 520 : 210;
  const hardSentenceMax = mode === 'neural' ? 560 : 220;

  const rawSentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (rawSentences.length === 0) return [text];

  const chunks: string[] = [];
  let buffer = '';

  for (let i = 0; i < rawSentences.length; i++) {
    const sentence = rawSentences[i];

    // Keep the very first chunk concise so speech begins fast
    if (chunks.length === 0 && !buffer && sentence.length <= firstMax) {
      chunks.push(sentence);
      continue;
    }

    // Break overly long sentences cleanly on commas/clauses
    if (sentence.length > hardSentenceMax) {
      if (buffer) {
        chunks.push(buffer);
        buffer = '';
      }
      const clauses = sentence.split(/(?<=[,;:])\s+/);
      let clauseBuf = '';
      for (const clause of clauses) {
        if ((clauseBuf + ' ' + clause).trim().length <= chunkMax - 20) {
          clauseBuf = (clauseBuf + ' ' + clause).trim();
        } else {
          if (clauseBuf) chunks.push(clauseBuf);
          clauseBuf = clause;
        }
      }
      if (clauseBuf) chunks.push(clauseBuf);
      continue;
    }

    if (!buffer) {
      buffer = sentence;
    } else if ((buffer + ' ' + sentence).length <= chunkMax) {
      buffer = `${buffer} ${sentence}`;
    } else {
      chunks.push(buffer);
      buffer = sentence;
    }
  }

  if (buffer) {
    chunks.push(buffer);
  }

  return chunks;
}

function pickDistinctVoice(
  voices: SpeechSynthesisVoice[],
  speakerId: CouncilMemberId,
): SpeechSynthesisVoice | null {
  const available = voices.length > 0 ? voices : preloadVoices();
  if (!available.length) return null;

  const englishVoices = available.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool = englishVoices.length > 0 ? englishVoices : available;
  const profile = VOICE_PROFILES[speakerId];

  for (const kw of profile.preferredKeywords) {
    const found = pool.find((v) => v.name.toLowerCase().includes(kw.toLowerCase()));
    if (found) return found;
  }

  const indexMap: Record<CouncilMemberId, number> = {
    fast: 0,
    logic: 1,
    challenger: 2,
    verifier: 3,
    judge: 4,
  };
  return pool[indexMap[speakerId] % pool.length] || pool[0];
}

// --- Neural TTS Audio Playback State, LRU Cache & Cancellation ---
let activeQueueToken = 0;
let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioObjectUrl: string | null = null;
const activeAbortControllers = new Set<AbortController>();

const MAX_AUDIO_CACHE_ENTRIES = 24;
const neuralAudioCache = new Map<string, Blob>();

export function clearVoiceAudioCache(): void {
  neuralAudioCache.clear();
}

function getCachedAudio(key: string): Blob | undefined {
  const hit = neuralAudioCache.get(key);
  if (hit) {
    // Refresh LRU order
    neuralAudioCache.delete(key);
    neuralAudioCache.set(key, hit);
  }
  return hit;
}

function setCachedAudio(key: string, blob: Blob): void {
  if (neuralAudioCache.has(key)) {
    neuralAudioCache.delete(key);
  } else if (neuralAudioCache.size >= MAX_AUDIO_CACHE_ENTRIES) {
    const oldestKey = neuralAudioCache.keys().next().value;
    if (oldestKey) neuralAudioCache.delete(oldestKey);
  }
  neuralAudioCache.set(key, blob);
}

function getOrCreateTtsSessionHeader(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    const key = 'ultron_guest_session_v1';
    let id = window.localStorage.getItem(key);
    if (!id || !/^[a-zA-Z0-9_-]{6,80}$/.test(id)) {
      id = `sess_${Math.random().toString(36).slice(2, 12)}_${Date.now().toString(36)}`;
      window.localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return 'guest_voice';
  }
}

function releaseActiveAudio(): void {
  if (activeAudioEl) {
    try {
      activeAudioEl.onended = null;
      activeAudioEl.onerror = null;
      activeAudioEl.pause();
      activeAudioEl.removeAttribute('src');
      activeAudioEl.load();
    } catch {
      // Ignore cleanup quirks
    }
    activeAudioEl = null;
  }
  if (activeAudioObjectUrl) {
    try {
      URL.revokeObjectURL(activeAudioObjectUrl);
    } catch {
      // Ignore revoke errors
    }
    activeAudioObjectUrl = null;
  }
}

export function stopAllSpeech(): void {
  activeQueueToken++;

  for (const ctrl of activeAbortControllers) {
    try {
      ctrl.abort();
    } catch {
      // Ignore abort errors
    }
  }
  activeAbortControllers.clear();

  releaseActiveAudio();

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel errors in restricted iframes
    }
  }
}

interface SpeechQueueItem {
  speakerId: CouncilMemberId;
  turnId?: string;
  text: string;
}

function buildUtterance(
  text: string,
  speakerId: CouncilMemberId,
  tuning: VoiceTuning,
  voices: SpeechSynthesisVoice[],
): SpeechSynthesisUtterance {
  const profile = VOICE_PROFILES[speakerId];
  const utterance = new SpeechSynthesisUtterance(text);
  const chosen = pickDistinctVoice(voices, speakerId);
  if (chosen) {
    utterance.voice = chosen;
    utterance.lang = chosen.lang;
  } else {
    utterance.lang = 'en-US';
  }
  const pitchOffset =
    typeof tuning.pitchOffset === 'number' && Number.isFinite(tuning.pitchOffset)
      ? tuning.pitchOffset
      : 0;
  utterance.pitch = Math.max(0.5, Math.min(1.6, profile.pitch + pitchOffset));
  utterance.rate = computeEffectiveVoiceRate(profile.rate, tuning);
  return utterance;
}

async function fetchNeuralAudioBlob(
  item: SpeechQueueItem,
  tuning: VoiceTuning,
  token: number,
): Promise<Blob> {
  const prefs = getVoiceStudioPrefs();
  const voiceName = resolveNeuralVoiceForSpeaker(item.speakerId, tuning);
  const stylePreset =
    tuning.stylePreset && VALID_VOICE_STYLES.has(tuning.stylePreset)
      ? tuning.stylePreset
      : prefs.stylePreset;
  const pitchOffset =
    typeof tuning.pitchOffset === 'number' && Number.isFinite(tuning.pitchOffset)
      ? Number(tuning.pitchOffset.toFixed(2))
      : 0;

  const cacheKey = `${voiceName}|${stylePreset}|${item.speakerId}|${pitchOffset}|${item.text}`;
  const cached = getCachedAudio(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  activeAbortControllers.add(controller);

  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ultron-session': getOrCreateTtsSessionHeader(),
      },
      signal: controller.signal,
      body: JSON.stringify({
        text: item.text,
        speakerId: item.speakerId,
        voiceName,
        stylePreset,
        pitchOffset,
      }),
    });

    if (token !== activeQueueToken) {
      throw new DOMException('Speech canceled', 'AbortError');
    }

    if (!res.ok) {
      throw new Error(`TTS HTTP ${res.status}`);
    }

    const blob = await res.blob();
    if (!blob || blob.size < 44) {
      throw new Error('Empty audio payload');
    }

    const wavBlob = blob.type.includes('audio') ? blob : new Blob([blob], { type: 'audio/wav' });
    setCachedAudio(cacheKey, wavBlob);
    return wavBlob;
  } finally {
    activeAbortControllers.delete(controller);
  }
}

function playAudioBlob(
  blob: Blob,
  playbackRate: number,
  token: number,
  onStart?: () => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (token !== activeQueueToken) {
      resolve();
      return;
    }

    releaseActiveAudio();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url) as HTMLAudioElement & {
      preservesPitch?: boolean;
      mozPreservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };

    // Preserve natural human vocal pitch when adjusting playback speed (0.6x–1.4x)
    audio.preservesPitch = true;
    audio.mozPreservesPitch = true;
    audio.webkitPreservesPitch = true;
    audio.playbackRate = Math.max(0.5, Math.min(2.0, playbackRate));

    activeAudioEl = audio;
    activeAudioObjectUrl = url;

    audio.onended = () => {
      if (activeAudioEl === audio) {
        releaseActiveAudio();
      }
      resolve();
    };

    audio.onerror = () => {
      if (activeAudioEl === audio) {
        releaseActiveAudio();
      }
      reject(new Error('Audio element playback error'));
    };

    audio
      .play()
      .then(() => {
        if (token === activeQueueToken) {
          onStart?.();
        }
      })
      .catch((err) => {
        if (activeAudioEl === audio) {
          releaseActiveAudio();
        }
        reject(err);
      });
  });
}

function playQueueWithBrowserFallback(
  queue: SpeechQueueItem[],
  startIndex: number,
  tuning: VoiceTuning,
  token: number,
  callbacks: {
    onItemStart?: (item: SpeechQueueItem) => void;
    onComplete?: () => void;
  },
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    callbacks.onComplete?.();
    return;
  }

  const voices = preloadVoices();
  // Break larger neural chunks into browser-safe chunks so Chromium speechSynthesis never stalls
  const expanded: SpeechQueueItem[] = [];
  for (let i = startIndex; i < queue.length; i++) {
    const item = queue[i];
    const subChunks = splitIntoSpeechChunks(item.text, 'browser');
    for (const sub of subChunks) {
      expanded.push({ ...item, text: sub });
    }
  }

  if (expanded.length === 0) {
    callbacks.onComplete?.();
    return;
  }

  const playNext = (idx: number) => {
    if (token !== activeQueueToken) return;
    if (idx >= expanded.length) {
      callbacks.onComplete?.();
      return;
    }

    const item = expanded[idx];
    const utterance = buildUtterance(item.text, item.speakerId, tuning, voices);
    utterance.onstart = () => {
      if (token === activeQueueToken) {
        callbacks.onItemStart?.(item);
      }
    };
    utterance.onend = () => {
      if (token === activeQueueToken) playNext(idx + 1);
    };
    utterance.onerror = () => {
      if (token === activeQueueToken) playNext(idx + 1);
    };

    window.speechSynthesis.speak(utterance);
  };

  playNext(0);
}

async function playQueueWithNeuralEngine(
  queue: SpeechQueueItem[],
  tuning: VoiceTuning,
  token: number,
  callbacks: {
    onItemStart?: (item: SpeechQueueItem) => void;
    onComplete?: () => void;
  },
): Promise<void> {
  const effectiveSpeed = computeEffectiveVoiceRate(1.0, tuning);
  let prefetchedIndex = -1;
  let prefetchedPromise: Promise<Blob> | null = null;

  const requestChunk = (idx: number): Promise<Blob> => {
    if (idx === prefetchedIndex && prefetchedPromise) {
      const p = prefetchedPromise;
      prefetchedIndex = -1;
      prefetchedPromise = null;
      return p;
    }
    return fetchNeuralAudioBlob(queue[idx], tuning, token);
  };

  for (let i = 0; i < queue.length; i++) {
    if (token !== activeQueueToken) return;

    try {
      // Notify UI immediately when first speaker starts preparing so animations stay responsive
      if (i === 0) {
        callbacks.onItemStart?.(queue[i]);
      }

      const blob = await requestChunk(i);
      if (token !== activeQueueToken) return;

      // Lookahead-prefetch the next chunk in parallel while this chunk plays
      if (i + 1 < queue.length) {
        prefetchedIndex = i + 1;
        prefetchedPromise = fetchNeuralAudioBlob(queue[i + 1], tuning, token).catch(() => {
          // Handled cleanly when loop advances to i + 1
          return new Blob();
        });
      }

      await playAudioBlob(blob, effectiveSpeed, token, () => {
        callbacks.onItemStart?.(queue[i]);
      });
    } catch (err) {
      if (token !== activeQueueToken) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;

      // Seamless automatic fallback to browser speechSynthesis from the current chunk onward
      playQueueWithBrowserFallback(queue, i, tuning, token, callbacks);
      return;
    }
  }

  if (token === activeQueueToken) {
    callbacks.onComplete?.();
  }
}

export function speakSingleSegment(
  text: string,
  speakerId: CouncilMemberId,
  tuning: VoiceTuning = { playbackSpeed: DEFAULT_PLAYBACK_SPEED, rateOffset: 0, pitchOffset: 0 },
  callbacks?: { onStart?: () => void; onEnd?: () => void },
): void {
  if (typeof window === 'undefined') {
    callbacks?.onEnd?.();
    return;
  }

  stopAllSpeech();
  const token = activeQueueToken;
  const prefs = getVoiceStudioPrefs();
  const engine: VoiceEngineMode = tuning.engine || prefs.engine;
  const cleaned = cleanTextForSpeech(text).slice(0, 3800);
  const chunks = splitIntoSpeechChunks(cleaned, engine);

  if (chunks.length === 0) {
    callbacks?.onEnd?.();
    return;
  }

  const queue: SpeechQueueItem[] = chunks.map((chunk) => ({
    speakerId,
    text: chunk,
  }));

  let started = false;
  const handleItemStart = () => {
    if (token === activeQueueToken && !started) {
      started = true;
      callbacks?.onStart?.();
    }
  };
  const handleComplete = () => {
    if (token === activeQueueToken) {
      callbacks?.onEnd?.();
    }
  };

  if (engine === 'neural') {
    void playQueueWithNeuralEngine(queue, tuning, token, {
      onItemStart: handleItemStart,
      onComplete: handleComplete,
    });
  } else {
    playQueueWithBrowserFallback(queue, 0, tuning, token, {
      onItemStart: handleItemStart,
      onComplete: handleComplete,
    });
  }
}

export function speakCouncilSequence(params: {
  steps: ThinkingStep[];
  verdictText: string;
  includeDebate: boolean;
  isDebateMode: boolean;
  tuning: VoiceTuning;
  playbackSpeed?: number;
  onSpeakerChange: (speakerId: CouncilMemberId | null, turnId?: string | null) => void;
}): void {
  const effectiveTuning: VoiceTuning =
    typeof params.playbackSpeed === 'number'
      ? { ...params.tuning, playbackSpeed: params.playbackSpeed }
      : params.tuning;

  if (typeof window === 'undefined') {
    params.onSpeakerChange(null, null);
    return;
  }

  stopAllSpeech();
  const token = activeQueueToken;
  const prefs = getVoiceStudioPrefs();
  const engine: VoiceEngineMode = effectiveTuning.engine || prefs.engine;

  const queue: SpeechQueueItem[] = [];

  if (params.isDebateMode && params.includeDebate) {
    for (const step of params.steps) {
      const id = step.id || inferMemberId(step.role);
      if (id === 'judge') continue;
      const roundIntro =
        step.round === 2 && step.replyTo
          ? `${step.role}, replying to ${step.replyTo.replace(/^@/, '')}:`
          : `${step.role}:`;
      const spoken = cleanTextForSpeech(step.summary).slice(0, 750);
      if (spoken) {
        const stepChunks = splitIntoSpeechChunks(`${roundIntro} ${spoken}`, engine);
        for (const chunk of stepChunks) {
          queue.push({ speakerId: id, turnId: step.turnId, text: chunk });
        }
      }
    }
  }

  const verdictSpeaker: CouncilMemberId = params.isDebateMode ? 'judge' : 'fast';
  const verdictClean = cleanTextForSpeech(params.verdictText).slice(0, 3800);
  if (verdictClean) {
    const verdictFull = params.isDebateMode
      ? `Final Analyzer Verdict. ${verdictClean}`
      : verdictClean;
    const verdictChunks = splitIntoSpeechChunks(verdictFull, engine);
    for (const chunk of verdictChunks) {
      queue.push({
        speakerId: verdictSpeaker,
        turnId: params.isDebateMode ? 'final-judge' : 'fast',
        text: chunk,
      });
    }
  }

  if (queue.length === 0) {
    params.onSpeakerChange(null, null);
    return;
  }

  const handleItemStart = (item: SpeechQueueItem) => {
    if (token === activeQueueToken) {
      params.onSpeakerChange(item.speakerId, item.turnId || null);
    }
  };
  const handleComplete = () => {
    if (token === activeQueueToken) {
      params.onSpeakerChange(null, null);
    }
  };

  if (engine === 'neural') {
    void playQueueWithNeuralEngine(queue, effectiveTuning, token, {
      onItemStart: handleItemStart,
      onComplete: handleComplete,
    });
  } else {
    playQueueWithBrowserFallback(queue, 0, effectiveTuning, token, {
      onItemStart: handleItemStart,
      onComplete: handleComplete,
    });
  }
}

export function inferMemberId(role: string): CouncilMemberId {
  const lower = role.toLowerCase();
  if (lower.includes('logic')) return 'logic';
  if (lower.includes('challenger') || lower.includes('critical')) return 'challenger';
  if (lower.includes('verif') || lower.includes('fact')) return 'verifier';
  if (lower.includes('judge') || lower.includes('synth') || lower.includes('ultron')) return 'judge';
  return 'fast';
}

export function downloadMessageAsPdf(title: string, content: string): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(title.slice(0, 80) || 'Ultron AI Report', margin, 56);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`Generated by Ultron AI · ${new Date().toLocaleString()}`, margin, 74);

  doc.setDrawColor(226, 232, 240);
  doc.line(margin, 84, pageWidth - margin, 84);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);

  const plainBody = stripMentorBlocksForPlainText(content)
    .replace(/```[\w-]*\n?/g, '\n')
    .replace(/```/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1');

  const lines = doc.splitTextToSize(plainBody, maxWidth) as string[];
  let y = 108;
  for (const line of lines) {
    if (y > pageHeight - 54) {
      doc.addPage();
      y = 54;
    }
    doc.text(line, margin, y);
    y += 16;
  }

  doc.save(`ultron-ai-${Date.now()}.pdf`);
}

export function exportStudyPackToPdf(pack: StudyPackData): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 46;
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 50) {
      doc.addPage();
      y = 52;
    }
  };

  const addSectionHeader = (heading: string) => {
    ensureSpace(34);
    y += 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(15, 23, 42);
    doc.text(heading, margin, y);
    y += 6;
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y, pageWidth - margin, y);
    y += 16;
  };

  const addWrappedBody = (text: string, fontSize = 10.5, indent = 0, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(30, 41, 59);
    const clean = text
      .replace(/```[\w-]*\n?/g, '\n')
      .replace(/```/g, '\n')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/\$\$/g, '')
      .replace(/\$/g, '');
    const lines = doc.splitTextToSize(clean, maxWidth - indent) as string[];
    for (const line of lines) {
      ensureSpace(16);
      doc.text(line, margin + indent, y);
      y += fontSize + 4.5;
    }
  };

  // Header Banner
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(`Study Pack: ${pack.topic}`, maxWidth) as string[];
  for (const line of titleLines) {
    doc.text(line, margin, y);
    y += 22;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Level: ${pack.level}  ·  Generated by Ultron AI  ·  ${new Date().toLocaleDateString()}`, margin, y);
  y += 14;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);
  y += 18;

  if (pack.summary) {
    addSectionHeader('Executive Summary');
    addWrappedBody(pack.summary);
  }

  if (pack.keyPoints.length > 0) {
    addSectionHeader('High-Yield Key Points');
    pack.keyPoints.forEach((pt, idx) => {
      addWrappedBody(`${idx + 1}. ${pt}`, 10.5, 4);
      y += 2;
    });
  }

  if (pack.formulas.length > 0) {
    addSectionHeader('Core Formulas & Mental Models');
    pack.formulas.forEach((f) => {
      ensureSpace(44);
      addWrappedBody(`${f.label}: ${f.expression}`, 10.5, 4, true);
      if (f.note) addWrappedBody(f.note, 9.5, 12);
      y += 4;
    });
  }

  if (pack.revisionNotesMarkdown) {
    addSectionHeader('Structured Revision Notes');
    const plainNotes = pack.revisionNotesMarkdown.replace(/^#{1,6}\s+/gm, '\n');
    addWrappedBody(plainNotes, 10);
  }

  if (pack.mcqs.length > 0) {
    addSectionHeader('Practice Multiple-Choice Questions');
    pack.mcqs.forEach((q, idx) => {
      ensureSpace(72);
      addWrappedBody(`Q${idx + 1}. ${q.question}`, 10.5, 0, true);
      q.options.forEach((opt, optIdx) => {
        const letter = String.fromCharCode(65 + optIdx);
        addWrappedBody(`${letter}) ${opt}`, 10, 14);
      });
      y += 6;
    });

    addSectionHeader('Answer Key & Explanations');
    pack.mcqs.forEach((q, idx) => {
      const letter = String.fromCharCode(65 + q.correctIndex);
      const correctText = q.options[q.correctIndex] || '';
      addWrappedBody(`Q${idx + 1}: ${letter}) ${correctText}`, 10, 0, true);
      if (q.explanation) {
        addWrappedBody(q.explanation, 9.5, 12);
      }
      y += 4;
    });
  }

  const slug = pack.topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'study-pack';
  doc.save(`ultron-study-pack-${slug}.pdf`);
}

