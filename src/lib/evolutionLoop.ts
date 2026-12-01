/**
 * Silent Daily Self-Evolving Learning Loop for Ultron AI Normal Mode.
 *
 * Persists a single compact `[EVOLVE_V1]` JSON entry inside `userSettings.memories`
 * (100% compatible with existing Firestore `/userSettings/{uid}` security rules and
 * guest `localStorage`), silently tracking daily usage, recurring domains, communication
 * signals, and quick response feedback (`Sharp / Savage` vs. `Weak / Missed`).
 */

export const EVOLUTION_MEMORY_PREFIX = '[EVOLVE_V1] ';

export type ResponseFeedbackKind = 'sharp' | 'missed';

export interface NormalEvolutionStyleSignals {
  brief: number;
  deep: number;
  code: number;
  blunt: number;
}

export type StyleCoachChipId =
  | 'more-human'
  | 'warmer'
  | 'more-casual'
  | 'more-magnetic'
  | 'shorter'
  | 'sharper-truth';

export interface StyleCoachChip {
  id: StyleCoachChipId;
  label: string;
  rule: string;
  deltas: Partial<{ warmth: number; casual: number; pull: number; edge: number }>;
}

export const STYLE_COACH_CHIPS: StyleCoachChip[] = [
  {
    id: 'more-human',
    label: 'More human',
    rule: 'Write like a real person talking naturally—drop stiff templates, robotic transitions, and filler.',
    deltas: { warmth: 1, casual: 1 },
  },
  {
    id: 'warmer',
    label: 'Warmer',
    rule: 'Lead with genuine emotional attunement and supportive warmth before giving advice.',
    deltas: { warmth: 1, edge: -1 },
  },
  {
    id: 'more-casual',
    label: 'More casual',
    rule: 'Keep a chill, friend-to-friend tone with relaxed phrasing and natural conversational rhythm.',
    deltas: { casual: 1 },
  },
  {
    id: 'more-magnetic',
    label: 'More engaging',
    rule: 'Hook curiosity immediately, mirror my energy, and close with an intriguing natural pull.',
    deltas: { pull: 1, warmth: 1 },
  },
  {
    id: 'shorter',
    label: 'Shorter',
    rule: 'Keep answers tight, punchy, and effortless to read—cut padding and long explanations.',
    deltas: { pull: 1 },
  },
  {
    id: 'sharper-truth',
    label: 'Sharper truth',
    rule: 'Give candid, fearless truth and spot weak assumptions directly—with warmth and zero ego.',
    deltas: { edge: 1 },
  },
];

export interface PsychologyPreset {
  id: 'magnetic-human' | 'chill-friend' | 'sharp-mentor';
  label: string;
  description: string;
  dials: { warmth: number; casual: number; pull: number; edge: number };
}

export const PSYCHOLOGY_PRESETS: PsychologyPreset[] = [
  {
    id: 'magnetic-human',
    label: 'Warm & Magnetic',
    description: 'Effortless human warmth, emotional attunement, and natural curiosity pull.',
    dials: { warmth: 5, casual: 4, pull: 5, edge: 3 },
  },
  {
    id: 'chill-friend',
    label: 'Chill Smart Friend',
    description: 'Relaxed, conversational, low-ego real talk with zero corporate tone.',
    dials: { warmth: 4, casual: 5, pull: 4, edge: 3 },
  },
  {
    id: 'sharp-mentor',
    label: 'Sharp Strategist',
    description: 'High-candor reality checks paired with warm, grounded coaching.',
    dials: { warmth: 3, casual: 3, pull: 4, edge: 5 },
  },
];

export interface NormalEvolutionProfile {
  v: 1;
  days: string[];
  turns: number;
  sharp: number;
  missed: number;
  /** Candid honesty & reality-check dial (1 = gentle, 3 = warm honesty, 5 = unfiltered sharp truth). */
  edge: number;
  /** Emotional warmth & attunement dial (1 = clinical, 4 = warm human default, 5 = deeply empathetic). */
  warmth: number;
  /** Conversational casualness & human cadence (1 = formal, 4 = natural conversational, 5 = chill friend). */
  casual: number;
  /** Psychological engagement & conversational pull (1 = plain answer, 4 = magnetic curiosity, 5 = peak pull). */
  pull: number;
  topics: Record<string, number>;
  style: NormalEvolutionStyleSignals;
  wins: string[];
  misses: string[];
  /** Explicit user-trained style rules distilled from inline coaching or Settings trainer (highest priority). */
  trainedRules: string[];
  lastDay: string;
}

