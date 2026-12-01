# Aegis Aerial Command — Agentic AI Disaster Assessment & Emergency Response

An integrated, offline-first prototype combining **multi-source disaster ingestion**, **YOLO11 + ByteTrack object deduplication**, **3D ray-DEM georeferencing**, **pre/post xBD 4-class change detection**, **OpenStreetMap road-network spatial reasoning**, **6 cooperating AI agents (Gemini 4 Hydrogen + deterministic fallback)**, and an **interactive Leaflet Operations Map with sub-200 ms What-If re-planning**.

---

## System Architecture

```mermaid
flowchart LR
  subgraph INGEST["1. Multi-Source Ingestion (Offline-First)"]
    UAV["UAV Video + Pose Log\n(SRT / CSV / MAVLink)"]
    SAT["Pre/Post Satellite Tiles\n(+ Sentinel-1 SAR / PRISMA Stubs)"]
    GEO["OSM Road Graph + Facilities\n+ Population Grid + Fleet Config"]
  end

  subgraph VISION["2. Perception & 3D Georeferencing"]
    DET["YOLO11s / Synthetic Stream\n5 Disaster Classes"]
    TRK["Two-Stage ByteTrack\n+ Camera Motion Compensation\n183 -> 88 Unique Tracks (-51.9%)"]
    RAY["Brown-Conrady Undistort\n-> ENU Rotation -> Ray-DEM\n2.72 m Mean Error (<= 10 m)"]
    DMG["xBD 4-Class Change Detector\nGradient Edge Loss + NDWI\n82.8% Acc / 0.881 Macro-F1"]
  end

  subgraph SPATIAL["3. Spatial Graph & 6-Agent Core"]
    OSM["Penalized Road Dijkstra\nFlags Water-Isolated Zones (Z-03)"]
    OPT["Resource Dispatch Optimizer\n11/11 Units · 3.30 min Mean ETA (-35.3%)"]
    AGT["6 Cooperating AI Agents\nGemini 4 Hydrogen / Rule Fallback\n+ Strict Entity-ID Grounding"]
  end

  subgraph UI["4. Operations Command & Exports"]
    MAP["Interactive Leaflet Map\n+ Live What-If (<150 ms HTTP)"]
    SIT["Situation Report (.md / Print)\n+ GeoJSON & CSV Downloads"]
  end

  UAV --> DET --> TRK --> RAY --> OPT
  SAT --> DMG --> AGT
  GEO --> OSM --> OPT --> AGT
  RAY --> OSM
  AGT --> MAP
  OPT --> MAP
  AGT --> SIT
```

---

## Quick Start (Single Command)

### 1. Run the Full Stack & Operations Dashboard
```bash
make demo
```
Starts the Express + Vite full-stack server on **`http://localhost:3000`** with all offline bundled data loaded automatically (`coastal_surge_alpha` — Galveston Harbor Corridor).

> **Optional LLM Provider:** Set `GEMINI_API_KEY` in the environment to enable live `@google/genai` (`gemini-4-hydrogen`) executive synthesis. With no API key (or during network outage), the deterministic rule-based orchestrator operates at 100% capability with identical grounding checks.

### 2. Run All Automated Tests (TypeScript + Python 3.11)
```bash
make test
```
Executes both the Node.js TypeScript test suite (`npx tsx --test tests/*.test.ts`) and the Python 3.11 module test suite (`python3 -m unittest discover -s python/tests -p "test_*.py" -v`).

### 3. Run the Python Edge Benchmark CLI
```bash
PYTHONPATH=python python3 -m disaster_ai.perception.benchmark_edge --frames 180
```

### 4. Containerized Deployment
```bash
docker compose up --build
```

---

## Measured Verification Summary

All numbers below come directly from executed benchmarks and automated tests in this repository. Synthetic UAV and tile data are explicitly labeled (`is_synthetic: true`, `SYNTHETIC_WORLDPOP_PROXY`, `seed=42`).

