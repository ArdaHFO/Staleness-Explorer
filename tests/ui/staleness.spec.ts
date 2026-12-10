import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openFixedParameters } from './helpers';

const BASE = 'http://127.0.0.1:' + (process.env.STALENESS_EXPLORER_PORT ?? '4173');

function ensureDir(path: string) {
  mkdirSync(path, { recursive: true });
}

test.beforeAll(() => {
  ensureDir('audit/generated/ui');
  ensureDir('audit/generated/verification');
});

async function debug(page: Page) {
  return page.evaluate(() => (window as unknown as Record<string, unknown>).__STALENESS_DEBUG__ as any);
}

async function waitForScenarios(page: Page, count: number) {
  await page.waitForFunction((expected) => {
    const d = (window as any).__STALENESS_DEBUG__;
    return Boolean(d && d.scenarios && d.scenarios.length === expected);
  }, count);
}

async function waitForSolutions(page: Page) {
  await page.waitForFunction(() => {
    const d = (window as any).__STALENESS_DEBUG__;
    if (!d) return false;
    const solved = new Set((d.solutions ?? []).map((entry: any[]) => entry[0]));
    return d.scenarios.every((scenario: any) => solved.has(scenario.id));
  });
  await page.waitForTimeout(80);
}

async function addTarget(page: Page, value: string) {
  await page.getByTestId('target-input').fill(value);
  await page.getByTestId('target-add').click();
}

