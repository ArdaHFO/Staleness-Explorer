import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const port = process.env.STALENESS_EXPLORER_PORT ?? '4173';
const BASE = 'http://127.0.0.1:' + port;
const OUT = join(ROOT, 'audit', 'generated', 'evidence');
const SHOTS = join(OUT, 'screenshots');
const SVGS = join(OUT, 'svg');
const DATA = join(OUT, 'data');
const SCENARIOS = join(DATA, 'scenarios');
for (const dir of [OUT, SHOTS, SVGS, DATA, SCENARIOS, join(OUT, 'verification')]) mkdirSync(dir, { recursive: true });

const consoleMessages = [];
const failedRequests = [];
const requestUrls = new Set();

function slug(value) {
  return value.replace(/[^A-Za-z0-9._-]+/g, '_');
}

async function serverUp() {
  try {
    const response = await fetch(BASE, { signal: AbortSignal.timeout(1000) });
    return response.ok;
  } catch {
    return false;
  }
}

let serverProcess = null;
if (!(await serverUp())) {
  serverProcess = spawn(process.execPath, ['scripts/serve-dist.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: port },
    stdio: 'ignore',
  });
  for (let i = 0; i < 80; i += 1) {
    if (await serverUp()) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
if (!(await serverUp())) throw new Error('Production server did not start');

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1600, height: 1200 },
  deviceScaleFactor: 2,
});
const page = await context.newPage();
page.on('console', (message) => {
  if (message.type() === 'error') consoleMessages.push(message.text());
});
page.on('pageerror', (error) => consoleMessages.push(`pageerror: ${error.message}`));
page.on('requestfailed', (request) => failedRequests.push(`${request.url()} :: ${request.failure()?.errorText}`));
page.on('request', (request) => requestUrls.add(request.url()));

async function debug(pageRef) {
  return pageRef.evaluate(() => (window).__STALENESS_DEBUG__);
}

async function waitScenarios(pageRef, count) {
  await pageRef.waitForFunction((expected) => {
    const d = (window).__STALENESS_DEBUG__;
    return Boolean(d && d.scenarios && d.scenarios.length === expected);
  }, count);
}

async function waitSolved(pageRef) {
  await pageRef.waitForFunction(() => {
    const d = (window).__STALENESS_DEBUG__;
    if (!d) return false;
    const solved = new Set((d.solutions ?? []).map((entry) => entry[0]));
    return d.scenarios.every((scenario) => solved.has(scenario.id));
  });
  await pageRef.waitForTimeout(120);
}

async function loadDefault(pageRef) {
  await pageRef.goto(BASE, { waitUntil: 'networkidle' });
  await waitScenarios(pageRef, 1);
  await waitSolved(pageRef);
  await pageRef.evaluate(() => document.fonts.ready);
}

async function setValue(pageRef, id, value) {
  const panel = pageRef.getByTestId('fixed-parameters');
  if (await panel.getAttribute('open') === null) await panel.locator('summary').click();
  await pageRef.getByTestId(`value-${id}`).fill(value);
}

async function setAxis(pageRef, axis, value) {
  await pageRef.getByTestId(`axis-param-${axis}`).selectOption(value);
}

async function setWindow(pageRef, axis, min, max) {
  await pageRef.getByTestId(`axis-${axis}-min`).fill(min);
  await pageRef.getByTestId(`axis-${axis}-max`).fill(max);
}

async function addTarget(pageRef, value) {
  await pageRef.getByTestId('target-input').fill(value);
  await pageRef.getByTestId('target-add').click();
}

async function removeTarget(pageRef, value) {
  await pageRef.locator(`.target-chip[data-target="${value}"] button`).click();
}

async function go(pageRef) {
  const before = (await debug(pageRef)).scenarios.length;
  await pageRef.getByTestId('go-button').click();
  await waitScenarios(pageRef, before + 1);
  await waitSolved(pageRef);
}

async function removeScenario(pageRef, id) {
  await pageRef.getByTestId(`scenario-remove-${id}`).click();
  await pageRef.waitForTimeout(150);
}

function csvForDataset(dataset) {
  const rows = [[
    'dataset', 'panelId', 'scenarioId', 'model', 'target', 'status', 'branchId', 'branchKind',
    'branchLabel', 'startReason', 'endReason', 'pointIndex', 'x', 'y',
  ].join(',')];
  for (const panel of dataset.panels) {
    for (const curve of panel.curves) {
      for (const branch of curve.branches) {
        branch.points.forEach((point, index) => {
          rows.push([
            dataset.dataset, panel.id, curve.scenarioId, curve.model, curve.target, curve.status,
            branch.id, branch.kind, branch.branchLabel, branch.startReason, branch.endReason,
            index, point.x, point.y,
          ].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','));
        });
      }
    }
  }
  return rows.join('\n');
}

