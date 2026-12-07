import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  Timestamp,
} from 'firebase/firestore';

const PROJECT_ID = 'demo-ultron-v1-rules';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

let testEnv: RulesTestEnvironment;

test.before(async () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

test.after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

test.beforeEach(async () => {
  await testEnv.clearFirestore();
});

function verifiedUserDb(uid: string) {
  return testEnv.authenticatedContext(uid, { email_verified: true }).firestore();
}

function unverifiedUserDb(uid: string) {
  return testEnv.authenticatedContext(uid, { email_verified: false }).firestore();
}

function unauthDb() {
  return testEnv.unauthenticatedContext().firestore();
}

test('Firestore Emulator Rules: Unauthenticated access is denied across all private collections', async () => {
  const db = unauthDb();
  const now = Timestamp.now();

  await assertFails(getDoc(doc(db, 'users', 'userA')));
  await assertFails(
    setDoc(doc(db, 'users', 'userA'), {
      uid: 'userA',
      creditsRemaining: 25,
      createdAt: now,
    }),
  );
  await assertFails(getDoc(doc(db, 'userSettings', 'userA')));
  await assertFails(getDoc(doc(db, 'threads', 'thread1')));
  await assertFails(getDoc(doc(db, 'threads', 'thread1', 'messages', 'msg1')));
  await assertFails(getDoc(doc(db, 'customRoles', 'role1')));
  await assertFails(getDoc(doc(db, 'savedSkills', 'skill1')));
});

test('Firestore Emulator Rules: Unverified email tokens cannot write user profiles or threads', async () => {
  const dbUnverified = unverifiedUserDb('userA');
  const now = Timestamp.now();

  await assertFails(
    setDoc(doc(dbUnverified, 'users', 'userA'), {
      uid: 'userA',
      email: 'userA@example.com',
      displayName: 'User A',
      creditsRemaining: 25,
      createdAt: now,
      updatedAt: now,
    }),
  );

  await assertFails(
    setDoc(doc(dbUnverified, 'threads', 'threadA'), {
      ownerId: 'userA',
      title: 'Thread A',
      createdAt: now,
      updatedAt: now,
    }),
  );
});

test('Firestore Emulator Rules: users/{userId} enforces creditsRemaining == 25 invariant, owner isolation, and forbids delete', async () => {
  const dbA = verifiedUserDb('userA');
  const dbB = verifiedUserDb('userB');
  const now = Timestamp.now();

  // Attempt to create profile with creditsRemaining != 25 (Dirty Dozen Attack #1 & #11)
  await assertFails(
    setDoc(doc(dbA, 'users', 'userA'), {
      uid: 'userA',
      email: 'userA@example.com',
      displayName: 'User A',
      creditsRemaining: 999999,
      createdAt: now,
      updatedAt: now,
    }),
  );

  // Attempt to inject undeclared admin field (Dirty Dozen Attack #5)
  await assertFails(
    setDoc(doc(dbA, 'users', 'userA'), {
      uid: 'userA',
      email: 'userA@example.com',
      displayName: 'User A',
      creditsRemaining: 25,
      isAdmin: true,
      createdAt: now,
      updatedAt: now,
    }),
  );

  // Valid create with creditsRemaining == 25 succeeds
  await assertSucceeds(
    setDoc(doc(dbA, 'users', 'userA'), {
      uid: 'userA',
      email: 'userA@example.com',
      displayName: 'User A',
      photoURL: 'https://example.com/a.png',
      creditsRemaining: 25,
      createdAt: now,
      updatedAt: now,
    }),
  );

  // Cross-user read & write denied (Dirty Dozen Attack #2)
  await assertFails(getDoc(doc(dbB, 'users', 'userA')));
  await assertFails(
    updateDoc(doc(dbB, 'users', 'userA'), {
      displayName: 'Hacked by B',
    }),
  );

  // Owner cannot mutate creditsRemaining on update (Dirty Dozen Attack #1)
  await assertFails(
    updateDoc(doc(dbA, 'users', 'userA'), {
      creditsRemaining: 100,
    }),
  );

  // Owner can update displayName/photoURL while preserving creditsRemaining
  await assertSucceeds(
    updateDoc(doc(dbA, 'users', 'userA'), {
      displayName: 'User A Updated',
      updatedAt: Timestamp.now(),
    }),
  );

  // Delete is explicitly forbidden (Dirty Dozen Attack #8)
  await assertFails(deleteDoc(doc(dbA, 'users', 'userA')));
});

test('Firestore Emulator Rules: userSettings/{userId} enforces owner-only access, size limits, and forbids delete', async () => {
  const dbA = verifiedUserDb('userA');
  const dbB = verifiedUserDb('userB');
  const now = Timestamp.now();

  await assertSucceeds(
    setDoc(doc(dbA, 'userSettings', 'userA'), {
      ownerId: 'userA',
      defaultMode: 'Smart Response',
      theme: 'dark',
      memoryEnabled: true,
      customInstructions: 'Be concise and clear.',
      updatedAt: now,
    }),
  );

  // Cross-user read/write denied
  await assertFails(getDoc(doc(dbB, 'userSettings', 'userA')));
  await assertFails(
    updateDoc(doc(dbB, 'userSettings', 'userA'), {
      customInstructions: 'Compromised',
    }),
  );

  // Payload explosion (> 4000 chars) denied (Dirty Dozen Attack #3)
  await assertFails(
    updateDoc(doc(dbA, 'userSettings', 'userA'), {
      customInstructions: 'X'.repeat(4001),
    }),
  );

  // Delete denied
  await assertFails(deleteDoc(doc(dbA, 'userSettings', 'userA')));
});

test('Firestore Emulator Rules: threads and messages enforce parent ownership, immutability, and prevent orphaned messages', async () => {
  const dbA = verifiedUserDb('userA');
  const dbB = verifiedUserDb('userB');
  const now = Timestamp.now();

  // Orphaned message creation before parent thread exists must fail (Dirty Dozen Attack #7)
  await assertFails(
    setDoc(doc(dbA, 'threads', 'nonExistentThread', 'messages', 'msg1'), {
      ownerId: 'userA',
      threadId: 'nonExistentThread',
      role: 'user',
      content: 'Hello',
      createdAt: now,
    }),
  );

  // Create valid thread owned by userA
  await assertSucceeds(
    setDoc(doc(dbA, 'threads', 'threadA'), {
      ownerId: 'userA',
      title: 'Architecture Review',
      mode: 'Smart Response',
      pinned: false,
      createdAt: now,
      updatedAt: now,
    }),
  );

  // Cross-user thread read & ownership hijacking denied (Dirty Dozen Attack #6)
  await assertFails(getDoc(doc(dbB, 'threads', 'threadA')));
  await assertFails(
    updateDoc(doc(dbA, 'threads', 'threadA'), {
      ownerId: 'userB',
    }),
  );

  // Valid message creation under userA's thread succeeds
  await assertSucceeds(
    setDoc(doc(dbA, 'threads', 'threadA', 'messages', 'msg1'), {
      ownerId: 'userA',
      threadId: 'threadA',
      role: 'user',
      content: 'Analyze the system architecture.',
      createdAt: now,
    }),
  );

  // Invalid role enum denied (Dirty Dozen Attack #12)
  await assertFails(
    setDoc(doc(dbA, 'threads', 'threadA', 'messages', 'msgInvalidRole'), {
      ownerId: 'userA',
      threadId: 'threadA',
      role: 'system_root',
      content: 'Escalate privileges',
      createdAt: now,
    }),
  );

  // Cross-user message creation into userA's thread denied
  await assertFails(
    setDoc(doc(dbB, 'threads', 'threadA', 'messages', 'msgByB'), {
      ownerId: 'userB',
      threadId: 'threadA',
      role: 'user',
      content: 'Injected by userB',
      createdAt: now,
    }),
  );

  // Message update (audit history rewriting) is denied (Dirty Dozen Attack #9)
  await assertFails(
    updateDoc(doc(dbA, 'threads', 'threadA', 'messages', 'msg1'), {
      content: 'Rewritten history',
    }),
  );

  // Owner can delete message and thread
  await assertSucceeds(deleteDoc(doc(dbA, 'threads', 'threadA', 'messages', 'msg1')));
  await assertSucceeds(deleteDoc(doc(dbA, 'threads', 'threadA')));
});

test('Firestore Emulator Rules: customRoles and savedSkills enforce owner CRUD and field bounds', async () => {
  const dbA = verifiedUserDb('userA');
  const dbB = verifiedUserDb('userB');
  const now = Timestamp.now();

  await assertSucceeds(
    setDoc(doc(dbA, 'customRoles', 'roleA'), {
      ownerId: 'userA',
      name: 'Security Auditor',
      systemPrompt: 'Focus on threat modeling and least privilege.',
      createdAt: now,
      updatedAt: now,
    }),
  );

  await assertFails(getDoc(doc(dbB, 'customRoles', 'roleA')));
  await assertFails(
    updateDoc(doc(dbA, 'customRoles', 'roleA'), {
      systemPrompt: 'P'.repeat(8001),
    }),
  );

  await assertSucceeds(
    setDoc(doc(dbA, 'savedSkills', 'skillA'), {
      ownerId: 'userA',
      name: 'API Contract Reviewer',
      description: 'Checks OpenAPI schemas and boundary assertions.',
      content: '# Skill Instructions\nReview input schemas carefully.',
      enabled: true,
      version: '1.0.0',
      createdAt: now,
      updatedAt: now,
    }),
  );

  await assertFails(getDoc(doc(dbB, 'savedSkills', 'skillA')));
  await assertFails(
    updateDoc(doc(dbB, 'savedSkills', 'skillA'), {
      enabled: false,
    }),
  );

  await assertSucceeds(
    updateDoc(doc(dbA, 'savedSkills', 'skillA'), {
      enabled: false,
      updatedAt: Timestamp.now(),
    }),
  );
  await assertSucceeds(deleteDoc(doc(dbA, 'savedSkills', 'skillA')));
});

test('Firestore Emulator Rules: publicShares enforces active/expiry gates for public read and owner-only write', async () => {
  const dbA = verifiedUserDb('userA');
  const dbB = verifiedUserDb('userB');
  const dbAnon = unauthDb();
  const now = Timestamp.now();
  const futureExpiry = Timestamp.fromMillis(Date.now() + 3600_000);
  const pastExpiry = Timestamp.fromMillis(Date.now() - 3600_000);

  // Active, non-expired share created by userA
  await assertSucceeds(
    setDoc(doc(dbA, 'publicShares', 'activeShare'), {
      ownerId: 'userA',
      threadId: 'threadA',
      title: 'Shared Debate',
      snapshotJson: '{"messages":[]}',
      isActive: true,
      expiresAt: futureExpiry,
      createdAt: now,
    }),
  );

  // Public unauthenticated reader can read active, non-expired share
  await assertSucceeds(getDoc(doc(dbAnon, 'publicShares', 'activeShare')));

  // Non-owner cannot overwrite or deactivate userA's share
  await assertFails(
    updateDoc(doc(dbB, 'publicShares', 'activeShare'), {
      isActive: false,
    }),
  );

  // Inactive share seeded via admin bypass so we can test read denial
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, 'publicShares', 'revokedShare'), {
      ownerId: 'userA',
      threadId: 'threadA',
      title: 'Revoked Share',
      snapshotJson: '{}',
      isActive: false,
      expiresAt: futureExpiry,
      createdAt: now,
    });
    await setDoc(doc(adminDb, 'publicShares', 'expiredShare'), {
      ownerId: 'userA',
      threadId: 'threadA',
      title: 'Expired Share',
      snapshotJson: '{}',
      isActive: true,
      expiresAt: pastExpiry,
      createdAt: now,
    });
  });

  // Unauthenticated or non-owner cannot read revoked or expired share (Dirty Dozen Attack #10)
  await assertFails(getDoc(doc(dbAnon, 'publicShares', 'revokedShare')));
  await assertFails(getDoc(doc(dbB, 'publicShares', 'revokedShare')));
  await assertFails(getDoc(doc(dbAnon, 'publicShares', 'expiredShare')));
  await assertFails(getDoc(doc(dbB, 'publicShares', 'expiredShare')));

  // Owner can still read their own revoked share and delete it
  await assertSucceeds(getDoc(doc(dbA, 'publicShares', 'revokedShare')));
  await assertSucceeds(deleteDoc(doc(dbA, 'publicShares', 'revokedShare')));
});

