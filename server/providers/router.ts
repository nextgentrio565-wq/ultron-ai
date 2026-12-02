import { createDefaultAdapters } from './adapters.ts';
import {
  type ModelRegistry,
  type ModelRegistryEntry,
  buildCapabilityMatrix,
  defaultModelRegistry,
  getTaskCapabilityRequirements,
} from './modelRegistry.ts';
import {
  type CapabilityKey,
  type ExecutionTelemetryRecord,
  type LLMProviderAdapter,
  type ModelPerformanceStats,
  type ProviderConfigurationState,
  ProviderError,
  type ProviderErrorCode,
  type ProviderHealthSnapshot,
  type ProviderId,
  type ProviderOperationalState,
  type ProviderStreamCallbacks,
  type ProviderStreamResult,
  type RejectedCandidateTrace,
  type RoutingDecisionTrace,
  type TaskKind,
  type UltronWorkloadKind,
  type UnifiedChatRequest,
  resolveEffectiveCapability,
} from './types.ts';

export interface RouteCandidate {
  provider: ProviderId;
  model: string;
  label: string;
  useWebSearch?: boolean;
  lowLatency?: boolean;
  timeoutMs: number;
  fastFailOnRateLimit: boolean;
}

export interface RouteExecutionResult {
  result: ProviderStreamResult;
  label: string;
  isFallback: boolean;
  fallbackUsed: boolean;
  provider: ProviderId;
  model: string;
  requestedModel?: string;
  actualModel?: string;
  attemptedProviders: ProviderId[];
  routingTrace: RoutingDecisionTrace;
}

export interface SelectCandidatesOptions {
  hasImageAttachments?: boolean;
  hasAudioAttachments?: boolean;
  hasDocumentAttachments?: boolean;
  preferProvider?: ProviderId;
  excludeProviders?: ProviderId[];
  requireGroundedSearch?: boolean;
  preferGroundedSearch?: boolean;
  requireStructuredOutput?: boolean;
  estimatedInputTokens?: number;
  requiredOutputTokens?: number;
}

export interface ExecuteTaskOptions extends ProviderStreamCallbacks {
  enableWebGrounding?: boolean;
  requireGroundedSearch?: boolean;
  preferGroundedSearch?: boolean;
  lowLatency?: boolean;
  preferProvider?: ProviderId;
  excludeProviders?: ProviderId[];
  estimatedInputTokens?: number;
  requiredOutputTokens?: number;
  parentSignal?: AbortSignal;
  onBeforeRetryOrFallback?: () => void;
}

export interface ModelRouterConstructorOptions {
  adapters?: Record<ProviderId, LLMProviderAdapter>;
  registry?: ModelRegistry;
  now?: () => number;
  retryBackoffsMs?: number[];
}

interface InternalHealthState {
  consecutiveFailures: number;
  cooldownUntil: number;
  lastLatencyMs?: number;
  lastErrorCode?: ProviderErrorCode;
  lastErrorAt?: number;
  lastVerifiedAt?: number;
  authFailed: boolean;
}

const RATE_LIMIT_COOLDOWN_MS = 20_000;
const REPEATED_FAILURE_COOLDOWN_MS = 15_000;
const MODEL_NOT_FOUND_COOLDOWN_MS = 300_000; // 5 minutes model-isolated cooldown
const TELEMETRY_MAX_RECORDS = 240;
const TELEMETRY_FRESHNESS_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const TELEMETRY_MIN_SAMPLES_FOR_ROUTING = 3;

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Capability-Aware Intelligent Model Router (Stages 3, 5, 6, 7 & 8).
 */
export class ModelRouter {
  private readonly adapters: Record<ProviderId, LLMProviderAdapter>;
  private readonly registry: ModelRegistry;
  private readonly health = new Map<ProviderId, InternalHealthState>();
  private readonly telemetry: ExecutionTelemetryRecord[] = [];
  private readonly now: () => number;
  private readonly retryBackoffsMs: number[];

  constructor(
    optionsOrAdapters?: ModelRouterConstructorOptions | Record<ProviderId, LLMProviderAdapter>,
    registryArg?: ModelRegistry,
  ) {
    const isOptionsObject =
      optionsOrAdapters &&
      typeof optionsOrAdapters === 'object' &&
      ('adapters' in optionsOrAdapters ||
        'now' in optionsOrAdapters ||
        'retryBackoffsMs' in optionsOrAdapters ||
        'registry' in optionsOrAdapters);

    if (isOptionsObject) {
      const opts = optionsOrAdapters as ModelRouterConstructorOptions;
      this.adapters = opts.adapters ?? createDefaultAdapters();
      this.registry = opts.registry ?? registryArg ?? defaultModelRegistry;
      this.now = opts.now ?? (() => Date.now());
      this.retryBackoffsMs = opts.retryBackoffsMs ?? [350, 900];
    } else {
      this.adapters =
        (optionsOrAdapters as Record<ProviderId, LLMProviderAdapter> | undefined) ??
        createDefaultAdapters();
      this.registry = registryArg ?? defaultModelRegistry;
      this.now = () => Date.now();
      this.retryBackoffsMs = [350, 900];
    }

    for (const id of Object.keys(this.adapters) as ProviderId[]) {
      this.health.set(id, {
        consecutiveFailures: 0,
        cooldownUntil: 0,
        authFailed: false,
      });
    }
  }

