import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, createWriteStream, readFileSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { join, resolve } from 'node:path';
import {
  decideCore,
  evaluateCore,
  evaluateIndependent,
  thresholdAge,
  validateValue,
} from '../src/model/model';
import { checkCurvePointsIndependent, independentResidual } from '../src/model/independentCheck';
// @ts-expect-error shared Node ESM helper
import { readSourceStatus } from './source-status.mjs';
import { DEFAULT_VALUES, PARAM_ORDER, PARAM_SPECS, type ModelKind, type ParamId } from '../src/model/params';
import { solveCurve, type CurveResult } from '../src/model/solver';
import { makeDefaultScenario } from '../src/model/scenario';
import { runCoverageCases, allUnorderedPairs } from './lib/coverage';
import { scenario, values, yAtX, distanceToCurve } from '../tests/helpers';

const ROOT = resolve(process.cwd());
const OUT = join(ROOT, 'audit', 'generated', 'verification');
const PDF = process.env.PDF_PATH || 'C:\\Users\\arda.hacifevzioglu\\OneDrive - University of Luxembourg\\Desktop\\EDU\\PAPERS\\Pay-or-Restore\\When_to_pay___working_version\\main.pdf';
mkdirSync(OUT, { recursive: true });

function writeJson(name: string, value: unknown) {
  writeFileSync(join(OUT, name), JSON.stringify(value, null, 2));
}

