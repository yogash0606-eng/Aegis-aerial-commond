export type ObjectClass =
  | 'person'
  | 'vehicle'
  | 'building'
  | 'flooded_area'
  | 'blocked_road';

export type DamageLevel = 'no_damage' | 'minor' | 'major' | 'destroyed';

export type ImagerySource = 'UAV' | 'satellite';

export interface CameraDistortion {
  k1: number;
  k2: number;
  p1: number;
  p2: number;
  k3: number;
}

export interface CameraIntrinsics {
  sensor_id: string;
  width_px: number;
  height_px: number;
  fx: number;
  fy: number;
  cx: number;
  cy: number;
  distortion: CameraDistortion;
}

export interface TelemetrySample {
  frame_id: number;
  timestamp: string;
  elapsed_s: number;
  lat: number;
  lon: number;
  alt_msl_m: number;
  alt_agl_m: number;
  yaw_deg: number;
  pitch_deg: number; // gimbal pitch relative to horizontal (-90 = nadir, 0 = horizon)
  roll_deg: number;
  source_format: 'SRT' | 'CSV' | 'MAVLink' | 'SYNTHETIC_GT';
}

export interface GroundTruthObject {
  gt_id: string;
  zone_id: string;
  object_class: ObjectClass;
  damage_level: DamageLevel;
  lat: number;
  lon: number;
  elev_msl_m: number;
  width_m: number;
  length_m: number;
  height_m: number;
  is_synthetic: true;
}

export interface SyntheticFrameObservation {
  frame_id: number;
  timestamp: string;
  gt_id: string;
  object_class: ObjectClass;
  damage_level: DamageLevel;
  bbox_px: [number, number, number, number]; // [x1, y1, x2, y2]
  centroid_px: [number, number]; // [u, v]
  gt_lat: number;
  gt_lon: number;
  gt_elev_msl_m: number;
  off_nadir_deg: number;
  slant_range_m: number;
}

export interface SyntheticScenarioBundle {
  scenario_id: string;
  seed: number;
  is_synthetic: true;
  datum_elev_m: number;
  camera: CameraIntrinsics;
  gt_telemetry: TelemetrySample[];
  noisy_telemetry: TelemetrySample[];
  ground_truth_objects: GroundTruthObject[];
  frame_observations: SyntheticFrameObservation[];
  srt_content: string;
  csv_content: string;
}

export interface DetectionRecord {
  id: string;
  class: ObjectClass;
  confidence: number;
  bbox_px: [number, number, number, number];
  latitude: number;
  longitude: number;
  timestamp: string;
  frame_id: number;
  track_id: number;
  damage_level: DamageLevel;
  source: ImagerySource;
  georef_error_estimate_m: number | null;
  zone_id?: string;
}

export interface ResourceAsset {
  id: string;
  name: string;
  type: 'rescue_boat' | 'ambulance' | 'usar_team' | 'medical_team' | 'supply_truck';
  count: number;
  capacity_people_per_unit: number;
  speed_kmh: number;
  water_capable: boolean;
  road_required: boolean;
  base_facility_id: string;
  base_name: string;
  base_lat: number;
  base_lon: number;
  supplies: string[];
}

export interface FacilityFeature {
  id: string;
  name: string;
  facility_type: 'hospital' | 'shelter' | 'fire_station' | 'boat_depot';
  lat: number;
  lon: number;
  capacity?: number;
}

export interface RoadSegment {
  id: string;
  name: string;
  road_class: 'primary' | 'secondary' | 'residential' | 'bridge';
  is_bridge: boolean;
  length_m: number;
  speed_kmh: number;
  status: 'open' | 'degraded' | 'flooded' | 'blocked';
  coordinates: [number, number][]; // [lon, lat] GeoJSON order
}

export interface PopulationCell {
  cell_id: string;
  lat: number;
  lon: number;
  population: number;
  elderly_ratio: number;
  source_label: 'SYNTHETIC_WORLDPOP_PROXY' | 'WORLDPOP_100M';
}

export interface ZoneConfig {
  id: string;
  name: string;
  center_lat: number;
  center_lon: number;
  radius_m: number;
  vulnerability_index: number;
  time_criticality: number;
}

export interface ScenarioConfig {
  scenario_id: string;
  title: string;
  disaster_type: string;
  region: {
    name: string;
    center_lat: number;
    center_lon: number;
    datum_elev_m: number;
    utm_epsg: string;
  };
  data_paths: {
    osm_roads: string;
    facilities: string;
    population_grid: string;
    resources: string;
  };
  uav_flight: {
    uav_id: string;
    seed: number;
    frame_count: number;
    fps: number;
    nominal_agl_m: number;
    nominal_off_nadir_deg: number;
    start_time_iso: string;
    noise_profile: {
      gnss_sigma_m: number;
      alt_sigma_m: number;
      yaw_sigma_deg: number;
      pitch_sigma_deg: number;
      roll_sigma_deg: number;
    };
  };
  zones: ZoneConfig[];
}

export interface SarBackscatterLayerStub {
  sensor: 'Sentinel-1_IW_GRD';
  polarization: 'VV' | 'VH';
  acquisition_time: string;
  crs: string;
  flood_threshold_db: number;
  status: 'STUB_INTERFACE_READY';
  note: string;
}

export interface HyperspectralMaterialLayerStub {
  sensor: 'PRISMA_L2D' | 'EnMAP_L2A';
  spectral_bands: number;
  wavelength_range_nm: [number, number];
  target_indices: string[];
  status: 'STUB_INTERFACE_READY';
  note: string;
}

export interface IngestedScenarioData {
  scenario: ScenarioConfig;
  default_config: Record<string, unknown>;
  roads: RoadSegment[];
  facilities: FacilityFeature[];
  population_grid: PopulationCell[];
  resources: ResourceAsset[];
  synthetic_uav: SyntheticScenarioBundle;
  sensor_stubs: {
    sar: SarBackscatterLayerStub;
    hyperspectral: HyperspectralMaterialLayerStub;
  };
}
