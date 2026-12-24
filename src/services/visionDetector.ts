import type { CentroidDetection } from '../domain/doorwayCounter';

export const INFERENCE_WIDTH = 320;
export const INFERENCE_HEIGHT = 180;
export const INFERENCE_INTERVAL_MS = 110; // ~9 Hz
export const HUD_RENDER_INTERVAL_MS = 33; // ~30 fps

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export function computeObjectCoverCrop(
  srcW: number,
  srcH: number,
  targetAspect: number = INFERENCE_WIDTH / INFERENCE_HEIGHT
): CropRect {
  if (srcW <= 0 || srcH <= 0 || targetAspect <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(0, srcW), sh: Math.max(0, srcH) };
  }
  const srcAspect = srcW / srcH;
  if (Math.abs(srcAspect - targetAspect) < 0.0001) {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH };
  }
  if (srcAspect > targetAspect) {
    const sw = srcH * targetAspect;
    return { sx: (srcW - sw) / 2, sy: 0, sw, sh: srcH };
  }
  const sh = srcW / targetAspect;
  return { sx: 0, sy: (srcH - sh) / 2, sw: srcW, sh };
}

function getSourceDimensions(source: VisionSourceElement): { width: number; height: number } {
  if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
    return { width: source.videoWidth, height: source.videoHeight };
  }
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return { width: source.naturalWidth || source.width, height: source.naturalHeight || source.height };
  }
  const el = source as { width?: number; height?: number };
  return { width: el.width ?? 0, height: el.height ?? 0 };
}

export interface DetectedPersonBox extends CentroidDetection {
  x: number;
  y: number;
  score: number;
  bbox: [number, number, number, number];
}

export type VisionSourceElement =
  | HTMLVideoElement
  | HTMLImageElement
  | HTMLCanvasElement;

export interface PersonDetector {
  detect(
    input: VisionSourceElement,
    options?: { minScore?: number; maxNumBoxes?: number }
  ): Promise<DetectedPersonBox[]>;
  dispose?(): void;
}

export type PersonDetectorLoader = () => Promise<PersonDetector>;

interface RawCocoPrediction {
  bbox: [number, number, number, number];
  class: string;
  score: number;
}

function drawToOffscreenBuffer(
  source: VisionSourceElement,
  canvas: HTMLCanvasElement
): HTMLCanvasElement | null {
  const { width: srcW, height: srcH } = getSourceDimensions(source);
  if (srcW <= 0 || srcH <= 0) return null;

  canvas.width = INFERENCE_WIDTH;
  canvas.height = INFERENCE_HEIGHT;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (ctx) {
    const { sx, sy, sw, sh } = computeObjectCoverCrop(
      srcW,
      srcH,
      INFERENCE_WIDTH / INFERENCE_HEIGHT
    );
    ctx.clearRect(0, 0, INFERENCE_WIDTH, INFERENCE_HEIGHT);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, INFERENCE_WIDTH, INFERENCE_HEIGHT);
  }
  return canvas;
}

function normalizePersonPredictions(
  predictions: RawCocoPrediction[],
  width: number,
  height: number
): DetectedPersonBox[] {
  return predictions
    .filter((p) => p.class === 'person')
    .map((p) => {
      const [bx, by, bw, bh] = p.bbox;
      const nx = Math.max(0, Math.min(1, bx / width));
      const ny = Math.max(0, Math.min(1, by / height));
      const nw = Math.max(0, Math.min(1 - nx, bw / width));
      const nh = Math.max(0, Math.min(1 - ny, bh / height));
      return {
        x: nx + nw / 2,
        y: ny + nh / 2,
        score: p.score,
        bbox: [nx, ny, nw, nh],
      };
    });
}

export function createLazyCocoSsdLoader(): PersonDetectorLoader {
  let cachedPromise: Promise<PersonDetector> | null = null;

  return () => {
    if (cachedPromise) return cachedPromise;

    cachedPromise = (async () => {
      const [tf, cocoSsd] = await Promise.all([
        import('@tensorflow/tfjs'),
        import('@tensorflow-models/coco-ssd'),
      ]);

      let webglOk = false;
      try {
        webglOk = await tf.setBackend('webgl');
      } catch {
        webglOk = false;
      }
      if (!webglOk) {
        await tf.setBackend('cpu');
      }
      await tf.ready();

      const model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
      const offscreenCanvas =
        typeof document !== 'undefined' ? document.createElement('canvas') : null;

      return {
        async detect(input, options) {
          if (
            typeof HTMLVideoElement !== 'undefined' &&
            input instanceof HTMLVideoElement &&
            (input.readyState < 2 || input.videoWidth === 0 || input.videoHeight === 0)
          ) {
            return [];
          }
          const target = offscreenCanvas
            ? drawToOffscreenBuffer(input, offscreenCanvas)
            : input;
          if (!target) {
            return [];
          }
          const raw = await model.detect(
            target,
            options?.maxNumBoxes ?? 20,
            options?.minScore ?? 0.45
          );
          const normW = offscreenCanvas
            ? INFERENCE_WIDTH
            : (input as HTMLVideoElement | HTMLCanvasElement).width || INFERENCE_WIDTH;
          const normH = offscreenCanvas
            ? INFERENCE_HEIGHT
            : (input as HTMLVideoElement | HTMLCanvasElement).height || INFERENCE_HEIGHT;
          return normalizePersonPredictions(raw, normW, normH);
        },
        dispose() {
          model.dispose();
        },
      };
    })();

    return cachedPromise.catch((err) => {
      cachedPromise = null;
      throw err;
    });
  };
}

export async function runSingleFrameInference(
  detector: PersonDetector,
  source: VisionSourceElement
): Promise<DetectedPersonBox[]> {
  return detector.detect(source, { maxNumBoxes: 20, minScore: 0.45 });
}
