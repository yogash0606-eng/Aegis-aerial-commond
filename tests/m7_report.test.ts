import assert from 'node:assert/strict';
import test from 'node:test';
import { runAgentOrchestration } from '../src/engine/agents';
import { runDamageAndChangeAssessment } from '../src/engine/damageAssessment';
import { evaluateGeoreferencing } from '../src/engine/georefEval';
import { ingestScenario } from '../src/engine/ingestion';
import { runPerceptionAndTracking } from '../src/engine/perception';
import { optimizeResourceAllocation } from '../src/engine/resourcePlanning';
import { generateSituationReport } from '../src/engine/situationReport';
import { runSpatialAnalysis } from '../src/engine/spatial';

test('generateSituationReport emits structured Markdown with metrics, why-not table, allocations, and caveats', async () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const perception = runPerceptionAndTracking(ingested);
  const georefEval = evaluateGeoreferencing(ingested);
  const damage = runDamageAndChangeAssessment(ingested, perception.track_summaries);
  const spatial = runSpatialAnalysis(ingested);
  const resourcePlan = optimizeResourceAllocation(ingested, spatial, damage, perception);
  const agents = await runAgentOrchestration(
    { ingested, perception, damage, spatial, resourcePlan },
    { provider: 'deterministic' }
  );

  const bundle = generateSituationReport({
    ingested,
    perception,
    georefEval,
    damage,
    spatial,
    resourcePlan,
    agents,
    roadOverrides: { 'RD-01': 'blocked' },
  });

  assert.ok(bundle.markdown.includes('# SITUATION REPORT (SITREP)'));
  assert.ok(bundle.markdown.includes('RD-01=blocked'));
  assert.ok(bundle.markdown.includes('Z-03 (East Beach Estates)'));
  assert.ok(bundle.markdown.includes('Why Not Ranked Higher'));
  assert.ok(bundle.markdown.includes('RES-BOAT-01') || bundle.markdown.includes('Swiftwater Boat Alpha'));
  assert.ok(bundle.assumptions.length >= 3);
  assert.ok(bundle.limitations.length >= 2);
});

test('What-If full spatial + resource + deterministic agent replanning completes within 250 ms', async () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const perception = runPerceptionAndTracking(ingested);
  const damage = runDamageAndChangeAssessment(ingested, perception.track_summaries);

  const t0 = performance.now();
  const spatial = runSpatialAnalysis(ingested, {
    road_status_overrides: { 'RD-01': 'blocked', 'RD-10': 'open' },
  });
  const resourcePlan = optimizeResourceAllocation(ingested, spatial, damage, perception, {
    resource_count_overrides: { 'RES-BOAT-01': 3 },
  });
  const agents = await runAgentOrchestration(
    { ingested, perception, damage, spatial, resourcePlan },
    { provider: 'deterministic' }
  );
  const elapsedMs = performance.now() - t0;

  assert.equal(spatial.isolated_zone_ids.length, 0);
  assert.ok(elapsedMs < 250, `Expected What-If replan < 250 ms, got ${elapsedMs.toFixed(1)} ms`);
  assert.equal(agents.grounding_audit.passed, true);
});
