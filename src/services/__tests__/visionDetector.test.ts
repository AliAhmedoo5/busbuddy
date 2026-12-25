import { describe, expect, it } from 'vitest';
import {
  computeObjectCoverCrop,
  INFERENCE_HEIGHT,
  INFERENCE_WIDTH,
} from '../visionDetector';

describe('visionDetector object-cover crop alignment', () => {
  it('uses a 16:9 offscreen inference buffer matching the CCTV viewfinder', () => {
    expect(INFERENCE_WIDTH).toBe(320);
    expect(INFERENCE_HEIGHT).toBe(180);
    expect(INFERENCE_WIDTH / INFERENCE_HEIGHT).toBeCloseTo(16 / 9, 5);
  });

  it('crops portrait mobile camera frames (480x640) centered to 16:9', () => {
    const crop = computeObjectCoverCrop(480, 640, 16 / 9);
    expect(crop.sx).toBe(0);
    expect(crop.sw).toBe(480);
    expect(crop.sh).toBeCloseTo(270, 5);
    expect(crop.sy).toBeCloseTo((640 - 270) / 2, 5);
    expect(crop.sw / crop.sh).toBeCloseTo(16 / 9, 5);
  });

  it('passes through exact 16:9 landscape frames (1280x720) without cropping', () => {
    const crop = computeObjectCoverCrop(1280, 720, 16 / 9);
    expect(crop).toEqual({ sx: 0, sy: 0, sw: 1280, sh: 720 });
  });

  it('crops square frames (640x640) vertically centered to 16:9', () => {
    const crop = computeObjectCoverCrop(640, 640, 16 / 9);
    expect(crop.sx).toBe(0);
    expect(crop.sw).toBe(640);
    expect(crop.sh).toBeCloseTo(360, 5);
    expect(crop.sy).toBeCloseTo(140, 5);
  });

  it('crops ultrawide frames (1920x800) horizontally centered to 16:9', () => {
    const crop = computeObjectCoverCrop(1920, 800, 16 / 9);
    expect(crop.sy).toBe(0);
    expect(crop.sh).toBe(800);
    expect(crop.sw).toBeCloseTo((800 * 16) / 9, 4);
    expect(crop.sx).toBeCloseTo((1920 - crop.sw) / 2, 4);
  });
});
