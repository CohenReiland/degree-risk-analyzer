/**
 * Real CourseLeaf markup, captured live from NDSU's CSCI course-description page
 * (https://catalog.ndsu.edu/course-catalog/descriptions/csci/) on 2026-08-10 — the same site
 * docs/04-parser-spec.md's hand-transcribed seed (ndsu-csci-courses.json) is drawn from. Used only
 * by extract-courses.spec.ts (excluded from the app build, same convention as
 * engine/testing/ndsu-fixture.ts). A contiguous run of 12 blocks (CSCI 105 through 194) plus four
 * hand-picked edge cases appended after it: a coreq-only course (227), a cross-listed course (277),
 * a course with both a prereq and a dual-listing (403), and that course's graduate twin (603).
 */
export const COURSELEAF_SAMPLE_HTML = `
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;105.  Introduction to Cybersecurity.  3 Credits.</strong></p>
<p class="courseblockdesc">
This course provides the foundation for understanding key issues faced and measures associated with protecting computer systems, networks, and information assets from cyber threats. Students also gain knowledge of the social, legal, ethical, and privacy implications of cybersecurity.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;114.  Computer Applications.  3 Credits.</strong></p>
<p class="courseblockdesc">
General introduction to computer concepts, operating systems, the internet, word processing, spreadsheets, database management, and presentation software. Credit awarded only for <a href="/search/?P=CSCI%20114" title="CSCI&nbsp;114" class="bubblelink code" onclick="return showCourse(this, 'CSCI 114');">CSCI&nbsp;114</a> or CSCI/MIS/TL 116, not both.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;121.  Artificial Intelligence for Everyone.  3 Credits.</strong></p>
<p class="courseblockdesc">
This course provides an introductory overview of Artificial Intelligence (AI), covering fundamental concepts, techniques, and applications. Students will explore the history of AI, key algorithms, and current trends in the field. The course is designed to be accessible to students from various disciplines, requiring no prior knowledge of AI. By the end of the course, students will have a foundational understanding of AI and its impact on society.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;122.  Visual BASIC.  3 Credits.</strong></p>
<p class="courseblockdesc">
Introduction to programming in the BASIC/Visual BASIC language.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;159.  Computer Science Problem Solving.  3 Credits.</strong></p>
<p class="courseblockdesc">
Computer-based problem solving techniques are introduced in the context of the Internet, including web-site development. Programming concepts, data structures and algorithms, as well as modeling techniques are discussed.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;160.  Computer Science I.  4 Credits.</strong></p>
<p class="courseblockdesc">
Introduction to computer science including problem solving, algorithm development, and structured programming in a high-level language. Emphasis on design, coding, testing, and documentation of programs using accepted standards of style. Prereq: <a href="/search/?P=MATH%20105" title="MATH&nbsp;105" class="bubblelink code" onclick="return showCourse(this, 'MATH 105');">MATH&nbsp;105</a> or higher, or <a href="/search/?P=CSCI%20159" title="CSCI&nbsp;159" class="bubblelink code" onclick="return showCourse(this, 'CSCI 159');">CSCI&nbsp;159</a>.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;161.  Computer Science II.  4 Credits.</strong></p>
<p class="courseblockdesc">
Building on experience in at least one programming language, this course emphasizes data structures and their related algorithms.&nbsp; Linear, hierarchical and graph data structures will be examined along with sorting algorithms.&nbsp; Analysis of algorithm performance will be explored.
Prereq: <a href="/search/?P=CSCI%20160" title="CSCI&nbsp;160" class="bubblelink code" onclick="return showCourse(this, 'CSCI 160');">CSCI&nbsp;160</a> or <a href="/search/?P=CSCI%20228" title="CSCI&nbsp;228" class="bubblelink code" onclick="return showCourse(this, 'CSCI 228');">CSCI&nbsp;228</a> or <a href="/search/?P=ECE%20173" title="ECE&nbsp;173" class="bubblelink code" onclick="return showCourse(this, 'ECE 173');">ECE&nbsp;173</a>.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;170.  Social Impacts of Artificial Intelligence.  3 Credits.</strong></p>
<p class="courseblockdesc">
Introduction to social impacts of artificial intelligence, including on privacy, fairness, intellectual property, crime, and doomsday scenarios. The course is intended for a broad audience and does not have technical prerequisites.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;172.  Intermediate Visual BASIC.  3 Credits.</strong></p>
<p class="courseblockdesc">
Elements of Visual Basic for those with previous programming background. Topics include fundamental constructs, Active X controls, file processing, database management, and SQL. Prereq: one semester/experience in any programming language.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;177.  Introduction to Information Technology.  3 Credits.</strong></p>
<p class="courseblockdesc">
Introduction to basic concepts of information technology, including hardware and software. The course provides an overview of computing, storage, networking, and security topics.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;189.  Skills for Academic Success.  1 Credit.</strong></p>
<p class="courseblockdesc">
This course is designed to ease the transition for new students at NDSU.&nbsp; Students will learn skills and techniques used by successful college students.  In addition to introducing the students to campus resources and governance, topics will include study techniques, time management, test taking, note taking, goal setting, wellness, stress management, and career orientation.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;194.  Individual Study.  1-5 Credits.</strong></p>
<p class="courseblockdesc">
Direct study allowing an individual student under faculty supervision to undertake selected, independent work in topics of special interest. Requires departmental approval.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;227.  Computing Fundamentals in Python I.  3 Credits.</strong></p>
<p class="courseblockdesc">
Introduction to programming concepts, with focus on flow control, basic data structures, and functions. The course is the first in a three-course sequence using the Python programming language.
Coreq: <a href="/search/?P=MATH%20103" title="MATH&nbsp;103" class="bubblelink code" onclick="return showCourse(this, 'MATH 103');">MATH&nbsp;103</a> or <a href="/search/?P=MATH%20107" title="MATH&nbsp;107" class="bubblelink code" onclick="return showCourse(this, 'MATH 107');">MATH&nbsp;107</a>.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;277.  Introduction to UNIX.  3 Credits.</strong></p>
<p class="courseblockdesc">
This course introduces students to the UNIX operating system environment. Topics include basic UNIX commands, operating system installation and administration, application installation, use of alternative shells, web servers, and system security. Cross-listed with MIS 277.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;403.  Defensive Cybersecurity.  3 Credits.</strong></p>
<p class="courseblockdesc">
This course will cover the design, development and testing of network and software systems for defending computer systems and networks.  Key areas of focus will be the development of secure software, software and software system decision making to ensure security and the use of software systems to protect and detect intrusions into computer networks.
Prereq: <a href="/search/?P=CSCI%20305" title="CSCI&nbsp;305" class="bubblelink code" onclick="return showCourse(this, 'CSCI 305');">CSCI&nbsp;305</a> and <a href="/search/?P=CSCI%20359" title="CSCI&nbsp;359" class="bubblelink code" onclick="return showCourse(this, 'CSCI 359');">CSCI&nbsp;359</a>.
Dual-listing: <a href="/search/?P=CSCI%20603" title="CSCI&nbsp;603" class="bubblelink code" onclick="return showCourse(this, 'CSCI 603');">CSCI&nbsp;603</a>.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>CSCI&nbsp;603.  Defensive Cybersecurity.  3 Credits.</strong></p>
<p class="courseblockdesc">
This course will cover the design, development and testing of network and software systems for defending computer systems and networks.  Key areas of focus will be the development of secure software, software and software system decision making to ensure security and the use of software systems to protect and detect intrusions into computer networks.
Dual-listing: <a href="/search/?P=CSCI%20403" title="CSCI&nbsp;403" class="bubblelink code" onclick="return showCourse(this, 'CSCI 403');">CSCI&nbsp;403</a>.<br>
</p>
</div>
`;

