import {
  type ContextBudgetReport,
  detectInteractiveCanvasRequest,
  extractInteractiveCanvasPayload,
  type GroundedCitation,
  type HistoryItem,
  mergeUniqueCitations,
  needsWebGrounding,
} from '../contextBudget.ts';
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
  attachments?: { name: string; content: string; type: 'file' | 'url'; isImage?: boolean }[];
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
    },
  ) => AdaptiveContextResult;
  sanitizeFriendlyError: (err: unknown) => string;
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
    const requestInteractiveCanvas =
      payload.mode !== 'fast' && detectInteractiveCanvasRequest(payload.prompt);
    const explicitWebSearchRequested = payload.useWebSearch === true;
    const heuristicWebGrounding =
      payload.mode !== 'fast' &&
      payload.useWebSearch !== false &&
      !requestInteractiveCanvas &&
      needsWebGrounding(payload.prompt);
    const wantsWebGrounding = explicitWebSearchRequested || heuristicWebGrounding;
    const allowTables = needsComparisonTable(payload.prompt);

    const adaptive = this.buildAdaptiveContext(payload, {
      requestInteractiveCanvas,
      allowTables,
      isDebateMode: false,
    });

    let taskKind = classifyChatTask(payload, {
      enableWebGrounding: wantsWebGrounding,
      requestInteractiveCanvas,
    });

    // Stage 10 + Phase 2A: Distinguish mandatory user-requested web search from opportunistic heuristic web grounding.
    // If web grounding was only heuristic (not explicitly requested by the user) and no web-search-capable
    // provider is configured or all grounded models fail at runtime, route as ungrounded chat and EXPLICITLY
    // report that live web grounding was unavailable.
    let actuallyEnableWebSearch = false;
    let groundingUnavailable = false;
    if (taskKind === 'grounded_search') {
      const groundedCandidates = this.router.selectCandidates('grounded_search', {
        requireGroundedSearch: true,
        estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
      });
      if (groundedCandidates.length > 0) {
        actuallyEnableWebSearch = true;
      } else if (!explicitWebSearchRequested) {
        taskKind = classifyChatTask(
          { ...payload, useWebSearch: false },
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

    writer.send('status', {
      stepIndex: 1,
      totalSteps: 1,
      stage: stageLabel,
    });

    let citations: GroundedCitation[] = [];

    try {
      const runAttempt = (targetTask: TaskKind, useGrounding: boolean, requireGrounding: boolean) =>
        this.router.executeTask(
          targetTask,
          {
            systemInstruction: adaptive.systemInstruction,
            history: adaptive.budgetedHistory,
            prompt: adaptive.contextualPrompt,
          },
          {
            enableWebGrounding: useGrounding,
            requireGroundedSearch: requireGrounding,
            lowLatency: payload.mode === 'fast',
            estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
            parentSignal,
            onBeforeRetryOrFallback: () => {
              citations = [];
              writer.send('reset', {});
            },
            onDelta: (piece) => {
              const cleanChunk = sanitizeStreamDeltaChunk(piece);
              if (cleanChunk) {
                writer.send('delta', { text: cleanChunk });
              }
            },
            onCitations: (incoming) => {
              citations = mergeUniqueCitations(citations, incoming);
              writer.send('citations', { citations });
            },
          },
        );

      let exec;
      let degradedFromGrounded = false;
      try {
        exec = await runAttempt(
          taskKind,
          actuallyEnableWebSearch,
          explicitWebSearchRequested
            ? true
            : taskKind === 'grounded_search' && actuallyEnableWebSearch,
        );
      } catch (primaryErr) {
        // If grounding was opportunistic (not explicitly required by the user) and all grounded models failed
        // at runtime, fall back to an approved ungrounded model and explicitly report grounding unavailability.
        if (
          taskKind === 'grounded_search' &&
          !explicitWebSearchRequested &&
          !parentSignal?.aborted &&
          !writer.isClosed?.()
        ) {
          const fallbackTask = classifyChatTask(
            { ...payload, useWebSearch: false },
            {
              enableWebGrounding: false,
              requestInteractiveCanvas,
            },
          );
          citations = [];
          writer.send('reset', {});
          writer.send('status', {
            stepIndex: 1,
            totalSteps: 1,
            stage: 'Live web grounding unavailable — switching to ungrounded fallback…',
          });
          actuallyEnableWebSearch = false;
          groundingUnavailable = true;
          degradedFromGrounded = true;
          exec = await runAttempt(fallbackTask, false, false);
        } else {
          throw primaryErr;
        }
      }

      if (parentSignal?.aborted || writer.isClosed?.()) {
        return;
      }

      const execAdapter = this.router.getAdapter(exec.provider);
      const groundingRequested = wantsWebGrounding;
      const groundingUsed = Boolean(
        actuallyEnableWebSearch &&
          (execAdapter?.supportsWebSearch || execAdapter?.supportsWebGrounding),
      );
      if (groundingRequested && !groundingUsed) {
        groundingUnavailable = true;
      }
      const groundingNotice = groundingUnavailable
        ? 'Live web search grounding was unavailable for this response — answered using an ungrounded fallback model. Verify time-sensitive facts independently.'
        : undefined;

      if (groundingRequested || groundingUnavailable) {
        writer.send('grounding_status', {
          requested: groundingRequested,
          used: groundingUsed,
          unavailable: groundingUnavailable,
          ...(groundingNotice ? { notice: groundingNotice } : {}),
        });
      }

      citations = mergeUniqueCitations(citations, exec.result.citations);
      if (citations.length > 0) {
        writer.send('citations', { citations });
      }

      const cleanedText = sanitizeResponseMarkdown(exec.result.text, {
        allowTables: adaptive.allowTables ?? allowTables,
      });

      const canvasPayload =
        payload.mode !== 'fast'
          ? extractInteractiveCanvasPayload(cleanedText, payload.prompt)
          : null;

      // Stage 10: Truthful thinkingLabel & trace step — never claim web verification if no web search occurred
      const thinkingLabel =
        payload.mode === 'fast'
          ? '⚡ Fast Mode'
          : canvasPayload
            ? '⚡ Interactive Canvas'
            : groundingUsed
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
                : groundingUsed
                  ? 'Grounded Research Synthesizer'
                  : 'Primary Synthesizer',
          model: exec.label,
          provider: exec.provider,
          requestedModel: exec.requestedModel,
          actualModel: exec.actualModel,
          summary: groundingUsed
            ? `Synthesized web-grounded response via ${exec.label}${citations.length > 0 ? ` (${citations.length} sources cited)` : ''}.`
            : groundingUnavailable
              ? `Live web search grounding unavailable — synthesized ungrounded response via ${exec.label}.`
              : `Synthesized response via ${exec.label}.`,
          fallbackUsed,
          ...(citations.length > 0 ? { citations } : {}),
        },
      ];

      writer.send('trace', {
        thinkingLabel,
        thinkingSteps,
        usedMemories: adaptive.usedMemories,
        contextBudget: adaptive.budgetReport,
        routingTrace: exec.routingTrace,
        groundingRequested,
        groundingUsed,
        groundingUnavailable,
        ...(groundingNotice ? { groundingNotice } : {}),
      });

      onSuccess?.();

      writer.send('done', {
        fullText: cleanedText,
        thinkingLabel,
        thinkingSteps,
        modelUsed: exec.label,
        requestedModel: exec.requestedModel,
        actualModel: exec.actualModel,
        fallbackUsed,
        usedMemories: adaptive.usedMemories,
        contextBudget: adaptive.budgetReport,
        citations,
        routingTrace: exec.routingTrace,
        groundingRequested,
        groundingUsed,
        groundingUnavailable,
        ...(groundingNotice ? { groundingNotice } : {}),
        ...(canvasPayload ?? {}),
      });
    } catch (err) {
      if (parentSignal?.aborted || writer.isClosed?.()) {
        return;
      }
      writer.send('error', {
        message: this.sanitizeFriendlyError(err),
      });
    }
  }

  /**
   * Executes 2-Round 4-AI Strong Debate Mode (Round 1: 3 parallel council specialists;
   * Round 2: 3 cross-examination rebuttals; Final Verdict: Judge Ultron synthesis).
   * Preserves all SSE events and handles partial participant failures without fabricating consensus (Stage 11).
   */
  async runStrongDebateMode(
    payload: OrchestratorChatPayload,
    writer: SSEWriter,
    onSuccess?: () => void,
    parentSignal?: AbortSignal,
  ): Promise<void> {
    const allowTables = needsComparisonTable(payload.prompt);
    const wantsWebGrounding =
      payload.useWebSearch === true ||
      (payload.useWebSearch !== false && needsWebGrounding(payload.prompt));

    const adaptive = this.buildAdaptiveContext(payload, {
      requestInteractiveCanvas: false,
      allowTables,
      isDebateMode: true,
    });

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
      enableWebGrounding?: boolean;
    }): Promise<CouncilSeatResult> => {
      const candidates = this.router.selectCandidates(params.taskKind, {
        estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
      });
      const initialModelLabel = candidates[0]?.label || 'Multi-Model Council';

      writer.send('model_start', {
        turnId: params.turnId,
        id: params.id,
        role: params.role,
        model: initialModelLabel,
        round: params.round,
        ...(params.replyTo ? { replyTo: params.replyTo } : {}),
      });

      try {
        const exec = await this.router.executeTask(
          params.taskKind,
          {
            systemInstruction: `${adaptive.systemInstruction}\n\n${params.roleDirective}`,
            history: adaptive.budgetedHistory,
            prompt: params.promptText,
          },
          {
            enableWebGrounding: params.enableWebGrounding,
            lowLatency: true,
            estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
            parentSignal,
            onBeforeRetryOrFallback: () => {
              writer.send('model_reset', {
                turnId: params.turnId,
                id: params.id,
                round: params.round,
              });
            },
            onDelta: (piece) => {
              const cleanChunk = sanitizeStreamDeltaChunk(piece);
              if (cleanChunk) {
                writer.send('model_delta', {
                  turnId: params.turnId,
                  id: params.id,
                  round: params.round,
                  text: cleanChunk,
                });
              }
            },
          },
        );

        const cleaned = sanitizeResponseMarkdown(exec.result.text, {
          allowTables: false,
        });

        writer.send('model_done', {
          turnId: params.turnId,
          id: params.id,
          role: params.role,
          model: exec.label,
          round: params.round,
          ...(params.replyTo ? { replyTo: params.replyTo } : {}),
          summary: cleaned,
          text: cleaned,
          fallbackUsed: exec.isFallback,
          ...(exec.result.citations.length > 0 ? { citations: exec.result.citations } : {}),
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
          citations: exec.result.citations,
          failed: false,
          routingTrace: exec.routingTrace,
        };
      } catch (err) {
        if (parentSignal?.aborted) throw err;
        // Stage 11: Truthful failure reporting when a council seat fails — never fabricate fake consensus
        const unavailableText =
          '_(Council seat temporarily unavailable — Final Judge will synthesize strictly from the remaining verified council inputs.)_';
        writer.send('model_done', {
          turnId: params.turnId,
          id: params.id,
          role: params.role,
          model: 'Unavailable',
          round: params.round,
          ...(params.replyTo ? { replyTo: params.replyTo } : {}),
          summary: unavailableText,
          text: unavailableText,
          fallbackUsed: true,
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
      }
    };

    try {
      // ======================================================================
      // ROUND 1: 3 Parallel Specialist Council Positions
      // ======================================================================
      writer.send('status', {
        stepIndex: 1,
        totalSteps: 3,
        stage: 'Round 1/3 · Council Specialists Analyzing in Parallel…',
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
          enableWebGrounding: wantsWebGrounding,
        }),
      ]);

      if (parentSignal?.aborted || writer.isClosed?.()) return;

      let allCitations = mergeUniqueCitations(
        mergeUniqueCitations(r1Logic.citations, r1Challenger.citations),
        r1Verifier.citations,
      );
      if (allCitations.length > 0) {
        writer.send('citations', { citations: allCitations });
      }

      // ======================================================================
      // ROUND 2: Cross-Examination & Peer Rebuttals
      // ======================================================================
      writer.send('status', {
        stepIndex: 2,
        totalSteps: 3,
        stage: 'Round 2/3 · Cross-Examining Council Arguments…',
      });

      const r1SummaryBlock = [
        `User Request:\n${adaptive.contextualPrompt}`,
        `--- ROUND 1 COUNCIL POSITIONS ---`,
        `[Logic Checker (${r1Logic.model})]:\n${r1Logic.text}`,
        `[Critical Challenger (${r1Challenger.model})]:\n${r1Challenger.text}`,
        `[Fact & Code Verifier (${r1Verifier.model})]:\n${r1Verifier.text}`,
      ].join('\n\n');

      const [r2Logic, r2Challenger, r2Verifier] = await Promise.all([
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
        }),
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
        }),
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
          enableWebGrounding: wantsWebGrounding,
        }),
      ]);

      if (parentSignal?.aborted || writer.isClosed?.()) return;

      allCitations = mergeUniqueCitations(
        allCitations,
        mergeUniqueCitations(
          mergeUniqueCitations(r2Logic.citations, r2Challenger.citations),
          r2Verifier.citations,
        ),
      );
      if (allCitations.length > 0) {
        writer.send('citations', { citations: allCitations });
      }

      // ======================================================================
      // ROUND 3: Final Judge (Ultron) Authoritative Synthesis
      // ======================================================================
      writer.send('status', {
        stepIndex: 3,
        totalSteps: 3,
        stage: 'Round 3/3 · Final Judge (Ultron) Synthesizing Final Verdict…',
      });

      const allSeats = [r1Logic, r1Challenger, r1Verifier, r2Logic, r2Challenger, r2Verifier];
      const activeSeatCount = allSeats.filter((s) => !s.failed).length;

      const judgePrompt = [
        `Original User Request:\n${adaptive.contextualPrompt}`,
        `--- ROUND 1 OPENING POSITIONS ---`,
        `[Logic Checker (${r1Logic.model})]:\n${r1Logic.text}`,
        `[Critical Challenger (${r1Challenger.model})]:\n${r1Challenger.text}`,
        `[Fact & Code Verifier (${r1Verifier.model})]:\n${r1Verifier.text}`,
        `--- ROUND 2 CROSS-EXAMINATION ---`,
        `[Logic Checker Rebuttal (${r2Logic.model})]:\n${r2Logic.text}`,
        `[Critical Challenger Rebuttal (${r2Challenger.model})]:\n${r2Challenger.text}`,
        `[Fact & Code Verifier Audit (${r2Verifier.model})]:\n${r2Verifier.text}`,
        `--- END COUNCIL TRANSCRIPT ---`,
        [
          'As AI 4 (Final Judge — Ultron), synthesize the definitive Final Verdict for the user.',
          'Resolve disagreements between the council models, incorporate the Critical Challenger’s valid edge-case warnings and the Fact & Code Verifier’s factual corrections, and deliver a comprehensive, crystal-clear, actionable response.',
          activeSeatCount < allSeats.length
            ? 'Note: If any council turn was unavailable above, do not fabricate its opinion—base your synthesis strictly on the verified council turns and your own direct analysis.'
            : 'Deliver the highest-caliber final answer directly.',
        ].join(' '),
      ].join('\n\n');

      const judgeCandidates = this.router.selectCandidates('debate_judge', {
        estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
      });

      writer.send('model_start', {
        turnId: 'judge-verdict',
        id: 'judge',
        role: 'Final Judge (Ultron)',
        model: judgeCandidates[0]?.label || 'gemini-4-hydrogen',
        round: 2,
      });

      const judgeExec = await this.router.executeTask(
        'debate_judge',
        {
          systemInstruction: adaptive.systemInstruction,
          history: adaptive.budgetedHistory,
          prompt: judgePrompt,
        },
        {
          enableWebGrounding: wantsWebGrounding,
          lowLatency: false,
          estimatedInputTokens: adaptive.budgetReport.estimatedContextTokens,
          parentSignal,
          onBeforeRetryOrFallback: () => {
            writer.send('model_reset', {
              turnId: 'judge-verdict',
              id: 'judge',
              round: 2,
            });
            writer.send('reset', {});
          },
          onDelta: (piece) => {
            const cleanChunk = sanitizeStreamDeltaChunk(piece);
            if (cleanChunk) {
              writer.send('model_delta', {
                turnId: 'judge-verdict',
                id: 'judge',
                round: 2,
                text: cleanChunk,
              });
              writer.send('delta', { text: cleanChunk });
            }
          },
          onCitations: (incoming) => {
            allCitations = mergeUniqueCitations(allCitations, incoming);
            writer.send('citations', { citations: allCitations });
          },
        },
      );

      if (parentSignal?.aborted || writer.isClosed?.()) return;

      allCitations = mergeUniqueCitations(allCitations, judgeExec.result.citations);
      if (allCitations.length > 0) {
        writer.send('citations', { citations: allCitations });
      }

      const cleanedVerdict = sanitizeResponseMarkdown(judgeExec.result.text, {
        allowTables: adaptive.allowTables ?? allowTables,
      });

      const judgeAdapter = this.router.getAdapter(judgeExec.provider);
      const judgeGroundingSupported = Boolean(
        judgeAdapter?.supportsWebSearch || judgeAdapter?.supportsWebGrounding,
      );
      const verifierGroundingSupported = [r1Verifier, r2Verifier].some((s) => {
        if (s.failed || !s.provider) return false;
        const adapter = this.router.getAdapter(s.provider);
        return Boolean(adapter?.supportsWebSearch || adapter?.supportsWebGrounding);
      });
      const groundingRequested = wantsWebGrounding;
      const groundingUsed =
        groundingRequested && (judgeGroundingSupported || verifierGroundingSupported);
      const groundingUnavailable = groundingRequested && !groundingUsed;
      const groundingNotice = groundingUnavailable
        ? 'Live web search grounding was unavailable during Strong Debate synthesis — final verdict was produced using ungrounded fallback models. Verify time-sensitive facts independently.'
        : undefined;

      if (groundingRequested) {
        writer.send('grounding_status', {
          requested: groundingRequested,
          used: groundingUsed,
          unavailable: groundingUnavailable,
          ...(groundingNotice ? { notice: groundingNotice } : {}),
        });
      }

      writer.send('model_done', {
        turnId: 'judge-verdict',
        id: 'judge',
        role: 'Final Judge (Ultron)',
        model: judgeExec.label,
        round: 2,
        summary: groundingUnavailable
          ? 'Synthesized final verdict across all council rounds (live web grounding unavailable on fallback model).'
          : 'Synthesized final verdict across all council rounds.',
        text: cleanedVerdict,
        fallbackUsed: judgeExec.isFallback,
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
          summary: groundingUnavailable
            ? `Synthesized final verdict across ${activeSeatCount} verified council turns (live web grounding unavailable on fallback model).`
            : `Synthesized final verdict across ${activeSeatCount} verified council turns.`,
          round: 2,
          fallbackUsed: judgeExec.isFallback,
        },
      ];

      const anyFallback =
        allSeats.some((s) => s.fallbackUsed) || judgeExec.isFallback;

      writer.send('trace', {
        thinkingLabel: '🧠 4-AI Strong Debate',
        thinkingSteps,
        usedMemories: adaptive.usedMemories,
        contextBudget: adaptive.budgetReport,
        routingTrace: judgeExec.routingTrace,
        groundingRequested,
        groundingUsed,
        groundingUnavailable,
        ...(groundingNotice ? { groundingNotice } : {}),
      });

      onSuccess?.();

      writer.send('done', {
        fullText: cleanedVerdict,
        thinkingLabel: '🧠 4-AI Strong Debate',
        thinkingSteps,
        modelUsed: judgeExec.label,
        requestedModel: judgeExec.requestedModel,
        actualModel: judgeExec.actualModel,
        fallbackUsed: anyFallback,
        usedMemories: adaptive.usedMemories,
        contextBudget: adaptive.budgetReport,
        citations: allCitations,
        routingTrace: judgeExec.routingTrace,
        groundingRequested,
        groundingUsed,
        groundingUnavailable,
        ...(groundingNotice ? { groundingNotice } : {}),
      });
    } catch (err) {
      if (parentSignal?.aborted || writer.isClosed?.()) {
        return;
      }
      writer.send('error', {
        message: this.sanitizeFriendlyError(err),
      });
    }
  }
}

export const defaultOrchestrator = new IntelligenceOrchestrator();
