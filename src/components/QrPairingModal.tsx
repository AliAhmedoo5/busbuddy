import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, RefreshCw, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { generatePairingRoomCode } from '../store/firebaseConfig';
import { useApp } from '../state/AppProvider';

const PAIRING_BUS_OPTIONS = [
  { id: 'R2-04', label: 'R2-04 • Peoples Red Bus', color: '#D92332' },
  { id: 'GL-02', label: 'GL-02 • Green Line BRT', color: '#007A43' },
  { id: 'R1-07', label: 'R1-07 • Peoples Red Bus', color: '#D92332' },
  { id: 'R3-03', label: 'R3-03 • Peoples Red Bus', color: '#D92332' },
];

export function QrPairingModal() {
  const {
    pairModalOpen,
    setPairModalOpen,
    roomId,
    syncMode,
    isFirebaseReady,
    joinPairingRoom,
  } = useApp();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [selectedBusId, setSelectedBusId] = useState<string>('R2-04');
  const [activeRoomCode, setActiveRoomCode] = useState<string>(
    () => roomId ?? generatePairingRoomCode()
  );
  const [copied, setCopied] = useState<boolean>(false);

  // Sync native <dialog> open/close state with context
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (pairModalOpen) {
      const code = roomId ?? activeRoomCode;
      setActiveRoomCode(code);
      if (!roomId) {
        joinPairingRoom(code);
      }
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [activeRoomCode, joinPairingRoom, pairModalOpen, roomId]);

  // Reset copied confirmation when URL changes
  useEffect(() => {
    setCopied(false);
  }, [activeRoomCode, selectedBusId]);

  const pairingUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://busbuddy.app';
    return `${origin}/sensor?room=${activeRoomCode}&bus=${selectedBusId}&cam=live`;
  }, [activeRoomCode, selectedBusId]);

  const handleClose = () => {
    setPairModalOpen(false);
  };

  const handleNewRoom = () => {
    const nextCode = generatePairingRoomCode();
    setActiveRoomCode(nextCode);
    joinPairingRoom(nextCode);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard?.writeText(pairingUrl);
    } catch {
      // Clipboard may be blocked in some contexts; still give visual feedback
    }
    setCopied(true);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="qr-pairing-title"
      data-testid="qr-pairing-modal"
      className="m-auto w-[min(94vw,680px)] rounded-2xl border p-0 shadow-2xl backdrop:bg-black/70"
      style={{
        backgroundColor: 'var(--surface-card)',
        borderColor: 'var(--border-hairline)',
        color: 'var(--text-primary)',
      }}
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClose={() => {
        if (pairModalOpen) setPairModalOpen(false);
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          handleClose();
        }
      }}
    >
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex items-center gap-1 rounded-md border px-1.5 py-1"
              style={{ backgroundColor: '#0A0D10', borderColor: '#263040' }}
              aria-hidden="true"
            >
              <span
                className="inline-block size-2.5 rounded-full"
                style={{ backgroundColor: 'var(--fleet-pbs-red)' }}
              />
              <span
                className="inline-block size-2.5 rounded-full"
                style={{ backgroundColor: 'var(--fleet-green-line)' }}
              />
            </span>
            <h2
              id="qr-pairing-title"
              className="font-display text-lg font-bold sm:text-xl"
            >
              Pair Phone as Live Edge Sensor
            </h2>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close pairing dialog"
            className="touch-target surface-interactive inline-flex items-center justify-center rounded-lg p-1.5"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="flex flex-col items-center gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <QRCodeSVG
                value={pairingUrl}
                size={192}
                level="M"
                marginSize={4}
                bgColor="#FFFFFF"
                fgColor="#0B0E11"
                title={`QR code to pair phone to room ${activeRoomCode} as bus ${selectedBusId}`}
              />
            </div>

            <div className="flex items-center gap-2">
              <span
                className="hardware-led font-mono-tabular rounded-full px-3 py-1 text-xs font-bold tracking-wider"
                data-testid="qr-room-code"
              >
                ROOM: {activeRoomCode}
              </span>
              <button
                type="button"
                onClick={handleNewRoom}
                aria-label="Generate new pairing room"
                className="touch-target surface-interactive inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                New Room
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <p
                className="mb-1.5 text-xs font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-secondary)' }}
              >
                Select Bus to Stream As
              </p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Select bus to pair">
                {PAIRING_BUS_OPTIONS.map((opt) => {
                  const active = selectedBusId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedBusId(opt.id)}
                      className="touch-target rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
                      style={{
                        backgroundColor: active ? opt.color : 'var(--surface-interactive)',
                        borderColor: active ? opt.color : 'var(--border-hairline)',
                        color: active ? '#FFFFFF' : 'var(--text-primary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <ol
              className="flex flex-col gap-1.5 ps-4 text-xs sm:text-sm"
              style={{ color: 'var(--text-secondary)', listStyleType: 'decimal' }}
            >
              <li>Scan QR on your phone camera</li>
              <li>Choose Live Cam or Stage Overrides (+1 / -1)</li>
              <li>Live Telemetry Packets sync instantly — 0 B video uploaded</li>
            </ol>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={pairingUrl}
                aria-label="Pairing link"
                data-testid="qr-pairing-url"
                className="font-mono-tabular surface-interactive min-w-0 flex-1 rounded-lg px-2.5 py-2 text-xs"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className="touch-target inline-flex shrink-0 items-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold"
                style={{
                  backgroundColor: copied ? '#10B981' : 'var(--surface-interactive)',
                  borderColor: copied ? '#10B981' : 'var(--border-hairline)',
                  color: copied ? '#0B0E11' : 'var(--text-primary)',
                }}
              >
                {copied ? (
                  <>
                    <Check className="size-3.5" aria-hidden="true" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" aria-hidden="true" />
                    Copy Link
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex flex-col gap-0.5 text-xs" data-testid="qr-sync-mode">
            <span
              className="inline-flex items-center gap-1.5 font-semibold"
              style={{ color: syncMode === 'firebase' ? '#10B981' : '#F59E0B' }}
            >
              <span
                className="inline-block size-2 rounded-full"
                style={{
                  backgroundColor: syncMode === 'firebase' ? '#10B981' : '#F59E0B',
                }}
                aria-hidden="true"
              />
              {syncMode === 'firebase'
                ? 'Firebase Pairing Room'
                : 'Local BroadcastChannel'}
            </span>
            <span style={{ color: 'var(--text-secondary)' }}>
              {syncMode === 'firebase'
                ? 'Cross-device QR sync active. Auto-falls back to local BroadcastChannel when offline.'
                : isFirebaseReady
                  ? 'Local fallback active for this session.'
                  : 'Syncs tabs on this device. Add Firebase env vars for cross-device phone QR sync.'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="touch-target rounded-lg border px-4 py-2 text-xs font-bold text-white"
            style={{
              backgroundColor: 'var(--fleet-green-line-badge)',
              borderColor: 'var(--fleet-green-line)',
            }}
          >
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
