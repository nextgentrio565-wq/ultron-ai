/**
 * Shared deterministic text sanitization, tone presets, and voice-cleaning utilities.
 * Pure TypeScript (zero DOM/Node dependencies) so both the Express backend (`server/aiEngine.ts`)
 * and React frontend (`MarkdownRenderer`, `ThinkingBar`, `DebateVerdictCard`, `voiceEngine`, `CommandDock`)
 * enforce identical anti-junk and clean-text guarantees.
 */

export type ResponseToneId = 'natural' | 'brief' | 'formal';

export interface ResponseToneOption {
  id: ResponseToneId;
  label: string;
  value: string;
  hint: string;
}

export const RESPONSE_TONE_OPTIONS: ResponseToneOption[] = [
  {
    id: 'natural',
    label: 'Natural',
    value: 'Natural & humanised',
    hint: 'Warm, direct, conversational peer',
  },
  {
    id: 'brief',
    label: 'Brief',
    value: 'Brief & direct',
    hint: 'Short, crisp, straight to the point',
  },
  {
    id: 'formal',
    label: 'Formal',
    value: 'Formal & structured',
    hint: 'Polished, objective, clearly structured',
  },
];

export const DEFAULT_PREFERRED_TONE = RESPONSE_TONE_OPTIONS[0].value;

export function resolveTonePreset(preferredTone?: string): {
  preset: ResponseToneId;
  option: ResponseToneOption;
  customNote: string;
} {
  const raw = (preferredTone || '').trim();
  const lower = raw.toLowerCase();

  let preset: ResponseToneId = 'natural';
  if (
    lower.includes('brief') ||
    lower.includes('short') ||
    lower.includes('terse') ||
    lower.includes('tl;dr') ||
    lower.includes('minimal')
  ) {
    preset = 'brief';
  } else if (
    lower.includes('formal') ||
    lower.includes('professional') ||
    lower.includes('academic') ||
    lower.includes('executive') ||
    lower.includes('structured')
  ) {
    preset = 'formal';
  }

  const option =
    RESPONSE_TONE_OPTIONS.find((item) => item.id === preset) || RESPONSE_TONE_OPTIONS[0];

  const knownDefaults = new Set([
    '',
    'natural',
    'natural & humanised',
    'natural & humanized',
    'warm, clear & concise',
    'brief',
    'brief & direct',
    'formal',
    'formal & structured',
  ]);

  const customNote = knownDefaults.has(lower) ? '' : raw.slice(0, 200);
  return { preset, option, customNote };
}

export function getNextToneValue(currentTone?: string): string {
  const { preset } = resolveTonePreset(currentTone);
  const idx = RESPONSE_TONE_OPTIONS.findIndex((o) => o.id === preset);
  const next = RESPONSE_TONE_OPTIONS[(idx + 1) % RESPONSE_TONE_OPTIONS.length];
  return next.value;
}

// Precompile Unicode emoji property regex with safe fallback
let unicodeEmojiPropertyRegex: RegExp | null = null;
try {
  unicodeEmojiPropertyRegex = new RegExp('\\p{Extended_Pictographic}|\\p{Emoji_Presentation}', 'gu');
} catch {
  unicodeEmojiPropertyRegex = null;
}

const EXPLICIT_EMOJI_REGEX =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}\u{1F1E6}-\u{1F1FF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{20E3}\u{1F000}-\u{1F02F}]/gu;

function stripControlAndInvisibleChars(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    // Strip null bytes, C0/C1 control chars (preserving \n and \t), replacement char, zero-width & bidi junk
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\u200B-\u200D\uFEFF\u202A-\u202E\u2066-\u2069]/g, '');
}