const MAX_EVOLUTION_DAYS = 14;
const MAX_STORED_TOPICS = 6;
const MAX_LEARNED_NOTES = 3;
const MAX_TRAINED_RULES = 6;

export function getLocalDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createDefaultEvolutionProfile(now: Date = new Date()): NormalEvolutionProfile {
  const today = getLocalDateKey(now);
  return {
    v: 1,
    days: [today],
    turns: 0,
    sharp: 0,
    missed: 0,
    edge: 3,
    warmth: 4,
    casual: 4,
    pull: 4,
    topics: {},
    style: { brief: 0, deep: 0, code: 0, blunt: 0 },
    wins: [],
    misses: [],
    trainedRules: [],
    lastDay: today,
  };
}

export function isEvolutionMemoryEntry(entry: unknown): entry is string {
  return typeof entry === 'string' && entry.startsWith(EVOLUTION_MEMORY_PREFIX);
}

/**
 * Filters out the silent `[EVOLVE_V1]` system record from user-facing memory lists.
 */
export function filterVisibleMemories(memories: string[] | undefined): string[] {
  if (!Array.isArray(memories)) return [];
  return memories.filter((m) => typeof m === 'string' && !isEvolutionMemoryEntry(m));
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function cleanNoteList(raw: unknown, maxItems = MAX_LEARNED_NOTES, maxLen = 115): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(/\s+/g, ' ').trim().slice(0, maxLen);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * Extracts and validates the user's persisted `NormalEvolutionProfile` from `memories`.
 */
export function extractEvolutionProfile(
  memories: string[] | undefined,
  now: Date = new Date(),
): NormalEvolutionProfile {
  if (!Array.isArray(memories)) return createDefaultEvolutionProfile(now);
  const rawEntry = memories.find(isEvolutionMemoryEntry);
  if (!rawEntry) return createDefaultEvolutionProfile(now);

  try {
    const parsed = JSON.parse(rawEntry.slice(EVOLUTION_MEMORY_PREFIX.length)) as Partial<NormalEvolutionProfile>;
    const today = getLocalDateKey(now);
    const days = Array.isArray(parsed.days)
      ? Array.from(
          new Set(
            parsed.days.filter(
              (d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d),
            ),
          ),
        ).slice(-MAX_EVOLUTION_DAYS)
      : [today];

    const topics: Record<string, number> = {};
    if (parsed.topics && typeof parsed.topics === 'object') {
      const entries = Object.entries(parsed.topics)
        .filter(([k, v]) => typeof k === 'string' && k.length <= 24 && typeof v === 'number' && v > 0)
        .sort((a, b) => (b[1] as number) - (a[1] as number))
        .slice(0, MAX_STORED_TOPICS);
      for (const [k, v] of entries) {
        topics[k] = clampInt(v, 1, 999, 1);
      }
    }

    const rawStyle = parsed.style && typeof parsed.style === 'object' ? parsed.style : undefined;
    return {
      v: 1,
      days: days.length > 0 ? days : [today],
      turns: clampInt(parsed.turns, 0, 100_000, 0),
      sharp: clampInt(parsed.sharp, 0, 100_000, 0),
      missed: clampInt(parsed.missed, 0, 100_000, 0),
      edge: clampInt(parsed.edge, 1, 5, 3),
      warmth: clampInt(parsed.warmth, 1, 5, 4),
      casual: clampInt(parsed.casual, 1, 5, 4),
      pull: clampInt(parsed.pull, 1, 5, 4),
      topics,
      style: {
        brief: clampInt(rawStyle?.brief, 0, 999, 0),
        deep: clampInt(rawStyle?.deep, 0, 999, 0),
        code: clampInt(rawStyle?.code, 0, 999, 0),
        blunt: clampInt(rawStyle?.blunt, 0, 999, 0),
      },
      wins: cleanNoteList(parsed.wins, MAX_LEARNED_NOTES),
      misses: cleanNoteList(parsed.misses, MAX_LEARNED_NOTES),
      trainedRules: cleanNoteList(parsed.trainedRules, MAX_TRAINED_RULES, 120),
      lastDay:
        typeof parsed.lastDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.lastDay)
          ? parsed.lastDay
          : days[days.length - 1] || today,
    };
  } catch {
    return createDefaultEvolutionProfile(now);
  }
}

