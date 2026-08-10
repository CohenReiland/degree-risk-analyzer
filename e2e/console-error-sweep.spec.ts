import { test, expect } from '@playwright/test';

const PRESETS = ['Sophomore, on track', 'Junior who failed a gate course', 'Transfer, junior standing'];

const TABS = ['Graph', 'Plan', 'Courses', 'X-ray'];

test('app produces zero console errors across all presets and tabs', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await expect(page.getByText('Critical Path', { exact: true })).toBeVisible();

  for (const name of PRESETS) {
    await page.getByRole('button', { name }).click();
  }

  for (const name of TABS) {
    await page.getByRole('tab', { name }).click();
    // Let async rendering (Cytoscape's dagre layout, etc.) settle before moving to the next tab.
    await page.waitForTimeout(300);
  }

  expect(errors, `console errors:\n${errors.join('\n')}`).toEqual([]);
});
