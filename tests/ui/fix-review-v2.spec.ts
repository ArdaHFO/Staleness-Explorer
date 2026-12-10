import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cases, nearPdOneReference, observeTangent, smallRansom, tangentReference } from '../fixtures/fix-review-v2';
import { PARAM_ORDER } from '../../src/model/params';
import type { CurveResult } from '../../src/model/solver';
import { openFixedParameters } from './helpers';

const evidence = 'audit/generated/ui';
const curveKey = (s: typeof cases.tangent) => 'S2|' + s.models[0] + '|' + s.targets[0];

async function submit(page: Page, s: typeof cases.tangent) {
  await page.getByTestId('axis-param-x').selectOption(s.xParam);
  await page.getByTestId('axis-param-y').selectOption(s.yParam);
  await page.getByTestId('axis-x-min').fill(String(s.xWindow.min));
  await page.getByTestId('axis-x-max').fill(String(s.xWindow.max));
  await page.getByTestId('axis-y-min').fill(String(s.yWindow.min));
  await page.getByTestId('axis-y-max').fill(String(s.yWindow.max));
  await openFixedParameters(page);
  if (s.constants.R < 0.001) {
    await page.locator('.param-row[data-param="R"] .range-toggle').click();
    await page.getByTestId('range-R-min').fill(String(s.constants.R / 2));
  }
  if (s.models[0] === 'averse') {
    await page.getByTestId('model-averse').check();
    await page.getByTestId('model-neutral').uncheck();
  }
  for (const id of PARAM_ORDER) {
    if (id === s.xParam || id === s.yParam || (id === 'lambda' && s.models[0] === 'neutral')) continue;
    await page.getByTestId('value-' + id).fill(String(s.constants[id]));
  }
  if (s.targets[0] !== 0.12) {
    await page.getByTestId('target-input').fill(String(s.targets[0]));
    await page.getByTestId('target-add').click();
    await page.getByRole('button', { name: 'Remove target 0.12', exact: true }).click();
  }
  await page.getByTestId('go-button').click();
  const layer = page.locator('[data-curve-key="' + curveKey(s) + '"]');
  await expect(layer).toHaveCount(1);
  return { layer, panel: page.locator('article[data-panel]').filter({ has: layer }) };
}

async function capture(page: Page, s: typeof cases.tangent, label: string) {
  const panel = page.locator('article[data-panel]').filter({ has: page.locator('[data-curve-key="' + curveKey(s) + '"]') });
  const svg = panel.locator('[data-panel-svg]');
  mkdirSync(evidence, { recursive: true });
  await panel.screenshot({ path: join(evidence, label + '.png') });
  const vector = await svg.evaluate((element) => {
    const copy = element.cloneNode(true) as SVGSVGElement;
    const originals = [element, ...Array.from(element.querySelectorAll('*'))];
    const clones = [copy, ...Array.from(copy.querySelectorAll('*'))];
    for (let i = 0; i < originals.length; i += 1) {
      const css = getComputedStyle(originals[i]);
      for (const property of ['font-family', 'font-size', 'font-weight', 'fill']) {
        (clones[i] as SVGElement).style.setProperty(property, css.getPropertyValue(property));
      }
    }
    return new XMLSerializer().serializeToString(copy);
  });
  const data = await page.evaluate((key) => {
    const debug = (window as any).__STALENESS_DEBUG__;
    const [id, model, target] = key.split('|');
    const scenario = debug.scenarios.find((snapshot: { id: string }) => snapshot.id === id);
    const curve = debug.solutions.find(([scenarioId]: [string]) => scenarioId === id)[1].curves
      .find((layer: CurveResult) => layer.model === model && layer.target === Number(target));
    return { scenario, curve };
  }, curveKey(s));
  writeFileSync(join(evidence, label + '.svg'), vector);
  writeFileSync(join(evidence, label + '.json'), JSON.stringify(data, null, 2));
  return data.curve as CurveResult;
}

