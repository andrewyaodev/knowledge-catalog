# Architecture Evaluation

**Verdict:** The original design is a strong MVP concept but an incomplete target
architecture for 10–20 domains, thousands of pages, and dozens of contributors.

The domain boundary, BI-Relevance Test, citation model, Git review loop, and
human accountability are sound. The design relies on manual behavior for the
mechanics that fail first at scale: routing, navigation, identity, deduplication,
review enforcement, freshness, and safety.

The approved target design is
[`docs/superpowers/specs/2026-07-23-governed-bi-domain-knowledge-design.md`](../../docs/superpowers/specs/2026-07-23-governed-bi-domain-knowledge-design.md).

## What the original design gets right

1. **A sharp knowledge boundary.** The BI-Relevance Test keeps semantic-model
   metadata, dimensions, and transient project status out of the bundle.
2. **One editable source.** OKF Markdown in Git remains portable, reviewable, and
   easy for humans and agents to inspect.
3. **Human trust.** Domain experts approve business meaning; Copilot handles
   bookkeeping.
4. **Consumption-driven maintenance.** Gap Signals connect real questions to the
   ingest backlog.
5. **Compliance restraint.** Permalinks and excerpts avoid copying whole Teams
   threads into permanent Git history.

## Target-state blockers

### 1. The repository shape does not implement the meeting’s common LB template

The original design standardizes five page types in a flat domain folder. The
meeting standardized a domain navigation contract: Overview, Concepts, Processes,
Rules/Caveats, Events, and References.

At thousands of pages, a flat folder weakens placement, browsing, ownership
reports, and bounded retrieval. The revision separates standard sections from
semantic page types.

### 2. Retrieval orchestration is assumed, not designed

The design says Copilot reads `index.md` and drills into pages. The available MCP
code in this repository only lists files, runs regex searches, and reads whole
files. It has no domain resolution, section filtering, chunk limits, relationship
traversal, freshness warning, or Gap Signal contract.

The revision makes a domain-aware MCP router a first-class component and treats
the existing file tools as low-level adapters.

### 3. Path identity makes refactoring unsafe

OKF defines Concept ID as the file path. The original design expects
reclassification and renames, but it provides no stable identity, aliases, or
supersession model. Renames therefore break links, deduplication, and retrieval
history.

The revision adds immutable `knowledge_id`, generated path aliases, and
`superseded_by`.

### 4. Trust depends on an unstated ADO policy

The statement “trust = on main” holds only when branch policy blocks direct pushes
and requires an authorized reviewer for each changed domain. The original design
names the social rule but not the enforcement.

The revision requires path-scoped review policy, validation, author separation,
and audited bypasses.

### 5. Manual freshness does not scale

Owners cannot reliably eyeball thousands of `last_reviewed` values. Neglected
domains will appear trusted while silently decaying.

The revision adds per-domain review intervals, a scheduled queue, and stale
warnings in both projections. Humans still decide whether content is correct.

### 6. The as-is Wiki is an MVP compromise, not a target architecture

Raw frontmatter and missing `.order` files create poor navigation at the meeting’s
target scale. The acknowledged future transform becomes mandatory in the target
design.

### 7. Citation responsibilities conflict

The original ingest sequence says Copilot writes the excerpt; the compliance ADR
says a human picks it. That ambiguity matters because excerpt selection is the
manual redaction point.

The revision lets Copilot propose text but requires the ingester to confirm it and
the domain reviewer to approve it.

### 8. The frontmatter example weakens OKF interoperability

The original design models `resource` as a list. OKF defines it as one canonical
URI. Consumers may assume a scalar.

The revision keeps one `resource` URI and uses `sources` or body citations for
additional references.

## Meeting alignment

The meeting favored a lean, reusable Business KB that captures unique business
context and avoids metric duplication. It also emphasized progressive disclosure
and an MCP-based orchestrator.

The revised architecture adopts those points directly:

- the domain template is identical across LBs;
- metric mechanics remain in semantic models and TMDL;
- business rules, rationale, caveats, and interpretation remain in the KB;
- agents navigate domain → section → concept → related evidence; and
- the MCP router controls context instead of exposing unbounded file reads.

## Recommended architecture

Keep Git and OKF as the authoritative source. Add a governed build that validates
the source and generates:

1. a clean ADO Wiki branch for stakeholders; and
2. a retrieval catalog for a bounded, domain-aware MCP router.

This architecture preserves the original design’s simplicity at the authoring
boundary and adds automation only where the target scale requires it.

## Evidence from current assets

The live Business Domain Knowledge repository already has the right organizational
starting point: one template, a Business Domains hierarchy, contribution guidance,
and generated-style `.order` navigation. Its Overview / Flow / Supplemental
contract proves that cross-LB standardization is feasible. The target design
refines Supplemental into Concepts, Rules/Caveats, Events, and References so
placement and retrieval become deterministic at scale.

The older MSS COE Wiki Business Intelligence tree contains valuable LOB material,
but its uneven nesting, naming, and monolithic pages make it unsuitable as the
target source. Treat it as migration input and citations.

The reviewed COE Knowledge MCP package demonstrates useful source-governance
patterns: allowlisted ADO access, provenance hashes, cache-only-on-success,
fail-closed source errors, append-only gap records, and parity tests between
contracts and code. The SIA Report Builder demonstrates a useful behavioral
pattern: code-enforced target selection, validation before creation, and honest
post-generation verification. The target design adopts those methods without
copying either product’s domain-specific implementation.
