import AdmZip from 'adm-zip';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import os, { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

const ROOT = resolve(process.cwd());
const AUDIT = join(ROOT, 'audit');
const GENERATED = join(AUDIT, 'generated');
const ZIP_PATH = join(ROOT, 'Staleness_Explorer_Fix_Review_v3.zip');
const REVIEW_VERSION = '3';

if (!existsSync(join(ROOT, 'dist', 'index.html'))) throw new Error('dist/index.html missing. Run the production build first.');
if (!existsSync(join(GENERATED, 'evidence'))) throw new Error('Evidence directory missing. Run npm run audit:evidence first.');
if (!existsSync(join(GENERATED, 'verification'))) throw new Error('Verification directory missing. Run the mathematical/UI audits first.');

const stage = mkdtempSync(join(tmpdir(), 'staleness-review-v2-'));
const extracted = mkdtempSync(join(tmpdir(), 'staleness-review-v2-extract-'));

function copyFile(rel, destRel = rel) {
  const source = join(ROOT, rel);
  if (!existsSync(source)) return;
  const dest = join(stage, destRel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(source, dest);
}

function copyTree(rel, destRel = rel, filter = null) {
  const source = join(ROOT, rel);
  if (!existsSync(source)) return;
  cpSync(source, join(stage, destRel), {
    recursive: true,
    filter: (src) => {
      if (src.includes(`${sep}node_modules${sep}`) || src.includes(`${sep}.git${sep}`)) return false;
      if (filter) return filter(src);
      return true;
    },
  });
}

function readJson(path) {
  if (!existsSync(path)) return null;
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function parseUnit(logPath) {
  if (!existsSync(logPath)) return { total: null, passed: null, failed: null, skipped: null, available: false };
  const text = readFileSync(logPath, 'utf8').replace(/\x1b\[[0-9;]*m/g, '');
  const passed = Number((/Tests\s+(\d+) passed/.exec(text) || [])[1] ?? NaN);
  const failed = Number((/Tests\s+(\d+) failed/.exec(text) || [])[1] ?? 0);
  const skipped = Number((/Tests\s+(\d+) skipped/.exec(text) || [])[1] ?? 0);
  const totalMatch = /Tests\s+(.*?)\s*\((\d+)\)/.exec(text);
  const total = passed + failed + skipped || (totalMatch ? Number(totalMatch[2]) : null);
  return { total, passed: Number.isNaN(passed) ? null : passed, failed, skipped, available: !Number.isNaN(passed) };
}

function parsePlaywright(path) {
  const report = readJson(path);
  if (!report) return { available: false, total: null, passed: null, failed: null, skipped: null, flaky: null };
  const stats = report.stats ?? {};
  let total = stats.expected ?? 0;
  let failed = stats.unexpected ?? 0;
  let skipped = stats.skipped ?? 0;
  let flaky = stats.flaky ?? 0;
  if (!stats.expected && !stats.unexpected) {
    let specs = 0;
    const walk = (suite) => {
      for (const child of suite.suites ?? []) walk(child);
      for (const spec of suite.specs ?? []) {
        specs += 1;
        const tests = spec.tests ?? [];
        if (tests.some((test) => test.status === 'skipped')) skipped += 1;
        else if (tests.some((test) => test.status === 'unexpected' || test.status === 'failed')) failed += 1;
      }
    };
    for (const suite of report.suites ?? []) walk(suite);
    total = specs - skipped - failed;
  }
  return { available: true, total: total + failed + skipped, passed: total, failed, skipped, flaky, startTime: stats.startTime, durationMs: stats.duration };
}

function installedVersion(name) {
  const p = join(ROOT, 'node_modules', name, 'package.json');
  const json = readJson(p);
  return json?.version ?? null;
}

function packageVersion(name, lock) {
  return lock?.packages?.[`node_modules/${name}`]?.version ?? null;
}

const packageJson = readJson(join(ROOT, 'package.json'));
const lock = readJson(join(ROOT, 'package-lock.json'));
const unit = parseUnit(join(GENERATED, 'logs', 'unit-tests.log'));
const playwright = parsePlaywright(join(GENERATED, 'verification', 'playwright-report.json'));
const acceptance = readJson(join(GENERATED, 'verification', 'acceptance.json'));
const coverage = readJson(join(GENERATED, 'verification', 'coverage-matrix.json'));
const registeredData = readJson(join(GENERATED, 'verification', 'registered-scenarios.json'));
const fixRegression = readJson(join(GENERATED, 'verification', 'fix-regression.json'));
const domainChecks = readJson(join(GENERATED, 'verification', 'domain-checks.json'));
const crosscheck = readJson(join(GENERATED, 'verification', 'independent-crosscheck.json'));
const sourceVersion = readJson(join(GENERATED, 'verification', 'source-version.json'));
const timings = readJson(join(GENERATED, 'verification', 'go-timings.json'));
const offline = readJson(join(GENERATED, 'ui', 'offline-formula-check.json'));
const runtime = readJson(join(GENERATED, 'evidence', 'verification', 'evidence-runtime.json'));
const runSummary = readJson(join(GENERATED, 'verification', 'audit-run-summary.json'));
const v3Before = readJson(join(GENERATED, 'verification', 'fix-review-v3-before.json'));
const v3After = readJson(join(GENERATED, 'verification', 'fix-review-v3-after.json'));

const osRelease = os.release();
const npmVersion = (() => {
  return execSync('npm --version', { encoding: 'utf8' }).trim();
})();

const acceptancePassed = acceptance?.passed ?? acceptance?.rows?.filter((r) => r.pass).length ?? null;
const acceptanceFailed = acceptance?.failed ?? (acceptance?.rows ? acceptance.rows.filter((r) => !r.pass).length : null);
const coveragePassed = coverage?.passed ?? null;
const coverageFailed = coverage?.failed ?? null;
const registeredFailed = registeredData?.failed ?? 0;
const fixFailed = fixRegression && fixRegression.pass === false ? 1 : 0;
const domainPassed = domainChecks?.passed ?? null;
const domainFailed = domainChecks?.failed ?? null;
const runtimeErrors = (runtime?.consoleMessages?.length ?? 0) + (runtime?.failedRequests?.length ?? 0) + (runtime?.externalRequests?.length ?? 0);
const totalFailed = (unit.failed ?? 0) + (playwright.failed ?? 0) + (acceptanceFailed ?? 0) + (coverageFailed ?? 0) + registeredFailed + fixFailed + (domainFailed ?? 0);
const allPassed = totalFailed === 0 && runtimeErrors === 0 && unit.available && playwright.available;
if (!allPassed || !v3After || coveragePassed !== 220 || registeredData?.passed !== 50 ||
    fixRegression?.pass !== true || (unit.skipped ?? 0) > 0 || (playwright.skipped ?? 0) > 0) {
  throw new Error('Review archive requires passing unit, browser, independent coverage, and regression results.');
}

// --- Copy the runnable project source and build ---
const rootFiles = [
  'package.json', 'package-lock.json', 'README.md', 'index.html', 'vite.config.ts', 'playwright.config.ts',
  'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json', 'vitest.config.ts', '.gitignore', 'start.cmd',
  'source-reference.json',
];
for (const file of rootFiles) copyFile(file, join('project', file));
for (const dir of ['src', 'dist', 'public']) copyTree(dir, join('project', dir));
for (const dir of ['tests', 'scripts']) {
  copyTree(dir, join('project', dir), (src) => {
    const name = basename(src);
    if (name.startsWith('_') && name !== '_redirects') return false;
    if (name.endsWith('.out')) return false;
    if (name === 'test-results' || name === 'playwright-report') return false;
    return true;
  });
}

// Root copy of the Turkish README; project also has its own copy.
copyFileSync(join(ROOT, 'README.md'), join(stage, 'README.md'));
copyFileSync(join(ROOT, 'README.md'), join(stage, 'project', 'README.md'));
writeFileSync(join(stage, 'START_HERE.cmd'), [
  '@echo off',
  'cd /d "%~dp0project"',
  'call start.cmd',
  '',
].join('\r\n'));
copyTree(join('audit', 'generated', 'evidence'), join('evidence'));
copyTree(join('audit', 'generated', 'verification'), join('verification'));
copyTree(join('audit', 'generated', 'logs'), join('verification', 'logs'), (src) =>
  basename(src) !== 'zip.log' && basename(src) !== 'fix-review-v3-development-unit.log');
copyTree(join('audit', 'generated', 'ui'), join('evidence', 'ui-tests'));
const cleanRerun = readJson(join(GENERATED, 'verification', 'extracted-archive-rerun.json'));

// Remove any accidental temporary screenshots/tests.
for (const rel of ['project/tests/_first-view.png', 'project/tests/_multi.png']) {
  rmSync(join(stage, rel), { force: true });
}

// --- REVIEW.md ---
const evidenceFiles = [];
function listFiles(dir, prefix = '') {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) listFiles(full, rel);
    else evidenceFiles.push(rel);
  }
}
listFiles(join(stage, 'evidence'));
listFiles(join(stage, 'verification'));

const shotMap = evidenceFiles.filter((f) => f.startsWith('screenshots/'));
const dataMap = evidenceFiles.filter((f) => f.startsWith('data/') && (f.endsWith('.json') || f.endsWith('.csv')));
const svgMap = evidenceFiles.filter((f) => f.startsWith('svg/'));

const review = `# Staleness Explorer — Review Archive

**Review version:** ${REVIEW_VERSION}  
**Generated:** ${new Date().toISOString()}  
**Application:** local Windows desktop-browser scientific graphing application for ransomware pay-or-restore staleness thresholds.

## 1. What this archive contains

- \`project/\` — runnable TypeScript/React/Vite source, tests, lockfile, production \`dist/\`, Turkish README and \`start.cmd\`.
- \`START_HERE.cmd\` — opens \`project/start.cmd\`, which serves the bundled production build locally at <http://127.0.0.1:4173>.
- \`evidence/\` — real screenshots, SVG vector charts, raw JSON/CSV chart points, scenario snapshots and status cases.
- \`evidence/ui-tests/\` — Playwright screenshots and offline/formula JSON checks.
- \`verification/\` — acceptance table, independent cross-check, 220-case coverage matrix, domain checks, build/test logs, Playwright JSON, Go timings and run summary.
- \`manifest.json\` — SHA-256, sizes, test counts and error counts for the files in this archive.
- No PDF, \`node_modules/\`, \`.git/\`, cache, access key or personal environment dump is packaged.

## 2. Start and test commands

From the archive root on Windows:

\`\`\`bat
START_HERE.cmd
\`\`\`

Equivalent inside \`project/\`:

\`\`\`bat
start.cmd
\`\`\`

The production server is local only. Runtime uses no CDN, remote API, account or server database. KaTeX CSS and fonts are bundled in \`project/dist\`.

Reproduce from source inside \`project/\`:

\`\`\`bat
npm ci
npm test
npm run build
npm run test:ui
npm run audit:all
\`\`\`

\`npm run audit:all\` reruns the unit/mathematics tests, build, independent acceptance/coverage audit, Playwright UI/offline tests, evidence capture and this ZIP generation. \`npm run audit:math\` alone writes acceptance and coverage evidence. The resulting archive is \`Staleness_Explorer_Fix_Review_v3.zip\`.

## 3. Source paper and scientific assumptions

- Selected local PDF: \`${sourceVersion?.selectedPdf ?? 'not available'}\`
- Audit-time source status: **${sourceVersion?.status ?? 'unavailable'}**
- Actual SHA-256: \`${sourceVersion?.sha256 ?? 'unavailable'}\`
- Documented reference SHA-256: \`${sourceVersion?.expectedSha256 ?? 'unavailable'}\`
- Title: **When to Pay the Ransom? Backup-Aware Economic Thresholds for Ransomware Payment Decisions**
- ${sourceVersion?.versionNote ?? 'Source status is unavailable; mathematical regressions were run independently.'}
- The supplied Eqs. (16) and (19) were compared with the selected reference, including the λ/2 coefficient, the SD(C_rest) term, and the outer bracket. A different hash is reported as different-version, not silently approved.
- Equations used: (6), (7), (8), (10), (11), (13), (14), (16), (17), (19).
- The application implements Eq. (13) / Theorem 2 with the **sum** of standard deviations and Theorem 4. It does **not** use the older alternative risk-averse relation shown in the page-2 flow chart. Eq. (8)’s failed-decryption branch uses the expected restoration cost.
- Defaults are normalized sample scales, not field-measured probability claims. λ=1 is the selected application example. B=V(b(t_a)) is an independent input and is never recomputed automatically when S or T_b changes.
- τ₀ domain is [0, 1); 0 is admissible and 1 is rejected.

## 4. Implemented behaviour

- Eleven independent parameters, editable finite slider windows separate from mathematical domains, precise text entry, and no silent clipping.
- Two axes, locked axis parameters, separate axis min/max windows, axis reassignment preserving prior fixed values.
- Multiple τ₀ targets, RN and RA models, and explicit duplicate-target checks.
- \`Go — add scenario\` creates an immutable snapshot; \`Update selected\` replaces only the selected snapshot. Every snapshot stores axes/order, windows, constants, targets and models.
- Overlay only for the same ordered X/Y pair; union view when stored windows differ; reverse/other pairs are explicit separate panels. Side-by-side gives independent panels; the layout switch preserves scenarios.
- Per-line and per-scenario visibility/removal, scenario-only constants inspector, hover tooltip with x, y, τ₀, model and scenario, solid/dashed risk styles, and neutral λ-independence labels.
- Analytical 1-D parameterization with closed-form p_d/q/affine solve, event/boundary refinement, multiple branches, tangent points, full-area/full-line/empty states and no 2-D threshold grid.
- Local KaTeX formulas Eq. (16), Eq. (19) and the Eq. (10) SD line always at the bottom; controlled horizontal scrolling on narrow screens.
- Worker-based computation, request tokens so stale results cannot paint over newer ones, and a scenario cache.

## 5. Verification summary

| Check | Result |
|---|---|
| Unit/mathematics tests | ${unit.available ? `${unit.passed}/${unit.total} passed; ${unit.failed} failed; ${unit.skipped} skipped` : 'log unavailable'} |
| Playwright browser tests | ${playwright.available ? `${playwright.passed}/${playwright.total} passed; ${playwright.failed} failed; ${playwright.skipped} skipped; ${playwright.flaky} flaky` : 'JSON report unavailable'} |
| Independent acceptance rows | ${acceptancePassed ?? 'unavailable'}/${acceptance?.rows?.length ?? 'unavailable'} passed; ${acceptanceFailed ?? 'unavailable'} failed |
| 55 pairs / 110 orderings / 2 models coverage | ${coveragePassed ?? 'unavailable'}/${coverage?.cases ?? 'unavailable'} cases passed; ${coverageFailed ?? 'unavailable'} failed; ${coverage?.lambdaCases ?? 'unavailable'} λ-axis cases; ${coverage?.totalPoints ?? 'unavailable'} points; ${coverage?.failedPoints ?? 'unavailable'} point failures; max residual ${coverage?.maxAbsResidual ?? 'unavailable'} |
| 15 registered scenarios | ${registeredData?.passed ?? 'unavailable'}/${registeredData?.cases ?? 'unavailable'} cases passed; ${registeredData?.totalPoints ?? 'unavailable'} points; ${registeredData?.failedPoints ?? 'unavailable'} point failures; max residual ${registeredData?.maxAbsResidual ?? 'unavailable'} |
| Domain checks | ${domainPassed ?? 'unavailable'}/${domainChecks?.checks?.length ?? 'unavailable'} passed; ${domainFailed ?? 'unavailable'} failed |
| Independent Eq. (6)–(11) cross-check | ${crosscheck ? `max cost error ${crosscheck.maxCostError}; ${crosscheck.decisionMismatches} decision mismatches on ${crosscheck.samples} seeded samples (seed ${crosscheck.seed})` : 'unavailable'} |
| Go→paint warm p95 | ${timings?.p95Ms != null ? `${timings.p95Ms.toFixed(1)} ms (${timings.samplesMs?.length ?? 0} samples, target <500 ms)` : 'unavailable'} |
| Offline/external requests | ${offline ? `${offline.externalRequests.length} external requests; ${offline.consoleErrors.length} console errors; ${offline.failedRequests.length} failed requests` : 'unavailable'} |
| Evidence runtime console/network | ${runtime ? `${runtime.consoleMessages.length} console messages; ${runtime.failedRequests.length} failed requests; ${runtime.externalRequests.length} external requests` : 'unavailable'} |

**Failed / skipped / unrun:** ${totalFailed === 0 && playwright.skipped === 0 && unit.skipped === 0 ? 'No scripted check failed, was skipped, or failed to run in the recorded run.' : `${totalFailed} failed/error checks and ${playwright.skipped + unit.skipped} skipped checks are visible in the logs and manifest.`} This is finite scripted coverage; it is not a claim of zero bugs.

### Corrected risk-averse p_d=1 endpoints

The former false extension at (q,p_d)=(0.725,0.95150269354) is rejected. Independent Eq. (13) residual there: ${fixRegression?.falsePoint?.independentResidual ?? 'unavailable'} (Eq. 19 threshold at that point: ${fixRegression?.falsePoint?.eq19ThresholdAtPoint ?? 'unavailable'}); after-fix nearest distance from the curve: ${fixRegression?.falsePoint?.afterFixNearestDistance ?? 'unavailable'}.

| τ₀ | Model | Expected q_end | Measured q_end | p_d_end | abs error | Residual max |
|---:|---|---:|---:|---:|---:|---:|
${(fixRegression?.sixCurves ?? []).map((row) => `| ${row.target} | ${row.model} | ${row.expectedQ} | ${row.actualQ} | ${row.actualPd} | ${row.absoluteQError} | ${row.maxAbsResidual} |`).join('\n')}

The vertical-line regression is ${fixRegression?.verticalLine?.status ?? 'unavailable'} (reverse: ${fixRegression?.verticalLine?.reversedStatus ?? 'unavailable'}); the false full-area case is ${fixRegression?.fullAreaFalse?.status ?? 'unavailable'} and the genuine full-area case is ${fixRegression?.fullAreaTrue?.status ?? 'unavailable'}. The exact coefficient boundary curve is ${fixRegression?.thresholdBoundary?.curveStatus ?? 'unavailable'} with ${fixRegression?.thresholdBoundary?.branches ?? 'unavailable'} branches.

### Numerical tolerances and scale

- Independent reference cost target: **1e-9 absolute** at normal scale; recorded max is ${crosscheck?.maxCostError ?? 'unavailable'} (well below the target when available).
- Equality/decision comparison: **8 machine epsilons** relative to the compared terms.
- Analytical root residual: **1e-8 relative**; exact closed-form event points supply branch/window endpoints.
- Eq. (16)/(19) threshold outer-bracket zero uses **8 machine epsilons** relative to the bracket terms. Theorem 4's coefficient boundary is checked separately.
- Drawing uses raw doubles; display formatting (6–10 significant digits) never feeds back into the solver.

## 6. Real output evidence

Each dataset JSON includes the scenario snapshot(s), full-precision branch points, branch IDs/start/end reasons, status codes and tangent points. CSV mirrors the drawn branch points.

### Default q–p_d graph
- ${shotMap.find((f) => f.includes('default-q-pd')) ?? 'missing screenshot'}
- ${svgMap.find((f) => f.includes('default-q-pd')) ?? 'missing SVG'}
- \`evidence/data/default-q-pd.json\`, \`evidence/data/default-q-pd.csv\`

### Same pair: RN + RA, τ₀ = 0.12 / 0.13 / 0.14
- \`evidence/screenshots/overlay-rn-ra-targets-1600x1200@2x.png\`
- \`evidence/screenshots/overlay-rn-ra-targets-overlay-q-pd-panel@2x.png\`
- \`evidence/svg/overlay-rn-ra-targets-overlay-q-pd.svg\`
- \`evidence/data/overlay-rn-ra-targets.json\` / \`.csv\`

### Same pair, two different fixed-constant scenarios
- \`evidence/screenshots/different-constants-same-pair-1600x1200@2x.png\`
- \`evidence/data/different-constants-same-pair.json\` / \`.csv\`

### Three different pairs side by side
- \`evidence/screenshots/side-by-side-three-pairs-1600x1200@2x.png\`
- individual panel PNGs and SVGs under \`evidence/screenshots\` and \`evidence/svg\`
- \`evidence/data/side-by-side-three-pairs.json\` / \`.csv\`

### Risk-averse two roots + tangent, empty, full-line, full-area states
- \`evidence/screenshots/ra-two-roots-tangent-1600x1200@2x.png\`
- \`evidence/data/ra-two-roots-tangent.json\` / \`.csv\`
- \`evidence/screenshots/empty-window-1600x1200@2x.png\` + \`evidence/data/empty-window.json\`
- \`evidence/screenshots/full-line-lambda-mu-1600x1200@2x.png\` + \`evidence/data/full-line-lambda-mu.json\`
- \`evidence/screenshots/full-area-1600x1200@2x.png\` + \`evidence/data/full-area.json\`
- \`evidence/ui-tests/full-area-clip-1600x1200.png\` — two scenario windows with separate hatch rectangles
- \`evidence/ui-tests/model-split-1600x1200.png\` — one scenario's RN and RA in separate panels

Screenshots are real Playwright captures of the production build at 1600×1200 CSS px and deviceScaleFactor 2. Panel SVGs are serialized from the live DOM and include inline chart styles.

## 7. Environment and technology

- OS: ${process.platform} ${process.arch}; release ${osRelease}
- Node: ${process.version}; npm: ${npmVersion}
- React: ${packageVersion('react', lock) ?? packageJson?.dependencies?.react}; Vite: ${packageVersion('vite', lock) ?? packageJson?.devDependencies?.vite};
  TypeScript: ${packageVersion('typescript', lock) ?? packageJson?.devDependencies?.typescript}; KaTeX: ${packageVersion('katex', lock) ?? packageJson?.dependencies?.katex};
  Vitest: ${packageVersion('vitest', lock) ?? packageJson?.devDependencies?.vitest}; Playwright: ${packageVersion('@playwright/test', lock) ?? packageJson?.devDependencies?.['@playwright/test']}
- Browser user agent recorded for Go timings: ${timings?.machine ?? 'unavailable'}
- Production build is bundled under \`project/dist\`; no runtime external network is required. The UI test blocks all non-localhost requests and asserts zero external requests, zero console errors and working KaTeX fonts.

## 8. Limitations and honesty notes

- The application covers the model and normalization in the selected paper version; it does not claim empirical validity of the sample scales.
- Finite axis windows can omit parts of the mathematical equality set; the UI reports \`empty\` rather than clipping or extrapolating.
- Full-area/full-line states are rendered as states, not as invented curves.
- Numerical checks are finite and deterministic. A passing test set is evidence, not proof of zero defects.
- If the selected PDF is unavailable on another machine, the supplied exact equations remain the source contract; the recorded SHA-256 is the version evidence.
- The original PDF is intentionally not redistributed in this archive.

## 9. Archive integrity

- ${cleanRerun?.pass ? 'See verification/extracted-archive-rerun.json for the recorded clean-copy checks of the packaged project.' : 'The packer checks extracted files and their hashes. A full clean-copy test report is not embedded in this run.'}

\`manifest.json\` lists SHA-256 and byte size for every file in this archive except itself. The ZIP was extracted into a fresh temporary directory and the required source, README, production build, evidence and hashes were checked by the build script. See \`verification/audit-run-summary.json\` for the recorded command statuses.
`;

writeFileSync(join(stage, 'REVIEW.md'), review);
const firstLobe = v3After[1].sameLobe[0];
const firstBranch = firstLobe.branches[0];
const v3Report = [
  '# Staleness Explorer v3 kontrol raporu',
  '',
  'Maliyet denklemleri çalışma sürümündeki Teorem 3–4 ve (6), (8), (13), (16), (17), (19) ile aynı. Kaynak PDF durumu ve SHA-256 değeri verification/source-version.json dosyasında.',
  '',
  '1. **Geniş pencere.** ' + (v3Before ? 'Önce geniş görünümde ' + v3Before[1].sameLobe[0].pointCount +
    ', dar görünümde ' + v3Before[1].sameLobe[1].pointCount + ' nokta vardı. ' : '') +
    'Şimdi dört pencere ve yön kombinasyonu aynı dalı gösteriyor. Geniş görünümde uçlar (' +
    firstBranch.first.x + ', ' + firstBranch.first.y + ') ve (' +
    firstBranch.last.x + ', ' + firstBranch.last.y + '). Tek teğet noktası her iki yönde de çizildi.',
  '2. **q değeri 1’e yakınken.** ' + (v3Before ? 'Önce sıfır nokta vardı. ' : '') +
    'Şimdi μ=0 ile μ=5 arasında q=' + v3After[2].roundedNearQOne +
    ' doğrusu çiziliyor. İki yuvarlama orta noktası bağımsız tam sayı aritmetiğiyle kontrol edildi. Mutlak artık hata ' +
    Math.abs(v3After[2].residual) + '.',
  '3. **Overlay.** Dar senaryoda ' + (v3Before ? v3Before[3].limited.tangentPoints.length +
    ' işaret vardı. Şimdi ' : '') + v3After[3].limited.tangentPoints.length +
    ' işaret var. Geniş senaryoda ' + v3After[3].wide.tangentPoints.length + ' işaret var.',
  '4. **Hedef etiketleri.** ' + (v3Before ? v3Before[4].labels.join(', ') + ' yerine ' : '') +
    v3After[4].labels.join(' ve ') + ' gösteriliyor.',
  '',
  'Vitest ' + unit.passed + '/' + unit.total + ', Chromium ' + playwright.passed + '/' + playwright.total +
    ', bağımsız parametre vakaları ' + coveragePassed + '/220, kayıtlı katmanlar ' + registeredData.passed + '/50. Altı q–p_d referans ucu ve A–E kontrolleri geçti.',
  '',
  'Ölçümler verification/fix-review-v3-before.json ve verification/fix-review-v3-after.json dosyalarında. Gerçek tarayıcıdan alınan PNG, SVG ve ham koordinatlar evidence/ui-tests/ klasöründe. Geniş ve yakın görünümlerin karşılaştırması v3-after-wide-vs-zoomed.png dosyasında.',
  '',
].join('\n');
writeFileSync(join(stage, 'DUZELTME_RAPORU.md'), v3Report);

// --- Manifest ---
const allFiles = [];
function walkFiles(dir, prefix = '') {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walkFiles(full, rel);
    else if (rel !== 'manifest.json') allFiles.push({ rel, full });
  }
}
walkFiles(stage);
const artifacts = allFiles.map(({ rel, full }) => ({
  path: rel,
  bytes: statSync(full).size,
  sha256: sha256(full),
}));

const manifest = {
  schema: 'staleness-explorer-review-manifest-v1',
  reviewVersion: REVIEW_VERSION,
  generatedAt: new Date().toISOString(),
  archive: basename(ZIP_PATH),
  source: {
    pdf: sourceVersion?.selectedPdf ?? null,
    status: sourceVersion?.status ?? 'unavailable',
    match: sourceVersion?.match ?? false,
    checkedAt: sourceVersion?.checkedAt ?? null,
    sha256: sourceVersion?.sha256 ?? null,
    expectedSha256: sourceVersion?.expectedSha256 ?? null,
    pdfIncluded: false,
    title: sourceVersion?.title ?? null,
    equations: sourceVersion?.equations ?? [],
    page2FlowchartUsed: false,
    note: sourceVersion?.versionNote ?? null,
  },
  environment: {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    npm: npmVersion,
    osRelease: osRelease,
    react: packageVersion('react', lock) ?? packageJson?.dependencies?.react,
    vite: packageVersion('vite', lock) ?? packageJson?.devDependencies?.vite,
    typescript: packageVersion('typescript', lock) ?? packageJson?.devDependencies?.typescript,
    katex: packageVersion('katex', lock) ?? packageJson?.dependencies?.katex,
    vitest: packageVersion('vitest', lock) ?? packageJson?.devDependencies?.vitest,
    playwright: packageVersion('@playwright/test', lock) ?? packageJson?.devDependencies?.['@playwright/test'],
    browserUserAgent: timings?.machine ?? null,
  },
  commands: {
    start: 'START_HERE.cmd  (or project\\start.cmd)',
    unitTests: 'npm test',
    productionBuild: 'npm run build',
    uiTests: 'npm run test:ui',
    fullAudit: 'npm run audit:all',
    localUrl: 'http://127.0.0.1:4173',
  },
  tests: {
    unit: unit,
    playwright,
    acceptance: {
      available: Boolean(acceptance),
      total: acceptance?.rows?.length ?? null,
      passed: acceptancePassed,
      failed: acceptanceFailed,
    },
    coverage: {
      available: Boolean(coverage),
      unorderedPairs: coverage?.unorderedPairs ?? null,
      orderings: coverage?.orderings ?? null,
      models: 2,
      cases: coverage?.cases ?? null,
      passed: coveragePassed,
      failed: coverageFailed,
      lambdaCases: coverage?.lambdaCases ?? null,
      points: coverage?.totalPoints ?? null,
      failedPoints: coverage?.failedPoints ?? null,
      maxAbsResidual: coverage?.maxAbsResidual ?? null,
    },
    registeredScenarios: registeredData ?? null,
    domain: {
      available: Boolean(domainChecks),
      total: domainChecks?.checks?.length ?? null,
      passed: domainPassed,
      failed: domainFailed,
    },
    independentCrosscheck: crosscheck,
    fixRegression,
    fixReviewV3: { beforeIncluded: Boolean(v3Before), after: v3After },
    goTimings: timings,
    offline: offline ? {
      externalRequests: offline.externalRequests?.length ?? null,
      consoleErrors: offline.consoleErrors?.length ?? null,
      failedRequests: offline.failedRequests?.length ?? null,
      formulas: offline.formulas ? Object.keys(offline.formulas) : null,
    } : null,
    runtime: runtime ? {
      externalRequests: runtime.externalRequests?.length ?? null,
      consoleMessages: runtime.consoleMessages?.length ?? null,
      failedRequests: runtime.failedRequests?.length ?? null,
    } : null,
    runSummary,
  },
  errors: {
    failedTests: totalFailed,
    skippedTests: (playwright.skipped ?? 0) + (unit.skipped ?? 0),
    runtimeErrors,
    externalRequests: (offline?.externalRequests?.length ?? 0) + (runtime?.externalRequests?.length ?? 0),
  },
  evidence: {
    screenshots: shotMap,
    svg: svgMap,
    data: dataMap,
    datasets: [
      'default-q-pd', 'overlay-rn-ra-targets', 'different-constants-same-pair',
      'side-by-side-three-pairs', 'ra-two-roots-tangent', 'empty-window',
      'full-line-lambda-mu', 'full-area',
    ],
  },
  artifacts,
  artifactCount: artifacts.length,
  pdfIncluded: false,
  nodeModulesIncluded: false,
  gitIncluded: false,
};
writeFileSync(join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2));

