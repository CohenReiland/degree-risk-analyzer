import { test, expect } from '@playwright/test';

const PRESETS = ['Sophomore, First Year Done', 'Junior Held Up by a Stats Course', 'Transfer, Junior Standing'];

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

  // The school switcher and the lazy-loaded @defer catalog-import dialog — opening these must not
  // throw, whether or not a real school is ever imported (see e2e/catalog-import.spec.ts for the
  // mocked full-import flow).
  await page.getByRole('button', { name: /NDSU Computer Science/ }).click();
  await page.getByRole('button', { name: 'Add a school from its catalog URL…' }).click();
  await expect(page.getByRole('dialog', { name: 'Add a school' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Add a school' })).not.toBeVisible();

  expect(errors, `console errors:\n${errors.join('\n')}`).toEqual([]);
});
