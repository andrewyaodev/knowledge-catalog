# Governed BI Domain Knowledge Design

**Status:** Approved direction; target-state design  
**Scale target:** 10–20 business domains, thousands of pages, and dozens of contributors  
**Source design:** `designs/ms-bi-domain-knowledge/DESIGN.md`  
**Evaluation:** `designs/ms-bi-domain-knowledge/EVALUATION.md`

## 1. Decision

Use an Azure DevOps Git repository as the authoritative store for Business Domain
Knowledge. Keep OKF Markdown as the portable authoring format. Add a governed
build that validates the source and generates two read-only projections:

1. a clean ADO Wiki projection for human browsing; and
2. a retrieval catalog for a domain-aware MCP router.

Humans remain accountable for meaning. Automation enforces structure, ownership,
freshness, safety, navigation, and bounded retrieval.

This design replaces three target-state assumptions in the original MVP:

- a flat domain folder becomes a standardized domain template;
- an as-is Wiki becomes a generated projection; and
- manual freshness review becomes an automated review queue.

## 2. Meeting decisions incorporated

The design treats the meeting notes as requirements:

| Meeting point | Design response |
| --- | --- |
| Use one template across all LBs | Every domain implements the same directory and metadata contract. |
| Capture unique business knowledge | The BI-Relevance Test remains the intake gate. |
| Reduce unnecessary content | The template has five knowledge sections plus references. |
| Keep metric mechanics elsewhere | Measures, TMDL, and technical definitions stay in semantic models; pages link to them. |
| Use progressive disclosure | Retrieval selects a domain, section, and concept before loading bodies. |
| Structure retrieval | Generated summaries and a domain-scoped catalog guide every investigation. |
| Route through MCP | The MCP router owns domain selection, bounded search, concept loading, relationship traversal, and Gap Signal filing. |

The proposed minimal structure becomes the stable navigation contract:

```text
Business Domain
├── Overview
├── Key Concepts
├── Business Processes
├── Business Rules / Caveats
├── Key Business Events
└── References
```

## 3. Architecture

```mermaid
flowchart LR
  Sources[Teams, ADO, elicitation] -->|citation + approved excerpt| Ingest
  Ingest[Human-driven Copilot ingest] -->|PR| Source[(OKF source on main)]
  Reviewers[Domain reviewers] -->|approve| Source
  Source --> Build[Governed knowledge build]
  Build --> Validate[Validation report]
  Build --> Wiki[Generated ADO Wiki branch]
  Build --> Catalog[Retrieval catalog + search index]
  Catalog --> Router[Domain-aware MCP router]
  Router --> Agent[Copilot or other agent]
  Agent -->|Gap Signal| Ingest
  Build --> Queue[Freshness review queue]
  Queue --> Reviewers
```

### 3.1 Source and projections

The Markdown repository on `main` is the only editable source of truth.

Generated assets never flow back into source:

- the Wiki projection strips frontmatter, generates `.order`, and adds navigation;
- the retrieval projection contains normalized metadata, summaries, relationships,
  freshness state, and search data; and
- validation and freshness reports are pipeline artifacts or work items.

Publish projections to a dedicated branch or pipeline artifact. Do not commit them
to `main`.

### 3.2 Component boundaries

| Component | Responsibility | Depends on |
| --- | --- | --- |
| Source bundle | Human-readable business knowledge and citations | OKF plus this design’s extensions |
| Knowledge build | Parse, validate, normalize, and generate projections | Source bundle |
| Wiki renderer | Produce stakeholder navigation and clean Markdown | Normalized catalog |
| Retrieval catalog | Provide domain, section, concept, and relationship indexes | Normalized catalog |
| MCP router | Execute progressive disclosure within a context budget | Retrieval catalog |
| Governance jobs | Enforce PR policy and create freshness work queues | Source metadata and ADO |

Each component exposes files or explicit tool contracts. No component edits Fabric
or the raw source systems.

### 3.3 Existing assets and adopted methods

