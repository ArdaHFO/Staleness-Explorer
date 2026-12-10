import { describe, expect, it } from 'vitest';
import { evaluateCore, thresholdAge } from '../src/model/model';
import { PARAM_SPECS } from '../src/model/params';
import { solveCurve } from '../src/model/solver';
import { scenario, values, distanceToCurve } from './helpers';

const tangentScenario = () =>
  scenario(
    { alpha: 0, Cop: 0.5, ell: 0, lambda: 2, pd: 1, R: 0.5 },
    'R',
    'q',
    [0.2],
    ['averse'],
    { x: { min: 0.01, max: 2 }, y: { min: 0, max: 1 } },
  );

describe('deterministic geometry and state cases', () => {
  it('handles closed endpoints and the p_d=1 stop', () => {
    const curve = solveCurve(scenario(), 'neutral', 0.12);
    expect(curve.status).toBe('ok');
    const points = curve.branches.flatMap((branch) => branch.points);
    expect(points[0].x).toBe(0);
    expect(points[0].y).toBeCloseTo(0.4 / 1.22, 15);
    expect(points[points.length - 1].x).toBeCloseTo(41 / 45, 15);
    expect(points[points.length - 1].y).toBeCloseTo(1, 15);
    for (const point of points) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(1);
    }
  });

  it('keeps two tangent branches, a single tangency point, and near-equal roots distinct', () => {
    const rt = 1.2 - 1 / Math.SQRT2;
    const qt = (1 + 1 / Math.SQRT2) / 2;
    const curve = solveCurve(tangentScenario(), 'averse', 0.2);
    const curves = curve.branches.filter((branch) => branch.kind === 'curve');
    expect(curves).toHaveLength(2);
    for (const branch of curves) {
      expect(branch.points[0].x).toBeCloseTo(rt, 12);
      expect(branch.points[0].y).toBeCloseTo(qt, 12);
    }
    expect(curve.tangentPoints).toHaveLength(1);
    expect(curve.tangentPoints[0].x).toBeCloseTo(rt, 12);
    expect(curve.tangentPoints[0].y).toBeCloseTo(qt, 12);

    const near = tangentScenario();
    near.xWindow = { min: rt + 1e-6, max: rt + 1e-4 };
    const nearCurve = solveCurve(near, 'averse', 0.2);
    const nearBranches = nearCurve.branches.filter((branch) => branch.kind === 'curve');
    expect(nearBranches.length).toBe(2);
    const ends = nearBranches.map((branch) => branch.points[branch.points.length - 1].y).sort((a, b) => a - b);
    expect(ends[0]).toBeLessThan(qt);
    expect(ends[1]).toBeGreaterThan(qt);
    expect(ends[1] - ends[0]).toBeGreaterThan(1e-8);
  });

  it('represents a single window-edge tangency point', () => {
    const rt = 1.2 - 1 / Math.SQRT2;
    const qt = (1 + 1 / Math.SQRT2) / 2;
    const single = tangentScenario();
    single.xWindow = { min: rt, max: rt + 1e-9 };
    single.yWindow = { min: qt, max: qt + 1e-12 };
    const curve = solveCurve(single, 'averse', 0.2);
    expect(curve.status).toBe('ok');
    expect(curve.branches).toHaveLength(1);
    expect(curve.branches[0].kind).toBe('point');
    expect(curve.branches[0].points[0].x).toBeCloseTo(rt, 12);
    expect(curve.branches[0].points[0].y).toBeCloseTo(qt, 12);
  });

  it('represents a full equality area without inventing a curve', () => {
    const full = scenario(
      { B: 0, Cop: 0.5, R: 0.496, ell: 0, pd: 0.8 },
      'lambda',
      'alpha',
      [0.12],
      ['neutral'],
      { x: { min: 0.001, max: 5 }, y: { min: 0, max: 1 } },
    );
    const core = evaluateCore(full.constants, 'neutral', 0.12);
    expect(Math.abs(core.F)).toBeLessThan(1e-12);
    const curve = solveCurve(full, 'neutral', 0.12);
    expect(curve.status).toBe('full-area');
    expect(curve.branches).toHaveLength(0);
    expect(curve.pointCount).toBe(0);
  });

  it('represents an entire solved-axis equality line when the solved variable is ineffective', () => {
    const line = scenario(
      {},
      'lambda',
      'mu',
      [0.12],
      ['neutral'],
      { x: { min: 0.001, max: 5 }, y: { min: 0, max: 5 } },
    );
    const curve = solveCurve(line, 'neutral', 0.12);
    expect(curve.status).toBe('full-line');
    expect(curve.branches).toHaveLength(1);
    expect(curve.branches[0].kind).toBe('line');
    expect(curve.branches[0].points).toEqual([
      { x: 0.001, y: 0 },
      { x: 5, y: 0 },
    ]);
  });

  it('draws an axis-parallel line for a risk-neutral lambda axis', () => {
    const parallel = scenario(
      { q: 0.8, pd: 0.8 },
      'lambda',
      'pd',
      [0.12],
      ['neutral'],
      { x: { min: 0.001, max: 5 }, y: { min: 0, max: 1 } },
    );
    const curve = solveCurve(parallel, 'neutral', 0.12);
    expect(curve.status).toBe('ok');
    const all = curve.branches.flatMap((branch) => branch.points);
    expect(all.length).toBeGreaterThan(100);
    expect(all.every((point) => Math.abs(point.y - 0.8) < 1e-12)).toBe(true);
  });

  it('marks a curve outside the selected window as empty (not as passed)', () => {
    const empty = scenario({}, 'q', 'pd', [0.12], ['neutral'], {
      x: { min: 0.95, max: 1 },
      y: { min: 0, max: 1 },
    });
    const curve = solveCurve(empty, 'neutral', 0.12);
    expect(curve.status).toBe('empty');
    expect(curve.emptyReason).toBe('no-pay-first-region');
    expect(curve.message).toBe('Direct restoration throughout the selected window.');
    expect(curve.branches).toHaveLength(0);
  });

  it('explicitly separates threshold statuses at inner signs and T=1', () => {
    expect(thresholdAge(values({ q: 0.5, pd: 8 / 13 }), 'neutral').status).toBe('valid');
    expect(thresholdAge(values({ q: 0.5, pd: 8 / 13 }), 'neutral').T).toBe(0);
    expect(thresholdAge(values({ pd: 0.99, q: 0.5 }), 'neutral').status).toBe('pay-first-all-ages');
    expect(thresholdAge(values({ q: 0.8, pd: 20 / 69 }), 'neutral').status).toBe('no-valid-age');
    expect(thresholdAge(values({ pd: 0, q: 0.5 }), 'neutral').status).toBe('direct-all-ages');
  });

  it('is numerically stable at probability and value boundaries', () => {
    const cases = [
      { q: 0, pd: 1, alpha: 0, B: 0, R: 0.001, lambda: 0.001 },
      { q: 1, pd: 0, alpha: 1, B: 0, R: 0.001, lambda: 0.001 },
      { q: 1, pd: 1, alpha: 1, B: 0, R: 2, lambda: 5 },
      { q: 0, pd: 0, alpha: 0, B: 0, R: 0.001, lambda: 5 },
      { q: 0.999999, pd: 0.000001, alpha: 0.999999, B: 1e-9, R: 1e-9, lambda: 5 },
      { q: 0.000001, pd: 0.999999, alpha: 1e-9, B: 1e9, R: 1e9, lambda: 1e-9 },
    ];
    for (const overrides of cases) {
      for (const model of ['neutral', 'averse'] as const) {
        const curve = solveCurve(scenario(overrides, 'q', 'pd', [0.9999], [model]), model, 0.9999);
        expect(['ok', 'empty', 'full-line', 'full-area', 'invalid']).toContain(curve.status);
        for (const branch of curve.branches) {
          for (const point of branch.points) {
            expect(Number.isFinite(point.x)).toBe(true);
            expect(Number.isFinite(point.y)).toBe(true);
          }
        }
      }
    }
  });

  it('has a proper half-open target domain at the reference level', () => {
    expect(() => evaluateCore(values(), 'neutral', 1)).toThrow();
    expect(() => evaluateCore(values(), 'neutral', -1e-9)).toThrow();
    expect(() => evaluateCore(values(), 'neutral', 0.999999)).not.toThrow();
  });

  it('draws a tau=0 contour only through F(0)=0 points', () => {
    const curve = solveCurve(scenario({}, 'q', 'pd', [0], ['neutral']), 'neutral', 0);
    expect(curve.status).toBe('ok');
    expect(distanceToCurve(curve, 0.5, 8 / 13)).toBeLessThan(1e-7);
    expect(distanceToCurve(curve, 0, 0.5)).toBeGreaterThan(0.05);
    expect(evaluateCore(values({ q: 0.5, pd: 8 / 13 }), 'neutral', 0).F).toBeCloseTo(0, 14);
    expect(evaluateCore(values({ q: 0, pd: 0.5 }), 'neutral', 0).F).toBeGreaterThan(0.1);
  });

  it('does not treat an unrelated curve as the selected known point', () => {
    const curve = solveCurve(tangentScenario(), 'averse', 0.2);
    expect(distanceToCurve(curve, 0.5, 0.8)).toBeLessThan(2e-5);
    expect(distanceToCurve(curve, 0.5, 0.2)).toBeGreaterThan(0.1);
  });
});
