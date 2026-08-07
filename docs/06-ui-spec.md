# 06 — UI Spec

> **STATUS:** All P0 regions (header, graph, keystone list, offering editor, preset students) are
> built and aligned to the Critical Path Design System — see `CLAUDE.md`'s "Design system source of
> truth" section for the token/idiom detail this doc doesn't cover. The X-ray tab (P1) is built. The
> empty/error states table below is implemented (`risk-header`'s celebratory clear-to-graduate
> state, `term-plan`'s unschedulable-course marker and no-completed-courses message, `course-badge`
> confidence badges). Copy pass against the table at the bottom is done. What's left against this
> doc: a systematic pass confirming every row of the copy table below is reflected verbatim in the
> UI (spot-checked so far, not exhaustively audited), and the mobile/accessibility section's claims
> haven't been verified with real device/screen-reader testing — see `07-timeline.md`'s QA sweep.

Design is 20% of the score, and the 2-minute video is the primary artifact most judges actually
experience. Design the app around the demo path, not the other way around.

---

## The five-second test

A judge lands on the page with no context. Within five seconds they must understand what this is
and see a real result. That rules out: a landing page, an onboarding wizard, an empty state, a
"paste your transcript" prompt, or a login.

**Landing state = a real student's risk report already rendered.** Preloaded, not blank.

---

## Layout

Single page, three regions. Desktop is a two-column split; mobile stacks and defaults to the list.

```
┌──────────────────────────────────────────────────────────────┐
│  Critical Path                        [NDSU CS B.S. ▾] [?]   │
├──────────────────────────────────────────────────────────────┤
│  ON TRACK FOR    SPRING 2028        RISK: MODERATE (54)      │
│  6 semesters remaining · 4 courses with zero slack           │
├────────────────────────────┬─────────────────────────────────┤
│                            │  KEYSTONE COURSES               │
│      PREREQ GRAPH          │  ┌───────────────────────────┐  │
│   (critical path in red)   │  │ CSCI 313      +2 semesters│  │
│                            │  │ blocks 5 · fall only      │  │
│                            │  ├───────────────────────────┤  │
│                            │  │ CSCI 222      +1 semester │  │
│                            │  │ blocks 3 · both terms     │  │
│                            │  └───────────────────────────┘  │
│                            │                                 │
│                            │  [ Graph │ Plan │ Courses ]     │
└────────────────────────────┴─────────────────────────────────┘
```

### Region 1 — Risk header

The single most important element. Two facts, huge type:

- **Projected graduation term** — concrete and personal
- **Risk band** with score — the hook

Sub-line gives the drivers in plain English: "4 courses with zero slack, 2 of them fall-only."

### Region 2 — Prereq graph

- Nodes colored by state: completed (muted/checked), eligible now (accent), blocked (outline),
  **on critical path (red border, heavier weight)**
- Layered left-to-right by prereq depth, not by course number
- Click a node → side panel with the course's risk breakdown, `explanation` bullets, and the offering toggles
- Hover a node → highlight its full downstream subtree. This is the "oh, *that's* why" moment and
  it is worth building well.
- Toggle: "show only my remaining courses" (default on — 45 nodes is too many)

### Region 3 — Keystone list

The component that carries the whole idea. Each row:

```
CSCI 313  Software Development with Frameworks
+2 semesters if you fail it
Required by 5 remaining courses · offered fall only · zero slack
```

Sort by `delayIfFailed` desc. Show top 5, expandable to all. The "+2 semesters" is the number that
should be in the video thumbnail.

### Tabs (secondary views)

- **Plan** — term-by-term projected schedule, critical-path courses marked
- **Courses** — the completion picker: searchable checkbox list grouped by level, with a
  "select through my current year" shortcut
- **X-ray** (P1) — no-student-input bottleneck view of the whole major

---

## The offering editor (the centerpiece interaction)

Promoted from a nice-to-have to the single most important interaction in the app. See
`10-offering-strategy.md` for why.

Click any course node or keystone row → a small panel with three toggles: **Fall / Spring /
Summer**. Change one, and the entire risk report recomputes live: the graph restyles, the keystone
ranking reorders, and the graduation term in the header animates to its new value.

Two bulk presets sit near the header so the video does not require eight clicks:

- **Optimistic** — every course runs both terms
- **Realistic** — 300/400-levels alternate, capstones locked per the catalog

The delta between those two graduation dates is the headline number of the whole submission.
Make that transition visible. A number sliding from "Spring 2027" to "Spring 2028" is the single
most persuasive second of the demo, so do not let it snap instantly — animate it over ~400ms.

Every course also carries a confidence badge, and assumed data looks visibly different from known
data. Transparency here is a feature, not a disclaimer.

## Preset students

Three buttons, always visible near the top. These are the demo, so write them as characters:

| Preset | Completed | Why it exists |
| --- | --- | --- |
| **Sophomore, on track** | 160, 161, 213, 222, MATH 165/166 | The happy path. Low risk. Baseline. |
| **Junior who failed a gate course** | Everything but CSCI 313 | Shows the +2 semester blowup. **This is the video's centerpiece.** |
| **Transfer, junior standing** | Scattered credits, missing early CS core | Shows how out-of-order credits create hidden fragility |

Preset 2 is the one to open the video with, because the delta between it and preset 1 tells the
entire story without narration.

---

## Visual direction

Avoid the default AI-app look. Specifically avoid: purple-to-blue gradients, glassmorphism cards,
a hero with a giant centered headline, emoji in headings.

Reach for something closer to an engineering or infrastructure tool, since that matches what the
product actually is:

- Restrained palette: one neutral base, one accent, one alarm red used **only** for critical path
- Monospace for course codes (`CSCI 313`), humanist sans for prose
- Dense but calm. Real information tools are dense. Do not pad it out with whitespace to look
  designed.
- Motion only where it explains: subtree highlight on hover, smooth recompute transitions.
  No decorative animation.
- Red means one thing and one thing only in this app: on the critical path. Do not reuse it.

---

## Empty and error states

| State | Behavior |
| --- | --- |
| No courses completed | Full 8-semester plan from scratch. Still useful, never blank. |
| All requirements met | "You're clear to graduate Spring 2027" + a genuinely celebratory state |
| Unschedulable requirement | Explicit callout: "CSCI 445 can't be placed — its prereqs are unreachable." Never fail silently. |
| Assumed offering data | Small badge on the node; tooltip explains and offers to correct it |
| Parse failure on a course | Node rendered with a dashed border + "prerequisites unclear" |

---

## Accessibility and mobile

- The graph is not the only way to get the information. The Keystone list plus the offering editor
  are complete on their own — this is both an a11y requirement and the reason the graph is
  cuttable under time pressure.
- Mobile default view = Keystone list, graph behind a tab
- Color is never the sole signal: critical path also gets a label and an icon
- Keyboard: tab through the keystone list, enter to expand

---

## Copy guidelines

Write like a person telling a friend something useful, not like a dashboard.

| Bad | Good |
| --- | --- |
| "Risk Score: 87" | "High risk — 4 courses with no wiggle room" |
| "Dependency count: 5" | "5 later courses need this one" |
| "Offering: F" | "Fall only" |
| "Projected completion: 202805" | "You'd finish in Spring 2028" |
| "Delay coefficient: 2.0" | "Failing this pushes you back a full year" |

Never make the student feel judged. The tool reports structure, not their ability. "This course is
a bottleneck" is about the catalog. "You are at risk" is about them. Prefer the former.
