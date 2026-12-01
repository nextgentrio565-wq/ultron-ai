import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;
const RATE_CLEANUP_INTERVAL_MS = 5 * 60_000;

interface RateLimitRecord {
  updatedAt: number;
  requestTimestamps: number[];
}

export interface CallerIdentity {
  key: string;
  uid: string | null;
  isAuthenticated: boolean;
  authFailed?: boolean;
  authError?: string;
}

export interface RateCheckResult {
  ok: boolean;
  status: 200 | 401 | 429;
  error?: string;
  caller: CallerIdentity;
  rateLimitRemaining: number;
  rateLimitMax: number;
}

export type FirebaseIdTokenVerifier = (
  token: string,
  checkRevoked: boolean,
) => Promise<DecodedIdToken>;

const rateStore = new Map<string, RateLimitRecord>();

// Periodically evict stale rate-limit buckets without changing rate-limit rules
const rateStoreCleanupTimer = setInterval(() => {
  const cutoff = Date.now() - RATE_WINDOW_MS;
  for (const [key, record] of rateStore.entries()) {
    record.requestTimestamps = record.requestTimestamps.filter((ts) => ts > cutoff);
    if (record.requestTimestamps.length === 0 && record.updatedAt < cutoff) {
      rateStore.delete(key);
    }
  }
}, RATE_CLEANUP_INTERVAL_MS);
rateStoreCleanupTimer.unref?.();

function loadConfiguredFirebaseProjectId(): string {
  const envProjectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    ''
  ).trim();
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      const fileProjectId = typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
      if (fileProjectId && fileProjectId !== 'remixed-project-id') {
        return fileProjectId;
      }
    }
  } catch {
    // Fall back to environment project ID if config cannot be read
  }
  if (envProjectId && envProjectId !== 'remixed-project-id') {
    return envProjectId;
  }
  return '';
}

const configuredFirebaseProjectId = loadConfiguredFirebaseProjectId();

let cachedAdminApp: App | null = null;

function getFirebaseAdminApp(): App | null {
  if (!configuredFirebaseProjectId) return null;
  if (cachedAdminApp) return cachedAdminApp;
  try {
    cachedAdminApp = getApps().length
      ? getApp()
      : initializeApp({ projectId: configuredFirebaseProjectId });
    return cachedAdminApp;
  } catch {
    return null;
  }
}

export function getConfiguredFirebaseProjectId(): string {
  return configuredFirebaseProjectId;
}

/**
 * Verifies a Firebase ID token using the official Firebase Admin SDK (`verifyIdToken`).
 * Checks RS256 cryptographic signature against Google's official Firebase public keys,
 * expiration (`exp`), issued-at (`iat`), issuer (`iss`), audience (`aud`), and `sub`/`uid`.
 *
 * Note on revocation checks: `verifyIdToken(token, true)` requires IAM (`roles/firebaseauth.viewer`),
 * which is only available on user-owned GCP projects and not Starter Tier projects. Enable it via
 * `FIREBASE_CHECK_REVOKED=true` when running with IAM access; otherwise verify cryptographically
 * without IAM (works on all Firebase projects).
 */
export async function verifyFirebaseIdToken(
  token: string,
  options?: {
    checkRevoked?: boolean;
    expectedProjectId?: string;
    verifier?: FirebaseIdTokenVerifier;
  },
): Promise<{ uid: string; decoded: DecodedIdToken }> {
  const trimmed = typeof token === 'string' ? token.trim() : '';
  if (!trimmed || trimmed.split('.').length !== 3 || trimmed.length > 16_384) {
    throw new Error('Malformed Firebase ID token.');
  }

  const expectedProjectId = (options?.expectedProjectId ?? configuredFirebaseProjectId).trim();
  if (!expectedProjectId || expectedProjectId === 'remixed-project-id') {
    throw new Error('Firebase project ID is not configured for server-side token verification.');
  }

  const checkRevoked =
    typeof options?.checkRevoked === 'boolean'
      ? options.checkRevoked
      : process.env.FIREBASE_CHECK_REVOKED === 'true';

  let decoded: DecodedIdToken;
  if (options?.verifier) {
    decoded = await options.verifier(trimmed, checkRevoked);
  } else {
    const app = getFirebaseAdminApp();
    if (!app) {
      throw new Error('Firebase Admin SDK is not initialized.');
    }
    decoded = await getAuth(app).verifyIdToken(trimmed, checkRevoked);
  }

  // Defense-in-depth strict claims verification beyond SDK defaults
  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;

  if (decoded.aud !== expectedProjectId) {
    throw new Error('Token audience does not match this Firebase project.');
  }
  if (decoded.iss !== expectedIssuer) {
    throw new Error('Token issuer does not match this Firebase project.');
  }
  if (typeof decoded.exp !== 'number' || decoded.exp <= nowSec) {
    throw new Error('Firebase ID token has expired.');
  }
  if (typeof decoded.iat !== 'number' || decoded.iat > nowSec + 300) {
    throw new Error('Firebase ID token issued-at claim is invalid.');
  }

  const uid = (decoded.uid || decoded.sub || '').trim();
  if (!uid || !/^[a-zA-Z0-9_-]{4,128}$/.test(uid)) {
    throw new Error('Verified token did not contain a valid Firebase UID.');
  }

  return { uid, decoded };
}

/**
 * Resolves caller identity using genuine Firebase ID-token verification when an
 * `Authorization` header is presented, or a scoped guest session key when unauthenticated.
 *
 * Fails closed (`authFailed: true`) whenever an `Authorization` header is present but
 * malformed, expired, wrong-project, revoked, or fails cryptographic signature verification.
 * Never trusts client-supplied UID values.
 */
export async function resolveCallerIdentity(
  req: Request,
  options?: {
    checkRevoked?: boolean;
    expectedProjectId?: string;
    verifier?: FirebaseIdTokenVerifier;
  },
): Promise<CallerIdentity> {
  const authHeader = (req.header('authorization') || '').trim();
  if (authHeader) {
    if (!/^Bearer\s+\S+$/i.test(authHeader)) {
      return {
        key: 'auth:invalid',
        uid: null,
        isAuthenticated: false,
        authFailed: true,
        authError: 'Malformed Authorization header. Expected Bearer Firebase ID token.',
      };
    }

    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    try {
      const { uid } = await verifyFirebaseIdToken(token, options);
      return {
        key: `uid:${uid}`,
        uid,
        isAuthenticated: true,
        authFailed: false,
      };
    } catch {
      // Fail closed — never downgrade an invalid/expired/forged Bearer token to a guest session
      return {
        key: 'auth:invalid',
        uid: null,
        isAuthenticated: false,
        authFailed: true,
        authError: 'Invalid or expired authentication token. Please sign in again.',
      };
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
    authFailed: false,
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
 * Verifies caller identity (failing closed on invalid Bearer tokens) and validates
 * sliding-window rate limits server-side before generation starts.
 */
export async function authorizeGenerationRequest(
  req: Request,
  options?: {
    checkRevoked?: boolean;
    expectedProjectId?: string;
    verifier?: FirebaseIdTokenVerifier;
  },
): Promise<RateCheckResult> {
  const caller = await resolveCallerIdentity(req, options);
  if (caller.authFailed) {
    return {
      ok: false,
      status: 401,
      error: caller.authError || 'Invalid or expired authentication token.',
      caller,
      rateLimitRemaining: 0,
      rateLimitMax: RATE_MAX_REQUESTS,
    };
  }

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
