import { describe, expect, it } from 'vitest';
import {
  decideCore,
  evaluateCore,
  evaluateIndependent,
  thresholdAge,
} from '../src/model/model';
import { type ParamId } from '../src/model/params';
import { solveCurve } from '../src/model/solver';
import { scenario, values, yAtX, distanceToCurve } from './helpers';

describe('acceptance reference values', () => {
  it('default neutral curve passes (.8,.8), endpoint q=41/45 and p_d=1', () => {
    const curve = solveCurve(scenario(), 'neutral', 0.12);
    expect(curve.status).toBe('ok');
    expect(yAtX(curve, 0.8)).toBeCloseTo(0.8, 10);
    const endpoints = curve.branches.flatMap((branch) => branch.points);
    expect(endpoints.some((p) => Math.abs(p.x - 41 / 45) < 1e-9 && Math.abs(p.y - 1) < 1e-9)).toBe(true);
    const pAtZero = 0.4 / 1.22;
    expect(endpoints.some((p) => Math.abs(p.x) < 1e-12 && Math.abs(p.y - pAtZero) < 1e-12)).toBe(true);
    const core = evaluateCore(values(), 'neutral', 0.12);
    expect(core.F).toBeCloseTo(0, 14);
    expect(decideCore(values({ pd: 0.81 }), 'neutral', 0.12)).toBe('pay-first');
    expect(decideCore(values({ pd: 0.79 }), 'neutral', 0.12)).toBe('direct-restoration');
  });

  it('reproduces Figure 1 thresholds for mu=1 and mu=2', () => {
    const t1 = thresholdAge(values({ mu: 1 }), 'neutral');
    const t2 = thresholdAge(values({ mu: 2 }), 'neutral');
    expect(t1.T).toBeCloseTo(Math.sqrt(0.24), 14);
    expect(t2.T).toBeCloseTo(Math.cbrt(0.36), 14);
  });

  it('matches the independent risk-averse reference at q=pd=.8, lambda=1', () => {
    const v = values({ lambda: 1 });
    const core = evaluateCore(v, 'averse', 44 / 75);
    expect(core.sigmaR).toBeCloseTo(0.36, 14);
    expect(core.E).toBeCloseTo(29 / 30, 14);
    expect(core.F).toBeCloseTo(0, 14);
    const ref = evaluateIndependent(v, 'averse', 44 / 75);
    expect(ref.diff).toBeCloseTo(28 / 75, 14);
    expect(ref.riskPremium).toBeCloseTo(28 / 75, 14);
    expect(ref.decision).toBe('equality');
    expect(thresholdAge(v, 'averse').T).toBeCloseTo(44 / 75, 14);
    expect(ref.sdRest).toBeCloseTo(core.sigmaR, 14);
    expect(ref.sdPay).toBeCloseTo(core.sigmaP, 14);
    expect(ref.expectedRest).toBeCloseTo(core.E, 14);
  });

  it('moves the neutral point down with R=.07 in the RA curve at tau=.12', () => {
    const v = values({ lambda: 1, R: 0.07 });
    expect(evaluateCore(v, 'averse', 0.12).F).toBeCloseTo(0, 14);
    expect(decideCore(v, 'averse', 0.12)).toBe('equality');
  });

  it('has the two RA q roots and the tangent root in graph data', () => {
    const v = values({ alpha: 0, Cop: 0.5, ell: 0, lambda: 2, pd: 1, R: 0.5 });
    const s = scenario(v, 'R', 'q', [0.2], ['averse'], {
      x: { min: 0.01, max: 2 },
      y: { min: 0, max: 1 },
    });
    const curve = solveCurve(s, 'averse', 0.2);
    expect(curve.status).toBe('ok');
    const y08 = yAtX(curve, 0.5);
    expect(y08).not.toBeNull();
    // yAtX returns the first branch (minus branch); both roots are verified separately.
    const nearRoots = curve.branches.map((branch) => {
      const points = branch.points;
      for (let i = 0; i < points.length - 1; i += 1) {
        const a = points[i];
        const b = points[i + 1];
        if ((a.x - 0.5) * (b.x - 0.5) <= 0 && a.x !== b.x) {
          const t = (0.5 - a.x) / (b.x - a.x);
          return a.y + t * (b.y - a.y);
        }
      }
      return null;
    }).filter((value): value is number => value !== null).sort((a, b) => a - b);
    expect(nearRoots.length).toBe(2);
    expect(nearRoots[0]).toBeCloseTo(0.8, 6);
    expect(nearRoots[1]).toBeCloseTo(0.9, 6);
    const rt = 1.2 - 1 / Math.SQRT2;
    const qt = (1 + 1 / Math.SQRT2) / 2;
    expect(distanceToCurve(curve, rt, qt)).toBeLessThan(1e-7);
    expect(curve.tangentPoints.some((p) => Math.abs(p.x - rt) < 1e-12 && Math.abs(p.y - qt) < 1e-12)).toBe(true);
    expect(curve.branches.filter((branch) => branch.kind === 'curve').length).toBe(2);
  });

  it('detects the positive-coefficient boundary for lambda=2, p_d=.5', () => {
    const core = evaluateCore(values({ lambda: 2, pd: 0.5 }), 'averse', 0.12);
    expect(core.a).toBeCloseTo(0, 15);
    expect(thresholdAge(values({ lambda: 2, pd: 0.5 }), 'averse').status).toBe('direct-all-ages');
    const below = evaluateCore(values({ lambda: 2, pd: 0.49 }), 'averse', 0.12);
    expect(below.a).toBeLessThan(0);
    const above = evaluateCore(values({ lambda: 2, pd: 0.5001 }), 'averse', 0.12);
    expect(above.a).toBeGreaterThan(0);
    expect(above.F).toBeLessThan(0); // positive coefficient alone does not guarantee pay-first
  });

  it('handles tau=0 and the loop upper bound', () => {
    const tau0 = values({ q: 0.5, pd: 8 / 13 });
    expect(evaluateCore(tau0, 'neutral', 0).F).toBeCloseTo(0, 14);
    expect(decideCore(values({ q: 0, pd: 0.5 }), 'neutral', 0)).toBe('pay-first');
    const upper = thresholdAge(values({ q: 0.8, pd: 20 / 69 }), 'neutral');
    expect(upper.T).toBeCloseTo(1, 14);
    expect(upper.status).toBe('no-valid-age');
    const belowThreshold = evaluateCore(values({ q: 0.2, pd: 0.5 }), 'neutral', 0);
    expect(belowThreshold.F).toBeGreaterThan(0);
  });

  it('RA pay-first implies RN pay-first and lambda->0+ approaches RN', () => {
    const probes: Array<[number, number, number]> = [
      [0.8, 0.8, 0.12],
      [0.8, 0.8, 0.3],
      [0.4, 0.6, 0.05],
      [0.95, 0.2, 0.5],
    ];
    for (const [q, pd, tau] of probes) {
      const v = values({ q, pd, lambda: 0.5 });
      const ra = evaluateCore(v, 'averse', tau);
      const rn = evaluateCore(v, 'neutral', tau);
      if (ra.F > 1e-12) expect(rn.F).toBeGreaterThan(0);
    }
    const small = evaluateCore(values({ lambda: 1e-9 }), 'averse', 0.12);
    const neutral = evaluateCore(values(), 'neutral', 0.12);
    expect(small.F).toBeCloseTo(neutral.F, 8);
  });

  it('reconstructs Eq. (6), (7), (8), (10), (11) independently', () => {
    const v = values({ q: 0.63, pd: 0.71, alpha: 0.27, R: 0.44, ell: 0.08, Cop: 0.17, B: 1.3, S: 1.2, Tb: 0.7, mu: 0.8, lambda: 1.7 });
    for (const target of [0, 0.12, 0.87, 0.9999]) {
      const ref = evaluateIndependent(v, 'averse', target);
      const core = evaluateCore(v, 'averse', target);
      expect(ref.expectedRest).toBeCloseTo(core.E, 12);
      expect(ref.sdRest).toBeCloseTo(core.sigmaR, 12);
      expect(Math.abs(ref.sdPay - core.sigmaP)).toBeLessThanOrEqual(1e-12 * Math.max(1, core.sigmaP));
      expect(ref.eq6.success).toBeCloseTo(v.Cop + ref.L + v.alpha * v.B, 13);
      expect(ref.eq6.fail).toBeCloseTo(v.Cop + v.B + ref.L, 13);
      expect(ref.eq8.decryptFail).toBeCloseTo(v.R + v.ell + ref.expectedRest, 13);
      const independentDecision = ref.diff > ref.riskPremium + 1e-12 ? 'pay-first' : ref.diff < ref.riskPremium - 1e-12 ? 'direct-restoration' : 'equality';
      expect(core.F > 1e-12 ? 'pay-first' : core.F < -1e-12 ? 'direct-restoration' : 'equality').toBe(independentDecision);
    }
  });

  it('compares both sides of selected equality points against the independent decision', () => {
    const anchors: Array<{ v: ReturnType<typeof values>; q: number; pd: number; tau: number }> = [
      { v: values(), q: 0.8, pd: 0.8, tau: 0.12 },
      { v: values({ R: 0.07, lambda: 1 }), q: 0.8, pd: 0.8, tau: 0.12 },
      { v: values({ q: 0.4, pd: 0.5, R: 0.12 }), q: 0.4, pd: 0.5, tau: 0.3 },
    ];
    for (const anchor of anchors) {
      for (const model of ['neutral', 'averse'] as const) {
        for (const delta of [-0.002, 0.002]) {
          const v = { ...anchor.v, q: anchor.q, pd: Math.max(0, Math.min(1, anchor.pd + delta)) };
          const ref = evaluateIndependent(v, model, anchor.tau);
          const core = evaluateCore(v, model, anchor.tau);
          const tolerance = 1e-12;
          const fromCore = core.F > tolerance ? 'pay-first' : core.F < -tolerance ? 'direct-restoration' : 'equality';
          const fromReference = ref.diff - ref.riskPremium > tolerance
            ? 'pay-first'
            : ref.diff - ref.riskPremium < -tolerance
              ? 'direct-restoration'
              : 'equality';
          expect(fromCore).toBe(fromReference);
        }
      }
    }
  });
});

describe('solver orientation and transposition', () => {
  const probes: Array<[ParamId, ParamId]> = [
    ['q', 'pd'],
    ['q', 'alpha'],
    ['pd', 'alpha'],
    ['R', 'mu'],
    ['B', 'q'],
    ['S', 'Tb'],
  ];
  for (const [x, y] of probes) {
    it(`transposes ${x}/${y}`, () => {
      const a = scenario({}, x, y);
      const b = scenario({}, y, x);
      const ca = solveCurve(a, 'neutral', 0.12);
      const cb = solveCurve(b, 'neutral', 0.12);
      expect(ca.status).toBe(cb.status);
      const pointsA = ca.branches.flatMap((branch) => branch.points);
      const pointsB = cb.branches.flatMap((branch) => branch.points);
      if (pointsA.length > 0 && pointsB.length > 0) {
        expect(pointsA.length).toBe(pointsB.length);
        for (let i = 0; i < pointsA.length; i += 1) {
          expect(pointsA[i].x).toBeCloseTo(pointsB[i].y, 10);
          expect(pointsA[i].y).toBeCloseTo(pointsB[i].x, 10);
        }
      }
    });
  }
});