/**
 * A second, real CourseLeaf markup shape — captured live from Colorado Mesa University's CSCI
 * course-description page (https://catalog.coloradomesa.edu/course-descriptions/csci/) on
 * 2026-08-17 — used to confirm extract-courses.ts generalizes beyond NDSU's specific template
 * rather than having quietly overfit to it. Differs from COURSELEAF_SAMPLE_HTML above in three
 * ways real schools vary on: an extra "noindent" class appended to courseblocktitle/courseblockdesc,
 * a period-free title line ("CSCI 100 Title 3 Credits" instead of "CSCI 100. Title. 3 Credits."),
 * and "Prerequisites:" (plural) rendered as its own sibling courseblockextra paragraph rather than
 * inline within courseblockdesc.
 */
export const COURSELEAF_ALT_TEMPLATE_SAMPLE_HTML = `
<div class="courseblock">
<p class="courseblocktitle noindent">		<strong>CSCI&nbsp;100 Computers In Our Society <span class="credits">3 Credits</span></strong>	</p>
<p class="courseblockdesc noindent">		Impact of computers on society and individuals; purpose and use of software integrated systems.	</p>
<p class="courseblockextra noindent">			<strong>Essential Learning Categories:</strong> Social and Behavioral Sciences		</p>
</div>
<div class="courseblock">
<p class="courseblocktitle noindent">		<strong>CSCI&nbsp;110 Beginning Programming with Python <span class="credits">3 Credits</span></strong>	</p>
<p class="courseblockdesc noindent">		Introduction to programming using the Python language.	</p>
<p class="courseblockextra noindent">			<strong>Prerequisites:</strong>  <a href="/search/?P=MATH%20110" title="MATH&nbsp;110" class="bubblelink code" onclick="return showCourse(this, 'MATH 110');">MATH&nbsp;110</a> or higher (may be taken concurrently).		</p>
</div>
`;