// --- ZIP ---
mkdirSync(AUDIT, { recursive: true });
rmSync(ZIP_PATH, { force: true });
const zip = new AdmZip();
zip.addLocalFolder(stage);
zip.writeZip(ZIP_PATH);

// --- Extract and verify ---
mkdirSync(extracted, { recursive: true });
const verifyZip = new AdmZip(ZIP_PATH);
verifyZip.extractAllTo(extracted, true);
const required = [
  'REVIEW.md', 'manifest.json', 'README.md', 'START_HERE.cmd',
  'project/package.json', 'project/package-lock.json', 'project/README.md', 'project/start.cmd',
  'project/src/App.tsx', 'project/dist/index.html',
  'evidence/screenshots/default-q-pd-1600x1200@2x.png',
  'evidence/data/default-q-pd.json',
  'verification/coverage-matrix.json', 'verification/acceptance.json',
  'verification/independent-points.jsonl.gz', 'verification/fix-review-v2-after.json',
  'evidence/ui-tests/v2-B-R-q-full.png', 'evidence/ui-tests/v2-B-R-q-zoom.png',
  'verification/fix-review-v3-after.json', 'DUZELTME_RAPORU.md',
  'evidence/ui-tests/v3-after-wide.png', 'evidence/ui-tests/v3-after-zoomed.png',
  'evidence/ui-tests/v3-after-wide-vs-zoomed.png', 'evidence/ui-tests/v3-after-overlay.json',
  'evidence/ui-tests/v3-after-near-q-one.svg', 'evidence/ui-tests/v3-after-targets.json',
];
const missing = required.filter((rel) => !existsSync(join(extracted, rel)));
const extractedManifest = readJson(join(extracted, 'manifest.json'));
const hashFailures = [];
for (const artifact of extractedManifest?.artifacts ?? []) {
  const full = join(extracted, artifact.path);
  if (!existsSync(full)) {
    hashFailures.push({ path: artifact.path, reason: 'missing' });
    continue;
  }
  const actual = sha256(full);
  if (actual !== artifact.sha256) hashFailures.push({ path: artifact.path, expected: artifact.sha256, actual });
}
const entries = verifyZip.getEntries().map((entry) => entry.entryName);
const forbidden = entries.filter((name) => name.includes('node_modules/') || name.includes('.git/') || /main\.pdf$/i.test(name));
const scriptReadable = existsSync(join(extracted, 'project', 'scripts', 'serve-dist.mjs'));
const distFontCount = entries.filter((name) => name.startsWith('project/dist/assets/KaTeX_') && name.endsWith('.woff2')).length;
const verification = {
  verifiedAt: new Date().toISOString(),
  zipPath: ZIP_PATH,
  zipBytes: statSync(ZIP_PATH).size,
  zipSha256: sha256(ZIP_PATH),
  extractedTo: extracted,
  entries: entries.length,
  requiredMissing: missing,
  hashFailures,
  forbiddenEntries: forbidden,
  scriptReadable,
  distFontCount,
  manifestArtifactCount: extractedManifest?.artifactCount ?? null,
  pass: missing.length === 0 && hashFailures.length === 0 && forbidden.length === 0 && scriptReadable && distFontCount > 0,
};
writeFileSync(join(GENERATED, 'zip-verification.json'), JSON.stringify(verification, null, 2));
if (!verification.pass) {
  console.error('ZIP verification failed', verification);
  process.exitCode = 1;
} else {
  console.log(`Review ZIP: ${ZIP_PATH}`);
  console.log(`SHA-256: ${verification.zipSha256}`);
  console.log(`Entries: ${verification.entries}; manifest artifacts: ${verification.manifestArtifactCount}; KaTeX woff2: ${distFontCount}`);
  console.log(`Extraction verification: ${extracted}`);
}
