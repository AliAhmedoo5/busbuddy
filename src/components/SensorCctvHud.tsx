import { useEffect, useRef, type RefObject } from 'react';
import { ArrowLeftRight, Play, RefreshCw } from 'lucide-react';
import type { CentroidDetection, TripwireOrientation } from '../domain/doorwayCounter';

export type CameraInputMode = 'simulated' | 'webcam' | 'upload';
export type CameraStreamState = 'idle' | 'requesting' | 'needs-gesture' | 'live' | 'error';
export type DetectorStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface HudOverlayActor {
  id?: number;
  x: number;
  y: number;
  bbox?: [number, number, number, number];
  label?: string;
}

export interface SensorCctvHudProps {
  busId: string;
  nearestStopName: string;
  destinationLabel: string;
  boardedCount: number;
  alightedCount: number;
  occupancy: number;
  maxCapacity: number;
  fps: number;
  speedLabel: string;
  orientation: TripwireOrientation;
  swapInOut: boolean;
  cameraMode: CameraInputMode;
  cameraState?: CameraStreamState;
  cameraError?: string | null;
  detectorStatus?: DetectorStatus;
  detectedCount?: number;
  lastCrossingBadge?: { text: string; direction: 'in' | 'out'; at: number } | null;
  mirrorPreview?: boolean;
  onTapStartCamera?: () => void;
  onRetryCamera?: () => void;
  onToggleOrientation?: () => void;
  onSwitchCamera?: () => void;
  actors: HudOverlayActor[];
  detections?: CentroidDetection[];
  videoRef?: RefObject<HTMLVideoElement | null>;
  uploadedImageUrl?: string | null;
  uploadedVideoRef?: RefObject<HTMLVideoElement | null>;
  uploadedMediaType?: 'image' | 'video' | null;
  uploadedImageRef?: RefObject<HTMLImageElement | null>;
  onUploadedImageLoad?: () => void;
  isIndoorSafeguardActive?: boolean;
}

