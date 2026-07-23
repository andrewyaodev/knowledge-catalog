# Governed BI Knowledge Tool

`coe-bi-knowledge` is the executable reference implementation for the
[Governed BI Domain Knowledge design](../../docs/superpowers/specs/2026-07-23-governed-bi-domain-knowledge-design.md).
It keeps Markdown authoritative and generates two read-only projections:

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

## Validate and build

```powershell
node dist\cli.js validate --source C:\path\to\business-domain-knowledge
node dist\cli.js build `
  --source C:\path\to\business-domain-knowledge `
  --output C:\temp\bi-knowledge-generated
```

The build refuses to create projections if validation has an error. Warnings,
including overdue review dates, remain visible in the reports and catalog.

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
