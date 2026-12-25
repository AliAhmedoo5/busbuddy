import type { MediaDevicesLike } from '../state/AppProvider';

export function getErrorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err && typeof err.name === 'string') {
    return err.name;
  }
  return '';
}

export function isPermissionError(err: unknown): boolean {
  const name = getErrorName(err);
  return (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  );
}

export function formatCameraError(err: unknown): string {
  const name = getErrorName(err);
  const rawMsg = err instanceof Error && err.message ? err.message : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return `${rawMsg || 'Camera permission denied.'} Allow camera access in browser settings, then tap Retry Camera.`;
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return `${rawMsg || 'Camera is busy (in use by another app, tab, or QR scanner).'} Close other apps using the camera or pick another camera device, then tap Retry Camera.`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `${rawMsg || 'No camera found on this device.'} Switch to Simulated Doorway or use Stage Overrides.`;
  }
  return `${rawMsg || 'Camera could not be started.'} Switch back to Simulated Doorway or use Stage Overrides.`;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface VideoInputDeviceOption {
  deviceId: string;
  label: string;
}

export async function listVideoInputDevices(
  provider?: MediaDevicesLike
): Promise<VideoInputDeviceOption[]> {
  if (!provider || typeof provider.enumerateDevices !== 'function') {
    return [];
  }
  try {
    const devices = await provider.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'videoinput' && Boolean(d.deviceId))
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label?.trim() || `Camera ${idx + 1}`,
      }));
  } catch {
    return [];
  }
}

export async function acquireCameraStream(
  provider: MediaDevicesLike,
  facingMode: 'environment' | 'user',
  preferredDeviceId?: string
): Promise<MediaStream> {
  const tryAlternateDevices = async (lastError: unknown): Promise<MediaStream> => {
    if (typeof provider.enumerateDevices !== 'function') {
      throw lastError;
    }
    const devices = await listVideoInputDevices(provider);
    let err: unknown = lastError;
    for (const dev of devices) {
      if (preferredDeviceId && dev.deviceId === preferredDeviceId) continue;
      try {
        return await provider.getUserMedia({
          video: { deviceId: { exact: dev.deviceId } },
          audio: false,
        });
      } catch (altErr) {
        if (isPermissionError(altErr)) throw altErr;
        err = altErr;
      }
    }
    throw err;
  };

  if (preferredDeviceId) {
    try {
      return await provider.getUserMedia({
        video: {
          deviceId: { exact: preferredDeviceId },
          width: { ideal: 640 },
          height: { ideal: 360 },
        },
        audio: false,
      });
    } catch (err) {
      if (isPermissionError(err)) throw err;
      try {
        return await provider.getUserMedia({
          video: { deviceId: { exact: preferredDeviceId } },
          audio: false,
        });
      } catch (fallbackErr) {
        if (isPermissionError(fallbackErr)) throw fallbackErr;
        try {
          return await provider.getUserMedia({ video: true, audio: false });
        } catch (finalErr) {
          const finalName = getErrorName(finalErr);
          if (finalName === 'NotReadableError' || finalName === 'AbortError') {
            return await tryAlternateDevices(finalErr);
          }
          throw finalErr;
        }
      }
    }
  }

  const primary: MediaStreamConstraints = {
    video: {
      facingMode,
      width: { ideal: 640 },
      height: { ideal: 360 },
    },
    audio: false,
  };

  try {
    return await provider.getUserMedia(primary);
  } catch (err) {
    const name = getErrorName(err);
    if (name === 'NotReadableError' || name === 'AbortError') {
      await waitMs(450);
      try {
        return await provider.getUserMedia(primary);
      } catch (retryErr) {
        const retryName = getErrorName(retryErr);
        if (retryName === 'NotReadableError' || retryName === 'AbortError') {
          await waitMs(650);
          try {
            return await provider.getUserMedia({ video: true, audio: false });
          } catch (finalErr) {
            const finalName = getErrorName(finalErr);
            if (finalName === 'NotReadableError' || finalName === 'AbortError') {
              return await tryAlternateDevices(finalErr);
            }
            throw finalErr;
          }
        }
        throw retryErr;
      }
    }
    if (!isPermissionError(err)) {
      try {
        return await provider.getUserMedia({ video: { facingMode }, audio: false });
      } catch (fallbackErr) {
        if (!isPermissionError(fallbackErr)) {
          return await provider.getUserMedia({ video: true, audio: false });
        }
        throw fallbackErr;
      }
    }
    throw err;
  }
}

export function prepareVideoElementForLiveStream(videoEl: HTMLVideoElement): void {
  videoEl.muted = true;
  videoEl.defaultMuted = true;
  videoEl.playsInline = true;
  videoEl.setAttribute?.('muted', '');
  videoEl.setAttribute?.('playsinline', '');
  videoEl.setAttribute?.('webkit-playsinline', '');
}

export async function attachAndPlayCameraStream(
  videoEl: HTMLVideoElement,
  stream: MediaStream
): Promise<'live' | 'needs-gesture'> {
  prepareVideoElementForLiveStream(videoEl);
  videoEl.srcObject = stream;

  try {
    const playResult = videoEl.play?.();
    if (playResult && typeof playResult.then === 'function') {
      await playResult;
    }
    return 'live';
  } catch (playErr) {
    const name = getErrorName(playErr);
    if (name === 'NotAllowedError') {
      return 'needs-gesture';
    }
    if (name === 'AbortError') {
      await waitMs(150);
      if (videoEl.srcObject !== stream) {
        return 'needs-gesture';
      }
      try {
        const retryResult = videoEl.play?.();
        if (retryResult && typeof retryResult.then === 'function') {
          await retryResult;
        }
        return 'live';
      } catch {
        return 'needs-gesture';
      }
    }
    return 'needs-gesture';
  }
}

export function hasActiveVideoTrack(stream: MediaStream | null): boolean {
  if (!stream || typeof stream.getTracks !== 'function') {
    return false;
  }
  const tracks = stream.getTracks();
  if (tracks.length === 0) {
    return false;
  }
  return tracks.some((track) => track.readyState !== 'ended');
}
