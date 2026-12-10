import { PARAM_SPECS, type ModelKind, type ParamId, type ParamValues } from './params';

// Allow rounding at a cancellation, in the units of the terms being compared.
export function comparisonTolerance(scale: number): number {
  return 8 * Number.EPSILON * Math.abs(scale);
}

export type Decision = 'pay-first' | 'direct-restoration' | 'equality';

export interface CoreTerms {
  model: ModelKind;
  target: number;
  L: number;
  K: number;
  E: number;
  k: number;
  sp: number;
  sigmaR: number;
  sigmaP: number;
  a: number;
  left: number;
  right: number;
  F: number;
  scale: number;
}

function valueOf(values: ParamValues, id: ParamId): number {
  const value = values[id];
  if (!Number.isFinite(value)) throw new Error(`Parameter ${id} is not finite`);
  return value;
}

/** Eq. (17): value accumulated after the snapshot at normalized age tau. */
export function accumulatedValue(values: ParamValues, target: number): number {
  const S = valueOf(values, 'S');
  const Tb = valueOf(values, 'Tb');
  const mu = valueOf(values, 'mu');
  if (target === 0) return 0;
  return (S * Tb * Math.pow(target, mu + 1)) / (mu + 1);
}

/** Eq. (7): expected direct-restoration cost at the target age. */
export function expectedRestorationCost(values: ParamValues, target: number): number {
  const q = valueOf(values, 'q');
  const alpha = valueOf(values, 'alpha');
  const B = valueOf(values, 'B');
  const Cop = valueOf(values, 'Cop');
  const L = accumulatedValue(values, target);
  return Cop + L + (1 - q * (1 - alpha)) * B;
}

/** Eq. (10): standard deviation of direct-restoration cost. */
export function restorationStdDev(values: ParamValues): number {
  const q = valueOf(values, 'q');
  const alpha = valueOf(values, 'alpha');
  const B = valueOf(values, 'B');
  return (1 - alpha) * B * Math.sqrt(Math.max(0, q * (1 - q)));
}

/** Eq. (11): standard deviation of pay-first cost, given E[C_rest]. */
export function payFirstStdDev(values: ParamValues, expectedRest: number): number {
  const pd = valueOf(values, 'pd');
  return expectedRest * Math.sqrt(Math.max(0, pd * (1 - pd)));
}

export function riskScale(values: ParamValues, model: ModelKind): number {
  return model === 'averse' ? valueOf(values, 'lambda') / 2 : 0;
}

/** Coefficient of E[C_rest] in Theorem 4. */
export function recoveryCoefficient(pd: number, k: number): number {
  if (pd === 0 || pd === 1 || k === 0) return pd;
  const kk = k * k;
  const boundary = Number.isFinite(kk) ? kk / (1 + kk) : 1;
  if (pd === boundary) return 0;

  const penalty = k * Math.sqrt(pd * (1 - pd));
  const difference = pd - penalty;
  if (Math.abs(difference) > comparisonTolerance(Math.max(pd, penalty))) return difference;

  // Rationalize near the boundary to preserve the sign on either side.
  return ((pd * (1 + kk)) / (pd + penalty)) * (pd - boundary);
}

/**
 * Eq. (13)/(14) cost comparison form:
 * F = a E - (R + ell_pay) - k sigma_r.
 * For the neutral model k = 0. F > 0: pay-first; F < 0: direct; F = 0: tie (direct).
 */
export function evaluateCore(values: ParamValues, model: ModelKind, target: number): CoreTerms {
  const pd = valueOf(values, 'pd');
  const q = valueOf(values, 'q');
  const alpha = valueOf(values, 'alpha');
  const R = valueOf(values, 'R');
  const ell = valueOf(values, 'ell');
  const Cop = valueOf(values, 'Cop');
  const B = valueOf(values, 'B');

  if (target < 0 || target >= 1) throw new Error('Target normalized age must satisfy 0 <= tau < 1');
  if (pd < 0 || pd > 1 || q < 0 || q > 1 || alpha < 0 || alpha > 1) {
    throw new Error('Probability parameters must lie in [0, 1]');
  }

  const L = accumulatedValue(values, target);
  const K = Cop + (1 - q * (1 - alpha)) * B;
  const E = K + L;
  const k = riskScale(values, model);
  const sp = Math.sqrt(Math.max(0, pd * (1 - pd)));
  const sigmaR = (1 - alpha) * B * Math.sqrt(Math.max(0, q * (1 - q)));
  const sigmaP = E * sp;
  const a = recoveryCoefficient(pd, k);
  const left = a * E;
  const right = R + ell + k * sigmaR;
  const F = left - right;
  const scale = Math.max(Math.abs(left), Math.abs(right));
  return { model, target, L, K, E, k, sp, sigmaR, sigmaP, a, left, right, F, scale };
}

