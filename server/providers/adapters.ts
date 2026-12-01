import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  extractSafeCitationsFromChunks,
  extractSafeCitationsFromUrlList,
  formatContentsForGemini,
  formatMessagesForAnthropic,
  formatMessagesForOpenAI,
  GroundedCitation,
  mergeUniqueCitations,
} from '../contextBudget.ts';
import {
  FetchLike,
  LLMProviderAdapter,
  ProviderAvailabilityMap,
  ProviderError,
  ProviderId,
  ProviderStreamCallbacks,
  ProviderStreamResult,
  UnifiedChatRequest,
} from './types.ts';

export interface AdapterDependencies {
  fetchImpl?: FetchLike;
  env?: Record<string, string | undefined>;
  geminiClientFactory?: (apiKey: string) => GoogleGenAI;
}

function getEnv(
  deps: AdapterDependencies | undefined,
  key: string,
): string {
  const source = deps?.env ?? process.env;
  return source[key]?.trim() || '';
}

function getFetch(deps?: AdapterDependencies): FetchLike {
  return deps?.fetchImpl ?? fetch;
}

function normalizeChatCompletionsUrl(rawBase: string, defaultUrl: string): string {
  const trimmed = rawBase.trim();
  if (!trimmed) return defaultUrl;
  const withoutTrailingSlash = trimmed.replace(/\/+$/, '');
  if (withoutTrailingSlash.endsWith('/chat/completions')) {
    return withoutTrailingSlash;
  }
  return `${withoutTrailingSlash}/chat/completions`;
}

function normalizeAnthropicMessagesUrl(rawBase: string): string {
  const trimmed = rawBase.trim();
  if (!trimmed) return 'https://api.anthropic.com/v1/messages';
  const withoutTrailingSlash = trimmed.replace(/\/+$/, '');
  if (withoutTrailingSlash.endsWith('/messages')) {
    return withoutTrailingSlash;
  }
  if (withoutTrailingSlash.endsWith('/v1')) {
    return `${withoutTrailingSlash}/messages`;
  }
  return `${withoutTrailingSlash}/v1/messages`;
}

export function classifyHttpError(
  provider: ProviderId,
  status: number,
  bodyText: string,
): ProviderError {
  const snippet = bodyText.replace(/\s+/g, ' ').trim().slice(0, 220);
  const suffix = snippet ? `: ${snippet}` : '';

  if (status === 401 || status === 403) {
    return new ProviderError({
      provider,
      status,
      code: 'auth_error',
      retryable: false,
      authFailed: true,
      message: `${provider} authentication failed (${status})${suffix}`,
    });
  }

  if (status === 429) {
    return new ProviderError({
      provider,
      status,
      code: 'rate_limit',
      retryable: true,
      rateLimited: true,
      message: `${provider} rate limited (429)${suffix}`,
    });
  }

  if (status === 408 || status === 504) {
    return new ProviderError({
      provider,
      status,
      code: 'timeout',
      retryable: true,
      timedOut: true,
      message: `${provider} request timed out (${status})${suffix}`,
    });
  }

  if (status >= 500) {
    return new ProviderError({
      provider,
      status,
      code: 'server_error',
      retryable: true,
      message: `${provider} upstream error (${status})${suffix}`,
    });
  }

  return new ProviderError({
    provider,
    status,
    code: 'bad_request',
    retryable: false,
    message: `${provider} request error (${status})${suffix}`,
  });
}

