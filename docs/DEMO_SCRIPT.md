# 3-Minute Live Competition Demo Script — Aegis Aerial Command

**Total Duration:** `3:00` · **Setup:** Single command `make demo` running on `http://localhost:3000` (works 100% offline with optional live Gemini 4 Hydrogen toggle).

---

## 0:00 – 0:30 · Problem & Single-Command Launch
- **Action:** Show terminal running `make demo` and open **Operations Map** tab at `http://localhost:3000`.
- **Narrative:** *"Post-landfall disaster teams drown in uncalibrated drone video and stale maps. Aegis Aerial Command fuses pre/post satellite tiles, oblique UAV streams, and OpenStreetMap road networks into an explainable dispatch engine in under a second."*
- **Highlight KPI Strip:** Point to the 4 headline metrics on screen: `88` unique ByteTrack objects (`-51.9%`), `2.72 m` mean georef error (`<= 10 m` target), `F1 0.881` xBD damage, `3.3 min` mean dispatch ETA across `1` road-isolated zone (`Z-03 East Beach Estates`).

## 0:30 – 1:10 · Perception, Tracking & 3D Georeferencing Rigor
- **Action:** Click **UAV Feed & Tracking** (`20s`), scrub frame slider to inspect moving bboxes + persistent IDs, then click **Georef Accuracy** (`20s`).
- **Narrative:** *"Raw frame-by-frame YOLO double-counts trapped vehicles 2-3x. Our two-stage ByteTrack + camera-shift compensator cuts `183` detections to `88` unique tracks. Notice we never guess pixel-to-map placement: Brown-Conrady undistortion, timestamp-interpolated yaw/pitch/roll, and 3D ray-DEM intersection deliver `2.72 m` mean error (`4.57 m` P90) under realistic GNSS/IMU noise — and `0.001 m` exact round-trip under zero noise."*

## 1:10 – 1:50 · Pre/Post Damage & Spatial Road Isolation
- **Action:** Click **Pre/Post Damage** (`20s`) to compare before/after tiles for `Z-03` (`4` destroyed structures, `82.8%` accuracy, `0.881` macro-F1), then return to **Operations Map**.
- **Narrative:** *"Change detection flags structural collapse and coastal inundation zone-by-zone, projecting flooded corridors (`RD-10`, `RD-11`, `RD-14`) onto the real Galveston OSM road graph. Because all land approaches to Z-03 East Beach Estates are severed, the spatial router flags `Z-03` as `water_only` isolated."*

## 1:50 – 2:35 · Live What-If Re-Planning & Explainable 6-Agent Trace
- **Action:** On **Operations Map** What-If bar, toggle **`RD-04 Seawall Blvd East` -> `Blocked`** and adjust **`RES-BOAT-01` -> `3` units**. Point to the live roundtrip latency ticker (`~136 ms`) and newly isolated `Z-05 Medical Quarter`. Then click **Agent Trace & Priority**.
- **Narrative:** *"When a new bridge collapses in the field, commanders toggle RD-04 blocked and watch road isolation, dispatch ETAs, and amphibious boat routes recalculate live in under 150 ms. In our 6-agent pipeline, every rank has a decomposed score and an explicit 'Why Not' counterfactual — plus strict tool-grounding checks that reject hallucinated zone or road IDs."*

## 2:35 – 3:00 · Actionable Outputs & Edge Deployment Ready
- **Action:** Click **Situation Report** (`Print / Export SitRep .md`), glance at **Edge & Model Cards**, and mention GeoJSON/CSV downloads.
- **Narrative:** *"Commanders export print-ready SitReps, GIS-ready GeoJSON/CSV tracks, or deploy onboard Jetson Orin via our FP16/INT8 TensorRT guide. Zero black-box numbers, fully reproducible offline — thank you."*