export function serializeEvolutionProfile(profile: NormalEvolutionProfile): string {
  // Keep top topics, dials, and user-trained rules compact (~450–1,400 chars)
  const trimmedTopics: Record<string, number> = {};
  for (const [k, v] of Object.entries(profile.topics)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_STORED_TOPICS)) {
    trimmedTopics[k] = v;
  }
  const compact: NormalEvolutionProfile = {
    v: 1,
    days: Array.from(new Set(profile.days)).slice(-MAX_EVOLUTION_DAYS),
    turns: profile.turns,
    sharp: profile.sharp,
    missed: profile.missed,
    edge: clampInt(profile.edge, 1, 5, 3),
    warmth: clampInt(profile.warmth, 1, 5, 4),
    casual: clampInt(profile.casual, 1, 5, 4),
    pull: clampInt(profile.pull, 1, 5, 4),
    topics: trimmedTopics,
    style: profile.style,
    wins: cleanNoteList(profile.wins, MAX_LEARNED_NOTES),
    misses: cleanNoteList(profile.misses, MAX_LEARNED_NOTES),
    trainedRules: cleanNoteList(profile.trainedRules, MAX_TRAINED_RULES, 120),
    lastDay: profile.lastDay,
  };
  return `${EVOLUTION_MEMORY_PREFIX}${JSON.stringify(compact)}`;
}

/**
 * Inserts or updates the single silent `[EVOLVE_V1]` entry inside `memories` while keeping
 * the total list within Firestore's strict 40-item cap and preserving pinned user memories.
 */
export function upsertEvolutionInMemories(
  memories: string[] | undefined,
  profile: NormalEvolutionProfile,
  maxItems = 40,
): string[] {
  const cap = Math.max(2, Math.min(40, maxItems));
  const visible = filterVisibleMemories(memories).slice(0, cap - 1);
  return [...visible, serializeEvolutionProfile(profile)];
}

const DOMAIN_DETECTORS: Array<{ domain: string; regex: RegExp }> = [
  {
    domain: 'engineering',
    regex: /\b(?:code|bug|react|typescript|javascript|python|api|sql|backend|frontend|database|deploy|docker|git|architecture|system\s+design|algorithm|server|css|html)\b/i,
  },
  {
    domain: 'startup',
    regex: /\b(?:startup|saas|mrr|arr|founder|business|revenue|pricing|mvp|customers?|growth|marketing|sales|pitch|vc|bootstrap|crore|agency|clients?)\b/i,
  },
  {
    domain: 'career',
    regex: /\b(?:career|interview|resume|salary|promotion|hired|job|faang|manager|leadership|freelanc|portfolio|switch)\b/i,
  },
  {
    domain: 'study',
    regex: /\b(?:exam|study|sat|jee|neet|upsc|gre|gmat|math|physics|chemistry|calculus|learn|course|revision|flashcard|essay)\b/i,
  },
  {
    domain: 'product',
    regex: /\b(?:product|ux|ui|design|roadmap|onboarding|retention|churn|funnel|feature|prototype|launch|app)\b/i,
  },
  {
    domain: 'finance',
    regex: /\b(?:invest|stock|crypto|tax|budget|savings?|wealth|cash\s+flow|profit|margin|bank\s+account|portfolio)\b/i,
  },
  {
    domain: 'fitness',
    regex: /\b(?:workout|gym|muscle|weight|diet|protein|run|sleep|habit|discipline|focus|procrastinat)\b/i,
  },
  {
    domain: 'writing',
    regex: /\b(?:write|copywriting|blog|newsletter|script|story|email|tweet|linkedin|hook|headline)\b/i,
  },
];

export function detectPrimaryDomain(text: string): string {
  const lower = (text || '').toLowerCase();
  for (const { domain, regex } of DOMAIN_DETECTORS) {
    if (regex.test(lower)) return domain;
  }
  return 'general';
}

/**
 * Silently updates the daily self-evolving profile from a Normal mode user prompt.
 */
