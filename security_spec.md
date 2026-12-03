# Ultron AI — Security Specification

## 1. Firestore Security Rules & Data Invariants (`firestore.rules`)

1. **Strict Private Ownership**: Every user profile (`/users/{userId}`), personal settings document (`/userSettings/{userId}`), chat thread (`/threads/{threadId}`), message (`/threads/{threadId}/messages/{messageId}`), custom role (`/customRoles/{roleId}`), and saved skill (`/savedSkills/{skillId}`) is exclusively readable and writable by its verified owner (`request.auth.uid == ownerId`, `request.auth.token.email_verified == true`).
2. **Master Gate Relational Integrity**: A message in `/threads/{threadId}/messages/{messageId}` can only be read, created, or deleted if the parent `/threads/{threadId}` exists and belongs to `request.auth.uid`.
3. **User Settings (`/userSettings/{userId}`)**: Strictly owner-scoped (`uid == userId == request.auth.uid`). `uid` and `createdAt` are immutable on update; `updatedAt == request.time`; all fields are bounded and schema-checked via `hasOnly()`. Clients perform atomic updates (`updateDoc` with `not-found` fallback to `setDoc(..., { merge: true })`) rather than read-then-write races.
4. **Public Share Snapshots (`/publicShares/{shareId}`)**:
   - Unauthenticated `get` is permitted **only** when `isActive == true` and (`expiresAt == null || expiresAt > request.time`).
   - Collection-wide `list` is restricted to the share's verified owner (`resource.data.ownerId == request.auth.uid`), preventing scraping of other users' share links.
   - `create`, `update`, and `delete` require `ownerId == request.auth.uid`, valid bounded payloads, and immutable `ownerId`/`createdAt`.
5. **Immutability, Protected Fields & Temporal Integrity**: `ownerId`, `uid`, `threadId`, `creditsRemaining`, and `createdAt` cannot be modified by clients after creation. Initial `/users/{userId}` creation fixes `creditsRemaining == 25` for rule compatibility, and client deletion of `/users/{userId}` is forbidden. All `createdAt` and `updatedAt` timestamps must match `request.time`.
6. **Volumetric & Schema Strictness**: Every string has an explicit `.size()` bound matching `firebase-blueprint.json`; every array has a `.size() <= MAX` bound and element-type validation; shadow/ghost fields (e.g., `isAdmin`, `role`, `plan`, `tier`) are rejected via `hasOnly()`.

## 2. Backend API & Transport Hardening

1. **Authentication & Revoked Token Verification (`server/ledger.ts`)**:
   - Firebase Admin `verifyIdToken(token, true)` checks token revocation by default (`FIREBASE_CHECK_REVOKED !== 'false'`), with graceful fallback only when Starter-tier IAM returns `auth/insufficient-permission`.
   - `resolveCallerIdentity` fails closed when `Authorization` is absent unless a route explicitly passes `{ allowGuest: true }`.
2. **Rate-Limiting & Capacity DoS Protection (`server/ledger.ts`)**:
   - Fixed-window per-caller rate limiting sweeps expired buckets before checking capacity (`MAX_BUCKETS_PER_ENDPOINT`).
   - When saturated, oldest guest IP buckets are LRU-evicted for authenticated `uid:` callers so guest traffic floods cannot lock out signed-in accounts, while guest callers cannot evade quotas by evicting active guest buckets.
3. **Tenant-Isolated Async Media Store (`server/mediaStore.ts`, `server.ts`)**:
   - All filesystem writes/reads/prunes use non-blocking `fs.promises`, temp-file + atomic `rename`, restrictive permissions (`0o700` cache directory, `0o600` asset files), and a single-flight async prune mutex to prevent TOCTOU races.
   - Each asset persists a `.meta.json` sidecar containing `{ ownerKey, mimeType, createdAt }`.
   - `GET /api/media/assets/:assetId` verifies `resolved.ownerKey === gate.caller.key` (returning `403` on mismatch), sets `Cache-Control: private, max-age=86400, immutable` and `Vary: Authorization`, supports RFC 7233 suffix `Range` headers with `416 Range Not Satisfiable` (`Content-Range: bytes */<size>`), and destroys read streams on `res.on('close')` to prevent FD leaks.
4. **Concurrency Guards (`server.ts`)**:
   - `/api/evolve-memory` enforces a per-caller concurrency lock so overlapping memory evolution requests cannot race.
