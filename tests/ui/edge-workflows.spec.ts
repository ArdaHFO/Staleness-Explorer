import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ScenarioSnapshot } from '../../src/model/scenario';
import type { CurveResult } from '../../src/model/solver';
import { transpose } from '../fixtures/fix-review-v2';
import { crossing, crossingGeometry } from '../fixtures/crossing-lines';
import { openFixedParameters } from './helpers';

const baseline = process.env.STALENESS_EXPLORER_BASELINE === '1';
const review = 'audit/generated/ui';
const phase = baseline ? 'before' : 'after';

async function plotCrossing(page: Page, scenario: ScenarioSnapshot, label: string) {
  await page.goto('/');
  await page.getByTestId('axis-param-x').selectOption(scenario.xParam);
  await page.getByTestId('axis-param-y').selectOption(scenario.yParam);
  for (const [axis, window] of [['x', scenario.xWindow], ['y', scenario.yWindow]] as const) {
    await page.getByTestId('axis-' + axis + '-min').fill(String(window.min));
    await page.getByTestId('axis-' + axis + '-max').fill(String(window.max));
  }
  await page.getByTestId('model-averse').check();
  await page.getByTestId('model-neutral').uncheck();
  await openFixedParameters(page);
  for (const param of ['pd', 'q', 'lambda', 'Cop', 'R', 'ell'] as const) {
    await page.getByTestId('value-' + param).fill(String(scenario.constants[param]));
  }
  await page.getByTestId('target-input').fill('0.125');
  await page.getByTestId('target-add').click();
  await page.getByRole('button', { name: 'Remove target 0.12', exact: true }).click();
  await page.getByTestId('go-button').click();
  const layer = page.locator('[data-curve-key="S2|averse|0.125"]');
  await expect(layer).toHaveCount(1);
  await page.getByTestId('scenario-visibility-S1').click();

  const data = await layer.evaluate((element) => {
    const debug = (window as any).__STALENESS_DEBUG__;
    const snapshot: ScenarioSnapshot = debug.scenarios.find(({ id }: ScenarioSnapshot) => id === 'S2');
    const curve: CurveResult = debug.solutions.find(([id]: [string]) => id === 'S2')[1].curves[0];
    const svg = element.closest('svg')!;
    const clip = svg.querySelector('clipPath rect')!;
    const left = Number(clip.getAttribute('x'));
    const top = Number(clip.getAttribute('y'));
    const width = Number(clip.getAttribute('width'));
    const height = Number(clip.getAttribute('height'));
    const rendered = Array.from(element.querySelectorAll('path[data-branch-id]')).map((path) => {
      const coordinates = path.getAttribute('d')!.split(/[ML]/).slice(1).map((part) => {
        const [px, py] = part.trim().split(/\s+/).map(Number);
        return {
          x: curve.xWindow.min + ((px - left) / width) * (curve.xWindow.max - curve.xWindow.min),
          y: curve.yWindow.max - ((py - top) / height) * (curve.yWindow.max - curve.yWindow.min),
        };
      });
      return { id: path.getAttribute('data-branch-id'), coordinates };
    });
    return { snapshot, curve, rendered, svg: new XMLSerializer().serializeToString(svg) };
  });
  const file = 'crossing-' + phase + '-' + label;
  mkdirSync(review, { recursive: true });
  const { svg, ...exported } = data;
  writeFileSync(join(review, file + '.json'), JSON.stringify(exported, null, 2));
  writeFileSync(join(review, file + '.svg'), svg);
  await page.locator('article[data-panel]').filter({ has: layer }).screenshot({ path: join(review, file + '.png') });
  return exported;
}

test('renders complete crossing lines in both axis orders and clips to the chosen B window', async ({ page }) => {
  const zoomed = { ...crossing, yWindow: { min: 0.5, max: 2 } };
  const fixtures = [
    { s: crossing, label: 'alpha-B', clipped: false },
    { s: transpose(crossing), label: 'B-alpha', clipped: false },
    { s: zoomed, label: 'vertical-only', clipped: true },
    { s: transpose(zoomed), label: 'vertical-only-transposed', clipped: true },
  ];
  const results = [];
  for (const input of fixtures) results.push({ ...input, data: await plotCrossing(page, input.s, input.label) });
  for (const { s, clipped, data } of results) {
    const forward = s.xParam === 'alpha';
    const raw = crossingGeometry(data.curve.branches.map(({ points }) => points), forward);
    const svg = crossingGeometry(data.rendered.map(({ coordinates }) => coordinates), forward, 5e-5);
    expect(svg.coveredCuts).toEqual(clipped ? [false, false] : [true, true]);
    expect(svg.coveredCuts).toEqual(raw.coveredCuts);
    expect(raw.horizontal).toHaveLength(clipped ? 0 : 1);
    expect(raw.vertical).toHaveLength(1);
    expect(svg.horizontal).toHaveLength(raw.horizontal.length);
    expect(svg.vertical).toHaveLength(1);
    if (!clipped) {
      expect(svg.horizontal[0][0].alpha).toBeCloseTo(0, 4);
      expect(svg.horizontal[0].at(-1)?.alpha).toBeCloseTo(1, 4);
    }
    expect(svg.vertical[0][0].B).toBeCloseTo(clipped ? 0.5 : 0, 4);
    expect(svg.vertical[0].at(-1)?.B).toBeCloseTo(2, 4);
    expect(data.rendered.map(({ id }) => id)).toEqual(data.curve.branches.map(({ id }) => id));
  }
});

