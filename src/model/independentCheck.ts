import { evaluateIndependent } from './model';
import { type ModelKind, type ParamId, type ParamValues } from './params';

export interface IndependentResidual {
  residual: number;
  scale: number;
  tolerance: number;
  expectedRest: number;
  expectedPay: number;
  riskPremium: number;
  decision: string;
}

/**
 * Recompute the decision equality from the two-outcome distributions in Eq. (6)
 * and Eq. (8). This deliberately does not call evaluateCore() or the curve solver.
 */
export function independentResidual(
  values: ParamValues,
  model: ModelKind,
  target: number,
): IndependentResidual {
  const ref = evaluateIndependent(values, model, target);
  const residual = ref.diff - ref.riskPremium;
  const scale = Math.max(
    1,
    Math.abs(ref.expectedRest),
    Math.abs(ref.expectedPay),
    Math.abs(ref.eq6.fail),
    Math.abs(ref.eq6.success),
    Math.abs(ref.eq8.decryptFail),
    Math.abs(ref.riskPremium),
  );
  // Normal-scale requirement is 1e-8 absolute. For large monetary scales the
  // same relative standard is used, and the derived tolerance is recorded.
  const tolerance = Math.max(1e-10, 1e-8 * scale);
  return {
    residual,
    scale,
    tolerance,
    expectedRest: ref.expectedRest,
    expectedPay: ref.expectedPay,
    riskPremium: ref.riskPremium,
    decision: ref.decision,
  };
}

export interface IndependentPointCheck {
  pointIndex: number;
  branchId: string;
  x: number;
  y: number;
  residual: number;
  tolerance: number;
  pass: boolean;
  decision: string;
}

export function checkCurvePointsIndependent(
  values: ParamValues,
  model: ModelKind,
  target: number,
  xParam: ParamId,
  yParam: ParamId,
  branches: Array<{ id: string; points: Array<{ x: number; y: number }> }>,
): {
  points: IndependentPointCheck[];
  maxAbsResidual: number;
  maxTolerance: number;
  failed: number;
  pointCount: number;
  branchCount: number;
} {
  const checks: IndependentPointCheck[] = [];
  let maxAbsResidual = 0;
  let maxTolerance = 0;
  let failed = 0;
  let pointCount = 0;
  for (const branch of branches) {
    branch.points.forEach((point, pointIndex) => {
      const evaluated = independentResidual(
        { ...values, [xParam]: point.x, [yParam]: point.y } as ParamValues,
        model,
        target,
      );
      const pass = Math.abs(evaluated.residual) <= evaluated.tolerance;
      if (!pass) failed += 1;
      maxAbsResidual = Math.max(maxAbsResidual, Math.abs(evaluated.residual));
      maxTolerance = Math.max(maxTolerance, evaluated.tolerance);
      pointCount += 1;
      checks.push({
        pointIndex,
        branchId: branch.id,
        x: point.x,
        y: point.y,
        residual: evaluated.residual,
        tolerance: evaluated.tolerance,
        pass,
        decision: evaluated.decision,
      });
    });
  }
  return {
    points: checks,
    maxAbsResidual,
    maxTolerance,
    failed,
    pointCount,
    branchCount: branches.length,
  };
}
