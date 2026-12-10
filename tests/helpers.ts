import { DEFAULT_VALUES, PARAM_SPECS, type ParamId, type ParamValues } from '../src/model/params';
import { makeDefaultScenario, type ScenarioSnapshot } from '../src/model/scenario';
import type { CurveResult } from '../src/model/solver';

export function values(overrides: Partial<ParamValues> = {}): ParamValues {
  return { ...DEFAULT_VALUES, ...overrides };
}

export function scenario(
  overrides: Partial<ParamValues> = {},
  xParam: ParamId = 'q',
  yParam: ParamId = 'pd',
  targets = [0.12],
  models: ScenarioSnapshot['models'] = ['neutral'],
  windows?: { x?: { min: number; max: number }; y?: { min: number; max: number } },
): ScenarioSnapshot {
  const xw = windows?.x ?? PARAM_SPECS[xParam].defaultWindow;
  const yw = windows?.y ?? PARAM_SPECS[yParam].defaultWindow;
  return {
    ...makeDefaultScenario(),
    xParam,
    yParam,
    xWindow: { ...xw },
    yWindow: { ...yw },
    constants: values(overrides),
    targets,
    models,
  };
}

export function distanceToCurve(curve: CurveResult, x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (const branch of curve.branches) {
    if (branch.kind === 'line') {
      const [a, b] = branch.points;
      if (a.x === b.x) best = Math.min(best, Math.abs(x - a.x));
      else if (a.y === b.y) best = Math.min(best, Math.abs(y - a.y));
      continue;
    }
    if (branch.points.length === 1) {
      const p = branch.points[0];
      best = Math.min(best, Math.hypot(x - p.x, y - p.y));
      continue;
    }
    for (let i = 0; i < branch.points.length - 1; i += 1) {
      const p = branch.points[i];
      const q = branch.points[i + 1];
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const length2 = dx * dx + dy * dy;
      let t = length2 === 0 ? 0 : ((x - p.x) * dx + (y - p.y) * dy) / length2;
      t = Math.max(0, Math.min(1, t));
      best = Math.min(best, Math.hypot(x - (p.x + t * dx), y - (p.y + t * dy)));
    }
  }
  return best;
}

export function yAtX(curve: CurveResult, x: number): number | null {
  for (const branch of curve.branches) {
    const points = branch.points;
    if (points.length < 2) {
      if (points.length === 1 && Math.abs(points[0].x - x) < 1e-9) return points[0].y;
      continue;
    }
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      const min = Math.min(a.x, b.x);
      const max = Math.max(a.x, b.x);
      if (x >= min && x <= max && a.x !== b.x) {
        const t = (x - a.x) / (b.x - a.x);
        return a.y + t * (b.y - a.y);
      }
    }
  }
  return null;
}

export function nearPoint(curve: CurveResult, x: number, y: number, tolerance = 1e-7): boolean {
  return distanceToCurve(curve, x, y) <= tolerance;
}
