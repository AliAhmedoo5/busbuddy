import type { FairRickshawEstimate, TripOption, VerdictResult } from './types';

export function computeVerdict(
  trip: TripOption,
  rickshaw: FairRickshawEstimate
): VerdictResult {
  const pkrSaved = Math.max(0, rickshaw.midpointPkr - trip.totalCostPkr);
  const isPacked = trip.worstCrowdTier.id === 'packed-overloaded';

  if (isPacked || trip.totalWaitMin > 20) {
    const reason = isPacked
      ? `Bus is ${trip.worstCrowdTier.displayLabel}`
      : `Wait is ${trip.totalWaitMin} min (> 20 min)`;
    return {
      type: 'SWITCH',
      headline: `SWITCH • ${reason}`,
      detail: `Consider the next bus, an alternate transfer, or a fair-fare rickshaw (Rs. ${rickshaw.lowPkr}–${rickshaw.highPkr}).`,
      pkrSavedVsRickshaw: pkrSaved,
      recommendedAction: 'Switch to next bus or fair rickshaw',
    };
  }

  if (trip.totalWaitMin <= 15) {
    return {
      type: 'WAIT',
      headline: `WAIT • Save Rs. ${pkrSaved}`,
      detail: `${trip.totalWaitMin} min wait, ${trip.worstCrowdTier.displayLabel}. Total Rs. ${trip.totalCostPkr} vs. Rs. ${rickshaw.lowPkr}–${rickshaw.highPkr} rickshaw.`,
      pkrSavedVsRickshaw: pkrSaved,
      recommendedAction: 'Board incoming bus',
    };
  }

  return {
    type: 'BORDERLINE',
    headline: `BORDERLINE • ${trip.totalWaitMin} min wait`,
    detail: `Save Rs. ${pkrSaved} by waiting (${trip.worstCrowdTier.displayLabel}), or save time with a fair rickshaw (Rs. ${rickshaw.lowPkr}–${rickshaw.highPkr}).`,
    pkrSavedVsRickshaw: pkrSaved,
    recommendedAction: 'Compare wait time vs. rickshaw fare',
  };
}