export function normalizeProviderError(
  provider: ProviderId,
  err: unknown,
  signal?: AbortSignal,
): ProviderError {
  if (err instanceof ProviderError) return err;

  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (signal?.aborted) {
    return new ProviderError({
      provider,
      code: lower.includes('timed out') || lower.includes('timeout') ? 'timeout' : 'aborted',
      retryable: lower.includes('timed out') || lower.includes('timeout'),
      timedOut: lower.includes('timed out') || lower.includes('timeout'),
      message: raw || `${provider} request aborted`,
      cause: err,
    });
  }

  if (lower.includes('not configured')) {
    return new ProviderError({
      provider,
      code: 'not_configured',
      retryable: false,
      message: raw,
      cause: err,
    });
  }

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('invalid x-api-key') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return new ProviderError({
      provider,
      code: 'auth_error',
      retryable: false,
      authFailed: true,
      message: raw,
      cause: err,
    });
  }

  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('rate limit')) {
    return new ProviderError({
      provider,
      code: 'rate_limit',
      status: 429,
      retryable: true,
      rateLimited: true,
      message: raw,
      cause: err,
    });
  }

  if (lower.includes('timeout') || lower.includes('timed out')) {
    return new ProviderError({
      provider,
      code: 'timeout',
      retryable: true,
      timedOut: true,
      message: raw,
      cause: err,
    });
  }

  if (
    lower.includes('500') ||
    lower.includes('502') ||
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded')
  ) {
    return new ProviderError({
      provider,
      code: 'server_error',
      retryable: true,
      message: raw,
      cause: err,
    });
  }

  if (lower.includes('404') || lower.includes('not_found') || lower.includes('400')) {
    return new ProviderError({
      provider,
      code: 'bad_request',
      retryable: false,
      message: raw,
      cause: err,
    });
  }

  return new ProviderError({
    provider,
    code: 'network_error',
    retryable: true,
    message: raw || `${provider} transport error`,
    cause: err,
  });
}

/**
 * Stateful streaming filter that removes inline `<think>...</think>` blocks across arbitrary
 * SSE chunk boundaries so DeepSeek or reasoning models never leak internal thoughts into UI/TTS.
 */
export function createThinkTagStripper(): {
  push: (chunk: string) => { visible: string; reasoning: string };
  flush: () => { visible: string; reasoning: string };
} {
  const OPEN_TAG = '<think>';
  const CLOSE_TAG = '</think>';

  let inThink = false;
  let pending = '';
  let emittedVisible = false;

  const findPartialSuffixLength = (text: string, targetLower: string): number => {
    const lower = text.toLowerCase();
    const maxLen = Math.min(lower.length, targetLower.length - 1);
    for (let len = maxLen; len > 0; len -= 1) {
      if (lower.endsWith(targetLower.slice(0, len))) {
        return len;
      }
    }
    return 0;
  };

  const processBuffer = (isFinal: boolean): { visible: string; reasoning: string } => {
    let visible = '';
    let reasoning = '';

    while (pending.length > 0) {
      const lower = pending.toLowerCase();
      if (!inThink) {
        const openIdx = lower.indexOf(OPEN_TAG);
        if (openIdx >= 0) {
          visible += pending.slice(0, openIdx);
          pending = pending.slice(openIdx + OPEN_TAG.length);
          inThink = true;
          continue;
        }
        const partial = isFinal ? 0 : findPartialSuffixLength(pending, OPEN_TAG);
        const safeCut = pending.length - partial;
        if (safeCut > 0) {
          visible += pending.slice(0, safeCut);
          pending = pending.slice(safeCut);
        }
        break;
      } else {
        const closeIdx = lower.indexOf(CLOSE_TAG);
        if (closeIdx >= 0) {
          reasoning += pending.slice(0, closeIdx);
          pending = pending.slice(closeIdx + CLOSE_TAG.length);
          inThink = false;
          continue;
        }
        const partial = isFinal ? 0 : findPartialSuffixLength(pending, CLOSE_TAG);
        const safeCut = pending.length - partial;
        if (safeCut > 0) {
          reasoning += pending.slice(0, safeCut);
          pending = pending.slice(safeCut);
        }
        break;
      }
    }

    if (!emittedVisible && visible.length > 0) {
      const trimmedLead = visible.replace(/^\s+/, '');
      if (trimmedLead.length > 0) {
        emittedVisible = true;
        visible = trimmedLead;
      } else {
        visible = '';
      }
    }

    return { visible, reasoning };
  };

  return {
    push(chunk: string) {
      if (!chunk) return { visible: '', reasoning: '' };
      pending += chunk;
      return processBuffer(false);
    },
    flush() {
      return processBuffer(true);
    },
  };
}

