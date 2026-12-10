import type { ScenarioSnapshot } from './model/scenario';
import type { ScenarioSolution } from './model/solver';

export interface WorkerRequest {
  token: number;
  scenarios: ScenarioSnapshot[];
}

export interface WorkerResponse {
  token: number;
  solutions: ScenarioSolution[];
  workerElapsedMs: number;
}