The target source is the existing
[Business Domain Knowledge repository](https://dev.azure.com/MSSCOE/MSS%20COE/_git/Business%20Domain%20Knowledge).
It already provides a shared Domain Page Template, nested Business Domains,
ownership/review guidance, and ADO `.order` navigation. Its current
Overview / Flow / Supplemental format is the migration input, not a competing
source.

The older
[MSS COE Wiki Business Intelligence folders](https://dev.azure.com/MSSCOE/MSS%20COE/_git/MSS%20COE%20Wiki?path=/Business-Intelligence)
remain Raw Sources. They contain useful LOB knowledge but vary in depth, naming,
and structure. Migration shreds their monolithic pages into the standard domain
sections; it does not copy the folder tree verbatim.

Two local solutions supplied during review contain methods that fit this design:

- **COE Knowledge MCP:** reuse its source pattern—allowlisted Azure DevOps paths,
  source ref and content hash provenance, successful-read-only TTL caching,
  fail-closed source-error classification, append-only gap records, and parity
  tests between tool contracts and registered handlers. Do not reuse its
  monolithic tool-registration structure or analysis-specific runtime contracts.
- **SIA Selfserve Report Builder:** reuse its hard-gate pattern—resolve the target
  explicitly, enforce the selection in code, validate all inputs before producing
  an artifact, verify the artifact after generation, and distinguish “not
  verified” from success. Do not reuse its Power BI authoring code.

These are design patterns, not code-copy dependencies.

## 4. Standard domain template

Each domain uses this structure:

```text
domains/<domain-slug>/
  domain.yaml
  index.md
  concepts/
    <topic>.md
  processes/
    <topic>.md
  rules/
    <topic>.md
  events/
    <topic>.md
  references/
    <source-id>.md
```

`domain.yaml` is the machine-readable routing and governance manifest:

```yaml
id: customer-support
title: Customer Support
owner: jdoe@microsoft.com
reviewers:
  - coe-bi-customer-support-reviewers
review_interval_days: 180
summary: Business knowledge used to define and interpret Customer Support BI.
synonyms:
  - support
  - MWEA
```

`index.md` is the human and agent entry point. It contains:

- a concise Business Overview;
- links to the four knowledge sections and References;
- two to five guided investigation paths; and
- the domain’s main metric and model links, without copying their definitions.

The build rejects domains that omit a required directory, manifest field, or index
section. Empty sections remain present and say that no knowledge has been captured.
This consistency lets agents route new material without guessing each domain’s
shape.

## 5. Content model

Sections answer **where content belongs**. Types answer **what a page means**.
Keeping these concepts separate resolves the conflict between a lean domain
template and precise knowledge semantics.

| Section | Allowed page types | Answers |
| --- | --- | --- |
| Key Concepts | `business-concept` | What is X? |
| Business Processes | `business-process`, `runbook` | How does X happen? How do I handle X? |
| Business Rules / Caveats | `business-rule`, `decision`, `gotcha` | What governs X? Why was X chosen? What is surprising? |
| Key Business Events | `business-event` | What happened that changes state or interpretation? |
| References | `source-reference` | Which source supports a claim? |

The source model therefore permits seven business page types and one support type.
Domains need not contain every type. The standard sections, not a quota of page
types, provide consistency.

### 5.1 Concept frontmatter

```yaml
---
type: business-rule
title: Trial tenants are excluded from active subscribers
description: Explains the business rule and its reporting effect.
knowledge_id: subscriptions.rule.exclude-trial-tenants
owner: jdoe@microsoft.com
last_reviewed: 2026-07-23
tags: [subscriptions, active-subscriber]
resource: https://app.powerbi.com/groups/customer-support/reports/active-subscribers
related:
  - subscriptions.concept.active-subscriber
sources:
  - source:subscriptions-2026-04-trial-policy
---
```

Rules:

- `knowledge_id` is immutable and unique. Paths may change without changing
  identity.
- `resource` remains a single URI, as OKF specifies. Put additional sources in
  `sources` or body citations.
- `owner` identifies the accountable person; the domain manifest lists authorized
  reviewers.
- `last_reviewed` records the owner or authorized reviewer’s attestation date.
- `related` uses stable knowledge IDs, not paths.
- `sources` points to source-reference IDs.

The generated catalog records current paths and former path aliases. Markdown
links remain readable, but agents use stable IDs for traversal and deduplication.

### 5.2 References

A `source-reference` stores only a permalink and an approved excerpt:

```yaml
---
type: source-reference
title: Trial tenant policy discussion
knowledge_id: source:subscriptions-2026-04-trial-policy
owner: jdoe@microsoft.com
last_reviewed: 2026-07-23
source_url: https://dev.azure.com/contoso/BI/_wiki/wikis/Business/42/Trial-policy
captured_on: 2026-07-23
classification: Microsoft Confidential
---

> Approved excerpt without personal or sensitive details.
```

Copilot may propose an excerpt. The human ingester selects or confirms it, and the
domain reviewer approves it. The pipeline scans committed excerpts for secrets and
configured sensitive-data patterns.

### 5.3 Metrics boundary

Store a `business-concept` page about a metric only when it carries business
meaning that a semantic model cannot reliably supply: scope, rationale, business
rule, caveat, or interpretation.

Do not copy:

- DAX expressions;
- measure inventories;
- TMDL definitions;
- column lists; or
- current metric values.

Link those artifacts through `resource` or citations. Cross-references between a
business concept and its component measures remain useful and belong in prose or
`related`.

## 6. Governance and trust

`main` means trusted only when ADO enforces the statement.

Required controls:

- block direct pushes to `main`;
- require a successful knowledge-build validation;
- require one authorized reviewer for every affected domain path;
- prevent the author from satisfying the reviewer requirement; and
- record policy bypasses in an auditable exception process.

Each domain has one accountable Owner and a reviewer group with at least two
members. This preserves accountability without creating a single-person merge
bottleneck.

The PR template asks reviewers to confirm:

- business accuracy;
- section and type;
- deduplication against existing concepts;
- citation excerpt safety; and
- `last_reviewed`.

## 7. Governed knowledge build

### 7.1 Pull-request validation

The build fails a PR for:

- invalid frontmatter or domain manifests;
- missing or duplicate `knowledge_id`;
- a page stored in a section that disallows its type;
- unresolved `related` or source-reference IDs;
- missing required ownership or freshness fields;
- missing domain template sections;
- unsafe secrets or configured sensitive-data patterns;
- malformed internal links; or
- generated files committed to source.

Broken links tolerated by generic OKF remain invalid for this governed producer.
Permissive consumption and strict production are compatible.

The build warns, but does not initially fail, for:

- similar titles or summaries that may indicate duplicates;
- inaccessible external permalinks;
- oversized pages; and
- content approaching its review deadline.

### 7.2 Generated Wiki

The renderer:

- removes YAML frontmatter from displayed pages;
- creates `.order` files from the domain template;
- generates landing pages and breadcrumbs;
- shows Owner, review date, and freshness status in a readable banner; and
- excludes `source-reference` pages from normal navigation.

### 7.3 Retrieval catalog

For every concept, generate:

- stable ID, path, domain, section, type, title, summary, tags, and synonyms;
- related concept and source IDs;
- freshness state;
- heading-level chunks with deterministic IDs; and
- searchable text.

A local lexical index is enough for the target scale. Keep the catalog interface
independent of the index implementation so vector or hybrid search can replace it
after measured need.

## 8. MCP routing and progressive disclosure

The current repository’s generic Markdown MCP tools provide file listing, regex
search, and whole-file reads. They can serve as low-level adapters, but they do not
implement the orchestration described in the meeting.

The meeting also identified routing logic in an existing packaged solution, but
its source and exact contract were not located during this review. The pilot must
evaluate that package against the tool and routing contracts below. Reuse it when
it satisfies them; otherwise implement the missing domain-aware layer without
duplicating its file adapters.

The domain-aware MCP server exposes:

| Tool | Purpose |
| --- | --- |
| `list_domains` | Return domain IDs, summaries, synonyms, and freshness counts. |
| `get_domain_overview` | Return the selected domain overview and guided paths. |
| `search_domain` | Search one domain with optional section/type filters and a bounded result count. |
| `get_concept` | Return selected headings or a bounded full concept by stable ID. |
| `get_related` | Traverse typed source and concept relationships one hop at a time. |
| `report_gap` | Produce a structured Gap Signal for a future ingest PR or work item. |

The router enforces domain selection in code. A domain-scoped search or concept
load cannot run until the request names a valid domain or the router resolves one
unambiguously. This follows the proven hard-selection-gate method used by the SIA
builder and prevents an agent prompt from bypassing the routing contract.

### 8.1 Routing sequence

1. Resolve the business domain from the question and domain summaries.
2. Ask for clarification only when two domains remain plausible.
3. Load the domain overview, not the domain corpus.
4. Search within that domain and the most likely section.
5. Load the top concepts and only the relevant headings.
6. Traverse related concepts or citations when the answer requires evidence.
7. Return freshness warnings with the answer.
8. File a Gap Signal when the catalog lacks enough evidence.

Default guardrails:

- return at most five search hits;
- load at most five concepts without an explicit follow-up;
- cap retrieved knowledge at 12,000 tokens; and
- exclude source-reference bodies unless citation inspection is requested.

These defaults are configuration, not protocol guarantees.

## 9. Ingest and lifecycle

### 9.1 Ingest

1. Apply the BI-Relevance Test.
2. Select the domain.
3. Search the domain catalog for an existing concept.
4. Update an existing concept or choose a standard section and type.
5. Add stable relationships and approved source references.
6. Open a PR.
7. Run validation and duplicate warnings.
8. Obtain an authorized domain review.
9. Merge and regenerate projections.

### 9.2 Freshness

Each domain sets `review_interval_days`. A scheduled job:

- computes freshness from `last_reviewed`;
- publishes domain and page-level reports;
- opens or updates one review work item per overdue domain; and
- marks stale concepts in the retrieval catalog and Wiki.

Staleness warns consumers; it does not delete knowledge or block retrieval.

### 9.3 Rename, supersession, and deletion

- Rename paths without changing `knowledge_id`.
- Use `superseded_by` when a concept is replaced.
- Keep an alias for former paths in the generated catalog.
- Delete a concept only when it is wrong, sensitive, or valueless; otherwise
  supersede it to preserve reasoning and links.

## 10. Error handling

- A failed build publishes no projection.
- The MCP router returns explicit domain, query, and ID errors; it never falls back
  to searching the entire repository silently.
- An unavailable retrieval catalog fails closed with setup guidance.
- An inaccessible external citation remains visible with its approved excerpt and
  an access warning.
- A stale page remains retrievable with a warning.
- A failed Gap Signal write returns the structured payload so the user can file it
  manually.

## 11. Quality gates

Before broad rollout, verify:

| Area | Acceptance criterion |
| --- | --- |
| Structure | Every pilot domain passes the template and schema checks. |
| Governance | Test PRs cannot bypass domain reviewer policy or validation. |
| Retrieval | A representative question set returns a relevant concept in the top five for at least 90% of questions. |
| Context | Default retrieval stays within the 12,000-token budget. |
| Isolation | Domain-scoped questions do not search other domains unless routing is ambiguous or the user asks. |
| Freshness | Every page has a review date, and overdue pages appear in the scheduled queue. |
| Safety | Seeded secret and sensitive-data fixtures fail validation. |
| Projection | Wiki navigation contains every non-reference concept exactly once. |
| Deduplication | Duplicate IDs fail; seeded near-duplicate titles produce warnings. |

## 12. Rollout

1. Clone the existing Business Domain Knowledge repository as the pilot source.
2. Map its Overview / Flow / Supplemental pages into the new section contract
   without rewriting approved meaning.
3. Build the validator, catalog, and router against one pilot domain.
4. Create a benchmark set of real business questions from that domain.
5. Tune routing and summaries until the retrieval gate passes.
6. Add two more domains with different vocabulary and ownership.
7. Ingest selected LOB pages from the old MSS COE Wiki as cited Raw Sources.
8. Enable the generated Wiki and scheduled freshness queue.
9. Publish the template and onboarding guide for the remaining LBs.

Do not migrate all domains before the three-domain pilot proves retrieval,
governance, and maintenance.

## 13. Non-goals

- Copying semantic-model or TMDL documentation into the Business KB.
- Building a general enterprise search platform.
- Letting the MCP router modify Fabric.
- Allowing agents to merge their own knowledge changes.
- Adding vector search before lexical retrieval fails a measured benchmark.