test('Firestore Emulator Rules: Studio collections enforce owner isolation, review/vote validation, and paperTradingAccounts liveTradingAllowed == false', async () => {
  const dbA = verifiedUserDb('userA');
  const dbB = verifiedUserDb('userB');
  const now = Timestamp.now();

  // aiToolVotes: owner read/write, valid tier S/A/B/C/D
  await assertSucceeds(
    setDoc(doc(dbA, 'aiToolVotes', 'vote1'), {
      ownerId: 'userA',
      toolId: 'ollama',
      tier: 'S',
      createdAt: now,
      updatedAt: now,
    }),
  );
  await assertFails(getDoc(doc(dbB, 'aiToolVotes', 'vote1')));
  await assertFails(
    updateDoc(doc(dbB, 'aiToolVotes', 'vote1'), {
      tier: 'D',
      updatedAt: now,
    }),
  );
  await assertFails(
    setDoc(doc(dbA, 'aiToolVotes', 'voteInvalid'), {
      ownerId: 'userA',
      toolId: 'ollama',
      tier: 'Z',
      createdAt: now,
      updatedAt: now,
    }),
  );

  // creativeProjects: owner-only read/write
  await assertSucceeds(
    setDoc(doc(dbA, 'creativeProjects', 'proj1'), {
      ownerId: 'userA',
      title: 'SaaS Landing Page',
      studioKind: 'development',
      payloadJson: '{"html":"<h1>Hello</h1>"}',
      createdAt: now,
      updatedAt: now,
    }),
  );
  await assertFails(getDoc(doc(dbB, 'creativeProjects', 'proj1')));

  // paperTradingAccounts: liveTradingAllowed == false is mandatory
  await assertFails(
    setDoc(doc(dbA, 'paperTradingAccounts', 'userA'), {
      ownerId: 'userA',
      cashBalanceUsd: 100000,
      liveTradingAllowed: true,
      payloadJson: '{"positions":{}}',
      createdAt: now,
      updatedAt: now,
    }),
  );
  await assertSucceeds(
    setDoc(doc(dbA, 'paperTradingAccounts', 'userA'), {
      ownerId: 'userA',
      cashBalanceUsd: 100000,
      liveTradingAllowed: false,
      payloadJson: '{"positions":{}}',
      createdAt: now,
      updatedAt: now,
    }),
  );
  await assertFails(getDoc(doc(dbB, 'paperTradingAccounts', 'userA')));
});

test('Firestore Emulator Rules: Default-deny rejects access to undeclared collections', async () => {
  const dbA = verifiedUserDb('userA');
  await assertFails(getDoc(doc(dbA, 'unknownCollection', 'doc1')));
  await assertFails(
    setDoc(doc(dbA, 'unknownCollection', 'doc1'), {
      ownerId: 'userA',
    }),
  );
});

