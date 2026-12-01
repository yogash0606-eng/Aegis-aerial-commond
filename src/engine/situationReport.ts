import type { AgentOrchestrationReport } from './agents.ts';
import type { DamageAssessmentReport } from './damageAssessment.ts';
import type { GeorefEvaluationReport } from './georefEval.ts';
import type { PerceptionPipelineResult } from './perception.ts';
import type { ResourcePlanReport } from './resourcePlanning.ts';
import type { SpatialAnalysisReport } from './spatial.ts';
import type { IngestedScenarioData } from '../types/disaster.ts';

export interface SituationReportInput {
  ingested: IngestedScenarioData;
  perception: PerceptionPipelineResult;
  georefEval: GeorefEvaluationReport;
  damage: DamageAssessmentReport;
  spatial: SpatialAnalysisReport;
  resourcePlan: ResourcePlanReport;
  agents: AgentOrchestrationReport;
  roadOverrides?: Record<string, string>;
}

export interface SituationReportBundle {
  scenario_id: string;
  generated_at_iso: string;
  title: string;
  markdown: string;
  assumptions: string[];
  limitations: string[];
}

export function generateSituationReport(
  input: SituationReportInput
): SituationReportBundle {
  const {
    ingested,
    perception,
    georefEval,
    damage,
    spatial,
    resourcePlan,
    agents,
    roadOverrides = {},
  } = input;

  const generatedAt = new Date().toISOString();
  const activeOverrides = Object.entries(roadOverrides);
  const overrideSummary =
    activeOverrides.length > 0
      ? activeOverrides.map(([id, st]) => `${id}=${st}`).join(', ')
      : 'None (Baseline Scenario)';

  const assumptions = [
    'Population exposure derived from bundled 100m SYNTHETIC_WORLDPOP_PROXY grid calibrated to coastal urban block densities; swap with WorldPop/GHSL GeoTIFF via data/download_datasets.py in field deployment.',
    'UAV EO detections, frame pose stream, and pre/post change tiles represent a deterministic synthetic benchmark (seed=42, labeled is_synthetic=true) for verifiable georeferencing error and 4-class xBD confusion-matrix measurement.',
    'DEM surface elevation combines the local coastal datum (2.1 m MSL) with bilinear coastal slope; steep alpine canyons require high-resolution LiDAR/SRTM DEM ingestion.',
    'Multi-agent deterministic rule engine serves as offline fallback alongside server-side Gemini 4 Hydrogen synthesis, bounded by strict entity-ID tool-grounding verification.',
  ];

  const limitations = [
    'SAR flood penetration (Sentinel-1 IW GRD) and hyperspectral material classification (PRISMA L2D) interfaces are stubbed for pre/post optical cloud-penetration upgrades.',
    'Vehicle speeds on degraded corridors apply a static 2.25x travel-time penalty rather than dynamic structural bridge load limits or real-time telematics.',
    'Single-UAV orbit covers 6 primary zones cleanly; multi-UAV swam tasking and continuous live RTSP stream chunking require Jetson Orin TensorRT deployment.',
  ];

  const priorityRows = agents.priority_rankings
    .map(
      (z) =>
        `| #${z.rank} | **${z.zone_id} (${z.zone_name})** | ${z.tier} | ${z.composite_score.toFixed(
          3
        )} | ${z.why_prioritized} | ${z.why_not_explanation} |`
    )
    .join('\n');

  const allocationRows = resourcePlan.allocations
    .map(
      (a) =>
        `| ${a.assignment_id} | ${a.units_assigned}x ${a.asset_name} | ${a.base_name} | ${
          a.target_zone_id
        } (${a.target_zone_name}) | ${
          a.mode === 'water_corridor'
            ? 'Marine/Surge Water Corridor'
            : a.route_road_ids.join(' -> ') || 'Local Junction'
        } | ${a.eta_min.toFixed(1)} min | ${a.capacity_served} ppl |`
    )
    .join('\n');

  const markdown = `# SITUATION REPORT (SITREP) — ${ingested.scenario.title}

- **Generated At:** ${generatedAt}
- **Scenario ID:** \`${ingested.scenario.scenario_id}\` · **CRS:** \`${ingested.scenario.region.utm_epsg}\`
- **What-If Overrides Active:** ${overrideSummary}
- **Orchestrator Provider:** \`${agents.provider_used}\` (Strict Tool-Grounding: **${
    agents.grounding_audit.passed ? 'PASS' : 'FAILED'
  }**, ${agents.grounding_audit.valid_entities_cited.length} grounded IDs)

---

## 1. Executive Command Briefing
${agents.executive_summary}

## 2. Verified Perception, Georeferencing & Damage Benchmarks *(Synthetic Flight & Tiles)*
- **UAV Perception & Tracking:** Consolidated \`${perception.raw_detection_count}\` raw detections across \`${perception.processed_frames}\` frames into **${perception.unique_tracked_objects} unique ByteTrack objects** (-${perception.deduplication_reduction_pct}% duplicate count reduction).
- **3D Ray-DEM Georeferencing Accuracy:** Mean error **${georefEval.synthetic_flight_noisy.mean_m.toFixed(
    2
  )} m** (P90 **${georefEval.synthetic_flight_noisy.p90_m.toFixed(2)} m**, RMSE **${georefEval.synthetic_flight_noisy.rmse_m.toFixed(
    2
  )} m**) — **${
    georefEval.synthetic_flight_noisy.meets_10m_target ? 'PASS <= 10.0 m target' : 'EXCEEDS 10.0 m'
  }**; zero-noise exact pose solver: \`${georefEval.zero_noise_exact_pose.mean_m.toFixed(4)} m\`.
- **xBD 4-Class Change Detection:** Overall Accuracy **${(
    damage.confusion_matrix.accuracy * 100
  ).toFixed(1)}%**, Macro-F1 **${damage.confusion_matrix.macro_f1.toFixed(
    3
  )}** across \`${damage.total_assessed_structures}\` assessed targets.
- **Road Network Accessibility:** \`${spatial.road_network_summary.open}\` open, \`${
    spatial.road_network_summary.degraded
  }\` degraded, \`${spatial.road_network_summary.flooded}\` flooded, \`${
    spatial.road_network_summary.blocked
  }\` blocked corridors. Road-isolated zones: **${
    spatial.isolated_zone_ids.length > 0 ? spatial.isolated_zone_ids.join(', ') : 'None'
  }**.

## 3. Priority Triage Queue & Deprioritization Audit ("Why / Why Not")
| Rank | Zone | Tier | Score | Primary Rationale | Why Not Ranked Higher |
| --- | --- | --- | --- | --- | --- |
${priorityRows}

## 4. Resource Dispatch Orders (${resourcePlan.total_units_deployed}/${resourcePlan.total_units_available} Units · Mean ETA ${resourcePlan.mean_eta_min.toFixed(1)} min, -${resourcePlan.eta_improvement_pct}% vs Baseline)
| Dispatch ID | Resource | Origin Depot | Target Zone | Route Segments | ETA | Capacity |
| --- | --- | --- | --- | --- | --- | --- |
${allocationRows}

## 5. Data Assumptions & Operational Limitations
### Assumptions
${assumptions.map((a) => `- ${a}`).join('\n')}

### Limitations & Recommended Next Actions
${limitations.map((l) => `- ${l}`).join('\n')}
`;

  return {
    scenario_id: ingested.scenario.scenario_id,
    generated_at_iso: generatedAt,
    title: `SITREP — ${ingested.scenario.title}`,
    markdown,
    assumptions,
    limitations,
  };
}
