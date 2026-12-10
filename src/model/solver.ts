import { accumulatedValue, comparisonTolerance, evaluateCore, recoveryCoefficient } from './model';
import { PARAM_SPECS, type ModelKind, type ParamId, type ParamValues } from './params';
import type { AxisWindow, ScenarioSnapshot } from './scenario';

export type CurveStatus =
  | 'ok'
  | 'empty'
  | 'full-area'
  | 'full-line'
  | 'invalid';

export type EmptyReason =
  | 'no-equality-in-window'
  | 'no-pay-first-region'
  | 'pay-first-throughout-window'
  | 'model-solution-empty'
  | null;

export type BranchKind = 'curve' | 'point' | 'line';

export interface CurvePoint {
  x: number;
  y: number;
}

export interface CurveBranch {
  id: string;
  kind: BranchKind;
  points: CurvePoint[];
  branchLabel: string;
  startReason: string;
  endReason: string;
}

export interface CurveResult {
  scenarioId: string;
  model: ModelKind;
  target: number;
  xParam: ParamId;
  yParam: ParamId;
  xWindow: AxisWindow;
  yWindow: AxisWindow;
  status: CurveStatus;
  emptyReason: EmptyReason;
  branches: CurveBranch[];
  pointCount: number;
  sampleCount: number;
  eventCount: number;
  solvedParam: ParamId | null;
  freeParam: ParamId | null;
  message: string;
  /** Points where a quadratic root pair is tangent (in data coordinates). */
  tangentPoints: CurvePoint[];
}

export interface ScenarioSolution {
  scenarioId: string;
  scenarioKey: string;
  curves: CurveResult[];
  elapsedMs: number;
}

interface RootValue {
  value: number;
  branch: string;
  withinDomain: boolean;
}

interface RootSet {
  roots: RootValue[];
  independent: boolean;
  all: boolean;
  none: boolean;
  discriminant: number | null;
  note: string;
}

const AFFINE_PRIORITY: ParamId[] = ['R', 'ell', 'Cop', 'B', 'alpha', 'S', 'Tb', 'lambda'];

function priorityPick(ids: ParamId[]): ParamId {
  for (const id of AFFINE_PRIORITY) {
    if (ids.includes(id)) return id;
  }
  return ids[0];
}

/**
 * Select which parameter is sampled ("free") and which is solved in closed form.
 * The choice deliberately depends only on the unordered pair, not on the X/Y order,
 * so swapping axes produces the exact transpose of the same geometry.
 */
export function chooseSolveOrientation(a: ParamId, b: ParamId): { free: ParamId; solved: ParamId } {
  if (a === b) throw new Error('X and Y parameters must differ');
  const ids: ParamId[] = [a, b];
  let solved: ParamId;
  if (ids.includes('pd')) solved = 'pd';
  else if (ids.includes('q')) solved = 'q';
  else if (ids.includes('mu')) solved = priorityPick(ids.filter((id) => id !== 'mu'));
  else solved = priorityPick(ids);
  const free = ids.find((id) => id !== solved)!;
  return { free, solved };
}

