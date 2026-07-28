# Governed BI Domain Knowledge implementation

The target architecture now has a working reference implementation at
[`toolbox/bi-knowledge`](../../toolbox/bi-knowledge/README.md).

## Implemented

- strict domain and page contracts;
- configurable secret/sensitive-content validation;
- local and allowlisted Azure DevOps source adapters with provenance;
- successful-read-only TTL caching and fail-closed ADO errors;
- whole-bundle identity, relation, citation, alias, supersession, and link checks;
- deterministic retrieval chunks and freshness state;
- verified Wiki, catalog, validation, and freshness projections;
- code-enforced domain selection and bounded lexical retrieval;
- six MCP tools with contract/code parity tests;
- append-only Gap Signals;
- idempotent stale-domain ADO work-item synchronization;
- PR, publish, and scheduled-freshness pipeline stages; and
- governed multi-format BI knowledge ingest pipeline with near-duplicate
  detection, promotion proposals, and durable conversion evidence.

## Ingest pipeline

The ingest pipeline converts external BI knowledge sources (Markdown, PNG
diagrams, DOCX, PPTX, XLSX) into reviewed governed pages. It is driven by the
operator through a Copilot session and a set of CLI commands; no automated
promotion ever writes to `domains/` without human approval.

### Supported formats

| Format | MIME type | Notes |
| --- | --- | --- |
| PDF | `application/pdf` | Byte-signature validated |
| Word document (DOCX) | `application/vnd.openxmlformats-officedocument.wordprocessingml.document` | — |
| PowerPoint (PPTX) | `application/vnd.openxmlformats-officedocument.presentationml.presentation` | — |
| Excel workbook (XLSX) | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` | — |
| CSV | `text/csv` | — |
| HTML | `text/html` | — |
| Plain text (TXT) | `text/plain` | — |
| Markdown | `text/markdown` | Direct pass-through to finalize |
| PNG | `image/png` | First-8-byte header validated; converted MD must include `## Visible text` and `## Narrative` |
| JPEG | `image/jpeg` | Byte-signature validated; same image requirements as PNG |

Formats not listed above are rejected at the locator-validation step of
`ingest-prepare`. Binary blobs without an explicit supported MIME type fail
closed before any staging attempt.

### Six ingest workflow commands

The six ingest **workflow** commands (exposed through both the CLI and the
operator runbook) are:

| Command | Purpose |
| --- | --- |
| `ingest-prepare` | Stage a batch of external sources; write the batch manifest |
| `ingest-finalize` | Accept a Copilot conversion result; persist durable evidence |
| `ingest-analyze` | Run near-duplicate fingerprint analysis across finalized sources |
| `ingest-propose` | Build a governed promotion proposal from finalized evidence |
| `ingest-validate` | Validate the `ingest/` workspace structure without writing |
| `ingest-cleanup` | Discard terminal or paused source versions and staging artefacts |

Two additional CLI commands — `ingest-soak` and `ingest-evaluate` — are
**operational diagnostics**, not workflow steps. They do not write to
`domains/`, are not part of the operator runbook, and are not counted in the
six-command total.

### Pipeline stage flow

```
ingest-prepare   →  ingest-finalize  →  ingest-analyze  →  ingest-propose
(discovered)        (converted)         (near-dup check)    (promotion-proposed)
     |                                                              |
(fingerprinted)                                           human review + PR
     |
ingest-cleanup   (terminal/paused states only)
```

Status transitions per source version:

```
null → discovered → fingerprinted → converting → converted
     → promotion-proposed → promoted
```

`ingest-cleanup` only discards source versions whose status has reached a
terminal or paused state (`converted`, `needs-review`, `failed`, `deferred`, or
`promotion-proposed`). Sources still staged (`fingerprinted`) or actively
converting (`converting`) are rejected — cleanup never deletes staged bytes that
an in-flight conversion could still be reading.

### File layout

```
<workspace>/
  registry.jsonl                                  append-only pipeline state
  staging/<ingestId-suffix>/                      temporary; removed by ingest-cleanup
  ingest/
    batches/<ingestId-suffix>/
      manifest.yaml
      promotion/
        proposed-pages/
          domains/<domainId>/<section>/<page>.md  promotable governed pages
          references/<sourceKnowledgeIdSuffix>.md flat shared source references
    snapshots/<sourceId-suffix>/<sourceVersionId-suffix>/
      envelope.json                               verified hashes + metadata
      converted.md                                durable conversion output
```

The `domains/` directory at repository root is the **read-only governed
projection**. It is built deterministically from the Markdown source branch by
`writeProjections` and must never receive direct writes from the ingest
workflow. Proposed pages from `ingest-propose` live exclusively under
`ingest/batches/…/promotion/` until a human reviewer manually copies approved
pages into a feature branch.

### Promotion (manual, domain-reviewed, PR-gated)

