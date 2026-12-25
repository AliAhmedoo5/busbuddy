import type { FleetType } from '../domain/types';

interface VehicleSilhouetteProps {
  fleetType: FleetType;
  accentColor: string;
}

export function VehicleSilhouette({ fleetType, accentColor }: VehicleSilhouetteProps) {
  if (fleetType === 'green-line') {
    return (
      <svg
        width="54"
        height="16"
        viewBox="0 0 54 16"
        aria-hidden="true"
        data-testid="silhouette-green-line"
        className="shrink-0"
      >
        <rect x="1" y="2" width="23" height="10" rx="2" fill="none" stroke={accentColor} strokeWidth="1.5" />
        <rect x="26" y="4" width="3" height="6" fill={accentColor} opacity="0.7" />
        <rect x="30" y="2" width="23" height="10" rx="2" fill="none" stroke={accentColor} strokeWidth="1.5" />
        <circle cx="7" cy="13.5" r="1.8" fill={accentColor} />
        <circle cx="19" cy="13.5" r="1.8" fill={accentColor} />
        <circle cx="36" cy="13.5" r="1.8" fill={accentColor} />
        <circle cx="47" cy="13.5" r="1.8" fill={accentColor} />
      </svg>
    );
  }

  return (
    <svg
      width="34"
      height="16"
      viewBox="0 0 34 16"
      aria-hidden="true"
      data-testid="silhouette-pbs"
      className="shrink-0"
    >
      <rect x="1" y="2" width="32" height="10" rx="2" fill="none" stroke={accentColor} strokeWidth="1.5" />
      <circle cx="8" cy="13.5" r="1.8" fill={accentColor} />
      <circle cx="26" cy="13.5" r="1.8" fill={accentColor} />
    </svg>
  );
}