  getRegistry(): ModelRegistry {
    return this.registry;
  }

  getAdapter(id: ProviderId): LLMProviderAdapter {
    return this.adapters[id];
  }

  isProviderConfigured(id: ProviderId): boolean {
    const adapter = this.adapters[id];
    return Boolean(adapter && adapter.isConfigured());
  }

  isCoolingDown(id: ProviderId): boolean {
    const state = this.health.get(id);
    if (!state) return false;
    return this.now() < state.cooldownUntil;
  }

  isProviderHealthy(id: ProviderId): boolean {
    const state = this.health.get(id);
    if (!state) return true;
    if (state.authFailed) return false;
    return this.now() >= state.cooldownUntil;
  }

  getProviderOperationalState(id: ProviderId): ProviderOperationalState {
    if (!this.isProviderConfigured(id)) {
      return 'unknown';
    }
    const state = this.health.get(id);
    if (!state) return 'unknown';
    const currentNow = this.now();
    if (state.authFailed) {
      return 'auth_failed';
    }
    if (currentNow < state.cooldownUntil) {
      return state.lastErrorCode === 'rate_limit' ? 'rate_limited' : 'cooldown';
    }
    if (state.consecutiveFailures > 0) {
      return 'degraded';
    }
    if (state.lastVerifiedAt) {
      return 'operational';
    }
    return 'unknown';
  }

  /**
   * Records a successful execution across provider health, model registry verification,
   * per-capability verification, and privacy-safe performance telemetry.
   */
  recordSuccess(
    id: ProviderId,
    latencyMs: number,
    details?: {
      requestedModel?: string;
      actualModel?: string;
      task?: UltronWorkloadKind;
      ttftMs?: number;
      fallbackUsed?: boolean;
      verifiedCapability?: CapabilityKey;
    },
  ): void {
    const currentNow = this.now();
    const state = this.health.get(id) ?? {
      consecutiveFailures: 0,
      cooldownUntil: 0,
      authFailed: false,
    };
    state.consecutiveFailures = 0;
    state.cooldownUntil = 0;
    state.authFailed = false;
    state.lastLatencyMs = latencyMs;
    state.lastVerifiedAt = currentNow;
    this.health.set(id, state);

    const requestedModel = details?.requestedModel || this.adapters[id]?.defaultModel || id;
    const actualModel = details?.actualModel || requestedModel;
    const verifiedCap = details?.verifiedCapability ?? 'output_text';

    this.registry.updateModelVerification({
      modelId: requestedModel,
      providerId: id,
      status: 'verified',
      verifiedCapability: verifiedCap,
    });

    if (actualModel !== requestedModel) {
      this.registry.updateModelVerification({
        modelId: actualModel,
        providerId: id,
        status: 'verified',
        verifiedCapability: verifiedCap,
      });
    }

    this.appendTelemetry({
      provider: id,
      requestedModel,
      actualModel,
      task: details?.task ?? 'normal',
      timestamp: currentNow,
      ttftMs: details?.ttftMs,
      durationMs: latencyMs,
      outcome: 'success',
      fallbackUsed: Boolean(details?.fallbackUsed),
      cancelled: false,
      timedOut: false,
      verifiedCapability: verifiedCap,
    });
  }

