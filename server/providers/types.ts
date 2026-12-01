import type { ConversationTurnInput, GroundedCitation } from '../contextBudget.ts';

export type ProviderId =
  | 'openai'
  | 'gemini'
  | 'anthropic'
  | 'perplexity'
  | 'deepseek'
  | 'grok'
  | 'groq'
  | 'openrouter';

export type TaskKind =
  | 'normal'
  | 'fast'
  | 'code'
  | 'reasoning'
  | 'grounded_search'
  | 'canvas'
  | 'debate_proposer'
  | 'debate_challenger'
  | 'debate_analyst'
  | 'debate_judge';

export type ProviderErrorCode =
  | 'not_configured'
  | 'auth_error'
  | 'rate_limit'
  | 'server_error'
  | 'timeout'
  | 'aborted'
  | 'bad_request'
  | 'empty_response'
  | 'network_error';

export class ProviderError extends Error {
  readonly provider: ProviderId;
  readonly code: ProviderErrorCode;
  readonly status?: number;
  readonly retryable: boolean;
  readonly rateLimited: boolean;
  readonly authFailed: boolean;
  readonly timedOut: boolean;

  constructor(options: {
    provider: ProviderId;
    message: string;
    code: ProviderErrorCode;
    status?: number;
    retryable: boolean;
    rateLimited?: boolean;
    authFailed?: boolean;
    timedOut?: boolean;
    cause?: unknown;
  }) {
    super(options.message);
    this.name = 'ProviderError';
    this.provider = options.provider;
    this.code = options.code;
    this.status = options.status;
    this.retryable = options.retryable;
    this.rateLimited = Boolean(options.rateLimited || options.code === 'rate_limit');
    this.authFailed = Boolean(options.authFailed || options.code === 'auth_error');
    this.timedOut = Boolean(options.timedOut || options.code === 'timeout');
    if (options.cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = options.cause;
    }
  }
}

export interface UnifiedChatRequest {
  model: string;
  systemInstruction: string;
  history: ConversationTurnInput[];
  prompt: string;
  maxTokens?: number;
  lowLatency?: boolean;
  useWebSearch?: boolean;
  signal: AbortSignal;
}

export type UnifiedStreamEvent =
  | { type: 'delta'; text: string; fullText: string }
  | { type: 'reasoning'; text: string }
  | { type: 'citations'; citations: GroundedCitation[] }
  | {
      type: 'done';
      fullText: string;
      citations: GroundedCitation[];
      provider: ProviderId;
      model: string;
    };

export interface ProviderStreamCallbacks {
  onDelta?: (piece: string, fullText: string) => void;
  onReasoning?: (piece: string) => void;
  onCitations?: (citations: GroundedCitation[]) => void;
  onEvent?: (event: UnifiedStreamEvent) => void;
}

export interface ProviderStreamResult {
  text: string;
  citations: GroundedCitation[];
  provider: ProviderId;
  model: string;
}

export interface LLMProviderAdapter {
  readonly id: ProviderId;
  readonly displayName: string;
  readonly defaultModel: string;
  readonly supportsWebSearch: boolean;
  isConfigured(): boolean;
  streamChat(
    request: UnifiedChatRequest,
    callbacks?: ProviderStreamCallbacks,
  ): Promise<ProviderStreamResult>;
}

export type ProviderAvailabilityMap = Record<ProviderId, boolean>;

export interface ProviderHealthSnapshot {
  provider: ProviderId;
  configured: boolean;
  consecutiveFailures: number;
  cooldownUntil: number;
  coolingDown: boolean;
  lastError?: string;
  lastSuccessAt?: number;
}

export interface ProviderRouteCandidate {
  provider: ProviderId;
  model: string;
  label: string;
  isFallback: boolean;
  timeoutMs: number;
  fastFailOnRateLimit?: boolean;
  lowLatency?: boolean;
  useWebSearch?: boolean;
  systemInstructionSuffix?: string;
  maxTokens?: number;
}

export interface RouteExecutionResult {
  result: ProviderStreamResult;
  candidate: ProviderRouteCandidate;
  label: string;
  isFallback: boolean;
  attemptedProviders: ProviderId[];
}

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;
