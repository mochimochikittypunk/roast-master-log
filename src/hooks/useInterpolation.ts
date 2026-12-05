'use client';

import { useMemo } from 'react';
import type { DataPoint } from '@/types';
import { createPredictionModel, predictTemperature } from '@/lib/roast-prediction';

/** Derive the model only when measurements change, and the preview only when elapsed seconds change. */
export function useInterpolation(readings: DataPoint[], currentTime: number, isRunning: boolean) {
    const model = useMemo(() => createPredictionModel(readings), [readings]);
    return useMemo(() => predictTemperature(model, currentTime, isRunning), [model, currentTime, isRunning]);
}
