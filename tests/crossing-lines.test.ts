import { describe, expect, it } from 'vitest';
import { checkCurvePointsIndependent } from '../src/model/independentCheck';
import { solveCurve } from '../src/model/solver';
import { transpose } from './fixtures/fix-review-v2';
import { lobe, v3Cases } from './fixtures/fix-review-v3';
import { crossing, crossingAlpha, crossingGeometry } from './fixtures/crossing-lines';

describe('branches at an isolated full line', () => {
  it.each([false, true])('covers both cuts at B=0 and the full alpha=1/6 line (transpose=%s)', (flip) => {
    const s = flip ? transpose(crossing) : crossing;
    const curve = solveCurve(s, 'averse', 0.125);
    expect(curve.status).toBe('ok');
    expect(curve.branches).toHaveLength(2);
    const geometry = crossingGeometry(curve.branches.map(({ points }) => points), !flip);
    expect(geometry.coveredCuts).toEqual([true, true]);
    expect(geometry.horizontal).toHaveLength(1);
    expect(geometry.horizontal[0][0]).toEqual({ alpha: 0, B: 0 });
    expect(geometry.horizontal[0].at(-1)).toEqual({ alpha: 1, B: 0 });
    expect(geometry.horizontal[0].some(({ alpha }) => Math.abs(alpha - crossingAlpha) < 1e-12)).toBe(true);
    expect(geometry.vertical).toHaveLength(1);
    expect(geometry.vertical[0][0].B).toBe(0);
    expect(geometry.vertical[0].at(-1)?.B).toBe(2);
    expect(checkCurvePointsIndependent(s.constants, 'averse', 0.125, s.xParam, s.yParam, curve.branches).failed).toBe(0);
  });

  it.each([false, true])('retains only the vertical line when B=0 is outside the window (transpose=%s)', (flip) => {
    const clipped = { ...crossing, yWindow: { min: 0.5, max: 2 } };
    const s = flip ? transpose(clipped) : clipped;
    const curve = solveCurve(s, 'averse', 0.125);
    const geometry = crossingGeometry(curve.branches.map(({ points }) => points), !flip);
    expect(curve.status).toBe('full-line');
    expect(curve.branches).toHaveLength(1);
    expect(geometry.horizontal).toEqual([]);
    expect(geometry.vertical).toHaveLength(1);
    expect(geometry.vertical[0][0].B).toBe(0.5);
    expect(geometry.vertical[0].at(-1)?.B).toBe(2);
  });

  it('does not continue a branch through a zero coefficient with a nonzero cost difference', () => {
    const s = { ...crossing, constants: { ...crossing.constants, R: 0.5001 } };
    const curve = solveCurve(s, 'averse', 0.125);
    expect(curve.branches).toHaveLength(1);
    const [branch] = curve.branches;
    expect(branch.kind).toBe('curve');
    expect(branch.points[0].x).toBeCloseTo((0.2 + 0.0001 / 2) / 1.2, 13);
    expect(branch.points.every(({ x, y }) => x > crossingAlpha && y > 0)).toBe(true);
  });

  it('keeps mathematically separated visible pieces disconnected', () => {
    const input = { ...v3Cases.wide, yWindow: { min: 0.79, max: 0.8 } };
    for (const flip of [false, true]) {
      const s = flip ? transpose(input) : input;
      const curve = solveCurve(s, 'averse', 0.12);
      expect(curve.branches).toHaveLength(2);
      const q = ({ x, y }: { x: number; y: number }) => flip ? y : x;
      expect(q(curve.branches[0].points.at(-1)!)).toBeCloseTo(lobe.start, 11);
      expect(q(curve.branches[1].points[0])).toBeCloseTo(lobe.end, 11);
      expect(curve.branches.every(({ points }) =>
        points.every((point) => q(point) < lobe.interiorQ) ||
        points.every((point) => q(point) > lobe.interiorQ)
      )).toBe(true);
    }
  });
});
