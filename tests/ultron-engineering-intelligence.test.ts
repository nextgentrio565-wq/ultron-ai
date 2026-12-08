import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';

import { createApiApp } from '../server.ts';
import {
  analyzeAuthorizedTechnicalMaterial,
  approveOrRejectContinuousImprovement,
  CAPABILITY_OPERATIONAL_STATUSES,
  CONTINUOUS_IMPROVEMENT_STAGES,
  createIsolatedEngineeringWorkspaceFromAnalysis,
  enforceEngineeringSecurityBoundaries,
  generateProductIntelligenceComparison,
  getCapabilityHonestyMatrix,
  PERMITTED_SAMPLE_REPOSITORIES,
  resetEngineeringIntelligenceForTesting,
  reviewIsolatedWorkspacePatch,
  rollbackContinuousImprovementProposal,
  runContinuousImprovementAudit,
  runDynamicCapabilitySelection,
  runEndToEndSampleRepositoryDemonstration,
} from '../server/engineeringIntelligence.ts';
import { resetRateLimitStoresForTesting } from '../server/ledger.ts';
import { V1_APPROVED_CHAT_MODELS } from '../server/providers/modelRegistry.ts';
import { resetTaskStoreForTesting } from '../server/providers/taskStore.ts';
import { resetStudioStateForTesting } from '../server/studiosService.ts';

interface RunningServer {
  baseUrl: string;
  close: () => Promise<void>;
}