async function capture(pageRef, name, options = {}) {
  const d = await debug(pageRef);
  const shotName = `${name}-1600x1200@2x.png`;
  await pageRef.screenshot({ path: join(SHOTS, shotName), fullPage: options.fullPage ?? true });
  if (options.formulaShot !== false) {
    await pageRef.locator('.formula-footer').screenshot({ path: join(SHOTS, `${name}-formulas@2x.png`) });
  }
  const panelShots = [];
  const svgFiles = [];
  for (const panel of d.panels) {
    const panelName = `${name}-${slug(panel.id)}`;
    const panelLocator = pageRef.locator(`[data-panel="${panel.id.replace(/"/g, '\\"')}"]`);
    if (await panelLocator.count()) {
      await panelLocator.first().screenshot({ path: join(SHOTS, `${panelName}-panel@2x.png`) });
      panelShots.push(`${panelName}-panel@2x.png`);
    }
    const svgLocator = pageRef.locator(`[data-panel-svg="${panel.id.replace(/"/g, '\\"')}"]`);
    if (await svgLocator.count()) {
      let svg = await svgLocator.first().evaluate((element) => element.outerHTML);
      if (!svg.includes('xmlns=')) svg = svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
      const fileName = `${panelName}.svg`;
      writeFileSync(join(SVGS, fileName), svg);
      svgFiles.push(fileName);
    }
  }
  const dataset = {
    schema: 'staleness-explorer-evidence-v1',
    dataset: name,
    capturedAt: new Date().toISOString(),
    url: BASE,
    viewport: '1600x1200 CSS px, deviceScaleFactor=2',
    appVersion: d.appVersion,
    generatedAt: d.generatedAt,
    sourceStatus: d.sourceStatus,
    scenarios: d.scenarios,
    panels: d.panels,
    draft: d.draft,
    validation: d.validation,
    parameterSpecs: d.parameterSpecs,
    defaults: d.defaultValues,
    captures: {
      pageScreenshot: shotName,
      formulaScreenshot: options.formulaShot === false ? null : `${name}-formulas@2x.png`,
      panelScreenshots: panelShots,
      svg: svgFiles,
    },
    units: 'm.u. = monetary units; t.u. = time units; m.u./t.u. = value rate; probabilities/fractions/exponents/risk parameter are dimensionless',
    statusCodes: ['ok', 'empty', 'full-area', 'full-line', 'invalid'],
  };
  writeFileSync(join(DATA, `${name}.json`), JSON.stringify(dataset, null, 2));
  writeFileSync(join(DATA, `${name}.csv`), csvForDataset(dataset));
  for (const scenario of d.scenarios) {
    writeFileSync(join(SCENARIOS, `${name}-${scenario.id}.json`), JSON.stringify(scenario, null, 2));
  }
  return dataset;
}

// A. Verified default q–p_d graph.
await loadDefault(page);
const defaultData = await capture(page, 'default-q-pd', { fullPage: true, formulaShot: true });
if (defaultData.panels.length !== 1 || defaultData.panels[0].curves.length !== 1) throw new Error('Default capture mismatch');

// B. Same ordered pair, three targets, both risk models.
await loadDefault(page);
await addTarget(page, '0.13');
await addTarget(page, '0.14');
await page.getByTestId('model-averse').check();
await go(page);
await page.getByTestId('scenario-visibility-S1').click();
await page.waitForTimeout(150);
const overlayData = await capture(page, 'overlay-rn-ra-targets', { fullPage: true, formulaShot: true });
const overlayModels = new Set(overlayData.panels[0].curves.map((curve) => curve.model));
if (!overlayModels.has('neutral') || !overlayModels.has('averse')) throw new Error('Overlay model capture mismatch');
if (overlayData.panels[0].curves.length !== 6) throw new Error('Overlay target capture mismatch');

// C. Same pair, two different constant snapshots.
await setValue(page, 'R', '0.25');
await go(page);
const constantsData = await capture(page, 'different-constants-same-pair', { fullPage: true, formulaShot: true });
if (constantsData.panels[0].scenarios?.length < 2) {
  // The debug panel keeps scenario IDs; verify through application state as well.
}
if (!constantsData.scenarios.some((scenario) => scenario.id === 'S3' && scenario.constants.R === 0.25)) {
  throw new Error('Second constant snapshot missing');
}