test('B: both SVG paths join the R–q tangent in the full view and at zoom', async ({ page }) => {
  for (const [label, s] of [
    ['v2-B-R-q-full', cases.tangent],
    ['v2-B-R-q-zoom', { ...cases.tangent, xWindow: { min: 0.06045, max: 0.061 }, yWindow: { min: 0.86, max: 0.91 } }],
  ] as const) {
    await page.goto('/');
    const { layer } = await submit(page, s);
    const paths = layer.locator('path[data-branch-kind="curve"]');
    await expect(paths).toHaveCount(2);
    await expect(layer.locator('[data-tangent-point]')).toHaveCount(1);
    const commands = await paths.evaluateAll((elements) => elements.map((el) => el.getAttribute('d')?.split(' L ')[0]));
    expect(commands[0]).toBe(commands[1]);
    const curve = await capture(page, s, label);
    expect(curve.tangentPoints[0].x).toBeCloseTo(tangentReference.R, 13);
    const crossings = observeTangent(curve).crossings;
    expect(crossings).toHaveLength(2);
    for (let i = 0; i < crossings.length; i += 1) expect(crossings[i]).toBeCloseTo(tangentReference.screenQ[i], 6);
  }
});

test('B: a tangent-only window draws one point', async ({ page }) => {
  await page.goto('/');
  const { layer } = await submit(page, cases.tangentOnly);
  await expect(layer.locator('[data-branch-kind="point"]')).toHaveCount(1);
  await expect(layer.locator('path')).toHaveCount(0);
  await capture(page, cases.tangentOnly, 'v2-B-tangent-only');
});

test('C: shows the correct decision for empty pay-first and direct-restoration windows', async ({ page }) => {
  for (const [label, s, message] of [
    ['v2-C-pay-first', cases.payThroughout, 'Pay-first throughout the selected window.'],
    ['v2-C-direct', cases.directThroughout, 'Direct restoration throughout the selected window.'],
    ['v2-C-inconclusive', cases.mixedSignWithoutEquality, 'No equality inside the selected window.'],
  ] as const) {
    await page.goto('/');
    const { layer, panel } = await submit(page, s);
    await page.getByTestId('scenario-visibility-S1').click();
    await expect(layer).toHaveAttribute('data-status', 'empty');
    await expect(panel.getByText(message, { exact: true })).toBeVisible();
    await capture(page, s, label);
  }
});

test('D: no paths or full-area hatching for the small positive ransoms', async ({ page }) => {
  for (const ransom of [5e-10, 2e-13, 5e-14]) {
    const s = smallRansom(ransom);
    await page.goto('/');
    const { layer, panel } = await submit(page, s);
    await expect(layer).toHaveAttribute('data-status', 'empty');
    await expect(layer.locator('[data-branch-kind]')).toHaveCount(0);
    await expect(panel.getByText('Direct restoration throughout the selected window.', { exact: true })).toBeVisible();
    await expect(panel.getByText(/Equality holds throughout the highlighted/)).toHaveCount(0);
    await capture(page, s, 'v2-D-' + ransom);
  }
});

test('E: an interior p_d root near 1 remains visible and the chart data retain its precision', async ({ page }) => {
  const s = { ...cases.nearPdOne, yWindow: { min: 0.999999999999, max: 1 } };
  await page.goto('/');
  const { layer, panel } = await submit(page, s);
  await page.getByTestId('scenario-visibility-S1').click();
  await expect(layer.locator('path[data-branch-kind="curve"]')).toHaveCount(1);
  await expect(panel).toContainText('R=0.9999998');
  const ticks = panel.locator('.chart-tick').filter({ hasText: /^1 −/ });
  expect(await ticks.count()).toBeGreaterThan(0);
  const title = await panel.locator('text.chart-axis-label[transform]').boundingBox();
  for (const tick of await ticks.all()) {
    expect((await tick.boundingBox())!.x).toBeGreaterThan(title!.x + title!.width);
  }
  const curve = await capture(page, s, 'v2-E-near-pd-one');
  const points = curve.branches[0].points;
  expect(points[0]).toEqual({ x: 0, y: nearPdOneReference });
  expect(points.at(-1)).toEqual({ x: 1, y: nearPdOneReference });
  expect(points.every(({ y }) => y < 1)).toBe(true);
});

test('PDF status never claims a live verification from a bundled historical result', async ({ page }) => {
  await page.route('**/api/source-status', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/source-status.json', (route) => route.fulfill({
    json: { status: 'verified', actualSha256: 'historical-build-hash', expectedSha256: 'reference-hash' },
  }));
  await page.goto('/');
  await expect(page.getByTestId('source-status')).toContainText('Source PDF unavailable');
  await expect(page.getByTestId('source-status')).toHaveAttribute('title', /build-time status/);
});
