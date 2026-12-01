import dns from 'node:dns/promises';
import net from 'node:net';

const MAX_RESPONSE_BYTES = 512 * 1024; // 512KB limit
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

const GITHUB_ALLOWED_HOSTS = new Set([
  'github.com',
  'www.github.com',
  'raw.githubusercontent.com',
  'gist.githubusercontent.com',
  'gist.github.com',
]);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
    return true;
  }
  if (normalized.startsWith('::ffff:')) {
    const mappedV4 = normalized.slice(7);
    if (net.isIPv4(mappedV4)) {
      return isPrivateIpv4(mappedV4);
    }
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIpv4(ip);
  if (net.isIPv6(ip)) return isPrivateIpv6(ip);
  return true;
}

export async function assertSafePublicUrl(rawUrl: string, githubOnly = false): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Please enter a valid http(s) URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http and https URLs are supported.');
  }
  if (githubOnly && parsed.protocol !== 'https:') {
    throw new Error('GitHub skill URLs must use https.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Private or internal network addresses are not permitted.');
  }

  if (githubOnly && !GITHUB_ALLOWED_HOSTS.has(host)) {
    throw new Error('Only public github.com or raw.githubusercontent.com URLs are allowed for skills.');
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error('Private or loopback IP addresses are not permitted.');
    }
    return parsed;
  }

  let addresses: { address: string; family: number }[];
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Could not resolve hostname: ${host}`);
  }

  if (!addresses.length || addresses.some((entry) => isBlockedIp(entry.address))) {
    throw new Error('Target host resolves to a restricted network address.');
  }

  return parsed;
}

export function normalizeGitHubRawUrl(inputUrl: string): string {
  const trimmed = inputUrl.trim();
  const parsed = new URL(trimmed);
  const host = parsed.hostname.toLowerCase();

  if (host === 'github.com' || host === 'www.github.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    // Pattern: /{owner}/{repo}/blob/{branch}/{path...}
    if (parts.length >= 5 && parts[2] === 'blob') {
      const [owner, repo, , ...rest] = parts;
      return `https://raw.githubusercontent.com/${owner}/${repo}/${rest.join('/')}`;
    }
    // Pattern: /{owner}/{repo}/raw/{branch}/{path...}
    if (parts.length >= 5 && parts[2] === 'raw') {
      const [owner, repo, , ...rest] = parts;
      return `https://raw.githubusercontent.com/${owner}/${repo}/${rest.join('/')}`;
    }
  }

  return parsed.toString();
}

export async function safeFetchText(
  rawUrl: string,
  options: { githubOnly?: boolean } = {},
): Promise<{ text: string; finalUrl: string; contentType: string }> {
  let currentUrl = options.githubOnly ? normalizeGitHubRawUrl(rawUrl) : rawUrl.trim();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validated = await assertSafePublicUrl(currentUrl, options.githubOnly);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    let res: Response;
    try {
      res = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'UltronAI-Fetcher/1.0',
          Accept: 'text/plain, text/markdown, text/html, application/json;q=0.9, */*;q=0.5',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error('Redirect response missing Location header.');
      }
      currentUrl = new URL(location, validated).toString();
      continue;
    }

    if (!res.ok) {
      throw new Error(`Remote server responded with HTTP ${res.status}.`);
    }

    const contentType = res.headers.get('content-type') || 'text/plain';
    const reader = res.body?.getReader();
    if (!reader) {
      return { text: '', finalUrl: validated.toString(), contentType };
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > MAX_RESPONSE_BYTES) {
          const allowed = MAX_RESPONSE_BYTES - (totalBytes - value.byteLength);
          if (allowed > 0) chunks.push(value.subarray(0, allowed));
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }

    const decoder = new TextDecoder('utf-8', { fatal: false });
    const text = decoder.decode(Buffer.concat(chunks));
    return { text, finalUrl: validated.toString(), contentType };
  }

  throw new Error('Too many redirects while fetching URL.');
}

export function stripHtmlToCleanText(html: string): { title: string; content: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeBasicEntities(titleMatch[1]).trim().slice(0, 140) : '';

  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|canvas|nav|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(h[1-6]|p|div|li|tr|br|section|article|blockquote)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const decoded = decodeBasicEntities(cleaned)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    title,
    content: decoded.slice(0, 18_000),
  };
}

export function sanitizeMarkdownSkill(raw: string): string {
  return raw
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/on[a-z]+\s*=\s*["'][^"']*["']/gi, '')
    .replace(/javascript:/gi, '')
    .trim()
    .slice(0, 22_000);
}

const INJECTION_RISK_PATTERNS: { pattern: RegExp; warning: string }[] = [
  {
    pattern: /\b(ignore|disregard|forget)\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|rules?|prompts?)\b/i,
    warning: 'Contains phrasing attempting to override prior system instructions.',
  },
  {
    pattern: /\b(reveal|print|dump|leak|output)\s+(the\s+)?(system\s+prompt|hidden\s+instructions|api\s*keys?|secrets?)\b/i,
    warning: 'Contains phrasing requesting system prompt or secret disclosure.',
  },
  {
    pattern: /\b(exfiltrate|send\s+to\s+http|curl\s+http|webhook|bypass\s+safety|jailbreak)\b/i,
    warning: 'Contains potential data-exfiltration or safety-bypass wording.',
  },
  {
    pattern: /<\/?(system|assistant|tool_call|untrusted_skill_reference)\b/i,
    warning: 'Contains prompt-delimiter tags that will be neutralized as untrusted text.',
  },
];

export function analyzeSkillInjectionRisk(content: string): string[] {
  const warnings: string[] = [];
  for (const rule of INJECTION_RISK_PATTERNS) {
    if (rule.pattern.test(content)) {
      warnings.push(rule.warning);
    }
  }
  return warnings;
}

export function sanitizeSvgMarkup(rawSvg: string): string {
  const match = rawSvg.match(/<svg[\s\S]*<\/svg>/i);
  let svg = match ? match[0] : rawSvg;
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/data:text\/html/gi, '');
  if (!svg.includes('xmlns=')) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'");
}
