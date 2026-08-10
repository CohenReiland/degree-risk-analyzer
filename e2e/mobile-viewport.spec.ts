import { test, expect } from '@playwright/test';

test('mobile viewport shows keystone list by default, stacked layout, no horizontal overflow', async ({
  page,
}) => {
  const viewport = page.viewportSize();
  expect(viewport?.width).toBeLessThan(900);

  await page.goto('/');

  // Default view = Keystone list (docs/06-ui-spec.md, "Accessibility and mobile").
  await expect(page.getByRole('heading', { name: 'Keystone courses' })).toBeVisible();

  // Layout is column-stacked below the 900px breakpoint (src/app/app.css), not the
  // >=900px row layout — verify the keystone list sits above, not beside, the tab panel.
  const keystoneBox = await page.locator('app-keystone-list').boundingBox();
  const secondaryBox = await page.locator('.secondary').boundingBox();
  expect(keystoneBox).not.toBeNull();
  expect(secondaryBox).not.toBeNull();
  expect(keystoneBox!.y + keystoneBox!.height).toBeLessThanOrEqual(secondaryBox!.y + 1);

  // Classic mobile-CSS bug class: assert no horizontal scroll at phone width.
  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(hasHorizontalOverflow).toBe(false);
});
