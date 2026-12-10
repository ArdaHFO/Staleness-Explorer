import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PARAM_ORDER } from '../../src/model/params';
import type { CurveResult } from '../../src/model/solver';
import { transpose } from '../fixtures/fix-review-v2';
import { lobe, nearAges, roundedNearQOne, v3Cases } from '../fixtures/fix-review-v3';
import { openFixedParameters } from './helpers';

type Scenario = typeof v3Cases.wide;
const output = 'audit/generated/ui';
const phase = process.env.STALENESS_EXPLORER_V3_BASELINE === '1' ? 'before' : 'after';
const key = (s: Scenario, id = 'S2') => [id, s.models[0], s.targets[0]].join('|');
const layerFor = (page: Page, id: string) => page.locator('[data-curve-key="' + id + '"]');

async function addTarget(page: Page, target: number) {
  await page.getByTestId('target-input').fill(String(target));
  await page.getByTestId('target-add').click();
}

async function submit(page: Page, s: Scenario, id = 'S2') {
  const x = page.getByTestId('axis-param-x');
  const y = page.getByTestId('axis-param-y');
  if (s.xParam === await y.inputValue()) {
    const currentX = await x.inputValue();
    const available = PARAM_ORDER.find((axis) => axis !== currentX && axis !== s.xParam);
    await y.selectOption(available!);
  }
  await x.selectOption(s.xParam);
  await y.selectOption(s.yParam);
  await page.getByTestId('axis-x-min').fill(String(s.xWindow.min));
  await page.getByTestId('axis-x-max').fill(String(s.xWindow.max));
  await page.getByTestId('axis-y-min').fill(String(s.yWindow.min));
  await page.getByTestId('axis-y-max').fill(String(s.yWindow.max));
  await page.getByTestId('model-averse').check();
  await page.getByTestId('model-neutral').uncheck();
  await openFixedParameters(page);
  for (const axis of PARAM_ORDER) {
    if (axis !== s.xParam && axis !== s.yParam) await page.getByTestId('value-' + axis).fill(String(s.constants[axis]));
  }
  if (s.targets[0] !== 0.12) {
    await addTarget(page, s.targets[0]);
    await page.getByRole('button', { name: 'Remove target 0.12', exact: true }).click();
  }
  await page.getByTestId('go-button').click();
  await expect(layerFor(page, key(s, id))).toHaveCount(1);
}

async function capture(page: Page, name: string, curveKeys: string[]) {
  const panel = page.locator('article[data-panel]').filter({ has: layerFor(page, curveKeys[0]) });
  const svg = panel.locator('[data-panel-svg]');
  const file = 'v3-' + phase + '-' + name;
  mkdirSync(output, { recursive: true });
  await panel.screenshot({ path: join(output, file + '.png') });
  const vector = await svg.evaluate((element) => {
    const copy = element.cloneNode(true) as SVGSVGElement;
    const originals = [element, ...Array.from(element.querySelectorAll('*'))];
    const clones = [copy, ...Array.from(copy.querySelectorAll('*'))];
    originals.forEach((original, i) => {
      const css = getComputedStyle(original);
      for (const property of ['font-family', 'font-size', 'font-weight', 'fill']) {
        (clones[i] as SVGElement).style.setProperty(property, css.getPropertyValue(property));
      }
    });
    return new XMLSerializer().serializeToString(copy);
  });
  const data = await page.evaluate((keys) => {
    const debug = (window as any).__STALENESS_DEBUG__;
    return keys.map((id) => {
      const [scenarioId, model, target] = id.split('|');
      const scenario = debug.scenarios.find((snapshot: { id: string }) => snapshot.id === scenarioId);
      const curve: CurveResult = debug.solutions.find(([storedId]: [string]) => storedId === scenarioId)[1].curves
        .find((layer: CurveResult) => layer.model === model && layer.target === Number(target));
      const layer = document.querySelector('[data-curve-key="' + id + '"]')!;
      const legend = Array.from(document.querySelectorAll('[data-testid^="legend-"]'))
        .find((item) => item.getAttribute('data-testid') === 'legend-' + id)?.textContent;
      return {
        scenario, curve, legend,
        svgPaths: layer.querySelectorAll('path[data-branch-kind="curve"]').length,
        svgPoints: layer.querySelectorAll('[data-branch-kind="point"]').length,
        svgTangencies: layer.querySelectorAll('[data-tangent-point]').length,
      };
    });
  }, curveKeys);
  writeFileSync(join(output, file + '.svg'), vector);
  writeFileSync(join(output, file + '.json'), JSON.stringify(data, null, 2));
  return data;
}

