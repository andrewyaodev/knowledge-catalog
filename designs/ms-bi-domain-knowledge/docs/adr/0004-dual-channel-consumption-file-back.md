# 0004 — Dual-channel consumption over one source, query-driven file-back

**Status:** superseded for target state by ADR 0009; retained as the MVP decision

Business Domain Knowledge is consumed through **two channels reading one source
of truth** (the OKF markdown):

- **Business stakeholders** browse/search an **ADO Wiki** published directly from
  the repo ("publish code as wiki"), as-is.
- **BI developers** ask **Copilot Chat** over the cloned repo, which reads
  `index.md` and drills into pages.

Consumption feeds maintenance: when a query is a **Gap Signal** (Copilot answers
badly, or a human supplies knowledge the repo lacked), that answer is **filed
back** as an Ingest PR. Queries are thus the primary way knowledge gaps are
discovered — the dominant event-driven ingest path.

## Why

Two audiences have different access habits — business users won't clone a repo,
developers won't tolerate a slow wiki — but a second store would create a second
truth. Publishing the same markdown to a Wiki keeps one source. The file-back
loop is Karpathy's compounding mechanism: the knowledge base grows exactly where
it's used and found wanting, so effort tracks real demand.

The ADO-Wiki-as-is choice accepts a known cosmetic cost (below) in exchange for
**zero tooling** — no build pipeline to own on day one.

## Consequences

- **Frontmatter noise:** published Wiki pages show raw YAML frontmatter
  (`type:`, `owner:`, …) at the top, and Wiki navigation uses `.order`, not
  OKF's `index.md`. Accepted for MVP; a transform pipeline (OKF markdown → clean
  Wiki markdown + generated `.order`) is the known upgrade path if the noise
  becomes a real complaint.
- **File-back can generate near-duplicate pages.** Ingest MUST check whether an
  existing page already covers the topic and update it rather than adding a new
  one; without that discipline the "answer badly → file back" rule accretes
  redundant pages. This dedup responsibility sits with Copilot at ingest time and
  the Owner at review.
- Gap Signals are only captured if the human bothers to file back in the moment;
  this remains voluntary, and Owner review is still the backstop for what slips.
