# 00 — Project Brief

> **STATUS (as of Aug 6):** Everything in "What we build" below is shipped — engine, UI, offline
> Claude parser, X-ray view, cost-of-delay, shareable plan links. Actual build pace ran far ahead of
> `07-timeline.md`'s calendar; see that doc for the honest current-vs-planned picture. Remaining work
> is QA automation, the write-up, the video, and deployment (still deliberately deferred — see
> `CLAUDE.md`'s scope note).

## The problem

A student fails one course in their junior year and graduation slips by a full year. Not because
that course was hard, but because it was **fall-only** and had **four things downstream**. The
student had no way to know that in advance. Nobody told them, the catalog does not say it, and the
degree audit only reports what is missing, never what is fragile.

This is a scheduling problem hiding inside a data problem, and it costs students real money:
one extra semester at NDSU is roughly $6–10k in tuition, fees, and living costs, plus a delayed
salary start.

## The insight

A degree is a **project schedule**. Prerequisite chains are task dependencies. Term offerings are
resource windows. That means the entire critical-path method from project management applies
directly, and it has apparently never been pointed at a course catalog.

Once you frame it that way, three things fall out that no degree planner currently shows:

1. **Slack** — how many terms you could delay a course before graduation itself slips.
2. **Counterfactual delay** — if you fail course X, how many extra terms does that cost?
3. **Structural bottlenecks** — which courses in a *major* are load-bearing, independent of any
   individual student.

Number 3 matters because it works with zero student input. A judge who does not want to type in a
transcript still sees something useful in five seconds.

## What we build

A web app where you either (a) click a preset student, or (b) check off the courses you have
finished, and get:

- An interactive prerequisite graph with the critical path highlighted
- A ranked **Keystone Course** list: "Fail CSCI 313 → +2 semesters"
- A graduation risk score with a plain-English explanation of every input
- A term-by-term projected plan
- A "catalog X-ray" view that works with no student data at all

## Why this wins on the rubric

The five criteria are weighted equally. Mapping:

| Criterion | How we hit it |
| --- | --- |
| **Solves a real student problem** | Delayed graduation from prereq surprises is expensive and near-universal. First-gen and transfer students eat it hardest. |
| **Originality** | Everyone builds a *planner*. Nobody builds a *risk analyzer*. The reframe from "what's next" to "what's fragile" is the whole idea. |
| **Scale potential** | NDSU's catalog runs on **CourseLeaf**, the same platform used by 1,000+ North American institutions with an identical URL structure. One parser, most of higher ed. This is our strongest card — see `04-parser-spec.md`. |
| **Design & experience** | Graph visualization is inherently demoable. Zero login, preset students, instant result. |
| **How well it's built** | Real graph algorithms: topological sort, term-constrained longest path, counterfactual re-simulation. This is where we out-build the no-code entries, which is most of the field. |

## The differentiator to hammer in the write-up

> Stellic and every degree audit tool answers "am I on track?" Critical Path answers "what breaks
> me?" The first is a status report. The second is a risk model. Registrars have the data to build
> this and have not.

## Non-goals

We are not building a registration system, a schedule builder, a transcript importer, or an
advising replacement. Explicitly out of scope, and saying so in the write-up is a strength, not a
weakness.
