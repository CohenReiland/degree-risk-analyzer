import { test, expect, type Route } from '@playwright/test';

import { COURSELEAF_SAMPLE_HTML } from '../src/app/ingestion/testing/courseleaf-sample';
import { COURSELEAF_MATH_SAMPLE_HTML } from '../src/app/ingestion/testing/courseleaf-math-sample';
import { COURSELEAF_MAJOR_TABLE_HTML } from '../src/app/ingestion/testing/courseleaf-program-sample';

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
  await page.getByRole('button', { name: 'Or start from a course catalog instead' }).click();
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
  await page.getByRole('button', { name: 'Or start from a course catalog instead' }).click();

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
  await page.getByRole('button', { name: 'Or start from a course catalog instead' }).click();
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

test('multi-subject import: adding a second subject lets auto-detect validate a cross-subject requirement', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await mockRelays(page);

  const mathUrl = 'https://catalog.example.edu/course-catalog/descriptions/math/';
  const curriculumUrl = 'https://catalog.example.edu/curriculum/undergraduate/computer-science-bs/';
  await page.route('**/api/fetch-catalog**', (route: Route) => {
    const requested = new URL(route.request().url()).searchParams.get('url') ?? '';
    if (requested === mathUrl) return route.fulfill({ status: 200, contentType: 'text/plain', body: COURSELEAF_MATH_SAMPLE_HTML });
    if (requested === curriculumUrl) return route.fulfill({ status: 200, contentType: 'text/plain', body: '<html>no requirement tables here</html>' });
    return route.fulfill({ status: 200, contentType: 'text/plain', body: COURSELEAF_SAMPLE_HTML });
  });

  await page.route('**/api/parse-program', async (route: Route) => {
    const program = {
      id: 'example-csci',
      institution: 'Example University',
      name: 'Computer Science',
      catalogYear: '2025-2026',
      degreeType: 'B.S.',
      minTotalCredits: 120,
      // This is the actual reported bug: MATH 129 only exists once the math subject is imported too.
      requirements: [{ kind: 'COURSE', course: 'CSCI 160' }, { kind: 'COURSE', course: 'MATH 129' }],
    };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: JSON.stringify(program) }) });
  });

  await page.goto('/');
  await page.getByRole('button', { name: /NDSU Computer Science/ }).click();
  await page.getByRole('button', { name: 'Add a school from its catalog URL…' }).click();

  await expect(page.getByRole('dialog', { name: 'Add a school' })).toBeVisible();
  await page.getByRole('button', { name: 'Or start from a course catalog instead' }).click();
  await page.getByPlaceholder('https://catalog.yourschool.edu/course-catalog/descriptions/csci/').fill(
    'https://catalog.example.edu/course-catalog/descriptions/csci/',
  );
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'Build the degree requirements' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/courses found under CSCI\./)).toBeVisible();

  await page.getByPlaceholder('https://catalog.yourschool.edu/course-catalog/descriptions/math/').fill(mathUrl);
  await page.getByRole('button', { name: 'Add subject' }).click();

  await expect(page.getByText(/courses found under CSCI, MATH\./)).toBeVisible({ timeout: 15_000 });

  await page.getByPlaceholder('https://catalog.yourschool.edu/curriculum/undergraduate/your-program/').fill(curriculumUrl);
  await page.getByRole('button', { name: 'Try auto-detect' }).click();

  await expect(page.getByText('Example University — Computer Science (B.S.)')).toBeVisible({ timeout: 15_000 });

  expect(errors, `console errors:\n${errors.join('\n')}`).toEqual([]);
});

test('add-subject rejects a URL from a different domain inline, without a network call', async ({ page }) => {
  await mockRelays(page);
  let fetchCallCount = 0;
  await page.route('**/api/fetch-catalog**', (route: Route) => {
    fetchCallCount++;
    return route.fulfill({ status: 200, contentType: 'text/plain', body: COURSELEAF_SAMPLE_HTML });
  });

  await page.goto('/');
  await page.getByRole('button', { name: /NDSU Computer Science/ }).click();
  await page.getByRole('button', { name: 'Add a school from its catalog URL…' }).click();
  await page.getByRole('button', { name: 'Or start from a course catalog instead' }).click();
  await page.getByPlaceholder('https://catalog.yourschool.edu/course-catalog/descriptions/csci/').fill(
    'https://catalog.example.edu/course-catalog/descriptions/csci/',
  );
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Build the degree requirements' })).toBeVisible({ timeout: 15_000 });

  const callsBefore = fetchCallCount;
  await page.getByPlaceholder('https://catalog.yourschool.edu/course-catalog/descriptions/math/').fill(
    'https://catalog.otherschool.edu/course-catalog/descriptions/math/',
  );
  await page.getByRole('button', { name: 'Add subject' }).click();

  await expect(page.getByText(/different school/)).toBeVisible();
  expect(fetchCallCount).toBe(callsBefore);
});

