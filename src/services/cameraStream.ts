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
    return `${rawMsg || 'Camera is busy or still closing from the QR scanner.'} Tap Retry Camera to reopen.`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `${rawMsg || 'No camera found on this device.'} Switch to Simulated Doorway or use Stage Overrides.`;
  }
  return `${rawMsg || 'Camera could not be started.'} Switch back to Simulated Doorway or use Stage Overrides.`;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function acquireCameraStream(
  provider: MediaDevicesLike,
  facingMode: 'environment' | 'user'
): Promise<MediaStream> {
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
          return await provider.getUserMedia({ video: true, audio: false });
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
