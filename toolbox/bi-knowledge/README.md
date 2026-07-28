# Governed BI Knowledge Tool

`coe-bi-knowledge` is the executable reference implementation for the
[Governed BI Domain Knowledge design](../../docs/superpowers/specs/2026-07-23-governed-bi-domain-knowledge-design.md).
It keeps Markdown authoritative and generates three read-only projections:

- a normalized, reviewable `domains/` Markdown tree;
- a clean Azure DevOps Wiki tree; and
- a normalized retrieval catalog served by a domain-aware MCP router.

The build also produces validation and freshness reports. It never edits Fabric,
semantic models, reports, or source documents.

## What it enforces

- one standard domain structure;
- valid manifests and page frontmatter;
- immutable, unique `knowledge_id` values;
- section/type placement;
- resolvable relations, citations, supersession, aliases, and Markdown links;
- ownership and review metadata;
- configurable secret/sensitive-content patterns;
- no generated files in source;
- stale warnings without hiding knowledge; and
- deterministic, post-write-verified projections.

## Source layout

```text
domains/<domain-slug>/
  domain.yaml
  index.md
  concepts/
  processes/
  rules/
  events/
  references/
```

Every section directory must be present. If it has no page yet, retain it with a
`.keep` file; the generated projection will show no entries until governed
knowledge is captured. Each overview must also provide two to five list items
under `## Guided Investigation Paths`.

## Install and verify

```powershell
Set-Location toolbox\bi-knowledge
npm ci
npm run check
npm run build
```

`npm run check` runs `compile` then `bun test` (all unit and integration tests except
the soak harness). It does **not** run the 2-GB production soak profile. Use the
separate `test:ingest-soak` script to run the full pressure test:

```powershell
npm run test:ingest-soak -- --workspace C:\temp\soak-workspace
```

## Validate and build

```powershell
node dist\cli.js validate --source C:\path\to\business-domain-knowledge
node dist\cli.js build `
  --source C:\path\to\business-domain-knowledge `
  --output C:\temp\bi-knowledge-generated
```

The build refuses to create projections if validation has an error. Warnings,
including overdue review dates, remain visible in the reports and catalog.
The output directory contains `domains/`, `wiki/`, `catalog.json`,
`validation-report.json`, and `freshness-report.json`. The generated `domains/`
tree is a deterministic compiled projection for inspection and packaging; it
does not replace the authoritative source tree or bypass promotion review.

### Azure DevOps source

The source adapter uses the Azure DevOps Items API and Azure CLI identity. It does
not store PATs.

```powershell
az login
node dist\cli.js validate `
  --ado-organization MSSCOE `
  --ado-project "MSS COE" `
  --ado-repository "Business Domain Knowledge" `
  --ado-ref refs/heads/main `
  --ado-allow "domains/**"
```

Access is rejected before authentication when a path is outside the configured
allowlist. Successful reads include source path, repository, ref, and SHA-256
content hash. Failed reads are never cached or replaced by local content.

## MCP router

```powershell
node dist\cli.js mcp `
  --catalog C:\temp\bi-knowledge-generated\catalog.json `
  --gap-store C:\temp\bi-knowledge-generated\gaps.jsonl
```

The public contract contains exactly six tools:

| Tool | Purpose |
| --- | --- |
| `list_domains` | List domains without loading page bodies. |
| `get_domain_overview` | Resolve one domain and load its entry point. |
| `search_domain` | Search at most five hits in selected sections. |
| `get_concept` | Load selected heading chunks under the context budget. |
| `get_related` | Traverse declared relations and optional evidence. |
| `report_gap` | Append a structured Gap Signal. |

Domain resolution is internal. Search and page loads fail if a domain cannot be
resolved uniquely. Source-reference bodies are excluded unless explicitly
requested. Every response includes catalog build provenance.

## Freshness queue

`freshness-queue` reads `freshness-report.json` and creates or updates one open ADO
work item per stale domain:

```powershell
node dist\cli.js freshness-queue `
  --report C:\temp\bi-knowledge-generated\freshness-report.json `
  --organization-url https://dev.azure.com/MSSCOE `
  --project "MSS COE" `
  --terminal-state Closed Done Removed
```

Locally, it uses Azure CLI identity. In Azure Pipelines, map
`$(System.AccessToken)` to `SYSTEM_ACCESSTOKEN` and grant the build service
**View work items** and **Edit work items**. Queue identity uses the stable
`bi-knowledge-domain:<sha256-of-domain-id>` tag rather than the mutable work-item title.
Adjust `--terminal-state` when the target process uses different completed states.

