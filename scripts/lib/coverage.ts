import { evaluateCore } from '../../src/model/model';
import {
  DEFAULT_VALUES,
  PARAM_ORDER,
  PARAM_SPECS,
  type ModelKind,
  type ParamId,
  type ParamValues,
} from '../../src/model/params';
import { makeDefaultScenario, type ScenarioSnapshot } from '../../src/model/scenario';
import { solveCurve, type CurveResult } from '../../src/model/solver';

export const INTERIOR: Record<ParamId, number> = {
  pd: 0.8,
  q: 0.8,
  alpha: 0.1,
  R: 0.35,
  ell: 0.05,
  Cop: 0.1,
  B: 1,
  S: 1,
  Tb: 1,
  mu: 0.5,
  lambda: 1,
};

export function allUnorderedPairs(): Array<[ParamId, ParamId]> {
  const out: Array<[ParamId, ParamId]> = [];
  for (let i = 0; i < PARAM_ORDER.length; i += 1) {
    for (let j = i + 1; j < PARAM_ORDER.length; j += 1) out.push([PARAM_ORDER[i], PARAM_ORDER[j]]);
  }
  return out;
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
    for (let i = 0; i < branch.points.length - 1; i += 1) {
      const p = branch.points[i];
      const q = branch.points[i + 1];
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const length2 = dx * dx + dy * dy;
      let t = length2 === 0 ? 0 : ((x - p.x) * dx + (y - p.y) * dy) / length2;
      t = Math.max(0, Math.min(1, t));
      const px = p.x + t * dx;
      const py = p.y + t * dy;
      best = Math.min(best, Math.hypot(x - px, y - py));
    }
    if (branch.kind === 'point') {
      const p = branch.points[0];
      best = Math.min(best, Math.hypot(x - p.x, y - p.y));
    }
  }
  return best;
}

export interface CoverageCase {
  x: ParamId;
  y: ParamId;
  model: ModelKind;
  values: ParamValues;
  x0: number;
  y0: number;
  Rstar: number;
  xWindow: { min: number; max: number };
  yWindow: { min: number; max: number };
  curve: CurveResult;
  nearestDistance: number;
  ok: boolean;
  detail: string;
}

export function runCoverageCases(): CoverageCase[] {
  const cases: CoverageCase[] = [];
  for (const [a, b] of allUnorderedPairs()) {
    for (const model of ['neutral', 'averse'] as ModelKind[]) {
      for (const [x, y] of [[a, b], [b, a]] as Array<[ParamId, ParamId]>) {
        const values: ParamValues = { ...DEFAULT_VALUES };
        for (const id of PARAM_ORDER) values[id] = INTERIOR[id];
        values.R = 0;
        let x0 = x === 'R' ? 0 : INTERIOR[x];
        let y0 = y === 'R' ? 0 : INTERIOR[y];
        values[x] = x0;
        values[y] = y0;
        const base = evaluateCore(values, model, 0.12);
        values.R = base.left - values.ell - base.k * base.sigmaR;
        const Rstar = values.R;
        if (x === 'R') x0 = Rstar;
        if (y === 'R') y0 = Rstar;
        values[x] = x0;
        values[y] = y0;
        const rw = PARAM_SPECS[x].defaultWindow;
        const yw = PARAM_SPECS[y].defaultWindow;
        const scenario: ScenarioSnapshot = {
          ...makeDefaultScenario(),
          xParam: x,
          yParam: y,
          xWindow: { min: Math.min(rw.min, x0 - 0.1), max: Math.max(rw.max, x0 + 0.1) },
          yWindow: { min: Math.min(yw.min, y0 - 0.1), max: Math.max(yw.max, y0 + 0.1) },
          constants: values,
          targets: [0.12],
          models: [model],
        };
        const fix = (id: ParamId, w: { min: number; max: number }) => {
          const d = PARAM_SPECS[id].domain;
          const min = Math.max(d.min, w.min);
          const max = Math.min(Number.isFinite(d.max) ? d.max : w.max, w.max);
          return { min, max };
        };
        scenario.xWindow = fix(x, scenario.xWindow);
        scenario.yWindow = fix(y, scenario.yWindow);
        const curve = solveCurve(scenario, model, 0.12);
        const nearestDistance = distanceToCurve(curve, x0, y0);
        const distanceScale = Math.max(1, scenario.xWindow.max - scenario.xWindow.min, scenario.yWindow.max - scenario.yWindow.min);
        const ok = curve.status !== 'invalid' &&
          curve.status !== 'empty' &&
          (curve.status === 'full-area' || (curve.branches.length > 0 && nearestDistance <= 1e-6 * distanceScale));
        cases.push({
          x, y, model, values, x0, y0, Rstar,
          xWindow: scenario.xWindow,
          yWindow: scenario.yWindow,
          curve,
          nearestDistance,
          ok,
          detail: `${curve.status}/${curve.emptyReason} dist=${nearestDistance}`,
        });
      }
    }
  }
  return cases;
}
