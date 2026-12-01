import { createDefaultAdapters } from './adapters.ts';
import {
  LLMProviderAdapter,
  ProviderAvailabilityMap,
  ProviderError,
  ProviderHealthSnapshot,
  ProviderId,
  ProviderRouteCandidate,
  ProviderStreamCallbacks,
  RouteExecutionResult,
  TaskKind,
  UnifiedChatRequest,
} from './types.ts';

export const ROUTER_TIMEOUTS = {
  DEFAULT_ATTEMPT_MS: 14_000,
  SECONDARY_PROVIDER_MS: 6_500,
  DEBATE_ROUND1_MS: 8_500,
  DEBATE_ROUND2_MS: 7_500,
  DEBATE_JUDGE_MS: 14_000,
};

const RATE_LIMIT_COOLDOWN_MS = 20_000;
const AUTH_ERROR_COOLDOWN_MS = 60_000;
const SERVER_ERROR_COOLDOWN_MS = 15_000;
const DEFAULT_RETRY_BACKOFFS_MS = [450, 1200];

const PROPOSER_FALLBACK_PERSONA =
  '\n[PERSONA: GEMINI FIRST-PRINCIPLES ARCHITECT] Take a decisive, structured systems-thinking stance focused on clarity, elegance, and primary architecture.';
const CHALLENGER_FALLBACK_PERSONA =
  '\n[PERSONA: GEMINI RED-TEAM SKEPTIC] Be sharply adversarial and contrarian: expose fragile assumptions, hidden failure modes, and second-order costs.';
const ANALYST_FALLBACK_PERSONA =
  '\n[PERSONA: GEMINI EMPIRICAL ANALYST] Anchor exclusively on concrete numbers, measurable benchmarks, real-world constraints, and code/factual verification.';

interface ProviderHealthState {
  consecutiveFailures: number;
  cooldownUntil: number;
  lastError?: string;
  lastSuccessAt?: number;
}

export interface RoutePlanOptions {
  enableWebGrounding?: boolean;
  roundTimeoutMs?: number;
  maxTokens?: number;
}

export interface RouteExecutionOptions extends RoutePlanOptions {
  parentSignal?: AbortSignal;
  onBeforeRetryOrFallback?: () => void;
  onDelta?: (
    piece: string,
    fullText: string,
    meta: { candidate: ProviderRouteCandidate; label: string; isFallback: boolean },
  ) => void;
  onReasoning?: (piece: string, meta: { candidate: ProviderRouteCandidate }) => void;
  onCitations?: ProviderStreamCallbacks['onCitations'];
  retryBackoffsMs?: number[];
}

export interface ModelRouterOptions {
  adapters?: Record<ProviderId, LLMProviderAdapter>;
  now?: () => number;
  retryBackoffsMs?: number[];
}