function sha256(path: string): string | null {
  if (!existsSync(path)) return null;
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

interface AcceptanceRow {
  id: string;
  description: string;
  expected: string;
  actual: string;
  absoluteError: number | null;
  tolerance: number | null;
  pass: boolean;
}

const acceptance: AcceptanceRow[] = [];
function row(id: string, description: string, expected: unknown, actual: unknown, abserr: number | null, tol: number | null, pass: boolean) {
  acceptance.push({
    id,
    description,
    expected: String(expected),
    actual: String(actual),
    absoluteError: abserr,
    tolerance: tol,
    pass,
  });
}

// 1. Default RN q-p_d curve
{
  const curve = solveCurve(scenario(), 'neutral', 0.12);
  const y = yAtX(curve, 0.8);
  const points = curve.branches.flatMap((branch) => branch.points);
  const endpoint = points[points.length - 1];
  const err = y === null ? Number.POSITIVE_INFINITY : Math.abs(y - 0.8);
  row('default-point', 'Default RN q-pd curve at q=0.8 has p_d=0.8', 0.8, y ?? 'null', err, 1e-9, err <= 1e-9);
  row('default-endpoint', 'Default RN endpoint q=41/45, p_d=1', 'q=0.911111..., p_d=1', `q=${endpoint?.x}, p_d=${endpoint?.y}`, Math.abs((endpoint?.x ?? 0) - 41 / 45), 1e-9, Math.abs((endpoint?.x ?? 0) - 41 / 45) <= 1e-9 && Math.abs((endpoint?.y ?? 0) - 1) <= 1e-9);
  row('default-above', 'At q=.8, p_d=.81 selects pay-first', 'pay-first', decideCore(values({ pd: 0.81 }), 'neutral', 0.12), null, null, decideCore(values({ pd: 0.81 }), 'neutral', 0.12) === 'pay-first');
  row('default-below', 'At q=.8, p_d=.79 selects direct restoration', 'direct-restoration', decideCore(values({ pd: 0.79 }), 'neutral', 0.12), null, null, decideCore(values({ pd: 0.79 }), 'neutral', 0.12) === 'direct-restoration');
}

// 2. Figure 1 thresholds
{
  for (const [mu, expected] of [[1, Math.sqrt(0.24)], [2, Math.cbrt(0.36)]] as const) {
    const threshold = thresholdAge(values({ mu }), 'neutral');
    const err = threshold.T === null ? Number.POSITIVE_INFINITY : Math.abs(threshold.T - expected);
    row(`fig1-mu${mu}`, `Figure 1 threshold for mu=${mu}`, expected, threshold.T ?? 'null', err, 1e-12, err <= 1e-12);
  }
}

// 3-4. Risk-averse reference
{
  const v = values({ lambda: 1 });
  const ref = evaluateIndependent(v, 'averse', 44 / 75);
  const T = thresholdAge(v, 'averse').T;
  row('ra-T', 'RA default threshold T_averse=44/75', 44 / 75, T ?? 'null', T === null ? Infinity : Math.abs(T - 44 / 75), 1e-12, T !== null && Math.abs(T - 44 / 75) <= 1e-12);
  row('ra-sigmaR', 'RA reference SD(C_rest)=0.36', 0.36, ref.sdRest, Math.abs(ref.sdRest - 0.36), 1e-12, Math.abs(ref.sdRest - 0.36) <= 1e-12);
  row('ra-E', 'RA reference E[C_rest]=29/30', 29 / 30, ref.expectedRest, Math.abs(ref.expectedRest - 29 / 30), 1e-12, Math.abs(ref.expectedRest - 29 / 30) <= 1e-12);
  row('ra-sides', 'Risk-averse Eq. (13) left and right = 28/75', 28 / 75, `${ref.diff} / ${ref.riskPremium}`, Math.max(Math.abs(ref.diff - 28 / 75), Math.abs(ref.riskPremium - 28 / 75)), 1e-12, Math.max(Math.abs(ref.diff - 28 / 75), Math.abs(ref.riskPremium - 28 / 75)) <= 1e-12);
  const changed = values({ lambda: 1, R: 0.07 });
  const core = evaluateCore(changed, 'averse', 0.12);
  row('ra-R007', 'RA with R=.07 has equality at q=p_d=.8, tau=.12', 0, core.F, Math.abs(core.F), 1e-12, Math.abs(core.F) <= 1e-12);
}

// 5. Two roots and tangent
{
  const v = values({ alpha: 0, Cop: 0.5, ell: 0, lambda: 2, pd: 1, R: 0.5 });
  const s = scenario(v, 'R', 'q', [0.2], ['averse'], { x: { min: 0.01, max: 2 }, y: { min: 0, max: 1 } });
  const curve = solveCurve(s, 'averse', 0.2);
  const roots: number[] = [];
  for (const branch of curve.branches) {
    for (let i = 0; i < branch.points.length - 1; i += 1) {
      const a = branch.points[i];
      const b = branch.points[i + 1];
      if ((a.x - 0.5) * (b.x - 0.5) <= 0 && a.x !== b.x) {
        const t = (0.5 - a.x) / (b.x - a.x);
        roots.push(a.y + t * (b.y - a.y));
      }
    }
  }
  roots.sort((a, b) => a - b);
  row('ra-two-roots', 'RA q roots at R=.5 are 0.8 and 0.9', '0.8, 0.9', roots.slice(0, 2), Math.max(Math.abs((roots[0] ?? 0) - 0.8), Math.abs((roots[1] ?? 0) - 0.9)), 1e-6, roots.length >= 2 && Math.abs(roots[0] - 0.8) <= 1e-6 && Math.abs(roots[1] - 0.9) <= 1e-6);
  const rt = 1.2 - 1 / Math.SQRT2;
  const qt = (1 + 1 / Math.SQRT2) / 2;
  const tangentError = curve.tangentPoints.length === 0 ? Infinity : Math.hypot(curve.tangentPoints[0].x - rt, curve.tangentPoints[0].y - qt);
  row('ra-tangent', 'RA tangent point R=1.2-1/sqrt2, q=(1+1/sqrt2)/2', `R=${rt}, q=${qt}`, curve.tangentPoints[0] ?? 'none', tangentError, 1e-9, tangentError <= 1e-9);
  row('ra-branches', 'RA tangent scenario has two separate curve branches', 2, curve.branches.filter((branch) => branch.kind === 'curve').length, null, null, curve.branches.filter((branch) => branch.kind === 'curve').length === 2);
}

// 6. Positive coefficient boundary
{
  const at = evaluateCore(values({ lambda: 2, pd: 0.5 }), 'averse', 0.12);
  const below = evaluateCore(values({ lambda: 2, pd: 0.49 }), 'averse', 0.12);
  row('positive-a', 'RA coefficient a=0 at lambda=2, p_d=.5', 0, at.a, Math.abs(at.a), 1e-14, Math.abs(at.a) <= 1e-14);
  row('positive-below', 'Below coefficient boundary a<0', '< 0', below.a, null, null, below.a < 0);
  row('positive-status', 'At boundary threshold selects direct at every age', 'direct-all-ages', thresholdAge(values({ lambda: 2, pd: 0.5 }), 'averse').status, null, null, thresholdAge(values({ lambda: 2, pd: 0.5 }), 'averse').status === 'direct-all-ages');
}

// 7-8. tau=0 and upper bound
{
  const tau0 = values({ q: 0.5, pd: 8 / 13 });
  row('tau0-equality', 'Default constants, q=.5, p_d=8/13, tau=0 is F=0', 0, evaluateCore(tau0, 'neutral', 0).F, Math.abs(evaluateCore(tau0, 'neutral', 0).F), 1e-13, Math.abs(evaluateCore(tau0, 'neutral', 0).F) <= 1e-13);
  const upper = thresholdAge(values({ q: 0.8, pd: 20 / 69 }), 'neutral');
  row('upper-T', 'Loop upper bound T_neutral=1', 1, upper.T, Math.abs((upper.T ?? 0) - 1), 1e-12, upper.T !== null && Math.abs(upper.T - 1) <= 1e-12);
  row('upper-status', 'T=1 has no admissible age', 'no-valid-age', upper.status, null, null, upper.status === 'no-valid-age');
}

// 9. RA implies RN
{
  let sampled = 0;
  let violations = 0;
  for (let i = 0; i <= 20; i += 1) {
    for (let j = 0; j <= 20; j += 1) {
      for (const tau of [0.01, 0.12, 0.5, 0.9999]) {
        sampled += 1;
        const v = values({ q: i / 20, pd: j / 20, lambda: 1 });
        const ra = evaluateCore(v, 'averse', tau).F;
        const rn = evaluateCore(v, 'neutral', tau).F;
        if (ra > 1e-12 && !(rn > 0)) violations += 1;
      }
    }
  }
  row('ra-implies-rn', 'RA pay-first implies RN pay-first on a deterministic 21x21x4 grid', 0, violations, violations, 0, violations === 0);
  const small = evaluateCore(values({ lambda: 1e-9 }), 'averse', 0.12).F;
  const neutral = evaluateCore(values(), 'neutral', 0.12).F;
  row('lambda-limit', 'lambda->0+ approaches RN', neutral, small, Math.abs(small - neutral), 1e-8, Math.abs(small - neutral) <= 1e-8);
}

// Independent distribution cross-check with deterministic pseudo-random seed.
function lcg(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}
{
  const random = lcg(20261209);
  let maxCostError = 0;
  let maxSdError = 0;
  let decisionMismatches = 0;
  const samples: any[] = [];
  for (let i = 0; i < 240; i += 1) {
    const q = random();
    const pd = random();
    const alpha = random();
    const B = random() * 3;
    const R = 0.001 + random() * 2;
    const ell = random() * 2;
    const Cop = random() * 2;
    const lambda = 0.001 + random() * 5;
    const tau = i % 5 === 0 ? 0 : random() * 0.9999;
    const model: ModelKind = i % 2 === 0 ? 'neutral' : 'averse';
    const v = values({ q, pd, alpha, B, R, ell, Cop, lambda, S: 0.001 + random() * 5, Tb: 0.001 + random() * 5, mu: random() * 5 });
    const ref = evaluateIndependent(v, model, tau);
    const core = evaluateCore(v, model, tau);
    maxCostError = Math.max(maxCostError, Math.abs(ref.expectedRest - core.E), Math.abs(ref.sdRest - core.sigmaR), Math.abs(ref.sdPay - core.sigmaP));
    maxSdError = Math.max(maxSdError, Math.abs(ref.sdPay - core.sigmaP));
    const dec = (diff: number) => diff > 1e-12 ? 'pay-first' : diff < -1e-12 ? 'direct-restoration' : 'equality';
    if (dec(ref.diff - ref.riskPremium) !== dec(core.F)) decisionMismatches += 1;
    if (samples.length < 20) samples.push({ q, pd, alpha, B, R, ell, Cop, lambda, tau, model, maxCostError });
  }
  writeJson('independent-crosscheck.json', {
    seed: 20261209,
    samples: 240,
    toleranceAbs: 1e-9,
    maxCostError,
    maxSdError,
    decisionMismatches,
    firstSamples: samples,
    pass: maxCostError <= 1e-9 && decisionMismatches === 0,
  });
  row('independent-cost', 'Independent Eq. (6)-(11) reconstruction max cost error <= 1e-9', '<= 1e-9', maxCostError, maxCostError, 1e-9, maxCostError <= 1e-9);
  row('independent-decisions', 'Independent distribution decisions match analytic F on 240 seeded samples', 0, decisionMismatches, decisionMismatches, 0, decisionMismatches === 0);
}

// Regression evidence for the corrected p_d endpoint and related states.
const endpointExpected = [
  { target: 0.12, neutral: 0.9111111111, averse: 0.6773698317 },
  { target: 0.13, neutral: 0.9222222222, averse: 0.6912290036 },
  { target: 0.14, neutral: 0.9333333333, averse: 0.7054025327 },
];
const endpointRows: any[] = [];
for (const row of endpointExpected) {
  for (const model of ['neutral', 'averse'] as const) {
    const expectedQ = model === 'neutral' ? row.neutral : row.averse;
    const s = scenario(values(), 'q', 'pd', [row.target], [model], {
      x: { min: 0, max: 1 }, y: { min: 0, max: 1 },
    });
    const curve = solveCurve(s, model, row.target);
    const points = curve.branches.flatMap((branch) => branch.points);
    const endpoint = points[points.length - 1];
    const check = checkCurvePointsIndependent(values(), model, row.target, 'q', 'pd', curve.branches);
    const reversed = scenario(values(), 'pd', 'q', [row.target], [model], {
      x: { min: 0, max: 1 }, y: { min: 0, max: 1 },
    });
    const reversedCurve = solveCurve(reversed, model, row.target);
    const reversedPoints = reversedCurve.branches.flatMap((branch) => branch.points);
    const reversedEndpoint = reversedPoints[reversedPoints.length - 1];
    endpointRows.push({
      target: row.target,
      model,
      expectedQ,
      actualQ: endpoint?.x ?? null,
      actualPd: endpoint?.y ?? null,
      absoluteQError: endpoint ? Math.abs(endpoint.x - expectedQ) : null,
      maxAbsResidual: check.maxAbsResidual,
      points: check.pointCount,
      branches: check.branchCount,
      reversedActualPd: reversedEndpoint?.x ?? null,
      reversedActualQ: reversedEndpoint?.y ?? null,
      pass: Boolean(endpoint && Math.abs(endpoint.y - 1) <= 1e-12 && Math.abs(endpoint.x - expectedQ) <= 1e-7 && check.failed === 0),
    });
  }
}
const falsePoint = { q: 0.725, pd: 0.95150269354 };
const falseResidual = independentResidual({ ...values(), ...falsePoint }, 'averse', 0.12);
const defaultAverse = solveCurve(scenario(values(), 'q', 'pd', [0.12], ['averse'], {
  x: { min: 0, max: 1 }, y: { min: 0, max: 1 },
}), 'averse', 0.12);
const defaultAversePoints = defaultAverse.branches.flatMap((branch) => branch.points);
const defaultAverseEndpoint = defaultAversePoints[defaultAversePoints.length - 1];

const lineValues = values({ pd: 1, q: 0.8, lambda: 2, Cop: 0.375, R: 0.5, ell: 0, S: 1, Tb: 1, mu: 0, B: 0.5 });
const lineCurve = solveCurve(scenario(lineValues, 'alpha', 'B', [0.125], ['averse'], {
  x: { min: 0, max: 1 }, y: { min: 0.5, max: 2 },
}), 'averse', 0.125);
const lineReversed = solveCurve(scenario(lineValues, 'B', 'alpha', [0.125], ['averse'], {
  x: { min: 0.5, max: 2 }, y: { min: 0, max: 1 },
}), 'averse', 0.125);

const falseAreaValues = values({ B: 0, Cop: 0, ell: 0, R: 5e-10 });
const falseArea = solveCurve(scenario(falseAreaValues, 'S', 'Tb', [0], ['neutral'], {
  x: { min: 0.1, max: 2 }, y: { min: 0.1, max: 2 },
}), 'neutral', 0);
const trueAreaValues = values({ B: 0, Cop: 0.5, ell: 0, R: 0.5, pd: 1 });
const trueArea = solveCurve(scenario(trueAreaValues, 'S', 'Tb', [0], ['neutral'], {
  x: { min: 0.1, max: 2 }, y: { min: 0.1, max: 2 },
}), 'neutral', 0);
const boundaryValues = values({ lambda: 2, pd: 0.5 });
const boundaryCurve = solveCurve(scenario(boundaryValues, 'q', 'R', [0.12], ['averse'], {
  x: { min: 0, max: 1 }, y: { min: 0.001, max: 2 },
}), 'averse', 0.12);

writeJson('fix-regression.json', {
  generatedAt: new Date().toISOString(),
  beforeFixReproduction: {
    observedAt: '2026-12-09T20:10:52.327Z',
    pointCount: 2773,
    lastPoint: { x: 0.725, y: 0.9515026935417549 },
    falsePoint: { q: 0.725, pd: 0.95150269354 },
    eq19ThresholdAtFalsePoint: 0.2644235976210916,
    falsePointResidual: -0.12190729256867255,
    note: 'Before the fix, the squared p_d formula accepted a candidate for c>1 and extended the curve past p_d=1.',
  },
  falsePoint: {
    point: falsePoint,
    beforeFixObservedEndpoint: { x: 0.725, y: 0.9515026935417549 },
    afterFixNearestDistance: distanceToCurve(defaultAverse, falsePoint.q, falsePoint.pd),
    independentResidual: falseResidual.residual,
    independentTolerance: falseResidual.tolerance,
    independentDecision: falseResidual.decision,
    eq19ThresholdAtPoint: thresholdAge({ ...values(), ...falsePoint }, 'averse').T,
  },
  sixCurves: endpointRows,
  verticalLine: {
    expectedAlpha: 1 / 6,
    measured: lineCurve.status === 'full-line' ? lineCurve.branches[0]?.points : [],
    reversedMeasured: lineReversed.status === 'full-line' ? lineReversed.branches[0]?.points : [],
    status: lineCurve.status,
    reversedStatus: lineReversed.status,
  },
  fullAreaFalse: { status: falseArea.status, branches: falseArea.branches.length, F: evaluateCore(falseAreaValues, 'neutral', 0).F },
  fullAreaTrue: { status: trueArea.status, branches: trueArea.branches.length, F: evaluateCore(trueAreaValues, 'neutral', 0).F },
  thresholdBoundary: {
    pd: 0.5,
    lambda: 2,
    thresholdStatus: thresholdAge(boundaryValues, 'averse').status,
    coreA: evaluateCore(boundaryValues, 'averse', 0.12).a,
    curveStatus: boundaryCurve.status,
    branches: boundaryCurve.branches.length,
  },
  pass: endpointRows.every((row) => row.pass) &&
    Math.abs(falseResidual.residual) > 0.1 &&
    lineCurve.status === 'full-line' && lineReversed.status === 'full-line' &&
    falseArea.status === 'empty' && trueArea.status === 'full-area' &&
    boundaryCurve.status === 'empty' && boundaryCurve.branches.length === 0,
});

// Each raw row records the independent Eq. (6)/(8) check for one drawn vertex.
const pointStream = createGzip();
const finishedPoints = pipeline(pointStream, createWriteStream(join(OUT, 'independent-points.jsonl.gz')));
async function writePointLayer(
  layerId: string, curve: CurveResult, checked: ReturnType<typeof checkCurvePointsIndependent>,
) {
  const { scenarioId, xParam, yParam, model, target } = curve;
  const branchInfo = new Map(curve.branches.map(({ id, kind, branchLabel, startReason, endReason }) =>
    [id, { kind, branchLabel, startReason, endReason }]));
  const lines = checked.points.map((point) => JSON.stringify({
    layerId, scenarioId, xParam, yParam, model, target, ...point, ...branchInfo.get(point.branchId),
  }));
  if (lines.length > 0 && !pointStream.write(lines.join('\n') + '\n')) await once(pointStream, 'drain');
}

// Coverage matrix
const coverage = runCoverageCases();
const coverageRows = [];
for (const [index, c] of coverage.entries()) {
  const checked = checkCurvePointsIndependent(
    c.values,
    c.model,
    0.12,
    c.x,
    c.y,
    c.curve.branches,
  );
  const layerId = 'coverage-' + (index + 1);
  await writePointLayer(layerId, c.curve, checked);
  coverageRows.push({
    index: index + 1,
    layerId,
    target: c.curve.target,
    constants: c.values,
    unorderedPair: [c.x, c.y].sort().join('|'),
    xParam: c.x,
    yParam: c.y,
    model: c.model,
    status: c.curve.status,
    emptyReason: c.curve.emptyReason,
    solvedParam: c.curve.solvedParam,
    freeParam: c.curve.freeParam,
    knownPoint: { x: c.x0, y: c.y0 },
    Rstar: c.Rstar,
    xWindow: c.xWindow,
    yWindow: c.yWindow,
    branches: c.curve.branches.length,
    points: checked.pointCount,
    tangencies: c.curve.tangentPoints.length,
    nearestDistance: c.nearestDistance,
    maxAbsResidual: checked.maxAbsResidual,
    maxTolerance: checked.maxTolerance,
    failedPoints: checked.failed,
    pass: c.ok && checked.failed === 0,
  });
}
const coveragePointStats = coverageRows.reduce((acc, row) => {
  acc.totalPoints += row.points;
  acc.failedPoints += row.failedPoints;
  acc.maxAbsResidual = Math.max(acc.maxAbsResidual, row.maxAbsResidual);
  acc.maxTolerance = Math.max(acc.maxTolerance, row.maxTolerance);
  return acc;
}, { totalPoints: 0, failedPoints: 0, maxAbsResidual: 0, maxTolerance: 0 });
writeJson('coverage-matrix.json', {
  generatedAt: new Date().toISOString(),
  unorderedPairs: allUnorderedPairs().length,
  orderings: coverage.length / 2,
  models: 2,
  cases: coverage.length,
  passed: coverageRows.filter((r) => r.pass).length,
  failed: coverageRows.filter((r) => !r.pass).length,
  lambdaCases: coverageRows.filter((r) => r.xParam === 'lambda' || r.yParam === 'lambda').length,
  totalPoints: coveragePointStats.totalPoints,
  failedPoints: coveragePointStats.failedPoints,
  maxAbsResidual: coveragePointStats.maxAbsResidual,
  maxTolerance: coveragePointStats.maxTolerance,
  rows: coverageRows,
});
const header = ['index', 'unorderedPair', 'xParam', 'yParam', 'model', 'status', 'emptyReason', 'solvedParam', 'freeParam', 'knownX', 'knownY', 'Rstar', 'xMin', 'xMax', 'yMin', 'yMax', 'branches', 'points', 'tangencies', 'nearestDistance', 'maxAbsResidual', 'maxTolerance', 'failedPoints', 'pass'];
const csv = [header.join(',')];
for (const r of coverageRows) {
  csv.push([
    r.index, r.unorderedPair, r.xParam, r.yParam, r.model, r.status, r.emptyReason ?? '', r.solvedParam ?? '', r.freeParam ?? '',
    r.knownPoint.x, r.knownPoint.y, r.Rstar, r.xWindow.min, r.xWindow.max, r.yWindow.min, r.yWindow.max,
    r.branches, r.points, r.tangencies, r.nearestDistance, r.maxAbsResidual, r.maxTolerance, r.failedPoints, r.pass,
  ].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','));
}
writeFileSync(join(OUT, 'coverage-matrix.csv'), csv.join('\n'));