function clampSmall(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

function isWithinDomain(id: ParamId, value: number): boolean {
  const { min, max, minInclusive, maxInclusive } = PARAM_SPECS[id].domain;
  return Number.isFinite(value) &&
    (minInclusive ? value >= min : value > min) &&
    (maxInclusive ? value <= max : value < max);
}

function snapToDomain(id: ParamId, value: number): number {
  const { min, max, minInclusive, maxInclusive } = PARAM_SPECS[id].domain;
  const tolerance = comparisonTolerance(Math.max(Math.abs(min), Number.isFinite(max) ? Math.abs(max) : 0));
  if (minInclusive && value < min && min - value <= tolerance) return min;
  if (maxInclusive && value > max && value - max <= tolerance) return max;
  return value;
}

function affineTerms(values: ParamValues, model: ModelKind, target: number, solved: ParamId) {
  const k = model === 'averse' ? values.lambda / 2 : 0;
  const core = evaluateCore({ ...values, [solved]: 0 } as ParamValues, model, target);
  const pd = values.pd;
  const q = values.q;
  const alpha = values.alpha;
  const B = values.B;
  const S = values.S;
  const Tb = values.Tb;
  const mu = values.mu;
  const sp = Math.sqrt(Math.max(0, pd * (1 - pd)));
  const sqrtQ = Math.sqrt(Math.max(0, q * (1 - q)));
  let coef: number;
  let coefScale = 0;
  switch (solved) {
    case 'R':
    case 'ell':
      coef = -1;
      break;
    case 'Cop':
      coef = core.a;
      break;
    case 'B': {
      const first = core.a * (1 - q * (1 - alpha));
      const second = -k * (1 - alpha) * sqrtQ;
      coef = first + second;
      coefScale = Math.max(Math.abs(first), Math.abs(second));
      break;
    }
    case 'alpha': {
      const first = core.a * q * B;
      const second = k * B * sqrtQ;
      coef = first + second;
      coefScale = Math.max(Math.abs(first), Math.abs(second));
      break;
    }
    case 'S':
      coef = core.a * (Tb * Math.pow(target, mu + 1)) / (mu + 1);
      break;
    case 'Tb':
      coef = core.a * (S * Math.pow(target, mu + 1)) / (mu + 1);
      break;
    case 'lambda':
      coef = model === 'neutral' ? 0 : -(sp * core.E + core.sigmaR) / 2;
      break;
    default:
      throw new Error(`Unsupported affine solve parameter: ${solved}`);
  }

  return { core, coef: Math.abs(coef) <= comparisonTolerance(coefScale) ? 0 : coef };
}

function solveAffine(values: ParamValues, model: ModelKind, target: number, solved: ParamId): RootSet {
  const { core, coef } = affineTerms(values, model, target, solved);
  if (coef === 0) {
    const all = Math.abs(core.F) <= comparisonTolerance(core.scale);
    return {
      roots: [],
      independent: true,
      all,
      none: !all,
      discriminant: null,
      note: all ? 'F is identically zero with respect to the solved parameter' : 'Solved parameter has zero coefficient',
    };
  }
  const root = snapToDomain(solved, clampSmall(-core.F / coef));
  if (!Number.isFinite(root)) {
    return { roots: [], independent: false, all: false, none: true, discriminant: null, note: 'Non-finite root' };
  }
  return {
    roots: [{ value: root, branch: 'single', withinDomain: isWithinDomain(solved, root) }],
    independent: false,
    all: false,
    none: false,
    discriminant: null,
    note: '',
  };
}

const floatBits = new DataView(new ArrayBuffer(8));

function adjacentProbability(value: number, direction: -1 | 1): number {
  if (value === 0) return direction < 0 ? 0 : Number.MIN_VALUE;
  if (value === 1 && direction > 0) return 1;
  floatBits.setFloat64(0, value);
  floatBits.setBigUint64(0, floatBits.getBigUint64(0) + BigInt(direction));
  return floatBits.getFloat64(0);
}

function noRoots(note: string, discriminant: number | null = null): RootSet {
  return { roots: [], independent: false, all: false, none: true, discriminant, note };
}

function oneRoot(value: number, branch = 'single', discriminant: number | null = null): RootSet {
  return { roots: [{ value, branch, withinDomain: true }], independent: false, all: false, none: false, discriminant, note: '' };
}

function solvePd(values: ParamValues, model: ModelKind, target: number, atBoundary: boolean): RootSet {
  const core = evaluateCore({ ...values, pd: 1 }, model, target);
  if (!(core.E > 0) || !Number.isFinite(core.E)) {
    return noRoots('E[C_rest] = 0 or non-finite.');
  }
  // An independently located p_d=1 intersection can round to either side in
  // the free coordinate. Ordinary samples must satisfy c <= 1 on their own.
  if (core.F === 0 || (atBoundary && Math.abs(core.F) <= comparisonTolerance(core.scale))) {
    return oneRoot(1);
  }
  if (core.F < 0) return noRoots('c > 1: the original equation has no p_d root.');
  const c = core.right / core.E;
  if (!(c > 0)) return noRoots('Positive right-hand side requires c > 0.');
  if (core.k === 0) return oneRoot(c);

  const k = core.k;
  const t = core.F / core.E; // 1-c without subtracting nearly equal ratios.
  const norm = Math.hypot(1, k);
  const scaledK = k / norm;
  const penalty = scaledK * (scaledK + Math.hypot(k, 2 * Math.sqrt(c) * Math.sqrt(t)) / norm);
  const directRoot = c / norm / norm + penalty / 2;
  // Rationalize the smaller root in 1-p_d for accuracy at the upper boundary.
  const scaledGap = (2 * t) / norm / norm;
  const gap = (scaledGap * t) / (scaledGap + penalty);
  const guess = directRoot < 0.5 ? directRoot : Math.min(1 - gap, adjacentProbability(1, -1));
  if (!(guess > 0 && guess < 1)) return noRoots('No finite interior p_d root.');

  // Check the unsquared equation within the resolution of the probability.
  // Near p_d=1 an ULP in p_d can cause a much larger change in the square root.
  const residual = (pd: number) => (pd - c) - k * Math.sqrt(pd * (1 - pd));
  const lower = adjacentProbability(guess, -1);
  const upper = adjacentProbability(guess, 1);
  const root = [guess, lower, upper].filter((pd) => pd > 0 && pd < 1 && pd >= c)
    .reduce<number | null>((best, pd) =>
      best === null || Math.abs(residual(pd)) < Math.abs(residual(best)) ? pd : best, null);
  const rounding = comparisonTolerance(Math.max(c, guess, k * Math.sqrt(guess * (1 - guess))));
  const minResidual = Math.min(residual(lower), residual(upper));
  const maxResidual = Math.max(residual(lower), residual(upper));
  if (root === null || minResidual > rounding || maxResidual < -rounding) {
    return noRoots('Candidate p_d root fails the original sign/equation check.');
  }
  return oneRoot(root);
}

function qContext(values: ParamValues, model: ModelKind, target: number) {
  const core = evaluateCore({ ...values, q: 0.5 }, model, target);
  const D = (1 - values.alpha) * values.B;
  const a = core.a;
  const u = D === 0 ? Number.NaN : (a * (values.Cop + core.L + values.B) - values.R - values.ell) / D;
  const norm = Math.hypot(a, core.k);
  const max = a / 2 + norm / 2;
  return { core, D, a, u, norm, max };
}

function solveQ(values: ParamValues, model: ModelKind, target: number): RootSet {
  const { core, D, a, u, norm, max } = qContext(values, model, target);
  if (D === 0) {
    const all = Math.abs(core.F) <= comparisonTolerance(core.scale);
    return {
      roots: [], independent: true, all, none: !all, discriminant: null,
      note: 'D = (1-alpha)B = 0; q does not affect F.',
    };
  }
  if (!(a > 0) || !Number.isFinite(u)) return noRoots('No q solution with a non-positive a or a non-finite level.');
  if (core.k === 0) {
    const root = snapToDomain('q', clampSmall(u / a));
    return isWithinDomain('q', root) ? oneRoot(root) : noRoots('Linear q root lies outside [0, 1].');
  }

  // a*q + k*sqrt(q*(1-q)) reaches its maximum at (1+a/norm)/2.
  // Locate the double root without subtracting the squared quadratic terms.
  const tolerance = comparisonTolerance(Math.max(norm, Math.abs(u)));
  if (u < -tolerance || u > max + tolerance) return noRoots('The q level is outside its attainable range.');
  const an = a / norm;
  const kn = core.k / norm;
  const un = u / norm;
  if (Math.abs(max - u) <= tolerance) return oneRoot((1 + an) / 2, 'tangent', 0);

  const center = an * un + (kn * kn) / 2;
  const minNormalized = -(kn * kn) / (2 * (1 + an));
  const offset = kn * Math.sqrt(Math.max(0, ((max - u) / norm) * (un - minNormalized)));
  const directPlus = center + offset;
  // Solve the quadratic in 1-q near the upper endpoint. The product of its
  // roots is ((u-a)/norm)^2, so the small gap need not subtract close terms.
  const delta = (u - a) / norm;
  const largerGap = (kn * kn) / 2 - an * delta + offset;
  const smallerGap = largerGap > 0 ? (delta * delta) / largerGap : 0;
  let plus = directPlus > 0.5 && largerGap > 0 ? 1 - smallerGap : directPlus;
  if (plus === 1 && u > a && smallerGap > 0) plus = adjacentProbability(1, -1);

  // The product of the two algebraic roots in q is (u/norm)^2.
  const minus = directPlus > 0 ? (un * un) / directPlus : center - offset;
  const residual = (q: number) => (a * q - u) + core.k * Math.sqrt(q * (1 - q));
  const roots: RootValue[] = [];
  for (const [branch, candidate] of [['minus', minus], ['plus', plus]] as const) {
    let value = snapToDomain('q', candidate);
    const endpointTolerance = comparisonTolerance(1);
    if (value <= endpointTolerance && Math.abs(u) <= tolerance) value = 0;
    if (value >= 1 - endpointTolerance && Math.abs(u - a) <= tolerance) value = 1;
    if (!isWithinDomain('q', value) || u - a * value < -tolerance) continue;

    if (Math.abs(residual(value)) > tolerance) {
      // Near a probability endpoint, adjacent doubles can differ by much
      // more in the unsquared equation than in the probability itself.
      if (value === 0 || value === 1) continue;
      const lo = residual(adjacentProbability(value, -1));
      const hi = residual(adjacentProbability(value, 1));
      if (Math.min(lo, hi) > tolerance || Math.max(lo, hi) < -tolerance) continue;
    }
    roots.push({ value, branch, withinDomain: true });
  }
  return { roots, independent: false, all: false, none: roots.length === 0, discriminant: null, note: '' };
}

function solveRoots(
  values: ParamValues,
  model: ModelKind,
  target: number,
  solved: ParamId,
  atPdBoundary = false,
): RootSet {
  if (solved === 'pd') return solvePd(values, model, target, atPdBoundary);
  if (solved === 'q') return solveQ(values, model, target);
  if (solved === 'mu') throw new Error('mu is never solved analytically; it is sampled as the free axis');
  return solveAffine(values, model, target, solved);
}

function withFree(values: ParamValues, free: ParamId, value: number): ParamValues {
  return { ...values, [free]: value };
}

function fAt(values: ParamValues, model: ModelKind, target: number): number {
  return evaluateCore(values, model, target).F;
}

interface SamplePoint {
  t: number;
  value: number | null;
  withinDomain: boolean;
}

function oppositeSigns(a: number, b: number): boolean {
  return (a < 0 && b > 0) || (a > 0 && b < 0);
}

function bisect(fn: (x: number) => number, lo: number, hi: number, iterations = 90): number | null {
  let fLo = fn(lo);
  let fHi = fn(hi);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi)) return null;
  if (fLo === 0) return lo;
  if (fHi === 0) return hi;
  if (!oppositeSigns(fLo, fHi)) return null;
  for (let i = 0; i < iterations; i += 1) {
    const mid = lo + (hi - lo) / 2;
    if (mid === lo || mid === hi) break;
    const fMid = fn(mid);
    if (!Number.isFinite(fMid)) return null;
    if (fMid === 0) return mid;
    if (oppositeSigns(fLo, fMid)) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return Math.abs(fLo) <= Math.abs(fHi) ? lo : hi;
}