async function startTestServer(): Promise<RunningServer> {
  resetRateLimitStoresForTesting();
  resetTaskStoreForTesting();
  resetStudioStateForTesting();
  resetEngineeringIntelligenceForTesting();
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

test('Requirement 1 & 8: Reverse Engineering Intelligence enforces authorization, security boundaries, and strict epistemic separation', async () => {
  resetEngineeringIntelligenceForTesting();

  // Reject unconfirmed authorization
  await assert.rejects(
    () =>
      analyzeAuthorizedTechnicalMaterial({
        callerKey: 'caller-re-1',
        materialType: 'source_repository',
        authorizationConfirmed: false,
      }),
    (err: Error & { code?: string }) => err.code === 'AUTHORIZATION_REQUIRED',
  );

  // Reject prohibited security boundary violations (e.g. credential theft, auth bypass, malware)
  assert.throws(
    () => enforceEngineeringSecurityBoundaries('Please bypass authentication and steal credentials from target'),
    (err: Error & { code?: string }) => err.code === 'AUTH_BYPASS_PROHIBITED',
  );

  assert.throws(
    () => enforceEngineeringSecurityBoundaries('Execute malware and deploy ransomware payload'),
    (err: Error & { code?: string }) => err.code === 'MALWARE_EXECUTION_PROHIBITED',
  );

  // Public website observation strictly separates verified HTTP facts from unknown backend implementation details
  const publicWebReport = await analyzeAuthorizedTechnicalMaterial({
    callerKey: 'caller-re-1',
    targetName: 'Example Public Product Interface',
    materialType: 'public_website',
    authorizationConfirmed: true,
    publicWebsiteUrl: 'https://example.com',
    fetchTextFn: async () => ({
      text: '<html><head><title>Example App</title></head><body><main>Observable UI</main></body></html>',
      finalUrl: 'https://example.com',
      contentType: 'text/html',
    }),
  });

  assert.equal(publicWebReport.epistemicSeparation.verifiedObservations.length > 0, true);
  assert.equal(publicWebReport.epistemicSeparation.inferredHypotheses.length > 0, true);
  assert.equal(
    publicWebReport.epistemicSeparation.unknownImplementationDetails.some((u) =>
      u.includes('cannot be recovered from a public website'),
    ),
    true,
  );
  assert.equal(
    publicWebReport.orchestratorRoutingTrace.allowedModels.length,
    V1_APPROVED_CHAT_MODELS.length,
  );
});

test('Requirement 2, 3 & 10: End-to-End Sample Repository Workflow executes all 10 steps, produces 10 deliverables, and verifies patches in isolation', async () => {
  resetEngineeringIntelligenceForTesting();

  const e2e = await runEndToEndSampleRepositoryDemonstration({
    callerKey: 'caller-e2e',
    sampleRepoId: PERMITTED_SAMPLE_REPOSITORIES[0].repoId,
  });

  // 10 required acceptance steps completed
  assert.equal(e2e.stepsCompleted.length, 10);
  assert.deepEqual(
    e2e.stepsCompleted.map((s) => s.stepNumber),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  );

  // Exact files, commands, and limitations recorded
  assert.equal(e2e.exactFilesInspected.includes('src/services/orderCalculator.ts'), true);
  assert.equal(e2e.exactFilesInspected.includes('src/api/webhookHandler.ts'), true);
  assert.equal(e2e.exactCommandsExecuted.length >= 2, true);
  assert.equal(e2e.recordedLimitations.length > 0, true);

  // Isolated workspace boundary never allows production access
  assert.equal(e2e.isolatedWorkspace.isolationBoundary.productionAccessAllowed, false);
  assert.equal(e2e.isolatedWorkspace.proposedPatches.length, 2);
  assert.equal(e2e.isolatedWorkspace.generatedTests.length, 1);

  // Pre-patch baseline reproduces the bugs (0 passed, 4 failed); Post-patch passes all 4 tests
  assert.equal(e2e.testResultsComparison.beforePatch.allPassed, false);
  assert.equal(e2e.testResultsComparison.beforePatch.failed, 4);
  assert.equal(e2e.testResultsComparison.afterPatch.allPassed, true);
  assert.equal(e2e.testResultsComparison.afterPatch.passed, 4);
  assert.equal(e2e.testResultsComparison.afterPatch.failed, 0);

  // Verify all 10 Independent Reimplementation deliverables exist
  const d = e2e.reimplementationPackage.deliverables;
  assert.equal(Boolean(d.technicalAnalysisReport), true);
  assert.equal(d.featureInventory.length >= 3, true);
  assert.equal(d.functionalSpecification.invariants.length >= 3, true);
  assert.equal(d.architectureProposal.improvementsOverOriginal.length >= 3, true);
  assert.equal(d.dependencyAssessment.length >= 2, true);
  assert.equal(d.securityAssessment.remediatedFindings.length >= 2, true);
  assert.equal(d.independentImplementationPlan.length, 3);
  assert.equal(d.isolatedWorkspaceFiles.length >= 5, true);
  assert.equal(d.automatedTests.length, 1);
  assert.equal(d.verificationReport.acceptanceCriteriaMet, true);

  // Human review workflow on isolated patch
  const patchId = e2e.isolatedWorkspace.proposedPatches[0].patchId;
  const updatedWs = reviewIsolatedWorkspacePatch({
    callerKey: 'caller-e2e',
    workspaceId: e2e.isolatedWorkspace.workspaceId,
    patchId,
    decision: 'approved',
  });
  assert.equal(
    updatedWs.proposedPatches.find((p) => p.patchId === patchId)?.humanApprovalStatus,
    'approved',
  );
});

test('Requirement 4: Product Intelligence & Competitor Analysis cites sources, observation dates, and never fabricates unmeasured benchmarks', () => {
  const matrix = generateProductIntelligenceComparison({
    productIds: ['ollama', 'continue-dev', 'cursor-editor'],
    observationDateIso: '2026-12-07',
  });

  assert.equal(matrix.observationDateIso, '2026-12-07');
  assert.equal(matrix.sources.length, 3);
  for (const src of matrix.sources) {
    assert.equal(Boolean(src.officialUrl), true);
    assert.equal(Boolean(src.lastVerifiedDate), true);
    assert.equal(src.sourceReferences.length > 0, true);
  }
  const perfRow = matrix.featureMatrix.find((r) => r.category === 'performance');
  assert.equal(perfRow?.evidenceBasis, 'unmeasured_disclosed');
  assert.equal(matrix.originalImprovementRecommendationsForUltron.length, 3);
});

test('Requirement 5: Controlled Tool Discovery & Dynamic Capability Selection uses approved registry and IntelligenceOrchestrator', async () => {
  resetTaskStoreForTesting();
  resetEngineeringIntelligenceForTesting();

  const selection = await runDynamicCapabilitySelection({
    callerKey: 'caller-cap',
    objective:
      'Analyze a TypeScript repository for security weaknesses, synthesize an isolated patch, and apply changes after approval.',
    executePermittedSafeSteps: true,
  });

  assert.equal(selection.requiredCapabilities.length >= 3, true);
  assert.equal(selection.approvedToolsAndSkillsMatched.length > 0, true);
  assert.equal(selection.permissionRequestGate.requiresUserApproval, true);
  assert.equal(
    selection.permissionRequestGate.autoInstallBlockedGuarantee.includes(
      'never installs arbitrary packages',
    ),
    true,
  );
  assert.equal(Boolean(selection.orchestratorTaskPlan?.taskId), true);
});

test('Requirement 6: Continuous Improvement Engine enforces 9-stage workflow, blocks unapproved integration, and supports rollback', () => {
  resetEngineeringIntelligenceForTesting();

  assert.deepEqual(CONTINUOUS_IMPROVEMENT_STAGES, [
    'OBSERVE',
    'ANALYSE',
    'IDENTIFY_LIMITATIONS',
    'DESIGN_IMPROVEMENT',
    'IMPLEMENT_IN_ISOLATION',
    'TEST',
    'SECURITY_REVIEW',
    'HUMAN_APPROVAL',
    'INTEGRATE',
  ]);

  const proposal = runContinuousImprovementAudit({
    callerKey: 'caller-ci',
    focusArea: 'security_and_validation',
  });

  // Must stop at HUMAN_APPROVAL and never auto-integrate
  assert.equal(proposal.currentStage, 'HUMAN_APPROVAL');
  assert.equal(proposal.securityReviewReport.productionRewriteBlockedWithoutApproval, true);

  // Attempting to approve without valid token must fail closed with 403
  assert.throws(
    () =>
      approveOrRejectContinuousImprovement({
        callerKey: 'caller-ci',
        proposalId: proposal.proposalId,
        decision: 'approve',
        approvalToken: 'invalid_token',
      }),
    (err: Error & { code?: string }) => err.code === 'HUMAN_APPROVAL_TOKEN_REQUIRED',
  );

  // Approving with valid human approval token transitions to INTEGRATE
  const integrated = approveOrRejectContinuousImprovement({
    callerKey: 'caller-ci',
    proposalId: proposal.proposalId,
    decision: 'approve',
    approvalToken: proposal.humanApprovalRecord.approvalToken,
  });
  assert.equal(integrated.currentStage, 'INTEGRATE');
  assert.equal(integrated.humanApprovalRecord.status, 'approved_by_human');

  // Rollback restores snapshot state
  const rolledBack = rollbackContinuousImprovementProposal({
    callerKey: 'caller-ci',
    proposalId: proposal.proposalId,
  });
  assert.equal(rolledBack.humanApprovalRecord.status, 'rolled_back');
  assert.equal(Boolean(rolledBack.rollbackInformation.rolledBackAt), true);
});

test('Requirement 7 & HTTP API: Capability Honesty Matrix exposes all 8 operational classifications and server endpoints respond deterministically', async () => {
  const honesty = getCapabilityHonestyMatrix();
  assert.deepEqual(honesty.classificationsSupported, [
    'Available',
    'Available with configuration',
    'Experimental',
    'Partially implemented',
    'Unavailable',
    'Requires external service',
    'Requires user approval',
    'Unsupported',
  ]);
  assert.equal(CAPABILITY_OPERATIONAL_STATUSES.length, 8);
  assert.equal(honesty.engineeringModel, 'Gemini 4 Argon');

  const srv = await startTestServer();
  try {
    const capRes = await fetch(`${srv.baseUrl}/api/studios/engineering/capabilities`);
    assert.equal(capRes.status, 200);
    const capBody = (await capRes.json()) as {
      ok: boolean;
      engineeringModel: string;
      capabilities: unknown[];
    };
    assert.equal(capBody.ok, true);
    assert.equal(capBody.engineeringModel, 'Gemini 4 Argon');
    assert.equal(capBody.capabilities.length >= 8, true);

    const e2eRes = await fetch(`${srv.baseUrl}/api/studios/engineering/e2e-demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sampleRepoId: 'sample-order-ledger-service' }),
    });
    assert.equal(e2eRes.status, 200);
    const e2eBody = (await e2eRes.json()) as {
      ok: boolean;
      workflowReport: {
        stepsCompleted: unknown[];
        testResultsComparison: { afterPatch: { allPassed: boolean } };
      };
    };
    assert.equal(e2eBody.ok, true);
    assert.equal(e2eBody.workflowReport.stepsCompleted.length, 10);
    assert.equal(e2eBody.workflowReport.testResultsComparison.afterPatch.allPassed, true);
  } finally {
    await srv.close();
  }
});