async function runWithAttemptTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  parentSignal?: AbortSignal,
): Promise<T> {
  if (parentSignal?.aborted) {
    throw new Error('Request aborted by client');
  }

  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });

  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await Promise.race([
      fn(controller.signal),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener(
          'abort',
          () => {
            reject(
              new Error(
                parentSignal?.aborted
                  ? 'Request aborted by client'
                  : `Request timed out after ${timeoutMs}ms`,
              ),
            );
          },
          { once: true },
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

export class ModelRouter {
  private readonly adapters: Record<ProviderId, LLMProviderAdapter>;
  private readonly health = new Map<ProviderId, ProviderHealthState>();
  private readonly now: () => number;
  private readonly defaultRetryBackoffsMs: number[];

  constructor(options?: ModelRouterOptions) {
    this.adapters = options?.adapters ?? createDefaultAdapters();
    this.now = options?.now ?? (() => Date.now());
    this.defaultRetryBackoffsMs = options?.retryBackoffsMs ?? DEFAULT_RETRY_BACKOFFS_MS;
  }

  getAdapter(provider: ProviderId): LLMProviderAdapter {
    return this.adapters[provider];
  }

  getAvailability(): ProviderAvailabilityMap {
    return {
      gemini: this.adapters.gemini.isConfigured(),
      openai: this.adapters.openai.isConfigured(),
      anthropic: this.adapters.anthropic.isConfigured(),
      perplexity: this.adapters.perplexity.isConfigured(),
      deepseek: this.adapters.deepseek.isConfigured(),
      grok: this.adapters.grok.isConfigured(),
      groq: this.adapters.groq.isConfigured(),
      openrouter: this.adapters.openrouter.isConfigured(),
    };
  }

  getHealthSnapshots(): ProviderHealthSnapshot[] {
    const current = this.now();
    return (Object.keys(this.adapters) as ProviderId[]).map((provider) => {
      const state = this.health.get(provider);
      const cooldownUntil = state?.cooldownUntil ?? 0;
      return {
        provider,
        configured: this.adapters[provider].isConfigured(),
        consecutiveFailures: state?.consecutiveFailures ?? 0,
        cooldownUntil,
        coolingDown: cooldownUntil > current,
        lastError: state?.lastError,
        lastSuccessAt: state?.lastSuccessAt,
      };
    });
  }

  isCoolingDown(provider: ProviderId): boolean {
    const state = this.health.get(provider);
    return Boolean(state && state.cooldownUntil > this.now());
  }

  recordSuccess(provider: ProviderId): void {
    this.health.set(provider, {
      consecutiveFailures: 0,
      cooldownUntil: 0,
      lastSuccessAt: this.now(),
    });
  }

  recordFailure(provider: ProviderId, err: unknown): void {
    const prev = this.health.get(provider) ?? { consecutiveFailures: 0, cooldownUntil: 0 };
    const consecutiveFailures = prev.consecutiveFailures + 1;
    const now = this.now();
    let cooldownUntil = prev.cooldownUntil;

    if (err instanceof ProviderError) {
      if (err.rateLimited) {
        cooldownUntil = Math.max(cooldownUntil, now + RATE_LIMIT_COOLDOWN_MS);
      } else if (err.authFailed) {
        cooldownUntil = Math.max(cooldownUntil, now + AUTH_ERROR_COOLDOWN_MS);
      } else if (err.code === 'server_error' || err.timedOut || err.code === 'network_error') {
        if (consecutiveFailures >= 2) {
          cooldownUntil = Math.max(cooldownUntil, now + SERVER_ERROR_COOLDOWN_MS);
        }
      }
    } else if (consecutiveFailures >= 2) {
      cooldownUntil = Math.max(cooldownUntil, now + SERVER_ERROR_COOLDOWN_MS);
    }

    this.health.set(provider, {
      consecutiveFailures,
      cooldownUntil,
      lastError: err instanceof Error ? err.message : String(err),
      lastSuccessAt: prev.lastSuccessAt,
    });
  }

  resetHealth(): void {
    this.health.clear();
  }

  /**
   * Builds an ordered list of configured, health-prioritized candidates for a given task.
   * Unconfigured providers are dynamically skipped; cooling-down providers are demoted to the tail
   * so healthy providers run first while preserving last-resort continuity.
   */
  selectCandidates(
    taskKind: TaskKind,
    options: RoutePlanOptions = {},
  ): ProviderRouteCandidate[] {
    const rawPlan = this.buildRawPlan(taskKind, options);
    const configured = rawPlan.filter((c) => this.adapters[c.provider]?.isConfigured());
    if (configured.length === 0) return [];

    const healthy: ProviderRouteCandidate[] = [];
    const cooling: ProviderRouteCandidate[] = [];

    for (const candidate of configured) {
      if (this.isCoolingDown(candidate.provider)) {
        cooling.push(candidate);
      } else {
        healthy.push(candidate);
      }
    }

    const ordered = [...healthy, ...cooling];
    return ordered.map((candidate, index) => ({
      ...candidate,
      isFallback: index === 0 ? candidate.isFallback && healthy.length === 0 : true,
    }));
  }

  private buildRawPlan(
    taskKind: TaskKind,
    options: RoutePlanOptions,
  ): ProviderRouteCandidate[] {
    const roundMs = options.roundTimeoutMs ?? ROUTER_TIMEOUTS.DEBATE_ROUND1_MS;
    const openaiModel = this.adapters.openai.defaultModel;
    const anthropicModel = this.adapters.anthropic.defaultModel;
    const perplexityModel = this.adapters.perplexity.defaultModel;
    const deepseekModel = this.adapters.deepseek.defaultModel;
    const grokModel = this.adapters.grok.defaultModel;

    switch (taskKind) {
      case 'grounded_search':
        return [
          {
            provider: 'perplexity',
            model: perplexityModel,
            label: `${perplexityModel} (Perplexity Web Grounded)`,
            isFallback: false,
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
            useWebSearch: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            label: 'gemini-4-hydrogen (Web Grounded)',
            isFallback: false,
            timeoutMs: 24_000,
            lowLatency: false,
            useWebSearch: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite (Web Grounded Fallback)',
            isFallback: true,
            timeoutMs: 18_000,
            lowLatency: false,
            useWebSearch: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            label: 'gemini-4-hydrogen (Direct Fallback)',
            isFallback: true,
            timeoutMs: 18_000,
            lowLatency: true,
            useWebSearch: false,
          },
          {
            provider: 'openai',
            model: openaiModel,
            label: `${openaiModel} (OpenAI Fallback)`,
            isFallback: true,
            timeoutMs: 14_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'grok',
            model: grokModel,
            label: `${grokModel} (Grok Fallback)`,
            isFallback: true,
            timeoutMs: 12_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b (Groq Fallback)',
            isFallback: true,
            timeoutMs: ROUTER_TIMEOUTS.SECONDARY_PROVIDER_MS,
            fastFailOnRateLimit: true,
          },
        ];

      case 'canvas':
        return [
          {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            label: 'gemini-4-hydrogen (Live Canvas)',
            isFallback: false,
            timeoutMs: 32_000,
            lowLatency: false,
          },
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic Live Canvas)`,
            isFallback: false,
            timeoutMs: 28_000,
            fastFailOnRateLimit: true,
            maxTokens: 8192,
          },
          {
            provider: 'openai',
            model: openaiModel,
            label: `${openaiModel} (OpenAI Live Canvas)`,
            isFallback: true,
            timeoutMs: 24_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'deepseek',
            model: deepseekModel,
            label: `${deepseekModel} (DeepSeek Live Canvas)`,
            isFallback: true,
            timeoutMs: 24_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite (Live Canvas Fallback)',
            isFallback: true,
            timeoutMs: 24_000,
            lowLatency: false,
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b (Groq Fallback)',
            isFallback: true,
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
        ];

      case 'code':
        return [
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic Code Specialist)`,
            isFallback: false,
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
            maxTokens: 4096,
          },
          {
            provider: 'deepseek',
            model: deepseekModel,
            label: `${deepseekModel} (DeepSeek Code Specialist)`,
            isFallback: false,
            timeoutMs: 20_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'openai',
            model: openaiModel,
            label: `${openaiModel} (OpenAI Code Specialist)`,
            isFallback: false,
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            label: 'gemini-4-hydrogen (Ultron Mentor)',
            isFallback: false,
            timeoutMs: 20_000,
            lowLatency: true,
          },
          {
            provider: 'grok',
            model: grokModel,
            label: `${grokModel} (Grok Fallback)`,
            isFallback: true,
            timeoutMs: 14_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite (Gemini Fallback)',
            isFallback: true,
            timeoutMs: 18_000,
            lowLatency: false,
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b (Groq Fallback)',
            isFallback: true,
            timeoutMs: ROUTER_TIMEOUTS.SECONDARY_PROVIDER_MS,
            fastFailOnRateLimit: true,
          },
        ];

      case 'reasoning':
        return [
          {
            provider: 'deepseek',
            model: deepseekModel,
            label: `${deepseekModel} (DeepSeek Reasoning)`,
            isFallback: false,
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic Reasoning)`,
            isFallback: false,
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
            maxTokens: 4096,
          },
          {
            provider: 'openai',
            model: openaiModel,
            label: `${openaiModel} (OpenAI Reasoning)`,
            isFallback: false,
            timeoutMs: 20_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            label: 'gemini-4-hydrogen (Ultron Mentor)',
            isFallback: false,
            timeoutMs: 20_000,
            lowLatency: true,
          },
          {
            provider: 'grok',
            model: grokModel,
            label: `${grokModel} (Grok Fallback)`,
            isFallback: true,
            timeoutMs: 14_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite (Gemini Fallback)',
            isFallback: true,
            timeoutMs: 18_000,
            lowLatency: false,
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b (Groq Fallback)',
            isFallback: true,
            timeoutMs: ROUTER_TIMEOUTS.SECONDARY_PROVIDER_MS,
            fastFailOnRateLimit: true,
          },
        ];

      case 'fast':
        return [
          {
            provider: 'groq',
            model: 'openai/gpt-oss-20b',
            label: 'openai/gpt-oss-20b (Groq Fast)',
            isFallback: false,
            timeoutMs: ROUTER_TIMEOUTS.SECONDARY_PROVIDER_MS,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite (Fast Fallback)',
            isFallback: true,
            timeoutMs: 16_000,
            lowLatency: true,
          },
          {
            provider: 'openai',
            model: openaiModel,
            label: `${openaiModel} (OpenAI Fast Fallback)`,
            isFallback: true,
            timeoutMs: 12_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'grok',
            model: grokModel,
            label: `${grokModel} (Grok Fast Fallback)`,
            isFallback: true,
            timeoutMs: 12_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            label: 'gemini-4-hydrogen (Gemini Fallback)',
            isFallback: true,
            timeoutMs: 18_000,
            lowLatency: true,
          },
        ];

      case 'debate_proposer':
        return [
          {
            provider: 'openai',
            model: openaiModel,
            label: `${openaiModel} (OpenAI Proposer)`,
            isFallback: false,
            timeoutMs: roundMs,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b (Groq)',
            isFallback: false,
            timeoutMs: ROUTER_TIMEOUTS.SECONDARY_PROVIDER_MS,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic Proposer)`,
            isFallback: true,
            timeoutMs: roundMs,
            fastFailOnRateLimit: true,
            maxTokens: 1024,
          },
          {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            label: 'gemini-4-hydrogen (Architect Persona Fallback)',
            isFallback: true,
            timeoutMs: roundMs,
            fastFailOnRateLimit: true,
            lowLatency: true,
            systemInstructionSuffix: PROPOSER_FALLBACK_PERSONA,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite (Architect Persona Fallback)',
            isFallback: true,
            timeoutMs: roundMs,
            lowLatency: false,
            systemInstructionSuffix: PROPOSER_FALLBACK_PERSONA,
          },
        ];

      case 'debate_challenger':
        return [
          {
            provider: 'grok',
            model: grokModel,
            label: `${grokModel} (Grok Challenger)`,
            isFallback: false,
            timeoutMs: roundMs,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic Challenger)`,
            isFallback: false,
            timeoutMs: roundMs,
            fastFailOnRateLimit: true,
            maxTokens: 1024,
          },
          {
            provider: 'openrouter',
            model: 'nvidia/nemotron-3-ultra-550b-a55b:free',
            label: 'nvidia/nemotron-3-ultra-550b-a55b:free (OpenRouter)',
            isFallback: false,
            timeoutMs: ROUTER_TIMEOUTS.SECONDARY_PROVIDER_MS,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'llama-3.3-70b-versatile',
            label: 'llama-3.3-70b-versatile (Groq Fallback)',
            isFallback: true,
            timeoutMs: ROUTER_TIMEOUTS.SECONDARY_PROVIDER_MS,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite (Skeptic Persona Fallback)',
            isFallback: true,
            timeoutMs: roundMs,
            fastFailOnRateLimit: true,
            lowLatency: false,
            systemInstructionSuffix: CHALLENGER_FALLBACK_PERSONA,
          },
          {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            label: 'gemini-4-hydrogen (Skeptic Persona Fallback)',
            isFallback: true,
            timeoutMs: roundMs,
            lowLatency: true,
            systemInstructionSuffix: CHALLENGER_FALLBACK_PERSONA,
          },
        ];

      case 'debate_analyst':
        if (options.enableWebGrounding) {
          return [
            {
              provider: 'perplexity',
              model: perplexityModel,
              label: `${perplexityModel} (Perplexity Grounded Analyst)`,
              isFallback: false,
              timeoutMs: Math.max(roundMs, 11_000),
              fastFailOnRateLimit: true,
              useWebSearch: true,
            },
            {
              provider: 'gemini',
              model: 'gemini-4-hydrogen',
              label: 'gemini-4-hydrogen (Grounded Analyst)',
              isFallback: false,
              timeoutMs: Math.max(roundMs, 11_000),
              fastFailOnRateLimit: true,
              lowLatency: true,
              useWebSearch: true,
              systemInstructionSuffix: ANALYST_FALLBACK_PERSONA,
            },
            {
              provider: 'deepseek',
              model: deepseekModel,
              label: `${deepseekModel} (DeepSeek Analyst Fallback)`,
              isFallback: true,
              timeoutMs: roundMs,
              fastFailOnRateLimit: true,
            },
            {
              provider: 'gemini',
              model: 'gemini-3.1-flash-lite',
              label: 'gemini-3.1-flash-lite (Analyst Persona Fallback)',
              isFallback: true,
              timeoutMs: roundMs,
              lowLatency: false,
              systemInstructionSuffix: ANALYST_FALLBACK_PERSONA,
            },
          ];
        }
        return [
          {
            provider: 'deepseek',
            model: deepseekModel,
            label: `${deepseekModel} (DeepSeek Analyst)`,
            isFallback: false,
            timeoutMs: roundMs,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'qwen/qwen3.8-27b',
            label: 'qwen/qwen3.8-27b (Groq)',
            isFallback: false,
            timeoutMs: ROUTER_TIMEOUTS.SECONDARY_PROVIDER_MS,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            label: 'gemini-4-hydrogen (Analyst Persona Fallback)',
            isFallback: true,
            timeoutMs: roundMs,
            fastFailOnRateLimit: true,
            lowLatency: true,
            systemInstructionSuffix: ANALYST_FALLBACK_PERSONA,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite (Analyst Persona Fallback)',
            isFallback: true,
            timeoutMs: roundMs,
            lowLatency: false,
            systemInstructionSuffix: ANALYST_FALLBACK_PERSONA,
          },
        ];

      case 'debate_judge':
        return [
          {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            label: options.enableWebGrounding
              ? 'gemini-4-hydrogen (Grounded Synthesizer)'
              : 'gemini-4-hydrogen (Synthesizer)',
            isFallback: false,
            timeoutMs: ROUTER_TIMEOUTS.DEBATE_JUDGE_MS,
            fastFailOnRateLimit: true,
            lowLatency: !options.enableWebGrounding,
            useWebSearch: Boolean(options.enableWebGrounding),
          },
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic Synthesizer)`,
            isFallback: true,
            timeoutMs: ROUTER_TIMEOUTS.DEBATE_JUDGE_MS,
            fastFailOnRateLimit: true,
            maxTokens: 4096,
          },
          {
            provider: 'openai',
            model: openaiModel,
            label: `${openaiModel} (OpenAI Synthesizer)`,
            isFallback: true,
            timeoutMs: ROUTER_TIMEOUTS.DEBATE_JUDGE_MS,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite (Synthesizer Fallback)',
            isFallback: true,
            timeoutMs: ROUTER_TIMEOUTS.DEBATE_JUDGE_MS,
            lowLatency: false,
            useWebSearch: Boolean(options.enableWebGrounding),
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b (Groq Synthesizer Fallback)',
            isFallback: true,
            timeoutMs: Math.min(ROUTER_TIMEOUTS.DEBATE_JUDGE_MS, 9_500),
            fastFailOnRateLimit: true,
          },
        ];

      case 'normal':
      default:
        return [
          {
            provider: 'gemini',
            model: 'gemini-4-hydrogen',
            label: 'gemini-4-hydrogen (Ultron Mentor)',
            isFallback: false,
            timeoutMs: 20_000,
            lowLatency: true,
          },
          {
            provider: 'openai',
            model: openaiModel,
            label: `${openaiModel} (OpenAI Fallback)`,
            isFallback: true,
            timeoutMs: 16_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic Fallback)`,
            isFallback: true,
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
            maxTokens: 4096,
          },
          {
            provider: 'grok',
            model: grokModel,
            label: `${grokModel} (Grok Fallback)`,
            isFallback: true,
            timeoutMs: 14_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'deepseek',
            model: deepseekModel,
            label: `${deepseekModel} (DeepSeek Fallback)`,
            isFallback: true,
            timeoutMs: 16_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite (Gemini Fallback)',
            isFallback: true,
            timeoutMs: 18_000,
            lowLatency: false,
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-20b',
            label: 'openai/gpt-oss-20b (Groq Fallback)',
            isFallback: true,
            timeoutMs: ROUTER_TIMEOUTS.SECONDARY_PROVIDER_MS,
            fastFailOnRateLimit: true,
          },
        ];
    }
  }

  /**
   * Executes a task across its ordered configured candidates with per-attempt timeouts,
   * health/cooldown tracking, cancellation support, and clean retry/fallback resets.
   */
  async executeTask(
    taskKind: TaskKind,
    baseRequest: Omit<UnifiedChatRequest, 'model' | 'signal' | 'lowLatency' | 'useWebSearch'>,
    options: RouteExecutionOptions = {},
  ): Promise<RouteExecutionResult> {
    const candidates = this.selectCandidates(taskKind, options);
    if (candidates.length === 0) {
      throw new ProviderError({
        provider: 'gemini',
        code: 'not_configured',
        retryable: false,
        message: 'No AI providers are configured. Add at least one provider API key in server secrets.',
      });
    }

    const backoffs = options.retryBackoffsMs ?? this.defaultRetryBackoffsMs;
    const attemptedProviders: ProviderId[] = [];
    let lastError: unknown = new Error('No AI providers available');

    for (const candidate of candidates) {
      if (options.parentSignal?.aborted) {
        throw new Error('Request aborted by client');
      }

      const adapter = this.adapters[candidate.provider];
      const maxAttempts = candidate.fastFailOnRateLimit ? 1 : backoffs.length + 1;
      const effectiveTimeout = candidate.timeoutMs || ROUTER_TIMEOUTS.DEFAULT_ATTEMPT_MS;

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        if (attempt === 0) {
          attemptedProviders.push(candidate.provider);
        }

        const systemInstruction = candidate.systemInstructionSuffix
          ? `${baseRequest.systemInstruction}${candidate.systemInstructionSuffix}`
          : baseRequest.systemInstruction;

        try {
          const result = await runWithAttemptTimeout(
            (signal) =>
              adapter.streamChat(
                {
                  model: candidate.model,
                  systemInstruction,
                  history: baseRequest.history,
                  prompt: baseRequest.prompt,
                  maxTokens: candidate.maxTokens ?? options.maxTokens ?? baseRequest.maxTokens,
                  lowLatency: candidate.lowLatency,
                  useWebSearch: candidate.useWebSearch,
                  signal,
                },
                {
                  onDelta: options.onDelta
                    ? (piece, fullText) =>
                        options.onDelta?.(piece, fullText, {
                          candidate,
                          label: candidate.label,
                          isFallback: candidate.isFallback,
                        })
                    : undefined,
                  onReasoning: options.onReasoning
                    ? (piece) => options.onReasoning?.(piece, { candidate })
                    : undefined,
                  onCitations: options.onCitations,
                },
              ),
            effectiveTimeout,
            options.parentSignal,
          );

          this.recordSuccess(candidate.provider);
          return {
            result,
            candidate,
            label: candidate.label,
            isFallback: candidate.isFallback,
            attemptedProviders,
          };
        } catch (err) {
          lastError = err;
          options.onBeforeRetryOrFallback?.();

          if (options.parentSignal?.aborted) {
            throw err;
          }

          this.recordFailure(candidate.provider, err);

          const isRetryable =
            err instanceof ProviderError
              ? err.retryable && !err.rateLimited
              : !String(err).toLowerCase().includes('401') &&
                !String(err).toLowerCase().includes('403') &&
                !String(err).toLowerCase().includes('429') &&
                !String(err).toLowerCase().includes('404');

          const canRetry = !candidate.fastFailOnRateLimit && isRetryable && attempt < backoffs.length;
          if (!canRetry) {
            break;
          }

          const delayMs = backoffs[attempt] ?? 450;
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    }

    throw lastError;
  }
}
