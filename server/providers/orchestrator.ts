import {
  type AttachmentContextReport,
  type AttachmentPayload,
  auditGroundedResponseUrls,
  buildFinalFormatCheckDirective,
  type ContextBudgetReport,
  detectInteractiveCanvasRequest,
  extractInteractiveCanvasPayload,
  type GroundedCitation,
  type GroundedClaimSupport,
  type HistoryItem,
  mergeUniqueCitations,
  needsWebGrounding,
  type ResearchGroundingReport,
  stripWebGroundingSection,
  validateAndCanonicalizeCitationUrl,
} from '../contextBudget.ts';
import {
  AttachmentIngestionError,
  ingestChatAttachments,
} from '../attachmentIngestion.ts';
import {
  sanitizeResponseMarkdown,
  sanitizeStreamDeltaChunk,
} from '../../src/lib/cleanText.ts';
import { needsComparisonTable } from '../../src/lib/responseActions.ts';
import { type ModelRouter, defaultModelRouter } from './router.ts';
import type {
  ProviderId,
  RoutingDecisionTrace,
  TaskKind,
} from './types.ts';

export type CouncilMemberId = 'logic' | 'challenger' | 'verifier' | 'judge' | 'fast';

export interface ThinkingTraceStep {
  turnId?: string;
  id?: CouncilMemberId;
  role: string;
  model: string;
  provider?: ProviderId;
  requestedModel?: string;
  actualModel?: string;
  summary: string;
  round?: 1 | 2;
  replyTo?: string;
  fallbackUsed?: boolean;
  citations?: GroundedCitation[];
}

export interface OrchestratorChatPayload {
  prompt: string;
  history: HistoryItem[];
  mode: 'normal' | 'fast' | 'debate';
  roleName?: string;
  roleRules?: string;
  skills?: { name: string; content: string }[];
  attachments?: AttachmentPayload[];
  personalIntelligence?: {
    interests?: string;
    learningStyle?: string;
    preferredTone?: string;
    customInstructions?: string;
    memories?: string[];
  };
  useWebSearch?: boolean;
}

export interface SSEWriter {
  send: (event: string, data: unknown) => void;
  isClosed?: () => boolean;
}

export interface AdaptiveContextResult {
  systemInstruction: string;
  usedMemories: string[];
  budgetedHistory: HistoryItem[];
  contextualPrompt: string;
  budgetReport: ContextBudgetReport;
  attachmentReport?: AttachmentContextReport;
  allowTables?: boolean;
}

export interface IntelligenceOrchestratorOptions {
  router: ModelRouter;
  buildAdaptiveContext: (
    payload: OrchestratorChatPayload,
    options?: {
      requestInteractiveCanvas?: boolean;
      allowTables?: boolean;
      isDebateMode?: boolean;
      enableWebGrounding?: boolean;
      includeFormatCheck?: boolean;
    },
  ) => AdaptiveContextResult;
  sanitizeFriendlyError: (err: unknown) => string;
  normalRequestTimeoutMs?: number;
  debateSeatTimeoutMs?: number;
  debateJudgeTimeoutMs?: number;
}

const DEBATE_R1_SEAT_MAX_TOKENS = 700;
const DEBATE_R2_SEAT_MAX_TOKENS = 480;
const DEBATE_EXCERPT_MAX_CHARS = 1_200;
const DEFAULT_NORMAL_REQUEST_TIMEOUT_MS = 75_000;
const DEFAULT_DEBATE_SEAT_TIMEOUT_MS = 28_000;
const DEFAULT_DEBATE_JUDGE_TIMEOUT_MS = 45_000;

function extractAttachedUrlSources(
  attachments: OrchestratorChatPayload['attachments'],
): string[] {
  if (!Array.isArray(attachments) || attachments.length === 0) return [];
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const att of attachments) {
    if (att?.type !== 'url') continue;
    const candidates: string[] = [];
    if (typeof att.name === 'string' && /^https?:\/\//i.test(att.name.trim())) {
      candidates.push(att.name.trim());
    }
    if (typeof att.content === 'string') {
      const firstUrlMatch = att.content.match(/https?:\/\/[^\s<>()[\]"'`]+/i);
      if (firstUrlMatch?.[0]) {
        candidates.push(firstUrlMatch[0]);
      }
    }
    for (const raw of candidates) {
      const validated = validateAndCanonicalizeCitationUrl(raw);
      if (validated && !seen.has(validated.canonicalUri)) {
        seen.add(validated.canonicalUri);
        urls.push(validated.uri);
      }
    }
  }
  return urls;
}

function mergeUniqueStrings(lists: Array<string[] | undefined>, maxItems = 12): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const cleaned = typeof raw === 'string' ? raw.trim() : '';
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(cleaned);
      if (merged.length >= maxItems) return merged;
    }
  }
  return merged;
}

function extractEvidenceDomains(citations: GroundedCitation[]): string[] {
  const seen = new Set<string>();
  const domains: string[] = [];
  for (const cite of citations) {
    let domain = (cite.domain || '').trim().toLowerCase().replace(/^www\./, '');
    if (domain === 'vertexaisearch.cloud.google.com' && cite.title) {
      const titleDomain = cite.title
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .split('/')[0];
      if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(titleDomain)) {
        domain = titleDomain;
      }
    }
    if (!domain || seen.has(domain)) continue;
    seen.add(domain);
    domains.push(domain);
  }
  return domains;
}

const DEBATE_CROSS_EXAM_COMPLEXITY_PATTERN =
  /\b(vs\.?|versus|compare|comparison|trade-?off|evaluate|pros?\s+and\s+cons?|better|choose|choosing|should\s+(i|we)|recommend|strategy|architect(?:ure)?|design|migration|refactor|audit|review|debug|root\s+cause|optimize|scale|scaling|security|multi-tenant|monolith|microservices|event\s+sourcing|debate|critique|analyze|analyse|risks?|benchmark)\b/i;

export function truncateDebateExcerpt(
  text: string,
  maxChars = DEBATE_EXCERPT_MAX_CHARS,
): string {
  const clean = (text || '').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(120, maxChars - 18)).trimEnd()}\n…[truncated]`;
}

export function buildDebateSpecialistSystemInstruction(
  baseSystemInstruction: string,
): string {
  // Defensive boundary check only if a custom injected test helper bypassed includeFormatCheck: false
  const markerIdx = baseSystemInstruction.indexOf('\nFINAL FORMAT CHECK FOR THIS TURN');
  const base = (markerIdx === -1 ? baseSystemInstruction : baseSystemInstruction.slice(0, markerIdx)).trim();
  return `${base}\n\nCOUNCIL TURN BREVITY:\nBe dense, concrete, and non-redundant. Skip preambles and stick strictly to your assigned specialist lens.`;
}

/**
 * Determines whether Strong Debate should run Round 2 cross-examination or proceed
 * directly from Round 1 to Final Judge synthesis.
 *
 * - Always skips Round 2 when fewer than 2 Round 1 seats succeeded (avoids wasted calls on unavailable seats).
 * - Always runs Round 2 for comparative, architectural, strategic, multi-constraint, multi-turn,
 *   or attachment-backed prompts so deep reasoning quality is preserved.
 * - Streamlines concise, single-concept prompts into 1-Round + Judge (4 calls instead of 7).
 */
export function shouldRunDebateCrossExamination(
  payload: Pick<OrchestratorChatPayload, 'prompt' | 'attachments'>,
  r1ActiveCount: number,
  historyTurns: number,
): boolean {
  if (r1ActiveCount < 2) return false;
  if ((payload.attachments?.length ?? 0) > 0) return true;
  if (historyTurns >= 2) return true;

  const prompt = (payload.prompt || '').trim();
  if (prompt.length >= 140) return true;
  if (prompt.includes('```')) return true;
  if ((prompt.match(/\?/g) || []).length >= 2) return true;
  if (/\n\s*[-*1-9]/.test(prompt)) return true;

  return DEBATE_CROSS_EXAM_COMPLEXITY_PATTERN.test(prompt);
}