export function decideFromF(F: number, scale = 1): Decision {
  const tol = comparisonTolerance(scale);
  if (F > tol) return 'pay-first';
  if (F < -tol) return 'direct-restoration';
  return 'equality';
}

export function decideCore(values: ParamValues, model: ModelKind, target: number): Decision {
  const core = evaluateCore(values, model, target);
  return decideFromF(core.F, core.scale);
}

export interface IndependentOutcome {
  label: string;
  probability: number;
  cost: number;
}

export interface IndependentEvaluation {
  model: ModelKind;
  target: number;
  L: number;
  restOutcomes: IndependentOutcome[];
  payOutcomes: IndependentOutcome[];
  expectedRest: number;
  expectedPay: number;
  sdRest: number;
  sdPay: number;
  diff: number;
  riskPremium: number;
  left: number;
  right: number;
  decision: Decision;
  eq6: { fail: number; success: number };
  eq8: { decryptSuccess: number; decryptFail: number };
  threshold: ThresholdResult;
}

function meanAndSd(outcomes: IndependentOutcome[]): { mean: number; sd: number } {
  let mean = 0;
  for (const outcome of outcomes) mean += outcome.probability * outcome.cost;
  let variance = 0;
  for (const outcome of outcomes) {
    variance += outcome.probability * (outcome.cost - mean) ** 2;
  }
  return { mean, sd: Math.sqrt(Math.max(0, variance)) };
}

/**
 * Independent reference calculator. It reconstructs the two-outcome distributions in
 * Eq. (6) and Eq. (8), then derives means and standard deviations from the distributions.
 * It does not call evaluateCore() or the graph solver.
 */
export function evaluateIndependent(
  values: ParamValues,
  model: ModelKind,
  target: number,
): IndependentEvaluation {
  const pd = valueOf(values, 'pd');
  const q = valueOf(values, 'q');
  const alpha = valueOf(values, 'alpha');
  const R = valueOf(values, 'R');
  const ell = valueOf(values, 'ell');
  const Cop = valueOf(values, 'Cop');
  const B = valueOf(values, 'B');
  const lambda = valueOf(values, 'lambda');
  const L = accumulatedValue(values, target);
  const Vta = B + L;

  const eq6 = {
    fail: Vta + Cop,
    success: L + alpha * B + Cop,
  };
  const restOutcomes: IndependentOutcome[] = [
    { label: 'restoration fails', probability: 1 - q, cost: eq6.fail },
    { label: 'restoration completes', probability: q, cost: eq6.success },
  ];
  const restStats = meanAndSd(restOutcomes);

  const eq8 = {
    decryptSuccess: R + ell,
    decryptFail: R + ell + restStats.mean,
  };
  const payOutcomes: IndependentOutcome[] = [
    { label: 'decryption succeeds', probability: pd, cost: eq8.decryptSuccess },
    { label: 'decryption fails', probability: 1 - pd, cost: eq8.decryptFail },
  ];
  const payStats = meanAndSd(payOutcomes);

  const diff = restStats.mean - payStats.mean;
  const riskPremium = model === 'averse' ? (lambda / 2) * (payStats.sd + restStats.sd) : 0;
  const decision = decideFromF(diff - riskPremium, Math.max(restStats.mean, payStats.mean, riskPremium));

  return {
    model,
    target,
    L,
    restOutcomes,
    payOutcomes,
    expectedRest: restStats.mean,
    expectedPay: payStats.mean,
    sdRest: restStats.sd,
    sdPay: payStats.sd,
    diff,
    riskPremium,
    left: diff,
    right: riskPremium,
    decision,
    eq6,
    eq8,
    threshold: thresholdAge(values, model),
  };
}

export type ThresholdStatus =
  | 'valid'
  | 'no-valid-age'
  | 'pay-first-all-ages'
  | 'direct-all-ages'
  | 'invalid-parameters';

export interface ThresholdResult {
  model: ModelKind;
  status: ThresholdStatus;
  T: number | null;
  inner: number | null;
  denominator: number | null;
  numerator: number | null;
  explanation: string;
}

/**
 * Eq. (16)/(19) threshold formulas. No clipping of negative radicands and no clipping
 * T > 1 to 1. A tie at T = 0 is reported explicitly.
 */