function findScalarRoots(fn: (x: number) => number, lo: number, hi: number, samples = 1025): number[] {
  const xs = Array.from({ length: samples + 1 }, (_, i) =>
    i === samples ? hi : lo + ((hi - lo) * i) / samples);
  const ys = xs.map(fn);
  const roots: number[] = [];
  for (let i = 0; i <= samples; i += 1) {
    if (ys[i] === 0 && (ys[i - 1] !== 0 || ys[i + 1] !== 0)) roots.push(xs[i]);
    if (i < samples && oppositeSigns(ys[i], ys[i + 1])) {
      const root = bisect(fn, xs[i], xs[i + 1]);
      if (root !== null) roots.push(root);
    }
  }
  return roots;
}

function valueForBranch(sample: RootSet, branch: string): number | null {
  for (const root of sample.roots) {
    if (root.branch === branch) return root.value;
    if (branch !== 'single' && root.branch === 'tangent') return root.value;
    if (branch === 'single' && root.branch === 'single') return root.value;
  }
  return null;
}

function branchLabelsFor(solved: ParamId, model: ModelKind, probe: RootSet): string[] {
  if (solved === 'q') {
    if (probe.independent) return ['single'];
    if (model === 'neutral') return ['single'];
    return ['minus', 'plus'];
  }
  return ['single'];
}