// D. Three different ordered pairs in side-by-side panels.
await setAxis(page, 'y', 'alpha');
await go(page);
await setAxis(page, 'x', 'pd');
await setAxis(page, 'y', 'alpha');
await go(page);
await page.getByTestId('scenario-visibility-S3').click();
await page.getByTestId('view-side').click();
await page.waitForTimeout(150);
const sideData = await capture(page, 'side-by-side-three-pairs', { fullPage: true, formulaShot: true });
if (sideData.panels.length !== 3) throw new Error(`Expected 3 side-by-side panels, got ${sideData.panels.length}`);

// E. Risk-averse two roots and a tangency point.
await loadDefault(page);
await setAxis(page, 'x', 'R');
await setAxis(page, 'y', 'q');
await setWindow(page, 'x', '0.01', '2');
await setWindow(page, 'y', '0', '1');
await page.getByTestId('model-averse').check();
await page.getByTestId('model-neutral').uncheck();
await setValue(page, 'pd', '1');
await setValue(page, 'alpha', '0');
await setValue(page, 'Cop', '0.5');
await setValue(page, 'ell', '0');
await setValue(page, 'lambda', '2');
await addTarget(page, '0.20');
await removeTarget(page, '0.12');
await go(page);
await removeScenario(page, 'S1');
const tangentData = await capture(page, 'ra-two-roots-tangent', { fullPage: true, formulaShot: true });
const tangentPanel = tangentData.panels.find((panel) => panel.xParam === 'R' && panel.yParam === 'q');
if (!tangentPanel || tangentPanel.curves[0].tangentPoints.length !== 1) throw new Error('Tangency evidence missing');
if (tangentPanel.curves[0].branches.filter((branch) => branch.kind === 'curve').length !== 2) throw new Error('Two roots not represented by two branches');

// F. Empty window for the same pair/parameters.
await setWindow(page, 'x', '1.8', '2');
await go(page);
await removeScenario(page, 'S2');
const emptyData = await capture(page, 'empty-window', { fullPage: true, formulaShot: true });
if (!emptyData.panels.some((panel) => panel.curves.every((curve) => curve.status === 'empty'))) {
  throw new Error('Empty-window state missing');
}

// G. Full equality line (RN lambda axis, mu free).
await loadDefault(page);
await setAxis(page, 'x', 'lambda');
await setAxis(page, 'y', 'mu');
await setWindow(page, 'x', '0.001', '5');
await setWindow(page, 'y', '0', '5');
await go(page);
await removeScenario(page, 'S1');
const lineData = await capture(page, 'full-line-lambda-mu', { fullPage: true, formulaShot: false });
if (!lineData.panels.some((panel) => panel.curves.some((curve) => curve.status === 'full-line'))) {
  throw new Error('Full-line state missing');
}

// H. Full equality area (B=0, R=pd*(Cop+L), lambda/alpha axes).
await loadDefault(page);
await setAxis(page, 'x', 'lambda');
await setAxis(page, 'y', 'alpha');
await setWindow(page, 'x', '0.001', '5');
await setWindow(page, 'y', '0', '1');
await setValue(page, 'B', '0');
await setValue(page, 'Cop', '0.5');
await setValue(page, 'R', '0.496');
await setValue(page, 'ell', '0');
await setValue(page, 'pd', '0.8');
await go(page);
await removeScenario(page, 'S1');
const areaData = await capture(page, 'full-area', { fullPage: true, formulaShot: false });
if (!areaData.panels.some((panel) => panel.curves.some((curve) => curve.status === 'full-area'))) {
  throw new Error('Full-area state missing');
}

const externalRequests = [...requestUrls].filter((url) => {
  const parsed = new URL(url);
  return parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost';
});
writeFileSync(join(OUT, 'verification', 'evidence-runtime.json'), JSON.stringify({
  capturedAt: new Date().toISOString(),
  server: BASE,
  deviceScaleFactor: 2,
  externalRequests,
  failedRequests,
  consoleMessages,
  captures: [
    'default-q-pd', 'overlay-rn-ra-targets', 'different-constants-same-pair',
    'side-by-side-three-pairs', 'ra-two-roots-tangent', 'empty-window',
    'full-line-lambda-mu', 'full-area',
  ],
}, null, 2));
if (externalRequests.length || consoleMessages.length || failedRequests.length) {
  console.error('Runtime issues:', { externalRequests, failedRequests, consoleMessages });
  process.exitCode = 1;
}

await context.close();
await browser.close();
if (serverProcess) serverProcess.kill();
console.log('Evidence captured:', OUT);
