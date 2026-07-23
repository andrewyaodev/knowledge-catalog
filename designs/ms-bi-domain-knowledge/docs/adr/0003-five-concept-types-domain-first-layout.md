# 0003 — Five concept types, domain-first directory layout

**Status:** superseded for target state by ADR 0008; retained as the MVP decision

The bundle uses exactly **five** OKF `type` values, each defined by the question
it answers:

| `type`             | Answers                        |
| ------------------ | ------------------------------ |
| `business-concept` | *what is X?*                   |
| `business-flow`    | *how does X happen?*           |
| `decision`         | *why did we decide X?*         |
| `runbook`          | *how do I handle X?*           |
| `gotcha`           | *what would surprise me about X?* |

Pages are organized **by Business Domain first** — one top-level directory per
domain — so the directory tree mirrors **ownership** (each domain has one Owner).
Concept type is the source of truth in **frontmatter** and is mirrored as a
**filename prefix** (`<type>-<topic>.md`) so a folder listing is self-explanatory;
type is *not* a folder-level axis — the tree stays domain-first.

## Why

The five types map one-to-one onto the kinds of tribal knowledge the team named
as valuable, and each has a sharp "answers" test, which keeps classification
unambiguous and tells Copilot exactly what structure to produce during ingest.
Folding runbook/gotcha into body sections (the 3-type option) was rejected
because those are the pages people search for *by themselves* under pressure
("what do I do when the number looks wrong") — first-class pages make them
findable. Domain-first layout was chosen over type-first so that the folder a
page lives in also says **who owns it**, aligning the tree with review cadence.

A sixth `reference` type (for lookup tables and code→label maps) was **considered
and rejected**: through the BI-relevance lens that content is either operations
trivia the bundle skips, or a Fabric **dimension** that should be *cited*, not
copied (ADR 0002) — so a `reference` type would only invite a second, staler copy
of a dimension. The five were re-validated by stress-testing a real
service-overview wiki page: `business-concept`, `business-flow`, and `gotcha`
mapped cleanly; `decision` and `runbook` were absent from that page but are the
*highest-value* types (the "why" and the "what-to-do"), which overview/reference
docs structurally don't contain. Their absence is a property of the page, not the
taxonomy.

## Consequences

- Every page MUST declare one of the five `type` values; consumers still tolerate
  unknown types per OKF, but the producer (Copilot) is constrained to these five.
- Reclassifying a page later (e.g. a Gotcha that grows into a Business Concept)
  is a file move + frontmatter edit — cheap, but not free; expect some churn as
  the taxonomy beds in.
- Type-based views (e.g. "all Decisions across domains") are not free from the
  directory tree and must come from frontmatter queries or the OKF index/graph.
- Ingest applies a **BI-relevance test** (would a BI developer need this to
  define, build, or interpret a metric, model, or dashboard?) and **shreds** one
  source page into several typed pages rather than importing 1:1; pure-operations
  content and ephemeral status (roadmaps, rollout dates) are skipped.