async function runView(page: Page, name: string, scenario: Scenario) {
  await page.goto('/');
  await submit(page, scenario);
  await page.getByTestId('scenario-visibility-S1').click();
  const [data] = await capture(page, name, [key(scenario)]);
  return data;
}

function readQpd(curve: CurveResult, point: { x: number; y: number }) {
  return curve.xParam === 'q' ? point : { x: point.y, y: point.x };
}

test('v3.1 wide, zoomed and transposed views draw the same clipped branch', async ({ page }) => {
  const results = [];
  for (const [name, s] of [
    ['wide', v3Cases.wide], ['zoomed', v3Cases.narrow],
    ['wide-transposed', transpose(v3Cases.wide)], ['zoomed-transposed', transpose(v3Cases.narrow)],
  ] as const) {
    results.push(await runView(page, name, s));
  }
  await page.goto('/');
  await submit(page, v3Cases.wide);
  await page.getByTestId('scenario-visibility-S1').click();
  await submit(page, v3Cases.narrow, 'S3');
  await page.getByTestId('view-side').click();
  await expect(page.locator('article[data-panel]')).toHaveCount(2);
  await page.getByTestId('workspace').screenshot({ path: join(output, 'v3-' + phase + '-wide-vs-zoomed.png') });
  for (const data of results) {
    expect(data.svgPaths).toBe(1);
    expect(data.curve.branches).toHaveLength(1);
    const points = data.curve.branches[0].points;
    const first = readQpd(data.curve, points[0]);
    const last = readQpd(data.curve, points.at(-1)!);
    expect(first.x).toBeCloseTo(lobe.start, 11);
    expect(first.y).toBeCloseTo(0.8, 14);
    expect(last.x).toBeCloseTo(lobe.end, 11);
    expect(last.y).toBeCloseTo(0.8, 14);
  }
});

test('v3.1 a contact with the lower viewport edge draws a single SVG point', async ({ page }) => {
  const results = [
    await runView(page, 'edge-contact', v3Cases.touching),
    await runView(page, 'edge-contact-transposed', transpose(v3Cases.touching)),
  ];
  for (const data of results) {
    expect(data.svgPaths).toBe(0);
    expect(data.svgPoints).toBe(1);
    expect(data.curve.branches).toHaveLength(1);
    const p = readQpd(data.curve, data.curve.branches[0].points[0]);
    expect(p.x).toBeCloseTo(0.8, 13);
    expect(p.y).toBeCloseTo(0.5, 14);
  }
});

test('v3.2 the q root just below one is drawn across the full mu window', async ({ page }) => {
  const data = await runView(page, 'near-q-one', v3Cases.nearQOne);
  expect(data.svgPaths).toBe(1);
  const points = data.curve.branches[0].points;
  expect(points[0]).toEqual({ x: 0, y: roundedNearQOne });
  expect(points.at(-1)).toEqual({ x: 5, y: roundedNearQOne });
  expect(points.every(({ y }) => y < 1)).toBe(true);
});

test('v3.3 a larger overlay window cannot reveal another scenario’s hidden tangent', async ({ page }) => {
  await page.goto('/');
  await submit(page, v3Cases.overlay);
  await page.getByTestId('scenario-visibility-S1').click();
  await submit(page, v3Cases.overlayWide, 'S3');
  const [hidden, shown] = await capture(page, 'overlay', [key(v3Cases.overlay), key(v3Cases.overlayWide, 'S3')]);
  expect(hidden.svgPaths).toBe(0);
  expect(hidden.svgTangencies).toBe(0);
  expect(hidden.curve.tangentPoints).toEqual([]);
  expect(hidden.legend).toContain('empty');
  expect(shown.svgTangencies).toBe(1);
  expect(shown.curve.tangentPoints).toHaveLength(1);
  expect(shown.legend).toContain('2 branches');
});

test('v3.4 keeps near-one targets distinct in the data, legend and edit controls', async ({ page }) => {
  await page.goto('/');
  for (const target of [0.13, 0.14, ...nearAges]) await addTarget(page, target);
  await page.getByTestId('go-button').click();
  await expect(layerFor(page, 'S2|neutral|' + nearAges[0])).toHaveCount(1);
  await page.getByTestId('scenario-visibility-S1').click();
  const allTargets = [0.12, 0.13, 0.14, ...nearAges];
  const data = await capture(page, 'targets', allTargets.map((target) => 'S2|neutral|' + target));
  expect(data.map(({ curve }) => curve.target)).toEqual(allTargets);
  expect(data.map(({ legend }) => /\u03c4\u2080=[^\s]+/.exec(legend ?? '')?.[0])).toEqual(allTargets.map((age) => 'τ₀=' + age));
  for (const target of nearAges) {
    await expect(page.getByRole('button', { name: 'Remove target ' + target, exact: true })).toBeVisible();
  }
});