`ingest-propose` writes a complete review package under
`ingest/batches/<id>/promotion/`. It never touches `domains/`. The operator:

1. reads the proposed pages and review package;
2. manually copies each approved page into the matching governed domain section
   (`concepts/`, `processes/`, `rules/`, or `events/`);
3. maps each shared source reference into the `references/` folder of **every**
   governed domain that page belongs to (shared references are not auto-applied
   to multiple domains); and
4. opens the normal domain-reviewed PR.

Near-duplicate sources detected by `ingest-analyze` (including `format-variant`
hits where the normalized text is identical but the raw SHA differs) are flagged
in the proposal for human decision — they are **never** auto-merged.

### Provider status attestation

A promotion proposal's evidence carries a reviewer-declared, self-attested
`provider_status` (`verified`, `provider_changed`, `provider_unavailable`, or
`provider_unverifiable`) — the reviewer's own judgment after comparing the
accepted snapshot's recorded provider identity against the upstream source.
**Automatic provider re-resolution/revalidation at promotion time is deferred
and not implemented**: nothing in this pipeline re-fetches a source or
compares it against a prior ingest to detect drift automatically, and no
`provider_changed` (or any other drift) status is ever recorded on the
`SourceEnvelope` itself — its `status` field is only the source-version
lifecycle status. `ingest-validate` calls `validatePromotionProposal` against
every discovered review, which requires at least one surfaced warning
whenever `provider_status` is not `verified`, so a reviewer's non-verified
judgment remains visible and checkable in the durable evidence.

### Deletion and provider-drift

Deleting or renaming an upstream source does not automatically remove the
corresponding governed page. Operators must use `ingest-cleanup` to discard the
source version and then update or delete governed pages via the standard PR
process.

Provider-drift (a source locator whose `provider_config` allowlist no longer
covers it) causes `ingest-prepare` to fail closed — the manifest must be updated
before any re-ingestion attempt. Allowlists are never derived from a source's
own locator.

### Classification attestation

Every source-reference page written to `domains/` must carry a `classification`
frontmatter field (minimum three characters). This field is set by the reviewer
during promotion and is validated by the domain loader. The ingest workflow
records the original Copilot product and session ID in the envelope; these
appear verbatim in the review document so the provenance chain from raw source
to governed page is auditable end to end.

### Near-duplicate detection

`ingest-analyze` computes a `DuplicateFingerprint` per finalized source
(normalized-text SHA-256 + SimHash distance) and classifies candidates as:

- `already-ingested` — identical raw SHA-256 (same raw bytes as an existing source);
- `new-version` — same canonical locator, different raw SHA (the upstream file has
  changed in place);
- `format-variant` — identical normalized text, different raw SHA and canonical
  locator (e.g., the same document converted from DOCX and MD); or
- `possible-duplicate` — SimHash Hamming distance ≤ configured threshold (advisory;
  all three deterministic tiers above were skipped).

Near duplicates and format variants are surfaced in the promotion proposal for
human decision and are never auto-merged.

### MCP tools (hard contract: exactly six)

The catalog exposes **exactly six** MCP tools. This count is a hard contract
validated by the build:

| Tool | Purpose |
| --- | --- |
| `list_domains` | Enumerate all governed domains |
| `get_domain_overview` | Return a domain's summary and page inventory |
| `search_domain` | Lexical search within a domain |
| `get_concept` | Retrieve a specific concept page by knowledge ID |
| `get_related` | Traverse relations from a concept |
| `report_gap` | Append a Gap Signal |

`ingest-evaluate` and `ingest-soak` are **not** MCP tools.

### `npm run check`

`npm run check` runs `compile` then `bun test`. It covers all unit and
integration tests but does **not** run the 2-GB production soak profile. Use
`npm run test:ingest-soak` (30-minute timeout) for the full pressure test.
`ingest-soak smoke` (40 sources, ~8 MB) is safe for developer machines and CI
without the extended timeout.

## Deployment inputs

The implementation intentionally does not hardcode tenant-specific identity or
policy settings. Deployment administrators must provide:

- the authoritative repository checkout and target branch;
- the domain reviewer groups;
- ADO branch policy and bypass permissions;
- pipeline authorization to publish artifacts and edit work items; and
- the chosen Wiki publish branch or artifact-to-Wiki release step.

The generated Wiki and retrieval catalog are read-only projections. They must not
flow back into the Markdown source branch.

## Current repository migration

Use the existing Business Domain Knowledge repository as the source. Convert its
Overview / Flow / Supplemental structure incrementally, preserving approved
meaning and current permalinks as aliases or references. Use the older MSS COE
Wiki Business Intelligence folders only as cited raw-source input.

Start with one domain, run its real-question retrieval benchmark, and add two
domains with different vocabulary before scaling to the remaining LBs.