| Subsystem | Observed Measurement | Threshold / Note |
| :--- | :--- | :--- |
| **UAV ByteTrack Deduplication** | `183` raw detections consolidated to **`88` unique objects (`-51.9%`)** across `180` frames | Eliminates repeated counts across overlapping video passes |
| **3D Ray-DEM Georeferencing** | **Mean `2.717 m`, P90 `4.572 m`, RMSE `3.103 m`** (noisy flight); **`0.001 m`** zero-noise exact | **PASS** `<= 10.0 m` operational target across nadir to `35 deg` oblique |
| **Pre/Post xBD Damage Classifier** | **`82.8%` overall accuracy, `0.881` macro-F1** across `29` synthetic coastal tile pairs | Covers `no_damage`, `minor`, `major`, `destroyed` |
| **OSM Graph & Dispatch Optimizer** | **`Z-03` road-isolated (`water_only`)**, `11/11` units deployed, **`3.30 min` mean ETA (`-35.3%` vs `5.10 min` baseline)** | Routes `RES-BOAT-01` via water corridor when `RD-10`/`RD-14` are flooded |
| **6-Agent Tool-Grounding** | `12` verified entities cited, `0` fabricated claims accepted; rejects unknown `Z-99` / `RD-99` IDs | Decomposed weights (`0.34/0.28/0.22/0.16`) + `"Why Not"` tables |
| **Live What-If Re-Planning** | **`36.93 ms` engine / `136.03 ms` live HTTP roundtrip** (`POST /api/scenarios/:id/spatial-plan`) | **PASS** `< 250 ms` interactive SLA; blocking `RD-04` isolates `Z-05` immediately |
| **Host CPU Edge Stride Benchmark** | `stride=1`: `27.74 ms` (TS) / `150.55 ms` (Python); `stride=2`: `21.96 ms` (TS) / `80.15 ms` (Python) | Measures ByteTrack + ray georef + change scoring on host CPU (`cuda: false`) |

---

## REST API Endpoints

- `GET /api/health` — Server status & Gemini configuration check
- `GET /api/scenarios/:id/ingest` — Bundled region geodata, synthetic UAV telemetry/truth, SAR & hyperspectral stubs
- `GET /api/scenarios/:id/perception?stride=1` — Frame detections, ByteTrack deduplicated summaries & effective FPS
- `GET /api/scenarios/:id/georef-eval` — Noisy vs zero-noise error stats, altitude sweep, and off-nadir sensitivity
- `GET /api/scenarios/:id/damage` — Pre/post 4-class change assessments, zone severity, and confusion matrix
- `GET /api/scenarios/:id/spatial-plan` / `POST /api/scenarios/:id/spatial-plan` — OSM road graph analysis & dispatch plan (`road_status_overrides`, `resource_count_overrides`)
- `GET /api/scenarios/:id/agents` / `POST /api/scenarios/:id/agents` — 6-agent orchestration (`provider_mode: "gemini" | "deterministic"`, `weight_overrides`)
- `GET /api/scenarios/:id/edge-benchmark` — Host CPU measured stride benchmarks & Jetson TensorRT deployment specs
- `GET /api/scenarios/:id/export/geojson` — Standard RFC 7946 `FeatureCollection`
- `GET /api/scenarios/:id/export/csv` — Flat tabular detection & tracking export
- `GET /api/scenarios/:id/export/report` — Downloadable Markdown Situation Report (`_sitrep.md`)

---

## Real-World Dataset Integration & Offline Strategy

To avoid runtime internet dependence, `coastal_surge_alpha` ships bundled under `/data/sample_coastal_corridor/` and `/config/`. To ingest full public disaster datasets locally prior to field deployment, use:

```bash
python3 data/download_datasets.py --list
```
Prepared recipes cover **xBD / xView2**, **RescueNet**, **FloodNet**, **VisDrone**, **UAVid**, **AIDER**, **WorldPop / GHSL**, and **OpenStreetMap Geofabrik extracts**.

---

## Key Documentation

- [NVIDIA Jetson TensorRT & ONNX Deployment Guide](docs/JETSON_DEPLOYMENT.md)
- [Model Cards (YOLO11+ByteTrack, xBD ChangeNet, 6-Agent Grounding)](docs/MODEL_CARDS.md)
- [3-Minute Live Competition Demo Script](docs/DEMO_SCRIPT.md)
- [One-Page Competition Judging Checklist](docs/JUDGING_CHECKLIST.md)

---

## Limitations & Future Work

1. **Multi-Sensor All-Weather Fusion (SAR & Hyperspectral):** Interfaces for **Sentinel-1 IW GRD VV backscatter (`-17.5 dB` flood threshold)** and **PRISMA L2D (`239` bands, `400–2500 nm`)** are typed and stubbed in ingestion; activating them with `rasterio`/`asf_search` removes hurricane cloud-deck blind spots.
2. **On-Device GPU Weights:** The container environment executes without CUDA/TensorRT; onboard YOLO11s FP16/INT8 engines must be compiled directly on target Jetson hardware per `docs/JETSON_DEPLOYMENT.md`.
3. **Structural & Dynamic Hydrodynamics:** Road penalties currently apply static multipliers (`2.25x` degraded, impassable `flooded`/`blocked`) rather than dynamic bridge tonnage limits or Storm Surge Depth vs. vehicle wading clearance.
4. **Live RTSP & Multi-UAV Swarm Tasking:** Extending single-orbit UAV ingestion to chunked RTSP streams and cooperative multi-drone auctioned search corridors.