/**
 * A third real CourseLeaf markup shape — captured live from the University of Idaho's CS
 * course-description page (https://catalog.uidaho.edu/courses/cs/) on 2026-08-17. Parenthesized,
 * lowercase credits at the end of the title line ("Title (N credits)") instead of NDSU's/Colorado
 * Mesa's trailing "N Credits"/"N Credits.", 4-digit course numbers (which must NOT trip the
 * 600+ "graduate-level" heuristic — that convention is NDSU's own 3-digit numbering, not universal),
 * and a repeatability flag right after the course number for one course ("CS 2040 (s) Special
 * Topics (1-16 credits, max 99)").
 */
export const COURSELEAF_PARENS_CREDITS_SAMPLE_HTML = `
<div class="courseblock">
<p class="courseblocktitle noindent"><strong>CS&nbsp;1112 Computational Thinking and Problem Solving (3 credits)</strong></p>
<p class="courseblockdesc noindent">Introductory problem solving. Prereqs: MATH 1080 with a grade of C or better.</p>
</div>
<div class="courseblock">
<p class="courseblocktitle noindent"><strong>CS&nbsp;2040 (s) Special Topics (1-16 credits, max 99)</strong></p>
<p class="courseblockdesc noindent">Individual study in topics of special interest.</p>
</div>
`;

/**
 * A fourth real CourseLeaf markup shape — captured live from Oklahoma State University's CS
 * course-description page (https://catalog.okstate.edu/courses/cs/) on 2026-08-17, found while
 * validating requirements-first ingestion against several real schools. Two things no other sample
 * above has: the course code is its own `<a class="bubblelink code">` link *inside* the title
 * paragraph rather than plain text, and — the real gap — the title line carries no credit figure at
 * all ("CS 1003 Computer Proficiency", full stop); credits instead live in their own
 * "Credit hours: N" courseblockextra paragraph, one of several label/value metadata paragraphs this
 * template renders per course (Contact hours, Levels, Schedule types, Department/School, ...).
 * Prerequisites are also a courseblockextra paragraph here, same as Colorado Mesa's shape, but this
 * school interleaves it *before* courseblockdesc in document order rather than after — included via
 * CS 1103 below (whose title also carries a parenthetical flag, "(Q)", that must not be mistaken for
 * TITLE_RE_PARENS's parenthesized-credits shape).
 */
export const COURSELEAF_NO_TITLE_CREDITS_SAMPLE_HTML = `
<div class="courseblock">
<p class="courseblocktitle noindent"><strong><a href="/search/?P=CS%201003" title="CS 1003" class="bubblelink code" onclick="return showCourse(this, 'CS 1003');">CS 1003</a> Computer Proficiency</strong></p>
<p class="courseblockdesc noindent"><strong>Description: </strong>Introduces students to the fundamental concepts of computing in a way that is accessible and engaging for non-computer science majors.</p><p class="courseblockextra noindent"><strong>Credit hours: </strong>3</p><p class="courseblockextra noindent"><strong>Levels: </strong>Undergraduate</p>
</div>
<div class="courseblock">
<p class="courseblocktitle noindent"><strong><a href="/search/?P=CS%201103" title="CS 1103" class="bubblelink code" onclick="return showCourse(this, 'CS 1103');">CS 1103</a> Computer Programming (Q)</strong></p>
<p class="courseblockextra noindent"><strong>Prerequisites: </strong> <a href="/search/?P=MATH%201513" title="MATH 1513" class="bubblelink code" onclick="return showCourse(this, 'MATH 1513');">MATH 1513</a> or higher, each with a grade of &quot;C&quot; or better.
</p><p class="courseblockdesc noindent"><strong>Description: </strong>Introduction to computer programming using a high-level computer language, including subprograms and arrays.
</p><p class="courseblockextra noindent"><strong>Credit hours: </strong>3</p><p class="courseblockextra noindent"><strong>Levels: </strong>Undergraduate</p>
</div>
`;