// The 15 scenario snapshots recorded in the previous evidence archive are
// reproduced independently, including every drawn point and all model/target splits.
const registeredFixturePath = join(ROOT, 'tests', 'fixtures', 'registered-scenarios.json');
const registeredFixtures = existsSync(registeredFixturePath)
  ? JSON.parse(readFileSync(registeredFixturePath, 'utf8'))
  : [];
const registeredRows = [] as any[];
for (const fixture of registeredFixtures) {
  const scenario = fixture.scenario;
  for (const model of scenario.models) {
    for (const target of scenario.targets) {
      const curve = solveCurve(scenario, model, target);
      const checked = checkCurvePointsIndependent(
        scenario.constants, model, target, scenario.xParam, scenario.yParam, curve.branches,
      );
      const layerId = 'registered-' + (registeredRows.length + 1);
      await writePointLayer(layerId, curve, checked);
      registeredRows.push({
        layerId,
        xParam: scenario.xParam,
        yParam: scenario.yParam,
        xWindow: scenario.xWindow,
        yWindow: scenario.yWindow,
        constants: scenario.constants,
        fixtureId: fixture.fixtureId,
        sourceFile: fixture.sourceFile,
        scenarioId: scenario.id,
        model,
        target,
        status: curve.status,
        branches: curve.branches.length,
        points: checked.pointCount,
        failedPoints: checked.failed,
        maxAbsResidual: checked.maxAbsResidual,
        maxTolerance: checked.maxTolerance,
        pass: curve.status !== 'invalid' && checked.failed === 0,
      });
    }
  }
}
writeJson('registered-scenarios.json', {
  fixtureFile: 'tests/fixtures/registered-scenarios.json',
  fixtures: registeredFixtures.length,
  cases: registeredRows.length,
  totalPoints: registeredRows.reduce((sum, row) => sum + row.points, 0),
  failedPoints: registeredRows.reduce((sum, row) => sum + row.failedPoints, 0),
  maxAbsResidual: registeredRows.reduce((max, row) => Math.max(max, row.maxAbsResidual), 0),
  passed: registeredRows.filter((row) => row.pass).length,
  failed: registeredRows.filter((row) => !row.pass).length,
  rows: registeredRows,
});

