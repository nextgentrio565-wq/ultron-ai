import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;

interface RateLimitRecord {
  updatedAt: number;
  requestTimestamps: number[];
}

export interface CallerIdentity {
  key: string;
  uid: string | null;
  isAuthenticated: boolean;
}

export interface RateCheckResult {
  ok: boolean;
  status: 200 | 429;
  error?: string;
  caller: CallerIdentity;
  rateLimitRemaining: number;
  rateLimitMax: number;
}

const rateStore = new Map<string, RateLimitRecord>();

let configuredFirebaseProjectId = '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    configuredFirebaseProjectId = typeof raw.projectId === 'string' ? raw.projectId : '';
  }
} catch {
  configuredFirebaseProjectId = '';
}

/**
 * Extracts caller identity from Firebase ID token (when provided) or scoped guest session header.
 * Validates JWT structure, expiration, and Firebase project audience/issuer on the server.
 */
export function resolveCallerIdentity(req: Request): CallerIdentity {
  const authHeader = req.header('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const parts = token.split('.');
    if (parts.length === 3) {
      try {
        const payloadJson = Buffer.from(
          parts[1].replace(/-/g, '+').replace(/_/g, '/'),
          'base64',
        ).toString('utf8');
        const payload = JSON.parse(payloadJson) as {
          sub?: string;
          user_id?: string;
          aud?: string;
          iss?: string;
          exp?: number;
        };

        const uid = (payload.user_id || payload.sub || '').trim();
        const nowSec = Math.floor(Date.now() / 1000);
        const notExpired = typeof payload.exp === 'number' && payload.exp > nowSec - 30;
        const audMatches =
          !configuredFirebaseProjectId ||
          payload.aud === configuredFirebaseProjectId ||
          (typeof payload.iss === 'string' && payload.iss.includes(configuredFirebaseProjectId));

        if (uid && /^[a-zA-Z0-9_-]{4,128}$/.test(uid) && notExpired && audMatches) {
          return {
            key: `uid:${uid}`,
            uid,
            isAuthenticated: true,
          };
        }
      } catch {
        // Fall back to session key if token is malformed
      }
    }
  }

  const rawSession = (req.header('x-ultron-session') || '').trim();
  const safeSession =
    rawSession && /^[a-zA-Z0-9_-]{6,80}$/.test(rawSession)
      ? rawSession
      : (req.ip || 'local').replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 64) || 'guest';

  return {
    key: `guest:${safeSession}`,
    uid: null,
    isAuthenticated: false,
  };
}

function getOrCreateRecord(key: string): RateLimitRecord {
  const existing = rateStore.get(key);
  if (existing) return existing;
  const fresh: RateLimitRecord = {
    updatedAt: Date.now(),
    requestTimestamps: [],
  };
  rateStore.set(key, fresh);
  return fresh;
}

function pruneWindow(record: RateLimitRecord, now: number): void {
  const cutoff = now - RATE_WINDOW_MS;
  record.requestTimestamps = record.requestTimestamps.filter((ts) => ts > cutoff);
}

/**
 * Validates sliding-window rate limits server-side before generation starts.
 */
export function authorizeGenerationRequest(req: Request): RateCheckResult {
  const caller = resolveCallerIdentity(req);
  const record = getOrCreateRecord(caller.key);
  const now = Date.now();
  pruneWindow(record, now);

  if (record.requestTimestamps.length >= RATE_MAX_REQUESTS) {
    return {
      ok: false,
      status: 429,
      error: 'Too many requests in the past minute. Please wait a few seconds before trying again.',
      caller,
      rateLimitRemaining: 0,
      rateLimitMax: RATE_MAX_REQUESTS,
    };
  }

  record.requestTimestamps.push(now);
  record.updatedAt = now;

  return {
    ok: true,
    status: 200,
    caller,
    rateLimitRemaining: Math.max(0, RATE_MAX_REQUESTS - record.requestTimestamps.length),
    rateLimitMax: RATE_MAX_REQUESTS,
  };
}
