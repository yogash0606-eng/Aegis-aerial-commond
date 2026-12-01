import { useEffect, useState } from 'react';
import {
  Compass,
  Crosshair,
  Database,
  Download,
  Layers,
  MapPin,
  Radio,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import { AgentTraceView } from './components/AgentTraceView';
import { CommandCenterView } from './components/CommandCenterView';
import { EdgeAndModelCardsView } from './components/EdgeAndModelCardsView';
import { PrePostComparator } from './components/PrePostComparator';
import { SituationReportView } from './components/SituationReportView';
import { SpatialPlanView } from './components/SpatialPlanView';
import { UavVideoPlayer } from './components/UavVideoPlayer';
import type { EdgeBenchmarkReport } from './engine/edgeBenchmark';
import {
  DEFAULT_PRIORITY_WEIGHTS,
  type AgentOrchestrationReport,
  type AgentProviderMode,
  type PriorityWeights,
} from './engine/agents';
import type { DamageAssessmentReport } from './engine/damageAssessment';
import type { GeorefEvaluationReport } from './engine/georefEval';
import type { ResourcePlanReport } from './engine/resourcePlanning';
import { generateSituationReport } from './engine/situationReport';
import type { RoadStatus, SpatialAnalysisReport } from './engine/spatial';
import type {
  DetectionRecord,
  FacilityFeature,
  GroundTruthObject,
  ObjectClass,
  PopulationCell,
  ResourceAsset,
  RoadSegment,
  ScenarioConfig,
  TelemetrySample,
} from './types/disaster';

interface IngestApiResponse {
  scenario: ScenarioConfig;
  roads: RoadSegment[];
  facilities: FacilityFeature[];
  population_grid: PopulationCell[];
  resources: ResourceAsset[];
  sensor_stubs: {
    sar: { sensor: string; polarization: string; flood_threshold_db: number; status: string; note: string };
    hyperspectral: { sensor: string; spectral_bands: number; wavelength_range_nm: [number, number]; status: string; note: string };
  };
  synthetic_uav: {
    scenario_id: string;
    seed: number;
    is_synthetic: true;
    datum_elev_m: number;
    camera: { sensor_id: string; width_px: number; height_px: number; fx: number; fy: number };
    gt_telemetry: TelemetrySample[];
    noisy_telemetry: TelemetrySample[];
    ground_truth_objects: GroundTruthObject[];
    frame_observations_count: number;
  };
}

interface UniqueTrackSummary {
  track_id: number;
  class: ObjectClass;
  damage_level: DetectionRecord['damage_level'];
  first_frame: number;
  last_frame: number;
  frame_span: number;
  mean_confidence: number;
  low_conf_flag: boolean;
  latitude: number;
  longitude: number;
  zone_id?: string;
}

interface PerceptionApiResponse {
  scenario_id: string;
  detector_model: string;
  tracker_algorithm: string;
  frame_stride: number;
  total_frames: number;
  processed_frames: number;
  raw_detection_count: number;
  unique_tracked_objects: number;
  deduplication_reduction_pct: number;
  low_confidence_flagged: number;
  runtime_ms: number;
  effective_fps: number;
  class_counts_unique: Record<ObjectClass, number>;
  detections: DetectionRecord[];
  track_summaries: UniqueTrackSummary[];
}

type ActiveView =
  | 'map'
  | 'sitrep'
  | 'agents'
  | 'spatial'
  | 'damage'
  | 'uav'
  | 'georef'
  | 'edge'
  | 'ingestion'
  | 'geodata'
  | 'resources';

interface SpatialPlanApiResponse {
  spatial: SpatialAnalysisReport;
  resource_plan: ResourcePlanReport;
}

export default function App() {
  const [data, setData] = useState<IngestApiResponse | null>(null);
  const [perception, setPerception] = useState<PerceptionApiResponse | null>(null);
  const [georefEval, setGeorefEval] = useState<GeorefEvaluationReport | null>(null);
  const [damageReport, setDamageReport] = useState<DamageAssessmentReport | null>(null);
  const [spatialPlan, setSpatialPlan] = useState<SpatialPlanApiResponse | null>(null);
  const [agentReport, setAgentReport] = useState<AgentOrchestrationReport | null>(null);
  const [edgeBenchmark, setEdgeBenchmark] = useState<EdgeBenchmarkReport | null>(null);
  const [providerMode, setProviderMode] = useState<AgentProviderMode>('deterministic');
  const [priorityWeights, setPriorityWeights] = useState<PriorityWeights>({
    ...DEFAULT_PRIORITY_WEIGHTS,
  });
  const [agentBusy, setAgentBusy] = useState(false);
  const [roadOverrides, setRoadOverrides] = useState<Record<string, RoadStatus>>({});
  const [boatCountOverride, setBoatCountOverride] = useState<number>(2);
  const [whatIfLatencyMs, setWhatIfLatencyMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeView, setActiveView] = useState<ActiveView>('map');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [selectedTrackId, setSelectedTrackId] = useState<number | null>(null);
  const [stride, setStride] = useState<number>(1);

  const loadPipeline = async (frameStride = stride) => {
    setLoading(true);
    setError(null);
    try {
      const [ingestRes, percRes, georefRes, dmgRes, spatialRes, agentRes, edgeRes] = await Promise.all([
        fetch('/api/scenarios/coastal_surge_alpha/ingest'),
        fetch(`/api/scenarios/coastal_surge_alpha/perception?stride=${frameStride}`),
        fetch('/api/scenarios/coastal_surge_alpha/georef-eval'),
        fetch('/api/scenarios/coastal_surge_alpha/damage'),
        fetch('/api/scenarios/coastal_surge_alpha/spatial-plan'),
        fetch('/api/scenarios/coastal_surge_alpha/agents'),
        fetch('/api/scenarios/coastal_surge_alpha/edge-benchmark'),
      ]);
      if (!ingestRes.ok) throw new Error(`Ingest HTTP ${ingestRes.status}`);
      if (!percRes.ok) throw new Error(`Perception HTTP ${percRes.status}`);
      if (!georefRes.ok) throw new Error(`Georef Eval HTTP ${georefRes.status}`);
      if (!dmgRes.ok) throw new Error(`Damage HTTP ${dmgRes.status}`);
      if (!spatialRes.ok) throw new Error(`Spatial Plan HTTP ${spatialRes.status}`);
      if (!agentRes.ok) throw new Error(`Agents HTTP ${agentRes.status}`);
      if (!edgeRes.ok) throw new Error(`Edge Benchmark HTTP ${edgeRes.status}`);
      setData((await ingestRes.json()) as IngestApiResponse);
      setPerception((await percRes.json()) as PerceptionApiResponse);
      setGeorefEval((await georefRes.json()) as GeorefEvaluationReport);
      setDamageReport((await dmgRes.json()) as DamageAssessmentReport);
      setSpatialPlan((await spatialRes.json()) as SpatialPlanApiResponse);
      setAgentReport((await agentRes.json()) as AgentOrchestrationReport);
      setEdgeBenchmark((await edgeRes.json()) as EdgeBenchmarkReport);
      setRoadOverrides({});
      setBoatCountOverride(2);
      setPriorityWeights({ ...DEFAULT_PRIORITY_WEIGHTS });
      setProviderMode('deterministic');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load scenario');
    } finally {
      setLoading(false);
    }
  };

  const refreshAgents = async (
    nextProvider: AgentProviderMode,
    nextWeights: PriorityWeights,
    nextRoadOverrides: Record<string, RoadStatus>,
    nextBoatCount: number
  ) => {
    setAgentBusy(true);
    try {
      const res = await fetch('/api/scenarios/coastal_surge_alpha/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider_mode: nextProvider,
          road_status_overrides: nextRoadOverrides,
          resource_count_overrides: { 'RES-BOAT-01': nextBoatCount },
          weight_overrides: nextWeights,
        }),
      });
      if (!res.ok) throw new Error(`Agents HTTP ${res.status}`);
      setAgentReport((await res.json()) as AgentOrchestrationReport);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Agent orchestration failed');
    } finally {
      setAgentBusy(false);
    }
  };

  const applyWhatIf = async (
    nextRoadOverrides: Record<string, RoadStatus>,
    nextBoatCount: number
  ) => {
    setRoadOverrides(nextRoadOverrides);
    setBoatCountOverride(nextBoatCount);
    const t0 = performance.now();
    try {
      const res = await fetch('/api/scenarios/coastal_surge_alpha/spatial-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          road_status_overrides: nextRoadOverrides,
          resource_count_overrides: { 'RES-BOAT-01': nextBoatCount },
        }),
      });
      if (!res.ok) throw new Error(`What-If HTTP ${res.status}`);
      setSpatialPlan((await res.json()) as SpatialPlanApiResponse);
      await refreshAgents(providerMode, priorityWeights, nextRoadOverrides, nextBoatCount);
      setWhatIfLatencyMs(performance.now() - t0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'What-If recalculation failed');
    }
  };

  useEffect(() => {
    void loadPipeline(stride);
  }, [stride]);

  const filteredTracks =
    perception?.track_summaries.filter((t) =>
      classFilter === 'all' ? true : t.class === classFilter
    ) ?? [];

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-200 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="flex items-center justify-between gap-8 px-6 py-3.5 border-b border-slate-800 bg-[#0F141D]">
        <span className="text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          Aegis Aerial Command
        </span>

        <nav className="hidden lg:flex items-center gap-4 text-xs font-medium text-slate-400">
          <button
            type="button"
            onClick={() => setActiveView('map')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeView === 'map'
                ? 'text-cyan-400 border-b border-cyan-400'
                : 'hover:text-slate-100'
            }`}
          >
            Operations Map
          </button>
          <button
            type="button"
            onClick={() => setActiveView('sitrep')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeView === 'sitrep'
                ? 'text-cyan-400 border-b border-cyan-400'
                : 'hover:text-slate-100'
            }`}
          >
            Situation Report
          </button>
          <button
            type="button"
            onClick={() => setActiveView('agents')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeView === 'agents'
                ? 'text-cyan-400 border-b border-cyan-400'
                : 'hover:text-slate-100'
            }`}
          >
            Agent Trace &amp; Priority
          </button>
          <button
            type="button"
            onClick={() => setActiveView('spatial')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeView === 'spatial'
                ? 'text-cyan-400 border-b border-cyan-400'
                : 'hover:text-slate-100'
            }`}
          >
            Spatial &amp; Dispatch
          </button>
          <button
            type="button"
            onClick={() => setActiveView('damage')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeView === 'damage'
                ? 'text-cyan-400 border-b border-cyan-400'
                : 'hover:text-slate-100'
            }`}
          >
            Pre/Post Damage
          </button>
          <button
            type="button"
            onClick={() => setActiveView('uav')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeView === 'uav'
                ? 'text-cyan-400 border-b border-cyan-400'
                : 'hover:text-slate-100'
            }`}
          >
            UAV Feed & Tracking
          </button>
          <button
            type="button"
            onClick={() => setActiveView('georef')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeView === 'georef'
                ? 'text-cyan-400 border-b border-cyan-400'
                : 'hover:text-slate-100'
            }`}
          >
            Georef Accuracy
          </button>
          <button
            type="button"
            onClick={() => setActiveView('edge')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeView === 'edge'
                ? 'text-cyan-400 border-b border-cyan-400'
                : 'hover:text-slate-100'
            }`}
          >
            Edge &amp; Model Cards
          </button>
          <button
            type="button"
            onClick={() => setActiveView('ingestion')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeView === 'ingestion'
                ? 'text-cyan-400 border-b border-cyan-400'
                : 'hover:text-slate-100'
            }`}
          >
            Scenario & Zones
          </button>
          <button
            type="button"
            onClick={() => setActiveView('geodata')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeView === 'geodata'
                ? 'text-cyan-400 border-b border-cyan-400'
                : 'hover:text-slate-100'
            }`}
          >
            OSM & Exposure
          </button>
          <button
            type="button"
            onClick={() => setActiveView('resources')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeView === 'resources'
                ? 'text-cyan-400 border-b border-cyan-400'
                : 'hover:text-slate-100'
            }`}
          >
            Resources
          </button>
        </nav>

        <button
          type="button"
          onClick={() => loadPipeline(stride)}
          className="px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          Run Pipeline
        </button>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6 flex flex-col gap-6">
        {loading && (
          <div className="p-8 border border-slate-800 bg-[#131822] rounded-md text-sm text-slate-400">
            Running perception, ByteTrack tracking, and 3D ray-DEM georeferencing benchmark...
          </div>
        )}

        {error && (
          <div className="p-6 border border-rose-900/60 bg-rose-950/30 rounded-md text-sm text-rose-300">
            Pipeline error: {error}
          </div>
        )}

        {data && perception && georefEval && damageReport && spatialPlan && agentReport && !loading && (
          <>
            <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-800 no-print">
              <div>
                <p className="text-xs text-slate-400 mb-1">
                  Aegis Aerial Command · Coastal Surge Emergency Response &amp; Edge AI · {data.scenario.region.utm_epsg}
                </p>
                <h1 className="text-2xl font-semibold text-slate-100">
                  {data.scenario.title}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <a
                  href="/api/scenarios/coastal_surge_alpha/export/geojson"
                  className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-700 bg-[#131822] hover:bg-slate-800 rounded text-xs text-slate-200 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  Export GeoJSON
                </a>
                <a
                  href="/api/scenarios/coastal_surge_alpha/export/csv"
                  className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-700 bg-[#131822] hover:bg-slate-800 rounded text-xs text-slate-200 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  Export CSV
                </a>
                <a
                  href="/api/scenarios/coastal_surge_alpha/export/report"
                  className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-700 bg-[#131822] hover:bg-slate-800 rounded text-xs text-slate-200 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  Export SitRep .md
                </a>
              </div>
            </section>

            {/* Primary KPI Strip */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 border border-slate-800 bg-[#131822] rounded-md">
                <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                  <span>Mean Georef Error (Noisy Flight)</span>
                  <Crosshair className="w-4 h-4 text-cyan-400" />
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-slate-100">
                  {georefEval.synthetic_flight_noisy.mean_m.toFixed(2)} m
                </div>
                <p
                  className={`text-xs mt-1 font-medium ${
                    georefEval.synthetic_flight_noisy.meets_10m_target
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  {georefEval.synthetic_flight_noisy.meets_10m_target
                    ? 'PASS <= 10.0 m target'
                    : 'MISS > 10.0 m target'}
                  {' · '}P90 {georefEval.synthetic_flight_noisy.p90_m.toFixed(2)} m
                </p>
              </div>

              <div className="p-4 border border-slate-800 bg-[#131822] rounded-md">
                <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                  <span>Unique Tracked Objects</span>
                  <Compass className="w-4 h-4 text-cyan-400" />
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-slate-100">
                  {perception.unique_tracked_objects}
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Deduplicated from {perception.raw_detection_count} boxes (-{perception.deduplication_reduction_pct}%)
                </p>
              </div>

              <div className="p-4 border border-slate-800 bg-[#131822] rounded-md">
                <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                  <span>Damage Classifier (xBD 4-Class)</span>
                  <ShieldAlert className="w-4 h-4 text-orange-400" />
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-slate-100">
                  F1 {damageReport.confusion_matrix.macro_f1.toFixed(3)}
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Acc {(damageReport.confusion_matrix.accuracy * 100).toFixed(1)}% ·{' '}
                  {damageReport.building_assessments.filter(
                    (b) => b.predicted_damage === 'major' || b.predicted_damage === 'destroyed'
                  ).length}{' '}
                  major/destroyed
                </p>
              </div>

              <div className="p-4 border border-slate-800 bg-[#131822] rounded-md">
                <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                  <span>Dispatch ETA &amp; Isolation</span>
                  <MapPin className="w-4 h-4 text-amber-400" />
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-slate-100">
                  {spatialPlan.resource_plan.mean_eta_min.toFixed(1)} min
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  -{spatialPlan.resource_plan.eta_improvement_pct}% vs baseline ·{' '}
                  {spatialPlan.spatial.isolated_zone_ids.length} road-isolated zone(s)
                </p>
              </div>
            </section>

            {activeView === 'map' && (
              <CommandCenterView
                centerLat={data.scenario.region.center_lat}
                centerLon={data.scenario.region.center_lon}
                spatial={spatialPlan.spatial}
                damage={damageReport}
                resourcePlan={spatialPlan.resource_plan}
                agents={agentReport}
                tracks={perception.track_summaries}
                facilities={data.facilities}
                populationGrid={data.population_grid}
                roadOverrides={roadOverrides}
                boatCountOverride={boatCountOverride}
                whatIfLatencyMs={whatIfLatencyMs}
                onToggleRoad={(rid, next) =>
                  void applyWhatIf({ ...roadOverrides, [rid]: next }, boatCountOverride)
                }
                onChangeBoats={(count) => void applyWhatIf(roadOverrides, count)}
                onResetWhatIf={() => void applyWhatIf({}, 2)}
              />
            )}

            {activeView === 'sitrep' && (
              <SituationReportView
                sitrep={generateSituationReport({
                  ingested: {
                    scenario: data.scenario,
                    default_config: {},
                    roads: data.roads,
                    facilities: data.facilities,
                    population_grid: data.population_grid,
                    resources: data.resources,
                    synthetic_uav: {
                      ...data.synthetic_uav,
                      camera: {
                        ...data.synthetic_uav.camera,
                        cx: 960,
                        cy: 540,
                        distortion: { k1: 0, k2: 0, p1: 0, p2: 0, k3: 0 },
                      },
                      frame_observations: [],
                      srt_content: '',
                      csv_content: '',
                    },
                    sensor_stubs: {
                      sar: {
                        sensor: 'Sentinel-1_IW_GRD',
                        polarization: 'VV',
                        acquisition_time: data.scenario.uav_flight.start_time_iso,
                        crs: data.scenario.region.utm_epsg,
                        flood_threshold_db: data.sensor_stubs.sar.flood_threshold_db,
                        status: 'STUB_INTERFACE_READY',
                        note: data.sensor_stubs.sar.note,
                      },
                      hyperspectral: {
                        sensor: 'PRISMA_L2D',
                        spectral_bands: data.sensor_stubs.hyperspectral.spectral_bands,
                        wavelength_range_nm: data.sensor_stubs.hyperspectral.wavelength_range_nm,
                        target_indices: ['NDWI', 'MNDWI'],
                        status: 'STUB_INTERFACE_READY',
                        note: data.sensor_stubs.hyperspectral.note,
                      },
                    },
                  },
                  perception,
                  georefEval,
                  damage: damageReport,
                  spatial: spatialPlan.spatial,
                  resourcePlan: spatialPlan.resource_plan,
                  agents: agentReport,
                  roadOverrides,
                })}
                agents={agentReport}
                spatial={spatialPlan.spatial}
                damage={damageReport}
                georefEval={georefEval}
                resourcePlan={spatialPlan.resource_plan}
                scenarioId={data.scenario.scenario_id}
              />
            )}

            {activeView === 'agents' && (
              <AgentTraceView
                report={agentReport}
                weights={priorityWeights}
                busy={agentBusy}
                onChangeProvider={(mode) => {
                  setProviderMode(mode);
                  void refreshAgents(mode, priorityWeights, roadOverrides, boatCountOverride);
                }}
                onChangeWeights={(nextW) => {
                  setPriorityWeights(nextW);
                  void refreshAgents(providerMode, nextW, roadOverrides, boatCountOverride);
                }}
              />
            )}

            {activeView === 'spatial' && (
              <SpatialPlanView
                spatial={spatialPlan.spatial}
                plan={spatialPlan.resource_plan}
                roadOverrides={roadOverrides}
                boatCountOverride={boatCountOverride}
                onToggleRoad={(rid, next) =>
                  void applyWhatIf({ ...roadOverrides, [rid]: next }, boatCountOverride)
                }
                onChangeBoats={(count) => void applyWhatIf(roadOverrides, count)}
                onResetWhatIf={() => void applyWhatIf({}, 2)}
              />
            )}

            {activeView === 'damage' && <PrePostComparator report={damageReport} />}

            {activeView === 'edge' && edgeBenchmark && (
              <EdgeAndModelCardsView
                benchmark={edgeBenchmark}
                sarStub={data.sensor_stubs.sar}
                hyperspectralStub={data.sensor_stubs.hyperspectral}
              />
            )}

            {activeView === 'georef' && (
              <div className="flex flex-col gap-6">
                <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Altitude Sweep */}
                  <div className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-100">
                        Error vs. Altitude (25° Off-Nadir, Simulated Noise)
                      </h2>
                      <span className="text-xs font-mono text-slate-400">Target &le; 10.0 m</span>
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">AGL (m)</th>
                          <th className="px-4 py-2.5 font-medium text-right">Mean</th>
                          <th className="px-4 py-2.5 font-medium text-right">Median</th>
                          <th className="px-4 py-2.5 font-medium text-right">RMSE</th>
                          <th className="px-4 py-2.5 font-medium text-right">P90</th>
                          <th className="px-4 py-2.5 font-medium text-right">Target</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                        {georefEval.error_vs_altitude.map((row) => (
                          <tr key={row.parameter_value}>
                            <td className="px-4 py-2 text-slate-200">{row.parameter_value} m</td>
                            <td className="px-4 py-2 text-right text-slate-100">{row.stats.mean_m.toFixed(2)} m</td>
                            <td className="px-4 py-2 text-right text-slate-300">{row.stats.median_m.toFixed(2)} m</td>
                            <td className="px-4 py-2 text-right text-slate-300">{row.stats.rmse_m.toFixed(2)} m</td>
                            <td className="px-4 py-2 text-right text-slate-300">{row.stats.p90_m.toFixed(2)} m</td>
                            <td
                              className={`px-4 py-2 text-right font-semibold ${
                                row.stats.meets_10m_target ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {row.stats.meets_10m_target ? 'PASS' : 'EXCEEDS'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Off-Nadir Angle Sweep */}
                  <div className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-100">
                        Error vs. Off-Nadir Angle (120 m AGL, Simulated Noise)
                      </h2>
                      <span className="text-xs font-mono text-slate-400">Oblique Sensitivity</span>
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Off-Nadir</th>
                          <th className="px-4 py-2.5 font-medium text-right">Mean</th>
                          <th className="px-4 py-2.5 font-medium text-right">Median</th>
                          <th className="px-4 py-2.5 font-medium text-right">RMSE</th>
                          <th className="px-4 py-2.5 font-medium text-right">P90</th>
                          <th className="px-4 py-2.5 font-medium text-right">Target</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                        {georefEval.error_vs_off_nadir.map((row) => (
                          <tr key={row.parameter_value}>
                            <td className="px-4 py-2 text-slate-200">{row.parameter_value}°</td>
                            <td className="px-4 py-2 text-right text-slate-100">{row.stats.mean_m.toFixed(2)} m</td>
                            <td className="px-4 py-2 text-right text-slate-300">{row.stats.median_m.toFixed(2)} m</td>
                            <td className="px-4 py-2 text-right text-slate-300">{row.stats.rmse_m.toFixed(2)} m</td>
                            <td className="px-4 py-2 text-right text-slate-300">{row.stats.p90_m.toFixed(2)} m</td>
                            <td
                              className={`px-4 py-2 text-right font-semibold ${
                                row.stats.meets_10m_target ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {row.stats.meets_10m_target ? 'PASS' : 'EXCEEDS'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Sensitivity Study */}
                <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {[
                    { title: 'GNSS Position Noise σ', rows: georefEval.sensitivity_study.gnss_noise_m },
                    { title: 'UAV Heading / Yaw Error σ', rows: georefEval.sensitivity_study.yaw_error_deg },
                    { title: 'Baro / AGL Altitude Error σ', rows: georefEval.sensitivity_study.altitude_error_m },
                  ].map((panel) => (
                    <div key={panel.title} className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
                      <div className="px-4 py-3 border-b border-slate-800">
                        <h3 className="text-xs font-semibold text-slate-200">{panel.title}</h3>
                      </div>
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-800 text-slate-400">
                          <tr>
                            <th className="px-4 py-2 font-medium">σ</th>
                            <th className="px-4 py-2 font-medium text-right">Mean</th>
                            <th className="px-4 py-2 font-medium text-right">RMSE</th>
                            <th className="px-4 py-2 font-medium text-right">P90</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                          {panel.rows.map((r) => (
                            <tr key={r.parameter_value}>
                              <td className="px-4 py-2 text-slate-300">
                                {r.parameter_value} {r.unit}
                              </td>
                              <td className="px-4 py-2 text-right text-slate-100">{r.stats.mean_m.toFixed(2)} m</td>
                              <td className="px-4 py-2 text-right text-slate-300">{r.stats.rmse_m.toFixed(2)} m</td>
                              <td className="px-4 py-2 text-right text-slate-300">{r.stats.p90_m.toFixed(2)} m</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </section>

                <section className="p-5 border border-slate-800 bg-[#131822] rounded-md">
                  <h3 className="text-sm font-semibold text-slate-100 mb-2">
                    Engineering Findings & Drift Mitigation Recommendations
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-5">
                    {georefEval.findings_and_fixes.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </section>
              </div>
            )}

            {activeView === 'uav' && (
              <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className="xl:col-span-7 flex flex-col gap-4">
                  <UavVideoPlayer
                    telemetry={data.synthetic_uav.noisy_telemetry}
                    detections={perception.detections}
                    selectedTrackId={selectedTrackId}
                    onSelectTrack={(id) => setSelectedTrackId(id)}
                  />

                  <div className="p-4 border border-slate-800 bg-[#131822] rounded-md flex flex-wrap items-center justify-between gap-4 text-xs">
                    <div className="flex items-center gap-4 font-mono tabular-nums text-slate-300">
                      <span>Persons: {perception.class_counts_unique.person}</span>
                      <span>·</span>
                      <span>Vehicles: {perception.class_counts_unique.vehicle}</span>
                      <span>·</span>
                      <span>Buildings: {perception.class_counts_unique.building}</span>
                      <span>·</span>
                      <span>Flooded: {perception.class_counts_unique.flooded_area}</span>
                      <span>·</span>
                      <span>Blocked Roads: {perception.class_counts_unique.blocked_road}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-slate-400">Frame Stride Policy:</span>
                      {[1, 2].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setStride(s)}
                          className={`px-2.5 py-1 rounded font-mono ${
                            stride === s
                              ? 'bg-cyan-400 text-slate-950 font-semibold'
                              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {s === 1 ? '1x (Full)' : '2x (Edge Skip)'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="xl:col-span-5 border border-slate-800 bg-[#131822] rounded-md overflow-hidden flex flex-col max-h-[640px]">
                  <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold text-slate-100">
                      Georeferenced Tracks ({filteredTracks.length})
                    </h2>
                    <select
                      value={classFilter}
                      onChange={(e) => setClassFilter(e.target.value)}
                      className="bg-[#0B0E14] border border-slate-700 rounded px-2.5 py-1 text-xs text-slate-200"
                    >
                      <option value="all">All Classes</option>
                      <option value="person">Person</option>
                      <option value="vehicle">Vehicle</option>
                      <option value="building">Building</option>
                      <option value="flooded_area">Flooded Area</option>
                      <option value="blocked_road">Blocked Road</option>
                    </select>
                  </div>

                  <div className="overflow-y-auto flex-1">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400 sticky top-0 bg-[#131822]">
                        <tr>
                          <th className="px-3 py-2 font-medium">Track</th>
                          <th className="px-3 py-2 font-medium">Class</th>
                          <th className="px-3 py-2 font-medium">Solved Lat, Lon</th>
                          <th className="px-3 py-2 font-medium text-right">Conf</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {filteredTracks.map((trk) => (
                          <tr
                            key={trk.track_id}
                            onClick={() => setSelectedTrackId(trk.track_id)}
                            className={`cursor-pointer transition-colors ${
                              selectedTrackId === trk.track_id
                                ? 'bg-cyan-950/40'
                                : 'hover:bg-slate-800/30'
                            }`}
                          >
                            <td className="px-3 py-2 font-mono tabular-nums text-cyan-300">
                              TRK-{String(trk.track_id).padStart(3, '0')}
                            </td>
                            <td className="px-3 py-2 text-slate-200">{trk.class}</td>
                            <td className="px-3 py-2 font-mono tabular-nums text-slate-300">
                              {trk.latitude.toFixed(5)}, {trk.longitude.toFixed(5)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-200">
                              {(trk.mean_confidence * 100).toFixed(0)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )}

            {activeView === 'ingestion' && (
              <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-100">
                      Ingested Impact Zones & Exposure Baseline
                    </h2>
                    <span className="text-xs text-slate-400">6 zones · WorldPop proxy</span>
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Zone</th>
                        <th className="px-4 py-2.5 font-medium">Center Coordinates</th>
                        <th className="px-4 py-2.5 font-medium text-right">Radius</th>
                        <th className="px-4 py-2.5 font-medium text-right">Vulnerability</th>
                        <th className="px-4 py-2.5 font-medium text-right">GT Targets</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {data.scenario.zones.map((z) => {
                        const count = data.synthetic_uav.ground_truth_objects.filter(
                          (o) => o.zone_id === z.id
                        ).length;
                        return (
                          <tr key={z.id}>
                            <td className="px-4 py-2.5 font-medium text-slate-100">
                              {z.id} · {z.name}
                            </td>
                            <td className="px-4 py-2.5 font-mono tabular-nums text-slate-300">
                              {z.center_lat.toFixed(4)}, {z.center_lon.toFixed(4)}
                            </td>
                            <td className="px-4 py-2.5 font-mono tabular-nums text-right text-slate-300">
                              {z.radius_m} m
                            </td>
                            <td className="px-4 py-2.5 font-mono tabular-nums text-right text-slate-300">
                              {z.vulnerability_index.toFixed(2)}
                            </td>
                            <td className="px-4 py-2.5 font-mono tabular-nums text-right text-cyan-300">
                              {count}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="border border-slate-800 bg-[#131822] rounded-md p-5 flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-100">Multi-Sensor Expansion Stubs</h2>
                    <Radio className="w-4 h-4 text-cyan-400" />
                  </div>
                  <div className="p-3.5 border border-slate-800 rounded bg-[#0F141D]">
                    <div className="text-xs font-semibold text-slate-200 mb-1">
                      SAR Flood Layer · {data.sensor_stubs.sar.sensor}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{data.sensor_stubs.sar.note}</p>
                  </div>
                  <div className="p-3.5 border border-slate-800 rounded bg-[#0F141D]">
                    <div className="text-xs font-semibold text-slate-200 mb-1">
                      Hyperspectral Cube · {data.sensor_stubs.hyperspectral.sensor}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{data.sensor_stubs.hyperspectral.note}</p>
                  </div>
                </div>
              </section>
            )}

            {activeView === 'geodata' && (
              <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-100">Cached OSM Road Network</h2>
                    <Layers className="w-4 h-4 text-amber-400" />
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Road</th>
                        <th className="px-4 py-2.5 font-medium">Class</th>
                        <th className="px-4 py-2.5 font-medium text-right">Length</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {data.roads.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-2 text-slate-200">{r.name}</td>
                          <td className="px-4 py-2 text-slate-400">{r.road_class}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-300">
                            {r.length_m.toFixed(0)} m
                          </td>
                          <td className="px-4 py-2 font-medium text-slate-300">{r.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-100">Critical Facilities</h2>
                    <Database className="w-4 h-4 text-cyan-400" />
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Facility</th>
                        <th className="px-4 py-2.5 font-medium">Type</th>
                        <th className="px-4 py-2.5 font-medium">Coordinates</th>
                        <th className="px-4 py-2.5 font-medium text-right">Capacity</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {data.facilities.map((f) => (
                        <tr key={f.id}>
                          <td className="px-4 py-2 text-slate-200">{f.name}</td>
                          <td className="px-4 py-2 text-slate-400">{f.facility_type}</td>
                          <td className="px-4 py-2 font-mono tabular-nums text-slate-300">
                            {f.lat.toFixed(4)}, {f.lon.toFixed(4)}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-300">
                            {f.capacity ?? '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {activeView === 'resources' && (
              <section className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-100">
                    Configured Emergency Resource Inventory
                  </h2>
                  <Truck className="w-4 h-4 text-emerald-400" />
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Asset</th>
                      <th className="px-4 py-2.5 font-medium">Base Location</th>
                      <th className="px-4 py-2.5 font-medium text-right">Units</th>
                      <th className="px-4 py-2.5 font-medium text-right">Capacity / Unit</th>
                      <th className="px-4 py-2.5 font-medium text-right">Speed</th>
                      <th className="px-4 py-2.5 font-medium">Mobility Mode</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {data.resources.map((res) => (
                      <tr key={res.id}>
                        <td className="px-4 py-2.5 font-medium text-slate-100">{res.name}</td>
                        <td className="px-4 py-2.5 text-slate-300">{res.base_name}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-cyan-300">
                          {res.count}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-300">
                          {res.capacity_people_per_unit}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-300">
                          {res.speed_kmh} km/h
                        </td>
                        <td className="px-4 py-2.5 text-slate-400">
                          {res.water_capable ? 'Amphibious / Water' : 'Road Network'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