5. **SSRF & Redirect Hardening (`server/urlSafety.ts`)**:
   - Resolves DNS once and pins the validated IP address; blocks IPv4/IPv6 private, loopback, link-local, NAT64, Teredo, 6to4, and ULA ranges; blocks HTTPS-to-HTTP downgrades.
   - Enforces a strict text `Content-Type` allowlist (`text/*`, `application/json`, `application/xml`, `application/xhtml+xml`, `application/ld+json`, `application/javascript`) and immediately drains/destroys `3xx` redirect response streams.

## 3. Phase 11.1 Adaptive Task Execution Security (`/api/tasks/*`, `server/providers/taskStore.ts`)

1. **Strict Caller Isolation**: Every task plan, checkpoint, approval ticket, modification, pause/resume/cancel, and reconciliation request under `/api/tasks/*` validates ownership against the verified `callerKey`. Cross-caller access returns `403`/`404`.
2. **Conservative Risk Classification**: Only explicitly safe read-only analysis actions execute automatically; unknown or external/mutating actions default to `consequential`.
3. **Server-Authoritative Approvals**: Consequential steps require genuine, single-use, payload-bound, plan-version-bound approval tokens (`appr_*`) minted and verified server-side. Modifying a step bumps `planVersion` and invalidates stale tokens.
4. **Truthful Unknown-Outcome Reconciliation**: Interrupted consequential steps transition to `unknown_outcome` and never falsely claim success; marking `success` requires a verified server execution receipt in the ledger.
5. **Single `IntelligenceOrchestrator` Architecture**: ULTRON uses one unified `IntelligenceOrchestrator` with capability-driven workflows (research, coding, writing, reasoning, file analysis, 4-AI debate, adaptive task plans). Separate autonomous agents are intentionally excluded.

## 4. Frontend & Client Persistence Security

1. **Markdown, Math & Sandbox Hardening (`src/components/MarkdownRenderer.tsx`)**:
   - `isSafeHref` strips ASCII control characters and allows only `#`, single-slash relative `/`, and parsed `https:`, `http:`, or `mailto:` URLs.
   - Custom `SafeMarkdownImage` validates `src`, sets `referrerPolicy="no-referrer"`, `loading="lazy"`, `decoding="async"`, and falls back cleanly on broken images.
   - KaTeX renders with bounded `{ maxExpand: 200, maxSize: 20, throwOnError: false }`.
   - Live HTML preview iframes run in `sandbox="allow-scripts"` (never `allow-same-origin`) and escape closing script tags with `.replace(/<\/script/gi, '<\\/script')`.
2. **Auth, PII Hygiene & IndexedDB Persistence (`src/lib/firebase.ts`, `src/lib/storage.ts`)**:
   - Firestore error handlers strip all PII (`email`, `userId`, `tenantId`, `providerData`), log sanitized `{ code, operation, collection }` in `DEV` only, and never throw inside `onSnapshot` error callbacks.
   - Google Drive OAuth tokens carry a 55-minute TTL and are cleared on sign-out or any authenticated UID change.
   - Guest workspaces persist in IndexedDB (`ultron_ai_workspace_db`) with automatic one-time migration from `localStorage`, automatic pruning of oldest large media payloads on `QuotaExceededError`, and a non-blocking storage warning banner.
3. **3-Layer Ultron Identity Lock (`server/identityKernel.ts`, `src/lib/textSanitizer.ts`)**:
   - System prompt identity kernel, streaming chunk-boundary sanitizer, and post-processing prose sanitizer prevent first-person underlying model/vendor leaks while preserving third-person AI discussions and code blocks.

## 5. The "Dirty Dozen" Adversarial Payloads (Verified via `firestore.rules.test.ts`)

1. Unauthenticated thread read (`PERMISSION_DENIED`)
2. Cross-user thread hijack (`PERMISSION_DENIED`)
3. Unverified email write (`PERMISSION_DENIED`)
4. Ghost/shadow field injection (`isAdmin`, `role`, `plan`, `tier`) (`PERMISSION_DENIED`)
5. Client credit manipulation or `/users/{uid}` deletion (`PERMISSION_DENIED`)
6. Client-forged timestamps (`createdAt` != `request.time`) (`PERMISSION_DENIED`)
7. Immortal field mutation (`ownerId`, `createdAt`) (`PERMISSION_DENIED`)
8. Path ID poisoning (`../../evil!@#` or over-length IDs) (`PERMISSION_DENIED`)
9. Orphaned message write (`PERMISSION_DENIED`)
10. Cross-user subcollection access (`PERMISSION_DENIED`)
11. Value/size poisoning on update (`PERMISSION_DENIED`)
12. Unbounded array or cross-owner `list` query scraping (`PERMISSION_DENIED`)
