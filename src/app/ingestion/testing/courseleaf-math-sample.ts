/**
 * A small hand-written second-subject fixture, same real CourseLeaf markup shape as
 * courseleaf-sample.ts (COURSELEAF_SAMPLE_HTML, the CSCI fixture) but for MATH — used by
 * catalog-import-store.spec.ts's multi-subject import tests. Includes MATH 129 (the exact course
 * id a real CSCI import's auto-detect failed to validate against before multi-subject import
 * existed) and, deliberately, a course whose Prereq: text is byte-for-byte identical to CSCI 160's
 * in the CSCI fixture — not realistic content, just a controlled way to assert the shared
 * parse-cache instance sees that string once even though it comes from two different subjects.
 */
export const COURSELEAF_MATH_SAMPLE_HTML = `
<div class="courseblock">
<p class="courseblocktitle"><strong>MATH&nbsp;103.  College Algebra.  3 Credits.</strong></p>
<p class="courseblockdesc">
Functions and graphs, exponential and logarithmic functions, systems of equations, and an introduction to matrices.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>MATH&nbsp;129.  Elementary Statistics.  3 Credits.</strong></p>
<p class="courseblockdesc">
Descriptive statistics, probability, sampling distributions, estimation, and hypothesis testing for one and two populations. Prereq: MATH 103 or equivalent placement.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>MATH&nbsp;165.  Calculus I.  4 Credits.</strong></p>
<p class="courseblockdesc">
Limits, continuity, derivatives, and an introduction to integrals, with applications.
Prereq: <a href="/search/?P=MATH%20105" title="MATH&nbsp;105" class="bubblelink code" onclick="return showCourse(this, 'MATH 105');">MATH&nbsp;105</a> or higher, or <a href="/search/?P=CSCI%20159" title="CSCI&nbsp;159" class="bubblelink code" onclick="return showCourse(this, 'CSCI 159');">CSCI&nbsp;159</a>.<br>
</p>
</div>
`;
