import { expect, test } from '@playwright/test';
import type { ScenarioSnapshot } from '../../src/model/scenario';
import { openFixedParameters } from './helpers';

test('keeps curve tooltips readable near either chart edge', async ({ page }, testInfo) => {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    // End the curve at the right boundary of the chart instead of at p_d = 1.
    await page.getByTestId('axis-x-max').fill('0.88');
    await page.getByTestId('go-button').click();
    await page.getByTestId('scenario-visibility-S1').click();
    const plot = page.locator('.chart-wrap').filter({ has: page.locator('[data-curve-key="S2|neutral|0.12"]') });
    const path = plot.locator('path[data-branch-id]').first();
    await expect(path).toBeVisible();
    await path.scrollIntoViewIfNeeded();
    for (const distance of [0.995, 0.02]) {
      const cursor = await path.evaluate((element: SVGPathElement, fraction) => {
        const point = element.getPointAtLength(fraction * element.getTotalLength());
        const position = new DOMPoint(point.x, point.y).matrixTransform(element.getScreenCTM()!);
        return { x: position.x, y: position.y };
      }, distance);
      await page.mouse.move(cursor.x, cursor.y);
      const tooltip = plot.getByTestId('chart-tooltip');
      await expect(tooltip).toContainText('Risk-neutral');
      await expect(tooltip).toContainText('τ₀ = 0.12');
      const size = await tooltip.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const chart = element.parentElement!.getBoundingClientRect();
        return {
          width: bounds.width,
          leftMargin: bounds.left - chart.left,
          rightMargin: chart.right - bounds.right,
          topMargin: bounds.top - chart.top,
          bottomMargin: chart.bottom - bounds.bottom,
          extraWidth: element.scrollWidth - element.clientWidth,
        };
      });
      expect(size.width, 'Tooltip text should not be squeezed into a few characters per line').toBeGreaterThan(110);
      expect(Math.min(size.leftMargin, size.rightMargin, size.topMargin, size.bottomMargin)).toBeGreaterThanOrEqual(0);
      expect(size.extraWidth).toBeLessThanOrEqual(1);
      if (distance > 0.9) {
        await plot.screenshot({ path: testInfo.outputPath('right-edge-' + viewport.width + '.png') });
      }
    }
  }
});

test('uses hundredths on sliders and saves an exact typed value outside the slider range', async ({ page }) => {
  await page.goto('/');
  await openFixedParameters(page);
  const slider = page.getByTestId('slider-R');
  const value = page.getByTestId('value-R');
  await expect(slider).toHaveAttribute('step', '0.01');
  await slider.press('Home');
  await expect(value).toHaveValue('0.01');
  await slider.press('ArrowRight');
  await expect(value).toHaveValue('0.02');

  await value.fill('0.4');
  const range = page.locator('[data-param="R"]').getByRole('button', { name: 'Range' });
  await range.click();
  const min = page.getByTestId('range-R-min');
  const max = page.getByTestId('range-R-max');
  await min.fill('0.135');
  await max.fill('0.907');
  await slider.press('Home');
  await expect(value).toHaveValue('0.14');
  await slider.press('End');
  await expect(value).toHaveValue('0.9');
  await min.fill('0.001');
  await max.fill('0.009');
  await expect(slider).toBeDisabled();

  const exact = '0.000456789';
  await value.fill(exact);
  await page.getByTestId('go-button').click();
  await expect(page.getByTestId('scenario-select-S2')).toBeVisible();
  const stored = await page.evaluate(() =>
    (window as any).__STALENESS_DEBUG__.scenarios.find(({ id }: ScenarioSnapshot) => id === 'S2').constants.R,
  );
  expect(stored).toBe(Number(exact));
  await page.getByTestId('load-selected').click();
  await expect(value).toHaveValue(exact);

  await page.getByTestId('reset-draft').click();
  await expect(value).toHaveValue('0.35');
});
