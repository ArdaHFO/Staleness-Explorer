import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkCurvePointsIndependent } from '../src/model/independentCheck';
import type { ScenarioSnapshot } from '../src/model/scenario';
import { solveCurve } from '../src/model/solver';

interface Fixture {
  fixtureId: string;
  sourceFile: string;
  scenario: ScenarioSnapshot;
}

const fixtures = JSON.parse(readFileSync(join(process.cwd(), 'tests', 'fixtures', 'registered-scenarios.json'), 'utf8')) as Fixture[];

describe('15 recorded scenarios reproduced with independent residual checks', () => {
  it('reproduces every fixture and checks every drawn point against Eq. (6)/(8)', () => {
    expect(fixtures).toHaveLength(15);
    const reports: any[] = [];
    let totalPoints = 0;
    let failedPoints = 0;
    let maxResidual = 0;
    for (const fixture of fixtures) {
      const scenario = fixture.scenario;
      for (const model of scenario.models) {
        for (const target of scenario.targets) {
          const curve = solveCurve(scenario, model, target);
          expect(curve.status, `${fixture.fixtureId} ${model} ${target}`).not.toBe('invalid');
          if (curve.status === 'ok' || curve.status === 'full-line') {
            expect(curve.branches.length, `${fixture.fixtureId} has no branch`).toBeGreaterThan(0);
          }
          if (fixture.sourceFile.includes('full-area')) expect(curve.status).toBe('full-area');
          if (fixture.sourceFile.includes('full-line')) expect(curve.status).toBe('full-line');
          if (fixture.sourceFile.includes('empty-window')) expect(curve.status).toBe('empty');
          if (fixture.sourceFile.includes('ra-two-roots')) {
            expect(curve.branches.filter((branch) => branch.kind === 'curve')).toHaveLength(2);
            expect(curve.tangentPoints.length).toBeGreaterThan(0);
          }
          const checked = checkCurvePointsIndependent(
            scenario.constants,
            model,
            target,
            scenario.xParam,
            scenario.yParam,
            curve.branches,
          );
          totalPoints += checked.pointCount;
          failedPoints += checked.failed;
          maxResidual = Math.max(maxResidual, checked.maxAbsResidual);
          reports.push({
            fixtureId: fixture.fixtureId,
            sourceFile: fixture.sourceFile,
            model,
            target,
            status: curve.status,
            branches: curve.branches.length,
            points: checked.pointCount,
            failed: checked.failed,
            maxAbsResidual: checked.maxAbsResidual,
          });
        }
      }
    }
    expect(failedPoints).toBe(0);
    expect(totalPoints).toBeGreaterThan(1000);
    expect(maxResidual).toBeLessThanOrEqual(1e-8);
    console.log(JSON.stringify({ totalPoints, failedPoints, maxResidual, cases: reports.length }, null, 2));
  }, 30000);
});
