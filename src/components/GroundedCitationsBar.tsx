import React from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import type { GroundedCitation } from '../types/ultron';

interface GroundedCitationsBarProps {
  citations?: GroundedCitation[];
  compact?: boolean;
}

function isSafeCitationUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const GroundedCitationsBar: React.FC<GroundedCitationsBarProps> = React.memo(
  ({ citations, compact = false }) => {
    const safeCitations = React.useMemo(
      () =>
        (citations || []).filter(
          (c) => c && typeof c.uri === 'string' && isSafeCitationUrl(c.uri),
        ),
      [citations],
    );

    if (safeCitations.length === 0) return null;

    return (
      <div
        className={`min-w-0 max-w-full ${compact ? 'mt-3 pt-2.5' : 'mt-3.5 pt-3'} border-t`}
        style={{ borderColor: 'var(--border-subtle)' }}
        aria-label="Grounded web citations"
        data-testid="grounded-citations-bar"
      >
        <div className="flex items-center gap-1.5 mb-2">
          <Globe className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
          <span
            className="text-[11px] font-semibold tracking-tight"
            style={{ color: 'var(--text-secondary)' }}
          >
            Live Web Sources
          </span>
          <span
            className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            {safeCitations.length}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5 min-w-0">
          {safeCitations.map((citation, idx) => {
            const domain =
              citation.domain ||
              (() => {
                try {
                  return new URL(citation.uri).hostname.replace(/^www\./i, '');
                } catch {
                  return 'source';
                }
              })();

            return (
              <a
                key={`${citation.uri}-${idx}`}
                href={citation.uri}
                target="_blank"
                rel="noopener noreferrer"
                title={`${citation.title} (${domain})`}
                className="group inline-flex items-center gap-1.5 max-w-full sm:max-w-[260px] px-2.5 py-1.5 rounded-lg border text-xs transition-all hover:border-[var(--accent-border)] hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span
                  className="text-[10px] font-mono font-semibold w-4 h-4 rounded flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  {idx + 1}
                </span>
                <span className="min-w-0 truncate">
                  <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    {citation.title}
                  </span>
                  <span className="ml-1.5 text-[10.5px] font-mono" style={{ color: 'var(--text-muted)' }}>
                    {domain}
                  </span>
                </span>
                <ExternalLink
                  className="w-3 h-3 shrink-0 opacity-60 group-hover:opacity-100 transition-opacity"
                  style={{ color: 'var(--accent-primary)' }}
                />
              </a>
            );
          })}
        </div>
      </div>
    );
  },
);
GroundedCitationsBar.displayName = 'GroundedCitationsBar';
