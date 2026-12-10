/// <reference lib="webworker" />
import { solveScenario } from './model/solver';
import type { WorkerRequest, WorkerResponse } from './workerTypes';

const worker = self as unknown as DedicatedWorkerGlobalScope;

worker.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const started = performance.now();
  const { token, scenarios } = event.data;
  const solutions = scenarios.map((scenario) => solveScenario(scenario));
  const response: WorkerResponse = {
    token,
    solutions,
    workerElapsedMs: performance.now() - started,
  };
  worker.postMessage(response);
};

export {};
