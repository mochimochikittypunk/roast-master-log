import type { DataPoint } from '../types';

export const PREDICTION_WINDOW_SECONDS = 60;
export const PREDICTION_LIMIT_SECONDS = 120;
const MIN_SPAN_SECONDS = 5;

export interface PredictionModel {
    timestamp: number;
    temperature: number;
    rorPerMinute: number;
}
export interface PredictionPoint {
    timestamp: number;
    predictedTemperature: number;
    predictedRoR: number;
}
export interface TemperaturePrediction {
    points: PredictionPoint[];
    status: 'waiting' | 'ready' | 'active' | 'stale' | 'bounded' | 'ended';
    model: PredictionModel | null;
    age: number;
    estimatedTemperature: number | null;
    estimatedAt: number | null;
}

/** Use measured values only. A 60-second secant smooths short input intervals.
 * Interpolate the window boundary so uneven sampling does not change the time window.
 * Anchor the forecast at the latest actual reading, with no acceleration extrapolation.
 */
export function createPredictionModel(readings: DataPoint[]): PredictionModel | null {
    const points = readings.filter(p => !p.isInterpolated && Number.isFinite(p.timestamp)
        && p.timestamp >= 0 && Number.isFinite(p.temperature) && p.temperature >= 0 && p.temperature <= 500)
        .sort((a, b) => a.timestamp - b.timestamp)
        .filter((p, i, sorted) => i === sorted.length - 1 || p.timestamp !== sorted[i + 1].timestamp);
    if (points.length < 2) return null;
    const last = points[points.length - 1];
    let target = Math.max(points[0].timestamp, last.timestamp - PREDICTION_WINDOW_SECONDS);
    // At the turning point, pre-turn cooling must not predict continued cooling after BT rises.
    let direction = 0;
    for (let i = points.length - 2; i >= 0 && points[i + 1].timestamp > target; i--) {
        const sign = Math.sign(points[i + 1].temperature - points[i].temperature);
        if (sign === 0) continue;
        if (direction === 0) direction = sign;
        else if (sign !== direction) { target = Math.max(target, points[i + 1].timestamp); break; }
    }
    if (last.timestamp - target < MIN_SPAN_SECONDS) return null;
    const right = points.findIndex(p => p.timestamp >= target);
    const b = points[right];
    const a = points[Math.max(0, right - 1)];
    const boundaryTemp = a.timestamp === b.timestamp ? b.temperature
        : a.temperature + (b.temperature - a.temperature) * (target - a.timestamp) / (b.timestamp - a.timestamp);
    const rorPerMinute = (last.temperature - boundaryTemp) / (last.timestamp - target) * 60;
    return { timestamp: last.timestamp, temperature: last.temperature, rorPerMinute };
}

/** Render-only prediction. At most 121 points; no timer accumulation or mutation of roast data. */
export function predictTemperature(model: PredictionModel | null, currentTime: number, isRunning: boolean): TemperaturePrediction {
    const result: TemperaturePrediction = { points: [], status: isRunning ? 'waiting' : 'ended', model, age: 0, estimatedTemperature: null, estimatedAt: null };
    if (!isRunning || !model || !Number.isFinite(currentTime)) return result;
    const age = Math.max(0, Math.floor(currentTime - model.timestamp));
    result.age = age;
    if (age === 0) return { ...result, status: 'ready' };
    const horizon = Math.min(age, PREDICTION_LIMIT_SECONDS);
    const points: PredictionPoint[] = [{ timestamp: model.timestamp, predictedTemperature: model.temperature, predictedRoR: model.rorPerMinute }];
    for (let second = 1; second <= horizon; second++) {
        const temperature = model.temperature + model.rorPerMinute / 60 * second;
        if (temperature < 0 || temperature > 500 || !Number.isFinite(temperature)) return { ...result, points, status: 'bounded' };
        points.push({ timestamp: model.timestamp + second, predictedTemperature: temperature, predictedRoR: model.rorPerMinute });
    }
    const stale = age > PREDICTION_LIMIT_SECONDS;
    return { ...result, points, status: stale ? 'stale' : 'active', estimatedTemperature: stale ? null : points.at(-1)!.predictedTemperature, estimatedAt: stale ? null : points.at(-1)!.timestamp };
}
