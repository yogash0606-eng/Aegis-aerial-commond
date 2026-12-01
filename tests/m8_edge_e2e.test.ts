import assert from 'node:assert/strict';
import test from 'node:test';
import { ingestScenario } from '../src/engine/ingestion';
import { runHostEdgeBenchmark } from '../src/engine/edgeBenchmark';
import { runPerceptionAndTracking } from '../src/engine/perception';
import { evaluateGeoreferencing } from '../src/engine/georefEval';
import { runDamageAndChangeAssessment } from '../src/engine/damageAssessment';
import { runSpatialAnalysis } from '../src/engine/spatial';
import { optimizeResourceAllocation } from '../src/engine/resourcePlanning';
import { runAgentOrchestration } from '../src/engine/agents';
import { generateSituationReport } from '../src/engine/situationReport';
import { detectionsToCsv, detectionsToGeoJson } from '../src/engine/exports';

test('runHostEdgeBenchmark measures real host FPS/latency across strides 1, 2, 4', () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const report = runHostEdgeBenchmark(ingested, [1, 2, 4]);

  assert.equal(report.measurement_kind, 'HOST_CPU_MEASURED_SYNTHETIC_STREAM');
  assert.equal(report.measured_strides.length, 3);
  assert.deepEqual(
    report.measured_strides.map((s) => s.frame_stride),
    [1, 2, 4]
  );
  for (const s of report.measured_strides) {
    assert.ok(s.total_elapsed_ms > 0);
    assert.ok(s.effective_stream_fps > 0);
    assert.ok(s.unique_tracked_objects > 0);
  }
  assert.ok(report.jetson_deployment_profiles.length >= 2);
});

test('Full end-to-end offline pipeline passes invariant contract from ingestion to SitRep & GeoJSON', async () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const perception = runPerceptionAndTracking(ingested, { frameStride: 1 });
  const georefEval = evaluateGeoreferencing(ingested);
  const damage = runDamageAndChangeAssessment(ingested, perception.track_summaries);
  const spatial = runSpatialAnalysis(ingested);
  const resourcePlan = optimizeResourceAllocation(ingested, spatial, damage, perception);
  const agents = await runAgentOrchestration(
    { ingested, perception, damage, spatial, resourcePlan },
    { provider: 'deterministic' }
  );
  const sitrep = generateSituationReport({
    ingested,
    perception,
    georefEval,
    damage,
    spatial,
    resourcePlan,
    agents,
  });
  const geojson = detectionsToGeoJson(perception.detections);
  const csv = detectionsToCsv(perception.detections);

  assert.ok(perception.deduplication_reduction_pct >= 40);
  assert.ok(georefEval.synthetic_flight_noisy.mean_m <= 10);
  assert.ok(damage.confusion_matrix.macro_f1 >= 0.75);
  assert.ok(spatial.isolated_zone_ids.includes('Z-03'));
  assert.equal(agents.grounding_audit.passed, true);
  assert.ok(sitrep.markdown.includes('## 5. Data Assumptions & Operational Limitations'));
  assert.equal(geojson.features.length, perception.detections.length);
  assert.ok(csv.split('\n').length > 10);
});