test('requirements-first import: pasting a curriculum URL auto-discovers and imports every subject it needs', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await mockRelays(page);

  const curriculumUrl = 'https://catalog.example.edu/curriculum/undergraduate/computer-science-bs/';
  const mathUrl = 'https://catalog.example.edu/course-catalog/descriptions/math/';
  const statUrl = 'https://catalog.example.edu/course-catalog/descriptions/stat/';
  // COURSELEAF_MAJOR_TABLE_HTML (a real captured NDSU curriculum table) references CSCI, MATH, and
  // STAT course ids, so discovery should fetch all three subject catalogs below without the user
  // typing any of these URLs in by hand.
  const statSampleHtml = `
<div class="courseblock">
<p class="courseblocktitle"><strong>STAT&nbsp;330.  Introductory Statistics.  3 Credits.</strong></p>
<p class="courseblockdesc">
An introduction to statistical methods, including estimation and hypothesis testing.<br>
</p>
</div>
`;

  // Subject discovery guesses 3 URL shapes per subject (subject-page-url.ts) and stops at the first
  // one that returns courses, so these need to match by subject regardless of which shape the app
  // tries first — a fallback that returns real course data for ANY unmatched URL would let the
  // wrong (earlier-tried) shape "succeed" with the wrong subject's content before the app ever
  // reaches the shape this test cares about.
  await page.route('**/api/fetch-catalog**', (route: Route) => {
    const requested = new URL(route.request().url()).searchParams.get('url') ?? '';
    if (requested === curriculumUrl) return route.fulfill({ status: 200, contentType: 'text/plain', body: COURSELEAF_MAJOR_TABLE_HTML });
    if (/\/csci\/$/.test(requested)) return route.fulfill({ status: 200, contentType: 'text/plain', body: COURSELEAF_SAMPLE_HTML });
    if (/\/math\/$/.test(requested)) return route.fulfill({ status: 200, contentType: 'text/plain', body: COURSELEAF_MATH_SAMPLE_HTML });
    if (/\/stat\/$/.test(requested)) return route.fulfill({ status: 200, contentType: 'text/plain', body: statSampleHtml });
    return route.fulfill({ status: 200, contentType: 'text/plain', body: '<html>no courses here</html>' });
  });

  await page.route('**/api/parse-program', async (route: Route) => {
    const program = {
      id: 'example-csci',
      institution: 'Example University',
      name: 'Computer Science',
      catalogYear: '2025-2026',
      degreeType: 'B.S.',
      minTotalCredits: 120,
      requirements: [
        { kind: 'COURSE', course: 'CSCI 160' },
        { kind: 'COURSE', course: 'MATH 165' },
        { kind: 'COURSE', course: 'STAT 330' },
      ],
    };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: JSON.stringify(program) }) });
  });

  await page.goto('/');
  await page.getByRole('button', { name: /NDSU Computer Science/ }).click();
  await page.getByRole('button', { name: 'Add a school from its catalog URL…' }).click();

  await expect(page.getByRole('dialog', { name: 'Add a school' })).toBeVisible();
  await page.getByPlaceholder('https://catalog.yourschool.edu/curriculum/undergraduate/your-program/').fill(curriculumUrl);
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByText(/courses found under CSCI, MATH, STAT\./)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Example University — Computer Science (B.S.)')).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Import this school' }).click();

  await expect(page.getByRole('dialog', { name: 'Add a school' })).not.toBeVisible();
  await expect(page.getByRole('button', { name: /Example University Computer Science/ })).toBeVisible();
  await expect(page.getByText('Imported Example University Computer Science', { exact: false })).toBeVisible();

  expect(errors, `console errors:\n${errors.join('\n')}`).toEqual([]);
});

