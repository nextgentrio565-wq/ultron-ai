import {
  ContextBudgetReport,
  ConversationTurnInput,
  detectInteractiveCanvasRequest,
  extractInteractiveCanvasPayload,
  GroundedCitation,
  mergeUniqueCitations,
  needsWebGrounding,
} from '../contextBudget.ts';
import {
  sanitizeDebateBubbleText,
  sanitizeResponseMarkdown,
  sanitizeStreamDeltaChunk,
} from '../../src/lib/cleanText.ts';
import { needsComparisonTable } from '../../src/lib/responseActions.ts';
import {
  buildNormalEvolutionPromptSummary,
  extractEvolutionProfile,
} from '../../src/lib/evolutionLoop.ts';
import { ModelRouter, ROUTER_TIMEOUTS } from './router.ts';
import { TaskKind } from './types.ts';

export type CouncilMemberId = 'logic' | 'challenger' | 'verifier' | 'judge' | 'fast';

export interface OrchestratorThinkingStep {
  turnId?: string;
  id?: CouncilMemberId;
  role: string;
  model: string;
  summary: string;
  round?: 1 | 2;
  replyTo?: string;
  fallbackUsed?: boolean;
  citations?: GroundedCitation[];
}

export interface OrchestratorPersonalIntelligence {
  interests?: string;
  learningStyle?: string;
  preferredTone?: string;
  customInstructions?: string;
  memories?: string[];
}

export interface OrchestratorChatPayload {
  prompt: string;
  history: ConversationTurnInput[];
  mode: 'normal' | 'fast' | 'debate';
  roleName?: string;
  roleRules?: string;
  skills?: { name: string; content: string }[];
  attachments?: { name: string; content: string; type: 'file' | 'url' }[];
  personalIntelligence?: OrchestratorPersonalIntelligence;
  useWebSearch?: boolean;
}

export interface OrchestratorSSEWriter {
  send: (event: string, data: unknown) => void;
  isClosed?: () => boolean;
}

export interface AdaptiveContextBundle {
  systemInstruction: string;
  usedMemories: string[];
  budgetedHistory: ConversationTurnInput[];
  contextualPrompt: string;
  budgetReport: ContextBudgetReport;
}

export interface OrchestratorDependencies {
  router?: ModelRouter;
  buildAdaptiveContext: (
    payload: OrchestratorChatPayload,
    options?: { requestInteractiveCanvas?: boolean; enableWebGrounding?: boolean },
  ) => AdaptiveContextBundle;
  sanitizeFriendlyError: (err: unknown) => string;
}