  /**
   * Records an execution failure while isolating model-specific errors (`model_not_found`,
   * `unsupported_capability`, `context_limit_exceeded`, `access_restricted`) from provider-wide cooldowns.
   */
  recordFailure(
    id: ProviderId,
    code: ProviderErrorCode,
    details?: {
      requestedModel?: string;
      actualModel?: string;
      task?: UltronWorkloadKind;
      durationMs?: number;
      retryAfterMs?: number;
      fallbackUsed?: boolean;
      attemptedCapability?: CapabilityKey;
    },
  ): void {
    const currentNow = this.now();
    const requestedModel = details?.requestedModel || this.adapters[id]?.defaultModel || id;
    const actualModel = details?.actualModel || requestedModel;

    if (code === 'aborted') {
      this.appendTelemetry({
        provider: id,
        requestedModel,
        actualModel,
        task: details?.task ?? 'normal',
        timestamp: currentNow,
        durationMs: details?.durationMs ?? 0,
        outcome: 'failure',
        failureCategory: 'aborted',
        fallbackUsed: Boolean(details?.fallbackUsed),
        cancelled: true,
        timedOut: false,
      });
      return;
    }

    const state = this.health.get(id) ?? {
      consecutiveFailures: 0,
      cooldownUntil: 0,
      authFailed: false,
    };

    // Stage 5: Isolate model-specific failures to the model in ModelRegistry rather than poisoning the entire provider!
    if (code === 'model_not_found') {
      this.registry.updateModelVerification({
        modelId: requestedModel,
        providerId: id,
        status: 'not_found',
        errorCode: code,
        cooldownMs: MODEL_NOT_FOUND_COOLDOWN_MS,
      });
    } else if (code === 'unsupported_capability') {
      this.registry.updateModelVerification({
        modelId: requestedModel,
        providerId: id,
        status: 'unsupported',
        verifiedCapability: details?.attemptedCapability,
        errorCode: code,
        cooldownMs: MODEL_NOT_FOUND_COOLDOWN_MS,
      });
    } else if (code === 'access_restricted') {
      this.registry.updateModelVerification({
        modelId: requestedModel,
        providerId: id,
        status: 'access_restricted',
        verifiedCapability: details?.attemptedCapability,
        errorCode: code,
        cooldownMs: RATE_LIMIT_COOLDOWN_MS * 2,
      });
    } else if (code === 'context_limit_exceeded' || code === 'bad_request') {
      // Request-level constraint failure; do not mark provider or model unhealthy
    } else {
      // Provider-level operational failure (auth_error, rate_limit, server_error, timeout, network_error)
      state.consecutiveFailures += 1;
      state.lastErrorCode = code;
      state.lastErrorAt = currentNow;

      if (code === 'auth_error') {
        state.authFailed = true;
        state.cooldownUntil = currentNow + 60_000;
      } else if (code === 'rate_limit') {
        const waitMs = details?.retryAfterMs
          ? Math.max(RATE_LIMIT_COOLDOWN_MS, details.retryAfterMs)
          : RATE_LIMIT_COOLDOWN_MS;
        state.cooldownUntil = currentNow + waitMs;
      } else if (state.consecutiveFailures >= 2) {
        state.cooldownUntil = currentNow + REPEATED_FAILURE_COOLDOWN_MS;
      }

      this.health.set(id, state);

      this.registry.updateModelVerification({
        modelId: requestedModel,
        providerId: id,
        status: 'temporarily_unavailable',
        errorCode: code,
      });
    }

    this.appendTelemetry({
      provider: id,
      requestedModel,
      actualModel,
      task: details?.task ?? 'normal',
      timestamp: currentNow,
      durationMs: details?.durationMs ?? 0,
      outcome: 'failure',
      failureCategory: code,
      fallbackUsed: Boolean(details?.fallbackUsed),
      cancelled: false,
      timedOut: code === 'timeout',
    });
  }

  private appendTelemetry(record: ExecutionTelemetryRecord): void {
    this.telemetry.push(record);
    if (this.telemetry.length > TELEMETRY_MAX_RECORDS) {
      this.telemetry.splice(0, this.telemetry.length - TELEMETRY_MAX_RECORDS);
    }
  }

  getTelemetryRecords(limit = 50): ExecutionTelemetryRecord[] {
    return this.telemetry.slice(-Math.max(1, limit));
  }

  /**
   * Computes privacy-safe statistical performance metrics for a given provider + model.
   * Only marks `sufficientForRouting: true` when recent sample count >= 3 within the last 15 minutes.
   */
  getModelPerformanceStats(providerId: ProviderId, modelId: string): ModelPerformanceStats {
    const currentNow = this.now();
    const matching = this.telemetry.filter(
      (r) =>
        r.provider === providerId &&
        (r.requestedModel === modelId || r.actualModel === modelId) &&
        !r.cancelled,
    );
    const recent = matching.filter(
      (r) => currentNow - r.timestamp <= TELEMETRY_FRESHNESS_WINDOW_MS,
    );
    const successes = recent.filter((r) => r.outcome === 'success');
    const failures = recent.filter((r) => r.outcome === 'failure');
    const ttfts = successes
      .map((r) => r.ttftMs)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const durations = successes.map((r) => r.durationMs);
    const lastUpdatedAt = matching.length > 0 ? matching[matching.length - 1].timestamp : 0;

    return {
      provider: providerId,
      modelId,
      sampleCount: matching.length,
      recentSampleCount: recent.length,
      successCount: successes.length,
      failureCount: failures.length,
      successRate: recent.length > 0 ? successes.length / recent.length : 1,
      medianTtftMs: computeMedian(ttfts),
      medianDurationMs: computeMedian(durations),
      lastUpdatedAt,
      sufficientForRouting: recent.length >= TELEMETRY_MIN_SAMPLES_FOR_ROUTING,
    };
  }

  getAllModelPerformanceStats(): ModelPerformanceStats[] {
    return this.registry
      .listModels()
      .map((m) => this.getModelPerformanceStats(m.providerId, m.modelId))
      .filter((s) => s.sampleCount > 0);
  }

  getHealthSnapshots(): ProviderHealthSnapshot[] {
    const currentNow = this.now();
    return (Object.keys(this.adapters) as ProviderId[]).map((id) => {
      const adapter = this.adapters[id];
      const configured = adapter.isConfigured();
      const configurationState: ProviderConfigurationState = configured
        ? 'configured'
        : 'not_configured';
      const operationalState = this.getProviderOperationalState(id);
      const state = this.health.get(id);
      const cooldownUntil = state && state.cooldownUntil > currentNow ? state.cooldownUntil : 0;
      const coolingDown = cooldownUntil > 0;

      return {
        provider: id,
        displayName: adapter.displayName,
        configured,
        configurationState,
        operationalState,
        healthy: configured && !state?.authFailed && !coolingDown,
        coolingDown,
        consecutiveFailures: state?.consecutiveFailures ?? 0,
        cooldownUntil,
        lastLatencyMs: state?.lastLatencyMs,
        lastErrorCode: state?.lastErrorCode,
        lastErrorAt: state?.lastErrorAt,
        lastVerifiedAt: state?.lastVerifiedAt,
      };
    });
  }