pointStream.end();
await finishedPoints;

// Domain checks
const domainChecks = [
  ['pd=0', validateValue('pd', 0) === null],
  ['pd=1', validateValue('pd', 1) === null],
  ['pd>1 rejected', validateValue('pd', 1.0000001) !== null],
  ['q=0', validateValue('q', 0) === null],
  ['q=1', validateValue('q', 1) === null],
  ['alpha=0', validateValue('alpha', 0) === null],
  ['alpha=1', validateValue('alpha', 1) === null],
  ['R=0 rejected', validateValue('R', 0) !== null],
  ['R=1e-12 accepted', validateValue('R', 1e-12) === null],
  ['ell=0 accepted', validateValue('ell', 0) === null],
  ['Cop=0 accepted', validateValue('Cop', 0) === null],
  ['B=0 accepted', validateValue('B', 0) === null],
  ['S=0 rejected', validateValue('S', 0) !== null],
  ['Tb=0 rejected', validateValue('Tb', 0) !== null],
  ['mu=0 accepted', validateValue('mu', 0) === null],
  ['mu<0 rejected', validateValue('mu', -1e-12) !== null],
  ['lambda=0 rejected', validateValue('lambda', 0) !== null],
  ['target domain half-open reference', (() => { try { evaluateCore(values(), 'neutral', 1); return false; } catch { return true; } })()],
].map(([name, pass]) => ({ name, pass }));
writeJson('domain-checks.json', { checks: domainChecks, passed: domainChecks.filter((c) => c.pass).length, failed: domainChecks.filter((c) => !c.pass).length });