export function SensorCctvHud({
  busId,
  nearestStopName,
  destinationLabel,
  boardedCount,
  alightedCount,
  occupancy,
  maxCapacity,
  fps,
  speedLabel,
  orientation,
  swapInOut,
  cameraMode,
  cameraState = 'idle',
  cameraError = null,
  detectorStatus = 'idle',
  detectedCount = 0,
  lastCrossingBadge = null,
  mirrorPreview = false,
  onTapStartCamera,
  onRetryCamera,
  onToggleOrientation,
  onSwitchCamera,
  actors,
  detections = [],
  videoRef,
  uploadedImageUrl,
  uploadedVideoRef,
  uploadedMediaType,
  uploadedImageRef,
  onUploadedImageLoad,
  isIndoorSafeguardActive = false,
}: SensorCctvHudProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (cameraMode === 'simulated') {
      // Subtle overhead doorway grid
      ctx.fillStyle = '#0D131A';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx <= w; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy <= h; gy += 40) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // Doorway frame shoulders
      ctx.fillStyle = 'rgba(30, 41, 59, 0.55)';
      ctx.fillRect(0, 0, w * 0.14, h);
      ctx.fillRect(w * 0.86, 0, w * 0.14, h);
    }

    const items: HudOverlayActor[] =
      cameraMode === 'simulated'
        ? actors
        : detections.map((d, idx) => ({
            id: idx + 1,
            x: d.x,
            y: d.y,
            bbox: d.bbox,
            label: d.score ? `person ${Math.round(d.score * 100)}%` : 'person',
          }));

    for (const item of items) {
      const displayX = mirrorPreview && cameraMode === 'webcam' ? 1 - item.x : item.x;
      const cx = displayX * w;
      const cy = item.y * h;
      if (item.bbox) {
        const [bx, by, bw, bh] = item.bbox;
        const displayBx = mirrorPreview && cameraMode === 'webcam' ? 1 - bx - bw : bx;
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = 2;
        ctx.strokeRect(displayBx * w, by * h, bw * w, bh * h);
        if (item.label) {
          ctx.fillStyle = '#10B981';
          ctx.fillRect(displayBx * w, Math.max(0, by * h - 16), 92, 16);
          ctx.fillStyle = '#0B0E11';
          ctx.font = 'bold 10px monospace';
          ctx.fillText(item.label, displayBx * w + 4, Math.max(11, by * h - 5));
        }
      } else {
        ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
        ctx.beginPath();
        ctx.arc(cx, cy, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Centroid dot
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [actors, cameraMode, detections, mirrorPreview]);

  const inIsFirstSide = !swapInOut;
  const inBadgeText = orientation === 'horizontal' ? (inIsFirstSide ? '↑ IN' : '↓ IN') : (inIsFirstSide ? '← IN' : '→ IN');
  const outBadgeText = orientation === 'horizontal' ? (inIsFirstSide ? '↓ OUT' : '↑ OUT') : (inIsFirstSide ? '→ OUT' : '← OUT');

  return (
    <div
      className="sensor-hud sensor-hud-container flex flex-col gap-2 rounded-xl p-3"
      style={{ colorScheme: 'only dark', backgroundColor: '#0A0D10', borderColor: '#272214' }}
      data-testid="sensor-hud"
    >
      {/* Recessed Amber LED Destination Strip */}
      <div
        className="hardware-led flex items-center justify-between gap-2 rounded-lg px-3 py-2"
        style={{ colorScheme: 'only dark', backgroundColor: '#0A0D10', borderColor: '#272214' }}
        data-testid="sensor-led-strip"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="inline-block size-2 shrink-0 rounded-full"
            style={{ backgroundColor: '#FBBF24' }}
            aria-hidden="true"
          />
          <span className="font-mono-tabular truncate text-xs font-bold uppercase tracking-wider text-amber-400 sm:text-sm">
            {busId} • {nearestStopName.toUpperCase()} → {destinationLabel.toUpperCase()}
          </span>
        </div>
        <span
          className="font-mono-tabular shrink-0 rounded border px-1.5 py-0.5 text-[0.6875rem] font-bold text-amber-400"
          style={{ borderColor: '#272214', backgroundColor: '#131820' }}
        >
          LED
        </span>
      </div>

      {/* 16:9 CCTV Viewfinder framed by #FACC15 grab-bar accent */}
      <div
        className="relative aspect-video min-h-[180px] w-full overflow-hidden rounded-lg"
        style={{
          aspectRatio: '16 / 9',
          border: '2px solid var(--grab-bar-yellow)',
          backgroundColor: '#06080A',
        }}
        data-testid="sensor-viewfinder"
      >
        {cameraMode === 'webcam' && (
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`absolute inset-0 z-0 h-full w-full object-cover ${
              mirrorPreview ? 'scale-x-[-1]' : ''
            }`}
            style={{
              transform: mirrorPreview ? 'scaleX(-1) translateZ(0)' : 'translateZ(0)',
            }}
            data-testid="sensor-webcam-video"
          />
        )}

        {cameraMode === 'upload' && uploadedMediaType === 'video' && uploadedImageUrl && (
          <video
            ref={uploadedVideoRef}
            src={uploadedImageUrl}
            playsInline
            muted
            autoPlay
            loop
            className="absolute inset-0 z-0 h-full w-full object-cover"
            data-testid="sensor-uploaded-video"
          />
        )}

        {cameraMode === 'upload' && uploadedMediaType === 'image' && uploadedImageUrl && (
          <img
            ref={uploadedImageRef}
            src={uploadedImageUrl}
            onLoad={onUploadedImageLoad}
            alt="Uploaded doorway frame for local counting"
            className="absolute inset-0 z-0 h-full w-full object-cover"
            data-testid="sensor-uploaded-image"
          />
        )}

        <canvas
          ref={canvasRef}
          width={640}
          height={360}
          className="pointer-events-none absolute inset-0 z-10 h-full w-full"
          aria-hidden="true"
        />

        {/* 12% dead-zone band overlay */}
        {orientation === 'horizontal' ? (
          <div
            className="pointer-events-none absolute inset-x-0 z-20"
            style={{
              top: '44%',
              height: '12%',
              backgroundColor: 'rgba(56, 189, 248, 0.14)',
              borderBlock: '1px dashed rgba(56, 189, 248, 0.45)',
            }}
            aria-hidden="true"
          />
        ) : (
          <div
            className="pointer-events-none absolute inset-y-0 z-20"
            style={{
              left: '44%',
              width: '12%',
              backgroundColor: 'rgba(56, 189, 248, 0.14)',
              borderInline: '1px dashed rgba(56, 189, 248, 0.45)',
            }}
            aria-hidden="true"
          />
        )}

        {/* Electric-blue tripwire line */}
        {orientation === 'horizontal' ? (
          <div
            className="pointer-events-none absolute inset-x-0 z-20"
            style={{
              top: '50%',
              height: '2px',
              backgroundColor: 'var(--tripwire-blue)',
              boxShadow: '0 0 8px rgba(56, 189, 248, 0.85)',
            }}
            data-testid="tripwire-line"
            data-orientation="horizontal"
          />
        ) : (
          <div
            className="pointer-events-none absolute inset-y-0 z-20"
            style={{
              left: '50%',
              width: '2px',
              backgroundColor: 'var(--tripwire-blue)',
              boxShadow: '0 0 8px rgba(56, 189, 248, 0.85)',
            }}
            data-testid="tripwire-line"
            data-orientation="vertical"
          />
        )}

        {/* IN / OUT Direction Badges */}
        {orientation === 'horizontal' ? (
          <>
            <span
              className="pointer-events-none absolute left-1/2 z-20 -translate-x-1/2 rounded-full px-2.5 py-0.5 font-mono-tabular text-xs font-bold"
              style={{
                top: inIsFirstSide ? 'calc(50% - 2.1rem)' : 'calc(50% + 0.65rem)',
                backgroundColor: '#10B981',
                color: '#0B0E11',
              }}
              data-testid="tripwire-in-badge"
            >
              {inBadgeText}
            </span>
            <span
              className="pointer-events-none absolute left-1/2 z-20 -translate-x-1/2 rounded-full px-2.5 py-0.5 font-mono-tabular text-xs font-bold"
              style={{
                top: inIsFirstSide ? 'calc(50% + 0.65rem)' : 'calc(50% - 2.1rem)',
                backgroundColor: '#EF4444',
                color: '#FFFFFF',
              }}
              data-testid="tripwire-out-badge"
            >
              {outBadgeText}
            </span>
          </>
        ) : (
          <>
            <span
              className="pointer-events-none absolute top-1/2 z-20 -translate-y-1/2 rounded-full px-2.5 py-0.5 font-mono-tabular text-xs font-bold"
              style={{
                left: inIsFirstSide ? 'calc(50% - 4.5rem)' : 'calc(50% + 0.75rem)',
                backgroundColor: '#10B981',
                color: '#0B0E11',
              }}
              data-testid="tripwire-in-badge"
            >
              {inBadgeText}
            </span>
            <span
              className="pointer-events-none absolute top-1/2 z-20 -translate-y-1/2 rounded-full px-2.5 py-0.5 font-mono-tabular text-xs font-bold"
              style={{
                left: inIsFirstSide ? 'calc(50% + 0.75rem)' : 'calc(50% - 4.5rem)',
                backgroundColor: '#EF4444',
                color: '#FFFFFF',
              }}
              data-testid="tripwire-out-badge"
            >
              {outBadgeText}
            </span>
          </>
        )}

        {/* Top HUD readout row (flex-wrap prevents mobile collision) */}
        <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex flex-wrap items-start justify-between gap-1">
          <div
            className="font-mono-tabular rounded border px-2 py-1 text-[0.6875rem] font-semibold leading-tight text-slate-100 sm:text-xs"
            style={{
              backgroundColor: 'rgba(10, 13, 16, 0.88)',
              borderColor: '#263040',
            }}
            data-testid="sensor-hud-top-left"
          >
            <span className="text-emerald-400">PEOPLE COUNTING</span> | IN: {boardedCount} | OUT: {alightedCount} | ONBOARD: {occupancy}/{maxCapacity}
          </div>

          <div
            className="font-mono-tabular rounded border px-2 py-1 text-[0.6875rem] font-semibold leading-tight text-slate-100 sm:text-xs"
            style={{
              backgroundColor: 'rgba(10, 13, 16, 0.88)',
              borderColor: '#263040',
            }}
            data-testid="sensor-hud-top-right"
          >
            CAM-01 | {fps} FPS | {speedLabel}
          </div>
        </div>

        {/* Center webcam status / gesture-start overlays */}
        {cameraMode === 'webcam' && cameraState === 'requesting' && (
          <div
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
            data-testid="camera-starting-overlay"
          >
            <span
              className="font-mono-tabular rounded-full border px-3 py-1.5 text-xs font-bold text-amber-300"
              style={{
                backgroundColor: 'rgba(10, 13, 16, 0.88)',
                borderColor: '#F59E0B',
              }}
            >
              Starting Bus Cam...
            </span>
          </div>
        )}

        {cameraMode === 'webcam' && cameraState === 'needs-gesture' && (
          <div className="absolute inset-0 z-20 flex flex-wrap items-center justify-center gap-2 bg-black/55 px-3">
            <button
              type="button"
              onClick={onTapStartCamera}
              className="touch-target inline-flex items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold shadow-lg"
              style={{
                backgroundColor: 'var(--grab-bar-yellow)',
                borderColor: '#FFFFFF',
                color: '#0B0E11',
              }}
              data-testid="tap-start-camera-btn"
            >
              <Play className="size-4" aria-hidden="true" />
              Tap to Start Bus Cam
            </button>
            {onSwitchCamera && (
              <button
                type="button"
                onClick={onSwitchCamera}
                className="touch-target inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold text-slate-100 shadow-lg"
                style={{
                  backgroundColor: 'rgba(10, 13, 16, 0.92)',
                  borderColor: '#475569',
                }}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Switch Lens
              </button>
            )}
          </div>
        )}

        {cameraMode === 'webcam' && cameraState === 'error' && (
          <div
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 bg-black/75 px-4 text-center"
            data-testid="camera-error-overlay"
          >
            <p className="max-w-md text-xs font-semibold text-red-300 sm:text-sm">
              {cameraError || 'Camera unavailable.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {onRetryCamera && (
                <button
                  type="button"
                  onClick={onRetryCamera}
                  className="touch-target rounded-xl border-2 px-3.5 py-2 text-xs font-bold shadow-lg"
                  style={{
                    backgroundColor: 'var(--grab-bar-yellow)',
                    borderColor: '#FFFFFF',
                    color: '#0B0E11',
                  }}
                >
                  Retry Camera
                </button>
              )}
              {onSwitchCamera && (
                <button
                  type="button"
                  onClick={onSwitchCamera}
                  className="touch-target inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold text-slate-100 shadow-lg"
                  style={{
                    backgroundColor: 'rgba(10, 13, 16, 0.92)',
                    borderColor: '#475569',
                  }}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Switch Lens
                </button>
              )}
            </div>
          </div>
        )}

        {lastCrossingBadge && (
          <div
            className="pointer-events-none absolute left-1/2 top-12 z-20 -translate-x-1/2 rounded-full border-2 px-3.5 py-1 font-mono-tabular text-sm font-bold shadow-lg"
            data-testid="crossing-event-badge"
            style={{
              backgroundColor:
                lastCrossingBadge.direction === 'in' ? '#10B981' : '#EF4444',
              borderColor: '#FFFFFF',
              color: lastCrossingBadge.direction === 'in' ? '#0B0E11' : '#FFFFFF',
            }}
          >
            {lastCrossingBadge.text}
          </div>
        )}

        {isIndoorSafeguardActive && (
          <div
            className="font-mono-tabular absolute bottom-2 left-2 z-20 rounded border px-2 py-0.5 text-[0.6875rem] font-bold"
            style={{
              backgroundColor: 'rgba(245, 158, 11, 0.2)',
              borderColor: '#F59E0B',
              color: '#FBBF24',
            }}
          >
            GPS Speed Only (Indoor)
          </div>
        )}

        {/* Bottom-right live camera AI badge & quick lens flip */}
        {cameraMode === 'webcam' && cameraState === 'live' && (
          <div className="absolute bottom-2 right-2 z-20 flex items-center gap-1.5">
            <span
              className="font-mono-tabular rounded border px-2 py-0.5 text-[0.6875rem] font-bold"
              data-testid="camera-ai-status"
              style={{
                backgroundColor: 'rgba(10, 13, 16, 0.88)',
                borderColor:
                  detectorStatus === 'ready'
                    ? '#10B981'
                    : detectorStatus === 'loading'
                      ? '#F59E0B'
                      : '#64748B',
                color:
                  detectorStatus === 'ready'
                    ? '#34D399'
                    : detectorStatus === 'loading'
                      ? '#FBBF24'
                      : '#CBD5E1',
              }}
            >
              {detectorStatus === 'ready'
                ? `AI COUNTING • ${detectedCount} ${detectedCount === 1 ? 'PERSON' : 'PEOPLE'}`
                : detectorStatus === 'loading'
                  ? 'LOADING AI...'
                  : 'MANUAL ONLY'}
            </span>
            {onToggleOrientation && (
              <button
                type="button"
                onClick={onToggleOrientation}
                aria-label="Quick flip tripwire orientation"
                className="touch-target inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono-tabular text-[0.6875rem] font-bold text-slate-100"
                style={{
                  backgroundColor: 'rgba(10, 13, 16, 0.88)',
                  borderColor: '#334155',
                }}
              >
                <ArrowLeftRight className="size-3" aria-hidden="true" />
                H↔V
              </button>
            )}
            {onSwitchCamera && (
              <button
                type="button"
                onClick={onSwitchCamera}
                aria-label="Quick switch camera lens"
                className="touch-target inline-flex items-center justify-center rounded-md border p-1 text-slate-100"
                style={{
                  backgroundColor: 'rgba(10, 13, 16, 0.88)',
                  borderColor: '#334155',
                }}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