  private resolveEntryForAdapterCandidate(
    provider: ProviderId,
    modelId: string,
    adapter: LLMProviderAdapter,
  ): ModelRegistryEntry {
    const existing = this.registry.getModelById(modelId, provider);
    if (existing) return existing;

    const registered = this.registry.registerDynamicObservedModel(provider, modelId);
    // If an injected adapter explicitly declares supportsWebSearch: true, sync its capability
    if (adapter.supportsWebSearch || adapter.supportsWebGrounding) {
      const withWeb = buildCapabilityMatrix(
        {
          input_text: 'supported',
          output_text: 'supported',
          streaming: 'supported',
          web_search: 'supported',
        },
        'unknown',
      );
      return this.registry.registerModel({
        ...registered,
        supportedTasks: [...registered.supportedTasks, 'grounded_search'],
        capabilities: {
          model: withWeb,
          provider: withWeb,
          ultronAdapter: withWeb,
        },
      });
    }
    return registered;
  }

  /**
   * Selects ordered candidates for a task AND produces an auditable, privacy-safe `RoutingDecisionTrace`.
   */
  selectCandidatesWithTrace(
    taskKind: TaskKind,
    options?: SelectCandidatesOptions,
  ): {
    candidates: RouteCandidate[];
    trace: RoutingDecisionTrace;
  } {
    const rawPlan = this.buildRawPlan(taskKind);
    const excluded = new Set<ProviderId>(options?.excludeProviders ?? []);
    const capReqs = getTaskCapabilityRequirements(taskKind, {
      requireGroundedSearch:
        options?.requireGroundedSearch ?? (taskKind === 'grounded_search' ? true : false),
      preferGroundedSearch: options?.preferGroundedSearch,
      hasImageAttachments: options?.hasImageAttachments,
      hasAudioAttachments: options?.hasAudioAttachments,
      hasDocumentAttachments: options?.hasDocumentAttachments,
      requireStreaming: true,
      requireStructuredOutput: options?.requireStructuredOutput,
    });

    const eligibleScored: Array<{
      candidate: RouteCandidate;
      entry: ModelRegistryEntry;
      score: number;
      reasons: string[];
      baseIndex: number;
    }> = [];
    const cooldownBackups: Array<{
      candidate: RouteCandidate;
      entry: ModelRegistryEntry;
    }> = [];
    const rejectedCandidates: RejectedCandidateTrace[] = [];
    let telemetryRanked = false;
    const currentNow = this.now();

    for (let idx = 0; idx < rawPlan.length; idx++) {
      const item = rawPlan[idx];
      if (excluded.has(item.provider)) continue;

      const adapter = this.adapters[item.provider];
      if (!adapter) {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason: 'adapter_unavailable',
        });
        continue;
      }

