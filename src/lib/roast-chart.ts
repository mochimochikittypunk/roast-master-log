import type { RoastSession } from '../types';
import type { PredictionPoint } from './roast-prediction';
import { chartPoints } from './roast-session';

type ChartRow = ReturnType<typeof chartPoints>[number] & {
    ghostTemperature?: number;
    predictedTemperature?: number;
    predictedRoR?: number;
};

/** Indexed joins keep the render work linear before the final time sort. */
export function buildChartRows(session: RoastSession, ghost?: RoastSession | null, prediction: PredictionPoint[] = []): ChartRow[] {
    const rows = new Map<number, ChartRow>();
    for (const point of chartPoints(session)) rows.set(point.timestamp, { ...point });
    for (const event of session.events) {
        if (!rows.has(event.timestamp)) rows.set(event.timestamp, { timestamp: event.timestamp });
    }
    if (session.status === 'ended' && !rows.has(session.duration)) rows.set(session.duration, { timestamp: session.duration });
    for (const point of ghost?.dataPoints ?? []) rows.set(point.timestamp, { ...rows.get(point.timestamp), timestamp: point.timestamp, ghostTemperature: point.temperature });
    for (const point of prediction) rows.set(point.timestamp, { ...rows.get(point.timestamp), timestamp: point.timestamp, predictedTemperature: point.predictedTemperature, predictedRoR: point.predictedRoR });
    return [...rows.values()].sort((a, b) => a.timestamp - b.timestamp);
}
