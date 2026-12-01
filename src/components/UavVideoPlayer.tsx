import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, SkipBack, SkipForward, Video } from 'lucide-react';
import type { DetectionRecord, TelemetrySample } from '../types/disaster';

interface UavVideoPlayerProps {
  telemetry: TelemetrySample[];
  detections: DetectionRecord[];
  selectedTrackId: number | null;
  onSelectTrack?: (trackId: number) => void;
}

const DAMAGE_COLORS: Record<string, string> = {
  no_damage: '#16A34A',
  minor: '#D97706',
  major: '#EA580C',
  destroyed: '#DC2626',
};

export function UavVideoPlayer({
  telemetry,
  detections,
  selectedTrackId,
  onSelectTrack,
}: UavVideoPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [showLabels, setShowLabels] = useState(true);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [recording, setRecording] = useState(false);

  const detsByFrame = useMemo(() => {
    const map = new Map<number, DetectionRecord[]>();
    for (const d of detections) {
      const arr = map.get(d.frame_id) ?? [];
      arr.push(d);
      map.set(d.frame_id, arr);
    }
    return map;
  }, [detections]);

  const currentTel = telemetry[frameIdx] ?? telemetry[0];
  const currentDets = currentTel ? detsByFrame.get(currentTel.frame_id) ?? [] : [];

  useEffect(() => {
    if (!playing || telemetry.length === 0) return;
    const intervalMs = Math.round(500 / speed);
    const timer = window.setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % telemetry.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [playing, speed, telemetry.length]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !currentTel) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const scaleX = w / 1920;
    const scaleY = h / 1080;

    // 1. Synthesize aerial coastal corridor surface textured by UAV motion
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#13212c');
    grad.addColorStop(0.55, '#1b2b34');
    grad.addColorStop(1, '#18242b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle ground grid lines moving inversely with UAV yaw/frame for spatial motion cue
    const shiftX = ((currentTel.frame_id * 18) % 64);
    const shiftY = ((currentTel.frame_id * 28) % 64);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let x = -64 + shiftX; x < w + 64; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 24, h);
      ctx.stroke();
    }
    for (let y = -64 + shiftY; y < h + 64; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Road corridor band
    ctx.fillStyle = 'rgba(51, 65, 85, 0.45)';
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h);
    ctx.lineTo(w * 0.34, 0);
    ctx.lineTo(w * 0.44, 0);
    ctx.lineTo(w * 0.28, h);
    ctx.closePath();
    ctx.fill();

    // Floodwater surge patches derived from flooded_area detections
    for (const det of currentDets) {
      const [bx1, by1, bx2, by2] = det.bbox_px;
      const rx1 = bx1 * scaleX;
      const ry1 = by1 * scaleY;
      const rw = (bx2 - bx1) * scaleX;
      const rh = (by2 - by1) * scaleY;

      if (det.class === 'flooded_area') {
        ctx.fillStyle = 'rgba(14, 116, 144, 0.38)';
        ctx.fillRect(rx1 - 10, ry1 - 8, rw + 20, rh + 16);
      } else if (det.class === 'building') {
        ctx.fillStyle = 'rgba(71, 85, 105, 0.55)';
        ctx.fillRect(rx1 + 2, ry1 + 2, rw - 4, rh - 4);
      } else if (det.class === 'blocked_road') {
        ctx.fillStyle = 'rgba(120, 53, 15, 0.55)';
        ctx.fillRect(rx1 + 1, ry1 + 1, rw - 2, rh - 2);
      } else if (det.class === 'vehicle') {
        ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
        ctx.fillRect(rx1 + 2, ry1 + 2, Math.max(6, rw - 4), Math.max(4, rh - 4));
      } else if (det.class === 'person') {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.beginPath();
        ctx.arc(rx1 + rw / 2, ry1 + rh / 2, Math.max(3, Math.min(rw, rh) / 2), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2. Render annotated bounding boxes, track IDs, and damage color coding
    for (const det of currentDets) {
      const [bx1, by1, bx2, by2] = det.bbox_px;
      const x = bx1 * scaleX;
      const y = by1 * scaleY;
      const bw = Math.max(8, (bx2 - bx1) * scaleX);
      const bh = Math.max(8, (by2 - by1) * scaleY);
      const color = DAMAGE_COLORS[det.damage_level] ?? '#06B6D4';
      const isSelected = selectedTrackId === det.track_id;

      ctx.strokeStyle = color;
      ctx.lineWidth = isSelected ? 3 : 2;
      ctx.strokeRect(x, y, bw, bh);

      if (isSelected) {
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - 3, y - 3, bw + 6, bh + 6);
      }

      if (showLabels) {
        const label = `#${det.track_id} ${det.class} ${(det.confidence * 100).toFixed(0)}% · ${det.damage_level}`;
        ctx.font = '600 11px "JetBrains Mono", monospace';
        const textW = ctx.measureText(label).width + 10;
        const labelY = Math.max(18, y);
        ctx.fillStyle = 'rgba(11, 14, 20, 0.86)';
        ctx.fillRect(x, labelY - 17, textW, 17);
        ctx.fillStyle = color;
        ctx.fillText(label, x + 5, labelY - 5);
      }
    }

    // 3. Telemetry HUD Overlay + Crosshair
    ctx.fillStyle = 'rgba(11, 14, 20, 0.82)';
    ctx.fillRect(10, 10, w - 20, 30);
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#38BDF8';
    const hud = `FRAME ${String(currentTel.frame_id).padStart(2, '0')}/${telemetry.length - 1}  |  ${currentTel.timestamp}  |  UAV ${currentTel.lat.toFixed(5)}°N ${Math.abs(currentTel.lon).toFixed(5)}°W  |  AGL ${currentTel.alt_agl_m.toFixed(1)}m  |  YAW ${currentTel.yaw_deg.toFixed(1)}°  PITCH ${currentTel.pitch_deg.toFixed(1)}°`;
    ctx.fillText(hud, 18, 29);

    // Center reticle
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 12, h / 2);
    ctx.lineTo(w / 2 + 12, h / 2);
    ctx.moveTo(w / 2, h / 2 - 12);
    ctx.lineTo(w / 2, h / 2 + 12);
    ctx.stroke();
  }, [currentTel, currentDets, selectedTrackId, showLabels, telemetry.length]);

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !currentTel) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    // Approximate ground coordinates at cursor based on current AGL & FOV
    const eastM = nx * currentTel.alt_agl_m * 1.8;
    const northM = -ny * currentTel.alt_agl_m * 1.1;
    setCursorCoords({
      lat: currentTel.lat + northM / 111132.9,
      lon: currentTel.lon + eastM / (111319.9 * Math.cos((currentTel.lat * Math.PI) / 180)),
    });
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !onSelectTrack) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 1920;
    const py = ((e.clientY - rect.top) / rect.height) * 1080;
    const hit = currentDets.find(
      (d) => px >= d.bbox_px[0] && px <= d.bbox_px[2] && py >= d.bbox_px[1] && py <= d.bbox_px[3]
    );
    if (hit) onSelectTrack(hit.track_id);
  };

  const handleRecordVideo = async () => {
    const canvas = canvasRef.current;
    if (!canvas || recording || typeof MediaRecorder === 'undefined') return;
    setRecording(true);
    setPlaying(false);
    setFrameIdx(0);

    const stream = canvas.captureStream(8);
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'aegis_annotated_uav_feed.webm';
      a.click();
      URL.revokeObjectURL(url);
      setRecording(false);
    };

    recorder.start();
    const total = Math.min(telemetry.length, 45);
    for (let i = 0; i < total; i++) {
      setFrameIdx(i);
      await new Promise((r) => setTimeout(r, 90));
    }
    recorder.stop();
  };

  return (
    <div className="border border-slate-800 bg-[#131822] rounded-md overflow-hidden flex flex-col">
      <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Video className="w-4 h-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Annotated UAV Feed · ByteTrack Overlay
          </h2>
        </div>
        <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-slate-400">
          <span>
            {cursorCoords
              ? `Cursor ${cursorCoords.lat.toFixed(5)}°, ${cursorCoords.lon.toFixed(5)}°`
              : 'Hover frame for coordinate probe'}
          </span>
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className="px-2.5 py-1 border border-slate-700 rounded text-xs text-slate-300 hover:bg-slate-800 whitespace-nowrap"
          >
            {showLabels ? 'Hide Labels' : 'Show Labels'}
          </button>
          <button
            type="button"
            onClick={handleRecordVideo}
            disabled={recording}
            className="flex items-center gap-1.5 px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded text-xs whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {recording ? 'Rendering WebM...' : 'Export Annotated Video'}
          </button>
        </div>
      </div>

      <div className="relative bg-[#0B0E14]">
        <canvas
          ref={canvasRef}
          width={960}
          height={540}
          onMouseMove={handleCanvasMouseMove}
          onMouseLeave={() => setCursorCoords(null)}
          onClick={handleCanvasClick}
          className="w-full aspect-video block cursor-crosshair"
        />
      </div>

      <div className="px-4 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-[#0F141D]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setFrameIdx((p) => (p - 1 + telemetry.length) % telemetry.length);
            }}
            className="p-1.5 border border-slate-700 rounded hover:bg-slate-800 text-slate-300"
            aria-label="Previous frame"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="px-3 py-1.5 bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-semibold text-xs rounded flex items-center gap-1.5"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setFrameIdx((p) => (p + 1) % telemetry.length);
            }}
            className="p-1.5 border border-slate-700 rounded hover:bg-slate-800 text-slate-300"
            aria-label="Next frame"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-w-[200px] flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={Math.max(0, telemetry.length - 1)}
            value={frameIdx}
            onChange={(e) => {
              setPlaying(false);
              setFrameIdx(Number(e.target.value));
            }}
            className="w-full accent-cyan-400"
          />
          <span className="text-xs font-mono tabular-nums text-slate-300 whitespace-nowrap">
            {frameIdx + 1} / {telemetry.length}
          </span>
        </div>

        <div className="flex items-center gap-1 text-xs">
          {[0.5, 1, 2].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSpeed(s)}
              className={`px-2 py-1 rounded font-mono ${
                speed === s
                  ? 'bg-slate-700 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {s}x
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