function createLinkedTimeoutController(
  parentSignal: AbortSignal | undefined,
  timeoutMs: number,
): {
  signal: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  let cleaned = false;

  const onParentAbort = () => {
    controller.abort();
  };

  if (parentSignal?.aborted) {
    controller.abort();
  } else {
    parentSignal?.addEventListener('abort', onParentAbort, { once: true });
  }

  const timer = setTimeout(() => {
    if (!controller.signal.aborted) {
      timedOut = true;
      controller.abort();
    }
  }, timeoutMs);

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  };

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup,
  };
}

/**
 * Classifies a chat payload into an authoritative `TaskKind` (Stage 2 & Stage 3).
 */
export function classifyChatTask(
  payload: Pick<OrchestratorChatPayload, 'prompt' | 'mode' | 'useWebSearch'>,
  options: {
    enableWebGrounding: boolean;
    requestInteractiveCanvas: boolean;
  },
): TaskKind {
  if (payload.mode === 'fast') {
    return 'fast';
  }
  if (options.requestInteractiveCanvas) {
    return 'canvas';
  }
  if (payload.useWebSearch || options.enableWebGrounding) {
    return 'grounded_search';
  }

  const p = payload.prompt.toLowerCase();
  if (
    /\b(code|typescript|javascript|python|rust|sql|react|html|css|component|function|bug|refactor|regex|compile|dockerfile|algorithm|api|schema)\b/.test(
      p,
    )
  ) {
    return 'code';
  }
  if (
    /\b(prove|theorem|math|calculus|probability|trade-?off|architecture|system design|compare|analyze|derivation|logic|complexity)\b/.test(
      p,
    )
  ) {
    return 'reasoning';
  }
  return 'normal';
}

export const classifyTaskIntent = classifyChatTask;

export class IntelligenceOrchestrator {
  private readonly router: ModelRouter;
  private readonly buildAdaptiveContext: IntelligenceOrchestratorOptions['buildAdaptiveContext'];
  private readonly sanitizeFriendlyError: (err: unknown) => string;
  private readonly normalRequestTimeoutMs: number;
  private readonly debateSeatTimeoutMs: number;
  private readonly debateJudgeTimeoutMs: number;

  constructor(options?: Partial<IntelligenceOrchestratorOptions>) {
    this.router = options?.router ?? defaultModelRouter;
    this.buildAdaptiveContext =
      options?.buildAdaptiveContext ??
      ((payload) => ({
        systemInstruction: 'You are Ultron AI.',
        usedMemories: [],
        budgetedHistory: payload.history ?? [],
        contextualPrompt: payload.prompt,
        budgetReport: {
          memoriesTotal: 0,
          memoriesSelected: 0,
          skillsTotal: 0,
          skillsSelected: 0,
          historyTurnsIncluded: (payload.history ?? []).length,
          estimatedContextTokens: Math.ceil((payload.prompt || '').length / 4),
        },
        allowTables: true,
      }));
    this.sanitizeFriendlyError =
      options?.sanitizeFriendlyError ??
      ((err) => (err instanceof Error ? err.message : String(err)));
    this.normalRequestTimeoutMs =
      options?.normalRequestTimeoutMs ?? DEFAULT_NORMAL_REQUEST_TIMEOUT_MS;
    this.debateSeatTimeoutMs =
      options?.debateSeatTimeoutMs ?? DEFAULT_DEBATE_SEAT_TIMEOUT_MS;
    this.debateJudgeTimeoutMs =
      options?.debateJudgeTimeoutMs ?? DEFAULT_DEBATE_JUDGE_TIMEOUT_MS;
  }

  getRouter(): ModelRouter {
    return this.router;
  }

