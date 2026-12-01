# Model Cards — Aegis Aerial Command

This document details the three core model/reasoning components in Aegis Aerial Command, covering dataset lineage, measured performance on our deterministic synthetic benchmark, and known operational failure modes.

---

## Model Card 1: Aerial Disaster Object Detector & ByteTrack Deduplicator

- **Architecture:** Ultralytics **YOLO11s** (`imgsz=640`, FP16/ONNX/TensorRT exportable via `python/disaster_ai/perception/detector.py`) paired with **two-stage ByteTrack + camera-shift motion compensation** (`src/engine/tracker.ts`, `python/disaster_ai/perception/tracker.py`).
- **Target Classes (5):** `person`, `vehicle`, `building`, `flooded_area`, `blocked_road`.
- **Training / Adaptation Lineage:** Designed for fine-tuning on **VisDrone2019-DET/VID**, **AIDER** (Aerial Image Dataset for Emergency Response Applications), and **RescueNet** via `data/download_datasets.py`.
- **Measured Benchmark (Synthetic 180-Frame Coastal Orbit, `seed=42`):**
  - Raw detections consolidated: **`183` -> `88` unique tracked objects** (`-51.9%` duplicate inflation eliminated).
  - Two-stage low-confidence track recovery (`0.22–0.45`) prevents ID fragmentation during brief smoke or oblique gimbal occlusion.
- **Limitations & Failure Modes:**
  - *Specular Water Glare:* Sun glint on choppy surge water can trigger transient false-positive `vehicle` or `person` proposals unless filtered by temporal persistence (`frame_span >= 2`).
  - *Dense Canopy / Roofline Occlusion:* Small targets (`person`) beneath overhanging oak canopy or collapsed timber require nadir passes or thermal LWIR fusion.
  - *Aggressive Stride Loss:* Skipping frames (`frame_stride = 4` at `6 Hz`) drops unique tracked objects from `88` to `41`.

---

## Model Card 2: xBD Pre/Post Building & Road Change Classifier

- **Architecture:** Multi-temporal **Siamese ChangeNet + NDWI Spectral Flood Proxy** (`src/engine/damageAssessment.ts`, `python/disaster_ai/perception/damage_classifier.py`).
- **Output Taxonomy (xBD / xView2 4-Class Scale):** `no_damage`, `minor`, `major`, `destroyed`.
- **Input Pairs:** Orthorectified pre-disaster and post-disaster `64x64` tile crops scored across four engineered/latent features:
  1. `l1_radiometric_delta` (radiometric reflectance shift)
  2. `edge_loss_ratio` (cosine gradient-coherence structural edge loss)
  3. `flood_ndwi_proxy` (`(0.5*G + B - 1.5*R) / (R + G + B + 1)` water inundation separator)
  4. `debris_variance_delta` (spatial texture entropy increase)
- **Measured Synthetic Validation (`29` Coastal Zone Tile Pairs):**
  - **Overall 4-Class Accuracy:** **`82.8%`**
  - **Macro-F1:** **`0.881`**
  - **Destroyed / Major Recall:** High separability once gradient-coherence edge loss was calibrated alongside dry-roof NDWI normalization.
- **Limitations & Failure Modes:**
  - *Persistent Cloud Cover / Night:* Optical RGB tiles fail under hurricane cloud decks; requires activating the stubbed **Sentinel-1 IW GRD VV SAR** pipeline (`sar_flood_stub`).
  - *Wet Asphalt Ambiguity:* Freshly rained-on dark asphalt exhibits elevated blue-green ratio similarity to shallow silty surge water if illumination calibration varies sharply between pre/post passes.

---

## Model Card 3: 6-Agent Emergency Response & Grounding Engine

- **Architecture:** 6-stage cooperative DAG (`Image Interpretation`, `Damage Analysis`, `Spatial Reasoning`, `Prioritisation`, `Response Planning`, `Orchestrator`) implemented via `@google/genai` (`gemini-4-hydrogen`) with a zero-dependency **deterministic rule-based fallback** (`src/engine/agents.ts`, `python/disaster_ai/agents/orchestrator.py`).
- **Transparent Priority Score Formula (`config/default.yaml`):**
  ```text
  Priority = 0.34 * Damage_Severity + 0.28 * Exposed_Population + 0.22 * Road_Isolation + 0.16 * Life_Safety_Detections
  ```
- **Guardrails & Hallucination Prevention (`verifyToolGrounding`):**
  - Every LLM narrative claim citing zone IDs (`Z-01`..`Z-06`), road IDs (`RD-01`..`RD-14`), or resource IDs (`RES-*`) is verified against the actual deterministic engine state before display.
  - Verified unit test (`tests/m6_agents.test.ts`, `test_m6_agents.py`) confirms fabricated zone/road/asset IDs are rejected (`verified: false`).
  - Every zone rank includes an explicit **`"Why / Why Not"`** counterfactual explanation detailing both priority drivers and why lower-ranked or non-road-capable units were withheld.
- **Limitations & Failure Modes:**
  - External Gemini API availability (e.g., transient HTTP `503` during field network loss) triggers deterministic single-retry fallback (`gemini_status: "error"` surfaced transparently alongside fallback plan, never masked).
