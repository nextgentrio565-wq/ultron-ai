import crypto from 'node:crypto';
import { analyzeSkillInjectionRisk } from './urlSafety';

export type SkillPermission =
  | 'read_files'
  | 'write_files'
  | 'network_access'
  | 'conversation_context'
  | 'attachments'
  | 'location';

export type SkillTrustLevel =
  | 'verified_builtin'
  | 'approved_catalog'
  | 'user_imported'
  | 'untrusted';

export type SkillCategory =
  | 'engineering'
  | 'research'
  | 'education'
  | 'location'
  | 'productivity'
  | 'security';

export interface SkillSecurityReport {
  isSafe: boolean;
  passed: boolean;
  riskLevel: 'low' | 'medium' | 'high';
  warnings: string[];
  blockedPatterns: string[];
  issues: string[];
  hasExecutableScriptAttempt: boolean;
}

export interface SkillPackageManifest {
  id: string;
  name: string;
  version: string;
  author: string;
  category: SkillCategory;
  description: string;
  sourceUrl: string;
  trustLevel: SkillTrustLevel;
  permissions: SkillPermission[];
  content: string;
  integrityHash: string;
  compatible: boolean;
  compatibilityNote?: string;
}

export interface SkillRegistryEntry extends SkillPackageManifest {
  installed: boolean;
  enabled: boolean;
  installedAt?: number;
  updatedAt?: number;
  previousSnapshot?: {
    version: string;
    content: string;
    integrityHash: string;
    permissions: SkillPermission[];
  };
  securityReport: SkillSecurityReport;
}

const VALID_PERMISSIONS = new Set<SkillPermission>([
  'read_files',
  'write_files',
  'network_access',
  'conversation_context',
  'attachments',
  'location',
]);