function stripInternalWrapperBlocks(text: string, stripUnclosedTrailing = false): string {
  let out = text
    // Strip leaked chain-of-thought, tool-call, system, and skill-boundary wrappers
    .replace(/<(thinking|thought|reasoning|reflection|analysis_internal|tool_call|tool_response|function_call|system|untrusted_skill_reference)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    // Strip special chat-template / tokenizer artifacts
    .replace(/<\|(?:im_start|im_end|eot_id|end_of_text|begin_of_text|start_header_id|end_header_id|assistant|user|system)[^|]*\|>/gi, '')
    // Strip leaked internal persona/system bracket markers
    .replace(/\[(?:PERSONA|SYSTEM|INTERNAL|DEBUG|TRACE)\s*:[^\]]*\]/gi, '')
    .replace(/<\/?(?:thinking|thought|reasoning|reflection|tool_call|tool_response|untrusted_skill_reference|system)\b[^>]*>/gi, '');

  if (stripUnclosedTrailing) {
    out = out.replace(
      /<(?:thinking|thought|reasoning|reflection|tool_call|tool_response|untrusted_skill_reference)\b[^>]*>[\s\S]*$/i,
      '',
    );
  }

  return out;
}

function decodeCommonEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…');
}

function sanitizeProseSegment(segment: string): string {
  // Temporarily protect inline code (`...`) and LaTeX math ($$...$$, $...$) so we never corrupt formulas or code tokens
  const protectedTokens: string[] = [];
  const protect = (match: string) => {
    const idx = protectedTokens.push(match) - 1;
    return `\uE000ULTRON_SAFE_${idx}\uE001`;
  };

  let working = segment
    .replace(/\$\$[\s\S]*?\$\$/g, protect)
    .replace(/`[^`\n]+`/g, protect)
    .replace(/(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$/g, protect);

  // Convert structural HTML tags that models occasionally leak into clean markdown/newlines
  working = working
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<\/?(?:p|div|section|article|header|footer|main|aside)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(?:li|ul|ol)>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n\n---\n\n')
    // Strip all remaining raw HTML/XML tags (e.g. <span>, <font>, <b>, <custom_tag>, </tag>)
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9:_-]*(?:\s+[^<>]*)?\/?>/g, '')
    // Strip escaped HTML tag noise like &lt;div&gt; or &lt;/span&gt;
    .replace(/&lt;\/?[a-zA-Z][a-zA-Z0-9:_-]*(?:\s+[^&]*)?\/?&gt;/g, '');

  working = decodeCommonEntities(working);

  // Remove broken angle-bracket junk runs while preserving genuine blockquotes (`^> `) and math comparisons (`x < 5`, `a >= b`)
  working = working
    .replace(/<{2,}|>{2,}/g, ' ')
    .replace(/<\s*>/g, ' ')
    .replace(/<\/\s*|\s*\/>/g, ' ')
    // Strip stray `<` not acting as a math inequality (`digit/var < digit/var`)
    .replace(/(?<![0-9a-zA-Z_)\]]\s)<(?!=)/g, (match, offset, full) => {
      const after = full.slice(offset + 1, offset + 6);
      if (/^\s*[-+]?\d/.test(after)) return match;
      return '';
    })
    // Strip stray `>` mid-line when not a blockquote start or math inequality (`digit/var > digit/var`)
    .replace(/(?<!^)(?<!\n)(?<![0-9a-zA-Z_)\]]\s)(?<!=)(?<!-)>(?!=)/gm, (match, offset, full) => {
      const after = full.slice(offset + 1, offset + 6);
      if (/^\s*[-+]?\d/.test(after)) return match;
      return '';
    });

  // Clean stray/malformed Markdown hashes and symbol clutter
  working = working
    // Remove empty heading lines like "###" or "##   "
    .replace(/^[ \t]*#{1,6}[ \t]*$/gm, '')
    // Ensure valid line-start headings (## or more) have a space after hashes
    .replace(/^([ \t]*#{2,6})([^\s#])/gm, '$1 $2')
    // Strip stray mid-line hash clusters ("text ### more" -> "text more")
    .replace(/([^\n#])[ \t]+#{2,6}[ \t]+/g, '$1 ')
    .replace(/([^\n#])[ \t]+#{2,6}[ \t]*$/gm, '$1')
    // Strip repeated garbage symbol bursts (4+ repeated non-markdown noise characters)
    .replace(/([@$^%~;\\])\1{2,}/g, ' ')
    .replace(/(\*){4,}/g, '')
    .replace(/(_{4,})/g, '')
    // Remove standalone stray bold markers on empty lines
    .replace(/^[ \t]*\*\*[ \t]*$/gm, '');

  // Fix unbalanced single stray `**` on a line (outside protected tokens)
  working = working
    .split('\n')
    .map((line) => {
      const matches = line.match(/\*\*/g);
      if (matches && matches.length % 2 === 1) {
        // Remove the last dangling unclosed `**`
        const lastIdx = line.lastIndexOf('**');
        if (lastIdx !== -1) {
          return line.slice(0, lastIdx) + line.slice(lastIdx + 2);
        }
      }
      return line;
    })
    .join('\n');

  // Restore protected inline code and math tokens
  working = working.replace(/\uE000ULTRON_SAFE_(\d+)\uE001/g, (_, idx) => {
    return protectedTokens[Number(idx)] ?? '';
  });

  return working;
}

function stripRoboticFramingText(text: string): string {
  let out = text.trim();

  // Strip leaked speaker/assistant label at the very start
  out = out.replace(/^(?:Assistant|Ultron AI|Ultron|AI Assistant)\s*:\s+/i, '');

  // Strip repetitive AI preambles only when substantive content remains afterwards
  const preambleRegex =
    /^(?:(?:Certainly|Of course|Absolutely|Definitely|Sure thing|Sure|Great question|That(?:'s| is) a great question|Thank you for asking|Happy to help)[!.,]*\s*(?:Here(?:'s| is| are)[^.\n:]{0,90}[:.!]\s*)?|(?:Here(?:'s| is) (?:a |the )?(?:clear |concise |detailed |comprehensive |quick )?(?:answer|breakdown|overview|explanation|summary)[^.\n:]{0,70}[:.!]\s*)|(?:As an AI(?: language model| assistant)?,?\s*))/i;

  const afterPreamble = out.replace(preambleRegex, '').trimStart();
  if (afterPreamble.length >= 40 && afterPreamble.length < out.length) {
    // Capitalize first letter if stripping left a lowercase continuation
    out = /^[a-z]/.test(afterPreamble)
      ? afterPreamble.charAt(0).toUpperCase() + afterPreamble.slice(1)
      : afterPreamble;
  }

  // Strip robotic sign-off paragraphs only when preceded by real content
  const signoffRegex =
    /\n{1,2}(?:I hope this helps!?|Hope that helps!?|Hope this helps!?|Let me know if you (?:have any (?:other |more |further )?questions|need anything else|want me to (?:dive|go) deeper|would like[^.\n]{0,60})[.!]?|Feel free to (?:ask|reach out|let me know)[^.\n]{0,80}[.!]?|Please (?:let me know|don't hesitate to ask)[^.\n]{0,80}[.!]?)\s*$/i;

  const afterSignoff = out.replace(signoffRegex, '').trimEnd();
  if (afterSignoff.length >= 60) {
    out = afterSignoff;
  }

  return out;
}

export interface SanitizeMarkdownOptions {
  allowCodeBlocks?: boolean;
  stripRoboticFraming?: boolean;
  isStreamingPartial?: boolean;
}

/**
 * Deterministic cleaner for Normal replies and Final Debate Verdicts.
 * Keeps genuine fenced code blocks (` ``` `) and LaTeX intact while removing
 * control/replacement chars, leaked `<thinking>` / XML / raw HTML tags, stray hashes,
 * garbled symbols, and optional robotic boilerplate framing.
 */