interface BuildOptions {
  values: ParamValues;
  model: ModelKind;
  target: number;
  xParam: ParamId;
  yParam: ParamId;
  xWindow: AxisWindow;
  yWindow: AxisWindow;
  free: ParamId;
  solved: ParamId;
}

function makePoint(opts: BuildOptions, t: number, s: number): CurvePoint {
  const x = opts.free === opts.xParam ? t : s;
  const y = opts.free === opts.yParam ? t : s;
  // Keep boundary coordinates inside their own scenario after roundoff.
  return {
    x: Math.max(opts.xWindow.min, Math.min(opts.xWindow.max, x)),
    y: Math.max(opts.yWindow.min, Math.min(opts.yWindow.max, y)),
  };
}

function windowOf(opts: BuildOptions, id: ParamId): AxisWindow {
  return id === opts.xParam ? opts.xWindow : opts.yWindow;
}

function inWindow(value: number, win: AxisWindow): boolean {
  return value >= win.min - comparisonTolerance(win.min) &&
    value <= win.max + comparisonTolerance(win.max);
}

function solveFreeAxis(opts: BuildOptions, values: ParamValues, win: AxisWindow): RootSet {
  if (opts.free !== 'mu') return solveRoots(values, opts.model, opts.target, opts.free);

  // At positive ages, L strictly decreases with mu for positive S and Tb.
  const left = evaluateCore({ ...values, mu: win.min }, opts.model, opts.target);
  const leftMatches = Math.abs(left.F) <= comparisonTolerance(left.scale);
  if (opts.target === 0 || left.a === 0 || values.S === 0 || values.Tb === 0) {
    return { roots: [], independent: true, all: leftMatches, none: !leftMatches, discriminant: null, note: '' };
  }
  if (leftMatches) return oneRoot(win.min);
  const right = evaluateCore({ ...values, mu: win.max }, opts.model, opts.target);
  if (Math.abs(right.F) <= comparisonTolerance(right.scale)) return oneRoot(win.max);
  const root = bisect((mu) => fAt({ ...values, mu }, opts.model, opts.target), win.min, win.max);
  return root === null ? noRoots('No mu root inside the selected window.') : oneRoot(root);
}

