import type { CurvePoint } from '../../src/model/solver';
import { scenario } from '../helpers';

export const crossing = scenario(
  { pd: 1, q: 0.8, lambda: 2, Cop: 0.375, R: 0.5, ell: 0 },
  'alpha', 'B', [0.125], ['averse'],
  { x: { min: 0, max: 1 }, y: { min: 0, max: 2 } },
);
export const crossingAlpha = 1 / 6;
export const cuts = [0.1664, 0.1669];

export function crossingGeometry(paths: CurvePoint[][], alphaOnX: boolean, tolerance = 1e-12) {
  const directed = paths.map((points) => points.map(({ x, y }) =>
    alphaOnX ? { alpha: x, B: y } : { alpha: y, B: x }));
  const horizontal = directed.filter((points) => points.length >= 2 && points.every(({ B }) => Math.abs(B) <= tolerance));
  const vertical = directed.filter((points) => points.length >= 2 &&
    points.every(({ alpha }) => Math.abs(alpha - crossingAlpha) <= tolerance));
  return {
    horizontal,
    vertical,
    coveredCuts: cuts.map((cut) => horizontal.some((points) => points.slice(1).some(({ alpha: second }, index) => {
      const first = points[index].alpha;
      return Math.min(first, second) - tolerance <= cut && cut <= Math.max(first, second) + tolerance;
    }))),
  };
}