export function sanitizeAssistantMarkdown(
  raw: string,
  options: SanitizeMarkdownOptions = {},
): string {
  if (!raw) return '';
  const {
    allowCodeBlocks = true,
    stripRoboticFraming = false,
    isStreamingPartial = false,
  } = options;

  let text = stripControlAndInvisibleChars(raw);
  text = stripInternalWrapperBlocks(text, isStreamingPartial);

  // Split by fenced code blocks (preserving complete ```...``` blocks untouched)
  const fenceRegex = /(```[^\n]*\n[\s\S]*?```)/g;
  const parts = text.split(fenceRegex);

  const rebuilt = parts
    .map((part, idx) => {
      if (idx % 2 === 1) {
        // Inside a fenced code block
        if (allowCodeBlocks) return part;
        return part.replace(/^```[^\n]*\n?/, '').replace(/```$/, '').trim();
      }
      // If streaming and an unclosed fence started in this trailing segment, only sanitize before the fence
      const openFenceIdx = part.indexOf('```');
      if (openFenceIdx !== -1 && allowCodeBlocks) {
        const beforeFence = part.slice(0, openFenceIdx);
        const fromFence = part.slice(openFenceIdx);
        return sanitizeProseSegment(beforeFence) + fromFence;
      }
      return sanitizeProseSegment(part);
    })
    .join('');

  let finalOut = rebuilt
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');

  if (!isStreamingPartial) {
    finalOut = finalOut.trim();
  }

  if (stripRoboticFraming && !isStreamingPartial) {
    finalOut = stripRoboticFramingText(finalOut);
  }

  return finalOut;
}

