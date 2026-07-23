# 0009 — Generated Wiki and retrieval projections with a domain-aware MCP router

**Status:** accepted; supersedes ADR 0004 for target-state consumption

OKF Markdown on `main` remains the only editable source. A governed build creates:

1. a clean ADO Wiki projection; and
2. a retrieval catalog consumed by a domain-aware MCP router.

The MCP router resolves a domain, loads its overview, searches a bounded section,
loads selected concepts, and traverses related evidence. It does not expose
unbounded repository reads as the primary interface.

## Why

Publishing source as-is minimizes MVP tooling but leaves raw frontmatter and weak
navigation. Generic list, regex-search, and whole-file read tools also make
retrieval quality depend on agent improvisation.

At thousands of pages, navigation and context management need deterministic,
testable behavior. Generated projections keep the source simple while allowing
each consumer to receive the format it needs.

## Consequences

- Generated files live on a publish branch or in pipeline artifacts, never on
  source `main`.
- The Wiki renderer generates `.order`, breadcrumbs, and readable metadata.
- The retrieval catalog stores summaries, chunks, stable IDs, relationships, and
  freshness.
- Lexical search is the default; vector search requires benchmark evidence.
- The existing Markdown MCP tools may remain low-level adapters but do not satisfy
  the router contract.

