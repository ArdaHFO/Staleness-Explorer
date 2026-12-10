import type { ScenarioSnapshot } from './scenario';
import type { ScenarioSolution } from './solver';

export function scenarioStorageKey(scenario: ScenarioSnapshot): string {
  return JSON.stringify(scenario);
}

export function selectScenariosToRequest(
  visibleScenarios: ScenarioSnapshot[],
  cache: Map<string, ScenarioSolution>,
  inFlight: Set<string>,
): ScenarioSnapshot[] {
  const out: ScenarioSnapshot[] = [];
  for (const scenario of visibleScenarios) {
    const key = scenarioStorageKey(scenario);
    if (!cache.has(key) || inFlight.has(key)) out.push(scenario);
  }
  return out;
}

export interface MergeResult {
  solutions: Map<string, ScenarioSolution>;
  accepted: ScenarioSolution[];
  rejected: Array<{ scenarioId: string; scenarioKey: string; reason: string }>;
}

/**
 * Merge worker responses by scenario id AND immutable scenario key.
 * A late response for an older version, or for a deleted scenario, cannot
 * overwrite/recreate the current solution.
 */
export function mergeWorkerSolutions(
  currentScenarios: ScenarioSnapshot[],
  previous: Map<string, ScenarioSolution>,
  incoming: ScenarioSolution[],
): MergeResult {
  const liveById = new Map(currentScenarios.map((scenario) => [scenario.id, scenario]));
  const next = new Map(previous);
  // Drop solutions whose scenario was deleted or whose snapshot has since changed.
  for (const [id, solution] of [...next.entries()]) {
    const live = liveById.get(id);
    if (!live || live && scenarioStorageKey(live) !== solution.scenarioKey) next.delete(id);
  }
  const accepted: ScenarioSolution[] = [];
  const rejected: MergeResult['rejected'] = [];
  for (const solution of incoming) {
    const live = liveById.get(solution.scenarioId);
    if (!live) {
      rejected.push({ scenarioId: solution.scenarioId, scenarioKey: solution.scenarioKey, reason: 'scenario deleted' });
      continue;
    }
    const key = scenarioStorageKey(live);
    if (solution.scenarioKey !== key) {
      rejected.push({ scenarioId: solution.scenarioId, scenarioKey: solution.scenarioKey, reason: 'stale scenario version' });
      continue;
    }
    next.set(solution.scenarioId, solution);
    accepted.push(solution);
  }
  return { solutions: next, accepted, rejected };
}