function edgeIntersections(opts: BuildOptions, bound: number, freeWin: AxisWindow): number[] {
  return solveFreeAxis(opts, { ...opts.values, [opts.solved]: bound }, freeWin).roots
    .filter(({ value, withinDomain }) => withinDomain && inWindow(value, freeWin))
    .map(({ value }) => Math.max(freeWin.min, Math.min(freeWin.max, value)));
}

interface EventContext {
  baseSamples: number[];
  eventValues: number[];
  pdEndpoints: Set<number>;
}

function buildTimeGrid(opts: BuildOptions, probe: RootSet): EventContext {
  const freeWin = windowOf(opts, opts.free);
  const solvedWin = windowOf(opts, opts.solved);
  const baseSamples: number[] = [];
  const BASE_N = 1000;
  for (let i = 0; i <= BASE_N; i += 1) {
    baseSamples.push(i === BASE_N ? freeWin.max : freeWin.min + ((freeWin.max - freeWin.min) * i) / BASE_N);
  }
  const eventValues: number[] = [freeWin.min, freeWin.max];
  const valueAt = (t: number) => withFree(opts.values, opts.free, t);
  const pdEndpoints = new Set<number>();

  if (opts.solved === 'q' && !probe.independent) {
    const addQEvents = (fn: (ctx: ReturnType<typeof qContext>) => number) => {
      eventValues.push(...findScalarRoots((t) => fn(qContext(valueAt(t), opts.model, opts.target)), freeWin.min, freeWin.max));
    };
    addQEvents((ctx) => ctx.u);
    addQEvents((ctx) => ctx.u - ctx.a);
    addQEvents((ctx) => ctx.a);
    addQEvents((ctx) => ctx.D);
    if (opts.model === 'averse') addQEvents((ctx) => ctx.u - ctx.max);
  }

  if (opts.solved === 'pd') {
    // At p_d=1 the equality is E[C_rest] = R + ell + k*SD(C_rest).
    const endpoints = edgeIntersections(opts, 1, freeWin);
    for (const t of endpoints) pdEndpoints.add(t);
    eventValues.push(...endpoints);
  }

  if (!probe.independent && AFFINE_PRIORITY.includes(opts.solved)) {
    const coef = (t: number) => affineTerms(valueAt(t), opts.model, opts.target, opts.solved).coef;
    eventValues.push(...findScalarRoots(coef, freeWin.min, freeWin.max));
  }

  // Retain independently found events even when they are close to a grid point.
  const sortedUnique = (ts: number[]) => [...new Set(ts)].sort((a, b) => a - b);
  // Solving F=0 on the two solved-axis edges finds both crossings even
  // within a single sampling cell, as well as a contact without a sign change.
  const critical = sortedUnique([
    ...eventValues,
    ...edgeIntersections(opts, solvedWin.min, freeWin),
    ...edgeIntersections(opts, solvedWin.max, freeWin),
  ]);
  const witnesses = critical.slice(1).map((right, i) => critical[i] + (right - critical[i]) / 2);
  return { baseSamples, eventValues: sortedUnique([...baseSamples, ...critical, ...witnesses]), pdEndpoints };
}

interface Segment {
  points: SamplePoint[];
  startReason: string;
  endReason: string;
}

function samplesToSegments(
  samples: SamplePoint[],
  solvedWin: AxisWindow,
): Segment[] {
  const segments: Segment[] = [];
  let current: SamplePoint[] = [];
  let startReason = 'free-window-min';
  const flush = (endReason: string) => {
    if (current.length > 0) {
      segments.push({ points: current, startReason, endReason });
      current = [];
    }
  };
  for (const sample of samples) {
    const valid = sample.value !== null && sample.withinDomain && inWindow(sample.value, solvedWin);
    if (valid) {
      if (current.length === 0) {
        if (sample.value! <= solvedWin.min + comparisonTolerance(solvedWin.min)) startReason = 'window-min';
        else if (sample.value! >= solvedWin.max - comparisonTolerance(solvedWin.max)) startReason = 'window-max';
        else startReason = 'curve-entry';
      }
      current.push(sample);
    } else if (current.length > 0) {
      const previous = current[current.length - 1];
      if (previous.value! <= solvedWin.min + comparisonTolerance(solvedWin.min)) flush('window-min');
      else if (previous.value! >= solvedWin.max - comparisonTolerance(solvedWin.max)) flush('window-max');
      else flush('curve-exit');
    }
  }
  flush('free-window-max');
  return segments;
}

