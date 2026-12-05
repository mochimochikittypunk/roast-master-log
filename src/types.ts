export type RoastPhase = 'drying' | 'maillard' | 'development' | 'cooling' | 'ended';

export interface DataPoint {
    timestamp: number; // seconds from start (x-axis)
    recordedAt?: number; // wall-clock time when the reading was confirmed
    temperature: number; // BT (Bean Temp)
    ror?: number; // Rate of Rise (derived)
    gas?: number; // Burner output (%) for Loring logs
    damper?: number; // Legacy import only; new logs do not record exhaust
    isInterpolated?: boolean; // true = auto-generated from RoR interpolation
}

export interface RoastEvent {
    name: string;
    timestamp: number;
    temperature: number | null; // events do not require a temperature reading
    type: 'start' | 'phase_change' | 'user_note' | 'end';
    source?: 'manual' | 'temperature'; // temperature = inferred threshold crossing
}

export interface ControlChange {
    id: string;
    timestamp: number;
    control: 'gas' | 'damper'; // damper is accepted only for legacy imports
    from: number;
    value: number;
}

export interface MachineSettings {
    name: string;
    probe: string;
    gasMax: number;
    gasUnit: string;
}

export interface RoastSession {
    id: string;
    status: 'ready' | 'running' | 'ended';
    startedAt: number | null;
    duration: number;
    beanName: string;
    beanId: string | null;
    beanWeight: string;
    machine: MachineSettings;
    notes: string;
    dataPoints: DataPoint[];
    events: RoastEvent[];
    controls: ControlChange[];
    currentGas: number;
    currentDamper?: number; // Legacy import only
}

export interface RoastStore {
    version: 1;
    draft: RoastSession;
    logs: RoastSession[];
    ghostId: string | null;
}

export interface RoastConfig {
    weight: number; // Green bean weight in grams
    title: string;
}
