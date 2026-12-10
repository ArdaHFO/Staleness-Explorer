import { describe, expect, it } from 'vitest';
import type { ScenarioSnapshot } from '../src/model/scenario';
import type { ScenarioSolution } from '../src/model/solver';
import {
  mergeWorkerSolutions,
  scenarioStorageKey,
  selectScenariosToRequest,
} from '../src/model/solutionState';
import { makeDefaultScenario } from '../src/model/scenario';

function scenario(id: string, R: number): ScenarioSnapshot {
  return {
    ...makeDefaultScenario(),
    id,
    constants: { ...makeDefaultScenario().constants, R },
    createdAt: `2026-12-09T00:00:0${id.slice(1)}.000Z`,
  };
}

function solution(s: ScenarioSnapshot): ScenarioSolution {
  return {
    scenarioId: s.id,
    scenarioKey: scenarioStorageKey(s),
    curves: [],
    elapsedMs: 1,
  };
}

describe('scenario-version worker response handling', () => {
  it('keeps S2 and S3 when responses arrive in reverse order', () => {
    const s2 = scenario('S2', 0.2);
    const s3 = scenario('S3', 0.3);
    const m1 = mergeWorkerSolutions([s2, s3], new Map(), [solution(s3), solution(s2)]);
    expect([...m1.solutions.keys()].sort()).toEqual(['S2', 'S3']);
    expect(m1.rejected).toHaveLength(0);
  });

  it('lets the latest version of the same scenario win over a late old response', () => {
    const oldS2 = scenario('S2', 0.2);
    const newS2 = { ...oldS2, constants: { ...oldS2.constants, R: 0.9 }, createdAt: '2026-12-09T01:00:00.000Z' };
    const mine = solution(oldS2);
    const m = mergeWorkerSolutions([newS2], new Map([['S2', solution(newS2)]]), [mine]);
    expect(m.rejected[0]?.reason).toBe('stale scenario version');
    expect(m.solutions.get('S2')!.scenarioKey).toBe(scenarioStorageKey(newS2));
  });

  it('does not resurrect a deleted scenario from a late response', () => {
    const s2 = scenario('S2', 0.2);
    const m = mergeWorkerSolutions([], new Map(), [solution(s2)]);
    expect(m.solutions.size).toBe(0);
    expect(m.rejected[0]?.reason).toBe('scenario deleted');
  });

  it('requests in-flight scenarios again when a new scenario appears', () => {
    const s2 = scenario('S2', 0.2);
    const s3 = scenario('S3', 0.3);
    const selected = selectScenariosToRequest([s2, s3], new Map(), new Set([scenarioStorageKey(s2)]));
    expect(selected.map((s) => s.id).sort()).toEqual(['S2', 'S3']);
  });
});