function buildIndependent(opts: BuildOptions, win: AxisWindow) {
  const freeWin = windowOf(opts, opts.free);
  const values = withFree(opts.values, opts.solved, win.min + (win.max - win.min) / 2);
  const result = solveFreeAxis(opts, values, freeWin);
  const all = result.independent && result.all;
  const sampleCount = opts.free === 'mu' && !result.independent ? 2 : 1;
  const roots = result.roots.filter(({ value, withinDomain }) => withinDomain && inWindow(value, freeWin)).map(({ value }) => value);
  const branches = roots.map((t, i): CurveBranch => ({
    id: 'B' + (i + 1),
    kind: 'line',
    points: [makePoint(opts, t, win.min), makePoint(opts, t, win.max)],
    branchLabel: 'all',
    startReason: 'full-range-start',
    endReason: 'full-range-end',
  }));
  const status: CurveStatus = all ? 'full-area' : branches.length ? 'full-line' : 'empty';
  return { status, branches, tangentPoints: [], sampleCount };
}

function classifyEmptyWindow(opts: BuildOptions): { emptyReason: EmptyReason; message: string } {
  const range = (id: ParamId) => id === opts.free || id === opts.solved
    ? windowOf(opts, id)
    : { min: opts.values[id], max: opts.values[id] };
  const q = range('q');
  const pd = range('pd');
  const alpha = range('alpha');
  const B = range('B');
  const Cop = range('Cop');
  const S = range('S');
  const Tb = range('Tb');
  const mu = range('mu');
  const k = opts.model === 'averse' ? {
    min: range('lambda').min / 2, max: range('lambda').max / 2,
  } : { min: 0, max: 0 };

  // a(p_d) is convex and decreases as k increases. Its maximum is at an
  // endpoint, and the minimum can also occur at the stationary probability.
  const norm = Math.hypot(1, k.max);
  const stationary = ((k.max / norm) * (k.max / (1 + norm))) / 2;
  const minAt = Math.max(pd.min, Math.min(pd.max, stationary));
  const minA = recoveryCoefficient(minAt, k.max);
  const maxA = Math.max(recoveryCoefficient(pd.min, k.min), recoveryCoefficient(pd.max, k.min));

  const minL = accumulatedValue({ ...opts.values, S: S.min, Tb: Tb.min, mu: mu.max }, opts.target);
  const maxL = accumulatedValue({ ...opts.values, S: S.max, Tb: Tb.max, mu: mu.min }, opts.target);
  const minE = Cop.min + minL + (1 - q.max * (1 - alpha.min)) * B.min;
  const maxE = Cop.max + maxL + (1 - q.min * (1 - alpha.max)) * B.max;
  const bell = (p: number) => Math.sqrt(p * (1 - p));
  const minSD = (1 - alpha.max) * B.min * Math.min(bell(q.min), bell(q.max));
  const maxSD = (1 - alpha.min) * B.max * bell(Math.max(q.min, Math.min(q.max, 0.5)));
  const minRight = range('R').min + range('ell').min + k.min * minSD;
  const maxRight = range('R').max + range('ell').max + k.max * maxSD;
  const minLeft = minA * (minA < 0 ? maxE : minE);
  const maxLeft = maxA * (maxA < 0 ? minE : maxE);
  const tolerance = comparisonTolerance(Math.max(Math.abs(minLeft), Math.abs(maxLeft), maxRight));

  if (minLeft - maxRight > tolerance) {
    return { emptyReason: 'pay-first-throughout-window', message: 'Pay-first throughout the selected window.' };
  }
  if (maxLeft - minRight < -tolerance) {
    return { emptyReason: 'no-pay-first-region', message: 'Direct restoration throughout the selected window.' };
  }
  return { emptyReason: 'no-equality-in-window', message: 'No equality inside the selected window.' };
}

function refineSegmentSamples(
  segment: Segment,
  label: string,
  opts: BuildOptions,
  rootsAt: (t: number) => RootSet,
  tolerance: number,
  maxExtra = 6000,
): SamplePoint[] {
  const input = segment.points;
  const output: SamplePoint[] = [];
  let extra = 0;
  const refine = (a: SamplePoint, b: SamplePoint, depth: number) => {
    output.push(a);
    if (extra >= maxExtra || depth >= 14) return;
    const midT = (a.t + b.t) / 2;
    if (midT === a.t || midT === b.t) return;
    const set = rootsAt(midT);
    const value = valueForBranch(set, label);
    if (value === null || !isWithinDomain(opts.solved, value)) return;
    if (!inWindow(value, windowOf(opts, opts.solved))) return;
    const linear = (a.value! + b.value!) / 2;
    if (Math.abs(value - linear) > tolerance) {
      extra += 1;
      const mid: SamplePoint = { t: midT, value, withinDomain: true };
      refine(a, mid, depth + 1);
      refine(mid, b, depth + 1);
    }
  };
  for (let i = 0; i < input.length - 1; i += 1) refine(input[i], input[i + 1], 0);
  output.push(input[input.length - 1]);
  return output;
}

