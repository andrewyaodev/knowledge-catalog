# COE BI Domain Knowledge Solution — LLM Wiki Design

> **Target-state notice (2026-07-23):** This document records the original MVP
> design. The architecture evaluation found that its manual routing, flat domain
> layout, as-is Wiki, and manual freshness process do not scale to 10–20 domains
> and thousands of pages. The approved target design is
> [`docs/superpowers/specs/2026-07-23-governed-bi-domain-knowledge-design.md`](../../docs/superpowers/specs/2026-07-23-governed-bi-domain-knowledge-design.md).
> See [EVALUATION.md](EVALUATION.md) and ADRs 0008–0010.

A solution for a **Microsoft Center of Excellence (COE) Business Intelligence
(BI) team** to capture, maintain, and retrieve the **tribal / process knowledge**
that explains the business concepts, flows, decisions, runbooks, and gotchas that
normally live only in stakeholders' heads — knowledge that helps the BI team build
a more robust Intelligence Layer, Fabric models, and dashboards.

It is built from three ingredients:

- **[OKF](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md)** —
  the Open Knowledge Format — as the **artifact
  shape** (markdown + YAML frontmatter, one concept per file).
- **[Karpathy's compounding-wiki loop](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)**
  as the **maintenance philosophy** (three layers; the LLM does the bookkeeping,
  humans source and review; queries drive growth).
- **GitHub Copilot + Azure DevOps** as the **tooling** (a human-driven Copilot
  assistant editing an ADO-hosted repo through reviewed PRs).

> Terminology is defined in [CONTEXT.md](CONTEXT.md). Hard-to-reverse choices are
> recorded in [docs/adr/](docs/adr/) and referenced inline as **ADR NNNN**.

---

## 1. The core idea

Karpathy's insight is that an LLM-maintained wiki has **three layers**: *raw
sources* → *the wiki* → *a schema* that tells the LLM how to keep the wiki tidy.
Humans supply raw material and review; the LLM does the tedious bookkeeping; and
**asking the wiki a question it can't answer is how the next page gets written**.

This solution maps those three layers onto the Microsoft stack:

| Karpathy layer | Here | Realization |
| --- | --- | --- |
| Raw sources | **Raw Sources**, stored as *citations* | Teams / ADO permalinks + short excerpts (ADR 0007) |
| The wiki | The **OKF knowledge bundle** | Markdown pages in an ADO Repo, organized by Business Domain |
| Schema | The **Operating Manual** | `.github/copilot-instructions.md` (+ `AGENTS.md`) (ADR 0006) |

The "LLM" is **GitHub Copilot driven by a person** in VS Code or the CLI — *not*
the autonomous GitHub-native coding agent, which cannot run against ADO Repos
(ADR 0001). A human decides what to ingest and tells Copilot to do the editing;
Copilot opens an ADO PR; an Owner reviews and merges.

```mermaid
flowchart LR
  subgraph Sources["Raw Sources (stay in place)"]
    T[Teams thread]
    W[ADO wiki / PR]
    E[Elicited answer]
  end
  Sources -->|link + excerpt| Ingest
  H[Human ingester] -->|tells Copilot to ingest| Ingest[Copilot ingest]
  Ingest -->|ADO PR| Bundle[(OKF knowledge bundle\nin ADO Repo)]
  Owner[Domain Owner] -->|review + merge| Bundle
  Bundle -->|publish as-is| Wiki[ADO Wiki\nbusiness stakeholders]
  Bundle -->|Copilot Chat over repo| Dev[BI developers &\npower stakeholders]
  Dev -.->|Gap Signal: can't answer| Ingest
  Owner -.->|periodic review| Bundle
```

---

## 2. What counts as knowledge (and what does not)

**In scope:** tribal/process/business-concept knowledge — *why* a metric is
defined a certain way, what a business term precisely means, how a business
process runs, why a past decision was made, how to handle a recurring
operational situation, and the counterintuitive traps.

**Out of scope:** anything mechanically extractable from system metadata (column
catalogs, lineage, table schemas). This bundle is **not** a data dictionary and
does **not** document semantic models. It is **read-only toward Fabric** — a page
MAY carry an optional OKF `resource:` link to a Fabric artifact for context, but
there is no enforced binding and the bundle never modifies Fabric (ADR 0002).

**The BI-relevance test (the capture gate).** Before anything is ingested, one
question decides it: *would a BI developer need this to define, build, or
correctly interpret a metric, model, or dashboard?* If yes, capture it. If it is
pure business-operations trivia — email templates, mailbox addresses, approval
routing that never touches a number — **skip it**, however true and well-written
it is. Real source pages are often *majority* operations content; this gate is
what keeps the bundle from silting up with knowledge no dashboard depends on.

**Reference data → cite, don't copy.** Lookup tables, code→label maps, and
valid-value lists are **dimensions**: they belong in the Fabric model, not here. A
page that needs one carries a `resource:` link to the artifact; when the
*membership rule* is itself the knowledge ("which products are in scope for X"),
the page states the rule and points at the authoritative list rather than pasting
its rows. Copying a dimension into markdown just creates a second, staler source
of truth (ADR 0002).

**Why no Fabric coupling / no forcing gate?** Business knowledge changes with
*business* events (decisions, process changes, reorgs), not with technical
commits. An earlier idea — block Fabric-model PRs until a knowledge page is
updated — was **dropped**: it built a cross-repo enforcement subsystem for a
trigger that fires at the wrong times (ADR 0002).

---

## 3. Repository shape

A **standalone ADO Git repo**, organized **by Business Domain first** so the
folder tree mirrors **ownership** (ADR 0003):

```
knowledge-bundle/
  .github/
    copilot-instructions.md                        # canonical Operating Manual (ADR 0006)
  AGENTS.md                                        # thin pointer to the manual, for CLI users
  index.md                                         # OKF progressive-disclosure entry point
  log.md                                           # OKF chronological changelog
  customer-support/                                # one Business Domain = one Owner
    index.md
    concept-mwea-autonomous-case.md                # what counts as an MWEA autonomous case
    flow-mwea-case-lifecycle.md                    # routing -> resolve -> transfer -> close
    decision-exclude-weekends-from-sla-clock.md    # why time-to-resolution pauses on weekends
    runbook-diagnose-mwea-resolution-dip.md        # what to check when the resolution rate drops
    gotcha-followup-runs-until-status-change.md    # inflates open / follow-up counts
    gotcha-content-safety-suppresses-emails.md     # email volume < qualifying cases
    references/                                    # citations: MWEA wiki permalink + excerpts
  subscriptions/
    ...
```

**File naming: `<type>-<topic>.md`.** The type prefix makes a folder listing
self-sorting and self-explanatory — you know what a page is before you open it —
while `index.md`, `log.md`, and `references/` keep their OKF-standard names.
Frontmatter stays the source of truth for `type`; the prefix is a readability aid,
so reclassifying a page is a rename + a one-line frontmatter edit.

**How the real MWEA wiki page shredded into the tree above.** One source page (a
service overview) became six `customer-support` pages. The *what* and *how*
(`concept`, `flow`) and the metric-distorting traps (`gotcha`) were lifted
straight from the page; the `decision` and `runbook` are the BI team's **own**
pages, written while building the dashboard — the overview doesn't contain them
(that's exactly why `decision`/`runbook` exist, §3). Three things were **not**
captured: the onboarded-SAP GUID table (a Fabric **dimension** → cited via
`resource:`, never copied), and the email templates, sender addresses, and
rollout-date tables (dropped by the BI-relevance test, §2).

### The five concept types

Every page declares exactly one OKF `type`. You pick it by **the question a
reader is asking** when they'd reach for the page. The set is deliberately small
and deliberately *non-overlapping* — the skill is knowing the test that separates
each type from its nearest neighbour (ADR 0003). Every example below is knowledge
a BI developer needs to **define, build, or correctly interpret** a metric, model,
or dashboard (§2).

| `type` | Answers | Separated from its neighbour by |
| --- | --- | --- |
| `business-concept` | *what is X?* | *what is* vs *why* (`decision`) and *what trips you up* (`gotcha`) |
| `business-flow` | *how does X happen?* | *describes* the business vs *tells you what to do* (`runbook`) |
| `decision` | *why did we decide X, and what did we reject?* | carries rationale + rejected option + owner |
| `runbook` | *how do I handle situation X?* | trigger-driven, prescriptive, second-person |
| `gotcha` | *what would surprise me about X?* | a trap in the *current* state, not the definition |

**`business-concept` — *what is X?*** A business term, entity, or metric defined
precisely enough to build on.
- *BI example:* what counts as an **Active Subscriber** — excludes trials, stays
  active between annual renewals. Every measure and dashboard label leans on this.
- *Not* the reason it's defined that way (→ `decision`), nor how it's distorted in
  practice (→ `gotcha`).

**`business-flow` — *how does X happen?*** A business process as a sequence of
steps and states. *Descriptive, third-person.*
- *BI example:* the renewal lifecycle **trial → active → grace → churned** — the
  state model you turn into a funnel.
- *Distinct from `runbook`:* a flow explains how the **business** moves
  (understanding); a runbook tells **you** what to do in a situation (action).

**`decision` — *why did we decide X — and what did we reject?*** The fork in the
road: the choice, its rationale, the rejected alternative, and who owns it. An ADR
living inside the knowledge base — the highest-value capture of tribal "why."
- *BI example:* "**Net Revenue excludes intercompany** (2024-Q3, Finance + BI).
  Alternative — include with a footnote — rejected: double-counts across BUs.
  Owner: Finance Controller." Months later this is what stops a new analyst from
  "fixing" EMEA and breaking board reconciliation.
- *Distinct from `business-concept`:* a concept says *what the number is now*; a
  decision says *why, and what was ruled out.* Without it, settled definitions get
  re-litigated.

**`runbook` — *how do I handle situation X?*** A prescriptive, trigger-driven
procedure — "when X, do 1‑2‑3," including hold/abort conditions. *Second-person,
imperative.*
- *BI example:* **month-end revenue refresh** — *trigger:* Controller posts GL
  close → run the `fin_gl` dataflow → validate the control total against the close
  pack → if variance > 0.5 %, hold and ping #bi-finance → publish → post
  "refreshed." The situational knowledge two senior analysts carry in their heads;
  the reason month-end doesn't stall when they're on PTO.
- *Scope:* business-facing operational procedures, **not** pure infra ("restart
  the gateway").

**`gotcha` — *what would surprise me about X?*** A counterintuitive trap or
by-design behaviour that silently distorts data, metrics, or interpretation — plus
the workaround. Also covers known limitations ("by design it does **not** do Y")
when they change how you read the numbers.
- *BI example:* "**Test tenants inflate MAU** — internal test tenants aren't
  flagged at source, so raw MAU runs ~3 % high; filter `tenant_type != 'test'`."
  The single biggest class of "the dashboard is wrong."

> **Why `decision` and `runbook` earn their place.** They capture knowledge that
> exists *only* in senior people's heads — the "why we chose this" and the "what to
> do when it breaks" — which also makes them the two an overview or reference doc
> rarely contains: such docs describe the *what*, not the *why* or the
> *when-things-break*. Their absence from a given source page is a property of the
> **page**, not a sign the **type** is unneeded. A sixth `reference` type was
> considered and rejected — see ADR 0003.

### Frontmatter contract

```yaml
---
type: business-concept                 # required — one of the five (mirrors the filename prefix)
title: MWEA Autonomous Case
owner: jdoe@microsoft.com              # accountable Owner
last_reviewed: 2025-01-15              # freshness stamp (ADR 0005)
resource:                              # OPTIONAL, informational only (ADR 0002)
  - https://.../fabric/CustomerSupport/AutonomousCases
tags: [customer-support, mwea, metrics]
---
```

Consumers tolerate unknown types and broken links per OKF; the **producer**
(Copilot) is constrained to the five types by the Operating Manual.

---

## 4. Roles

- **Owner** — one person accountable for a Business Domain's pages. Reviews and
  approves PRs and runs periodic review. **The Owner vouches; Copilot edits.**
- **Ingester** — anyone who witnesses a business event or a Gap Signal and feeds
  it to Copilot. Often, but not necessarily, the Owner.
- **Copilot** — the disciplined maintainer. Reads the Operating Manual, drafts
  and updates pages, opens PRs. Never merges its own work.

---

## 5. Workflows

### 5.1 Cold-start (seed, then grow)

A **hybrid** rollout (avoids the empty-base paradox without a big workshop):

1. For each Business Domain, batch-feed the domain's **existing written sources**
   (ADO wikis, Teams docs, decision emails) to Copilot.
2. Copilot drafts **skeleton pages** across the five types.
3. The Owner reviews and merges, stamping `last_reviewed`.
4. Thereafter the bundle grows by **Gap Signal** (§5.3), not by more workshops.

This reuses the **mine-written-first, elicit-for-gaps** capture principle.

### 5.2 Ingest — the dominant loop (event-driven)

```mermaid
sequenceDiagram
  participant Human as Ingester
  participant Copilot
  participant Owner
  Human->>Copilot: "A decision was made: exclude trials. Here's the Teams link."
  Copilot->>Copilot: read index.md, find affected pages
  Copilot->>Copilot: dedup — update existing page, don't add a near-duplicate
  Copilot->>Copilot: write page + citation (link + excerpt) + stamp last_reviewed
  Copilot->>Owner: open ADO PR
  Owner->>Owner: verify against own knowledge
  Owner->>Copilot: approve + merge  (merge = trusted)
```

Triggered by **business events** — a decision, a process change, a retro. This is
the primary growth path.

Two disciplines keep ingested pages clean:

- **One source → many pages.** A real page (an FAQ, a service overview) is
  *shredded* into several typed pages, never imported 1:1 — e.g. a support-service
  overview yields one `business-concept` + a `business-flow` + a few `gotcha`s +
  one `decision`, while its email templates and mailbox facts are dropped by the
  BI-relevance test (§2).
- **Drop ephemeral status.** Roadmaps, rollout dates, and "added on <date>" notes
  are project status, not durable knowledge; they age out fast and pollute the
  freshness signal. If a chart needs a milestone date, cite the status page via
  `resource:` — don't copy it in.

### 5.3 Consumption — dual channel over one source

One source of truth (the OKF markdown), two access modes (ADR 0004):

- **Casual browsers** (business stakeholders) browse an **ADO Wiki** published
  directly from the repo ("publish code as wiki"), **as-is** — accepting that raw
  frontmatter shows at the top of each page (zero-tooling MVP; a cleanup pipeline
  is the upgrade path).
- **Deep questioners** (BI developers *and* power stakeholders comfortable
  cloning the repo) ask **Copilot Chat** over the cloned repo; Copilot reads
  `index.md` and drills into pages. This mode is not developer-only — anyone who
  needs to interrogate the knowledge rather than skim it can use it.

**Gap Signal → file-back:** when Copilot answers badly, or a human supplies
knowledge the repo lacked, that answer is filed back as an Ingest PR (§5.2).
**Consumption thereby feeds maintenance** — asking a question the base can't
answer is how the next page appears. Ingest must **dedup** so file-back updates
existing pages rather than accreting duplicates.

### 5.4 Owner periodic review — the freshness backstop

The only backstop against decay (there is no forcing gate). During review the
Owner reads `last_reviewed` dates, re-verifies pages, and re-stamps them. v1 does
**no automated staleness scanning** (ADR 0005); the review cadence must be tight
enough to bound backlog.

---

## 6. Trust & freshness

- **Trust = on `main`.** A page is trusted because an Owner approved the PR that
  merged it. There is **no** `proposed|verified` status enum — the PR approval is
  the verification (ADR 0005). Trust is an Owner's **dated attestation**, not a
  match against a system of record (tribal knowledge has none).
- **Freshness = `last_reviewed`.** A dated field carries the one signal a PR
  can't: decay over time. Owners renew it at review.

---

## 7. The Operating Manual (schema layer)

`.github/copilot-instructions.md` is the **canonical** manual, auto-loaded by
VS Code Copilot Chat; root `AGENTS.md` is a **thin pointer** for CLI users so
both client types are covered without duplicating rules (ADR 0006). It encodes:

- the five types and their "answers" tests;
- the ingest procedure: **apply the BI-relevance test (§2) → read `index.md`
  first → shred the source into typed pages → dedup against existing pages →
  write/update → stamp `last_reviewed`**;
- the Gap-Signal file-back rule;
- guardrails: never edit Raw Sources; read-only toward Fabric; reference/dimension
  data → cite the Fabric artifact, never copy rows; one concept per file; store
  citations, not verbatim threads; tolerate unknown types/broken links;
- the frontmatter contract, `<type>-<topic>.md` file naming, and domain-first layout.

It is called "Operating Manual" deliberately — **not "schema"**, which collides
with BI/DB schema (star schema, table schema).

---

## 8. Raw Sources & compliance

Raw Sources **stay where they live**. A page cites each with a **permalink + a
short human-picked excerpt**; full Teams threads / transcripts are **never**
committed (ADR 0007). Rationale: this is a Microsoft-internal team; raw sources
carry PII, and git history is permanent. Excerpting is a manual redaction point.
Link rot is accepted — the excerpt is the standalone fallback, so it must be
substantive. Elicited answers (no external link) are quoted directly with
attribution and date.

---

## 9. Non-goals & guardrails

- Not a data dictionary; does not document semantic models.
- Does not modify Fabric; `resource:` links are informational only.
- No forcing gate coupling knowledge to Fabric commits.
- No verbatim dumping of sensitive sources.
- Not the autonomous coding agent; a human always drives and an Owner always
  reviews.

---

## 10. Deferred / upgrade paths

Intentionally **out of v1** to keep owned automation at zero:

1. **OKF → Wiki transform pipeline** — strip/relocate frontmatter, generate
   `.order` from `index.md`, for a cleaner Wiki (ADR 0004).
2. **Scheduled freshness lint** — an ADO Pipeline that lists overdue pages, later
   escalating to auto-filed work items (ADR 0005).
3. **Automated M365 ingest** — pull Teams/SharePoint content in automatically
   instead of manual copy (currently manual by choice).

---

## 11. Decision log

| ADR | Decision |
| --- | --- |
| [0001](docs/adr/0001-ado-native-human-driven-copilot.md) | ADO-native repo + human-driven Copilot (not the autonomous agent) |
| [0002](docs/adr/0002-business-domain-scoped-loose-coupling.md) | Business-domain-scoped, loosely coupled to Fabric, no gate |
| [0003](docs/adr/0003-five-concept-types-domain-first-layout.md) | Five concept types, domain-first layout |
| [0004](docs/adr/0004-dual-channel-consumption-file-back.md) | Dual-channel consumption over one source, query-driven file-back |
| [0005](docs/adr/0005-trust-merged-pr-freshness-last-reviewed.md) | Trust = merged PR; freshness = `last_reviewed`; no automation in v1 |
| [0006](docs/adr/0006-copilot-operating-manual-two-files.md) | Operating Manual: canonical `copilot-instructions.md` + `AGENTS.md` pointer |
| [0007](docs/adr/0007-raw-sources-as-citation-not-verbatim.md) | Raw Sources as citation (link + excerpt), not verbatim |
| [0008](docs/adr/0008-standard-domain-template.md) | Standard domain template with section-to-type mapping |
| [0009](docs/adr/0009-generated-projections-domain-router.md) | Generated Wiki/retrieval projections and domain-aware MCP routing |
| [0010](docs/adr/0010-enforced-trust-automated-freshness.md) | Enforced domain review and automated freshness queue |