function extractDeltaText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    let combined = '';
    for (const part of content) {
      if (typeof part === 'string') {
        combined += part;
      } else if (part && typeof part === 'object') {
        const obj = part as { text?: unknown; content?: unknown };
        if (typeof obj.text === 'string') combined += obj.text;
        else if (typeof obj.content === 'string') combined += obj.content;
      }
    }
    return combined;
  }
  return '';
}

interface OpenAICompatibleStreamOptions {
  provider: ProviderId;
  url: string;
  apiKey: string;
  model: string;
  request: UnifiedChatRequest;
  extraHeaders?: Record<string, string>;
  extraBody?: Record<string, unknown>;
  stripThinkTags?: boolean;
  extractPerplexityCitations?: boolean;
  callbacks?: ProviderStreamCallbacks;
  fetchImpl: FetchLike;
}

async function streamOpenAICompatibleChat(
  opts: OpenAICompatibleStreamOptions,
): Promise<ProviderStreamResult> {
  if (!opts.apiKey) {
    throw new ProviderError({
      provider: opts.provider,
      code: 'not_configured',
      retryable: false,
      message: `${opts.provider} API key is not configured`,
    });
  }

  const messages = formatMessagesForOpenAI(
    opts.request.systemInstruction,
    opts.request.history,
    opts.request.prompt,
  );

  const body: Record<string, unknown> = {
    model: opts.model,
    messages,
    stream: true,
    ...(opts.request.maxTokens ? { max_tokens: opts.request.maxTokens } : {}),
    ...(opts.extraBody || {}),
  };

  let res: Response;
  try {
    res = await opts.fetchImpl(opts.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey}`,
        ...(opts.extraHeaders || {}),
      },
      body: JSON.stringify(body),
      signal: opts.request.signal,
    });
  } catch (err) {
    throw normalizeProviderError(opts.provider, err, opts.request.signal);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw classifyHttpError(opts.provider, res.status, errText);
  }

  let fullText = '';
  let citations: GroundedCitation[] = [];
  const thinkStripper = opts.stripThinkTags ? createThinkTagStripper() : null;

  const emitVisiblePiece = (piece: string) => {
    if (!piece) return;
    fullText += piece;
    opts.callbacks?.onDelta?.(piece, fullText);
    opts.callbacks?.onEvent?.({ type: 'delta', text: piece, fullText });
  };

  const emitReasoningPiece = (piece: string) => {
    if (!piece) return;
    opts.callbacks?.onReasoning?.(piece);
    opts.callbacks?.onEvent?.({ type: 'reasoning', text: piece });
  };

  const absorbCitations = (rawList: unknown) => {
    const incoming = extractSafeCitationsFromUrlList(rawList);
    if (incoming.length === 0) return;
    const merged = mergeUniqueCitations(citations, incoming);
    if (merged.length > citations.length) {
      citations = merged;
      opts.callbacks?.onCitations?.(citations);
      opts.callbacks?.onEvent?.({ type: 'citations', citations });
    }
  };

  const handleParsedJson = (parsed: Record<string, unknown>) => {
    if (opts.extractPerplexityCitations) {
      if (Array.isArray(parsed.search_results)) {
        absorbCitations(parsed.search_results);
      }
      if (Array.isArray(parsed.citations)) {
        absorbCitations(parsed.citations);
      }
    }

    const choices = parsed.choices as
      | Array<{
          delta?: {
            content?: unknown;
            reasoning_content?: unknown;
            reasoning?: unknown;
          };
          message?: {
            content?: unknown;
            reasoning_content?: unknown;
          };
        }>
      | undefined;

    const first = choices?.[0];
    if (!first) return;

    const reasoningRaw = first.delta?.reasoning_content ?? first.delta?.reasoning;
    if (typeof reasoningRaw === 'string' && reasoningRaw.length > 0) {
      emitReasoningPiece(reasoningRaw);
    }

    const rawPiece = extractDeltaText(first.delta?.content ?? first.message?.content);
    if (!rawPiece) return;

    if (thinkStripper) {
      const { visible, reasoning } = thinkStripper.push(rawPiece);
      if (reasoning) emitReasoningPiece(reasoning);
      if (visible) emitVisiblePiece(visible);
    } else {
      emitVisiblePiece(rawPiece);
    }
  };

  const contentType = res.headers.get('content-type') || '';
  if (!res.body || contentType.includes('application/json')) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    handleParsedJson(data);
  } else {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        if (opts.request.signal.aborted) {
          throw normalizeProviderError(
            opts.provider,
            new Error(`${opts.provider} stream aborted`),
            opts.request.signal,
          );
        }
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let nlIdx: number;
        while ((nlIdx = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, nlIdx).trim();
          buffer = buffer.slice(nlIdx + 1);
          if (!line || line.startsWith(':')) continue;
          if (!line.startsWith('data:')) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr || payloadStr === '[DONE]') continue;

          try {
            const parsed = JSON.parse(payloadStr) as Record<string, unknown>;
            if (parsed.error && typeof parsed.error === 'object') {
              const errObj = parsed.error as { message?: string; status?: number };
              throw classifyHttpError(
                opts.provider,
                typeof errObj.status === 'number' ? errObj.status : 500,
                errObj.message || 'Upstream SSE error',
              );
            }
            handleParsedJson(parsed);
          } catch (err) {
            if (err instanceof ProviderError) throw err;
            // Ignore malformed SSE comment/partial keepalive lines
          }
        }
      }

      if (buffer.trim().startsWith('data:')) {
        const tail = buffer.trim().slice(5).trim();
        if (tail && tail !== '[DONE]') {
          try {
            handleParsedJson(JSON.parse(tail) as Record<string, unknown>);
          } catch {
            // ignore partial tail
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  if (thinkStripper) {
    const flushed = thinkStripper.flush();
    if (flushed.reasoning) emitReasoningPiece(flushed.reasoning);
    if (flushed.visible) emitVisiblePiece(flushed.visible);
  }

  const trimmed = fullText.trim();
  if (!trimmed) {
    throw new ProviderError({
      provider: opts.provider,
      code: 'empty_response',
      retryable: true,
      message: `Empty response from ${opts.provider} (${opts.model})`,
    });
  }

  opts.callbacks?.onEvent?.({
    type: 'done',
    fullText: trimmed,
    citations,
    provider: opts.provider,
    model: opts.model,
  });

  return {
    text: trimmed,
    citations,
    provider: opts.provider,
    model: opts.model,
  };
}

// 1. OpenAI / ChatGPT Adapter
export class OpenAIAdapter implements LLMProviderAdapter {
  readonly id: ProviderId = 'openai';
  readonly displayName = 'OpenAI';
  readonly supportsWebSearch = false;
  private readonly deps?: AdapterDependencies;

  constructor(deps?: AdapterDependencies) {
    this.deps = deps;
  }

  get defaultModel(): string {
    return getEnv(this.deps, 'OPENAI_MODEL') || 'gpt-4o-mini';
  }

  isConfigured(): boolean {
    return Boolean(getEnv(this.deps, 'OPENAI_API_KEY'));
  }

  async streamChat(
    request: UnifiedChatRequest,
    callbacks?: ProviderStreamCallbacks,
  ): Promise<ProviderStreamResult> {
    const apiKey = getEnv(this.deps, 'OPENAI_API_KEY');
    const url = normalizeChatCompletionsUrl(
      getEnv(this.deps, 'OPENAI_BASE_URL'),
      'https://api.openai.com/v1/chat/completions',
    );
    return streamOpenAICompatibleChat({
      provider: this.id,
      url,
      apiKey,
      model: request.model || this.defaultModel,
      request,
      callbacks,
      fetchImpl: getFetch(this.deps),
    });
  }
}

// 2. Google Gemini Adapter (wraps @google/genai SDK)
export class GeminiAdapter implements LLMProviderAdapter {
  readonly id: ProviderId = 'gemini';
  readonly displayName = 'Google Gemini';
  readonly defaultModel = 'gemini-4-hydrogen';
  readonly supportsWebSearch = true;
  private readonly deps?: AdapterDependencies;

  constructor(deps?: AdapterDependencies) {
    this.deps = deps;
  }

  isConfigured(): boolean {
    return Boolean(getEnv(this.deps, 'GEMINI_API_KEY'));
  }

  async streamChat(
    request: UnifiedChatRequest,
    callbacks?: ProviderStreamCallbacks,
  ): Promise<ProviderStreamResult> {
    const apiKey = getEnv(this.deps, 'GEMINI_API_KEY');
    if (!apiKey) {
      throw new ProviderError({
        provider: this.id,
        code: 'not_configured',
        retryable: false,
        message: 'GEMINI_API_KEY is not configured',
      });
    }

    const model = request.model || this.defaultModel;
    const ai = this.deps?.geminiClientFactory
      ? this.deps.geminiClientFactory(apiKey)
      : new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

    const contents = formatContentsForGemini(request.history, request.prompt);
    const config: Record<string, unknown> = {
      systemInstruction: request.systemInstruction,
    };

    if (request.maxTokens) {
      config.maxOutputTokens = request.maxTokens;
    }

    if (request.lowLatency && model.startsWith('gemini-4')) {
      config.thinkingConfig = {
        thinkingLevel: ThinkingLevel.LOW,
      };
    }

    if (request.useWebSearch) {
      config.tools = [{ googleSearch: {} }];
    }

    try {
      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config,
      });

      let fullText = '';
      let citations: GroundedCitation[] = [];

      for await (const chunk of stream) {
        if (request.signal.aborted) {
          throw new ProviderError({
            provider: this.id,
            code: 'timeout',
            retryable: true,
            timedOut: true,
            message: `${model} timed out`,
          });
        }

        const piece = chunk.text;
        if (typeof piece === 'string' && piece.length > 0) {
          fullText += piece;
          callbacks?.onDelta?.(piece, fullText);
          callbacks?.onEvent?.({ type: 'delta', text: piece, fullText });
        }

        const rawChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (Array.isArray(rawChunks) && rawChunks.length > 0) {
          const nextCitations = mergeUniqueCitations(
            citations,
            extractSafeCitationsFromChunks(rawChunks),
          );
          if (nextCitations.length > citations.length) {
            citations = nextCitations;
            callbacks?.onCitations?.(citations);
            callbacks?.onEvent?.({ type: 'citations', citations });
          }
        }
      }

      const trimmed = fullText.trim();
      if (!trimmed) {
        throw new ProviderError({
          provider: this.id,
          code: 'empty_response',
          retryable: true,
          message: `Empty response from ${model}`,
        });
      }

      callbacks?.onEvent?.({
        type: 'done',
        fullText: trimmed,
        citations,
        provider: this.id,
        model,
      });

      return {
        text: trimmed,
        citations,
        provider: this.id,
        model,
      };
    } catch (err) {
      throw normalizeProviderError(this.id, err, request.signal);
    }
  }
}

// 3. Anthropic Claude Adapter (Messages API /v1/messages)
export class AnthropicAdapter implements LLMProviderAdapter {
  readonly id: ProviderId = 'anthropic';
  readonly displayName = 'Anthropic Claude';
  readonly supportsWebSearch = false;
  private readonly deps?: AdapterDependencies;

  constructor(deps?: AdapterDependencies) {
    this.deps = deps;
  }

  get defaultModel(): string {
    return getEnv(this.deps, 'ANTHROPIC_MODEL') || 'claude-3-5-sonnet-latest';
  }

  isConfigured(): boolean {
    return Boolean(getEnv(this.deps, 'ANTHROPIC_API_KEY'));
  }

  async streamChat(
    request: UnifiedChatRequest,
    callbacks?: ProviderStreamCallbacks,
  ): Promise<ProviderStreamResult> {
    const apiKey = getEnv(this.deps, 'ANTHROPIC_API_KEY');
    if (!apiKey) {
      throw new ProviderError({
        provider: this.id,
        code: 'not_configured',
        retryable: false,
        message: 'ANTHROPIC_API_KEY is not configured',
      });
    }

    const model = request.model || this.defaultModel;
    const url = normalizeAnthropicMessagesUrl(getEnv(this.deps, 'ANTHROPIC_BASE_URL'));
    const version = getEnv(this.deps, 'ANTHROPIC_VERSION') || '2023-06-01';
    const formatted = formatMessagesForAnthropic(
      request.systemInstruction,
      request.history,
      request.prompt,
    );

    const body: Record<string, unknown> = {
      model,
      max_tokens: request.maxTokens ?? 4096,
      stream: true,
      messages: formatted.messages,
      ...(formatted.system ? { system: formatted.system } : {}),
    };

    let res: Response;
    try {
      res = await getFetch(this.deps)(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': version,
        },
        body: JSON.stringify(body),
        signal: request.signal,
      });
    } catch (err) {
      throw normalizeProviderError(this.id, err, request.signal);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw classifyHttpError(this.id, res.status, errText);
    }

    let fullText = '';
    const emitDelta = (piece: string) => {
      if (!piece) return;
      fullText += piece;
      callbacks?.onDelta?.(piece, fullText);
      callbacks?.onEvent?.({ type: 'delta', text: piece, fullText });
    };

    const contentType = res.headers.get('content-type') || '';
    if (!res.body || contentType.includes('application/json')) {
      const data = (await res.json().catch(() => ({}))) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      for (const block of data.content || []) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          emitDelta(block.text);
        }
      }
    } else {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = '';

      try {
        while (true) {
          if (request.signal.aborted) {
            throw normalizeProviderError(
              this.id,
              new Error('Anthropic stream aborted'),
              request.signal,
            );
          }
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let nlIdx: number;
          while ((nlIdx = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, nlIdx).trim();
            buffer = buffer.slice(nlIdx + 1);
            if (!line) {
              currentEvent = '';
              continue;
            }
            if (line.startsWith('event:')) {
              currentEvent = line.slice(6).trim();
              continue;
            }
            if (!line.startsWith('data:')) continue;
            const payloadStr = line.slice(5).trim();
            if (!payloadStr || payloadStr === '[DONE]') continue;

            try {
              const parsed = JSON.parse(payloadStr) as {
                type?: string;
                delta?: { type?: string; text?: string; thinking?: string };
                error?: { type?: string; message?: string };
              };

              const eventType = parsed.type || currentEvent;
              if (eventType === 'error' || parsed.error) {
                const msg = parsed.error?.message || 'Anthropic stream error';
                const errKind = parsed.error?.type || '';
                const status = errKind.includes('rate_limit')
                  ? 429
                  : errKind.includes('authentication')
                    ? 401
                    : 500;
                throw classifyHttpError(this.id, status, msg);
              }

              if (eventType === 'content_block_delta' && parsed.delta) {
                if (parsed.delta.type === 'text_delta' && typeof parsed.delta.text === 'string') {
                  emitDelta(parsed.delta.text);
                } else if (
                  parsed.delta.type === 'thinking_delta' &&
                  typeof parsed.delta.thinking === 'string'
                ) {
                  callbacks?.onReasoning?.(parsed.delta.thinking);
                  callbacks?.onEvent?.({ type: 'reasoning', text: parsed.delta.thinking });
                }
              }
            } catch (err) {
              if (err instanceof ProviderError) throw err;
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
    }

    const trimmed = fullText.trim();
    if (!trimmed) {
      throw new ProviderError({
        provider: this.id,
        code: 'empty_response',
        retryable: true,
        message: `Empty response from Anthropic (${model})`,
      });
    }

    callbacks?.onEvent?.({
      type: 'done',
      fullText: trimmed,
      citations: [],
      provider: this.id,
      model,
    });

    return {
      text: trimmed,
      citations: [],
      provider: this.id,
      model,
    };
  }
}

// 4. Perplexity Adapter (Live Search & Grounded Citations)
export class PerplexityAdapter implements LLMProviderAdapter {
  readonly id: ProviderId = 'perplexity';
  readonly displayName = 'Perplexity';
  readonly supportsWebSearch = true;
  private readonly deps?: AdapterDependencies;

  constructor(deps?: AdapterDependencies) {
    this.deps = deps;
  }

  get defaultModel(): string {
    return getEnv(this.deps, 'PERPLEXITY_MODEL') || 'sonar';
  }

  isConfigured(): boolean {
    return Boolean(getEnv(this.deps, 'PERPLEXITY_API_KEY'));
  }

  async streamChat(
    request: UnifiedChatRequest,
    callbacks?: ProviderStreamCallbacks,
  ): Promise<ProviderStreamResult> {
    const apiKey = getEnv(this.deps, 'PERPLEXITY_API_KEY');
    const url = normalizeChatCompletionsUrl(
      getEnv(this.deps, 'PERPLEXITY_BASE_URL'),
      'https://api.perplexity.ai/chat/completions',
    );
    return streamOpenAICompatibleChat({
      provider: this.id,
      url,
      apiKey,
      model: request.model || this.defaultModel,
      request,
      extractPerplexityCitations: true,
      callbacks,
      fetchImpl: getFetch(this.deps),
    });
  }
}

// 5. DeepSeek Adapter (Separates reasoning_content & strips inline <think>...</think> blocks)
export class DeepSeekAdapter implements LLMProviderAdapter {
  readonly id: ProviderId = 'deepseek';
  readonly displayName = 'DeepSeek';
  readonly supportsWebSearch = false;
  private readonly deps?: AdapterDependencies;

  constructor(deps?: AdapterDependencies) {
    this.deps = deps;
  }

  get defaultModel(): string {
    return getEnv(this.deps, 'DEEPSEEK_MODEL') || 'deepseek-chat';
  }

  isConfigured(): boolean {
    return Boolean(getEnv(this.deps, 'DEEPSEEK_API_KEY'));
  }

  async streamChat(
    request: UnifiedChatRequest,
    callbacks?: ProviderStreamCallbacks,
  ): Promise<ProviderStreamResult> {
    const apiKey = getEnv(this.deps, 'DEEPSEEK_API_KEY');
    const url = normalizeChatCompletionsUrl(
      getEnv(this.deps, 'DEEPSEEK_BASE_URL'),
      'https://api.deepseek.com/chat/completions',
    );
    return streamOpenAICompatibleChat({
      provider: this.id,
      url,
      apiKey,
      model: request.model || this.defaultModel,
      request,
      stripThinkTags: true,
      callbacks,
      fetchImpl: getFetch(this.deps),
    });
  }
}

// 6. xAI Grok Adapter
export class GrokAdapter implements LLMProviderAdapter {
  readonly id: ProviderId = 'grok';
  readonly displayName = 'xAI Grok';
  readonly supportsWebSearch = false;
  private readonly deps?: AdapterDependencies;

  constructor(deps?: AdapterDependencies) {
    this.deps = deps;
  }

  get defaultModel(): string {
    return getEnv(this.deps, 'XAI_MODEL') || 'grok-3-mini';
  }

  isConfigured(): boolean {
    return Boolean(getEnv(this.deps, 'XAI_API_KEY'));
  }

  async streamChat(
    request: UnifiedChatRequest,
    callbacks?: ProviderStreamCallbacks,
  ): Promise<ProviderStreamResult> {
    const apiKey = getEnv(this.deps, 'XAI_API_KEY');
    const url = normalizeChatCompletionsUrl(
      getEnv(this.deps, 'XAI_BASE_URL'),
      'https://api.x.ai/v1/chat/completions',
    );
    return streamOpenAICompatibleChat({
      provider: this.id,
      url,
      apiKey,
      model: request.model || this.defaultModel,
      request,
      callbacks,
      fetchImpl: getFetch(this.deps),
    });
  }
}

// 7. Preserved Groq Adapter (Fast Inference / Fallback)
export class GroqAdapter implements LLMProviderAdapter {
  readonly id: ProviderId = 'groq';
  readonly displayName = 'Groq';
  readonly defaultModel = 'openai/gpt-oss-20b';
  readonly supportsWebSearch = false;
  private readonly deps?: AdapterDependencies;

  constructor(deps?: AdapterDependencies) {
    this.deps = deps;
  }

  isConfigured(): boolean {
    return Boolean(getEnv(this.deps, 'GROQ_API_KEY'));
  }

  async streamChat(
    request: UnifiedChatRequest,
    callbacks?: ProviderStreamCallbacks,
  ): Promise<ProviderStreamResult> {
    const apiKey = getEnv(this.deps, 'GROQ_API_KEY');
    return streamOpenAICompatibleChat({
      provider: this.id,
      url: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey,
      model: request.model || this.defaultModel,
      request,
      stripThinkTags: true,
      callbacks,
      fetchImpl: getFetch(this.deps),
    });
  }
}

// 8. Preserved OpenRouter Adapter (Council Challenger / Fallback)
export class OpenRouterAdapter implements LLMProviderAdapter {
  readonly id: ProviderId = 'openrouter';
  readonly displayName = 'OpenRouter';
  readonly defaultModel = 'nvidia/nemotron-3-ultra-550b-a55b:free';
  readonly supportsWebSearch = false;
  private readonly deps?: AdapterDependencies;

  constructor(deps?: AdapterDependencies) {
    this.deps = deps;
  }

  isConfigured(): boolean {
    return Boolean(getEnv(this.deps, 'OPENROUTER_API_KEY'));
  }

  async streamChat(
    request: UnifiedChatRequest,
    callbacks?: ProviderStreamCallbacks,
  ): Promise<ProviderStreamResult> {
    const apiKey = getEnv(this.deps, 'OPENROUTER_API_KEY');
    const referer = getEnv(this.deps, 'APP_URL') || 'https://ultron.ai';
    return streamOpenAICompatibleChat({
      provider: this.id,
      url: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey,
      model: request.model || this.defaultModel,
      request,
      extraHeaders: {
        'HTTP-Referer': referer,
        'X-Title': 'Ultron AI',
      },
      stripThinkTags: true,
      callbacks,
      fetchImpl: getFetch(this.deps),
    });
  }
}

export function createDefaultAdapters(
  deps?: AdapterDependencies,
): Record<ProviderId, LLMProviderAdapter> {
  return {
    openai: new OpenAIAdapter(deps),
    gemini: new GeminiAdapter(deps),
    anthropic: new AnthropicAdapter(deps),
    perplexity: new PerplexityAdapter(deps),
    deepseek: new DeepSeekAdapter(deps),
    grok: new GrokAdapter(deps),
    groq: new GroqAdapter(deps),
    openrouter: new OpenRouterAdapter(deps),
  };
}

/**
 * Returns strictly boolean provider configuration status without ever exposing secrets.
 */
export function getProvidersHealthMap(
  env: Record<string, string | undefined> = process.env,
): ProviderAvailabilityMap {
  return {
    gemini: Boolean(env.GEMINI_API_KEY?.trim()),
    openai: Boolean(env.OPENAI_API_KEY?.trim()),
    anthropic: Boolean(env.ANTHROPIC_API_KEY?.trim()),
    perplexity: Boolean(env.PERPLEXITY_API_KEY?.trim()),
    deepseek: Boolean(env.DEEPSEEK_API_KEY?.trim()),
    grok: Boolean(env.XAI_API_KEY?.trim()),
    groq: Boolean(env.GROQ_API_KEY?.trim()),
    openrouter: Boolean(env.OPENROUTER_API_KEY?.trim()),
  };
}
