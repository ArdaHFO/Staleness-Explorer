import { decideCore, evaluateCore, thresholdAge } from '../../src/model/model';
import { independentResidual } from '../../src/model/independentCheck';
import { solveCurve, type CurveResult } from '../../src/model/solver';
import { scenario, values } from '../helpers';

const unit = { min: 0, max: 1 };

export const cases = {
  tangent: scenario({}, 'R', 'q', [0.12], ['averse'], {
    x: { min: 0.001, max: 2 }, y: unit,
  }),
  tangentOnly: scenario({ pd: 1, lambda: 1.5, alpha: 0.2, B: 0.2, Cop: 0.55, ell: 0.05 },
    'R', 'q', [0.12], ['averse'], { x: { min: 0.10, max: 0.64 }, y: unit }),
  payThroughout: scenario({ alpha: 1, lambda: 2 }, 'q', 'pd', [0.12], ['averse'], {
    x: unit, y: { min: 0.9, max: 1 },
  }),
  directThroughout: scenario({ alpha: 1, lambda: 2 }, 'q', 'pd', [0.12], ['averse'], {
    x: unit, y: { min: 0, max: 0.4 },
  }),
  mixedSignWithoutEquality: scenario({ pd: 1 }, 'R', 'q', [0.12], ['averse'], {
    x: { min: 0.08, max: 0.1 }, y: unit,
  }),
  nearPdOne: scenario({ B: 0.5, Cop: 0.375, alpha: 1, R: 0.9999998, ell: 0, lambda: 1 },
    'q', 'pd', [0.125], ['averse'], { x: unit, y: unit }),
};

export const tangentReference = {
  R: 0.0605387645842006,
  q: 0.884110639798688,
  screenR: 0.06075,
  screenQ: [0.87278370407, 0.89497585877],
};

// The root for c=4999999/5000000 lies between the two float rounding midpoints.
// Both sides of the unsquared equation are positive here, so exact integer
// arithmetic on the squared equation gives the sign without rounding.
export const nearPdOneReference = 0.999999999999840000256;
export function nearPdOneMidpointSigns(): [boolean, boolean] {
  const scale = 2n ** 54n;
  const center = BigInt(nearPdOneReference * Number(scale));
  const signedSquare = (p: bigint) =>
    4n * (p * 5_000_000n - 4_999_999n * scale) ** 2n - p * (scale - p) * 5_000_000n ** 2n;
  return [signedSquare(center - 1n) < 0n, signedSquare(center + 1n) > 0n];
}

export function transpose(s: ReturnType<typeof scenario>) {
  return { ...s, xParam: s.yParam, yParam: s.xParam, xWindow: s.yWindow, yWindow: s.xWindow };
}

export function observeTangent(curve: CurveResult) {
  const transposed = curve.xParam === 'q';
  const asRq = ({ x, y }: { x: number; y: number }) => transposed ? { R: y, q: x } : { R: x, q: y };
  const crossings: number[] = [];
  for (const branch of curve.branches) {
    for (let n = 1; n < branch.points.length; n += 1) {
      const first = asRq(branch.points[n - 1]);
      const next = asRq(branch.points[n]);
      if (first.R <= tangentReference.screenR && next.R > tangentReference.screenR) {
        const f = (tangentReference.screenR - first.R) / (next.R - first.R);
        crossings.push(first.q + f * (next.q - first.q));
      }
    }
  }
  return {
    status: curve.status,
    tangentPoints: curve.tangentPoints.map(asRq),
    branches: curve.branches.map(({ kind, points }) =>
      ({ kind, count: points.length, first: asRq(points[0]), last: asRq(points[points.length - 1]) })),
    crossings: crossings.sort((a, b) => a - b),
  };
}

export function smallRansom(R: number) {
  return scenario({ B: 0, Cop: 0, ell: 0, R }, 'S', 'Tb', [0], ['neutral'], {
    x: { min: 0.1, max: 2 }, y: { min: 0.1, max: 2 },
  });
}

function boundary(lambda: number, pd: number) {
  const v = values({ lambda, pd });
  return { lambda, pd, threshold: thresholdAge(v, 'averse'), a: evaluateCore(v, 'averse', 0.12).a };
}

function brief(curve: CurveResult) {
  return {
    status: curve.status,
    emptyReason: curve.emptyReason,
    message: curve.message,
    branches: curve.branches.length,
    pointCount: curve.pointCount,
  };
}

export function observeV2Cases() {
  const a = [[4, 0.8], [6, 0.9], [2, 0.5]].map(([lambda, pd]) => boundary(lambda, pd));
  const b = [cases.tangent, transpose(cases.tangent), cases.tangentOnly, transpose(cases.tangentOnly)]
    .map((s) => observeTangent(solveCurve(s, 'averse', 0.12)));
  const c = [cases.payThroughout, cases.directThroughout, cases.mixedSignWithoutEquality]
    .map((s) => brief(solveCurve(s, 'averse', s.targets[0])));
  const d = [5e-10, 2e-13, 5e-14].map((R) => {
    const s = smallRansom(R);
    return {
      R, F: evaluateCore(s.constants, 'neutral', 0).F,
      decision: decideCore(s.constants, 'neutral', 0),
      ...brief(solveCurve(s, 'neutral', 0)),
    };
  });
  const e = [cases.nearPdOne, transpose(cases.nearPdOne)].map((s) => {
    const curve = solveCurve(s, 'averse', 0.125);
    const points = curve.branches.flatMap(({ points }) => points);
    return { ...brief(curve), first: points[0] ?? null, last: points.at(-1) ?? null };
  });
  const roundedPdResidual = independentResidual({ ...cases.nearPdOne.constants, pd: nearPdOneReference },
    'averse', 0.125).residual;
  return { A: a, B: b, C: c, D: d, E: { curves: e, roundedPdResidual, midpointSigns: nearPdOneMidpointSigns() } };
}
