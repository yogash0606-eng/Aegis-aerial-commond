import assert from 'node:assert/strict';
import test from 'node:test';
import { runDamageAndChangeAssessment } from '../src/engine/damageAssessment';
import { ingestScenario } from '../src/engine/ingestion';
import { runPerceptionAndTracking } from '../src/engine/perception';
import { optimizeResourceAllocation } from '../src/engine/resourcePlanning';
import { runSpatialAnalysis } from '../src/engine/spatial';

test('runSpatialAnalysis flags Z-03 East Beach Estates as road-isolated and avoids flooded/blocked roads', () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const spatial = runSpatialAnalysis(ingested);

  assert.deepEqual(spatial.isolated_zone_ids, ['Z-03']);
  const z3 = spatial.zone_profiles.find((z) => z.zone_id === 'Z-03')!;
  assert.equal(z3.road_accessible, false);
  assert.equal(z3.water_accessible, true);
  assert.equal(z3.accessibility_status, 'water_only');
  assert.equal(z3.population_exposed, 1470);

  // Road routes to Z-01 must avoid flooded RD-03 and blocked RD-05
  const z1 = spatial.zone_profiles.find((z) => z.zone_id === 'Z-01')!;
  const hospToZ1 = z1.routes_from_facility['FAC-HOSP-01'];
  assert.equal(hospToZ1.reachable, true);
  for (const rid of hospToZ1.road_ids) {
    const road = spatial.effective_roads.find((r) => r.id === rid)!;
    assert.ok(road.status === 'open' || road.status === 'degraded');
  }
});

test('optimizeResourceAllocation assigns amphibious boats to isolated Z-03 and reroutes under What-If blockages', () => {
  const ingested = ingestScenario(process.cwd(), 'coastal_surge_alpha');
  const perception = runPerceptionAndTracking(ingested);
  const damage = runDamageAndChangeAssessment(ingested, perception.track_summaries);
  const spatial = runSpatialAnalysis(ingested);
  const plan = optimizeResourceAllocation(ingested, spatial, damage, perception);

  assert.equal(plan.total_units_deployed, plan.total_units_available);
  // Boats must serve Z-03 since road units cannot reach Z-03
  const boatToZ3 = plan.allocations.find(
    (a) => a.asset_type === 'rescue_boat' && a.target_zone_id === 'Z-03'
  );
  assert.ok(boatToZ3, 'Expected rescue_boat allocation to isolated Z-03');
  assert.equal(boatToZ3.mode, 'water_corridor');

  // Verify no road vehicle ever routes onto blocked/flooded edges
  for (const alloc of plan.allocations) {
    if (alloc.mode === 'road') {
      for (const rid of alloc.route_road_ids) {
        const road = spatial.effective_roads.find((r) => r.id === rid)!;
        assert.notEqual(road.status, 'blocked');
        assert.notEqual(road.status, 'flooded');
      }
    }
  }

  // What-If: blocking RD-01 reroutes mainland supply convoy (RES-SUP-01) via RD-13
  const whatIfSpatial = runSpatialAnalysis(ingested, {
    road_status_overrides: { 'RD-01': 'blocked' },
  });
  const whatIfPlan = optimizeResourceAllocation(ingested, whatIfSpatial, damage, perception);
  const supplyAlloc = whatIfPlan.allocations.find((a) => a.asset_id === 'RES-SUP-01');
  assert.ok(supplyAlloc && supplyAlloc.route_road_ids.includes('RD-13'));
  assert.ok(!supplyAlloc.route_road_ids.includes('RD-01'));
});
