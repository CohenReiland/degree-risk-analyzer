# 10 — Term Offering Strategy

> **STATUS:** The implementation section below is fully built — default-assumed offerings with
> visible confidence badges, the offering editor with live recompute, and both scenario presets
> (Optimistic / Realistic). One of the "still worth trying" outreach items — ask other seniors —
> has now actually been done: a current NDSU CS student supplied real term-offering data (and one
> undocumented prereq edge, STAT 368 requiring STAT 367) for the courses in the three demo presets,
> layered in via `OFFERING_OVERRIDES`/`PREREQ_OVERRIDES` in `ndsu-cs-bs.dataset.ts` at
> `STUDENT_REPORTED`/`MEDIUM`. It changed the worked example below: CSCI 313 turned out to run both
> terms, so the real bottleneck is the STAT 367 (fall only) -> STAT 368 (spring only, requires 367)
> pair instead. Courses nobody could confirm are still left at the assumed/manual seed.

**Read this before building the risk model.** It changes what the product actually argues.

---

## The situation

Term offering data (which courses run in fall vs spring) is the core input to the risk model, and:

- The NDSU catalog does not publish it. Confirmed across the 2025-26 catalog, the program pages,
  and the archived bulletins.
- NDSU's schedule lives behind Campus Connection (PeopleSoft). Stateful postbacks, hostile to
  scraping, multi-day effort with a high chance of failure. **Not doing it.**
- The department's flow chart page is bot-blocked to automated fetching.
- Unlike many CourseLeaf schools, NDSU does not publish a semester-by-semester sample plan in the
  catalog. (University of Iowa does, for instance — same platform, different choice.)
- **You do not know the rotation either.** Which is the whole point.

## The reframe

The first instinct is to treat this as a data problem to solve before shipping. It is better
understood as **the exact thing the product is about**.

You are a senior computer science major at this university. You have been here four years. You do
not know which of your remaining courses are fall-only. That information determines whether you
graduate on time, and you cannot get it.

That is not a gap in the project. That is the finding.

## What this does to the pitch

**Weak version (needs data you don't have):**
> "Here's your NDSU degree risk analysis."

**Strong version (needs nothing):**
> "Here's your plan assuming every course runs both semesters. Now watch what happens if STAT 367
> is fall-only and its follow-up, STAT 368, needs it first." *[graduation jumps a full year]*
> "That one fact is worth about ten thousand dollars to me. My catalog doesn't publish it. My
> registrar has it in a database right now."

The second version is a **sensitivity analysis**, and it is a stronger product for four reasons:

1. It requires no data you cannot obtain, which removes the project's biggest schedule risk
2. It is honest, and it holds up if a judge asks "where did the offering data come from"
3. It indicts the information gap rather than papering over it, which is more interesting to an
   audience of college administrators than a well-executed planner would be
4. Several of the judges *can act on it*. Stellic's whole business is academic planning software
   for registrars. Telling that room "you have this data and students don't" is a better pitch than
   showing them a tool.

---

## Implementation

### Default state

Every course defaults to `['FALL','SPRING']`, `source: DEFAULT_ASSUMED`, `confidence: LOW`, and
renders with a visible badge. The app is transparent that this is an assumption, always.

Two courses come free from the catalog and should be marked `CATALOG_EXPLICIT` / `HIGH`:

- **CSCI 445** — "typically taken during the last spring semester prior to degree completion"
- **CSCI 489** — "typically taken during the last fall semester prior to degree completion"

These two alone are enough to demonstrate a real constraint with real provenance.

### The offering editor (promote to P0)

This was P1. It is now **the central interaction of the demo**, so it ships in P0.

Click any course → toggle Fall / Spring / Summer → the entire risk report recomputes live. Watch
the graph turn red and the graduation term slide.

Cheap to build (it is a signal write plus the existing `computed` chain) and it carries the entire
argument. With signals this is maybe 40 lines.

### Scenario presets

Two buttons that set offerings in bulk, so the video does not require clicking eight toggles:

| Preset | Effect |
| --- | --- |
| **Optimistic** | Everything runs both terms |
| **Realistic** | 300/400-level courses alternate; capstones locked per the catalog |

The gap between the two graduation dates is the headline number of the entire submission.

---

## Still worth trying (cheap, high upside)

Do these in the first week. Each is minutes of effort with a real chance of producing actual data.

1. **Email the department.** One short message to Deborah Kvittum or a CS advisor:
   > "Does the department publish a fall/spring course rotation for upper-level CSCI courses? I'm
   > building a prerequisite planning tool for a national student competition and I'd love to use
   > real offering data."

   Best case: you get a rotation sheet and the model becomes real. Worst case: **the reply itself
   is a quotable artifact for the write-up**, because "I asked and there isn't one" is evidence.
   Either outcome is a win. Send it this week.

2. **Ask other seniors.** Ten minutes in a group chat. "Anyone know which 400-levels are fall-only?"
   Whatever comes back gets tagged `STUDENT_REPORTED` / `MEDIUM`. Crowdsourcing is also a credible
   answer to "how would this scale," because it is how the data would actually get collected.

3. **Check Campus Connection's guest class search by hand.** No scraping — just look up the fall
   2026 CSCI listings manually and note what is absent. Twenty minutes, and absence from the fall
   schedule is decent evidence of spring-only.

Any data these produce upgrades confidence levels. **None of them block the build**, which is the
important property.

---

## Write-up framing

Aim for something close to:

> I'm a senior computer science major and I could not tell you which of my remaining courses are
> only offered in the fall. That single fact determines whether I graduate in May or the following
> May. My catalog doesn't publish it, my degree audit doesn't use it, and my registrar has had it
> in a database the entire time. Critical Path shows students exactly how much that missing
> information is costing them, and it is built to consume the real data the moment a school
> provides it.

That paragraph does more work than any feature, and it is true.