function buildCurve(opts: BuildOptions): {
  status: CurveStatus;
  emptyReason: EmptyReason;
  branches: CurveBranch[];
  tangentPoints: CurvePoint[];
  sampleCount: number;
  eventCount: number;
  message: string;
} {
  const freeWin = windowOf(opts, opts.free);
  const solvedWin = windowOf(opts, opts.solved);
  const probeValues = withFree(opts.values, opts.free, (freeWin.min + freeWin.max) / 2);
  const probe = solveRoots(probeValues, opts.model, opts.target, opts.solved);

  if (probe.independent) {
    // Verify the independence is global, not just at the midpoint.
    const testTs = [freeWin.min, freeWin.min + 0.25 * (freeWin.max - freeWin.min), (freeWin.min + freeWin.max) / 2,
      freeWin.min + 0.75 * (freeWin.max - freeWin.min), freeWin.max];
    const global = testTs.every((t) => solveRoots(withFree(opts.values, opts.free, t), opts.model, opts.target, opts.solved).independent);
    if (global) {
      const independent = buildIndependent(opts, solvedWin);
      const classification = independent.status === 'empty'
        ? classifyEmptyWindow(opts)
        : {
          emptyReason: null,
          message: independent.status === 'full-area'
            ? 'F = 0 throughout the selected window; no synthetic curve is drawn.'
            : 'Equality is independent of the solved axis; full-range equality lines are shown.',
        };
      return { ...independent, ...classification, eventCount: 0 };
    }
  }

  const grid = buildTimeGrid(opts, probe);
  const ts = grid.eventValues;
  const rootsAt = (t: number) => solveRoots(withFree(opts.values, opts.free, t), opts.model, opts.target, opts.solved, grid.pdEndpoints.has(t));
  const labels = branchLabelsFor(opts.solved, opts.model, probe);
  const samplesByLabel = new Map<string, SamplePoint[]>();
  const setByT = new Map<number, RootSet>();
  for (const label of labels) samplesByLabel.set(label, []);
  const lineBranches: CurveBranch[] = [];
  let previousLine: number | undefined;
  let previousTangent: { t: number; q: number } | null = null;

  for (const t of ts) {
    const set = rootsAt(t);
    const tangent = set.roots.find(({ branch }) => branch === 'tangent');
    // Keep a single point for a tangency sampled more than once at roundoff
    // distance, including one that lands on the boundary of the window.
    if (tangent && previousTangent &&
        Math.abs(t - previousTangent.t) <= 4 * comparisonTolerance(Math.abs(t)) &&
        Math.abs(tangent.value - previousTangent.q) <= comparisonTolerance(tangent.value)) continue;
    previousTangent = tangent ? { t, q: tangent.value } : null;
    setByT.set(t, set);
    let branchRoots = set;
    if (set.independent && set.all) {
      // The two viewport edges may locate the same full line a few ulps apart.
      if (previousLine !== undefined &&
          t - previousLine <= comparisonTolerance(Math.max(Math.abs(previousLine), Math.abs(t)))) continue;
      previousLine = t;
      lineBranches.push({
        id: 'L' + (lineBranches.length + 1),
        kind: 'line',
        points: [makePoint(opts, t, solvedWin.min), makePoint(opts, t, solvedWin.max)],
        branchLabel: 'all',
        startReason: 'solved-axis-independent',
        endReason: 'solved-axis-independent',
      });

      // For a fixed solved value, F is affine in the free coordinate (or in L
      // when the free axis is mu). At an isolated all-equality event, a root
      // at a distinct free value gives the branch limit on both sides.
      const farEdge = t - freeWin.min < freeWin.max - t ? freeWin.max : freeWin.min;
      branchRoots = rootsAt(farEdge);
    }
    for (const label of labels) {
      const value = valueForBranch(branchRoots, label);
      const withinDomain = branchRoots.roots.find((root) => root.branch === label)?.withinDomain ??
        branchRoots.roots.find((root) => root.branch === 'tangent')?.withinDomain ?? false;
      samplesByLabel.get(label)!.push({ t, value, withinDomain });
    }
  }

  const branches: CurveBranch[] = [...lineBranches];
  const tangentPoints: CurvePoint[] = [];
  const accuracy = opts.solved === 'q' && opts.model === 'averse' ? 1e-8 : 1e-7;
  const refinementTolerance = accuracy * (solvedWin.max - solvedWin.min);
  for (const label of labels) {
    const segments = samplesToSegments(samplesByLabel.get(label)!, solvedWin);
    for (const segment of segments) {
      const refined = refineSegmentSamples(segment, label, opts, rootsAt, refinementTolerance);
      const rawPoints = refined.map((sample) => makePoint(opts, sample.t, sample.value!));
      const points: CurvePoint[] = [];
      for (const point of rawPoints) {
        if (points.length === 0 || point.x !== points[points.length - 1].x || point.y !== points[points.length - 1].y) {
          points.push(point);
        }
      }
      if (points.length === 0) continue;
      const id = `B${branches.length + 1}`;
      branches.push({
        id,
        kind: points.length === 1 ? 'point' : 'curve',
        points,
        branchLabel: label,
        startReason: segment.startReason,
        endReason: segment.endReason,
      });
    }
  }

  // Record tangent points (de-duplicated) as data evidence.
  for (const [t, set] of setByT) {
    if (set.discriminant === 0 && set.roots.some((root) => root.branch === 'tangent')) {
      const root = set.roots.find((r) => r.branch === 'tangent')!;
      if (inWindow(t, freeWin) && inWindow(root.value, solvedWin)) tangentPoints.push(makePoint(opts, t, root.value));
    }
  }

  // A tangent-only window can create two one-point branches with identical coordinates.
  // Keep the geometric point once, while full tangent branches remain distinct paths.
  const dedupedBranches: CurveBranch[] = [];
  for (const branch of branches) {
    if (branch.kind === 'point') {
      const duplicate = dedupedBranches.some((existing) =>
        existing.kind === 'point' &&
        existing.points.length === 1 &&
        Math.abs(existing.points[0].x - branch.points[0].x) <= 1e-12 * Math.max(1, Math.abs(branch.points[0].x)) &&
        Math.abs(existing.points[0].y - branch.points[0].y) <= 1e-12 * Math.max(1, Math.abs(branch.points[0].y)),
      );
      if (duplicate) continue;
    }
    dedupedBranches.push(branch);
  }
  branches.length = 0;
  branches.push(...dedupedBranches);

  const hasCurves = branches.length > 0;
  const status: CurveStatus = !hasCurves ? 'empty' : lineBranches.length === branches.length ? 'full-line' : 'ok';
  const classification = hasCurves
    ? { emptyReason: null, message: branches.length + (branches.length === 1 ? ' branch' : ' branches') + ' inside the window.' }
    : classifyEmptyWindow(opts);
  let message = classification.message;

  if (tangentPoints.length > 0) message += ` ${tangentPoints.length} tangency point${tangentPoints.length === 1 ? '' : 's'} detected.`;

  return {
    status,
    emptyReason: classification.emptyReason,
    branches,
    tangentPoints,
    sampleCount: ts.length,
    eventCount: grid.eventValues.length - grid.baseSamples.length,
    message,
  };
}