  /**
   * Executes Normal, Fast, Research, Code, or Interactive Canvas mode with capability-aware routing,
   * truthful web-search claim rules (Stage 10), and incremental SSE streaming.
   */
  async runNormalMode(
    payload: OrchestratorChatPayload,
    writer: SSEWriter,
    onSuccess?: () => void,
    parentSignal?: AbortSignal,
  ): Promise<void> {
    const isCancelled = (): boolean =>
      Boolean(parentSignal?.aborted || writer.isClosed?.());
    const safeSend = (event: string, data: unknown): void => {
      if (isCancelled()) return;
      writer.send(event, data);
    };

    if (isCancelled()) return;

    let ingestedAttachments;
    try {
      ingestedAttachments = ingestChatAttachments(payload.attachments);
    } catch (ingestErr) {
      if (isCancelled()) return;
      const msg =
        ingestErr instanceof AttachmentIngestionError
          ? ingestErr.message
          : this.sanitizeFriendlyError(ingestErr);
      safeSend('error', {
        message: msg,
        ...(ingestErr instanceof AttachmentIngestionError ? { code: ingestErr.code } : {}),
      });
      return;
    }

    const normalizedPayload: OrchestratorChatPayload = {
      ...payload,
      attachments: ingestedAttachments.attachments,
    };
    const hasValidatedImages = ingestedAttachments.validatedImages.length > 0;

    const requestInteractiveCanvas =
      normalizedPayload.mode !== 'fast' &&
      detectInteractiveCanvasRequest(normalizedPayload.prompt);
    const explicitWebSearchRequested = normalizedPayload.useWebSearch === true;
    const heuristicWebGrounding =
      normalizedPayload.mode !== 'fast' &&
      normalizedPayload.useWebSearch !== false &&
      !requestInteractiveCanvas &&
      needsWebGrounding(normalizedPayload.prompt);
    const wantsWebGrounding = explicitWebSearchRequested || heuristicWebGrounding;
    const fastModeBlockedWebSearch =
      normalizedPayload.mode === 'fast' && explicitWebSearchRequested;
    const allowTables = needsComparisonTable(normalizedPayload.prompt);

    let taskKind = classifyChatTask(normalizedPayload, {
      enableWebGrounding: wantsWebGrounding,
      requestInteractiveCanvas,
    });

    // Stage 10 + Phase 2A + Phase 3 + Phase 4: Determine web grounding & vision capability BEFORE
    // building adaptive context so prompts and routing stay strictly truthful.
    let actuallyEnableWebSearch = false;
    let groundingUnavailable = false;
    if (fastModeBlockedWebSearch) {
      actuallyEnableWebSearch = false;
      groundingUnavailable = true;
    } else if (taskKind === 'grounded_search') {
      const initialGroundedCandidates = this.router.selectCandidates('grounded_search', {
        requireGroundedSearch: true,
        hasImageAttachments: hasValidatedImages,
      });
      if (initialGroundedCandidates.length > 0) {
        actuallyEnableWebSearch = true;
      } else if (!explicitWebSearchRequested) {
        taskKind = classifyChatTask(
          { ...normalizedPayload, useWebSearch: false },
          {
            enableWebGrounding: false,
            requestInteractiveCanvas,
          },
        );
        actuallyEnableWebSearch = false;
        groundingUnavailable = true;
      } else {
        // Explicit web search was requested by the user and no web-search provider is configured:
        // keep requireGroundedSearch=true so executeTask fails truthfully rather than silently fabricating search.
        actuallyEnableWebSearch = true;
      }
    }

    const adaptive = this.buildAdaptiveContext(normalizedPayload, {
      requestInteractiveCanvas,
      allowTables,
      isDebateMode: false,
      enableWebGrounding: actuallyEnableWebSearch,
    });

    // Re-check grounded candidate availability against actual budgeted context tokens
    if (taskKind === 'grounded_search' && actuallyEnableWebSearch) {
      const budgetedGroundedCandidates = this.router.selectCandidates('grounded_search', {
        requireGroundedSearch: true,
        hasImageAttachments: hasValidatedImages,
        estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
      });
      if (budgetedGroundedCandidates.length === 0 && !explicitWebSearchRequested) {
        taskKind = classifyChatTask(
          { ...payload, useWebSearch: false },
          {
            enableWebGrounding: false,
            requestInteractiveCanvas,
          },
        );
        actuallyEnableWebSearch = false;
        groundingUnavailable = true;
      }
    }

    const stageLabel =
      payload.mode === 'fast'
        ? 'Streaming ultra-fast response…'
        : requestInteractiveCanvas
          ? 'Building Interactive Live Canvas…'
          : actuallyEnableWebSearch
            ? 'Searching live web sources & synthesizing…'
            : taskKind === 'code'
              ? 'Synthesizing engineering & code solution…'
              : 'Synthesizing response…';

    safeSend('status', {
      stepIndex: 1,
      totalSteps: 1,
      stage: stageLabel,
    });

    let citations: GroundedCitation[] = [];
    const normalTimeoutMs = Math.max(50, this.normalRequestTimeoutMs);
    const normalPerAttemptTimeoutMs = Math.min(
      45_000,
      Math.max(25, Math.floor(normalTimeoutMs * 0.65)),
    );
    const normalGuard = createLinkedTimeoutController(parentSignal, normalTimeoutMs);

    try {
      const runAttempt = (
        targetTask: TaskKind,
        useGrounding: boolean,
        requireGrounding: boolean,
        systemInstructionOverride?: string,
      ) =>
        this.router.executeTask(
          targetTask,
          {
            systemInstruction: systemInstructionOverride ?? adaptive.systemInstruction,
            history: adaptive.budgetedHistory,
            prompt: adaptive.contextualPrompt,
            attachments: normalizedPayload.attachments,
          },
          {
            enableWebGrounding: useGrounding,
            requireGroundedSearch: requireGrounding,
            requireImageInput: hasValidatedImages,
            lowLatency: normalizedPayload.mode === 'fast',
            estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
            timeoutMs: normalPerAttemptTimeoutMs,
            parentSignal: normalGuard.signal,
            onBeforeRetryOrFallback: () => {
              if (isCancelled()) return;
              citations = [];
              safeSend('reset', {});
            },
            onDelta: (piece) => {
              if (isCancelled()) return;
              const cleanChunk = sanitizeStreamDeltaChunk(piece);
              if (cleanChunk) {
                safeSend('delta', { text: cleanChunk });
              }
            },
            onCitations: (incoming) => {
              if (isCancelled() || !useGrounding) return;
              citations = mergeUniqueCitations(citations, incoming);
              if (citations.length > 0) {
                safeSend('citations', { citations });
              }
            },
          },
        );

      let exec;
      let degradedFromGrounded = false;
      try {
        exec = await runAttempt(
          taskKind,
          actuallyEnableWebSearch,
          !fastModeBlockedWebSearch &&
            (explicitWebSearchRequested ||
              (taskKind === 'grounded_search' && actuallyEnableWebSearch)),
        );
      } catch (primaryErr) {
        // If grounding was opportunistic (not explicitly required by the user) and all grounded models failed
        // at runtime, fall back to an approved ungrounded model and explicitly report grounding unavailability.
        if (
          taskKind === 'grounded_search' &&
          !explicitWebSearchRequested &&
          !isCancelled() &&
          !normalGuard.didTimeout()
        ) {
          const fallbackTask = classifyChatTask(
            { ...payload, useWebSearch: false },
            {
              enableWebGrounding: false,
              requestInteractiveCanvas,
            },
          );
          const ungroundedBaseInstruction = stripWebGroundingSection(adaptive.systemInstruction);
          const ungroundedFallbackInstruction = `${ungroundedBaseInstruction.trimEnd()}\n\nLIVE WEB GROUNDING UNAVAILABLE:\nLive web search is not available for this turn. Answer directly in plain prose without outputting search queries or tool-call JSON, and explicitly note uncertainty for time-sensitive facts.`;
          citations = [];
          safeSend('reset', {});
          safeSend('status', {
            stepIndex: 1,
            totalSteps: 1,
            stage: 'Live web grounding unavailable — switching to ungrounded fallback…',
          });
          actuallyEnableWebSearch = false;
          groundingUnavailable = true;
          degradedFromGrounded = true;
          exec = await runAttempt(
            fallbackTask,
            false,
            false,
            ungroundedFallbackInstruction,
          );
        } else {
          throw primaryErr;
        }
      }

      if (isCancelled()) {
        return;
      }

      const execAdapter = this.router.getAdapter(exec.provider);
      const adapterSupportsGrounding = Boolean(
        execAdapter?.supportsWebSearch || execAdapter?.supportsWebGrounding,
      );
      const adapterSupportsImages = Boolean(
        execAdapter?.supportsImageAttachments !== false,
      );
      const groundingRequested = wantsWebGrounding;
      const attachedUrlSources = extractAttachedUrlSources(normalizedPayload.attachments);
      const attachmentReport: AttachmentContextReport | undefined = adaptive.attachmentReport
        ? {
            ...adaptive.attachmentReport,
            imageUnderstandingUsed: Boolean(hasValidatedImages && adapterSupportsImages),
          }
        : ingestedAttachments.attachments.length > 0
          ? {
              totalAttachments: ingestedAttachments.attachments.length,
              validatedImagesCount: ingestedAttachments.validatedImages.length,
              placeholderImagesCount: ingestedAttachments.placeholderImageNames.length,
              documentsCount: ingestedAttachments.extractedDocumentCount,
              urlsCount: ingestedAttachments.urlCount,
              truncatedCount: 0,
              omittedCount: 0,
              imageUnderstandingUsed: Boolean(hasValidatedImages && adapterSupportsImages),
              warnings: ingestedAttachments.warnings,
              items: [],
            }
          : undefined;

      if (groundingRequested && actuallyEnableWebSearch && adapterSupportsGrounding) {
        citations = mergeUniqueCitations(citations, exec.result.citations);
      } else {
        citations = [];
      }

      const searchQueries =
        groundingRequested && actuallyEnableWebSearch && adapterSupportsGrounding
          ? mergeUniqueStrings([exec.result.searchQueries])
          : [];
      const claimSupports: GroundedClaimSupport[] =
        groundingRequested && actuallyEnableWebSearch && adapterSupportsGrounding
          ? (exec.result.claimSupports ?? [])
          : [];
      const searchExecuted = Boolean(
        groundingRequested &&
          actuallyEnableWebSearch &&
          adapterSupportsGrounding &&
          exec.result.searchExecuted === true,
      );

      let researchStatus: ResearchGroundingReport['status'];
      let groundingUsed = false;
      let groundingNotice: string | undefined;

      if (!groundingRequested) {
        researchStatus = 'not_requested';
        groundingUsed = false;
        groundingUnavailable = false;
      } else if (fastModeBlockedWebSearch) {
        researchStatus = 'unavailable';
        groundingUsed = false;
        groundingUnavailable = true;
        groundingNotice =
          'Fast Mode prioritizes ultra-low latency and does not run live web search. Switch to Normal Mode or Strong Debate for web-grounded research.';
      } else if (groundingUnavailable || !actuallyEnableWebSearch || !adapterSupportsGrounding) {
        researchStatus = 'unavailable';
        groundingUsed = false;
        groundingUnavailable = true;
        groundingNotice =
          'Live web search grounding was unavailable for this response — answered using an ungrounded fallback model. Verify time-sensitive facts independently.';
      } else if (!searchExecuted) {
        researchStatus = citations.length === 0 ? 'grounded_no_sources' : 'unavailable';
        groundingUsed = false;
        groundingUnavailable = citations.length > 0;
        groundingNotice =
          citations.length > 0
            ? 'Live web search did not execute for this response, so the answer is not labeled as web-grounded. Returned citation links are preserved for reference; verify time-sensitive facts independently.'
            : 'Live web search was enabled on a grounded model, but no external web search results were retrieved for this answer. Treat factual claims as model-generated and verify independently.';
      } else if (citations.length === 0) {
        researchStatus = 'grounded_no_sources';
        groundingUsed = false;
        groundingUnavailable = false;
        groundingNotice =
          'Live web search executed, but no verifiable public sources were returned after URL safety filtering. Treat factual claims cautiously and verify independently.';
      } else {
        researchStatus = 'grounded';
        groundingUsed = true;
        groundingUnavailable = false;
      }

      const cleanedText = sanitizeResponseMarkdown(exec.result.text, {
        allowTables: adaptive.allowTables ?? allowTables,
      });

      const urlAudit = auditGroundedResponseUrls(
        cleanedText,
        citations,
        attachedUrlSources,
      );

      const researchReport: ResearchGroundingReport = {
        status: researchStatus,
        searchExecuted,
        searchQueries,
        verifiedSourceCount: citations.length,
        duplicateSourcesFiltered: exec.result.duplicateCitationsFiltered ?? 0,
        unsafeSourcesRejected: exec.result.unsafeCitationsRejected ?? 0,
        supportedClaimCount: claimSupports.length,
        unverifiedUrlsInText: urlAudit.unverifiedUrlsInText,
        retrievedEvidenceDomains: extractEvidenceDomains(citations),
        attachedUrlSources,
      };

      if (groundingRequested || groundingUnavailable) {
        safeSend('grounding_status', {
          requested: groundingRequested,
          used: groundingUsed,
          unavailable: groundingUnavailable,
          status: researchReport.status,
          verifiedSourceCount: researchReport.verifiedSourceCount,
          searchExecuted: researchReport.searchExecuted,
          researchReport,
          ...(groundingNotice ? { notice: groundingNotice } : {}),
        });
      }

      if (citations.length > 0) {
        safeSend('citations', { citations });
      }

      const canvasPayload =
        payload.mode !== 'fast'
          ? extractInteractiveCanvasPayload(cleanedText, payload.prompt)
          : null;

      // Stage 10 + Phase 3: Truthful thinkingLabel & trace step — never claim web verification
      // unless live web search actually executed AND returned verified sources.
      const thinkingLabel =
        payload.mode === 'fast'
          ? '⚡ Fast Mode'
          : canvasPayload
            ? '⚡ Interactive Canvas'
            : groundingUsed && searchExecuted && citations.length > 0
              ? '🌐 Grounded Research'
              : '⚡ Quick Answer';

      const fallbackUsed = exec.isFallback || degradedFromGrounded;

      const thinkingSteps: ThinkingTraceStep[] = [
        {
          id: 'fast',
          role:
            payload.mode === 'fast'
              ? 'Fast Responder'
              : canvasPayload
                ? 'Interactive Canvas Architect'
                : groundingUsed && searchExecuted && citations.length > 0
                  ? 'Grounded Research Synthesizer'
                  : 'Primary Synthesizer',
          model: exec.label,
          provider: exec.provider,
          requestedModel: exec.requestedModel,
          actualModel: exec.actualModel,
          summary:
            groundingUsed && searchExecuted && citations.length > 0
              ? `Synthesized web-grounded response via ${exec.label} (${citations.length} verified ${citations.length === 1 ? 'source' : 'sources'}${claimSupports.length > 0 ? `, ${claimSupports.length} claim-backed segments` : ''}).`
              : groundingRequested && !searchExecuted && citations.length > 0
                ? `Live web search did not execute via ${exec.label} (${citations.length} reference ${citations.length === 1 ? 'citation' : 'citations'} preserved; answer not labeled as web-grounded).`
                : researchStatus === 'grounded_no_sources'
                  ? `Live web search was enabled via ${exec.label}, but no verifiable external sources were retrieved.`
                  : groundingUnavailable
                    ? `Live web search grounding unavailable — synthesized ungrounded response via ${exec.label}.`
                    : `Synthesized response via ${exec.label}.`,
          fallbackUsed,
          ...(citations.length > 0 ? { citations } : {}),
        },
      ];

      safeSend('trace', {
        thinkingLabel,
        thinkingSteps,
        usedMemories: adaptive.usedMemories,
        contextBudget: adaptive.budgetReport,
        ...(attachmentReport ? { attachmentReport } : {}),
        routingTrace: exec.routingTrace,
        groundingRequested,
        groundingUsed,
        groundingUnavailable,
        researchReport,
        ...(groundingNotice ? { groundingNotice } : {}),
      });

      onSuccess?.();

      safeSend('done', {
        fullText: cleanedText,
        thinkingLabel,
        thinkingSteps,
        modelUsed: exec.label,
        requestedModel: exec.requestedModel,
        actualModel: exec.actualModel,
        fallbackUsed,
        usedMemories: adaptive.usedMemories,
        contextBudget: adaptive.budgetReport,
        ...(attachmentReport ? { attachmentReport } : {}),
        citations,
        routingTrace: exec.routingTrace,
        groundingRequested,
        groundingUsed,
        groundingUnavailable,
        researchReport,
        ...(groundingNotice ? { groundingNotice } : {}),
        ...(canvasPayload ?? {}),
      });
    } catch (err) {
      if (isCancelled()) {
        return;
      }
      const message = normalGuard.didTimeout()
        ? 'The request timed out before a complete response could be synthesized. Please retry or narrow your query.'
        : this.sanitizeFriendlyError(err);
      safeSend('error', { message });
    } finally {
      normalGuard.cleanup();
    }
  }

