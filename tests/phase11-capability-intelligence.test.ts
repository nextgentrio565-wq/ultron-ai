import test from 'node:test';
import assert from 'node:assert';
import {
  generateTaskPlan,
  getTaskPlan,
  issueApprovalTicket,
  verifyAndConsumeApprovalTicket,
  requestFreshApproval,
  setStepUnknownOutcome,
  reconcileUnknownOutcome,
  resetTaskStoreForTesting,
} from '../server/providers/taskStore.ts';

test('Phase 11: Capability Intelligence & Adaptive Task Execution', async (t) => {
  await t.test('classifies risk and generates a task plan correctly', () => {
    resetTaskStoreForTesting();
    const plan = generateTaskPlan('thread_123', 'Migrate database schema', [
      { title: 'Read existing schema', description: 'Analyze current tables' },
      { title: 'Drop old tables', description: 'Drop legacy tables and overwrite data', actionType: 'delete' },
    ]);

    assert.ok(plan.taskId);
    assert.strictEqual(plan.steps.length, 2);
    assert.strictEqual(plan.steps[0]?.risk, 'safe');
    assert.strictEqual(plan.steps[1]?.risk, 'consequential');
  });

  await t.test('enforces server-authoritative approval enforcement and prevents bypass', () => {
    resetTaskStoreForTesting();
    const plan = generateTaskPlan('thread_123', 'Publish report', [
      { title: 'Publish report to external endpoint', description: 'Send data externally', actionType: 'publish' },
    ]);
    const stepId = plan.steps[0]!.id;

    // Attempting execution without approval ticket should fail verification
    const isValidWithoutToken = verifyAndConsumeApprovalTicket(plan.taskId, stepId, 'action', {}, '');
    assert.strictEqual(isValidWithoutToken, false);

    // Issue valid approval ticket
    const ticket = issueApprovalTicket(plan.taskId, stepId, 'action', { target: 'prod' });
    assert.ok(ticket.approvalToken);

    // Valid consumption
    const isValidWithToken = verifyAndConsumeApprovalTicket(
      plan.taskId,
      stepId,
      'action',
      { target: 'prod' },
      ticket.approvalToken,
    );
    assert.strictEqual(isValidWithToken, true);

    // Replay attempt must fail (ticket consumed)
    const isReplayed = verifyAndConsumeApprovalTicket(
      plan.taskId,
      stepId,
      'action',
      { target: 'prod' },
      ticket.approvalToken,
    );
    assert.strictEqual(isReplayed, false);
  });

  await t.test('rejects stale or mismatched approvals when parameters change', () => {
    resetTaskStoreForTesting();
    const plan = generateTaskPlan('thread_123', 'Update settings', [
      { title: 'Save config', description: 'Write config file', actionType: 'write' },
    ]);
    const stepId = plan.steps[0]!.id;

    const ticket = issueApprovalTicket(plan.taskId, stepId, 'action', { version: 1 });

    // Mismatched parameters should fail verification
    const isValidMismatched = verifyAndConsumeApprovalTicket(
      plan.taskId,
      stepId,
      'action',
      { version: 2 },
      ticket.approvalToken,
    );
    assert.strictEqual(isValidMismatched, false);
  });

  await t.test('enforces cross-thread access control isolation', () => {
    resetTaskStoreForTesting();
    const plan = generateTaskPlan('thread_A', 'Private task', [
      { title: 'Read files', description: 'Read local files' },
    ]);

    const retrievedByOwner = getTaskPlan(plan.taskId, 'thread_A');
    assert.notStrictEqual(retrievedByOwner, null);

    const retrievedByOther = getTaskPlan(plan.taskId, 'thread_B');
    assert.strictEqual(retrievedByOther, null);
  });

  await t.test('handles unknown_outcome and reconciliation correctly', () => {
    resetTaskStoreForTesting();
    const plan = generateTaskPlan('thread_123', 'External sync', [
      { title: 'Sync records', description: 'Sync records to remote server', actionType: 'send' },
    ]);
    const stepId = plan.steps[0]!.id;

    const pausedPlan = setStepUnknownOutcome(plan.taskId, stepId, 'Network dropped during dispatch');
    assert.strictEqual(pausedPlan?.steps[0]?.status, 'unknown_outcome');
    assert.strictEqual(pausedPlan?.status, 'paused');

    // Reconcile as successful
    const reconciledPlan = reconcileUnknownOutcome(plan.taskId, stepId, 'success', 'Verified via status check');
    assert.strictEqual(reconciledPlan?.steps[0]?.status, 'completed');
    assert.strictEqual(reconciledPlan?.status, 'running');
  });

  await t.test('allows requesting fresh approval and invalidates previous plan version', () => {
    resetTaskStoreForTesting();
    const plan = generateTaskPlan('thread_123', 'Deploy release', [
      { title: 'Push build', description: 'Deploy build', actionType: 'publish' },
    ]);
    const stepId = plan.steps[0]!.id;

    const oldTicket = issueApprovalTicket(plan.taskId, stepId, 'action', {});
    const freshTicket = requestFreshApproval(plan.taskId, stepId, 'action', {});

    // Old ticket should be invalidated due to plan version bump
    const isOldValid = verifyAndConsumeApprovalTicket(plan.taskId, stepId, 'action', {}, oldTicket.approvalToken);
    assert.strictEqual(isOldValid, false);

    // Fresh ticket should be valid
    const isFreshValid = verifyAndConsumeApprovalTicket(plan.taskId, stepId, 'action', {}, freshTicket.approvalToken);
    assert.strictEqual(isFreshValid, true);
  });
});