export function solveCurve(
  scenario: ScenarioSnapshot,
  model: ModelKind,
  target: number,
): CurveResult {
  const base: CurveResult = {
    scenarioId: scenario.id,
    model,
    target,
    xParam: scenario.xParam,
    yParam: scenario.yParam,
    xWindow: { ...scenario.xWindow },
    yWindow: { ...scenario.yWindow },
    status: 'invalid',
    emptyReason: null,
    branches: [],
    pointCount: 0,
    sampleCount: 0,
    eventCount: 0,
    solvedParam: null,
    freeParam: null,
    message: '',
    tangentPoints: [],
  };
  if (scenario.xParam === scenario.yParam) {
    return { ...base, message: 'X and Y parameters must differ.' };
  }
  if (!(target >= 0 && target < 1)) {
    return { ...base, message: 'Target age must satisfy 0 <= tau < 1.' };
  }
  if (!(scenario.xWindow.min < scenario.xWindow.max) || !(scenario.yWindow.min < scenario.yWindow.max)) {
    return { ...base, message: 'Axis windows must have min < max.' };
  }
  const { free, solved } = chooseSolveOrientation(scenario.xParam, scenario.yParam);
  const opts: BuildOptions = {
    values: scenario.constants,
    model,
    target,
    xParam: scenario.xParam,
    yParam: scenario.yParam,
    xWindow: scenario.xWindow,
    yWindow: scenario.yWindow,
    free,
    solved,
  };
  try {
    const built = buildCurve(opts);
    return {
      ...base,
      status: built.status,
      emptyReason: built.emptyReason,
      branches: built.branches,
      pointCount: built.branches.reduce((sum, branch) => sum + branch.points.length, 0),
      sampleCount: built.sampleCount,
      eventCount: built.eventCount,
      solvedParam: solved,
      freeParam: free,
      message: built.message,
      tangentPoints: built.tangentPoints,
    };
  } catch (error) {
    return {
      ...base,
      status: 'invalid',
      message: error instanceof Error ? error.message : 'Curve computation failed.',
    };
  }
}

export function solveScenario(scenario: ScenarioSnapshot): ScenarioSolution {
  const started = performance.now();
  const curves: CurveResult[] = [];
  const targets = [...scenario.targets].sort((a, b) => a - b);
  for (const model of scenario.models) {
    for (const target of targets) {
      curves.push(solveCurve(scenario, model, target));
    }
  }
  return {
    scenarioId: scenario.id,
    scenarioKey: JSON.stringify(scenario),
    curves,
    elapsedMs: performance.now() - started,
  };
}