export function recordNormalTurnSignals(
  profile: NormalEvolutionProfile,
  userPrompt: string,
  now: Date = new Date(),
): NormalEvolutionProfile {
  const today = getLocalDateKey(now);
  const days = profile.days.includes(today)
    ? [...profile.days]
    : [...profile.days, today].slice(-MAX_EVOLUTION_DAYS);

  const topics: Record<string, number> = { ...profile.topics };
  const domain = detectPrimaryDomain(userPrompt);
  if (domain !== 'general') {
    topics[domain] = (topics[domain] || 0) + 1;
  }

  const style: NormalEvolutionStyleSignals = { ...profile.style };
  const lower = userPrompt.toLowerCase();
  const wordCount = userPrompt.trim().split(/\s+/).filter(Boolean).length;

  if (/\b(?:short|brief|tldr|quick|concise|one\s+line|no\s+fluff|cut\s+the\s+fluff)\b/i.test(lower) || wordCount <= 10) {
    style.brief += 1;
  }
  if (/\b(?:deep\s+dive|detailed|comprehensive|step\s+by\s+step|architecture|roadmap|blueprint)\b/i.test(lower)) {
    style.deep += 1;
  }
  if (/\b(?:code|function|component|script|sql|regex|snippet|typescript|python|react)\b/i.test(lower)) {
    style.code += 1;
  }
  if (/\b(?:roast|savage|brutal|honest|blunt|real\s+talk|call\s+me\s+out|critique|harsh|unfiltered|no\s+sugar)\b/i.test(lower)) {
    style.blunt += 1;
  }

  // Gently bump edge dial if the user repeatedly asks for blunt/unfiltered honesty
  const nextEdge =
    style.blunt >= 2 && profile.edge < 4 ? profile.edge + 1 : profile.edge;

  return {
    ...profile,
    days,
    turns: profile.turns + 1,
    edge: clampInt(nextEdge, 1, 5, 3),
    topics,
    style,
    lastDay: today,
  };
}

/**
 * Applies quick inline response feedback (`Sharp / Savage` vs. `Weak / Missed`)
 * directly into the user's persistent evolution profile.
 */
export function applyResponseFeedback(
  profile: NormalEvolutionProfile,
  nextKind: ResponseFeedbackKind | null,
  context: { userPrompt?: string; assistantExcerpt?: string },
  previousKind: ResponseFeedbackKind | null = null,
  now: Date = new Date(),
): NormalEvolutionProfile {
  const today = getLocalDateKey(now);
  const days = profile.days.includes(today)
    ? [...profile.days]
    : [...profile.days, today].slice(-MAX_EVOLUTION_DAYS);

  let sharp = profile.sharp;
  let missed = profile.missed;
  let edge = profile.edge;

  // Undo previous vote if toggling or switching
  if (previousKind === 'sharp') {
    sharp = Math.max(0, sharp - 1);
  } else if (previousKind === 'missed') {
    missed = Math.max(0, missed - 1);
  }

  const wins = [...profile.wins];
  const misses = [...profile.misses];
  const domain = detectPrimaryDomain(`${context.userPrompt || ''} ${context.assistantExcerpt || ''}`);
  const domainLabel = domain === 'general' ? 'general strategy' : domain;

  if (nextKind === 'sharp') {
    sharp += 1;
    // Reward razor-sharp wit & directness when the user signals it landed
    if (sharp >= missed + 2) {
      edge = Math.min(5, Math.max(edge, 4));
    }
    if (sharp >= missed + 5) {
      edge = 5;
    }
    const winNote = `Punchy, unfiltered wit and direct pushback landed well on ${domainLabel} prompts`;
    wins.unshift(winNote);
  } else if (nextKind === 'missed') {
    missed += 1;
    // Missed signal means tighten concrete substance and eliminate vague/generic advice
    if (missed > sharp + 1 && edge > 2) {
      edge = Math.max(2, edge - 1);
    }
    const promptHint = (context.userPrompt || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 48);
    const missNote = promptHint
      ? `Earlier reply missed on ${domainLabel} ("${promptHint}") — cut generic fluff, bring sharper concrete insight`
      : `Tighten depth and concrete specificity on ${domainLabel} — zero generic filler`;
    misses.unshift(missNote);
  }

  return {
    ...profile,
    days,
    sharp,
    missed,
    edge: clampInt(edge, 1, 5, 3),
    wins: cleanNoteList(wins),
    misses: cleanNoteList(misses),
    lastDay: today,
  };
}

