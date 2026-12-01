# NVIDIA Jetson Edge Deployment Guide

This guide covers deploying the onboard perception, ByteTrack deduplication, and 3D ray-DEM georeferencing pipeline onto NVIDIA Jetson-class UAV companion computers (**Jetson Orin Nano 8GB**, **Jetson Orin NX**, or **Jetson Xavier NX**) running JetPack 6.x (`L4T R36+`).

---

## 1. Host vs. Onboard Container Execution Model

- **Container Runtime Verification (This Sandbox):**
  - Runs CPU-only downstream benchmarks via `python3 -m disaster_ai.perception.benchmark_edge --frames 180` (`active_backend: python-stdlib-cpu-baseline`, `cuda_available: false`).
  - Measured local CPU host throughput for tracking (`ByteTracker`) + 3D ray-DEM georeferencing + 16x16 xBD change scoring across `180` frames: **`150.55 ms` total (`0.836 ms/frame`)** in Python (`1,195.6` downstream FPS) and **`27.74 ms` total (`0.154 ms/frame`)** in Node.js TypeScript.
- **Onboard Jetson GPU Execution:**
  - Deep CNN inference (`YOLO11s-VisDrone-Disaster` + `xBD Siamese-ChangeNet`) requires ONNX Runtime GPU or TensorRT FP16/INT8 engines built directly on the target Jetson device.

---

## 2. Exporting Models to ONNX & TensorRT FP16 / INT8

Run the following on the target Jetson after installing `ultralytics`, `onnxruntime-gpu`, and TensorRT:

### Step A: Lock Maximum Power & Clocks
```bash
sudo nvpmodel -m 0
sudo jetson_clocks
```

### Step B: Export YOLO11s to ONNX (Dynamic or Static Batch=4)
Implemented in `python/disaster_ai/perception/detector.py` (`YoloDisasterDetector.export_onnx` & `export_tensorrt`):

```bash
yolo export model=yolo11s.pt format=onnx imgsz=640 half=True opset=17 simplify=True
```

### Step C: Build FP16 TensorRT Engine (Recommended Default)
```bash
trtexec \
  --onnx=yolo11s.onnx \
  --saveEngine=yolo11s_fp16_b4.engine \
  --fp16 \
  --minShapes=images:1x3x640x640 \
  --optShapes=images:4x3x640x640 \
  --maxShapes=images:4x3x640x640 \
  --memPoolSize=workspace:4096
```

### Step D: Optional INT8 Post-Training Quantization (Xavier NX / Tight Thermal Envelopes)
Collect `>= 250` representative nadir and oblique coastal UAV frames for entropy calibration (`IInt8EntropyCalibrator2`) so small `person` and flooded-shoulder boundaries do not degrade:

```bash
trtexec \
  --onnx=yolo11s.onnx \
  --saveEngine=yolo11s_int8_b4.engine \
  --int8 \
  --calib=uav_coastal_calib.cache \
  --memPoolSize=workspace:4096
```

---

## 3. Adaptive Frame-Skipping & Batching Policy

Measured recall vs. compute latency from `runHostEdgeBenchmark()` on a 6.0 Hz coastal orbit:

| Policy | Processed Frames | Unique Tracked Objects | Elapsed (Host CPU Downstream) | Trade-off |
| :--- | :---: | :---: | :---: | :--- |
| `frame_stride = 1` | `180 / 180` | **88** | `27.74 ms` TS / `150.55 ms` Py | Full recall; default for SAR rescue passes |
| `frame_stride = 2` | `90 / 180` | **67** (`-23.9%` track coverage) | `21.96 ms` TS / `80.15 ms` Py | Optimal compute/recall balance under thermal throttling |
| `frame_stride = 4` | `45 / 180` | **41** (`-53.4%` recall drop) | `3.90 ms` TS / `36.41 ms` Py | **Emergency battery-saver only**; loses fast/small targets |

**Operational Rule:** Use `batch_size = 4` with `frame_stride = 1` when Jetson GPU thermal headroom `< 78 C`, stepping automatically to `frame_stride = 2` above `82 C`. Never exceed `frame_stride = 2` during active `person`-search passes.

---

## 4. Telemetry Synchronization on Jetson

1. Ingest MAVLink `GLOBAL_POSITION_INT` + `MOUNT_ORIENTATION` over `/dev/ttyACM0` (`pymavlink`) alongside CSI/RTSP video frames.
2. Timestamp every hardware-triggered frame in monotonic UTC and run linear spatial + unwrapped angular interpolation (`georeferencing/projector.py` / `mathGeo.ts`) at exact frame capture time rather than nearest-second telemetry polling.
3. Publish only deduplicated GeoJSON track deltas + critical bounding-box crops over low-bandwidth tactical radio (LTE/Starlink/LoRa-Mesh) to the Command Dashboard.
