import { describe, expect, it } from 'vitest';
import { runCoverageCases } from '../scripts/lib/coverage';
import { checkCurvePointsIndependent } from '../src/model/independentCheck';

describe('all pair coverage', () => {
  it('produces a known equality point for every ordered pair and model', () => {
    const cases = runCoverageCases();
    const failures = cases.filter((c) => !c.ok);
    if (failures.length) {
      console.log(failures.map((f) => `${f.x}/${f.y} ${f.model}: ${f.detail} x0=${f.x0} y0=${f.y0}`).join('\n'));
    }
    expect(cases).toHaveLength(220);
    expect(failures).toHaveLength(0);
    // A non-empty curve must actually have a branch, not just a passing status.
    for (const c of cases) {
      if (c.curve.status === 'ok' || c.curve.status === 'full-line') {
        expect(c.curve.branches.length, `${c.x}/${c.y} ${c.model}`).toBeGreaterThan(0);
        expect(c.curve.pointCount, `${c.x}/${c.y} ${c.model}`).toBeGreaterThan(0);
      }
    }
  });

  it('validates every drawn point against the independent Eq. (6)/(8) reference', () => {
    const cases = runCoverageCases();
    let totalPoints = 0;
    let failedPoints = 0;
    let maxResidual = 0;
    for (const c of cases) {
      const checked = checkCurvePointsIndependent(
        c.values,
        c.model,
        0.12,
        c.x,
        c.y,
        c.curve.branches,
      );
      totalPoints += checked.pointCount;
      failedPoints += checked.failed;
      maxResidual = Math.max(maxResidual, checked.maxAbsResidual);
      expect(checked.failed, `${c.x}/${c.y} ${c.model}`).toBe(0);
      if (c.curve.status === 'ok' || c.curve.status === 'full-line') {
        expect(checked.pointCount, `${c.x}/${c.y} ${c.model}`).toBeGreaterThan(0);
      }
    }
    expect(totalPoints).toBeGreaterThan(100000);
    expect(maxResidual).toBeLessThanOrEqual(1e-8);
  }, 30000);

  it('transposes all 110 X/Y orderings for both models', () => {
    const cases = runCoverageCases();
    let comparisons = 0;
    for (let i = 0; i < cases.length; i += 1) {
      const a = cases[i];
      const transpose = cases.find((candidate) =>
        candidate.model === a.model &&
        candidate.x === a.y &&
        candidate.y === a.x,
      );
      expect(transpose).toBeDefined();
      if (!transpose) continue;
      comparisons += 1;
      expect(a.curve.status).toBe(transpose.curve.status);
      if (a.curve.status === 'full-area') continue;
      expect(a.curve.branches.length).toBe(transpose.curve.branches.length);
      for (let branchIndex = 0; branchIndex < a.curve.branches.length; branchIndex += 1) {
        const branchA = a.curve.branches[branchIndex];
        const branchB = transpose.curve.branches[branchIndex];
        expect(branchA.points.length).toBe(branchB.points.length);
        for (let pointIndex = 0; pointIndex < branchA.points.length; pointIndex += 1) {
          expect(branchA.points[pointIndex].x).toBeCloseTo(branchB.points[pointIndex].y, 9);
          expect(branchA.points[pointIndex].y).toBeCloseTo(branchB.points[pointIndex].x, 9);
        }
      }
    }
    expect(comparisons).toBe(220);
  }, 30000);
});
