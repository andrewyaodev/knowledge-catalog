# 0005 — Trust = merged PR; freshness = `last_reviewed`, no automation in v1

**Status:** superseded for target state by ADR 0010; retained as the MVP decision

The trust and freshness model for pages:

- **Trust:** a page is trusted because it is on `main`, having merged through an
  **Owner-reviewed PR**. There is **no** `status: proposed|verified` frontmatter
  enum — a separate "verified" flag would be redundant with the PR approval that
  is already required to merge.
- **Freshness:** every page carries a `last_reviewed: YYYY-MM-DD` frontmatter
  field, stamped when the page is ingested and re-stamped whenever an Owner
  reviews it.
- **Surfacing staleness:** v1 does **nothing automated** — Owners eyeball
  `last_reviewed` during periodic review. No scheduled freshness lint.

## Why

Ingest and file-back already flow through Owner-reviewed PRs (ADR 0001, 0004), so
"merged" already means "an Owner vouched for it." Adding a verified/proposed
state machine would duplicate that signal and create a second thing to keep in
sync. What the PR gate *cannot* express is decay over time — a page true at merge
can rot — so a dated `last_reviewed` field carries the one signal the PR can't.

Automated surfacing (a scheduled pipeline that lists or files work items for
overdue pages) was deliberately deferred to keep v1 at zero owned automation,
consistent with the publish-as-is Wiki choice (ADR 0004). The team can add it
once manual review proves too leaky.

## Consequences

- **`last_reviewed` is only as useful as Owners' diligence in reading it.** With
  no scheduled lint, a neglected domain's pages can silently pass their review
  cadence unnoticed — this is the accepted residual decay risk, now concentrated
  on the single question "do Owners actually look?".
- The documented **upgrade path** is a scheduled *freshness lint* pipeline:
  start by listing/emailing overdue pages, later escalate to auto-filing ADO work
  items. This is the design's second candidate automation (after the optional
  OKF→Wiki transform), both intentionally out of v1.
- Frontmatter contract so far: `type` (required, one of five), `owner`,
  `last_reviewed`, plus OKF's optional `title/description/resource/tags`.
