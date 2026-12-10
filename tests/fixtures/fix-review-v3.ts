import { independentResidual } from '../../src/model/independentCheck';
import { solveCurve, type CurveResult } from '../../src/model/solver';
import { targetLabel } from '../../src/ui/format';
import { scenario, yAtX } from '../helpers';
import { transpose } from './fix-review-v2';

const wide = scenario({ R: 0.2027, lambda: 0.05 }, 'q', 'pd', [0.12], ['averse'], {
  x: { min: 0, max: 1 }, y: { min: 0.8, max: 1 },
});
const overlay = scenario({}, 'R', 'q', [0.12], ['averse'], {
  x: { min: 0.05, max: 0.07 }, y: { min: 0.3, max: 0.5 },
});
export const v3Cases = {
  wide,
  narrow: { ...wide, xWindow: { min: 0.999, max: 1 } },
  touching: scenario({ pd: 0.5, lambda: 0.8, alpha: 0, Cop: 1, R: 0.21 }, 'q', 'pd', [0.2], ['averse'], {
    x: { min: 0.03, max: 0.93 }, y: { min: 0.5, max: 1 },
  }),
  nearQOne: scenario({ pd: 1, lambda: 1, alpha: 0, Cop: 1, ell: 0, R: 0.999999983 },
    'mu', 'q', [0], ['averse'], { x: { min: 0, max: 5 }, y: { min: 0.9, max: 1 } }),
  overlay,
  overlayWide: { ...overlay, yWindow: { min: 0, max: 1 } },
};
export const lobe = {
  start: 0.999309178548, end: 0.999971393793,
  interiorQ: 0.999749827365, interiorPd: 0.800238975696,
};
export const nearAges = [0.99999999998, 0.99999999999];
export const roundedNearQOne = 0.9999999999999989;

export function qRootInRoundingInterval(): boolean {
  // For a=1 and k=1/2, compare q*(1-q)/4 with (u-q)^2 using exact
  // integer arithmetic at the midpoints around the proposed double.
  const scale = 2n ** 54n;
  const uNum = 1_000_000_017n;
  const uDen = 1_000_000_000n;
  const center = BigInt(roundedNearQOne * Number(scale));
  const sign = (p: bigint) => p * (scale - p) * uDen ** 2n - 4n * (uNum * scale - p * uDen) ** 2n;
  // q+k*sqrt(q*(1-q)) is decreasing at these adjacent probabilities.
  return sign(center - 1n) > 0n && sign(center + 1n) < 0n;
}

function measured(curve: CurveResult) {
  return {
    status: curve.status, pointCount: curve.pointCount, tangentPoints: curve.tangentPoints,
    branches: curve.branches.map(({ kind, points }) =>
      ({ kind, count: points.length, first: points[0], last: points.at(-1) })),
  };
}

export function observeV3() {
  const { wide, narrow, touching, nearQOne, overlay, overlayWide } = v3Cases;
  const sameLobe = [wide, narrow, transpose(wide), transpose(narrow)].map((s) => {
    const curve = solveCurve(s, 'averse', 0.12);
    return { axes: [s.xParam, s.yParam], xWindow: s.xWindow, yWindow: s.yWindow, ...measured(curve) };
  });
  const narrowCurve = solveCurve(narrow, 'averse', 0.12);
  return {
    1: {
      sameLobe,
      narrowInteriorPd: yAtX(narrowCurve, lobe.interiorQ),
      tangency: [touching, transpose(touching)].map((s) => measured(solveCurve(s, 'averse', 0.2))),
    },
    2: {
      roundedNearQOne, exactRoundingInterval: qRootInRoundingInterval(),
      residual: independentResidual({ ...nearQOne.constants, q: roundedNearQOne }, 'averse', 0).residual,
      curves: [nearQOne, transpose(nearQOne)].map((s) => measured(solveCurve(s, 'averse', 0))),
    },
    3: {
      limited: measured(solveCurve(overlay, 'averse', 0.12)),
      wide: measured(solveCurve(overlayWide, 'averse', 0.12)),
    },
    4: { targets: nearAges, labels: nearAges.map(targetLabel) },
  };
}
