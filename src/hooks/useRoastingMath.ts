import { useMemo } from 'react';
import { DataPoint, RoastEvent, RoastPhase } from '@/types';
import { calculateDTR, calculatePhaseRatios, estimateFinishTime, estimateYellowTime } from '@/lib/roast-math';

export interface PhaseRatios {
    drying: number;     // 0-100%
    maillard: number;   // 0-100%
    development: number; // 0-100% (= DTR)
}

export const useRoastingMath = (
    currentTime: number,
    events: RoastEvent[],
    dataPoints: DataPoint[]
) => {
    // Determine Phase
    const currentPhase: RoastPhase = useMemo(() => {
        const hasEnd = events.some(e => e.type === 'end');
        if (hasEnd) return 'ended';

        const hasFC = events.some(e => e.name === '1st Crack' || e.name === 'First Crack');
        if (hasFC) return 'development';

        const hasYellow = events.some(e => e.name === 'Yellow' || e.name === 'Dry End');
        if (hasYellow) return 'maillard';

        return 'drying';
    }, [events]);

    const firstCrack = events.find(e => e.name === '1st Crack' || e.name === 'First Crack') ?? null;
    const developmentTime = firstCrack ? Math.max(0, currentTime - firstCrack.timestamp) : 0;

    // All displayed development seconds and percentages share the same clock and origin.
    const dtr = calculateDTR(developmentTime, currentTime);

    // Estimate End Time for specific DTR target
    const getEstimatedEndTime = (targetDTR: number) => {
        if (!firstCrack) return null;
        return estimateFinishTime(firstCrack.timestamp, targetDTR);
    };

    // Yellow Point auto-estimation (when Yellow not manually entered)
    const effectiveYellowTime = useMemo(() => {
        const yellowEvent = events.find(e => e.name === 'Yellow' || e.name === 'Dry End');
        if (yellowEvent) return yellowEvent.timestamp;

        // Yellow not entered → estimate 170°C arrival time from dataPoints
        return estimateYellowTime(dataPoints);
    }, [events, dataPoints]);

    const fcTime = firstCrack?.timestamp ?? null;
    const phaseOrderInvalid = effectiveYellowTime !== null && fcTime !== null && effectiveYellowTime > fcTime;
    const phaseRatios = useMemo<PhaseRatios>(() => calculatePhaseRatios(currentTime, effectiveYellowTime, fcTime)
        ?? { drying: 0, maillard: 0, development: 0 }, [currentTime, effectiveYellowTime, fcTime]);

    return { currentPhase, dtr, developmentTime, firstCrack, getEstimatedEndTime, phaseRatios, phaseOrderInvalid };
};
