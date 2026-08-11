import { test, expect, type Route } from '@playwright/test';

import { COURSELEAF_SAMPLE_HTML } from '../src/app/ingestion/testing/courseleaf-sample';

/**
 * Full "Add a school" flow, driven entirely through page.route mocks of /api/fetch-catalog and
 * /api/parse-prereqs — no local dev API, no real network call, no Claude spend. Uses the same
 * COURSELEAF_SAMPLE_HTML fixture as catalog-import-store.spec.ts (real, captured NDSU markup) so
 * this exercises the identical extraction/parsing code path as a live import, just against a
 * different (fake) URL and a stubbed relay.
 */
async function mockRelays(page: import('@playwright/test').Page): Promise<void> {
  await page.route('**/api/fetch-catalog**', (route: Route) =>
    route.fulfill({ status: 200, contentType: 'text/plain', body: COURSELEAF_SAMPLE_HTML }),
  );

  await page.route('**/api/parse-prereqs', async (route: Route) => {
    const { inputs } = route.request().postDataJSON() as { inputs: string[] };
    const items = inputs.map((input) => ({ input, tree: { kind: 'NARRATIVE', text: input }, ambiguous: false }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: JSON.stringify(items) }) });
  });
}

test('importing a school end to end: URL -> build requirements -> switches active school', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await mockRelays(page);

  await page.goto('/');
  await expect(page.getByText('Critical Path', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: /NDSU Computer Science/ }).click();
  await page.getByRole('button', { name: 'Add a school from its catalog URL…' }).click();

  await expect(page.getByRole('dialog', { name: 'Add a school' })).toBeVisible();
  await page.getByPlaceholder('https://catalog.yourschool.edu/course-catalog/descriptions/csci/').fill(
    'https://catalog.example.edu/course-catalog/descriptions/csci/',
  );
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'Build the degree requirements' })).toBeVisible({ timeout: 15_000 });

  await page.getByLabel('Institution').fill('Example University');
  await page.getByLabel('Program name').fill('Computer Science');
  const buildButton = page.getByRole('button', { name: 'Build program' });
  await expect(buildButton).toBeEnabled();
  await buildButton.click();

  await expect(page.getByText('Example University — Computer Science (B.S.)')).toBeVisible();
  await page.getByRole('button', { name: 'Import this school' }).click();

  await expect(page.getByRole('dialog', { name: 'Add a school' })).not.toBeVisible();
  await expect(page.getByRole('button', { name: /Example University Computer Science/ })).toBeVisible();
  await expect(page.getByText('Imported Example University Computer Science', { exact: false })).toBeVisible();

  expect(errors, `console errors:\n${errors.join('\n')}`).toEqual([]);
});

test('rejects a non-CourseLeaf URL inline without touching the network', async ({ page }) => {
  let relayHit = false;
  await page.route('**/api/fetch-catalog**', (route: Route) => {
    relayHit = true;
    return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
  });

  await page.goto('/');
  await page.getByRole('button', { name: /NDSU Computer Science/ }).click();
  await page.getByRole('button', { name: 'Add a school from its catalog URL…' }).click();

  await page.getByPlaceholder('https://catalog.yourschool.edu/course-catalog/descriptions/csci/').fill('https://example.com/not-a-catalog');
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('alert')).toContainText('CourseLeaf');
  expect(relayHit).toBe(false);
});

test('auto-detect falls back to the raw-HTML path when the requirements page has no recognizable table', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await mockRelays(page);

  // Curriculum URL returns HTML with no sc_courselist table at all; the course-description URL
  // still returns the normal fixture — same route matcher, branching on the requested URL.
  const curriculumUrl = 'https://catalog.example.edu/curriculum/undergraduate/computer-science-bs/';
  await page.route('**/api/fetch-catalog**', (route: Route) => {
    const requested = new URL(route.request().url()).searchParams.get('url') ?? '';
    const body = requested === curriculumUrl ? '<html><body>no requirement tables here</body></html>' : COURSELEAF_SAMPLE_HTML;
    return route.fulfill({ status: 200, contentType: 'text/plain', body });
  });

  let parseProgramPayload: unknown;
  await page.route('**/api/parse-program', async (route: Route) => {
    parseProgramPayload = route.request().postDataJSON();
    const program = {
      id: 'example-csci',
      institution: 'Example University',
      name: 'Computer Science',
      catalogYear: '2025-2026',
      degreeType: 'B.S.',
      minTotalCredits: 120,
      requirements: [{ kind: 'COURSE', course: 'CSCI 160' }],
    };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: JSON.stringify(program) }) });
  });

  await page.goto('/');
  await page.getByRole('button', { name: /NDSU Computer Science/ }).click();
  await page.getByRole('button', { name: 'Add a school from its catalog URL…' }).click();

  await expect(page.getByRole('dialog', { name: 'Add a school' })).toBeVisible();
  await page.getByPlaceholder('https://catalog.yourschool.edu/course-catalog/descriptions/csci/').fill(
    'https://catalog.example.edu/course-catalog/descriptions/csci/',
  );
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'Build the degree requirements' })).toBeVisible({ timeout: 15_000 });

  await page.getByPlaceholder('https://catalog.yourschool.edu/curriculum/undergraduate/your-program/').fill(curriculumUrl);
  await page.getByRole('button', { name: 'Try auto-detect' }).click();

  await expect(page.getByText('Example University — Computer Science (B.S.)')).toBeVisible({ timeout: 15_000 });

  // Proves the raw-HTML fallback fired (an `html` field), not the deterministic-rows path.
  expect(parseProgramPayload).toHaveProperty('html');
  expect(parseProgramPayload).not.toHaveProperty('rows');

  expect(errors, `console errors:\n${errors.join('\n')}`).toEqual([]);
});

test('Escape closes the dialog without importing anything', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /NDSU Computer Science/ }).click();
  await page.getByRole('button', { name: 'Add a school from its catalog URL…' }).click();
  await expect(page.getByRole('dialog', { name: 'Add a school' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Add a school' })).not.toBeVisible();
  await expect(page.getByRole('button', { name: /NDSU Computer Science/ })).toBeVisible();
});
