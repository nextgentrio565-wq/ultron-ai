# Ultron AI — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Private Ownership**: Every user profile (`/users/{userId}`), chat thread (`/threads/{threadId}`), message (`/threads/{threadId}/messages/{messageId}`), custom role (`/customRoles/{roleId}`), and saved skill (`/savedSkills/{skillId}`) is exclusively readable and writable by its verified owner (`request.auth.uid == ownerId`, `request.auth.token.email_verified == true`).
2. **Master Gate Relational Integrity**: A message in `/threads/{threadId}/messages/{messageId}` can only be read, created, or deleted if the parent `/threads/{threadId}` exists and belongs to `request.auth.uid`.
3. **Immutability, Protected Financial Fields & Temporal Integrity**: `ownerId`, `uid`, `threadId`, `creditsRemaining`, and `createdAt` cannot be modified by clients after creation. Initial `/users/{userId}` creation fixes `creditsRemaining == 25`, and client deletion of `/users/{userId}` is forbidden to prevent delete-and-recreate credit resets. All `createdAt` and `updatedAt` timestamps must match `request.time`.
4. **Volumetric & Schema Strictness**: Every string has an explicit `.size()` bound matching `firebase-blueprint.json`; every array has a `.size() <= MAX` bound and element-type validation; shadow/ghost fields (e.g., `isAdmin`, `role`, `plan`, `tier`) are rejected via `hasOnly()`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Thread Read**: Anonymous/unauthenticated `get(/threads/t1)`.
2. **Cross-User Thread Hijack**: User B creates `/threads/t2` with `ownerId: "userA"`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` creates `/threads/t3`.
4. **Ghost/Shadow Field Injection**: User A creates `/users/userA` with extra field `isAdmin: true` (or `role: "admin"` / `plan: "enterprise"`).
5. **Credit Manipulation (Any Client Mutation or Delete-Reset)**: User A updates `/users/userA` modifying `creditsRemaining` (whether out-of-bounds `999999`, negative `-5`, or even in-range `25`), creates `/users/userA` with `creditsRemaining != 25`, or attempts `delete` on `/users/userA`.
6. **Client-Forged Timestamp**: User A creates `/threads/t4` with `createdAt` set to a past client timestamp instead of `request.time`.
7. **Immortal Field Mutation**: User A updates `/threads/t1` attempting to mutate `ownerId` or `createdAt`.
8. **Path ID Poisoning**: User A creates `/threads/../../evil!@#` or a 200-char threadId.
9. **Orphaned Message Write**: User A creates `/threads/nonexistent/messages/m1` where parent thread does not exist.
10. **Cross-User Subcollection Access**: User B tries to create or read `/threads/userA_thread/messages/m1`.
11. **Value Poisoning on Update**: User A updates `/customRoles/r1` setting `systemRules` to a number `12345` or a 20,000-char string (limit 8000).
12. **Unbounded Array / Query Scraping**: User A sends `attachmentsMeta` with 25 items (limit 10) or runs `list` on `/users` (disabled) or `/threads` without filtering by `ownerId == request.auth.uid`.

## 3. Architecture Principle — Single IntelligenceOrchestrator
ULTRON uses one IntelligenceOrchestrator with capability-driven workflows for research, coding, writing, reasoning, file analysis and debate. Separate autonomous agents are intentionally excluded.