      if (!adapter.isConfigured()) {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason: 'provider_not_configured',
        });
        continue;
      }

      const entry = this.resolveEntryForAdapterCandidate(item.provider, item.model, adapter);

      if (!entry.enabled) {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason: 'model_disabled',
        });
        continue;
      }

      if (entry.executionMode !== 'chat_adapter') {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason: 'dedicated_pipeline_only',
        });
        continue;
      }

      if (entry.verificationStatus === 'not_found') {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason: 'model_not_found',
        });
        continue;
      }

      if (entry.verificationStatus === 'access_restricted') {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason: 'model_access_restricted',
        });
        continue;
      }

      // Stage 3: Strict 3-layer capability check — reject 'unsupported' or 'unknown' for mandatory capabilities
      let failedCap: { key: CapabilityKey; state: 'unsupported' | 'unknown' } | null = null;
      for (const reqCap of capReqs.requiredCapabilities) {
        let effectiveState = resolveEffectiveCapability(entry.capabilities, reqCap);
        if (reqCap === 'web_search' && item.provider === 'gemini' && !item.useWebSearch) {
          effectiveState = 'unsupported';
        }
        if (effectiveState !== 'supported') {
          failedCap = { key: reqCap, state: effectiveState };
          break;
        }
      }

      if (failedCap) {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason:
            failedCap.state === 'unknown' ? 'unknown_capability' : 'unsupported_capability',
          missingCapability: failedCap.key,
          detail: `Mandatory capability '${failedCap.key}' is '${failedCap.state}'`,
        });
        continue;
      }

      // Stage 3 & Stage 9: Context window and output token constraint check (when verified limit is known)
      if (
        typeof options?.estimatedInputTokens === 'number' &&
        entry.contextWindow !== null &&
        options.estimatedInputTokens > entry.contextWindow
      ) {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason: 'context_window_exceeded',
          detail: `Estimated input (${options.estimatedInputTokens}) exceeds contextWindow (${entry.contextWindow})`,
        });
        continue;
      }

      if (
        typeof options?.requiredOutputTokens === 'number' &&
        entry.maxOutputTokens !== null &&
        options.requiredOutputTokens > entry.maxOutputTokens
      ) {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason: 'output_budget_exceeded',
          detail: `Required output (${options.requiredOutputTokens}) exceeds maxOutputTokens (${entry.maxOutputTokens})`,
        });
        continue;
      }

      // Check model-level cooldown
      if (entry.cooldownUntil > currentNow) {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason: 'model_temporarily_unavailable',
        });
        cooldownBackups.push({ candidate: item, entry });
        continue;
      }

      // Check provider-level health/cooldown
      const providerHealth = this.health.get(item.provider);
      if (providerHealth?.authFailed) {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason: 'provider_auth_failed',
        });
        continue;
      }

      if (!this.isProviderHealthy(item.provider)) {
        rejectedCandidates.push({
          provider: item.provider,
          model: item.model,
          reason: 'provider_in_cooldown',
        });
        cooldownBackups.push({ candidate: item, entry });
        continue;
      }

      // Stage 3 & Stage 8: Multi-factor scoring with evidence-based telemetry when sufficient samples exist
      const reasons: string[] = [
        `task:${taskKind}`,
        `caps:${capReqs.requiredCapabilities.join('+')}`,
      ];
      let score = 1000 - idx * 25;

      if (options?.preferProvider && item.provider === options.preferProvider) {
        score += 500;
        reasons.push(`preferProvider:${options.preferProvider}`);
      }

      for (const prefCap of capReqs.preferredCapabilities) {
        if (resolveEffectiveCapability(entry.capabilities, prefCap) === 'supported') {
          score += 40;
          reasons.push(`preferredCap:${prefCap}`);
        }
      }

      const stats = this.getModelPerformanceStats(item.provider, item.model);
      if (stats.sufficientForRouting) {
        telemetryRanked = true;
        const reliabilityDelta = Math.round((stats.successRate - 0.85) * 160);
        score += reliabilityDelta;
        reasons.push(
          `telemetry:sr=${Math.round(stats.successRate * 100)}%(n=${stats.recentSampleCount})`,
        );
        if (taskKind === 'fast' && stats.medianTtftMs !== null) {
          const latencyBonus = Math.max(
            -30,
            Math.min(35, Math.round((1200 - stats.medianTtftMs) / 40)),
          );
          score += latencyBonus;
        }
      }

      eligibleScored.push({
        candidate: item,
        entry,
        score,
        reasons,
        baseIndex: idx,
      });
    }

    eligibleScored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.baseIndex - b.baseIndex;
    });

    // Healthy eligible candidates come first; any cooling-down candidates are demoted behind them
    const finalEntries = [
      ...eligibleScored,
      ...cooldownBackups.map((b, i) => ({
        candidate: b.candidate,
        entry: b.entry,
        score: 100 - i * 10,
        reasons: ['cooldown_demoted_backup'],
        baseIndex: 1000 + i,
      })),
    ];

    const candidates = finalEntries.map((e) => e.candidate);
    const trace: RoutingDecisionTrace = {
      requestedTask: taskKind,
      requiredCapabilities: capReqs.requiredCapabilities,
      preferredCapabilities: capReqs.preferredCapabilities,
      estimatedInputTokens: options?.estimatedInputTokens,
      requiredOutputTokens: options?.requiredOutputTokens,
      selectedProvider: candidates[0]?.provider ?? null,
      selectedModel: candidates[0]?.model ?? null,
      eligibleCandidates: finalEntries.map((e) => ({
        provider: e.candidate.provider,
        model: e.candidate.model,
        modelOrigin: e.entry.modelOrigin,
        isDynamicRoute: e.entry.isDynamicRoute,
        score: e.score,
        reasons: e.reasons,
      })),
      rejectedCandidates,
      fallbackUsed: false,
      telemetryRanked,
    };

    return { candidates, trace };
  }

  /**
   * Returns ordered, configured, capability-eligible candidates for a given `TaskKind`.
   */
  selectCandidates(taskKind: TaskKind, options?: SelectCandidatesOptions): RouteCandidate[] {
    return this.selectCandidatesWithTrace(taskKind, options).candidates;
  }

  /**
   * Executes a `UnifiedChatRequest` across the capability-filtered candidate chain
   * with per-attempt timeouts, Retry-After bounded retries, AbortSignal propagation,
   * and automatic stream reset on mid-stream failure.
   *
   * Supports both calling styles:
   * 1. `executeTask(taskKind, requestInput, options)`
   * 2. `executeTask({ taskKind, request, ... })`
   */
  async executeTask(
    taskKindOrParams:
      | TaskKind
      | {
          taskKind: TaskKind;
          request: Omit<UnifiedChatRequest, 'model' | 'signal'> & {
            model?: string;
            signal?: AbortSignal;
          };
          preferProvider?: ProviderId;
          excludeProviders?: ProviderId[];
          requireGroundedSearch?: boolean;
          preferGroundedSearch?: boolean;
          estimatedInputTokens?: number;
          requiredOutputTokens?: number;
          onDelta?: (delta: string, fullSoFar: string) => void;
          onReasoningDelta?: (delta: string) => void;
          onCitations?: (citations: ProviderStreamResult['citations']) => void;
          onReset?: () => void;
        },
    requestArg?: Omit<UnifiedChatRequest, 'model' | 'signal'> & {
      model?: string;
      signal?: AbortSignal;
    },
    optionsArg?: ExecuteTaskOptions,
  ): Promise<RouteExecutionResult> {
    let taskKind: TaskKind;
    let baseReq: Omit<UnifiedChatRequest, 'model' | 'signal'> & {
      model?: string;
      signal?: AbortSignal;
    };
    let opts: ExecuteTaskOptions;

    if (typeof taskKindOrParams === 'string') {
      taskKind = taskKindOrParams;
      baseReq = requestArg ?? { systemInstruction: '', history: [], prompt: '' };
      opts = optionsArg ?? {};
    } else {
      taskKind = taskKindOrParams.taskKind;
      baseReq = taskKindOrParams.request;
      opts = {
        preferProvider: taskKindOrParams.preferProvider,
        excludeProviders: taskKindOrParams.excludeProviders,
        requireGroundedSearch: taskKindOrParams.requireGroundedSearch,
        preferGroundedSearch: taskKindOrParams.preferGroundedSearch,
        estimatedInputTokens: taskKindOrParams.estimatedInputTokens,
        requiredOutputTokens: taskKindOrParams.requiredOutputTokens,
        parentSignal: taskKindOrParams.request.signal,
        onDelta: taskKindOrParams.onDelta,
        onReasoning: taskKindOrParams.onReasoningDelta,
        onCitations: taskKindOrParams.onCitations,
        onBeforeRetryOrFallback: taskKindOrParams.onReset,
      };
    }

    const parentSignal = opts.parentSignal ?? baseReq.signal;
    const hasImageAttachments = Boolean(
      baseReq.attachments?.some((a) => a.isImage && a.content.startsWith('data:image/')),
    );
    const hasDocumentAttachments = Boolean(
      baseReq.attachments?.some((a) => !a.isImage && a.content.trim().length > 0),
    );

    const { candidates, trace } = this.selectCandidatesWithTrace(taskKind, {
      hasImageAttachments,
      hasDocumentAttachments,
      preferProvider: opts.preferProvider,
      excludeProviders: opts.excludeProviders,
      requireGroundedSearch: opts.requireGroundedSearch,
      preferGroundedSearch: opts.preferGroundedSearch,
      estimatedInputTokens: opts.estimatedInputTokens,
      requiredOutputTokens: opts.requiredOutputTokens,
    });

    if (candidates.length === 0) {
      throw new ProviderError({
        provider: 'gemini',
        code:
          opts.requireGroundedSearch || taskKind === 'grounded_search'
            ? 'unsupported_capability'
            : 'auth_error',
        retryable: false,
        message:
          opts.requireGroundedSearch || taskKind === 'grounded_search'
            ? 'No configured AI provider with verified live web search capability is currently available.'
            : 'No configured AI providers are available to satisfy this request.',
      });
    }

    const attemptedProviders: ProviderId[] = [];
    let lastError: unknown = null;

    for (let idx = 0; idx < candidates.length; idx++) {
      const candidate = candidates[idx];
      const adapter = this.adapters[candidate.provider];
      const isFallback = idx > 0;
      attemptedProviders.push(candidate.provider);

      const maxAttempts = candidate.fastFailOnRateLimit
        ? 1
        : Math.min(2, this.retryBackoffsMs.length + 1);

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (parentSignal?.aborted) {
          throw new ProviderError({
            provider: candidate.provider,
            code: 'aborted',
            retryable: false,
            modelId: candidate.model,
            message: 'Request aborted by client',
          });
        }

        let emittedChunks = false;
        const attemptStart = this.now();
        const attemptController = new AbortController();
        const timer = setTimeout(() => attemptController.abort(), candidate.timeoutMs);

        const onOuterAbort = () => attemptController.abort();
        parentSignal?.addEventListener('abort', onOuterAbort, { once: true });

        try {
          const promptText = baseReq.prompt ?? baseReq.userPrompt ?? '';
          const streamRes = await adapter.streamChat(
            {
              ...baseReq,
              prompt: promptText,
              userPrompt: promptText,
              model: candidate.model,
              taskKind,
              useWebSearch:
                opts.enableWebGrounding ?? candidate.useWebSearch ?? baseReq.useWebSearch,
              lowLatency: opts.lowLatency ?? candidate.lowLatency ?? baseReq.lowLatency,
              signal: attemptController.signal,
            },
            {
              onDelta: (piece, fullSoFar) => {
                emittedChunks = true;
                opts.onDelta?.(piece, fullSoFar);
              },
              onReasoning: (thought) => {
                opts.onReasoning?.(thought);
              },
              onCitations: (cites) => {
                opts.onCitations?.(cites);
              },
            },
          );

          const latencyMs = streamRes.latencyMs ?? Math.max(1, this.now() - attemptStart);
          const verifiedCap: CapabilityKey =
            candidate.useWebSearch ||
            opts.enableWebGrounding ||
            candidate.provider === 'perplexity'
              ? 'web_search'
              : hasImageAttachments
                ? 'input_image'
                : 'output_text';

          this.recordSuccess(candidate.provider, latencyMs, {
            requestedModel: streamRes.requestedModel || candidate.model,
            actualModel: streamRes.actualModel || streamRes.model,
            task: taskKind,
            ttftMs: streamRes.ttftMs,
            fallbackUsed: isFallback,
            verifiedCapability: verifiedCap,
          });

          trace.selectedProvider = candidate.provider;
          trace.selectedModel = streamRes.actualModel || streamRes.model;
          trace.fallbackUsed = isFallback;

          const effectiveLabel =
            streamRes.actualModel &&
            streamRes.requestedModel &&
            streamRes.actualModel !== streamRes.requestedModel
              ? `${streamRes.actualModel} (via ${streamRes.requestedModel})`
              : candidate.label;

          return {
            result: streamRes,
            label: effectiveLabel,
            isFallback,
            fallbackUsed: isFallback,
            provider: candidate.provider,
            model: streamRes.model,
            requestedModel: streamRes.requestedModel || candidate.model,
            actualModel: streamRes.actualModel || streamRes.model,
            attemptedProviders,
            routingTrace: trace,
          };
        } catch (err) {
          lastError = err;
          const durationMs = Math.max(0, this.now() - attemptStart);

          if (parentSignal?.aborted) {
            this.recordFailure(candidate.provider, 'aborted', {
              requestedModel: candidate.model,
              task: taskKind,
              durationMs,
              fallbackUsed: isFallback,
            });
            throw new ProviderError({
              provider: candidate.provider,
              code: 'aborted',
              retryable: false,
              modelId: candidate.model,
              message: 'Request aborted by client',
            });
          }

          if (emittedChunks) {
            opts.onBeforeRetryOrFallback?.();
          }

          const pErr =
            err instanceof ProviderError
              ? err
              : new ProviderError({
                  provider: candidate.provider,
                  code: attemptController.signal.aborted ? 'timeout' : 'server_error',
                  retryable: true,
                  modelId: candidate.model,
                  message: err instanceof Error ? err.message : String(err),
                });

          this.recordFailure(candidate.provider, pErr.code, {
            requestedModel: candidate.model,
            task: taskKind,
            durationMs,
            retryAfterMs: pErr.retryAfterMs,
            fallbackUsed: isFallback,
          });

          // Stage 6: Never retry non-retryable errors or rate limits or after partial output was emitted
          const nonRetryableCodes = new Set<ProviderErrorCode>([
            'auth_error',
            'bad_request',
            'model_not_found',
            'access_restricted',
            'unsupported_capability',
            'context_limit_exceeded',
            'aborted',
          ]);

          if (
            !pErr.retryable ||
            pErr.rateLimited ||
            pErr.code === 'rate_limit' ||
            nonRetryableCodes.has(pErr.code) ||
            emittedChunks
          ) {
            break;
          }

          if (attempt < maxAttempts - 1) {
            const backoff = this.retryBackoffsMs[attempt] ?? 350;
            const waitMs = pErr.retryAfterMs
              ? Math.min(3_000, pErr.retryAfterMs)
              : backoff;
            await new Promise((r) => setTimeout(r, waitMs));
          }
        } finally {
          clearTimeout(timer);
          parentSignal?.removeEventListener('abort', onOuterAbort);
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('All configured AI providers failed.');
  }

  private buildRawPlan(taskKind: TaskKind): RouteCandidate[] {
    const openAiModel = this.adapters.openai.defaultModel;
    const anthropicModel = this.adapters.anthropic.defaultModel;
    const perplexityModel = this.adapters.perplexity.defaultModel;
    const deepseekModel = this.adapters.deepseek.defaultModel;
    const grokModel = this.adapters.grok.defaultModel;
    const geminiDefault = this.adapters.gemini.defaultModel || 'gemini-4-hydrogen';
    const groqDefault = this.adapters.groq.defaultModel || 'openai/gpt-oss-20b';
    const openRouterModel = this.adapters.openrouter.defaultModel;

    switch (taskKind) {
      case 'fast':
        return [
          {
            provider: 'groq',
            model: groqDefault,
            label: `${groqDefault} (Groq)`,
            lowLatency: true,
            timeoutMs: 14_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite',
            lowLatency: true,
            timeoutMs: 16_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'openai',
            model: openAiModel,
            label: `${openAiModel} (OpenAI)`,
            lowLatency: true,
            timeoutMs: 18_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'grok',
            model: grokModel,
            label: `${grokModel} (xAI Grok)`,
            lowLatency: true,
            timeoutMs: 18_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'openrouter',
            model: openRouterModel,
            label: `${openRouterModel} (OpenRouter)`,
            lowLatency: true,
            timeoutMs: 20_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'openrouter',
            model: 'openrouter/free',
            label: 'openrouter/free (OpenRouter)',
            lowLatency: true,
            timeoutMs: 20_000,
            fastFailOnRateLimit: true,
          },
        ];

      case 'grounded_search':
        // Stage 3, 6 & 10: Grounded search plan contains ONLY providers with true web_search capability.
        return [
          {
            provider: 'perplexity',
            model: perplexityModel,
            label: `${perplexityModel} (Perplexity)`,
            useWebSearch: true,
            timeoutMs: 24_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: geminiDefault,
            label: `${geminiDefault} (Google Search)`,
            useWebSearch: true,
            timeoutMs: 25_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite (Google Search)',
            useWebSearch: true,
            timeoutMs: 20_000,
            fastFailOnRateLimit: true,
          },
        ];

      case 'code':
      case 'canvas':
        return [
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic)`,
            timeoutMs: 28_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'deepseek',
            model: deepseekModel,
            label: `${deepseekModel} (DeepSeek)`,
            timeoutMs: 28_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'openai',
            model: openAiModel,
            label: `${openAiModel} (OpenAI)`,
            timeoutMs: 25_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'gemini',
            model: geminiDefault,
            label: geminiDefault,
            timeoutMs: 25_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b (Groq)',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'openrouter',
            model: openRouterModel,
            label: `${openRouterModel} (OpenRouter)`,
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
          },
        ];

      case 'reasoning':
      case 'debate_proposer':
        return [
          {
            provider: 'openai',
            model: openAiModel,
            label: `${openAiModel} (OpenAI)`,
            timeoutMs: 25_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'deepseek',
            model: deepseekModel,
            label: `${deepseekModel} (DeepSeek)`,
            timeoutMs: 28_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic)`,
            timeoutMs: 26_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b (Groq)',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'llama-3.3-70b-versatile',
            label: 'llama-3.3-70b-versatile (Groq)',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: geminiDefault,
            label: geminiDefault,
            timeoutMs: 24_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'openrouter',
            model: openRouterModel,
            label: `${openRouterModel} (OpenRouter)`,
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
          },
        ];

      case 'debate_challenger':
        return [
          {
            provider: 'grok',
            model: grokModel,
            label: `${grokModel} (xAI Grok)`,
            timeoutMs: 24_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic)`,
            timeoutMs: 25_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'groq',
            model: groqDefault,
            label: `${groqDefault} (Groq)`,
            timeoutMs: 16_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'llama-3.3-70b-versatile',
            label: 'llama-3.3-70b-versatile (Groq)',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'openai',
            model: openAiModel,
            label: `${openAiModel} (OpenAI)`,
            timeoutMs: 22_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'openrouter',
            model: openRouterModel,
            label: `${openRouterModel} (OpenRouter)`,
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: geminiDefault,
            label: geminiDefault,
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
          },
        ];

      case 'debate_analyst':
        return [
          {
            provider: 'deepseek',
            model: deepseekModel,
            label: `${deepseekModel} (DeepSeek)`,
            timeoutMs: 25_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'perplexity',
            model: perplexityModel,
            label: `${perplexityModel} (Perplexity)`,
            useWebSearch: true,
            timeoutMs: 24_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'groq',
            model: 'qwen/qwen3.8-27b',
            label: 'qwen/qwen3.8-27b (Groq)',
            timeoutMs: 16_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b (Groq)',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite',
            useWebSearch: true,
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'gemini',
            model: geminiDefault,
            label: geminiDefault,
            useWebSearch: true,
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'openrouter',
            model: openRouterModel,
            label: `${openRouterModel} (OpenRouter)`,
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
          },
        ];

      case 'debate_judge':
        return [
          {
            provider: 'gemini',
            model: geminiDefault,
            label: geminiDefault,
            useWebSearch: true,
            timeoutMs: 25_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic)`,
            timeoutMs: 26_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'openai',
            model: openAiModel,
            label: `${openAiModel} (OpenAI)`,
            timeoutMs: 25_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'deepseek',
            model: deepseekModel,
            label: `${deepseekModel} (DeepSeek)`,
            timeoutMs: 26_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite',
            useWebSearch: false,
            timeoutMs: 20_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b (Groq)',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'llama-3.3-70b-versatile',
            label: 'llama-3.3-70b-versatile (Groq)',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'openrouter',
            model: openRouterModel,
            label: `${openRouterModel} (OpenRouter)`,
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
          },
        ];

      case 'normal':
      default:
        return [
          {
            provider: 'gemini',
            model: geminiDefault,
            label: geminiDefault,
            timeoutMs: 24_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'openai',
            model: openAiModel,
            label: `${openAiModel} (OpenAI)`,
            timeoutMs: 24_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'anthropic',
            model: anthropicModel,
            label: `${anthropicModel} (Anthropic)`,
            timeoutMs: 25_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'deepseek',
            model: deepseekModel,
            label: `${deepseekModel} (DeepSeek)`,
            timeoutMs: 25_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'grok',
            model: grokModel,
            label: `${grokModel} (xAI Grok)`,
            timeoutMs: 24_000,
            fastFailOnRateLimit: false,
          },
          {
            provider: 'gemini',
            model: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b (Groq)',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'groq',
            model: 'llama-3.3-70b-versatile',
            label: 'llama-3.3-70b-versatile (Groq)',
            timeoutMs: 18_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'openrouter',
            model: openRouterModel,
            label: `${openRouterModel} (OpenRouter)`,
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
          },
          {
            provider: 'openrouter',
            model: 'openrouter/free',
            label: 'openrouter/free (OpenRouter)',
            timeoutMs: 22_000,
            fastFailOnRateLimit: true,
          },
        ];
    }
  }
}

export const defaultModelRouter = new ModelRouter();