const MALICIOUS_SCRIPT_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /<script\b[^>]*>[\s\S]*?<\/script>/i,
    reason: 'Embedded <script> tag execution attempt',
  },
  {
    pattern: /\b(?:child_process|execSync|spawnSync|eval\s*\(|Function\s*\()/i,
    reason: 'Arbitrary code/process execution directive',
  },
  {
    pattern: /\b(?:process\.env\.[A-Z0-9_]+|localStorage\.getItem|document\.cookie)\b/i,
    reason: 'Credential or environment secret harvesting pattern',
  },
];

export function computeSkillIntegrityHash(content: string): string {
  const normalized = (content || '').replace(/\r\n/g, '\n').trim();
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function inspectSkillSecurity(
  content: string,
  requestedPermissions: SkillPermission[] = [],
): SkillSecurityReport {
  const injectionWarnings = analyzeSkillInjectionRisk(content || '');
  const blockedPatterns: string[] = [];
  let hasExecutableScriptAttempt = false;

  for (const check of MALICIOUS_SCRIPT_PATTERNS) {
    if (check.pattern.test(content || '')) {
      blockedPatterns.push(check.reason);
      hasExecutableScriptAttempt = true;
    }
  }

  const warnings = [...injectionWarnings];
  if (requestedPermissions.includes('write_files')) {
    warnings.push('Skill declares write_files permission — gated by explicit user approval.');
  }
  if (requestedPermissions.includes('network_access')) {
    warnings.push('Skill declares network_access permission — restricted to SSRF-safe public HTTPS endpoints.');
  }

  const isSafe = blockedPatterns.length === 0 && injectionWarnings.length === 0;
  const riskLevel: SkillSecurityReport['riskLevel'] =
    blockedPatterns.length > 0
      ? 'high'
      : injectionWarnings.length > 0
        ? 'medium'
        : 'low';

  return {
    isSafe,
    passed: isSafe,
    riskLevel,
    warnings,
    blockedPatterns,
    issues: [...blockedPatterns, ...injectionWarnings],
    hasExecutableScriptAttempt,
  };
}

const RAW_APPROVED_CATALOG: Array<
  Omit<SkillPackageManifest, 'integrityHash' | 'compatible'>
> = [
  {
    id: 'skill-clean-code-reviewer',
    name: 'Clean Code Reviewer',
    version: '1.2.0',
    author: 'ULTRON Core Engineering',
    category: 'engineering',
    description:
      'Flags readability bottlenecks, hidden side effects, N+1 queries, and proposes idiomatic TypeScript refactors.',
    sourceUrl: 'preset://ultron/clean-code-reviewer/SKILL.md',
    trustLevel: 'verified_builtin',
    permissions: ['conversation_context', 'attachments'],
    content: `# Clean Code Reviewer
- Flag readability bottlenecks, hidden side effects, N+1 queries, and brittle error handling.
- Propose concise, idiomatic refactors with clear before/after diffs.
- Prioritize maintainability, clear naming, and strict TypeScript types over clever one-liners.`,
  },
  {
    id: 'skill-socratic-tutor',
    name: 'Socratic Tutor',
    version: '1.1.0',
    author: 'ULTRON Education Lab',
    category: 'education',
    description:
      'Breaks unfamiliar concepts into intuitive mental models, analogies, and 1–2 guided check-for-understanding prompts.',
    sourceUrl: 'preset://ultron/socratic-tutor/SKILL.md',
    trustLevel: 'verified_builtin',
    permissions: ['conversation_context'],
    content: `# Socratic Tutor
- Break unfamiliar concepts into intuitive mental models and concrete everyday analogies.
- Check understanding with 1–2 thoughtful follow-up prompts at the end of explanations.
- Encourage active reasoning rather than dumping dense walls of jargon.`,
  },
  {
    id: 'skill-system-design-architect',
    name: 'System Design Architect',
    version: '1.3.0',
    author: 'ULTRON Core Engineering',
    category: 'engineering',
    description:
      'Structures distributed system designs around capacity estimates, data models, API contracts, and failure modes.',
    sourceUrl: 'preset://ultron/system-design-architect/SKILL.md',
    trustLevel: 'verified_builtin',
    permissions: ['conversation_context', 'attachments'],
    content: `# System Design Architect
- Structure technical designs around Requirements, Capacity Estimates, Data Model, API Contract, Bottlenecks, and Failure Modes.
- Include crisp ASCII architecture diagrams when illustrating distributed flows.
- Explicitly analyze latency, consistency vs. availability trade-offs, and observability.`,
  },
  {
    id: 'skill-location-travel-navigator',
    name: 'Location & Travel Navigator',
    version: '1.0.0',
    author: 'ULTRON Maps Intelligence',
    category: 'location',
    description:
      'Organizes place recommendations, neighborhood itineraries, transit options, and practical travel logistics.',
    sourceUrl: 'catalog://ultron/location-travel-navigator/SKILL.md',
    trustLevel: 'approved_catalog',
    permissions: ['conversation_context', 'location'],
    content: `# Location & Travel Navigator
- Group recommended places logically by neighborhood or time-of-day itinerary so the user minimizes backtracking.
- Always state distance, travel mode options, and practical visiting tips.
- Never invent ratings, phone numbers, or opening hours when relying on open geodata.`,
  },
  {
    id: 'skill-deep-research-synthesizer',
    name: 'Deep Research Synthesizer',
    version: '1.1.0',
    author: 'ULTRON Research Lab',
    category: 'research',
    description:
      'Synthesizes multi-source evidence with claim-level attribution, contradiction analysis, and explicit confidence levels.',
    sourceUrl: 'catalog://ultron/deep-research-synthesizer/SKILL.md',
    trustLevel: 'approved_catalog',
    permissions: ['conversation_context', 'network_access', 'attachments'],
    content: `# Deep Research Synthesizer
- Distinguish clearly between verified external sources and general model knowledge.
- Surface contradictions across sources rather than smoothing them over.
- Structure research reports with an Executive Summary, Evidence Matrix, Caveats, and Actionable Takeaways.`,
  },
  {
    id: 'skill-security-owasp-auditor',
    name: 'OWASP Security Auditor',
    version: '1.0.0',
    author: 'ULTRON Security Team',
    category: 'security',
    description:
      'Audits code and architectures against OWASP Top 10, SSRF, XSS, injection, and least-privilege access controls.',
    sourceUrl: 'catalog://ultron/security-owasp-auditor/SKILL.md',
    trustLevel: 'approved_catalog',
    permissions: ['conversation_context', 'attachments'],
    content: `# OWASP Security Auditor
- Audit code and API contracts for broken object-level authorization, SSRF, injection, XSS, and secret exposure.
- Classify findings by severity (Critical, High, Medium, Low) with concrete remediation code.
- Enforce defense-in-depth and strict server-side input validation.`,
  },
  {
    id: 'skill-executive-document-drafter',
    name: 'Executive Document & Proposal Drafter',
    version: '1.0.0',
    author: 'ULTRON Productivity Studio',
    category: 'productivity',
    description:
      'Drafts structured project proposals, PRDs, RFCs, and executive briefs ready for the Creation Workspace.',
    sourceUrl: 'catalog://ultron/executive-document-drafter/SKILL.md',
    trustLevel: 'approved_catalog',
    permissions: ['conversation_context', 'attachments'],
    content: `# Executive Document & Proposal Drafter
- Structure deliverables with clear headings: Objective, Scope, Timeline, Milestones, Risks, and Success Metrics.
- Write in crisp, decision-ready prose suitable for immediate export or editing in the workspace.`,
  },
];

export const APPROVED_SKILL_CATALOG: SkillPackageManifest[] = RAW_APPROVED_CATALOG.map((item) => ({
  ...item,
  integrityHash: computeSkillIntegrityHash(item.content),
  compatible: true,
}));

export function discoverApprovedSkills(params?: {
  query?: string;
  category?: string;
}): SkillPackageManifest[] {
  const q = (params?.query || '').trim().toLowerCase();
  const cat = (params?.category || '').trim().toLowerCase();

  return APPROVED_SKILL_CATALOG.filter((skill) => {
    if (cat && cat !== 'all' && skill.category !== cat) return false;
    if (!q) return true;
    const hay = `${skill.name} ${skill.description} ${skill.category} ${skill.author}`.toLowerCase();
    return hay.includes(q);
  });
}

export function inspectSkillPackage(input: {
  id?: string;
  name: string;
  version?: string;
  author?: string;
  category?: SkillCategory;
  description?: string;
  sourceUrl: string;
  permissions?: string[];
  content: string;
}): {
  manifest: SkillPackageManifest;
  securityReport: SkillSecurityReport;
  canInstall: boolean;
  rejectionReason?: string;
} {
  const cleanName = (input.name || '').trim().slice(0, 120);
  const cleanContent = (input.content || '').replace(/\r\n/g, '\n').trim();
  const cleanSourceUrl = (input.sourceUrl || '').trim().slice(0, 600);

  const normalizedPermissions: SkillPermission[] = Array.isArray(input.permissions)
    ? input.permissions.filter((p): p is SkillPermission =>
        VALID_PERMISSIONS.has(p as SkillPermission),
      )
    : ['conversation_context'];

  const catalogMatch = APPROVED_SKILL_CATALOG.find(
    (c) => c.id === input.id || c.sourceUrl === cleanSourceUrl,
  );

  const trustLevel: SkillTrustLevel = catalogMatch
    ? catalogMatch.trustLevel
    : cleanSourceUrl.startsWith('https://raw.githubusercontent.com/') ||
        cleanSourceUrl.startsWith('https://github.com/')
      ? 'user_imported'
      : 'untrusted';

  const securityReport = inspectSkillSecurity(cleanContent, normalizedPermissions);
  const compatible =
    cleanName.length >= 2 &&
    cleanContent.length >= 10 &&
    cleanContent.length <= 24_000;

  let rejectionReason: string | undefined;
  if (!cleanName || cleanName.length < 2) {
    rejectionReason = 'Skill package must have a valid name (at least 2 characters).';
  } else if (cleanContent.length < 10) {
    rejectionReason = 'Skill package content is too short or empty.';
  } else if (cleanContent.length > 24_000) {
    rejectionReason = 'Skill package exceeds the 24,000-character safety budget.';
  } else if (securityReport.hasExecutableScriptAttempt) {
    rejectionReason = `Skill blocked by security policy: ${securityReport.blockedPatterns.join('; ')}`;
  }

  const manifest: SkillPackageManifest = {
    id:
      input.id ||
      catalogMatch?.id ||
      `skill-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
    name: cleanName || 'Unnamed Skill',
    version: (input.version || catalogMatch?.version || '1.0.0').slice(0, 32),
    author: (input.author || catalogMatch?.author || 'Community Contributor').slice(0, 80),
    category: input.category || catalogMatch?.category || 'productivity',
    description:
      (input.description || catalogMatch?.description || cleanContent.split('\n')[0] || '')
        .replace(/^#+\s*/, '')
        .slice(0, 240),
    sourceUrl: cleanSourceUrl,
    trustLevel,
    permissions: normalizedPermissions,
    content: cleanContent,
    integrityHash: computeSkillIntegrityHash(cleanContent),
    compatible,
    ...(rejectionReason ? { compatibilityNote: rejectionReason } : {}),
  };

  return {
    manifest,
    securityReport,
    canInstall: compatible && !securityReport.hasExecutableScriptAttempt,
    ...(rejectionReason ? { rejectionReason } : {}),
  };
}

/**
 * In-memory caller-scoped Skill Lifecycle Manager supporting install, enable, disable,
 * update, rollback, uninstall, and runtime permission boundary checks.
 */
export class SkillLifecycleRegistry {
  private readonly entries = new Map<string, SkillRegistryEntry>();

  constructor(preloadBuiltIns = true) {
    if (preloadBuiltIns) {
      for (const item of APPROVED_SKILL_CATALOG) {
        if (item.trustLevel === 'verified_builtin') {
          this.entries.set(item.id, {
            ...item,
            installed: true,
            enabled: false,
            installedAt: Date.now(),
            updatedAt: Date.now(),
            securityReport: inspectSkillSecurity(item.content, item.permissions),
          });
        }
      }
    }
  }

  listInstalled(): SkillRegistryEntry[] {
    return Array.from(this.entries.values());
  }

  getSkill(id: string): SkillRegistryEntry | undefined {
    return this.entries.get(id);
  }

  install(input: Parameters<typeof inspectSkillPackage>[0], enableImmediately = true): SkillRegistryEntry {
    const inspection = inspectSkillPackage(input);
    if (!inspection.canInstall) {
      throw new Error(inspection.rejectionReason || 'Skill package failed validation.');
    }
    const now = Date.now();
    const existing = this.entries.get(inspection.manifest.id);
    const entry: SkillRegistryEntry = {
      ...inspection.manifest,
      installed: true,
      enabled: enableImmediately,
      installedAt: existing?.installedAt ?? now,
      updatedAt: now,
      ...(existing
        ? {
            previousSnapshot: {
              version: existing.version,
              content: existing.content,
              integrityHash: existing.integrityHash,
              permissions: existing.permissions,
            },
          }
        : {}),
      securityReport: inspection.securityReport,
    };
    this.entries.set(entry.id, entry);
    return entry;
  }

  setEnabled(id: string, enabled: boolean): SkillRegistryEntry {
    const existing = this.entries.get(id);
    if (!existing) {
      throw new Error(`Skill "${id}" is not installed.`);
    }
    const updated: SkillRegistryEntry = {
      ...existing,
      enabled,
      updatedAt: Date.now(),
    };
    this.entries.set(id, updated);
    return updated;
  }

  update(
    id: string,
    patch: { version: string; content: string; permissions?: SkillPermission[] },
  ): SkillRegistryEntry {
    const existing = this.entries.get(id);
    if (!existing) {
      throw new Error(`Skill "${id}" is not installed.`);
    }
    const inspection = inspectSkillPackage({
      id: existing.id,
      name: existing.name,
      version: patch.version,
      author: existing.author,
      category: existing.category,
      description: existing.description,
      sourceUrl: existing.sourceUrl,
      permissions: patch.permissions ?? existing.permissions,
      content: patch.content,
    });
    if (!inspection.canInstall) {
      throw new Error(inspection.rejectionReason || 'Skill update failed security validation.');
    }
    const updated: SkillRegistryEntry = {
      ...existing,
      version: inspection.manifest.version,
      content: inspection.manifest.content,
      permissions: inspection.manifest.permissions,
      integrityHash: inspection.manifest.integrityHash,
      updatedAt: Date.now(),
      previousSnapshot: {
        version: existing.version,
        content: existing.content,
        integrityHash: existing.integrityHash,
        permissions: existing.permissions,
      },
      securityReport: inspection.securityReport,
    };
    this.entries.set(id, updated);
    return updated;
  }

  rollback(id: string): SkillRegistryEntry {
    const existing = this.entries.get(id);
    if (!existing) {
      throw new Error(`Skill "${id}" is not installed.`);
    }
    if (!existing.previousSnapshot) {
      throw new Error(`No previous version snapshot available to roll back skill "${id}".`);
    }
    const snap = existing.previousSnapshot;
    const restored: SkillRegistryEntry = {
      ...existing,
      version: snap.version,
      content: snap.content,
      integrityHash: snap.integrityHash,
      permissions: snap.permissions,
      updatedAt: Date.now(),
      previousSnapshot: undefined,
      securityReport: inspectSkillSecurity(snap.content, snap.permissions),
    };
    this.entries.set(id, restored);
    return restored;
  }

  uninstall(id: string): boolean {
    const existing = this.entries.get(id);
    if (!existing) return false;
    if (existing.trustLevel === 'verified_builtin') {
      // Built-in starter skills can be disabled rather than permanently deleted
      this.entries.set(id, { ...existing, enabled: false, updatedAt: Date.now() });
      return true;
    }
    return this.entries.delete(id);
  }

  validateIntegrity(id: string): { valid: boolean; reason?: string } {
    const existing = this.entries.get(id);
    if (!existing) return { valid: false, reason: 'Skill not found' };
    const actualHash = computeSkillIntegrityHash(existing.content);
    if (actualHash !== existing.integrityHash) {
      return {
        valid: false,
        reason: `Integrity hash mismatch (expected ${existing.integrityHash.slice(0, 12)}, got ${actualHash.slice(0, 12)})`,
      };
    }
    return { valid: true };
  }
}