test.describe('production UI, formulas and offline behavior', () => {
  test('renders the verified default curve and both formulas without external requests', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1200 } });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const failed: string[] = [];
    const external: string[] = [];
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
        external.push(url.href);
        await route.abort();
      } else {
        await route.continue();
      }
    });
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));
    page.on('requestfailed', (request) => failed.push(`${request.url()} :: ${request.failure()?.errorText}`));

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await waitForScenarios(page, 1);
    await waitForSolutions(page);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByTestId('source-status')).toContainText(/Source PDF (verified|unavailable|differs)/);

    const formulaCount = await page.locator('[data-formula-body] .katex').count();
    expect(formulaCount).toBeGreaterThanOrEqual(3);
    await expect(page.locator('.katex-error')).toHaveCount(0);
    for (const id of ['eq16', 'eq19', 'eq10']) {
      const body = page.locator(`[data-formula-body="${id}"]`);
      await expect(body).toBeVisible();
      const info = await body.evaluate((element) => ({
        text: element.textContent ?? '',
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
        overflowX: getComputedStyle(element).overflowX,
        fontSize: getComputedStyle(element.querySelector('.katex') ?? element).fontSize,
      }));
      expect(info.text).not.toContain('undefined');
      expect(info.text).not.toContain('\\frac');
      expect(info.text).not.toContain('\\tag');
      expect(info.scrollHeight).toBeLessThanOrEqual(info.clientHeight + 2);
      expect(info.fontSize).not.toBe('10px');
      if (info.scrollWidth > info.clientWidth + 1) expect(info.overflowX).toBe('auto');
    }
    expect(await page.evaluate(() => document.fonts.check('16px KaTeX_Main'))).toBe(true);

    const d = await debug(page);
    expect(d.panels).toHaveLength(1);
    expect(d.panels[0].xParam).toBe('q');
    expect(d.panels[0].yParam).toBe('pd');
    expect(d.panels[0].curves).toHaveLength(1);
    expect(d.panels[0].curves[0].model).toBe('neutral');
    expect(d.panels[0].curves[0].target).toBe(0.12);
    expect(d.panels[0].curves[0].status).toBe('ok');
    const points = d.panels[0].curves[0].branches.flatMap((branch: any) => branch.points);
    expect(points.length).toBeGreaterThan(500);
    const nearest = points.reduce((best: number, point: any) =>
      Math.min(best, Math.hypot(point.x - 0.8, point.y - 0.8)), Number.POSITIVE_INFINITY);
    expect(nearest).toBeLessThan(1e-6);
    const svgText = await page.locator('[data-panel-svg]').evaluate((element) => element.textContent ?? '');
    expect(svgText).toContain('Restoration completion');
    expect(svgText).toContain('Decryption reliability');
    expect(svgText).not.toContain('undefined');
    await expect(page.locator('[data-testid="legend-S1|neutral|0.12"]')).toContainText('RN');
    await expect(page.locator('[data-testid="legend-S1|neutral|0.12"]')).toContainText('τ₀=0.12');

    const formulaInfo = await page.evaluate(() => {
      const bodies = Array.from(document.querySelectorAll('[data-formula-body]'));
      return {
        fonts: document.fonts.check('16px KaTeX_Main'),
        formulaCount: document.querySelectorAll('[data-formula-body] .katex').length,
        katexTags: Array.from(document.querySelectorAll('[data-formula-body] .katex-tag')).map((element) => element.textContent),
        bodyText: bodies.map((element) => element.textContent ?? ''),
        bodies: bodies.map((element) => element.getAttribute('data-formula-body')),
      };
    });
    expect(external).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failed).toEqual([]);
    expect(formulaInfo.katexTags.some((tag) => tag?.includes('16')) || formulaInfo.bodyText[0]?.includes('16')).toBe(true);
    expect(formulaInfo.katexTags.some((tag) => tag?.includes('19')) || formulaInfo.bodyText[1]?.includes('19')).toBe(true);
    expect(formulaInfo.bodies).toEqual(['eq16', 'eq19', 'eq10']);

    ensureDir('audit/generated/ui');
    writeFileSync(join('audit/generated/ui', 'offline-formula-check.json'), JSON.stringify({
      url: BASE,
      externalRequests: external,
      failedRequests: failed,
      consoleErrors,
      formulas: formulaInfo,
      defaultCurve: d.panels[0].curves[0],
    }, null, 2));
    await page.screenshot({ path: 'audit/generated/ui/default-1600x1200.png', fullPage: true });
    await context.close();
  });

  test('locks axes, accepts precise windows/targets, and keeps separate scenarios immutable', async ({ page }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await waitForScenarios(page, 1);
    await waitForSolutions(page);

    await openFixedParameters(page);
    await expect(page.getByTestId('value-q')).toBeDisabled();
    await expect(page.getByTestId('slider-q')).toHaveCount(0);
    await expect(page.getByTestId('value-pd')).toBeDisabled();
    await expect(page.locator('[data-testid="axis-param-y"] option[value="q"]')).toBeDisabled();

    await page.getByTestId('axis-param-x').selectOption('alpha');
    await expect(page.locator('[data-testid="axis-param-y"] option[value="alpha"]')).toBeDisabled();
    await expect(page.getByTestId('value-q')).toBeEnabled();
    await expect(page.getByTestId('slider-q')).toBeEnabled();
    await expect(page.getByTestId('value-alpha')).toBeDisabled();
    await expect(page.getByTestId('value-pd')).toBeDisabled();
    await page.getByTestId('axis-param-y').selectOption('mu');
    await expect(page.getByTestId('value-pd')).toBeEnabled();
    await expect(page.getByTestId('value-mu')).toBeDisabled();
    await page.getByTestId('axis-param-x').selectOption('q');
    await page.getByTestId('axis-param-y').selectOption('pd');
    await expect(page.getByTestId('value-q')).toBeDisabled();
    await expect(page.getByTestId('value-pd')).toBeDisabled();

    await page.getByTestId('axis-y-min').fill('0.2');
    await page.getByTestId('axis-y-max').fill('0.8');
    let d = await debug(page);
    expect(d.draft.yWindow).toEqual({ min: 0.2, max: 0.8 });
    await page.getByTestId('axis-y-min').fill('0.4');
    await page.getByTestId('axis-y-max').fill('0.4');
    await expect(page.getByTestId('validation-summary')).toContainText('Fix');
    await page.getByTestId('go-button').click();
    await expect(page.getByTestId('status-line')).toContainText('Draft not applied');
    expect((await debug(page)).scenarios).toHaveLength(1);
    await page.getByTestId('axis-y-min').fill('0');
    await page.getByTestId('axis-y-max').fill('1');

    await addTarget(page, '0.12');
    await expect(page.getByTestId('target-error')).toContainText('already');
    await addTarget(page, '0,13');
    await expect(page.getByTestId('target-error')).toContainText('dot');
    await addTarget(page, '1');
    await expect(page.getByTestId('target-error')).toContainText('0 ≤');
    await addTarget(page, '0.9999');
    await expect(page.locator('.target-chip[data-target="0.9999"]')).toHaveCount(1);
    await page.locator('.target-chip[data-target="0.9999"] button').click();
    await addTarget(page, '0.13');
    await addTarget(page, '0.14');
    await expect(page.locator('.target-chip')).toHaveCount(3);

    // Slider and finite-window editing stay synchronized with the precise field.
    const rRow = page.locator('.param-row[data-param="R"]');
    await rRow.locator('.range-toggle').click();
    await page.getByTestId('range-R-min').fill('0.2');
    await page.getByTestId('range-R-max').fill('1');
    await expect(page.getByTestId('slider-R')).toHaveAttribute('min', '0.2');
    await expect(page.getByTestId('slider-R')).toHaveAttribute('max', '1');
    await page.getByTestId('range-R-min').fill('0.001');
    await page.getByTestId('range-R-max').fill('2');
    await page.getByTestId('slider-R').focus();
    await page.getByTestId('slider-R').press('ArrowRight');
    await expect(page.getByTestId('value-R')).not.toHaveValue('0.35');
    await page.getByTestId('value-R').fill('0.35');

    await page.getByTestId('model-averse').check();
    await expect(page.getByTestId('value-lambda')).toBeEnabled();
    await page.getByTestId('go-button').click();
    await waitForScenarios(page, 2);
    await waitForSolutions(page);
    d = await debug(page);
    expect(d.scenarios).toHaveLength(2);
    expect(d.scenarios[1].targets).toEqual([0.12, 0.13, 0.14]);
    expect(d.scenarios[1].models).toEqual(['neutral', 'averse']);
    expect(d.scenarios[1].constants.R).toBe(0.35);
    expect(d.scenarios[0].constants.R).toBe(0.35);
    expect(d.panels[0].curves).toHaveLength(7);

    await page.getByTestId('value-R').fill('0.25');
    await page.getByTestId('go-button').click();
    await waitForScenarios(page, 3);
    await waitForSolutions(page);
    d = await debug(page);
    expect(d.scenarios[2].constants.R).toBe(0.25);
    expect(d.scenarios[1].constants.R).toBe(0.35);
    expect(d.panels[0].curves).toHaveLength(13);

    // Updating S2 must preserve S3's constants.
    await page.getByTestId('scenario-select-S2').click();
    await page.getByTestId('load-selected').click();
    await page.getByTestId('value-R').fill('0.31');
    await page.getByTestId('update-selected').click();
    await waitForSolutions(page);
    d = await debug(page);
    expect(d.scenarios.find((s: any) => s.id === 'S2').constants.R).toBe(0.31);
    expect(d.scenarios.find((s: any) => s.id === 'S3').constants.R).toBe(0.25);
    expect(d.scenarios.find((s: any) => s.id === 'S1').constants.R).toBe(0.35);

    await page.getByRole('button', { name: 'Inspect scenario S2' }).click();
    const entry = page.locator('[data-curve-entry="S2|averse|0.14"]');
    await expect(entry).toBeVisible();
    await entry.getByTitle('Remove this line from the workspace').click();
    await expect(page.locator('[data-testid="legend-S2|averse|0.14"]')).toHaveCount(0);
    await entry.getByTitle('Restore line').click();
    await expect(page.locator('[data-testid="legend-S2|averse|0.14"]')).toHaveCount(1);
    await entry.getByTitle('Hide line').click();
    await expect(page.locator('[data-testid="legend-S2|averse|0.14"]')).toHaveCount(0);
    await entry.getByTitle('Show line').click();
    await expect(page.locator('[data-testid="legend-S2|averse|0.14"]')).toHaveCount(1);

    await page.getByTestId('scenario-visibility-S2').click();
    await expect(page.locator('[data-testid="legend-S2|averse|0.14"]')).toHaveCount(0);
    await page.getByTestId('scenario-visibility-S2').click();
    await expect(page.locator('[data-testid="legend-S2|averse|0.14"]')).toHaveCount(1);

    await page.getByTestId('view-side').click();
    await expect(page.locator('[data-panel]')).toHaveCount(3);
    await page.getByTestId('view-overlay').click();
    await expect(page.locator('[data-panel]')).toHaveCount(1);

    // A different ordered pair must not be overlaid on q–p_d.
    await page.getByTestId('axis-param-y').selectOption('alpha');
    await page.getByTestId('go-button').click();
    await waitForScenarios(page, 4);
    await waitForSolutions(page);
    await page.getByTestId('view-overlay').click();
    await expect(page.locator('.conflict-banner')).toBeVisible();
    await expect(page.locator('[data-panel]')).toHaveCount(2);
    await page.getByTestId('view-side').click();
    await expect(page.locator('[data-panel]')).toHaveCount(4);
    await page.screenshot({ path: 'audit/generated/ui/side-by-side-different-pairs-1600x1200.png', fullPage: true });
    d = await debug(page);
    expect(d.panels).toHaveLength(4);
    expect(d.panels.filter((panel: any) => panel.xParam === 'q' && panel.yParam === 'pd')).toHaveLength(3);
    expect(d.panels.filter((panel: any) => panel.xParam === 'q' && panel.yParam === 'alpha')).toHaveLength(1);
    await expect(page.locator('.katex-error')).toHaveCount(0);

    await page.getByTestId('scenario-remove-S4').click();
    await waitForScenarios(page, 3);
    await expect(page.locator('[data-panel]')).toHaveCount(3);
  });

  test('marks lambda independent for a neutral lambda axis and shows an empty state', async ({ page }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await waitForScenarios(page, 1);
    await waitForSolutions(page);
    await page.getByTestId('axis-param-x').selectOption('lambda');
    await page.getByTestId('go-button').click();
    await waitForScenarios(page, 2);
    await waitForSolutions(page);
    const d = await debug(page);
    const neutralLegend = page.locator('[data-testid="legend-S2|neutral|0.12"]');
    await expect(neutralLegend).toContainText('λ-independent');
    await expect(neutralLegend).toBeVisible();
    const neutralPanel = d.panels.find((panel: any) => panel.xParam === 'lambda' && panel.yParam === 'pd');
    expect(neutralPanel).toBeTruthy();

    await page.getByTestId('axis-param-y').selectOption('alpha');
    await page.getByTestId('axis-y-min').fill('0.2');
    await page.getByTestId('axis-y-max').fill('0.8');
    await page.getByTestId('go-button').click();
    await waitForScenarios(page, 3);
    await waitForSolutions(page);
    const empty = await debug(page);
    const emptyPanel = empty.panels.find((panel: any) => panel.xParam === 'lambda' && panel.yParam === 'alpha');
    expect(emptyPanel).toBeTruthy();
    await expect(page.locator('[data-panel="overlay-lambda-alpha"]')).toContainText('No equality in this window');
    await page.screenshot({ path: 'audit/generated/ui/empty-lambda-alpha-1600x1200.png', fullPage: true });
  });

  test('rapid Go clicks stay consistent and warm p95 is below 500 ms', async ({ page }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await waitForScenarios(page, 1);
    await waitForSolutions(page);
    const targetCount = 9;
    for (let i = 1; i < targetCount; i += 1) {
      await page.getByTestId('go-button').click();
    }
    await waitForScenarios(page, targetCount);
    await waitForSolutions(page);
    const d = await debug(page);
    expect(d.scenarios).toHaveLength(targetCount);
    expect(d.solutions).toHaveLength(targetCount);
    expect(d.panels[0].curves).toHaveLength(targetCount);
    const p95 = d.perf.p95Ms;
    expect(p95).not.toBeNull();
    expect(p95).toBeLessThan(500);
    ensureDir('audit/generated/verification');
    writeFileSync('audit/generated/verification/go-timings.json', JSON.stringify({
      viewport: '1600x1200',
      scenarioCount: targetCount,
      samplesMs: d.perf.samples,
      p95Ms: p95,
      lastMs: d.perf.lastMs,
      workerMs: d.perf.workerMs,
      machine: d.perf.machine,
    }, null, 2));
  });

  test('hover tooltip, legend, and stored constants are real data (not placeholders)', async ({ page }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await waitForScenarios(page, 1);
    await waitForSolutions(page);
    await expect(page.locator('[data-testid="legend-S1|neutral|0.12"]')).toContainText('S1');
    await expect(page.locator('[data-testid="legend-S1|neutral|0.12"]')).toContainText('τ₀=0.12');

    await page.evaluate(() => window.scrollTo(0, 0));
    const svg = page.locator('[data-panel-svg]').first();
    const position = await svg.evaluate((element) => {
      const area = element.querySelector('clipPath rect')!;
      const x = Number(area.getAttribute('x')) + 0.8 * Number(area.getAttribute('width'));
      const y = Number(area.getAttribute('y')) + 0.2 * Number(area.getAttribute('height'));
      const point = new DOMPoint(x, y).matrixTransform((element as SVGSVGElement).getScreenCTM()!);
      return { x: point.x, y: point.y };
    });
    await page.mouse.move(position.x, position.y, { steps: 8 });
    const tooltip = page.getByTestId('chart-tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('S1');
    await expect(tooltip).toContainText('Risk-neutral');
    await expect(tooltip).toContainText('τ₀ = 0.12');
    const coordinates = (await tooltip.locator('.tooltip-grid > span').allTextContents()).slice(0, 2);
    for (const coordinate of coordinates) {
      expect(Number(coordinate.split('=')[1].trim().split(' ')[0])).toBeCloseTo(0.8, 2);
    }
    await page.screenshot({ path: 'audit/generated/ui/hover-tooltip-1600x1200.png', fullPage: false });

    await page.getByRole('button', { name: 'Inspect scenario S1' }).click();
    await expect(page.getByTestId('scenario-details')).toContainText('Snapshot value');
    await expect(page.getByTestId('scenario-details')).toContainText('0.12');
  });

  test('union view preserves stored windows and reversed axes are never merged silently', async ({ page }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await waitForScenarios(page, 1);
    await waitForSolutions(page);
    await page.getByTestId('axis-x-min').fill('0.4');
    await page.getByTestId('axis-x-max').fill('0.8');
    await page.getByTestId('go-button').click();
    await waitForScenarios(page, 2);
    await waitForSolutions(page);
    let d = await debug(page);
    expect(d.panels).toHaveLength(1);
    expect(d.panels[0].xWindow).toEqual({ min: 0, max: 1 });
    expect(d.panels[0].unionX).toBe(true);
    const s2Curve = d.panels[0].curves.find((curve: any) => curve.scenarioId === 'S2');
    expect(s2Curve).toBeTruthy();
    for (const branch of s2Curve.branches) {
      for (const point of branch.points) {
        expect(point.x).toBeGreaterThanOrEqual(0.4 - 1e-12);
        expect(point.x).toBeLessThanOrEqual(0.8 + 1e-12);
      }
    }
    await expect(page.locator('[data-panel]')).toContainText('Union axis view');

    await page.getByTestId('axis-param-y').selectOption('alpha');
    await page.getByTestId('axis-param-x').selectOption('pd');
    await page.getByTestId('axis-param-y').selectOption('q');
    await page.getByTestId('go-button').click();
    await waitForScenarios(page, 3);
    await waitForSolutions(page);
    await expect(page.locator('.conflict-banner')).toBeVisible();
    d = await debug(page);
    expect(d.panels).toHaveLength(2);
    expect(d.panels.map((panel: any) => `${panel.xParam}-${panel.yParam}`).sort()).toEqual(['pd-q', 'q-pd']);
    await page.getByTestId('view-side').click();
    await expect(page.locator('[data-panel]')).toHaveCount(3);
  });

  test('fits the chart, controls, and all equations on a single desktop screen', async ({ page }) => {
    for (const size of [
      { width: 1024, height: 768 }, { width: 1280, height: 720 },
      { width: 1366, height: 768 }, { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(size);
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await waitForScenarios(page, 1);
      await waitForSolutions(page);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByRole('heading', { name: 'Staleness Explorer' })).toHaveCount(0);
      const screen = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      }));
      expect(screen.width).toBeLessThanOrEqual(size.width + 1);
      expect(screen.height).toBeLessThanOrEqual(size.height + 1);
      await expect(page.getByTestId('go-button')).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('reset-draft')).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('source-status')).toBeInViewport({ ratio: 1 });
      const svgBounds = await page.locator('[data-panel-svg]').first().boundingBox();
      expect(svgBounds?.height).toBeGreaterThan(240);
      for (const id of ['eq16', 'eq19', 'eq10']) {
        const formula = page.locator('[data-formula-body="' + id + '"]');
        await expect(formula).toBeInViewport({ ratio: 1 });
        const info = await formula.evaluate((element) => ({
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
        }));
        expect(info.scrollWidth, id + ' at width ' + size.width).toBeLessThanOrEqual(info.clientWidth + 1);
        expect(info.scrollHeight).toBeLessThanOrEqual(info.clientHeight + 2);
      }
      if (size.width === 1280) {
        await page.screenshot({ path: 'audit/generated/ui/one-screen-1280x720.png' });
        await openFixedParameters(page);
        await expect(page.getByTestId('reset-draft')).toBeInViewport({ ratio: 1 });
        await expect(page.getByRole('heading', { name: 'Model equations' })).toBeInViewport({ ratio: 1 });
        const value = page.getByTestId('value-R');
        await value.fill('3');
        await value.scrollIntoViewIfNeeded();
        await expect(value).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: 'audit/generated/ui/one-screen-parameters-1280x720.png' });
        await value.press('Escape');
        await expect(value).toBeHidden();
      }
    }
  });

  test('splits RN and RA from one scenario without copying the scenario', async ({ page }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await waitForScenarios(page, 1);
    await waitForSolutions(page);
    await page.getByTestId('model-averse').check();
    await page.getByTestId('go-button').click();
    await waitForScenarios(page, 2);
    await waitForSolutions(page);
    await page.getByTestId('scenario-visibility-S1').click();
    await page.getByTestId('view-models').click();
    await expect(page.locator('[data-panel]')).toHaveCount(2);
    const legends = page.locator('[data-testid^="legend-S2|"]');
    await expect(legends).toHaveCount(2);
    await expect(page.locator('[data-testid="legend-S2|neutral|0.12"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="legend-S2|averse|0.12"]')).toHaveCount(1);
    await page.screenshot({ path: 'audit/generated/ui/model-split-1600x1200.png', fullPage: true });
  });

  test('full-area hatch is clipped to each scenario rectangle in a union overlay', async ({ page }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await waitForScenarios(page, 1);
    await waitForSolutions(page);
    await page.getByTestId('axis-param-y').selectOption('Tb');
    await page.getByTestId('axis-param-x').selectOption('S');
    await page.getByTestId('axis-x-min').fill('0.1');
    await page.getByTestId('axis-x-max').fill('0.9');
    await page.getByTestId('axis-y-min').fill('0.1');
    await page.getByTestId('axis-y-max').fill('1.8');
    await addTarget(page, '0');
    await page.locator('.target-chip[data-target="0.12"] button').click();
    await openFixedParameters(page);
    await page.getByTestId('value-B').fill('0');
    await page.getByTestId('value-Cop').fill('0.5');
    await page.getByTestId('value-R').fill('0.5');
    await page.getByTestId('value-ell').fill('0');
    await page.getByTestId('value-pd').fill('1');
    await page.getByTestId('go-button').click();
    await waitForScenarios(page, 2);
    await waitForSolutions(page);
    await page.getByTestId('scenario-visibility-S1').click();
    await page.getByTestId('axis-x-min').fill('1.1');
    await page.getByTestId('axis-x-max').fill('1.5');
    await page.getByTestId('axis-y-min').fill('0.4');
    await page.getByTestId('axis-y-max').fill('1.0');
    await page.getByTestId('go-button').click();
    await waitForScenarios(page, 3);
    await waitForSolutions(page);
    const rects = page.locator('[data-full-area-rect]');
    await expect(rects).toHaveCount(2);
    const s2 = await page.locator('[data-full-area-rect="S2"]').boundingBox();
    const s3 = await page.locator('[data-full-area-rect="S3"]').boundingBox();
    expect(s2).not.toBeNull();
    expect(s3).not.toBeNull();
    if (s2 && s3) {
      expect(s2.width).toBeGreaterThan(s3.width + 5);
      expect(s2.height).toBeGreaterThan(s3.height + 5);
    }
    await expect(page.locator('[data-panel]')).toContainText('Union axis view');
    await page.screenshot({ path: 'audit/generated/ui/full-area-clip-1600x1200.png', fullPage: true });
  });
});