  /**
   * Executes Adaptive 4-AI Strong Debate Mode (Round 1: 3 parallel specialist models;
   * Round 2: cross-examination rebuttals when prompt complexity & R1 participation warrant it;
   * Final Verdict: Judge Ultron synthesis).
   * Enforces per-seat timeout budgets, cancellation safety, grounded fallback reporting,
   * and truthful partial-failure handling without fabricating consensus.
   */
  async runStrongDebateMode(
    payload: OrchestratorChatPayload,
    writer: SSEWriter,
    onSuccess?: () => void,
    parentSignal?: AbortSignal,
  ): Promise<void> {
    const isCancelled = (): boolean =>
      Boolean(parentSignal?.aborted || writer.isClosed?.());
    const safeSend = (event: string, data: unknown): void => {
      if (isCancelled()) return;
      writer.send(event, data);
    };

    if (isCancelled()) return;

    let ingestedAttachments;
    try {
      ingestedAttachments = ingestChatAttachments(payload.attachments);
    } catch (ingestErr) {
      if (isCancelled()) return;
      const msg =
        ingestErr instanceof AttachmentIngestionError
          ? ingestErr.message
          : this.sanitizeFriendlyError(ingestErr);
      safeSend('error', {
        message: msg,
        ...(ingestErr instanceof AttachmentIngestionError ? { code: ingestErr.code } : {}),
      });
      return;
    }

    const normalizedPayload: OrchestratorChatPayload = {
      ...payload,
      attachments: ingestedAttachments.attachments,
    };
    const hasValidatedImages = ingestedAttachments.validatedImages.length > 0;
    const textOnlyAttachments = ingestedAttachments.attachments.filter(
      (a) => !a.validatedImage && !(a.isImage && a.content.startsWith('data:image/')),
    );

    const allowTables = needsComparisonTable(normalizedPayload.prompt);
    const wantsWebGrounding =
      normalizedPayload.useWebSearch === true ||
      (normalizedPayload.useWebSearch !== false && needsWebGrounding(normalizedPayload.prompt));

    const adaptive = this.buildAdaptiveContext(normalizedPayload, {
      requestInteractiveCanvas: false,
      allowTables,
      isDebateMode: true,
      enableWebGrounding: wantsWebGrounding,
      includeFormatCheck: false,
    });

    const baseWithoutWebGrounding = wantsWebGrounding
      ? stripWebGroundingSection(adaptive.systemInstruction)
      : adaptive.systemInstruction;
    const specialistSystemInstruction = buildDebateSpecialistSystemInstruction(
      baseWithoutWebGrounding,
    );
    const groundedSpecialistSystemInstruction = wantsWebGrounding
      ? buildDebateSpecialistSystemInstruction(adaptive.systemInstruction)
      : specialistSystemInstruction;
    const judgeAllowsTables = adaptive.allowTables ?? allowTables;
    const judgeSystemInstruction = adaptive.systemInstruction.includes('FINAL FORMAT CHECK FOR THIS TURN')
      ? adaptive.systemInstruction
      : `${adaptive.systemInstruction.trimEnd()}\n${buildFinalFormatCheckDirective(judgeAllowsTables)}`;
    const r1History = adaptive.budgetedHistory.slice(-4);
    const judgeHistory = adaptive.budgetedHistory.slice(-6);
    const seatTimeoutMs = Math.max(50, this.debateSeatTimeoutMs);
    const seatPerAttemptTimeoutMs = Math.min(
      18_000,
      Math.max(25, Math.floor(seatTimeoutMs * 0.65)),
    );
    const judgeTimeoutMs = Math.max(50, this.debateJudgeTimeoutMs);
    const judgePerAttemptTimeoutMs = Math.min(
      25_000,
      Math.max(25, Math.floor(judgeTimeoutMs * 0.6)),
    );

    interface CouncilSeatResult {
      turnId: string;
      id: CouncilMemberId;
      role: string;
      model: string;
      provider?: ProviderId;
      requestedModel?: string;
      actualModel?: string;
      text: string;
      round: 1 | 2;
      replyTo?: string;
      fallbackUsed: boolean;
      citations: GroundedCitation[];
      searchExecuted?: boolean;
      searchQueries?: string[];
      claimSupports?: GroundedClaimSupport[];
      duplicateCitationsFiltered?: number;
      unsafeCitationsRejected?: number;
      failed?: boolean;
      routingTrace?: RoutingDecisionTrace;
    }

    const runCouncilTurn = async (params: {
      turnId: string;
      id: CouncilMemberId;
      role: string;
      round: 1 | 2;
      replyTo?: string;
      taskKind: TaskKind;
      roleDirective: string;
      promptText: string;
      history: HistoryItem[];
      maxTokens: number;
      enableWebGrounding?: boolean;
      includeImageAttachments?: boolean;
    }): Promise<CouncilSeatResult> => {
      if (isCancelled()) {
        throw new Error('Request aborted');
      }

      const seatHasImages = Boolean(params.includeImageAttachments && hasValidatedImages);
      const candidates = this.router.selectCandidates(params.taskKind, {
        preferGroundedSearch: Boolean(params.enableWebGrounding),
        hasImageAttachments: seatHasImages,
        estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
      });
      const initialModelLabel = candidates[0]?.label || 'Multi-Model Council';

      safeSend('model_start', {
        turnId: params.turnId,
        id: params.id,
        role: params.role,
        model: initialModelLabel,
        round: params.round,
        ...(params.replyTo ? { replyTo: params.replyTo } : {}),
      });

      const seatGuard = createLinkedTimeoutController(parentSignal, seatTimeoutMs);

      try {
        const seatBaseInstruction = params.enableWebGrounding
          ? groundedSpecialistSystemInstruction
          : specialistSystemInstruction;
        const imageAccessNote =
          hasValidatedImages && !seatHasImages
            ? '\n[IMAGE ACCESS LIMITATION: You are a text-only council specialist and did NOT receive raw image pixels for the attached image(s). Analyze the text/logical framing only, NEVER claim to have seen the image, and leave visual inspection to the multimodal Fact & Code Verifier and Final Judge.]'
            : '';
        const exec = await this.router.executeTask(
          params.taskKind,
          {
            systemInstruction: `${seatBaseInstruction}${imageAccessNote}\n\n${params.roleDirective}`,
            history: params.history,
            prompt: params.promptText,
            attachments: seatHasImages ? normalizedPayload.attachments : textOnlyAttachments,
            maxTokens: params.maxTokens,
          },
          {
            enableWebGrounding: params.enableWebGrounding,
            preferGroundedSearch: Boolean(params.enableWebGrounding),
            requireImageInput: seatHasImages,
            lowLatency: true,
            estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
            timeoutMs: seatPerAttemptTimeoutMs,
            parentSignal: seatGuard.signal,
            onBeforeRetryOrFallback: () => {
              safeSend('model_reset', {
                turnId: params.turnId,
                id: params.id,
                round: params.round,
              });
            },
            onDelta: (piece) => {
              if (isCancelled()) return;
              const cleanChunk = sanitizeStreamDeltaChunk(piece);
              if (cleanChunk) {
                safeSend('model_delta', {
                  turnId: params.turnId,
                  id: params.id,
                  role: params.role,
                  round: params.round,
                  ...(params.replyTo ? { replyTo: params.replyTo } : {}),
                  text: cleanChunk,
                });
              }
            },
          },
        );

        if (isCancelled()) {
          throw new Error('Request aborted');
        }

        const cleaned = sanitizeResponseMarkdown(exec.result.text, {
          allowTables: false,
        });

        const seatCitations = params.enableWebGrounding ? exec.result.citations : [];

        const completedStep: ThinkingTraceStep = {
          turnId: params.turnId,
          id: params.id,
          role: params.role,
          model: exec.label,
          provider: exec.provider,
          requestedModel: exec.requestedModel,
          actualModel: exec.actualModel,
          summary: cleaned,
          round: params.round,
          ...(params.replyTo ? { replyTo: params.replyTo } : {}),
          fallbackUsed: exec.isFallback,
          ...(seatCitations.length > 0 ? { citations: seatCitations } : {}),
        };

        safeSend('model_done', {
          ...completedStep,
          text: cleaned,
          step: completedStep,
        });

        return {
          turnId: params.turnId,
          id: params.id,
          role: params.role,
          model: exec.label,
          provider: exec.provider,
          requestedModel: exec.requestedModel,
          actualModel: exec.actualModel,
          text: cleaned,
          round: params.round,
          replyTo: params.replyTo,
          fallbackUsed: exec.isFallback,
          citations: seatCitations,
          ...(params.enableWebGrounding
            ? {
                searchExecuted: exec.result.searchExecuted,
                searchQueries: exec.result.searchQueries,
                claimSupports: exec.result.claimSupports,
                duplicateCitationsFiltered: exec.result.duplicateCitationsFiltered,
                unsafeCitationsRejected: exec.result.unsafeCitationsRejected,
              }
            : {}),
          failed: false,
          routingTrace: exec.routingTrace,
        };
      } catch (err) {
        if (isCancelled()) throw err;
        // Stage 11: Truthful failure reporting when a council seat fails or times out — never fabricate fake consensus
        const unavailableText = seatGuard.didTimeout()
          ? '_(Council seat timed out — Final Judge will synthesize strictly from the remaining verified council inputs.)_'
          : '_(Council seat temporarily unavailable — Final Judge will synthesize strictly from the remaining verified council inputs.)_';
        const unavailableStep: ThinkingTraceStep = {
          turnId: params.turnId,
          id: params.id,
          role: params.role,
          model: 'Unavailable',
          summary: unavailableText,
          round: params.round,
          ...(params.replyTo ? { replyTo: params.replyTo } : {}),
          fallbackUsed: true,
        };
        safeSend('model_done', {
          ...unavailableStep,
          text: unavailableText,
          step: unavailableStep,
        });
        return {
          turnId: params.turnId,
          id: params.id,
          role: params.role,
          model: 'Unavailable',
          text: unavailableText,
          round: params.round,
          replyTo: params.replyTo,
          fallbackUsed: true,
          citations: [],
          failed: true,
        };
      } finally {
        seatGuard.cleanup();
      }
    };

    try {
      // ======================================================================
      // ROUND 1: 3 Parallel Specialist Council Positions
      // ======================================================================
      safeSend('status', {
        stepIndex: 1,
        totalSteps: 3,
        stage: 'Round 1 · Council Specialists Analyzing in Parallel…',
      });

      const [r1Logic, r1Challenger, r1Verifier] = await Promise.all([
        runCouncilTurn({
          turnId: 'r1-logic',
          id: 'logic',
          role: 'Logic Checker',
          round: 1,
          taskKind: 'debate_proposer',
          roleDirective:
            '[COUNCIL ROLE — AI 1: LOGIC CHECKER (ROUND 1 OPENING)]\nLay out the strongest first-principles argument, structural architecture, and hidden assumptions in 4-5 concise bullet points.',
          promptText: adaptive.contextualPrompt,
          history: r1History,
          maxTokens: DEBATE_R1_SEAT_MAX_TOKENS,
        }),
        runCouncilTurn({
          turnId: 'r1-challenger',
          id: 'challenger',
          role: 'Critical Challenger',
          round: 1,
          taskKind: 'debate_challenger',
          roleDirective:
            '[COUNCIL ROLE — AI 2: CRITICAL CHALLENGER (ROUND 1 OPENING)]\nStress-test the premise. Expose blind spots, failure modes, security/scalability risks, and the strongest counter-arguments in 4-5 concise bullet points.',
          promptText: adaptive.contextualPrompt,
          history: r1History,
          maxTokens: DEBATE_R1_SEAT_MAX_TOKENS,
        }),
        runCouncilTurn({
          turnId: 'r1-verifier',
          id: 'verifier',
          role: 'Fact & Code Verifier',
          round: 1,
          taskKind: 'debate_analyst',
          roleDirective:
            '[COUNCIL ROLE — AI 3: FACT & CODE VERIFIER (ROUND 1 OPENING)]\nVerify real-world benchmarks, API/code accuracy, and practical engineering feasibility in 4-5 concise bullet points.',
          promptText: adaptive.contextualPrompt,
          history: r1History,
          maxTokens: DEBATE_R1_SEAT_MAX_TOKENS,
          enableWebGrounding: wantsWebGrounding,
          includeImageAttachments: hasValidatedImages,
        }),
      ]);

      if (isCancelled()) return;

      let allCitations = mergeUniqueCitations(
        mergeUniqueCitations(r1Logic.citations, r1Challenger.citations),
        r1Verifier.citations,
      );
      if (allCitations.length > 0) {
        safeSend('citations', { citations: allCitations });
      }

      const r1Seats = [r1Logic, r1Challenger, r1Verifier];
      const r1ActiveCount = r1Seats.filter((s) => !s.failed).length;
      const runRound2 = shouldRunDebateCrossExamination(
        payload,
        r1ActiveCount,
        adaptive.budgetedHistory.length,
      );

      // ======================================================================
      // ROUND 2: Adaptive Cross-Examination & Peer Rebuttals (Zero Duplicate History)
      // ======================================================================
      let r2Seats: CouncilSeatResult[] = [];
      if (runRound2) {
        safeSend('status', {
          stepIndex: 2,
          totalSteps: 3,
          stage: 'Round 2/3 · Cross-Examining Council Arguments…',
        });

        const compactRequest = truncateDebateExcerpt(adaptive.contextualPrompt, 1_800);
        const r1SummaryBlock = [
          `User Request:\n${compactRequest}`,
          `--- ROUND 1 COUNCIL POSITIONS ---`,
          `[Logic Checker (${r1Logic.model})]:\n${truncateDebateExcerpt(r1Logic.text)}`,
          `[Critical Challenger (${r1Challenger.model})]:\n${truncateDebateExcerpt(r1Challenger.text)}`,
          `[Fact & Code Verifier (${r1Verifier.model})]:\n${truncateDebateExcerpt(r1Verifier.text)}`,
        ].join('\n\n');

        const r2Tasks: Array<Promise<CouncilSeatResult>> = [];
        if (!r1Logic.failed) {
          r2Tasks.push(
            runCouncilTurn({
              turnId: 'r2-logic',
              id: 'logic',
              role: 'Logic Checker',
              round: 2,
              replyTo: 'Critical Challenger',
              taskKind: 'debate_proposer',
              roleDirective:
                '[COUNCIL ROLE — AI 1: LOGIC CHECKER (ROUND 2 REBUTTAL)]\nRespond directly to Critical Challenger and Fact & Code Verifier in 2-3 sharp bullet points. Concede valid risks and tighten the logical architecture.',
              promptText: r1SummaryBlock,
              history: [],
              maxTokens: DEBATE_R2_SEAT_MAX_TOKENS,
            }),
          );
        }
        if (!r1Challenger.failed) {
          r2Tasks.push(
            runCouncilTurn({
              turnId: 'r2-challenger',
              id: 'challenger',
              role: 'Critical Challenger',
              round: 2,
              replyTo: 'Logic Checker',
              taskKind: 'debate_challenger',
              roleDirective:
                '[COUNCIL ROLE — AI 2: CRITICAL CHALLENGER (ROUND 2 REBUTTAL)]\nCross-examine Logic Checker and Fact & Code Verifier in 2-3 sharp bullet points. Pinpoint any remaining unaddressed trade-offs or edge cases.',
              promptText: r1SummaryBlock,
              history: [],
              maxTokens: DEBATE_R2_SEAT_MAX_TOKENS,
            }),
          );
        }
        if (!r1Verifier.failed) {
          r2Tasks.push(
            runCouncilTurn({
              turnId: 'r2-verifier',
              id: 'verifier',
              role: 'Fact & Code Verifier',
              round: 2,
              replyTo: 'Logic Checker & Challenger',
              taskKind: 'debate_analyst',
              roleDirective:
                '[COUNCIL ROLE — AI 3: FACT & CODE VERIFIER (ROUND 2 VERIFICATION)]\nAudit the Round 1 claims from Logic Checker and Critical Challenger in 2-3 sharp bullet points. Confirm what holds up in practice.',
              promptText: r1SummaryBlock,
              history: [],
              maxTokens: DEBATE_R2_SEAT_MAX_TOKENS,
              enableWebGrounding: wantsWebGrounding,
              includeImageAttachments: hasValidatedImages,
            }),
          );
        }

        r2Seats = await Promise.all(r2Tasks);

        if (isCancelled()) return;

        for (const seat of r2Seats) {
          allCitations = mergeUniqueCitations(allCitations, seat.citations);
        }
        if (allCitations.length > 0) {
          safeSend('citations', { citations: allCitations });
        }
      }

      // ======================================================================
      // FINAL VERDICT: Judge (Ultron) Authoritative Synthesis
      // ======================================================================
      const totalStages = runRound2 ? 3 : 2;
      const judgeRound: 1 | 2 = runRound2 ? 2 : 1;

      safeSend('status', {
        stepIndex: totalStages,
        totalSteps: totalStages,
        stage: `Round ${totalStages}/${totalStages} · Final Judge (Ultron) Synthesizing Final Verdict…`,
      });

      const allSeats = [...r1Seats, ...r2Seats];
      const activeSeatCount = allSeats.filter((s) => !s.failed).length;

      const judgePromptSections = [
        `Original User Request:\n${adaptive.contextualPrompt}`,
        `--- ROUND 1 OPENING POSITIONS ---`,
        `[Logic Checker (${r1Logic.model})]:\n${truncateDebateExcerpt(r1Logic.text)}`,
        `[Critical Challenger (${r1Challenger.model})]:\n${truncateDebateExcerpt(r1Challenger.text)}`,
        `[Fact & Code Verifier (${r1Verifier.model})]:\n${truncateDebateExcerpt(r1Verifier.text)}`,
      ];

      if (r2Seats.length > 0) {
        judgePromptSections.push(`--- ROUND 2 CROSS-EXAMINATION ---`);
        for (const seat of r2Seats) {
          judgePromptSections.push(
            `[${seat.role} Rebuttal (${seat.model})]:\n${truncateDebateExcerpt(seat.text)}`,
          );
        }
      }

      judgePromptSections.push(
        `--- END COUNCIL TRANSCRIPT ---`,
        [
          'As AI 4 (Final Judge — Ultron), synthesize the definitive Final Verdict for the user.',
          'Resolve disagreements between the council models, incorporate the Critical Challenger’s valid edge-case warnings and the Fact & Code Verifier’s factual corrections, and deliver a comprehensive, crystal-clear, actionable response.',
          activeSeatCount < allSeats.length
            ? 'Note: If any council turn was unavailable above, do not fabricate its opinion—base your synthesis strictly on the verified council turns and your own direct analysis.'
            : 'Deliver the highest-caliber final answer directly.',
        ].join(' '),
      );

      const judgePrompt = judgePromptSections.join('\n\n');

      const judgeCandidates = this.router.selectCandidates('debate_judge', {
        preferGroundedSearch: wantsWebGrounding,
        hasImageAttachments: hasValidatedImages,
        estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
      });

      safeSend('model_start', {
        turnId: 'judge-verdict',
        id: 'judge',
        role: 'Final Judge (Ultron)',
        model: judgeCandidates[0]?.label || 'gemini-4-hydrogen',
        round: judgeRound,
      });

      const judgeGuard = createLinkedTimeoutController(parentSignal, judgeTimeoutMs);
      let judgeExec;
      try {
        judgeExec = await this.router.executeTask(
          'debate_judge',
          {
            systemInstruction: judgeSystemInstruction,
            history: judgeHistory,
            prompt: judgePrompt,
            attachments: normalizedPayload.attachments,
          },
          {
            enableWebGrounding: wantsWebGrounding,
            preferGroundedSearch: wantsWebGrounding,
            requireImageInput: hasValidatedImages,
            lowLatency: false,
            estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
            timeoutMs: judgePerAttemptTimeoutMs,
            parentSignal: judgeGuard.signal,
            onBeforeRetryOrFallback: () => {
              safeSend('model_reset', {
                turnId: 'judge-verdict',
                id: 'judge',
                round: judgeRound,
              });
              safeSend('reset', {});
            },
            onDelta: (piece) => {
              if (isCancelled()) return;
              const cleanChunk = sanitizeStreamDeltaChunk(piece);
              if (cleanChunk) {
                safeSend('model_delta', {
                  turnId: 'judge-verdict',
                  id: 'judge',
                  role: 'Final Judge (Ultron)',
                  round: judgeRound,
                  text: cleanChunk,
                });
                safeSend('delta', { text: cleanChunk });
              }
            },
            onCitations: (incoming) => {
              if (isCancelled() || !wantsWebGrounding) return;
              allCitations = mergeUniqueCitations(allCitations, incoming);
              if (allCitations.length > 0) {
                safeSend('citations', { citations: allCitations });
              }
            },
          },
        );
      } finally {
        judgeGuard.cleanup();
      }

      if (isCancelled()) return;

      const judgeAdapter = this.router.getAdapter(judgeExec.provider);
      const judgeGroundingSupported = Boolean(
        judgeAdapter?.supportsWebSearch || judgeAdapter?.supportsWebGrounding,
      );
      const judgeImagesSupported = Boolean(judgeAdapter?.supportsImageAttachments !== false);
      const verifierSeats = [r1Verifier, ...r2Seats.filter((s) => s.id === 'verifier')];
      const verifierGroundingSupported = verifierSeats.some((s) => {
        if (s.failed || !s.provider) return false;
        const adapter = this.router.getAdapter(s.provider);
        return Boolean(adapter?.supportsWebSearch || adapter?.supportsWebGrounding);
      });
      const groundingRequested = wantsWebGrounding;
      const attachedUrlSources = extractAttachedUrlSources(normalizedPayload.attachments);
      const attachmentReport: AttachmentContextReport | undefined = adaptive.attachmentReport
        ? {
            ...adaptive.attachmentReport,
            imageUnderstandingUsed: Boolean(hasValidatedImages && judgeImagesSupported),
          }
        : ingestedAttachments.attachments.length > 0
          ? {
              totalAttachments: ingestedAttachments.attachments.length,
              validatedImagesCount: ingestedAttachments.validatedImages.length,
              placeholderImagesCount: ingestedAttachments.placeholderImageNames.length,
              documentsCount: ingestedAttachments.extractedDocumentCount,
              urlsCount: ingestedAttachments.urlCount,
              truncatedCount: 0,
              omittedCount: 0,
              imageUnderstandingUsed: Boolean(hasValidatedImages && judgeImagesSupported),
              warnings: ingestedAttachments.warnings,
              items: [],
            }
          : undefined;

      if (groundingRequested) {
        if (judgeGroundingSupported) {
          allCitations = mergeUniqueCitations(allCitations, judgeExec.result.citations);
        }
      } else {
        allCitations = [];
      }

      if (allCitations.length > 0) {
        safeSend('citations', { citations: allCitations });
      }

      const cleanedVerdict = sanitizeResponseMarkdown(judgeExec.result.text, {
        allowTables: adaptive.allowTables ?? allowTables,
      });

      const judgeSearchExecuted = Boolean(
        groundingRequested &&
          judgeGroundingSupported &&
          judgeExec.result.searchExecuted === true,
      );
      const verifierSearchExecuted =
        groundingRequested &&
        verifierSeats.some((s) => {
          if (s.failed || !s.provider) return false;
          const adapter = this.router.getAdapter(s.provider);
          const supports = Boolean(
            adapter?.supportsWebSearch || adapter?.supportsWebGrounding,
          );
          return supports && s.searchExecuted === true;
        });
      const searchExecuted = judgeSearchExecuted || verifierSearchExecuted;
      const searchQueries = groundingRequested
        ? mergeUniqueStrings([
            ...verifierSeats.map((s) => s.searchQueries),
            judgeGroundingSupported ? judgeExec.result.searchQueries : undefined,
          ])
        : [];
      const totalSupportedClaims = groundingRequested
        ? verifierSeats.reduce((sum, s) => sum + (s.claimSupports?.length ?? 0), 0) +
          (judgeGroundingSupported ? (judgeExec.result.claimSupports?.length ?? 0) : 0)
        : 0;
      const duplicateSourcesFiltered = groundingRequested
        ? verifierSeats.reduce((sum, s) => sum + (s.duplicateCitationsFiltered ?? 0), 0) +
          (judgeGroundingSupported ? (judgeExec.result.duplicateCitationsFiltered ?? 0) : 0)
        : 0;
      const unsafeSourcesRejected = groundingRequested
        ? verifierSeats.reduce((sum, s) => sum + (s.unsafeCitationsRejected ?? 0), 0) +
          (judgeGroundingSupported ? (judgeExec.result.unsafeCitationsRejected ?? 0) : 0)
        : 0;

      let researchStatus: ResearchGroundingReport['status'];
      let groundingUsed = false;
      let groundingUnavailable = false;
      let judgeGroundingUnavailable = false;
      let groundingNotice: string | undefined;

      if (!groundingRequested) {
        researchStatus = 'not_requested';
      } else if (!judgeGroundingSupported && !verifierGroundingSupported) {
        researchStatus = 'unavailable';
        groundingUsed = false;
        groundingUnavailable = true;
        judgeGroundingUnavailable = true;
        groundingNotice =
          'Live web search grounding was unavailable during Strong Debate synthesis — final verdict was produced using ungrounded fallback models. Verify time-sensitive facts independently.';
      } else if (!searchExecuted) {
        researchStatus = allCitations.length === 0 ? 'grounded_no_sources' : 'unavailable';
        groundingUsed = false;
        groundingUnavailable = allCitations.length > 0;
        judgeGroundingUnavailable = !judgeGroundingSupported || allCitations.length > 0;
        groundingNotice =
          allCitations.length > 0
            ? 'Live web search did not execute during Strong Debate, so the final verdict is not labeled as web-grounded. Returned citation links are preserved for reference; verify time-sensitive facts independently.'
            : 'Live web search was enabled during Strong Debate, but no external web sources were retrieved. Treat factual claims as model-generated and verify independently.';
      } else if (allCitations.length === 0) {
        researchStatus = 'grounded_no_sources';
        groundingUsed = false;
        groundingUnavailable = false;
        judgeGroundingUnavailable = !judgeGroundingSupported;
        groundingNotice =
          'Live web search executed during Strong Debate, but no verifiable public sources were returned after URL safety filtering. Verify factual claims independently.';
      } else if (!judgeGroundingSupported && verifierSearchExecuted) {
        researchStatus = 'partial';
        groundingUsed = true;
        groundingUnavailable = false;
        judgeGroundingUnavailable = true;
        groundingNotice =
          'Final Judge fell back to an ungrounded model; live web grounding was only available during Fact & Code Verifier checks. Verify newly synthesized time-sensitive claims independently.';
      } else {
        researchStatus = 'grounded';
        groundingUsed = true;
        groundingUnavailable = false;
        judgeGroundingUnavailable = false;
      }

      const urlAudit = auditGroundedResponseUrls(
        cleanedVerdict,
        allCitations,
        attachedUrlSources,
      );

      const researchReport: ResearchGroundingReport = {
        status: researchStatus,
        searchExecuted,
        searchQueries,
        verifiedSourceCount: allCitations.length,
        duplicateSourcesFiltered,
        unsafeSourcesRejected,
        supportedClaimCount: totalSupportedClaims,
        unverifiedUrlsInText: urlAudit.unverifiedUrlsInText,
        retrievedEvidenceDomains: extractEvidenceDomains(allCitations),
        attachedUrlSources,
      };

      if (groundingRequested) {
        safeSend('grounding_status', {
          requested: groundingRequested,
          used: groundingUsed,
          unavailable: groundingUnavailable,
          judgeGroundingUnavailable,
          status: researchReport.status,
          verifiedSourceCount: researchReport.verifiedSourceCount,
          searchExecuted: researchReport.searchExecuted,
          researchReport,
          ...(groundingNotice ? { notice: groundingNotice } : {}),
        });
      }

      const judgeSummary =
        groundingRequested && !searchExecuted && allCitations.length > 0
          ? `Synthesized final verdict across ${activeSeatCount} verified council turns (live web search did not execute; ${allCitations.length} reference ${allCitations.length === 1 ? 'citation' : 'citations'} preserved).`
          : groundingUnavailable
            ? `Synthesized final verdict across ${activeSeatCount} verified council turns (live web grounding unavailable on fallback model).`
            : researchStatus === 'grounded_no_sources'
              ? `Synthesized final verdict across ${activeSeatCount} verified council turns (web search enabled, but 0 verifiable sources retrieved).`
              : judgeGroundingUnavailable
                ? `Synthesized final verdict across ${activeSeatCount} verified council turns (Final Judge ran on ungrounded fallback; Verifier citations remained grounded).`
                : `Synthesized final verdict across ${activeSeatCount} verified council turns.`;

      const judgeStep: ThinkingTraceStep = {
        turnId: 'judge-verdict',
        id: 'judge',
        role: 'Final Judge (Ultron)',
        model: judgeExec.label,
        provider: judgeExec.provider,
        requestedModel: judgeExec.requestedModel,
        actualModel: judgeExec.actualModel,
        summary: judgeSummary,
        round: judgeRound,
        fallbackUsed: judgeExec.isFallback,
        ...(allCitations.length > 0 ? { citations: allCitations } : {}),
      };

      safeSend('model_done', {
        ...judgeStep,
        text: cleanedVerdict,
        step: judgeStep,
      });

      const thinkingSteps: ThinkingTraceStep[] = [
        ...allSeats.map((s) => ({
          turnId: s.turnId,
          id: s.id,
          role: s.role,
          model: s.model,
          provider: s.provider,
          requestedModel: s.requestedModel,
          actualModel: s.actualModel,
          summary: s.text,
          round: s.round,
          ...(s.replyTo ? { replyTo: s.replyTo } : {}),
          fallbackUsed: s.fallbackUsed,
          ...(s.citations.length > 0 ? { citations: s.citations } : {}),
        })),
        {
          turnId: 'judge-verdict',
          id: 'judge',
          role: 'Final Judge (Ultron)',
          model: judgeExec.label,
          provider: judgeExec.provider,
          requestedModel: judgeExec.requestedModel,
          actualModel: judgeExec.actualModel,
          summary: judgeSummary,
          round: judgeRound,
          fallbackUsed: judgeExec.isFallback,
          ...(allCitations.length > 0 ? { citations: allCitations } : {}),
        },
      ];

      const anyFallback =
        allSeats.some((s) => s.fallbackUsed) || judgeExec.isFallback;

      safeSend('trace', {
        thinkingLabel: '🧠 4-AI Strong Debate',
        thinkingSteps,
        debateRounds: runRound2 ? 2 : 1,
        usedMemories: adaptive.usedMemories,
        contextBudget: adaptive.budgetReport,
        ...(attachmentReport ? { attachmentReport } : {}),
        routingTrace: judgeExec.routingTrace,
        groundingRequested,
        groundingUsed,
        groundingUnavailable,
        researchReport,
        ...(judgeGroundingUnavailable ? { judgeGroundingUnavailable } : {}),
        ...(groundingNotice ? { groundingNotice } : {}),
      });

      onSuccess?.();

      safeSend('done', {
        fullText: cleanedVerdict,
        thinkingLabel: '🧠 4-AI Strong Debate',
        thinkingSteps,
        debateRounds: runRound2 ? 2 : 1,
        modelUsed: judgeExec.label,
        requestedModel: judgeExec.requestedModel,
        actualModel: judgeExec.actualModel,
        fallbackUsed: anyFallback,
        usedMemories: adaptive.usedMemories,
        contextBudget: adaptive.budgetReport,
        ...(attachmentReport ? { attachmentReport } : {}),
        citations: allCitations,
        routingTrace: judgeExec.routingTrace,
        groundingRequested,
        groundingUsed,
        groundingUnavailable,
        researchReport,
        ...(judgeGroundingUnavailable ? { judgeGroundingUnavailable } : {}),
        ...(groundingNotice ? { groundingNotice } : {}),
      });
    } catch (err) {
      if (isCancelled()) {
        return;
      }
      safeSend('error', {
        message: this.sanitizeFriendlyError(err),
      });
    }
  }
}

export const defaultOrchestrator = new IntelligenceOrchestrator();
