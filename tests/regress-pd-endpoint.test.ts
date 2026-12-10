import { describe, expect, it } from 'vitest';
import { DEFAULT_VALUES, type ParamValues } from '../src/model/params';
import { evaluateIndependent } from '../src/model/model';
import { independentResidual } from '../src/model/independentCheck';
import { solveCurve } from '../src/model/solver';
import { scenario, distanceToCurve } from './helpers';

const EXPECTED = [
  { target: 0.12, neutral: 0.9111111111, averse: 0.6773698317 },
  { target: 0.13, neutral: 0.9222222222, averse: 0.6912290036 },
  { target: 0.14, neutral: 0.9333333333, averse: 0.7054025327 },
];

function baseValues(): ParamValues {
  return {
    ...DEFAULT_VALUES,
    B: 1,
    S: 1,
    Tb: 1,
    mu: 0,
    alpha: 0.1,
    Cop: 0.1,
    R: 0.35,
    ell: 0.05,
    lambda: 1,
  };
}

function independentCEnd(values: ParamValues, target: number, model: 'neutral' | 'averse'): number {
  const k = model === 'averse' ? values.lambda / 2 : 0;
  const c = (q: number) => {
    const ref = evaluateIndependent({ ...values, q }, model, target);
    return (values.R + values.ell + k * ref.sdRest) / ref.expectedRest - 1;
  };
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    if (c(mid) < 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

describe('risk-averse p_d=1 endpoint regression', () => {
  for (const row of EXPECTED) {
    for (const model of ['neutral', 'averse'] as const) {
      it(`q–p_d ${model} tau=${row.target} ends at p_d=1 and q=${model === 'neutral' ? row.neutral : row.averse}`, () => {
        const values = baseValues();
        const expectedQ = model === 'neutral' ? row.neutral : row.averse;
        const s = scenario(values, 'q', 'pd', [row.target], [model], {
          x: { min: 0, max: 1 },
          y: { min: 0, max: 1 },
        });
        const curve = solveCurve(s, model, row.target);
        expect(curve.status).toBe('ok');
        const points = curve.branches.flatMap((branch) => branch.points);
        expect(points.length).toBeGreaterThan(100);
        const endpoint = points[points.length - 1];
        expect(endpoint.y).toBeCloseTo(1, 12);
        expect(Math.abs(endpoint.x - expectedQ)).toBeLessThanOrEqual(1e-7);
        expect(points.every((point) => point.x <= expectedQ + 1e-7)).toBe(true);
        expect(distanceToCurve(curve, expectedQ, 1)).toBeLessThan(1e-7);

        const independent = independentResidual({ ...values, q: expectedQ, pd: 1 }, model, row.target);
        expect(Math.abs(independent.residual)).toBeLessThanOrEqual(independent.tolerance);
        const independentEnd = independentCEnd(values, row.target, model);
        expect(Math.abs(independentEnd - expectedQ)).toBeLessThanOrEqual(1e-9);
      });

      it(`reversed p_d–q ${model} tau=${row.target} is the exact transpose endpoint`, () => {
        const values = baseValues();
        const expectedQ = model === 'neutral' ? row.neutral : row.averse;
        const s = scenario(values, 'pd', 'q', [row.target], [model], {
          x: { min: 0, max: 1 },
          y: { min: 0, max: 1 },
        });
        const curve = solveCurve(s, model, row.target);
        const points = curve.branches.flatMap((branch) => branch.points);
        const endpoint = points[points.length - 1];
        expect(endpoint.x).toBeCloseTo(1, 12);
        expect(Math.abs(endpoint.y - expectedQ)).toBeLessThanOrEqual(1e-7);
        expect(points.every((point) => point.y <= expectedQ + 1e-7)).toBe(true);
      });
    }
  }

  it('does not accept the old false extension point', () => {
    const values = baseValues();
    const curve = solveCurve(scenario(values, 'q', 'pd', [0.12], ['averse'], {
      x: { min: 0, max: 1 },
      y: { min: 0, max: 1 },
    }), 'averse', 0.12);
    expect(distanceToCurve(curve, 0.725, 0.95150269354)).toBeGreaterThan(0.02);
    const falsePoint = independentResidual({ ...values, q: 0.725, pd: 0.95150269354 }, 'averse', 0.12);
    expect(Math.abs(falsePoint.residual)).toBeGreaterThan(0.1);
    expect(falsePoint.decision).not.toBe('equality');
  });

  it('does not cut the valid segment before the p_d=1 endpoint', () => {
    const values = baseValues();
    const curve = solveCurve(scenario(values, 'q', 'pd', [0.12], ['averse']), 'averse', 0.12);
    const points = curve.branches.flatMap((branch) => branch.points);
    expect(points.some((point) => point.x < 0.6)).toBe(true);
    expect(points.some((point) => point.x > 0.6)).toBe(true);
    expect(points.some((point) => point.y > 0.98)).toBe(true);
  });
});