const CODE_PROMPT_REGEX =
  /\b(write\s+(?:a\s+|the\s+)?(?:function|script|code|class|component|query|test)|refactor|debug|fix\s+(?:this|the)\s+(?:bug|error|code|typescript|python|sql)|typescript|javascript|python|rust|golang|sql\s+query|regex|unit\s+test|stack\s+trace|compile\s+error|algorithm\s+implementation)\b|```/i;

const DEEP_REASONING_REGEX =
  /\b(prove\s+that|formal\s+proof|mathematical\s+derivation|first[- ]principles|system\s+design|architecture\s+trade[- ]?offs?|root\s+cause\s+analysis|step[- ]by[- ]step\s+reasoning|game\s+theory|optimize\s+complexity|big[- ]o\s+analysis)\b/i;

export function classifyChatTask(
  payload: Pick<OrchestratorChatPayload, 'prompt' | 'mode'>,
  flags: { enableWebGrounding: boolean; requestInteractiveCanvas: boolean },
): TaskKind {
  if (flags.enableWebGrounding) return 'grounded_search';
  if (flags.requestInteractiveCanvas) return 'canvas';
  if (payload.mode === 'fast') return 'fast';
  if (CODE_PROMPT_REGEX.test(payload.prompt)) return 'code';
  if (DEEP_REASONING_REGEX.test(payload.prompt)) return 'reasoning';
  return 'normal';
}

function clampDebateTurn(raw: string): string {
  const cleaned = sanitizeDebateBubbleText(raw);
  if (cleaned.length <= 460) return cleaned;
  return `${cleaned.slice(0, 457).trimEnd()}…`;
}

export class IntelligenceOrchestrator {
  readonly router: ModelRouter;
  private readonly buildAdaptiveContext: OrchestratorDependencies['buildAdaptiveContext'];
  private readonly sanitizeFriendlyError: OrchestratorDependencies['sanitizeFriendlyError'];

  constructor(deps: OrchestratorDependencies) {
    this.router = deps.router ?? new ModelRouter();
    this.buildAdaptiveContext = deps.buildAdaptiveContext;
    this.sanitizeFriendlyError = deps.sanitizeFriendlyError;
  }

  /**
   * Single-model streaming execution for Normal and Fast modes, with automatic task
   * classification, web grounding, interactive canvas detection, and multi-provider failover.
   */
  async runNormalMode(
    payload: OrchestratorChatPayload,
    writer: OrchestratorSSEWriter,
    onSuccess?: () => void,
    parentSignal?: AbortSignal,
  ): Promise<void> {
    const enableWebGrounding =
      payload.useWebSearch === true ||
      (payload.useWebSearch !== false && needsWebGrounding(payload.prompt));
    const requestInteractiveCanvas = detectInteractiveCanvasRequest(payload.prompt);
    const taskKind = classifyChatTask(payload, {
      enableWebGrounding,
      requestInteractiveCanvas,
    });

    const { systemInstruction, usedMemories, budgetedHistory, contextualPrompt, budgetReport } =
      this.buildAdaptiveContext(payload, {
        requestInteractiveCanvas,
        enableWebGrounding,
      });

    const thinkingLabel = enableWebGrounding
      ? '⚡ Fast · Live Web Grounded'
      : requestInteractiveCanvas
        ? '⚡ Fast · Live Canvas'
        : '⚡ Fast';

    writer.send('status', {
      label: thinkingLabel,
      stage: enableWebGrounding
        ? 'Searching live web sources & streaming answer…'
        : requestInteractiveCanvas
          ? 'Building interactive live canvas…'
          : 'Streaming answer…',
      activeModelId: 'fast',
    });

    let emittedAnyDelta = false;
    let liveCitations: GroundedCitation[] = [];

    const handleDelta = (piece: string) => {
      const cleanPiece = sanitizeStreamDeltaChunk(piece);
      if (!cleanPiece) return;
      emittedAnyDelta = true;
      writer.send('delta', { text: cleanPiece });
    };

    const handleReset = () => {
      if (emittedAnyDelta) {
        emittedAnyDelta = false;
        writer.send('reset', {});
      }
    };

    const handleCitations = (citations: GroundedCitation[]) => {
      const merged = mergeUniqueCitations(liveCitations, citations);
      if (merged.length > liveCitations.length) {
        liveCitations = merged;
        writer.send('citations', { citations: liveCitations });
      }
    };

    try {
      const { result, label, isFallback } = await this.router.executeTask(
        taskKind,
        {
          systemInstruction,
          history: budgetedHistory,
          prompt: contextualPrompt,
        },
        {
          enableWebGrounding,
          parentSignal,
          onBeforeRetryOrFallback: handleReset,
          onDelta: (piece) => handleDelta(piece),
          onCitations: handleCitations,
        },
      );

      const finalCitations = mergeUniqueCitations(liveCitations, result.citations);
      if (finalCitations.length > 0) {
        writer.send('citations', { citations: finalCitations });
      }

      const canvasMedia = extractInteractiveCanvasPayload(result.text, payload.prompt);
      const cleanedFullText = sanitizeResponseMarkdown(result.text, {
        preserveCodeBlocks: true,
        stripLeadingPreamble: true,
        allowTables: needsComparisonTable(payload.prompt),
      });

      const steps: OrchestratorThinkingStep[] = [
        {
          id: 'fast',
          role: enableWebGrounding ? 'Grounded Responder' : 'Fast Responder',
          model: label,
          summary: enableWebGrounding
            ? finalCitations.length > 0
              ? `Grounded live answer using ${finalCitations.length} verified web source${finalCitations.length > 1 ? 's' : ''}.`
              : 'Checked live web context for up-to-date accuracy.'
            : isFallback
              ? 'Automatic failover engaged seamlessly across providers for low-latency streaming delivery.'
              : 'Direct real-time streaming inference matched prompt tone and complexity.',
          fallbackUsed: isFallback,
          citations: finalCitations.length > 0 ? finalCitations : undefined,
        },
      ];

      writer.send('trace', { thinkingLabel, steps });
      onSuccess?.();
      writer.send('done', {
        fullText: cleanedFullText || result.text.trim(),
        thinkingLabel,
        thinkingSteps: steps,
        modelUsed: label,
        fallbackUsed: isFallback,
        usedMemories,
        citations: finalCitations,
        mediaType: canvasMedia?.mediaType ?? 'none',
        mediaPayload: canvasMedia?.mediaPayload,
        mediaBadge: canvasMedia?.mediaBadge,
        contextBudget: budgetReport,
      });
    } catch (err) {
      if (!parentSignal?.aborted) {
        writer.send('error', {
          message: this.sanitizeFriendlyError(err),
          retryable: true,
        });
      }
    }
  }

  /**
   * 2-Round parallel multi-provider council debate (Proposer, Challenger, Analyst) followed by
   * a streaming Synthesizer Final Verdict. Preserves every existing Strong Debate SSE event.
   */
  async runStrongDebateMode(
    payload: OrchestratorChatPayload,
    writer: OrchestratorSSEWriter,
    onSuccess?: () => void,
    parentSignal?: AbortSignal,
  ): Promise<void> {
    const enableWebGrounding =
      payload.useWebSearch === true ||
      (payload.useWebSearch !== false && needsWebGrounding(payload.prompt));
    const requestInteractiveCanvas = detectInteractiveCanvasRequest(payload.prompt);

    const {
      systemInstruction: baseSystem,
      usedMemories,
      budgetedHistory,
      contextualPrompt,
      budgetReport,
    } = this.buildAdaptiveContext(payload, {
      requestInteractiveCanvas,
      enableWebGrounding,
    });

    const thinkingLabel = enableWebGrounding
      ? 'Council Live Chat · 2 Rounds · Web Grounded'
      : 'Council Live Chat · 2 Rounds';

    writer.send('status', {
      label: thinkingLabel,
      stage: 'Round 1 · Proposer, Challenger & Analyst streaming live…',
      activeModelId: 'logic',
    });

    let collectedCitations: GroundedCitation[] = [];
    const mergeAndEmitCitations = (incoming: GroundedCitation[]) => {
      const next = mergeUniqueCitations(collectedCitations, incoming);
      if (next.length > collectedCitations.length) {
        collectedCitations = next;
        writer.send('citations', { citations: collectedCitations });
      }
    };

    const runStreamingCouncilTurn = async (params: {
      turnId: string;
      id: CouncilMemberId;
      role: string;
      round: 1 | 2;
      replyTo?: string;
      taskKind: 'debate_proposer' | 'debate_challenger' | 'debate_analyst';
      systemInstruction: string;
      prompt: string;
      useSearch?: boolean;
      nextStage: string;
      timeoutMs: number;
    }): Promise<OrchestratorThinkingStep> => {
      writer.send('model_start', {
        turnId: params.turnId,
        id: params.id,
        role: params.role,
        round: params.round,
        replyTo: params.replyTo,
      });

      let lastEmitAt = 0;
      let emitted = false;

      const onDelta = (
        piece: string,
        fullSoFar: string,
        meta: { label: string; isFallback: boolean },
      ) => {
        emitted = true;
        const now = Date.now();
        if (now - lastEmitAt < 45 && fullSoFar.length < 600) return;
        lastEmitAt = now;
        writer.send('model_delta', {
          turnId: params.turnId,
          id: params.id,
          role: params.role,
          round: params.round,
          replyTo: params.replyTo,
          delta: piece,
          text: clampDebateTurn(fullSoFar),
          model: meta.label,
          fallbackUsed: meta.isFallback,
        });
      };

      const onReset = () => {
        if (emitted) {
          emitted = false;
          writer.send('model_reset', { turnId: params.turnId, id: params.id });
        }
      };

      const { result, label, isFallback } = await this.router.executeTask(
        params.taskKind,
        {
          systemInstruction: params.systemInstruction,
          history: budgetedHistory,
          prompt: params.prompt,
        },
        {
          enableWebGrounding: Boolean(params.useSearch),
          roundTimeoutMs: params.timeoutMs,
          parentSignal,
          onBeforeRetryOrFallback: onReset,
          onDelta,
          onCitations: params.useSearch ? mergeAndEmitCitations : undefined,
        },
      );

      if (result.citations.length > 0) {
        mergeAndEmitCitations(result.citations);
      }

      const step: OrchestratorThinkingStep = {
        turnId: params.turnId,
        id: params.id,
        role: params.role,
        model: label,
        summary: clampDebateTurn(result.text),
        round: params.round,
        replyTo: params.replyTo,
        fallbackUsed: isFallback,
      };
      writer.send('model_done', { step, stage: params.nextStage });
      return step;
    };

    // --- ROUND 1: OPENING POSITIONS (Brisk Parallel Real-Time Streaming) ---
    const r1ProposerSystem = `${baseSystem}\n\nCOUNCIL CHAT — ROUND 1 (OPENING POSITION) AS PROPOSER: Pitch the clearest concrete path forward right away—never ask clarifying questions. Strictly 1–2 punchy human sentences (under 55 words). Plain conversational prose only—no headings, no bullets, no markdown symbols, no HTML tags, and no filler.`;
    const r1ChallengerSystem = `${baseSystem}\n\nCOUNCIL CHAT — ROUND 1 (OPENING POSITION) AS CHALLENGER: Act like a sharp skeptic in a design review—expose the single biggest hidden assumption or pitfall immediately. Strictly 1–2 direct human sentences (under 55 words). Plain conversational prose only—no headings, no markdown, no HTML tags, and no filler.`;
    const r1AnalystSystem = `${baseSystem}\n\nCOUNCIL CHAT — ROUND 1 (OPENING POSITION) AS ANALYST: Drop one hard constraint, metric, or technical reality straight onto the table—never stall. Strictly 1–2 crisp plain-spoken sentences (under 55 words). Plain conversational prose only—no headings, no markdown symbols, no HTML tags, and no robotic preambles.`;

    const round1Settled = await Promise.allSettled([
      runStreamingCouncilTurn({
        turnId: 'r1-logic',
        id: 'logic',
        role: 'Proposer · Logic Checker',
        round: 1,
        taskKind: 'debate_proposer',
        systemInstruction: r1ProposerSystem,
        prompt: contextualPrompt,
        nextStage: 'Round 1 · Opening positions streaming…',
        timeoutMs: ROUTER_TIMEOUTS.DEBATE_ROUND1_MS,
      }),
      runStreamingCouncilTurn({
        turnId: 'r1-challenger',
        id: 'challenger',
        role: 'Challenger · Critical Skeptic',
        round: 1,
        taskKind: 'debate_challenger',
        systemInstruction: r1ChallengerSystem,
        prompt: contextualPrompt,
        nextStage: 'Round 1 · Opening positions streaming…',
        timeoutMs: ROUTER_TIMEOUTS.DEBATE_ROUND1_MS,
      }),
      runStreamingCouncilTurn({
        turnId: 'r1-verifier',
        id: 'verifier',
        role: 'Analyst · Fact & Code Verifier',
        round: 1,
        taskKind: 'debate_analyst',
        systemInstruction: r1AnalystSystem,
        prompt: contextualPrompt,
        useSearch: enableWebGrounding,
        nextStage: 'Round 1 complete · Starting Cross-Talk…',
        timeoutMs: enableWebGrounding ? 11_000 : ROUTER_TIMEOUTS.DEBATE_ROUND1_MS,
      }),
    ]);

    if (parentSignal?.aborted) return;

    const round1Steps: OrchestratorThinkingStep[] = [];
    for (const r of round1Settled) {
      if (r.status === 'fulfilled') round1Steps.push(r.value);
    }

    const r1Order: CouncilMemberId[] = ['logic', 'challenger', 'verifier'];
    round1Steps.sort((a, b) => r1Order.indexOf(a.id || 'logic') - r1Order.indexOf(b.id || 'logic'));

    // --- ROUND 2: FAST CROSS-TALK & REBUTTALS (Parallel Real-Time Streaming) ---
    const round2Steps: OrchestratorThinkingStep[] = [];
    if (round1Steps.length >= 2) {
      writer.send('status', {
        label: thinkingLabel,
        stage: 'Round 2 · Live cross-talk & rebuttals…',
        activeModelId: 'challenger',
      });

      const round1Transcript = round1Steps
        .map((s) => `${s.role}: "${s.summary}"`)
        .join('\n\n');

      const crossTalkContext = `User Question:\n${contextualPrompt}\n\nRound 1 Council Chat Transcript:\n${round1Transcript}`;

      const r2ChallengerSystem = `${baseSystem}\n\nCOUNCIL CHAT — ROUND 2 (CROSS-TALK) AS CHALLENGER: Start with "@Proposer" and counter one specific Round 1 claim in 1–2 razor-sharp sentences (under 50 words). Plain prose only—no headings, no markdown symbols, no HTML tags.`;
      const r2AnalystSystem = `${baseSystem}\n\nCOUNCIL CHAT — ROUND 2 (CROSS-TALK) AS ANALYST: Start with "@Challenger" and settle the key friction with one concrete constraint or number in 1–2 crisp sentences (under 50 words). Plain prose only—no headings, no markdown symbols, no HTML tags.`;
      const r2ProposerSystem = `${baseSystem}\n\nCOUNCIL CHAT — ROUND 2 (CROSS-TALK) AS PROPOSER: Start with "@Challenger" or "@Analyst", concede any valid catch, and lock in the sharpest practical takeaway in 1–2 crisp sentences (under 50 words). Plain prose only—no headings, no markdown symbols, no HTML tags.`;

      const round2Settled = await Promise.allSettled([
        runStreamingCouncilTurn({
          turnId: 'r2-challenger',
          id: 'challenger',
          role: 'Challenger · Critical Skeptic',
          round: 2,
          replyTo: '@Proposer',
          taskKind: 'debate_challenger',
          systemInstruction: r2ChallengerSystem,
          prompt: crossTalkContext,
          nextStage: 'Round 2 · Cross-talk rebuttals live…',
          timeoutMs: ROUTER_TIMEOUTS.DEBATE_ROUND2_MS,
        }),
        runStreamingCouncilTurn({
          turnId: 'r2-verifier',
          id: 'verifier',
          role: 'Analyst · Fact & Code Verifier',
          round: 2,
          replyTo: '@Challenger',
          taskKind: 'debate_analyst',
          systemInstruction: r2AnalystSystem,
          prompt: crossTalkContext,
          useSearch: false,
          nextStage: 'Round 2 · Verifying technical claims…',
          timeoutMs: ROUTER_TIMEOUTS.DEBATE_ROUND2_MS,
        }),
        runStreamingCouncilTurn({
          turnId: 'r2-logic',
          id: 'logic',
          role: 'Proposer · Logic Checker',
          round: 2,
          replyTo: '@Challenger',
          taskKind: 'debate_proposer',
          systemInstruction: r2ProposerSystem,
          prompt: crossTalkContext,
          nextStage: 'Handing debate transcript to Synthesizer…',
          timeoutMs: ROUTER_TIMEOUTS.DEBATE_ROUND2_MS,
        }),
      ]);

      if (parentSignal?.aborted) return;

      for (const r of round2Settled) {
        if (r.status === 'fulfilled') round2Steps.push(r.value);
      }

      const r2Order: CouncilMemberId[] = ['challenger', 'verifier', 'logic'];
      round2Steps.sort(
        (a, b) => r2Order.indexOf(a.id || 'challenger') - r2Order.indexOf(b.id || 'challenger'),
      );
    }

    const chatTurns: OrchestratorThinkingStep[] = [...round1Steps, ...round2Steps];

    // --- SYNTHESIZER / FINAL ANALYZER (True Streaming Verdict + Web Grounding + Canvas Support) ---
    writer.send('model_start', {
      turnId: 'final-judge',
      id: 'judge',
      role: 'Synthesizer · Final Analyzer',
    });
    writer.send('status', {
      label: thinkingLabel,
      stage: enableWebGrounding
        ? 'Synthesizer verifying web citations & streaming Verdict…'
        : 'Synthesizer weighing arguments & streaming Verdict…',
      activeModelId: 'judge',
    });

    const dossier =
      chatTurns.length > 0
        ? [
            '### Round 1 — Opening Positions',
            ...round1Steps.map((s) => `- **${s.role}** (${s.model}): ${s.summary}`),
            ...(round2Steps.length > 0
              ? [
                  '\n### Round 2 — Cross-Talk & Rebuttals',
                  ...round2Steps.map(
                    (s) =>
                      `- **${s.role}** (${s.replyTo ? `replying to ${s.replyTo}, ` : ''}${s.model}): ${s.summary}`,
                  ),
                ]
              : []),
          ].join('\n')
        : 'No prior council turns available; perform complete independent analysis.';

    const allowComparisonTable = needsComparisonTable(payload.prompt);
    const judgeEvolutionProfile = extractEvolutionProfile(payload.personalIntelligence?.memories);
    const judgeEvolutionSummary = buildNormalEvolutionPromptSummary(judgeEvolutionProfile);
    const judgeSystem = [
      baseSystem,
      ...(judgeEvolutionSummary
        ? [
            '',
            judgeEvolutionSummary,
            'Apply the user’s learned voice, trained style rules, and blind-spot corrections above inside the Final Verdict while strictly honoring the concise format below.',
          ]
        : []),
      '',
      'SYNTHESIZER & FINAL VERDICT FORMAT (STRICT — OVERRIDES LENGTHY MENTOR EXAMPLES):',
      'You are Ultron, the Final Analyzer resolving the 2-round council debate into one crisp, high-impact Final Verdict. NO long essays, NO filler, NO rambling recaps.',
      '1. DIRECT VERDICT (2–3 sentences max): Open immediately on sentence one with your decisive bottom-line answer resolving the council’s core trade-off (zero robotic preambles).',
      '2. KEY TAKEAWAYS (at most 3 short bullets): Deliver 2–3 tight, single-line actionable bullets (each under 20 words) capturing the winning move, key constraint, and biggest trap to avoid.',
      allowComparisonTable
        ? '3. COMPARISON TABLE (OPTIONAL & COMPACT): Because the user is comparing distinct options, include ONE compact Markdown comparison table (max 4 rows) only if it sharpens the decision.'
        : '3. NO MARKDOWN TABLES: Do NOT output any Markdown table for this non-comparison prompt.',
      '4. NO MENTOR CARDS OR HTML: NEVER emit `:::goal-card`, `:::clarify-card`, raw HTML tags, or formatting meta-questions. Use tasteful emojis sparingly for scannability.',
    ].join('\n');

    const judgePrompt = `Full 2-Round Council Live Chat Transcript:\n${dossier}\n\n---\nOriginal User Request:\n${contextualPrompt}`;

    let emittedJudgeDelta = false;
    const handleJudgeDelta = (piece: string) => {
      const cleanPiece = sanitizeStreamDeltaChunk(piece);
      if (!cleanPiece) return;
      emittedJudgeDelta = true;
      writer.send('delta', { text: cleanPiece });
    };
    const handleJudgeReset = () => {
      if (emittedJudgeDelta) {
        emittedJudgeDelta = false;
        writer.send('reset', {});
      }
    };

    try {
      const { result: verdictResult, label: judgeLabel, isFallback: judgeFallback } =
        await this.router.executeTask(
          'debate_judge',
          {
            systemInstruction: judgeSystem,
            history: budgetedHistory,
            prompt: judgePrompt,
          },
          {
            enableWebGrounding,
            roundTimeoutMs: ROUTER_TIMEOUTS.DEBATE_JUDGE_MS,
            parentSignal,
            onBeforeRetryOrFallback: handleJudgeReset,
            onDelta: (piece) => handleJudgeDelta(piece),
            onCitations: mergeAndEmitCitations,
          },
        );

      const finalCitations = mergeUniqueCitations(collectedCitations, verdictResult.citations);
      if (finalCitations.length > 0) {
        writer.send('citations', { citations: finalCitations });
      }

      const canvasMedia = extractInteractiveCanvasPayload(verdictResult.text, payload.prompt);
      const cleanedVerdictText = sanitizeResponseMarkdown(verdictResult.text, {
        preserveCodeBlocks: true,
        stripLeadingPreamble: true,
        allowTables: needsComparisonTable(payload.prompt),
      });

      const judgeStep: OrchestratorThinkingStep = {
        turnId: 'final-judge',
        id: 'judge',
        role: 'Synthesizer · Ultron Verdict',
        model: judgeLabel,
        summary:
          chatTurns.length > 0
            ? `Weighed ${round1Steps.length} opening positions and ${round2Steps.length} cross-talk rebuttals to author the Final Verdict.`
            : 'Delivered direct independent Final Verdict after council timeout.',
        fallbackUsed: judgeFallback,
        citations: finalCitations.length > 0 ? finalCitations : undefined,
      };

      const allSteps = [...chatTurns, judgeStep];
      const anyFallback = allSteps.some((s) => Boolean(s.fallbackUsed));
      writer.send('model_done', { step: judgeStep, stage: 'Final Verdict delivered' });
      writer.send('trace', { thinkingLabel, steps: allSteps });

      onSuccess?.();
      writer.send('done', {
        fullText: cleanedVerdictText || verdictResult.text.trim(),
        thinkingLabel,
        thinkingSteps: allSteps,
        modelUsed: judgeLabel,
        fallbackUsed: anyFallback,
        usedMemories,
        citations: finalCitations,
        mediaType: canvasMedia?.mediaType ?? 'none',
        mediaPayload: canvasMedia?.mediaPayload,
        mediaBadge: canvasMedia?.mediaBadge,
        contextBudget: budgetReport,
      });
    } catch (err) {
      if (!parentSignal?.aborted) {
        writer.send('error', {
          message: this.sanitizeFriendlyError(err),
          retryable: true,
          partialSteps: chatTurns,
        });
      }
    }
  }
}
