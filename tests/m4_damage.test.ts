import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyDamageFromFeatures,
  runDamageAndChangeAssessment,
} from '../src/engine/damageAssessment';
import { ingestScenario } from '../src/engine/ingestion';

test('classifyDamageFromFeatures separates no_damage from destroyed signatures', () => {
  const clean = classifyDamageFromFeatures({
    l1_radiometric_delta: 0.015,
    edge_loss_ratio: 0.01,
    flood_ndwi_proxy: 0.05,
    debris_variance_delta: 0.02,
  });
  assert.equal(clean.damage, 'no_damage');

  const destroyed = classifyDamageFromFeatures({
    l1_radiometric_delta: 0.24,
    edge_loss_ratio: 0.42,
    flood_ndwi_proxy: 0.65,
    debris_variance_delta: 0.35,
  });
  assert.equal(destroyed.damage, 'destroyed');
});

test('runDamageAndChangeAssessment produces zone summaries and confusion matrix metrics', () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const report = runDamageAndChangeAssessment(ingested);

  assert.equal(report.is_synthetic_imagery, true);
  assert.equal(report.zone_summaries.length, 6);
  assert.ok(report.total_assessed_structures >= 25);
  assert.equal(report.confusion_matrix.labels.length, 4);
  assert.ok(report.confusion_matrix.accuracy >= 0.70);
  assert.ok(report.confusion_matrix.macro_f1 >= 0.65);
  assert.equal(report.road_condition_assessments.length, 14);
});