export function thresholdAge(values: ParamValues, model: ModelKind): ThresholdResult {
  const pd = valueOf(values, 'pd');
  const q = valueOf(values, 'q');
  const alpha = valueOf(values, 'alpha');
  const R = valueOf(values, 'R');
  const ell = valueOf(values, 'ell');
  const Cop = valueOf(values, 'Cop');
  const B = valueOf(values, 'B');
  const S = valueOf(values, 'S');
  const Tb = valueOf(values, 'Tb');
  const mu = valueOf(values, 'mu');
  const lambda = valueOf(values, 'lambda');

  if (!(S > 0) || !(Tb > 0) || !(mu >= 0) || !Number.isFinite(mu) || !(R > 0)) {
    return {
      model,
      status: 'invalid-parameters',
      T: null,
      inner: null,
      denominator: null,
      numerator: null,
      explanation: 'Invalid parameter domain for the threshold formula.',
    };
  }

  const k = model === 'averse' ? lambda / 2 : 0;
  const sigmaR = (1 - alpha) * B * Math.sqrt(Math.max(0, q * (1 - q)));
  const denominator = recoveryCoefficient(pd, k);
  const numerator = R + ell + k * sigmaR;

  if (denominator <= 0) {
    return {
      model,
      status: 'direct-all-ages',
      T: null,
      inner: null,
      denominator,
      numerator,
      explanation:
        model === 'neutral'
          ? 'p_d = 0: every age selects direct restoration.'
          : 'Coefficient of E[C_rest] is non-positive: every age selects direct restoration.',
    };
  }

  const requiredRestCost = numerator / denominator;
  const fixedRestCost = Cop + (1 - q * (1 - alpha)) * B;
  const inner = requiredRestCost - fixedRestCost;
  const innerIsZero = Number.isFinite(inner) &&
    Math.abs(inner) <= comparisonTolerance(Math.max(requiredRestCost, fixedRestCost));
  if (inner < 0 && !innerIsZero) {
    return {
      model,
      status: 'pay-first-all-ages',
      T: null,
      inner,
      denominator,
      numerator,
      explanation: 'The outer bracket is negative: pay-first at every admissible age.',
    };
  }

  const exponent = 1 / (mu + 1);
  const effectiveInner = innerIsZero ? 0 : inner;
  // exact zero (within floating tolerance) yields T = 0; keep near-zero separate from arbitrary small values.
  const T = effectiveInner === 0 ? 0 : Math.pow(((mu + 1) / (S * Tb)) * effectiveInner, exponent);

  if (effectiveInner === 0) {
    return {
      model,
      status: 'valid',
      T: 0,
      inner,
      denominator,
      numerator,
      explanation: 'T = 0: equality at tau = 0 only; pay-first at every positive age.',
    };
  }
  if (!Number.isFinite(T)) {
    return {
      model,
      status: 'invalid-parameters',
      T: null,
      inner,
      denominator,
      numerator,
      explanation: 'Threshold is not finite.',
    };
  }
  if (T >= 1 - comparisonTolerance(1)) {
    return {
      model,
      status: 'no-valid-age',
      T,
      inner,
      denominator,
      numerator,
      explanation: 'T >= 1: no admissible normalized age lies above the threshold.',
    };
  }
  return {
    model,
    status: 'valid',
    T,
    inner,
    denominator,
    numerator,
    explanation: 'Pay-first when tau > T.',
  };
}

export function validateValue(id: ParamId, value: number): string | null {
  const spec = PARAM_SPECS[id];
  if (!Number.isFinite(value)) return 'Enter a finite number.';
  const { min, max, minInclusive, maxInclusive } = spec.domain;
  if (value < min || (value === min && !minInclusive)) return `Must be ${minInclusive ? '≥' : '>'} ${min}.`;
  if (Number.isFinite(max) && (value > max || (value === max && !maxInclusive))) {
    return `Must be ${maxInclusive ? '≤' : '<'} ${max}.`;
  }
  return null;
}

export function validateWindow(
  id: ParamId,
  window: { min: number; max: number },
): { ok: boolean; minError: string | null; maxError: string | null; error: string | null } {
  const minError = validateValue(id, window.min);
  const maxError = validateValue(id, window.max);
  let error: string | null = null;
  if (!minError && !maxError && !(window.min < window.max)) {
    error = 'Axis minimum must be strictly less than axis maximum.';
  }
  return { ok: !minError && !maxError && !error, minError, maxError, error };
}

export function paramsIdentical(a: ParamValues, b: ParamValues, tolerance = 0): boolean {
  return (Object.keys(PARAM_SPECS) as ParamId[]).every((id) =>
    tolerance === 0 ? a[id] === b[id] : Math.abs(a[id] - b[id]) <= tolerance,
  );
}
