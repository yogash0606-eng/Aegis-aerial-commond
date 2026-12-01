import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { runDamageAndChangeAssessment } from './damageAssessment.ts';
import { runPerceptionAndTracking } from './perception.ts';
import type { IngestedScenarioData } from '../types/disaster.ts';

export interface HostStrideBenchmark {
  frame_stride: number;
  total_frames: number;
  processed_frames: number;
  raw_detections: number;
  unique_tracked_objects: number;
  deduplication_reduction_pct: number;
  total_elapsed_ms: number;
  mean_frame_ms: number;
  effective_stream_fps: number;
  damage_macro_f1: number;
}

export interface JetsonTargetProfile {
  hardware: string;
  model: string;
  precision: string;
  imgsz: number;
  batch_size: number;
  recommended_stride: number;
  export_command: string;
  notes: string;
}

export interface EdgeBenchmarkReport {
  scenario_id: string;
  measurement_kind: 'HOST_CPU_MEASURED_SYNTHETIC_STREAM';
  node_version: string;
  platform: string;
  cpu_model: string;
  cpu_cores: number;
  cuda_available_in_container: boolean;
  measured_strides: HostStrideBenchmark[];
  jetson_deployment_profiles: JetsonTargetProfile[];
}

export function runHostEdgeBenchmark(
  ingested: IngestedScenarioData,
  strides: number[] = [1, 2, 4]
): EdgeBenchmarkReport {
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model ?? 'x86_64/ARM Host CPU';

  const measured_strides: HostStrideBenchmark[] = strides.map((stride) => {
    const t0 = performance.now();
    const perception = runPerceptionAndTracking(ingested, { frameStride: stride });
    const damage = runDamageAndChangeAssessment(ingested, perception.track_summaries);
    const totalMs = Math.max(0.05, performance.now() - t0);
    const meanFrameMs = totalMs / Math.max(1, perception.processed_frames);
    const effectiveStreamFps =
      (perception.total_frames / (totalMs / 1000)) || 0;

    return {
      frame_stride: stride,
      total_frames: perception.total_frames,
      processed_frames: perception.processed_frames,
      raw_detections: perception.raw_detection_count,
      unique_tracked_objects: perception.unique_tracked_objects,
      deduplication_reduction_pct: perception.deduplication_reduction_pct,
      total_elapsed_ms: Number(totalMs.toFixed(2)),
      mean_frame_ms: Number(meanFrameMs.toFixed(3)),
      effective_stream_fps: Number(effectiveStreamFps.toFixed(1)),
      damage_macro_f1: damage.confusion_matrix.macro_f1,
    };
  });

  return {
    scenario_id: ingested.scenario.scenario_id,
    measurement_kind: 'HOST_CPU_MEASURED_SYNTHETIC_STREAM',
    node_version: process.version,
    platform: `${process.platform}/${process.arch}`,
    cpu_model: cpuModel,
    cpu_cores: cpus.length,
    cuda_available_in_container: false,
    measured_strides,
    jetson_deployment_profiles: [
      {
        hardware: 'NVIDIA Jetson Orin Nano (8GB / 15W)',
        model: 'YOLO11s + ByteTrack + xBD Siamese-ChangeNet',
        precision: 'TensorRT FP16',
        imgsz: 640,
        batch_size: 4,
        recommended_stride: 2,
        export_command:
          'yolo export model=yolo11s.pt format=engine half=True imgsz=640 workspace=4',
        notes:
          'Target export command for onboard UAV companion computer; execute on Jetson JetPack 6.x host.',
      },
      {
        hardware: 'NVIDIA Jetson Xavier NX (20W)',
        model: 'YOLO11s-VisDrone-Disaster',
        precision: 'TensorRT INT8 (PTQ Calibration)',
        imgsz: 640,
        batch_size: 4,
        recommended_stride: 2,
        export_command:
          'trtexec --onnx=yolo11s_disaster.onnx --saveEngine=yolo11s_int8.engine --int8 --calib=uav_calib.cache',
        notes:
          'Calibration cache requires >= 250 representative nadir/oblique coastal UAV frames.',
      },
    ],
  };
}
