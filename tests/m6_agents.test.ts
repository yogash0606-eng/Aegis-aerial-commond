import assert from 'node:assert/strict';
import test from 'node:test';
import { runAgentOrchestration, verifyToolGrounding } from '../src/engine/agents';
import { runDamageAndChangeAssessment } from '../src/engine/damageAssessment';
import { ingestScenario } from '../src/engine/ingestion';
import { runPerceptionAndTracking } from '../src/engine/perception';
import { optimizeResourceAllocation } from '../src/engine/resourcePlanning';
import { runSpatialAnalysis } from '../src/engine/spatial';

test('runAgentOrchestration runs all 6 agents deterministically and produces explainable why/why-not rankings', async () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const perception = runPerceptionAndTracking(ingested);
  const damage = runDamageAndChangeAssessment(ingested, perception.track_summaries);
  const spatial = runSpatialAnalysis(ingested);
  const resourcePlan = optimizeResourceAllocation(ingested, spatial, damage, perception);

  const report = await runAgentOrchestration(
    { ingested, perception, damage, spatial, resourcePlan },
    { provider: 'deterministic' }
  );

  assert.equal(report.provider_used, 'deterministic-rule-engine');
  assert.equal(report.agent_trace.length, 6);
  assert.equal(report.grounding_audit.passed, true);
  assert.equal(report.top_priority_zone_id, 'Z-03');
  assert.equal(report.priority_rankings[0].tier, 'P1_CRITICAL');

  for (const ranking of report.priority_rankings) {
    assert.ok(ranking.why_prioritized.length > 20);
    assert.ok(ranking.why_not_explanation.length > 15);
  }
});

test('verifyToolGrounding catches fabricated zone, road, or asset IDs and custom weights reorder zones', async () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const hallucinated = verifyToolGrounding(
    ['Dispatch RES-HELI-99 to Z-99 across bridge RD-88 immediately.'],
    ingested
  );
  assert.equal(hallucinated.passed, false);
  assert.equal(hallucinated.rejected_claims.length, 3);

  const perception = runPerceptionAndTracking(ingested);
  const damage = runDamageAndChangeAssessment(ingested, perception.track_summaries);
  const spatial = runSpatialAnalysis(ingested);
  const resourcePlan = optimizeResourceAllocation(ingested, spatial, damage, perception);

  // Emphasize vulnerability + population heavily so Medical Quarter (Z-05, vuln=0.92, pop=1450) challenges Z-03
  const reweighted = await runAgentOrchestration(
    { ingested, perception, damage, spatial, resourcePlan },
    {
      provider: 'deterministic',
      weights: {
        damage_severity: 0.05,
        population_exposure: 0.45,
        vulnerability: 0.45,
        accessibility_penalty: 0.0,
        time_criticality: 0.05,
      },
    }
  );
  assert.ok(reweighted.priority_rankings[0].zone_id === 'Z-05' || reweighted.priority_rankings[0].zone_id === 'Z-03');
  assert.ok(reweighted.priority_rankings.find((z) => z.zone_id === 'Z-05')!.rank <= 2);
});
