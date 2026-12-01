import type { DetectionRecord } from '../types/disaster.ts';

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  name: string;
  crs: { type: 'name'; properties: { name: string } };
  features: Array<{
    type: 'Feature';
    geometry: {
      type: 'Point';
      coordinates: [number, number];
    };
    properties: {
      id: string;
      class: DetectionRecord['class'];
      confidence: number;
      bbox_px: [number, number, number, number];
      latitude: number;
      longitude: number;
      timestamp: string;
      frame_id: number;
      track_id: number;
      damage_level: DetectionRecord['damage_level'];
      source: DetectionRecord['source'];
      georef_error_estimate: number | null;
      zone_id: string | null;
    };
  }>;
}

export function detectionsToGeoJson(
  detections: DetectionRecord[],
  collectionName = 'aegis_detections'
): GeoJsonFeatureCollection {
  return {
    type: 'FeatureCollection',
    name: collectionName,
    crs: {
      type: 'name',
      properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' },
    },
    features: detections.map((d) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [d.longitude, d.latitude],
      },
      properties: {
        id: d.id,
        class: d.class,
        confidence: d.confidence,
        bbox_px: d.bbox_px,
        latitude: d.latitude,
        longitude: d.longitude,
        timestamp: d.timestamp,
        frame_id: d.frame_id,
        track_id: d.track_id,
        damage_level: d.damage_level,
        source: d.source,
        georef_error_estimate: d.georef_error_estimate_m,
        zone_id: d.zone_id ?? null,
      },
    })),
  };
}

export const CSV_DETECTION_COLUMNS = [
  'id',
  'class',
  'confidence',
  'bbox_px',
  'latitude',
  'longitude',
  'timestamp',
  'frame_id',
  'track_id',
  'damage_level',
  'source',
  'georef_error_estimate',
] as const;

export function detectionsToCsv(detections: DetectionRecord[]): string {
  const header = CSV_DETECTION_COLUMNS.join(',');
  const rows = detections.map((d) => {
    const bboxStr = `"(${d.bbox_px.join(',')})"`;
    return [
      d.id,
      d.class,
      d.confidence.toFixed(3),
      bboxStr,
      d.latitude.toFixed(7),
      d.longitude.toFixed(7),
      d.timestamp,
      String(d.frame_id),
      String(d.track_id),
      d.damage_level,
      d.source,
      d.georef_error_estimate_m !== null ? d.georef_error_estimate_m.toFixed(2) : '',
    ].join(',');
  });
  return [header, ...rows].join('\n');
}