## Ingest workflow

The ingest workflow stages external sources, converts them with a Copilot
product under human supervision, analyzes accepted evidence for duplicates,
and proposes governed pages for review. The CLI exposes **six ingest workflow
commands** (plus two CLI-only operational commands; see below). Every workflow
command parses strict YAML/JSON input and prints machine-readable JSON on
stdout. Every command exits `1` on error or incomplete validation.
**There is no command that writes directly to `domains/`** — proposed pages,
source references, and review packages are always written under `ingest/`,
never copied into a governed domain automatically.

```powershell
node dist\cli.js ingest-prepare  --manifest <yaml> --workspace <path>
node dist\cli.js ingest-finalize --submission <json> --workspace <path>
node dist\cli.js ingest-analyze  --ingest-id <id> --workspace <path> [--catalog <json>]
node dist\cli.js ingest-propose  --proposal <yaml> --workspace <path> [--catalog <json>]
node dist\cli.js ingest-validate --source <repository-root>
node dist\cli.js ingest-cleanup  --ingest-id <id> --source-version <id> --workspace <path>
```

### Supported source formats

| Format | MIME type | Notes |
| --- | --- | --- |
| PDF | `application/pdf` | Byte-signature validated |
| Word document (DOCX) | `application/vnd.openxmlformats-officedocument.wordprocessingml.document` | — |
| PowerPoint (PPTX) | `application/vnd.openxmlformats-officedocument.presentationml.presentation` | — |
| Excel workbook (XLSX) | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` | — |
| CSV | `text/csv` | — |
| HTML | `text/html` | — |
| Plain text (TXT) | `text/plain` | — |
| Markdown | `text/markdown` | Fully supported. |
| PNG | `image/png` | Supported. Converted markdown must include `## Visible text` and `## Narrative`. |
| JPEG | `image/jpeg` | Supported. Same requirements as PNG. |

Formats not listed above are not supported and will be rejected by `ingest-prepare` at the locator-validation step. Binary blobs without an explicit supported MIME type fail closed before any staging attempt.

### Registry and snapshot layout

```text
<workspace>/
  registry.jsonl                                  append-only, one event per line
  ingest/
    batches/<ingestId-suffix>/
      manifest.yaml                             staged batch manifest
      report.jsonl                              conversion report rows
      promotion/
        proposed-pages/
          domains/<domainId>/<section>/<page>.md
          domains/<domainId>/review/<section>/<page>.review.json
          references/<sourceKnowledgeIdSuffix>.md
    snapshots/<sourceId-suffix>/<sourceVersionId-suffix>/
      envelope.json                             durable, verified conversion evidence
      converted.md                              hash-verified snapshot
  staging/<ingestId-suffix>/                    temporary; removed by ingest-cleanup
```

`ingestId-suffix` strips the `ingest:` prefix from the fully-qualified ID; similarly `source:` and `source-version:` prefixes are stripped to form filesystem-safe path segments.

### Deletion and provider-drift

`ingest-cleanup` only discards a source version that has reached a terminal
or paused status (`converted`, `needs-review`, `failed`, `promotion-proposed`,
or `deferred`). A source version that is staged
(`fingerprinted`) or actively converting (`converting`) cannot be discarded —
this prevents cleanup from deleting staged bytes an in-flight conversion could
still read. Re-run `ingest-cleanup` once the source version reaches a terminal
or paused status.

`provider_status` (`verified`, `provider_changed`, `provider_unavailable`, or
`provider_unverifiable`) in a promotion proposal's evidence is
reviewer-declared, self-attested promotion evidence — the reviewer sets it
after comparing the accepted snapshot's recorded provider identity against
the upstream source before approving promotion. **The implementation does
not automatically re-resolve or re-fetch a source's provider at promotion
time** to detect drift; there is no automatic comparison against a prior
ingest and no `provider_changed` status recorded automatically anywhere,
including on the `SourceEnvelope` itself (its `status` field is the
lifecycle status — `discovered`, `fingerprinted`, `converted`, and so on —
never a provider-drift indicator). Automatic provider revalidation is
deferred/not implemented. A non-`verified` `provider_status` must carry at
least one surfaced warning — `ingest-validate` calls `validatePromotionProposal`
against every discovered review and flags one that declares a non-verified
status with no warnings — so the reviewer's judgment remains visible and
checkable in the durable evidence.