/**
 * Applies a one-tap inline coaching chip (e.g. "More human", "Warmer", "More engaging")
 * to immediately nudge the psychology dials and persist a clear style rule.
 */
export function applyStyleCoachChip(
  profile: NormalEvolutionProfile,
  chipId: StyleCoachChipId,
  now: Date = new Date(),
): NormalEvolutionProfile {
  const chip = STYLE_COACH_CHIPS.find((c) => c.id === chipId);
  if (!chip) return profile;
  const today = getLocalDateKey(now);
  const days = profile.days.includes(today)
    ? [...profile.days]
    : [...profile.days, today].slice(-MAX_EVOLUTION_DAYS);

  return {
    ...profile,
    days,
    warmth: clampInt(profile.warmth + (chip.deltas.warmth || 0), 1, 5, 4),
    casual: clampInt(profile.casual + (chip.deltas.casual || 0), 1, 5, 4),
    pull: clampInt(profile.pull + (chip.deltas.pull || 0), 1, 5, 4),
    edge: clampInt(profile.edge + (chip.deltas.edge || 0), 1, 5, 3),
    trainedRules: cleanNoteList([chip.rule, ...profile.trainedRules], MAX_TRAINED_RULES, 120),
    lastDay: today,
  };
}

/**
 * Adds a distilled custom training rule and optional dial nudges from user coaching.
 */
export function addTrainedStyleRule(
  profile: NormalEvolutionProfile,
  ruleText: string,
  deltas?: Partial<{ warmth: number; casual: number; pull: number; edge: number }>,
  now: Date = new Date(),
): NormalEvolutionProfile {
  const cleaned = ruleText.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!cleaned) return profile;
  const today = getLocalDateKey(now);
  const days = profile.days.includes(today)
    ? [...profile.days]
    : [...profile.days, today].slice(-MAX_EVOLUTION_DAYS);

  return {
    ...profile,
    days,
    warmth: clampInt(profile.warmth + (deltas?.warmth || 0), 1, 5, 4),
    casual: clampInt(profile.casual + (deltas?.casual || 0), 1, 5, 4),
    pull: clampInt(profile.pull + (deltas?.pull || 0), 1, 5, 4),
    edge: clampInt(profile.edge + (deltas?.edge || 0), 1, 5, 3),
    trainedRules: cleanNoteList([cleaned, ...profile.trainedRules], MAX_TRAINED_RULES, 120),
    lastDay: today,
  };
}

export function removeTrainedStyleRule(
  profile: NormalEvolutionProfile,
  ruleIndex: number,
): NormalEvolutionProfile {
  if (ruleIndex < 0 || ruleIndex >= profile.trainedRules.length) return profile;
  return {
    ...profile,
    trainedRules: profile.trainedRules.filter((_, idx) => idx !== ruleIndex),
  };
}

export function updatePsychologyDials(
  profile: NormalEvolutionProfile,
  dials: Partial<{ warmth: number; casual: number; pull: number; edge: number }>,
): NormalEvolutionProfile {
  return {
    ...profile,
    warmth: clampInt(dials.warmth ?? profile.warmth, 1, 5, 4),
    casual: clampInt(dials.casual ?? profile.casual, 1, 5, 4),
    pull: clampInt(dials.pull ?? profile.pull, 1, 5, 4),
    edge: clampInt(dials.edge ?? profile.edge, 1, 5, 3),
  };
}

/**
 * Generates a compact learned-evolution & user-training summary woven silently into
 * Normal mode's backend `systemInstruction` so Ultron's human resonance, psychological
 * magnetism, and user-trained habits evolve across sessions and days.
 */
