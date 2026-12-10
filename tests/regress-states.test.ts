import { describe, expect, it } from 'vitest';
import { evaluateCore, evaluateIndependent, thresholdAge } from '../src/model/model';
import { independentResidual } from '../src/model/independentCheck';
import { DEFAULT_VALUES, type ParamValues } from '../src/model/params';
import { solveCurve } from '../src/model/solver';
import { scenario } from './helpers';

const defaults = (): ParamValues => ({ ...DEFAULT_VALUES });

describe('vertical equality line and zero-coefficient handling', () => {
  const lineValues: ParamValues = {
    ...defaults(),
    pd: 1,
    q: 0.8,
    lambda: 2,
    Cop: 0.375,
    R: 0.5,
    ell: 0,
    S: 1,
    Tb: 1,
    mu: 0,
    B: 0.5,
  };
  it('keeps the missing vertical line alpha=1/6 across B=[0.5,2]', () => {
    const s = scenario(lineValues, 'alpha', 'B', [0.125], ['averse'], {
      x: { min: 0, max: 1 },
      y: { min: 0.5, max: 2 },
    });
    const curve = solveCurve(s, 'averse', 0.125);
    expect(curve.status).toBe('full-line');
    expect(curve.branches).toHaveLength(1);
    expect(curve.branches[0].kind).toBe('line');
    expect(curve.branches[0].points[0].x).toBeCloseTo(1 / 6, 12);
    expect(curve.branches[0].points[1].x).toBeCloseTo(1 / 6, 12);
    expect(curve.branches[0].points[0].y).toBe(0.5);
    expect(curve.branches[0].points[1].y).toBe(2);
    for (const alpha of [0.15, 0.18]) {
      expect(Math.abs(evaluateCore({ ...lineValues, alpha }, 'averse', 0.125).F)).toBeGreaterThan(1e-3);
    }
  });

  it('reverses the same equality line to a horizontal line', () => {
    const s = scenario(lineValues, 'B', 'alpha', [0.125], ['averse'], {
      x: { min: 0.5, max: 2 },
      y: { min: 0, max: 1 },
    });
    const curve = solveCurve(s, 'averse', 0.125);
    expect(curve.status).toBe('full-line');
    const branch = curve.branches[0];
    expect(branch.points[0].y).toBeCloseTo(1 / 6, 12);
    expect(branch.points[1].y).toBeCloseTo(1 / 6, 12);
    expect(branch.points[0].x).toBe(0.5);
    expect(branch.points[1].x).toBe(2);
  });
});

describe('full-area tolerance', () => {
  it('does not call F=-5e-10 a full equality area', () => {
    const values: ParamValues = {
      ...defaults(),
      B: 0,
      Cop: 0,
      ell: 0,
      R: 5e-10,
    };
    const s = scenario(values, 'S', 'Tb', [0], ['neutral'], {
      x: { min: 0.1, max: 2 },
      y: { min: 0.1, max: 2 },
    });
    const curve = solveCurve(s, 'neutral', 0);
    expect(curve.status).toBe('empty');
    expect(curve.branches).toHaveLength(0);
    const atCorner = evaluateCore({ ...values, S: 0.1, Tb: 0.1 }, 'neutral', 0);
    expect(atCorner.F).toBeLessThan(-1e-10);
  });

  it('preserves a genuinely identically zero full area', () => {
    const values: ParamValues = {
      ...defaults(),
      B: 0,
      Cop: 0.5,
      ell: 0,
      R: 0.5,
      pd: 1,
    };
    const s = scenario(values, 'S', 'Tb', [0], ['neutral'], {
      x: { min: 0.1, max: 2 },
      y: { min: 0.1, max: 2 },
    });
    const curve = solveCurve(s, 'neutral', 0);
    expect(curve.status).toBe('full-area');
    expect(curve.branches).toHaveLength(0);
    for (const S of [0.1, 0.5, 1, 2]) {
      for (const Tb of [0.1, 0.5, 1, 2]) {
        const core = evaluateCore({ ...values, S, Tb }, 'neutral', 0);
        expect(Math.abs(core.F)).toBeLessThan(1e-13 * core.scale);
      }
    }
  });
});

describe('risk-averse coefficient boundary', () => {
  it('selects direct restoration at p_d=lambda^2/(4+lambda^2), with no finite curve', () => {
    const values: ParamValues = { ...defaults(), lambda: 2, pd: 0.5 };
    const s = scenario(values, 'q', 'R', [0.12], ['averse'], {
      x: { min: 0, max: 1 },
      y: { min: 0.001, max: 2 },
    });
    const curve = solveCurve(s, 'averse', 0.12);
    expect(curve.status).toBe('empty');
    expect(curve.branches).toHaveLength(0);
    expect(thresholdAge(values, 'averse').status).toBe('direct-all-ages');
    expect(evaluateCore(values, 'averse', 0.12).a).toBeCloseTo(0, 15);

    const below = evaluateCore({ ...values, pd: 0.49 }, 'averse', 0.12);
    const above = evaluateCore({ ...values, pd: 0.51 }, 'averse', 0.12);
    expect(below.a).toBeLessThan(0);
    expect(above.a).toBeGreaterThan(0);
    expect(below.F).toBeLessThan(0);
    expect(above.F).toBeLessThan(0);
  });

  it('handles q and p_d endpoints, tau=0, near-1 targets, and neutral lambda independence', () => {
    for (const q of [0, 1]) {
      for (const pd of [0, 1]) {
        const v = { ...defaults(), q, pd };
        const residual = independentResidual(v, 'neutral', 0.9999);
        expect(Number.isFinite(residual.residual)).toBe(true);
      }
    }
    const v = { ...defaults(), lambda: 1 };
    const rn1 = evaluateCore(v, 'neutral', 0.12).F;
    const rn2 = evaluateCore({ ...v, lambda: 5 }, 'neutral', 0.12).F;
    expect(rn2).toBe(rn1);
    expect(evaluateCore({ ...defaults(), q: 0.5, pd: 8 / 13 }, 'neutral', 0).F).toBeCloseTo(0, 14);
  });
});

describe('independent distribution equality', () => {
  it('uses Eq. (6)/(8) distributions rather than the solver for the p_d boundary', () => {
    const v = { ...defaults(), q: 0.725, pd: 0.95150269354 };
    const ref = evaluateIndependent(v, 'averse', 0.12);
    const residual = ref.diff - ref.riskPremium;
    expect(Math.abs(residual)).toBeGreaterThan(0.1);
    expect(thresholdAge(v, 'averse').T).toBeGreaterThan(0.2);
  });
});