// Source version: actual file read at audit time; reference hash is documented separately.
const sourceStatus = readSourceStatus(PDF);
const sourceHash = sourceStatus.actualSha256;
writeJson('source-version.json', {
  selectedPdf: sourceStatus.path,
  available: sourceStatus.status !== 'unavailable',
  status: sourceStatus.status,
  match: sourceStatus.match,
  checkedAt: sourceStatus.checkedAt,
  sha256: sourceHash,
  expectedSha256: sourceStatus.expectedSha256,
  title: sourceStatus.title,
  equations: sourceStatus.equations,
  page2Flowchart: 'Not used. The application implements Eq. (13)/Theorem 2 sum of standard deviations and Theorem 4, not the older alternative risk-averse relation on page 2.',
  verifiedVersionNote: sourceStatus.status === 'verified'
    ? 'The selected working-version PDF matches the documented reference SHA-256. Equations (16) and (19) match the supplied task formulas, including the λ/2 coefficient and the sum-of-standard-deviations decision rule in Eq. (13).'
    : sourceStatus.message,
  versionNote: sourceStatus.status === 'verified'
    ? 'Verified against the documented reference hash; no newer/different local PDF was silently approved.'
    : sourceStatus.status === 'different-version'
      ? 'Different PDF version detected; it is not approved automatically. Review title/equations and update source-reference.json only after comparison.'
      : 'Source PDF was unavailable at audit time; mathematical regressions were run independently of PDF availability.',
});
writeJson('source-status.json', sourceStatus);