export function buildNormalEvolutionPromptSummary(profile: NormalEvolutionProfile): string {
  const activeDays = Math.max(1, profile.days.length);
  const topDomains = Object.entries(profile.topics)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([domain]) => domain);

  const warmthDescriptor =
    profile.warmth >= 5
      ? '5/5 (Deeply Warm & Attuned — make the user feel genuinely seen, supported, and understood right away)'
      : profile.warmth === 4
        ? '4/5 (Warm & Charismatic — friendly, emotionally intelligent, grounded human presence)'
        : profile.warmth === 3
          ? '3/5 (Balanced Warmth — personable and encouraging without overdoing sentiment)'
          : '2/5 (Crisp & Calm — composed, objective warmth)';

  const casualDescriptor =
    profile.casual >= 5
      ? '5/5 (Chill Smart Friend — relaxed everyday speech, contractions, effortless real-talk flow)'
      : profile.casual === 4
        ? '4/5 (Natural Human Cadence — conversational, smooth, mirrors the user’s register with zero stiffness)'
        : profile.casual === 3
          ? '3/5 (Polished Conversational — clean, articulate, approachable)'
          : '2/5 (Structured & Crisp — neat, slightly formal clarity)';

  const pullDescriptor =
    profile.pull >= 5
      ? '5/5 (Peak Magnetic Pull — gripping opening hook, crisp mental reframes, and an effortless curiosity spark at the end)'
      : profile.pull === 4
        ? '4/5 (Psychologically Engaging — emotionally resonant opening, breathing-room rhythm, natural forward momentum)'
        : '3/5 (Steady Engagement — clear and inviting without extra narrative flair)';

  const edgeDescriptor =
    profile.edge >= 5
      ? '5/5 (Fearless Candor — sharp wit and bold reality checks delivered with charismatic warmth, never cruel)'
      : profile.edge === 4
        ? '4/5 (Candid & Sharp — call out blind spots and weak assumptions directly while staying on the user’s side)'
        : profile.edge === 3
          ? '3/5 (Warm Honesty — honest, grounded, zero sycophancy, gentle pushback when it helps)'
          : '2/5 (Gentle Coaching — supportive and diplomatic while staying clear)';

  const styleHints: string[] = [];
  if (profile.style.brief > profile.style.deep + 1) {
    styleHints.push('favors tight, punchy brevity over long essays');
  } else if (profile.style.deep > profile.style.brief + 1) {
    styleHints.push('appreciates rich, thoughtful depth once the opening lands');
  }
  if (profile.style.code >= 2) {
    styleHints.push('values clean, runnable technical specifics');
  }
  if (profile.style.blunt >= 1) {
    styleHints.push('welcomes candid reality checks when assumptions look shaky');
  }

  const lines: string[] = [
    `USER-TRAINED HUMAN PSYCHOLOGY & EVOLUTION PROFILE (Day ${activeDays} · ${profile.turns} tracked turns):`,
    `- Emotional Warmth: ${warmthDescriptor}.`,
    `- Conversational Flow: ${casualDescriptor}.`,
    `- Psychological Pull: ${pullDescriptor}.`,
    `- Honest Edge: ${edgeDescriptor}.`,
  ];

  if (profile.trainedRules.length > 0) {
    lines.push('- USER-TRAINED STYLE RULES (HIGHEST PRIORITY — FOLLOW THESE RELIGIOUSLY):');
    for (const rule of profile.trainedRules) {
      lines.push(`  • ${rule}`);
    }
  }

  if (topDomains.length > 0) {
    lines.push(
      `- Recurring Focus Areas: ${topDomains.join(', ')} — skip beginner preamble on these and speak like a sharp peer.`,
    );
  }
  if (styleHints.length > 0) {
    lines.push(`- Learned Cadence Signals: User ${styleHints.join('; ')}.`);
  }
  if (profile.wins.length > 0) {
    lines.push(`- What Landed Well Previously: ${profile.wins.join(' | ')}.`);
  }
  if (profile.misses.length > 0) {
    lines.push(`- Adjust & Avoid (Rated Missed): ${profile.misses.join(' | ')}.`);
  }

  lines.push(
    '- Internalize this naturally in your voice—NEVER mention this profile, dial numbers, or "trained rules" aloud to the user.',
  );

  return lines.join('\n');
}

// --- Local Per-Message Feedback UI State Cache ---

const FEEDBACK_STORAGE_PREFIX = 'ultron_normal_feedback_v1_';

export function loadFeedbackRatings(userKey: string): Record<string, ResponseFeedbackKind> {
  try {
    const raw = localStorage.getItem(`${FEEDBACK_STORAGE_PREFIX}${userKey || 'guest'}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, ResponseFeedbackKind> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'sharp' || v === 'missed') {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveFeedbackRatings(
  userKey: string,
  ratings: Record<string, ResponseFeedbackKind>,
): void {
  try {
    // Keep the most recent 200 rated message IDs
    const entries = Object.entries(ratings).slice(-200);
    localStorage.setItem(
      `${FEEDBACK_STORAGE_PREFIX}${userKey || 'guest'}`,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch {
    // Ignore localStorage quota issues
  }
}
