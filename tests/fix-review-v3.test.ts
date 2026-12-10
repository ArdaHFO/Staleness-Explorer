import { describe, expect, it } from 'vitest';
import { checkCurvePointsIndependent } from '../src/model/independentCheck';
import { solveCurve, type CurveResult } from '../src/model/solver';
import { targetLabel } from '../src/ui/format';
import { transpose } from './fixtures/fix-review-v2';
import { lobe, nearAges, qRootInRoundingInterval, roundedNearQOne, v3Cases } from './fixtures/fix-review-v3';
import { yAtX } from './helpers';

function canonical(curve: CurveResult, firstAxis: string) {
  return curve.xParam === firstAxis ? curve : {
    ...curve,
    branches: curve.branches.map((branch) => ({
      ...branch, points: branch.points.map(({ x, y }) => ({ x: y, y: x })),
    })),
  };
}

describe('Fix Review v3', () => {
  it.each([false, true])('1: keeps the same narrow branch in wide and zoomed windows (transpose=%s)', (flip) => {
    for (const input of [v3Cases.wide, v3Cases.narrow]) {
      const s = flip ? transpose(input) : input;
      const curve = solveCurve(s, 'averse', 0.12);
      expect(curve.status).toBe('ok');
      const geometry = canonical(curve, 'q');
      expect(geometry.branches).toHaveLength(1);
      const [branch] = geometry.branches;
      expect(branch.kind).toBe('curve');
      expect(branch.points[0].x).toBeCloseTo(lobe.start, 11);
      expect(branch.points[0].y).toBeCloseTo(0.8, 14);
      expect(branch.points.at(-1)?.x).toBeCloseTo(lobe.end, 11);
      expect(branch.points.at(-1)?.y).toBeCloseTo(0.8, 14);
      expect(yAtX(geometry, lobe.interiorQ)).toBeCloseTo(lobe.interiorPd, 7);
      expect(checkCurvePointsIndependent(s.constants, 'averse', 0.12, s.xParam, s.yParam, curve.branches).failed).toBe(0);
    }
  });

  it.each([false, true])('1: finds a lone contact with the viewport edge (transpose=%s)', (flip) => {
    const s = flip ? transpose(v3Cases.touching) : v3Cases.touching;
    const curve = canonical(solveCurve(s, 'averse', 0.2), 'q');
    expect(curve.status).toBe('ok');
    expect(curve.branches).toHaveLength(1);
    expect(curve.branches[0].kind).toBe('point');
    expect(curve.branches[0].points[0].x).toBeCloseTo(0.8, 13);
    expect(curve.branches[0].points[0].y).toBeCloseTo(0.5, 14);
  });

  it('1: keeps separate segments on either side of an excluded interval within one sample cell', () => {
    const curve = solveCurve({ ...v3Cases.wide, yWindow: { min: 0.79, max: 0.8 } }, 'averse', 0.12);
    expect(curve.branches).toHaveLength(2);
    expect(curve.branches[0].points.at(-1)?.x).toBeCloseTo(lobe.start, 11);
    expect(curve.branches[1].points[0].x).toBeCloseTo(lobe.end, 11);
    expect(curve.branches[1].points.at(-1)?.x).toBe(1);
  });

  it.each([false, true])('2: retains the nearest floating-point upper q root across all mu (transpose=%s)', (flip) => {
    expect(qRootInRoundingInterval()).toBe(true);
    const s = flip ? transpose(v3Cases.nearQOne) : v3Cases.nearQOne;
    const curve = solveCurve(s, 'averse', 0);
    expect(curve.status).toBe('ok');
    const [branch] = canonical(curve, 'mu').branches;
    expect(curve.branches).toHaveLength(1);
    expect(branch.points[0]).toEqual({ x: 0, y: roundedNearQOne });
    expect(branch.points.at(-1)).toEqual({ x: 5, y: roundedNearQOne });
    expect(branch.points.every(({ y }) => y === roundedNearQOne && y < 1)).toBe(true);
    expect(checkCurvePointsIndependent(s.constants, 'averse', 0, s.xParam, s.yParam, curve.branches).failed).toBe(0);
  });

  it.each([false, true])('3: records tangent points only inside the scenario window (transpose=%s)', (flip) => {
    const hidden = flip ? transpose(v3Cases.overlay) : v3Cases.overlay;
    const shown = flip ? transpose(v3Cases.overlayWide) : v3Cases.overlayWide;
    expect(solveCurve(hidden, 'averse', 0.12)).toMatchObject({ status: 'empty', branches: [], tangentPoints: [] });
    const curve = solveCurve(shown, 'averse', 0.12);
    expect(curve.branches).toHaveLength(2);
    expect(curve.tangentPoints).toHaveLength(1);
    const t = curve.tangentPoints[0];
    expect(flip ? t.y : t.x).toBeCloseTo(0.0605387645842006, 13);
    expect(flip ? t.x : t.y).toBeCloseTo(0.884110639798688, 13);
  });

  it('4: displays near-equal ages distinctly and keeps the ordinary labels short', () => {
    expect(nearAges.map(targetLabel)).toEqual(['τ₀=0.99999999998', 'τ₀=0.99999999999']);
    expect([0.12, 0.13, 0.14].map(targetLabel)).toEqual(['τ₀=0.12', 'τ₀=0.13', 'τ₀=0.14']);
    expect(targetLabel(1 - Number.EPSILON / 2)).toBe('τ₀=0.9999999999999999');
  });
});
