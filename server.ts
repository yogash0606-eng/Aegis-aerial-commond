import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { ingestScenario } from './src/engine/ingestion.ts';
import { runPerceptionAndTracking } from './src/engine/perception.ts';
import { detectionsToCsv, detectionsToGeoJson } from './src/engine/exports.ts';
import { evaluateGeoreferencing } from './src/engine/georefEval.ts';
import { runDamageAndChangeAssessment } from './src/engine/damageAssessment.ts';
import { optimizeResourceAllocation } from './src/engine/resourcePlanning.ts';
import { runSpatialAnalysis, type RoadStatus } from './src/engine/spatial.ts';
import {
  runAgentOrchestration,
  type AgentProviderMode,
  type PriorityWeights,
} from './src/engine/agents.ts';
import { generateSituationReport } from './src/engine/situationReport.ts';
import { runHostEdgeBenchmark } from './src/engine/edgeBenchmark.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      milestone: 'M8',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.get('/api/scenarios/:id/ingest', (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const data = ingestScenario(process.cwd(), scenarioId);
      res.json({
        scenario: data.scenario,
        roads: data.roads,
        facilities: data.facilities,
        population_grid: data.population_grid,
        resources: data.resources,
        sensor_stubs: data.sensor_stubs,
        synthetic_uav: {
          scenario_id: data.synthetic_uav.scenario_id,
          seed: data.synthetic_uav.seed,
          is_synthetic: data.synthetic_uav.is_synthetic,
          datum_elev_m: data.synthetic_uav.datum_elev_m,
          camera: data.synthetic_uav.camera,
          gt_telemetry: data.synthetic_uav.gt_telemetry,
          noisy_telemetry: data.synthetic_uav.noisy_telemetry,
          ground_truth_objects: data.synthetic_uav.ground_truth_objects,
          frame_observations_count: data.synthetic_uav.frame_observations.length,
          frame_observations_sample: data.synthetic_uav.frame_observations.slice(0, 25),
        },
      });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Failed to ingest scenario',
      });
    }
  });

  app.get('/api/scenarios/:id/perception', (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const stride = Number(req.query.stride ?? 1);
      const conf = Number(req.query.conf ?? 0.35);
      const data = ingestScenario(process.cwd(), scenarioId);
      const perception = runPerceptionAndTracking(data, {
        frameStride: Number.isFinite(stride) ? stride : 1,
        confidenceThreshold: Number.isFinite(conf) ? conf : 0.35,
      });
      res.json(perception);
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Perception pipeline failed',
      });
    }
  });

  app.get('/api/scenarios/:id/export/geojson', (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const data = ingestScenario(process.cwd(), scenarioId);
      const perception = runPerceptionAndTracking(data);
      const geojson = detectionsToGeoJson(perception.detections, `${scenarioId}_detections`);
      res.setHeader('Content-Type', 'application/geo+json');
      res.setHeader('Content-Disposition', `attachment; filename="${scenarioId}_detections.geojson"`);
      res.send(JSON.stringify(geojson, null, 2));
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });

  app.get('/api/scenarios/:id/export/csv', (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const data = ingestScenario(process.cwd(), scenarioId);
      const perception = runPerceptionAndTracking(data);
      const csv = detectionsToCsv(perception.detections);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${scenarioId}_detections.csv"`);
      res.send(csv);
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });

  app.get('/api/scenarios/:id/georef-eval', (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const data = ingestScenario(process.cwd(), scenarioId);
      const report = evaluateGeoreferencing(data);
      res.json(report);
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });

  app.get('/api/scenarios/:id/damage', (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const data = ingestScenario(process.cwd(), scenarioId);
      const perception = runPerceptionAndTracking(data);
      const report = runDamageAndChangeAssessment(data, perception.track_summaries);
      res.json(report);
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });

  app.get('/api/scenarios/:id/spatial-plan', (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const data = ingestScenario(process.cwd(), scenarioId);
      const perception = runPerceptionAndTracking(data);
      const damage = runDamageAndChangeAssessment(data, perception.track_summaries);
      const spatial = runSpatialAnalysis(data);
      const resource_plan = optimizeResourceAllocation(data, spatial, damage, perception);
      res.json({ spatial, resource_plan });
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });

  app.post('/api/scenarios/:id/spatial-plan', (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const body = (req.body ?? {}) as {
        road_status_overrides?: Record<string, RoadStatus>;
        resource_count_overrides?: Record<string, number>;
      };
      const data = ingestScenario(process.cwd(), scenarioId);
      const perception = runPerceptionAndTracking(data);
      const damage = runDamageAndChangeAssessment(data, perception.track_summaries);
      const spatial = runSpatialAnalysis(data, {
        road_status_overrides: body.road_status_overrides,
      });
      const resource_plan = optimizeResourceAllocation(data, spatial, damage, perception, {
        resource_count_overrides: body.resource_count_overrides,
      });
      res.json({ spatial, resource_plan });
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });

  app.get('/api/scenarios/:id/agents', async (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const data = ingestScenario(process.cwd(), scenarioId);
      const perception = runPerceptionAndTracking(data);
      const damage = runDamageAndChangeAssessment(data, perception.track_summaries);
      const spatial = runSpatialAnalysis(data);
      const resourcePlan = optimizeResourceAllocation(data, spatial, damage, perception);
      const report = await runAgentOrchestration(
        { ingested: data, perception, damage, spatial, resourcePlan },
        { provider: 'deterministic' }
      );
      res.json(report);
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });

  app.post('/api/scenarios/:id/agents', async (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const body = (req.body ?? {}) as {
        provider_mode?: AgentProviderMode;
        road_status_overrides?: Record<string, RoadStatus>;
        resource_count_overrides?: Record<string, number>;
        weight_overrides?: Partial<PriorityWeights>;
      };
      const data = ingestScenario(process.cwd(), scenarioId);
      const perception = runPerceptionAndTracking(data);
      const damage = runDamageAndChangeAssessment(data, perception.track_summaries);
      const spatial = runSpatialAnalysis(data, {
        road_status_overrides: body.road_status_overrides,
      });
      const resourcePlan = optimizeResourceAllocation(data, spatial, damage, perception, {
        resource_count_overrides: body.resource_count_overrides,
      });
      const report = await runAgentOrchestration(
        { ingested: data, perception, damage, spatial, resourcePlan },
        {
          provider: body.provider_mode ?? 'deterministic',
          weights: body.weight_overrides,
        }
      );
      res.json(report);
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });

  app.get('/api/scenarios/:id/export/report', async (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const data = ingestScenario(process.cwd(), scenarioId);
      const perception = runPerceptionAndTracking(data);
      const georefEval = evaluateGeoreferencing(data);
      const damage = runDamageAndChangeAssessment(data, perception.track_summaries);
      const spatial = runSpatialAnalysis(data);
      const resourcePlan = optimizeResourceAllocation(data, spatial, damage, perception);
      const agents = await runAgentOrchestration(
        { ingested: data, perception, damage, spatial, resourcePlan },
        { provider: 'deterministic' }
      );
      const bundle = generateSituationReport({
        ingested: data,
        perception,
        georefEval,
        damage,
        spatial,
        resourcePlan,
        agents,
      });
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${scenarioId}_sitrep.md"`);
      res.send(bundle.markdown);
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });

  app.get('/api/scenarios/:id/edge-benchmark', (req, res) => {
    try {
      const scenarioId = req.params.id || 'coastal_surge_alpha';
      const data = ingestScenario(process.cwd(), scenarioId);
      const report = runHostEdgeBenchmark(data, [1, 2, 4]);
      res.json(report);
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });

  const distPath = path.resolve(__dirname, 'dist');
  const serveProductionDist =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distPath));

  if (!serveProductionDist) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Aegis Aerial Command server listening on http://localhost:${PORT}`);
  });
}

startServer();