### Classification attestation

Every source-reference page written to `domains/` must carry a `classification`
frontmatter field (minimum three characters). This field is set by the reviewer
during promotion and is validated by the domain loader. The ingest workflow
records the original Copilot product and session ID in the envelope; these
appear verbatim in the review document so the provenance chain from raw source to
governed page is auditable end to end.

`ingest-validate` returns success (`{"valid":true,"issues":[]}`) when no
`ingest/` directory exists yet, so it is safe to run unconditionally in CI. The
Validate stage in `azure-pipelines.yml` runs it after governed validation; the
Publish stage still publishes only governed Wiki/catalog/report artifacts —
CI never publishes ingest drafts.

`ingest-prepare`'s manifest supports Local, HTTPS, Azure DevOps Git, and Azure
DevOps Wiki sources. Non-local sources require a matching, explicit
`provider_config` section (HTTPS allowed hosts; ADO allowed
organization/project/repository/path/ref scopes) — a source whose provider
has no matching config in `provider_config` fails closed before any network
call or authentication attempt. Allowlists are never derived from a source's
own locator.

Operator flow:

1. create a batch manifest;
2. run `ingest-prepare`;
3. ask Copilot to follow `templates/copilot-ingest-instructions.md`;
4. run `ingest-finalize` per source;
5. run `ingest-analyze`;
6. review and run `ingest-propose`;
7. copy approved proposed pages into a feature branch only after human approval;
8. open the normal domain-reviewed PR.

Step 7 is a manual, human-approved relocation, not a CLI action: a reviewer
reads the proposed pages and review package under `ingest/batches/<id>/promotion/`
and copies each approved page into its governed domain's matching section
(`concepts/`, `processes/`, `rules/`, or `events/`). Because a batch's shared
source references are proposed under a single flat `references/` folder in the
ingest workspace, the reviewer maps each one into the `references/` folder of
every governed domain that page belongs to before opening the PR.

No upstream source is ever deleted by this workflow, and no separate AI service
is called — conversion happens through the Copilot product the operator is
already using, and every accepted result is retained as durable evidence under
`ingest/` until a human proposes and approves its promotion.

## Live Copilot quality evaluation

`ingest-evaluate` scores a human-reviewed rubric of already-finalized live
Copilot conversions against six fixed quality gates and writes a
machine-readable report. It is a CLI command only — it is not one of the six
MCP tools, and it never writes to `domains/`.

```powershell
node dist\cli.js ingest-evaluate `
  --workspace C:\path\to\ingest-workspace `
  --rubric templates\ingest-evaluation-rubric.yaml `
  --report C:\temp\live-evaluation-report.json