writeJson('acceptance.json', {
  generatedAt: new Date().toISOString(),
  toleranceNotes: {
    referenceTarget: '1e-9 absolute cost difference for normal-scale independent references',
    equalityTolerance: '8 machine epsilons on the compared terms; no fixed monetary floor',
    rootResidual: '1e-8 relative for sampled analytical roots; exact branch endpoints from closed-form events',
    thresholdZero: '8 machine epsilons on the two outer-bracket terms; Theorem 4 coefficient boundary checked separately',
  },
  rows: acceptance,
  passed: acceptance.filter((r) => r.pass).length,
  failed: acceptance.filter((r) => !r.pass).length,
});

// Category statistics for review.
writeJson('verification-summary.json', {
  generatedAt: new Date().toISOString(),
  acceptance: { total: acceptance.length, passed: acceptance.filter((r) => r.pass).length, failed: acceptance.filter((r) => !r.pass).length },
  coverage: {
    cases: coverageRows.length,
    passed: coverageRows.filter((r) => r.pass).length,
    failed: coverageRows.filter((r) => !r.pass).length,
    unorderedPairs: allUnorderedPairs().length,
    points: coveragePointStats.totalPoints,
    failedPoints: coveragePointStats.failedPoints,
    maxAbsResidual: coveragePointStats.maxAbsResidual,
  },
  registeredScenarios: {
    fixtures: registeredFixtures.length,
    cases: registeredRows.length,
    passed: registeredRows.filter((r) => r.pass).length,
    failed: registeredRows.filter((r) => !r.pass).length,
    points: registeredRows.reduce((sum, row) => sum + row.points, 0),
    failedPoints: registeredRows.reduce((sum, row) => sum + row.failedPoints, 0),
    maxAbsResidual: registeredRows.reduce((max, row) => Math.max(max, row.maxAbsResidual), 0),
  },
  domain: { total: domainChecks.length, passed: domainChecks.filter((c) => c.pass).length, failed: domainChecks.filter((c) => !c.pass).length },
  source: { status: sourceStatus.status, match: sourceStatus.match, sha256: sourceHash, expectedSha256: sourceStatus.expectedSha256 },
});

console.log(`Acceptance: ${acceptance.filter((r) => r.pass).length}/${acceptance.length}`);
console.log(`Coverage: ${coverageRows.filter((r) => r.pass).length}/${coverageRows.length}; points ${coveragePointStats.totalPoints}, failed ${coveragePointStats.failedPoints}, max residual ${coveragePointStats.maxAbsResidual}`);
console.log(`Registered scenarios: ${registeredRows.filter((r) => r.pass).length}/${registeredRows.length}`);
console.log(`Domain: ${domainChecks.filter((c) => c.pass).length}/${domainChecks.length}`);
console.log(`Source: ${sourceStatus.status}`);
if (acceptance.some((r) => !r.pass) || coverageRows.some((r) => !r.pass) || registeredRows.some((r) => !r.pass) || domainChecks.some((c) => !c.pass)) {
  process.exitCode = 1;
}
if (sourceStatus.status === 'different-version') {
  console.error('Source PDF differs from the documented reference and was not approved.');
}