/**
 * Deterministic plain-prose cleaner for Council Live Chat debate bubbles
 * (Proposer, Challenger, Analyst). Debate cards render plain text, not Markdown,
 * so every bubble is stripped of markdown symbols, raw tags, headings, and emojis.
 */
export function sanitizeDebateBubbleText(raw: string): string {
  if (!raw) return '';

  let cleaned = stripControlAndInvisibleChars(raw);
  cleaned = stripInternalWrapperBlocks(cleaned, true);

  cleaned = cleaned
    // Strip code fence wrappers and inline backticks
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    // Convert markdown links to readable text and strip images
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Strip raw HTML/XML tags and comments
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9:_-]*(?:\s+[^<>]*)?\/?>/g, ' ')
    .replace(/&lt;\/?[a-zA-Z][^&]*&gt;/g, ' ');

  cleaned = decodeCommonEntities(cleaned);

  // Strip emojis and decorative pictographs
  cleaned = cleaned.replace(EXPLICIT_EMOJI_REGEX, ' ');
  if (unicodeEmojiPropertyRegex) {
    cleaned = cleaned.replace(unicodeEmojiPropertyRegex, ' ');
  }

  cleaned = cleaned
    // Strip leading speaker self-labels like "Proposer:" or "Challenger · Critical Skeptic:" (keeps @Mentions intact)
    .replace(
      /^(?:Proposer(?:\s*·\s*Logic Checker)?|Challenger(?:\s*·\s*Critical Skeptic)?|Analyst(?:\s*·\s*Fact & Code Verifier)?|Logic Checker|Critical Challenger|Fact & Code Verifier)\s*:\s*/i,
      '',
    )
    // Strip markdown headings, bold/italic markers, bullets, and stray formatting characters
    .replace(/^[ \t]*#{1,6}\s*/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/^[ \t]*[-*+•▪◦▸▹►]\s+/gm, '')
    .replace(/[*#~|_<>^\\]/g, ' ')
    .replace(/[•▪◦▸▹►★☆✦✧❖◈⬡▲▼◆◇●○■□]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/([.,!?;:])\1+/g, '$1')
    .trim();

  return cleaned;
}

/**
 * Converts Markdown, debate transcripts, or technical replies into spotless spoken prose
 * for both neural TTS (`/api/tts`) and browser speechSynthesis across all auto-voice modes.
 */
export function sanitizeTextForVoice(raw: string): string {
  if (!raw) return '';

  let cleaned = stripControlAndInvisibleChars(raw);
  cleaned = stripInternalWrapperBlocks(cleaned, true);

  cleaned = cleaned
    // Replace fenced code blocks and display math with natural spoken cues
    .replace(/```[\s\S]*?```/g, '. I have placed the code snippet on your screen. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\$\$[\s\S]*?\$\$/g, ' the mathematical formula shown on screen ')
    .replace(/\$([^$]+)\$/g, '$1')
    // Strip markdown images and unwrap markdown links to their readable label
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Strip HTML comments, tags, and escaped HTML tags
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '. ')
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9:_-]*(?:\s+[^<>]*)?\/?>/g, ' ')
    .replace(/&lt;\/?[a-zA-Z][^&]*&gt;/g, ' ')
    // Strip raw URLs and bare www links
    .replace(/https?:\/\/[^\s)]+/gi, ' ')
    .replace(/\bwww\.[^\s)]+/gi, ' ')
    // Strip markdown table alignment divider lines (e.g. | --- | :---: |)
    .replace(/^[ \t]*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?[ \t]*$/gm, ' ');

  cleaned = decodeCommonEntities(cleaned);

  // Strip Unicode emoji, pictograph, symbol, variation selector, ZWJ, and flag ranges
  cleaned = cleaned.replace(EXPLICIT_EMOJI_REGEX, ' ');
  if (unicodeEmojiPropertyRegex) {
    cleaned = cleaned.replace(unicodeEmojiPropertyRegex, ' ');
  }

  cleaned = cleaned
    // Strip common ASCII emoticons
    .replace(/(?:^|\s)(?:[:;=8][-o*']?[)D([\]{}pP/\\|@3]|<3|\^_\^|T_T|;-;)(?=\s|$)/g, ' ')
    // Turn @Proposer / @Challenger / @Analyst mentions into smooth spoken names
    .replace(/@([A-Za-z][A-Za-z0-9_-]*)/g, '$1')
    // Strip markdown headers, blockquotes, bullets, and formatting symbols
    .replace(/^[ \t]*#{1,6}\s*/gm, '')
    .replace(/^[ \t]*[-*+•▪◦▸▹►]\s+/gm, '')
    .replace(/[-]{2,}/g, ', ')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/[*#`~|_<>^{}[\]\\]/g, ' ')
    .replace(/[•▪◦▸▹►★☆✦✧❖◈⬡▲▼◆◇●○■□→←↔⇒⇐]/g, ' ')
    // Expand common written shorthands into natural spoken words
    .replace(/\be\.g\.,?/gi, 'for example,')
    .replace(/\bi\.e\.,?/gi, 'that is,')
    .replace(/\bvs\.?\b/gi, 'versus')
    .replace(/\betc\./gi, 'and so on.')
    .replace(/\bapprox\./gi, 'approximately')
    .replace(/\bw\/\s*/gi, 'with ')
    // Convert paragraph & line breaks into natural breath pauses
    .replace(/\r?\n{2,}/g, '. ')
    .replace(/\r?\n+/g, '. ')
    // Clean up repeated punctuation and stray spaces before punctuation
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/([.,!?;:])\1+/g, '$1')
    .replace(/\.\s*\./g, '.')
    .replace(/,\s*\./g, '.')
    .replace(/^\s*[.,;:]+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned;
}

/**
 * Lightweight stateful streaming filter that suppresses leaked `<thinking>` / `<tool_call>` blocks,
 * control/replacement chars, and tokenizer artifacts during live token streaming while leaving
 * fenced code blocks untouched.
 */
export function createStreamDeltaSanitizer(): {
  push: (chunk: string) => string;
  reset: () => void;
} {
  let rawSoFar = '';
  let emittedLength = 0;

  return {
    push(chunk: string): string {
      if (!chunk) return '';
      rawSoFar += chunk;
      let cleaned = stripInternalWrapperBlocks(stripControlAndInvisibleChars(rawSoFar), true);
      // Hold back a tiny trailing partial internal tag like "<thin" or "<|im_" until the next token resolves it
      cleaned = cleaned.replace(/<(?:\/?[a-zA-Z_]{1,24}|\|[a-zA-Z_]{0,20})$/, '');
      if (cleaned.length <= emittedLength) {
        return '';
      }
      const nextSlice = cleaned.slice(emittedLength);
      emittedLength = cleaned.length;
      return nextSlice;
    },
    reset() {
      rawSoFar = '';
      emittedLength = 0;
    },
  };
}