test('accepts distinct near-one ages in one scenario and rejects an equivalent decimal spelling', async ({ page }) => {
  await page.goto('/');
  const input = page.getByTestId('target-input');
  const addTarget = page.getByTestId('target-add');
  const ages = ['0.99999999999', '0.9999999999905'];
  for (const age of ages) {
    await input.fill(age);
    await addTarget.click();
  }
  const chips = page.getByTestId('target-chips');
  const outcomes = {
    visible: await chips.innerText(),
    error: await page.getByTestId('target-error').allTextContents(),
  };
  mkdirSync(review, { recursive: true });
  writeFileSync(join(review, 'targets-' + phase + '.json'), JSON.stringify(outcomes, null, 2));
  for (const age of ages) await expect(chips.getByText('τ₀=' + age, { exact: true })).toBeVisible();

  await input.fill('0.120');
  await addTarget.click();
  await expect(page.getByTestId('target-error')).toContainText('already');
  await expect(chips.locator('.target-chip')).toHaveCount(3);
  await page.getByTestId('go-button').click();
  for (const age of ages) {
    await expect(page.getByTestId('legend-S2|neutral|' + age)).toContainText('τ₀=' + age);
  }
  const saved = await page.evaluate(() => (window as any).__STALENESS_DEBUG__.scenarios.find(({ id }: ScenarioSnapshot) => id === 'S2').targets);
  expect(saved).toEqual([0.12, ...ages.map(Number)]);
});

test('keeps the chart and common controls easy to reach on desktop and mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  const setup = page.getByRole('region', { name: 'Chart controls' });
  const workspace = page.getByRole('region', { name: 'Chart workspace' });
  const fixedParameters = page.getByTestId('fixed-parameters');
  const ransomInput = page.getByTestId('value-R');
  const plot = page.locator('[data-panel-svg]');
  await expect(page.locator('[data-curve-key="S1|neutral|0.12"] path[data-branch-id]')).toBeVisible();
  expect((await workspace.boundingBox())!.x).toBeGreaterThan((await setup.boundingBox())!.x);
  expect((await workspace.boundingBox())!.y).toBe((await setup.boundingBox())!.y);
  await expect(ransomInput).toBeHidden();
  await expect(page.getByRole('button', { name: 'Add scenario', exact: true })).toBeVisible();

  mkdirSync(review, { recursive: true });
  await page.screenshot({ path: join(review, 'workbench-desktop.png'), fullPage: true });

  await fixedParameters.locator('summary').focus();
  await page.keyboard.press('Enter');
  await ransomInput.fill('0.4');
  await fixedParameters.locator('summary').click();
  await expect(ransomInput).toBeHidden();
  await page.getByTestId('go-button').click();
  await expect(page.getByTestId('scenario-select-S2')).toBeVisible();
  await expect(page.getByTestId('update-selected')).toHaveText('Update S2');
  const ransoms = await page.evaluate(() =>
    (window as any).__STALENESS_DEBUG__.scenarios.map((scenario: ScenarioSnapshot) => scenario.constants.R),
  );
  expect(ransoms[0]).not.toBe(ransoms[1]);
  expect(ransoms[1]).toBe(0.4);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(plot).toHaveAttribute('viewBox', '0 0 410 360');
  const size = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(size.page).toBeLessThanOrEqual(size.viewport + 1);
  const chartBounds = await plot.boundingBox();
  expect(chartBounds?.width).toBeGreaterThan(300);
  for (const id of ['eq16', 'eq19', 'eq10']) {
    const formula = page.locator('[data-formula-body="' + id + '"]');
    const spacing = await formula.evaluate((element) => {
      const row = element.querySelector('.katex-html')!;
      const end = Array.from(row.querySelectorAll(':scope > .base')).at(-1)!.getBoundingClientRect().right;
      const tag = row.querySelector(':scope > .tag')!.getBoundingClientRect().left;
      return tag - end;
    });
    expect(spacing).toBeGreaterThan(5);
  }
  expect((await workspace.boundingBox())!.y).toBeGreaterThan((await setup.boundingBox())!.y);
  await page.screenshot({ path: join(review, 'workbench-mobile.png'), fullPage: true });
  await page.getByRole('link', { name: 'Model equations' }).click();
  await expect(page).toHaveURL(/#model-equations$/);
  await expect(page.getByRole('heading', { name: 'Model equations' })).toBeInViewport();
});