```

The rubric is a strict YAML/JSON list with one record per unique evaluated source
(see `templates/ingest-evaluation-rubric.yaml` for the exact shape):
`source_id`, `provenance_complete`, `expected_structures`/`represented_structures`,
`readable_diagram_labels`/`recovered_diagram_labels`,
`asserted_relationships`/`correct_relationships`, `summary_supported`,
`uncertainty_complete`, `reviewer`, `reviewed_at` (ISO timestamp), and `notes`.
Every field is validated, including nonnegative counts, numerator-<=-denominator
invariants, a well-formed `source_id`, reviewer email, and ISO timestamp; a
rubric that fails validation is rejected before any scoring happens.

The command never trusts a rubric's declarations on their own: every unique
`source_id` must resolve to durable, finalized conversion evidence already
present under the workspace's `ingest/snapshots/`, cross-checked against
`registry.jsonl`. Finalized evidence remains eligible while its latest status
is `converted`, `needs-review`, `already-ingested`, `promotion-proposed`, or
`promoted`. Missing, failed, deferred, or discarded evidence fails closed with
the offending source IDs named in the error and no report is written.

A production run additionally requires **exactly 100 unique** rubric records and
**at least 20** with `readable_diagram_labels > 0` (diagram or slide-image
sources); both gates fail closed (no report written) rather than being
weakened for a smaller sample. The library scorer (`scoreLiveEvaluation`)
remains usable directly in focused tests with fewer records — only the CLI
enforces the production sample size.

The six scored gates, each computed as `numerator / denominator` per the
underlying counts and never passing when the denominator is zero
(reported as `not_measured`, not a pass):

| Gate | Threshold |
| --- | --- |
| Provenance completeness | 100% |
| Structural page/slide/sheet coverage | >= 98% |
| Diagram visible-text recall | >= 90% |
| Asserted diagram relationship precision | >= 90% |
| Summaries without unsupported claims | >= 95% |
| Uncertainty accounting for unreadable/ambiguous elements | 100% |

When every rubric source resolves to finalized evidence and the sample-size
gates pass, the report (including per-source findings and evaluation
metadata) is written atomically — via a temp file plus rename — and printed
as structured JSON on stdout, with exit code `1` whenever any gate fails or
is `not_measured`.

Operator workflow for a production evaluation:

1. select 100 representative files from a user-supplied Wiki checkout with at
   least 20 diagrams/slide images, without hardcoding the checkout path;
2. process them through `ingest-prepare`/`ingest-finalize` in at least 5
   reviewed Copilot batches (a single manifest is capped at 20 sources, so
   100 sources mechanically requires 5 or more batches);
3. record which Copilot product converted each batch, session IDs where
   available, tools used, and the date;
4. have a human reviewer score the rubric against the finalized conversions
   and source truth;
5. run `ingest-evaluate` and inspect any failed or `not_measured` gates in
   the report.

The Wiki checkout currently supplied for this repository contains only 47
Markdown and 32 PNG files (79 supported sources total) — fewer than the 100
required for a production evaluation. A production run needs additional
supported sources before it can proceed; the exactly-100 gate is not relaxed
to accommodate the smaller checkout.

## Ingest load testing (ingest-soak)

`ingest-soak` is a CLI-only pressure-test harness that drives the full
`prepare → finalize → analyze` pipeline against a synthetic source corpus and
measures throughput, memory ceiling, and error rates. It is **not** one of the
six MCP tools and **not** one of the six ingest workflow commands; it is an
operational diagnostic run manually or in a dedicated pipeline job.

```powershell
# Smoke profile — 40 sources, ~8 MB; safe for developer machines and CI
node dist\cli.js ingest-soak --profile smoke --workspace C:\temp\soak-workspace

# Production profile — 1 000 sources, ~2 GB, 200 images; requires dedicated runner
node dist\cli.js ingest-soak --profile production --workspace C:\temp\soak-workspace
```

`npm run check` never runs `ingest-soak`. Use `npm run test:ingest-soak` (which
sets a 30-minute timeout) to run the harness from the package scripts.

## Azure Pipelines deployment

`azure-pipelines.yml` assumes this package is present at
`toolbox/bi-knowledge` in the authoritative knowledge repository and that
`domains/` is at repository root. It:

1. compiles/tests the tool and validates source on PRs;
2. publishes Wiki/catalog/report artifacts after validation; and
3. synchronizes stale-domain review items on the weekday schedule.

Configure these repository policies separately:

- deny direct pushes to `main`;
- require the Validate stage;
- require one authorized reviewer for each affected domain;
- prevent the PR author from satisfying that approval; and
- restrict and audit policy bypasses.

Copy `templates/pull_request_template.md` to the target repository's configured
ADO pull-request template location.

## Migration from current repositories

The existing
[Business Domain Knowledge repository](https://dev.azure.com/MSSCOE/MSS%20COE/_git/Business%20Domain%20Knowledge)
is the target authoritative store. Migrate its shared structure as follows:

| Current page | Target |
| --- | --- |
| Domain Overview | `index.md` Business Overview |
| Flow pages | `processes/` |
| Supplemental definitions | `concepts/` |
| Supplemental rules, decisions, caveats | `rules/` |
| Dated changes that affect interpretation | `events/` |
| Permalinks and approved excerpts | `references/` |

The
[MSS COE Wiki Business Intelligence tree](https://dev.azure.com/MSSCOE/MSS%20COE/_git/MSS%20COE%20Wiki?path=/Business-Intelligence)
is migration input only. Shred useful LOB material through the BI-Relevance Test;
do not copy its folder tree, metric inventories, report details, or operational
trivia verbatim.

## Adopted implementation methods

The source adapter, provenance, cache, gap, and contract-parity patterns were
adopted after reviewing the supplied COE Knowledge MCP package. The code-enforced
selection gate, validation-before-generation, post-generation verification, and
honest failure state were adopted after reviewing the supplied SIA Selfserve
Report Builder. This package does not copy either product's domain-specific code.