/**
 * A fifth real CourseLeaf markup shape — captured live from Utah Tech University's NURS
 * course-description page (https://catalog.utahtech.edu/courses/nurs/) on 2026-08-20, found while
 * importing the Nursing (Pre-Licensure) BS. Otherwise NDSU's own period-delimited title shape
 * ("Subject Number.  Title.  N Unit."), but the unit word itself is "Hour(s)" instead of "Credit(s)"
 * — a real CourseLeaf credit-unit convention, not a typo, and singular for a 1-unit course exactly
 * the way NDSU singularizes "1 Credit." (see the sibling single-credit test above).
 */
export const COURSELEAF_HOURS_CREDITS_SAMPLE_HTML = `
<div class="courseblock">
<p class="courseblocktitle"><strong>NURS&nbsp;1001.  FYE: Nursing.  1 Hour.</strong></p>
<p class="courseblockdesc">
A First Year Experience course designed to help entering freshmen and transfer students with 0-24 credits majoring in nursing adapt to college life and become integrated into Utah Tech University.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle"><strong>NURS&nbsp;2010.  Health Assessment.  3 Hours.</strong></p>
<p class="courseblockdesc">
Prereq: NURS 1001 with a grade of "C" or better.<br>
</p>
</div>
`;

/**
 * A sixth real CourseLeaf markup shape — captured live from Sacramento State's EEE
 * course-description page (https://catalog.csus.edu/courses-a-z/eee/) on 2026-08-20, found while
 * importing the BS in Electrical and Electronic Engineering. Two things no other sample above has:
 * "Unit(s)" as the credit-unit word (title and credits are separate <span> children of the same
 * <strong>, but that's transparent to htmlToText's tag-stripping), and 2-digit course numbers
 * ("EEE 64") — every other school found so far uses 3 or 4 digits.
 */
export const COURSELEAF_UNITS_2DIGIT_SAMPLE_HTML = `
<div class="courseblock">
<p class="courseblocktitle noindent"><strong class="clearfix"><span class="title">EEE&nbsp;64.     Introduction to Logic Design. </span><span class="credits">4 Units</span>
</strong></p>
<p class="courseblockextra noindent"><strong><span class="prereq-label">Prerequisite(s): </span></strong>CSC 15 or CSC 25 or ENGR 50 </p>
<p class="courseblockdesc">Covers logic gates, binary number system, conversion between number systems.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle noindent"><strong class="clearfix"><span class="title">EEE&nbsp;64P.     Peer-Assisted Learning EEE 64. </span><span class="credits">1 Unit</span>
</strong></p>
<p class="courseblockdesc">Peer-facilitated study group for EEE 64.<br>
</p>
</div>
`;

/**
 * A seventh real CourseLeaf markup shape — Sacramento State's own "Units" template (same shape as
 * COURSELEAF_UNITS_2DIGIT_SAMPLE_HTML above) applied to two of that catalog's 1-digit course
 * numbers, "ENGR 1" and "CHEM 1E" — found while cross-checking the EEE major's course set against
 * its own depth-area elective lists (both are real referenced courses the 2-digit-only extractor
 * still silently dropped). Same markup shape already verified for EEE 64/64P, so this fixture
 * exists only to pin the digit-count widening itself, not a new template.
 */
export const COURSELEAF_UNITS_1DIGIT_SAMPLE_HTML = `
<div class="courseblock">
<p class="courseblocktitle noindent"><strong class="clearfix"><span class="title">ENGR&nbsp;1.     Introduction to Engineering. </span><span class="credits">1 Unit</span>
</strong></p>
<p class="courseblockdesc">Introduction to the engineering profession and design process.<br>
</p>
</div>
<div class="courseblock">
<p class="courseblocktitle noindent"><strong class="clearfix"><span class="title">CHEM&nbsp;1E.     General Chemistry for Engineering. </span><span class="credits">4 Units</span>
</strong></p>
<p class="courseblockdesc">Chemical principles for engineering majors.<br>
</p>
</div>
`;
