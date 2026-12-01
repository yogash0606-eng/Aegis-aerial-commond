import fs from 'fs';
import path from 'path';
import * as yaml from 'js-yaml';
import type {
  CameraIntrinsics,
  FacilityFeature,
  HyperspectralMaterialLayerStub,
  IngestedScenarioData,
  PopulationCell,
  ResourceAsset,
  RoadSegment,
  SarBackscatterLayerStub,
  ScenarioConfig,
  TelemetrySample,
} from '../types/disaster.ts';
import { haversineMeters } from './mathGeo.ts';
import { generateSyntheticUavScenario } from './syntheticGenerator.ts';

export function parseCsvTelemetry(csvContent: string): TelemetrySample[] {
  const lines = csvContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const header = lines[0].split(',').map((h) => h.trim());
  const idx = (name: string) => header.indexOf(name);

  return lines.slice(1).map((line) => {
    const cols = line.split(',').map((c) => c.trim());
    return {
      frame_id: Number(cols[idx('frame_id')]),
      timestamp: cols[idx('timestamp')],
      elapsed_s: Number(cols[idx('elapsed_s')]),
      lat: Number(cols[idx('lat')]),
      lon: Number(cols[idx('lon')]),
      alt_msl_m: Number(cols[idx('alt_msl_m')]),
      alt_agl_m: Number(cols[idx('alt_agl_m')]),
      yaw_deg: Number(cols[idx('yaw_deg')]),
      pitch_deg: Number(cols[idx('pitch_deg')]),
      roll_deg: Number(cols[idx('roll_deg')]),
      source_format: 'CSV',
    };
  });
}

export function parseSrtTelemetry(srtContent: string): TelemetrySample[] {
  const blocks = srtContent.trim().split(/\r?\n\r?\n+/);
  const samples: TelemetrySample[] = [];
  const numTag = (text: string, key: string): number => {
    const match = text.match(new RegExp(`\\[${key}:\\s*([-+]?\\d*\\.?\\d+)\\]`));
    return match ? Number(match[1]) : 0;
  };

  for (const block of blocks) {
    const frameMatch = block.match(/FrameCnt:\s*(\d+),\s*([^\s\r\n]+)/);
    if (!frameMatch) continue;
    const frameId = Number(frameMatch[1]);
    const timestamp = frameMatch[2];
    const timeMatch = block.match(/(\d{2}):(\d{2}):(\d{2}),(\d{3})\s*-->/);
    let elapsedS = 0;
    if (timeMatch) {
      elapsedS =
        Number(timeMatch[1]) * 3600 +
        Number(timeMatch[2]) * 60 +
        Number(timeMatch[3]) +
        Number(timeMatch[4]) / 1000;
    }
    samples.push({
      frame_id: frameId,
      timestamp,
      elapsed_s: Number(elapsedS.toFixed(3)),
      lat: numTag(block, 'latitude'),
      lon: numTag(block, 'longitude'),
      alt_msl_m: numTag(block, 'alt_msl'),
      alt_agl_m: numTag(block, 'alt_agl'),
      yaw_deg: numTag(block, 'yaw'),
      pitch_deg: numTag(block, 'pitch'),
      roll_deg: numTag(block, 'roll'),
      source_format: 'SRT',
    });
  }
  return samples;
}

export function loadGeoJsonRoads(filePath: string): RoadSegment[] {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
    features: Array<{
      properties: {
        id: string;
        name: string;
        road_class: RoadSegment['road_class'];
        is_bridge: boolean;
        speed_kmh: number;
        status: RoadSegment['status'];
      };
      geometry: { coordinates: [number, number][] };
    }>;
  };

  return raw.features.map((f) => {
    const coords = f.geometry.coordinates;
    let lengthM = 0;
    for (let i = 1; i < coords.length; i++) {
      lengthM += haversineMeters(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
    }
    return {
      id: f.properties.id,
      name: f.properties.name,
      road_class: f.properties.road_class,
      is_bridge: f.properties.is_bridge,
      speed_kmh: f.properties.speed_kmh,
      status: f.properties.status,
      length_m: Number(lengthM.toFixed(1)),
      coordinates: coords,
    };
  });
}

export function loadGeoJsonFacilities(filePath: string): FacilityFeature[] {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
    features: Array<{
      properties: {
        id: string;
        name: string;
        facility_type: FacilityFeature['facility_type'];
        capacity?: number;
      };
      geometry: { coordinates: [number, number] };
    }>;
  };

  return raw.features.map((f) => ({
    id: f.properties.id,
    name: f.properties.name,
    facility_type: f.properties.facility_type,
    capacity: f.properties.capacity,
    lon: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
  }));
}

export function loadPopulationGrid(filePath: string): PopulationCell[] {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
    cells: PopulationCell[];
  };
  return raw.cells;
}

export function loadResources(filePath: string): ResourceAsset[] {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
    resources: ResourceAsset[];
  };
  return raw.resources;
}

export function createSarStub(acquisitionIso: string): SarBackscatterLayerStub {
  return {
    sensor: 'Sentinel-1_IW_GRD',
    polarization: 'VV',
    acquisition_time: acquisitionIso,
    crs: 'EPSG:32615',
    flood_threshold_db: -15.5,
    status: 'STUB_INTERFACE_READY',
    note: 'Interface stub ready for Sentinel-1 SAR sigma-0 dB water-extent raster fusion.',
  };
}

export function createHyperspectralStub(): HyperspectralMaterialLayerStub {
  return {
    sensor: 'PRISMA_L2D',
    spectral_bands: 239,
    wavelength_range_nm: [400, 2500],
    target_indices: ['NDWI_flood', 'SWIR_ash_char', 'Roof_material_asbestos_metal'],
    status: 'STUB_INTERFACE_READY',
    note: 'Interface stub ready for hyperspectral material & hazmat debris classification.',
  };
}

export function ingestScenario(
  rootDir = process.cwd(),
  scenarioId = 'coastal_surge_alpha'
): IngestedScenarioData {
  const defaultCfg = yaml.load(
    fs.readFileSync(path.join(rootDir, 'config/default.yaml'), 'utf-8')
  ) as {
    georeferencing: { default_camera: CameraIntrinsics };
    [k: string]: unknown;
  };

  const scenarioCfg = yaml.load(
    fs.readFileSync(path.join(rootDir, `config/scenarios/${scenarioId}.yaml`), 'utf-8')
  ) as ScenarioConfig;

  const roads = loadGeoJsonRoads(path.join(rootDir, scenarioCfg.data_paths.osm_roads));
  const facilities = loadGeoJsonFacilities(path.join(rootDir, scenarioCfg.data_paths.facilities));
  const populationGrid = loadPopulationGrid(
    path.join(rootDir, scenarioCfg.data_paths.population_grid)
  );
  const resources = loadResources(path.join(rootDir, scenarioCfg.data_paths.resources));

  const syntheticUav = generateSyntheticUavScenario(
    scenarioCfg,
    defaultCfg.georeferencing.default_camera
  );

  return {
    scenario: scenarioCfg,
    default_config: defaultCfg,
    roads,
    facilities,
    population_grid: populationGrid,
    resources,
    synthetic_uav: syntheticUav,
    sensor_stubs: {
      sar: createSarStub(scenarioCfg.uav_flight.start_time_iso),
      hyperspectral: createHyperspectralStub(),
    },
  };
}