test('requirements-first import: a subject that fails to auto-import can be added manually, clearing the banner and finishing automatically', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await mockRelays(page);

  const curriculumUrl = 'https://catalog.example.edu/curriculum/undergraduate/computer-science-bs/';
  const mathUrl = 'https://catalog.example.edu/course-catalog/descriptions/math/';
  const statUrl = 'https://catalog.example.edu/course-catalog/descriptions/stat/';
  const statSampleHtml = `
<div class="courseblock">
<p class="courseblocktitle"><strong>STAT&nbsp;330.  Introductory Statistics.  3 Credits.</strong></p>
<p class="courseblockdesc">
An introduction to statistical methods, including estimation and hypothesis testing.<br>
</p>
</div>
`;

  // STAT's guessed URL doesn't have any courses on it the first time (the reported bug's trigger —
  // a subject discovery guess that lands on the wrong page), then succeeds once the user adds the
  // right URL manually below. A 200 with no course blocks, not an HTTP error status, so this stays
  // a clean app-level failure — an actual non-2xx response logs its own browser-level "Failed to
  // load resource" console message that has nothing to do with app correctness.
  let statShouldFail = true;
  // Same subject-based matching as the test above — and here every STAT URL shape (not just the one
  // exact statUrl) must fail while statShouldFail is true, since discovery exhausts all 3 guessed
  // shapes before giving up on a subject; the manual "Add subject" retry later in this test submits
  // the exact statUrl too, so it's covered by the same regex once statShouldFail flips to false.
  await page.route('**/api/fetch-catalog**', (route: Route) => {
    const requested = new URL(route.request().url()).searchParams.get('url') ?? '';
    if (requested === curriculumUrl) return route.fulfill({ status: 200, contentType: 'text/plain', body: COURSELEAF_MAJOR_TABLE_HTML });
    if (/\/csci\/$/.test(requested)) return route.fulfill({ status: 200, contentType: 'text/plain', body: COURSELEAF_SAMPLE_HTML });
    if (/\/math\/$/.test(requested)) return route.fulfill({ status: 200, contentType: 'text/plain', body: COURSELEAF_MATH_SAMPLE_HTML });
    if (/\/stat\/$/.test(requested)) {
      if (statShouldFail) return route.fulfill({ status: 200, contentType: 'text/plain', body: '<html>no courses here</html>' });
      return route.fulfill({ status: 200, contentType: 'text/plain', body: statSampleHtml });
    }
    return route.fulfill({ status: 200, contentType: 'text/plain', body: '<html>no courses here</html>' });
  });

  await page.route('**/api/parse-program', async (route: Route) => {
    const program = {
      id: 'example-csci',
      institution: 'Example University',
      name: 'Computer Science',
      catalogYear: '2025-2026',
      degreeType: 'B.S.',
      minTotalCredits: 120,
      // References a STAT course, so auto-detect keeps failing (unknown course id) for as long as
      // STAT hasn't imported yet — exactly what makes the picker fall back to manual entry.
      requirements: [
        { kind: 'COURSE', course: 'CSCI 160' },
        { kind: 'COURSE', course: 'MATH 165' },
        { kind: 'COURSE', course: 'STAT 330' },
      ],
    };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: JSON.stringify(program) }) });
  });

  await page.goto('/');
  await page.getByRole('button', { name: /NDSU Computer Science/ }).click();
  await page.getByRole('button', { name: 'Add a school from its catalog URL…' }).click();

  await expect(page.getByRole('dialog', { name: 'Add a school' })).toBeVisible();
  await page.getByPlaceholder('https://catalog.yourschool.edu/curriculum/undergraduate/your-program/').fill(curriculumUrl);
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByText(/Couldn't automatically import: STAT/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/courses found under CSCI, MATH\./)).toBeVisible();

  statShouldFail = false;
  await page.getByPlaceholder('https://catalog.yourschool.edu/course-catalog/descriptions/math/').fill(statUrl);
  await page.getByRole('button', { name: 'Add subject' }).click();

  // The stale banner is gone and the dialog jumped straight to REVIEW on its own — no manual
  // picker work, no "Try auto-detect" click needed.
  await expect(page.getByText(/Couldn't automatically import/)).not.toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Example University — Computer Science (B.S.)')).toBeVisible({ timeout: 20_000 });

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
