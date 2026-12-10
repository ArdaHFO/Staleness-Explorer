import { describe, expect, it } from 'vitest';
import { decideCore, evaluateCore, thresholdAge } from '../src/model/model';
import { checkCurvePointsIndependent } from '../src/model/independentCheck';
import { solveCurve } from '../src/model/solver';
import { scenario, values } from './helpers';
import {
  cases, nearPdOneMidpointSigns, nearPdOneReference, observeTangent, smallRansom, tangentReference, transpose,
} from './fixtures/fix-review-v2';

function neighbor(value: number, direction: -1 | 1) {
  const data = new DataView(new ArrayBuffer(8));
  data.setFloat64(0, value);
  data.setBigUint64(0, data.getBigUint64(0) + BigInt(direction));
  return data.getFloat64(0);
}

describe('Fix Review v2', () => {
  it.each([[4, 0.8], [6, 0.9], [2, 0.5]])('A: uses the Theorem 4 boundary for lambda=%s, pd=%s', (lambda, pd) => {
    const v = values({ lambda, pd });
    expect(thresholdAge(v, 'averse')).toMatchObject({ status: 'direct-all-ages', T: null, denominator: 0 });
    expect(evaluateCore(v, 'averse', 0.12).a).toBe(0);
    expect(thresholdAge({ ...v, pd: neighbor(pd, -1) }, 'averse').status).toBe('direct-all-ages');
    const above = thresholdAge({ ...v, pd: neighbor(pd, 1) }, 'averse');
    expect(above.status).toBe('no-valid-age');
    expect(above.denominator).toBeGreaterThan(0);
    expect(above.T).toBeGreaterThan(1e14);
    expect(Number.isFinite(above.T)).toBe(true);
  });

  it.each([false, true])('B: joins both R–q paths at the analytical tangent (transpose=%s)', (reversed) => {
    const s = reversed ? transpose(cases.tangent) : cases.tangent;
    const curve = solveCurve(s, 'averse', 0.12);
    const geometry = observeTangent(curve);
    expect(geometry.status).toBe('ok');
    expect(geometry.tangentPoints).toHaveLength(1);
    expect(geometry.branches).toHaveLength(2);
    for (const branch of geometry.branches) {
      expect(branch.kind).toBe('curve');
      expect(branch.first.R).toBeCloseTo(tangentReference.R, 13);
      expect(branch.first.q).toBeCloseTo(tangentReference.q, 13);
    }
    expect(geometry.crossings).toHaveLength(2);
    geometry.crossings.forEach((value, i) => expect(value).toBeCloseTo(tangentReference.screenQ[i], 6));
    expect(checkCurvePointsIndependent(s.constants, 'averse', 0.12, s.xParam, s.yParam, curve.branches).failed).toBe(0);
  });

  it.each([false, true])('B: shows only the tangent on the window edge (transpose=%s)', (reversed) => {
    const s = reversed ? transpose(cases.tangentOnly) : cases.tangentOnly;
    const geometry = observeTangent(solveCurve(s, 'averse', 0.12));
    expect(geometry.status).toBe('ok');
    expect(geometry.tangentPoints).toHaveLength(1);
    expect(geometry.branches).toHaveLength(1);
    expect(geometry.branches[0].kind).toBe('point');
    expect(geometry.branches[0].first.R).toBeCloseTo(0.64, 13);
    expect(geometry.branches[0].first.q).toBeCloseTo(0.9, 13);
  });

  it('C: reports certified signs in the selected window and uses a generic message when bounds are inconclusive', () => {
    expect(solveCurve(cases.payThroughout, 'averse', 0.12)).toMatchObject({
      status: 'empty', emptyReason: 'pay-first-throughout-window', branches: [],
      message: 'Pay-first throughout the selected window.',
    });
    expect(solveCurve(cases.directThroughout, 'averse', 0.12)).toMatchObject({
      status: 'empty', emptyReason: 'no-pay-first-region', branches: [],
      message: 'Direct restoration throughout the selected window.',
    });
    expect(solveCurve(cases.mixedSignWithoutEquality, 'averse', 0.12)).toMatchObject({
      status: 'empty', emptyReason: 'no-equality-in-window', branches: [],
      message: 'No equality inside the selected window.',
    });
  });

  it.each([5e-10, 2e-13, 5e-14])('D: retains the sign and draws nothing for F=-%s', (R) => {
    const s = smallRansom(R);
    expect(evaluateCore(s.constants, 'neutral', 0).F).toBe(-R);
    expect(decideCore(s.constants, 'neutral', 0)).toBe('direct-restoration');
    expect(solveCurve(s, 'neutral', 0)).toMatchObject({ status: 'empty', branches: [], pointCount: 0 });
  });

  it.each([1e-12, 1, 1e12])('D: preserves geometry after scaling all monetary inputs by %s', (scale) => {
    const scaleCosts = (s: ReturnType<typeof scenario>) => {
      const constants = { ...s.constants };
      for (const id of ['B', 'Cop', 'R', 'ell', 'S'] as const) constants[id] *= scale;
      return { ...s, constants };
    };
    const area = scaleCosts(scenario({ B: 0, Cop: 0.5, R: 0.5, ell: 0, pd: 1 },
      'S', 'Tb', [0], ['neutral']));
    expect(solveCurve(area, 'neutral', 0).status).toBe('full-area');
    const line = scaleCosts(scenario({}, 'lambda', 'mu'));
    expect(solveCurve(line, 'neutral', 0.12)).toMatchObject({
      status: 'full-line', branches: [{ points: [{ x: 0.001, y: 0 }, { x: 5, y: 0 }] }],
    });
    const isolatedLine = scaleCosts(scenario({ pd: 1, q: 0.8, lambda: 2, Cop: 0.375,
      R: 0.5, ell: 0, S: 1, Tb: 1, B: 0.5 }, 'alpha', 'B', [0.125], ['averse']));
    isolatedLine.yWindow = { min: 0.5 * scale, max: 2 * scale };
    const geometry = solveCurve(isolatedLine, 'averse', 0.125);
    expect(geometry.status).toBe('full-line');
    expect(geometry.branches).toHaveLength(1);
    expect(geometry.branches[0].points[0].x).toBeCloseTo(1 / 6, 13);
  });

  it.each([false, true])('E: retains the best representable root just below pd=1 (transpose=%s)', (reversed) => {
    expect(nearPdOneMidpointSigns()).toEqual([true, true]);
    const s = reversed ? transpose(cases.nearPdOne) : cases.nearPdOne;
    const curve = solveCurve(s, 'averse', 0.125);
    expect(curve.status).toBe('ok');
    expect(curve.branches).toHaveLength(1);
    const points = curve.branches[0].points.map(({ x, y }) => reversed ? { q: y, pd: x } : { q: x, pd: y });
    expect(points[0].q).toBe(0);
    expect(points.at(-1)?.q).toBe(1);
    expect(points.every(({ pd }) => pd === nearPdOneReference && pd < 1)).toBe(true);
    expect(checkCurvePointsIndependent(s.constants, 'averse', 0.125, s.xParam, s.yParam, curve.branches).failed).toBe(0);
    expect(solveCurve({ ...s, constants: { ...s.constants, R: 1.0000000000000002 } }, 'averse', 0.125).status)
      .toBe('empty');
  });
});
