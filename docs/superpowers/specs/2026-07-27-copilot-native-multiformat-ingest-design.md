# Copilot-Native Multi-Format Knowledge Ingest Design

**Status:** Approved design  
**Date:** 2026-07-27  
**Extends:** [Governed BI Domain Knowledge Design](2026-07-23-governed-bi-domain-knowledge-design.md)

## 1. Summary

Add a Copilot-guided preprocessing layer before the governed BI knowledge build.
The layer accepts small, reviewed batches of mixed-format source files, converts
each source into a durable Markdown evidence snapshot, detects prior ingestion
and similar sources, and prepares candidate governed knowledge for human review.

Copilot owns conversion and semantic interpretation. It may use available tools,
including MarkItDown-compatible converters and multimodal capabilities, but the
workflow contract does not depend on one converter implementation or model.

The preprocessing layer never publishes knowledge directly. Only a reviewed
promotion PR may add business concepts, processes, rules, events, or source
references to the authoritative `domains/` tree. The existing governed compiler
continues to validate and publish approved Markdown.

## 2. Goals

- Accept up to 20 sources in one reviewed ingest session.
- Support local folders, HTTP(S), and Azure DevOps Git or Wiki sources.
- Convert common business formats into full Markdown evidence snapshots.
- Preserve enough provenance to identify exactly what Copilot processed.
- Interpret diagrams, flows, business structures, and slides without presenting
  uncertain relationships as facts.
- Detect exact duplicates, formatting variants, source revisions, and likely
  near-duplicates before expensive or redundant promotion work.
- Keep generated content in quarantine until a human approves a promotion PR.
- Exercise the infrastructure against 1,000 files, 2 GB, and 200 images.
- Evaluate live Copilot conversion quality against 100 representative files.

## 3. Non-goals

- Accepting every possible file format without a declared converter contract.
- Letting a converter or Copilot write directly to `main`.
- Treating generated summaries as authoritative business knowledge.
- Deleting upstream files from local folders, websites, ADO Git, or ADO Wiki.
- Replacing the existing governed compiler, Wiki generator, catalog, or MCP
  router.
- Reconstructing a discarded binary from its hash.
- Automatically merging semantically similar sources.
- Shipping model weights or a model runtime in this repository.

## 4. Decisions

1. **Copilot-native orchestration.** A user starts ingest through GitHub Copilot
   or Microsoft 365 Copilot. Copilot performs conversion and interpretation with
   the tools available in that environment.
2. **Small reviewed batches.** One session accepts at most 20 files and at most
   2 GB total. One file may not exceed 250 MB.
3. **Full evidence retention.** A successful conversion retains full extracted
   Markdown, source metadata, a one- or two-sentence summary, integrity hashes,
   and conversion warnings.
4. **No upstream deletion.** The workflow deletes only temporary staged copies
   that it owns. It never deletes the provider's source.
5. **Human promotion.** Generated content remains draft evidence until a domain
   reviewer approves a promotion PR.
6. **Warning-only provider drift.** An inaccessible or changed provider produces
   a prominent promotion warning but does not technically block an authorized
   reviewer.
7. **Separate responsibilities.** The preprocessor handles acquisition,
   conversion, evidence identity, and deduplication. The governed compiler
   validates only approved domain knowledge.
8. **Explainable duplicate detection.** Provider lineage, cryptographic hashes,
   normalized fingerprints, and near-duplicate fingerprints generate
   candidates. Copilot and a reviewer classify candidates; the system never
   auto-merges them.
9. **No separate model service.** Conversion may use the selected GitHub Copilot
   or Microsoft 365 Copilot service and its available tools. The workflow does
   not call a separate cloud OCR, vision, embedding, or document-intelligence
   service.

## 5. Architecture

```mermaid
flowchart LR
    U[User and Copilot] --> B[Batch intake: at most 20 files]
    B --> A[Acquire and fingerprint]
    A --> R{Ingest registry match?}
    R -->|Exact source already ingested| N[Reuse existing evidence]
    R -->|New or changed source| C[Copilot conversion and interpretation]
    C --> V[Draft validation and safety scan]
    V --> Q[Quarantine evidence package]
    Q --> D[Duplicate and revision candidates]
    D --> H[Human review]
    H -->|Discard or defer| X[Registry outcome]
    H -->|Approve| P[Promotion PR]
    P --> G[Governed domains tree]
    G --> K[Existing strict compiler]
    K --> W[Wiki, catalog, reports, MCP]
```

### 5.1 Component boundaries

| Component | Responsibility | Does not do |
| --- | --- | --- |
| Batch intake | Resolve user-selected providers and enforce batch limits | Interpret content |
| Acquisition | Retrieve bytes and provider metadata safely | Publish or summarize |
| Ingest registry | Track source identity, versions, hashes, outcomes, and promotion links | Store authoritative knowledge |
| Copilot conversion | Produce full Markdown, summary, structure, and uncertainties | Approve business meaning |
| Draft validator | Check package completeness, safety, traceability, and format-specific coverage | Apply governed-domain semantics |
| Duplicate analyzer | Find exact, normalized, revision, and near-duplicate candidates | Merge sources |
| Promotion builder | Propose domain pages and source references | Merge a PR |
| Governed compiler | Validate approved domain Markdown and generate projections | Read arbitrary source formats |

## 6. Storage layout

The first release uses an `ingest/` root beside, not inside, `domains/`. The
governed compiler remains scoped to `domains/`. The ingest validator governs the
new root separately.

```text
ingest/
  registry/
    sources.jsonl
    promotions.jsonl
  snapshots/
    <source-id>/
      <source-version-id>.md
      <source-version-id>.yaml
  batches/
    <ingest-id>/
      manifest.yaml
      conversion-report.json
      promotion/
        proposed-pages/
domains/
  <domain-id>/
    ...
```

Temporary binary downloads live outside the repository in a per-session staging
directory. A successful conversion removes its staged binary only after the
Markdown snapshot, metadata envelope, and report have been written, reopened,
and integrity-checked. A failed conversion retains its staged binary until the
user retries or explicitly discards the session.

Only snapshots and registry records included in an approved promotion PR reach
`main`. Rejected or abandoned local drafts do not become trusted repository
content.

## 7. Source envelope

Every discovered source receives a stable `source_id`. Each changed byte stream
creates a `source_version_id`.

Required fields:

```yaml
schema_version: "1.0"
source_id: source:<uuid>
source_version_id: source-version:<uuid>
ingest_id: ingest:<uuid>
status: converted

provider:
  kind: local | https | azure_devops_git | azure_devops_wiki
  original_locator: <path-or-url>
  canonical_locator: <normalized-path-or-final-url>
  provider_item_id: <stable-provider-id-or-null>
  repository: <repository-or-null>
  ref_or_commit: <ref-commit-or-null>
  git_object_id: <object-id-or-null>
  etag: <etag-or-null>
  last_modified: <timestamp-or-null>

source:
  title: <captured-or-derived-title>
  mime_type: <verified-mime-type>
  extension: <normalized-extension>
  byte_size: 12345
  source_date: 2026-07-27 | null
  retrieved_at: 2026-07-27T09:00:00Z
  raw_sha256: <64-lowercase-hex>

conversion:
  copilot_product: github-copilot | microsoft-365-copilot
  session_id: <available-session-identity-or-null>
  converted_at: 2026-07-27T09:05:00Z
  markdown_sha256: <64-lowercase-hex>
  normalized_text_sha256: <64-lowercase-hex>
  near_duplicate_fingerprint: <versioned-fingerprint>
  summary: <one-or-two-sentences>
  warnings: []
  uncertainties: []
  staged_binary_deleted_at: 2026-07-27T09:06:00Z | null

promotion:
  candidate_domain_ids: []
  candidate_knowledge_ids: []
  promoted_knowledge_ids: []
```

An implementation may add fields only through a schema version change. Fields
that a provider or Copilot product cannot supply are serialized as `null`; they
are never omitted or fabricated.

## 8. Integrity and source validation

### 8.1 Hashes

- `raw_sha256` hashes the exact source bytes before conversion.
- Local files are streamed directly into SHA-256.
- HTTP(S) sources hash the final response body after redirects while retaining
  both the original and final URL.
- ADO sources hash downloaded blob bytes and also retain repository, ref or
  commit, path, and Git object ID when available.
- `markdown_sha256` hashes the durable generated Markdown bytes.
- `normalized_text_sha256` hashes normalized extracted text and detects sources
  that differ only in harmless formatting.

Hashes prove byte identity and output integrity. They do not prove business
accuracy, preserve deleted bytes, or replace provider metadata.

### 8.2 Provider revalidation

Before promotion, the workflow attempts to resolve the provider again:

- same provider identity and same raw hash: `verified`;
- source accessible but hash changed: `provider_changed`;
- source inaccessible: `provider_unavailable`;
- provider lacks a stable version contract: `provider_unverifiable`.

The last three states render a prominent warning in the review package. They do
not block an authorized reviewer from promoting the draft.

## 9. Duplicate and revision detection

Deduplication occurs in the ingest preprocessor, not the governed compiler.

### 9.1 Candidate layers

1. **Provider lineage**
   - Same ADO repository/path with a different commit is a likely revision.
   - Same canonical HTTP URL with a changed ETag or hash is a likely revision.
   - Same normalized local path with a changed hash is a likely revision.
2. **Raw SHA-256**
   - The same byte hash is an exact source duplicate, regardless of filename.
3. **Normalized-text SHA-256**
   - The same normalized text hash is a content duplicate with formatting or
     container differences.
4. **Versioned MinHash or SimHash**
   - Chunk-level fingerprints shortlist sources with substantial textual
     overlap.
5. **Copilot classification**
   - Copilot compares title, summary, extracted text, tables, and structure
     against shortlisted registry records and current governed source
     references.

### 9.2 Outcomes

| Outcome | Meaning | Action |
| --- | --- | --- |
| `already-ingested` | Same provider version or exact content | Reuse existing evidence; no conversion or promotion duplicate |
| `format-variant` | Same normalized content in a different container or layout | Link records; reviewer chooses canonical evidence |
| `new-version` | Same source lineage with changed content | Create a version and show a content delta |
| `possible-duplicate` | Similar content without proven lineage | Require reviewer classification |
| `related-source` | Complementary evidence about the same topic | Retain both and propose relationships |
| `unrelated` | Similarity was incidental | Retain independently |

Near matches are never merged automatically. Titles are search signals, not
identity.

## 10. Format contract

| Format | Required generated Markdown |
| --- | --- |
| PDF | Page boundaries, reading order, headings, paragraphs, tables, links, captions, and image placeholders |
| DOCX | Headings, paragraphs, lists, tables, links, captions, and relevant document properties |
| PPTX | Slide order, titles, body text, notes, tables, captions, and visual relationship analysis |
| XLSX | Workbook and sheet boundaries, bounded tables, displayed values, formulas, named ranges, and truncation notices |
| CSV | Header and row structure with encoding and truncation notices |
| HTML | Semantic headings, text, lists, tables, and links; scripts and styles excluded |
| TXT | Normalized text with encoding metadata |
| Markdown | Normalized Markdown with links and image references preserved |
| PNG/JPEG | Dimensions and metadata, visible text, structured nodes, connections, grouping, and uncertainty |

Image conversion must separate:

1. **Visible text** — labels, headings, callouts, and annotations.
2. **Structured relationships** — nodes, arrows, containment, ordering, and
   grouping.
3. **Narrative interpretation** — a concise explanation of the apparent flow or
   business structure.
4. **Uncertainties** — unreadable text, ambiguous arrows, overlapping shapes, or
   inferred relationships.
5. **Optional Mermaid** — a review aid, never asserted as authoritative truth.

Encrypted, corrupt, unsupported, or unreadable inputs become `needs-review` or
`failed`; the workflow never emits a success-shaped empty document.

### 10.1 Extension contract

New formats use a versioned converter plugin contract:

```text
canHandle(source metadata) -> confidence
convert(source, session context) -> source snapshot + diagnostics
validate(snapshot, source metadata) -> coverage findings
```

The plugin declares supported MIME types, extensions, size limits, required
Copilot capabilities, and expected output sections. A plugin cannot bypass the
source envelope, safety scan, draft validator, or promotion gate.

## 11. Lifecycle and idempotency

```text
discovered
  -> fingerprinted
  -> already-ingested
  -> converting
     -> converted
     -> needs-review
     -> failed
  -> promotion-proposed
     -> promoted
     -> deferred
     -> discarded
```

- Each state transition appends a registry event.
- Re-running the same provider identity and raw hash is idempotent.
- A changed hash creates a new source version and never overwrites history.
- Sources in one batch process independently.
- A partial batch may promote successful sources while exposing every failed or
  deferred source in the report.
- A failed source never disappears from accounting.
- Promotion links each accepted `source_version_id` to the resulting stable
  `knowledge_id` values.

## 12. Copilot conversion workflow

1. The user selects no more than 20 sources and confirms they may be processed
   by the chosen Copilot product.
2. Copilot resolves providers and records the initial batch manifest.
3. The workflow checks file count, total size, individual size, provider
   allowlists, file signature, and MIME type.
4. It fingerprints raw bytes and checks the ingest registry.
5. Exact prior ingestion reuses the existing evidence.
6. Copilot converts each new or changed source into the format contract.
7. Copilot writes a full Markdown snapshot, summary, structure, warnings, and
   uncertainties.
8. The validator checks source coverage, required metadata, safety, hashes, and
   conversion-report completeness.
9. The duplicate analyzer compares the snapshot with the registry and current
   governed source references.
10. Copilot proposes domains, sections, page types, relationships, and source
    references.
11. A human reviews evidence, duplicate candidates, provider warnings, and
    proposed business meaning.
12. Approval opens or updates a promotion PR.
13. Existing domain-review and governed-build policies control merge.

## 13. Promotion contract

A promotion PR contains:

- the accepted source snapshot and envelope;
- proposed governed pages under `domains/`;
- explicit links from governed pages to accepted source versions;
- duplicate or revision decisions;
- provider revalidation status;
- conversion warnings and unresolved uncertainties;
- the affected domain owner and reviewer group; and
- no temporary binary files.

Reviewers must confirm:

- the generated evidence represents the source closely enough for review;
- summaries and diagram interpretations contain no unsupported claims;
- uncertain relationships remain marked as uncertain;
- an existing concept should not be updated instead;
- source classification permits repository retention;
- provider drift warnings are understood; and
- promoted business meaning passes the BI-Relevance Test.

## 14. Safety and resource controls

- Maximum 20 files per batch.
- Maximum 2 GB per batch.
- Maximum 250 MB per source.
- Verify MIME signatures rather than trusting extensions.
- Never execute macros, scripts, embedded objects, or spreadsheet formulas.
- Remove active HTML scripts and styles from extracted output.
- Enforce configurable provider and HTTP-host allowlists.
- Bound redirects, response time, decompression, worksheet dimensions, row
  counts, column counts, page counts, and generated Markdown size.
- Reject path traversal and case-insensitive output collisions.
- Apply secret and sensitive-content scanning before a snapshot can enter Git.
- Require the user to attest that the source classification permits processing
  by the selected Copilot product.
- Keep quarantine and registry access narrower than general Wiki readership.
- Report every skipped, truncated, encrypted, corrupt, or unsupported element.

## 15. Error handling

| Failure | Required behavior |
| --- | --- |
| Provider authentication or permission | Record provider error; do not substitute local or cached content |
| Network interruption | Retry within a bounded policy; retain resumable state |
| Unsupported or encrypted format | Mark `needs-review`; retain staged input until explicit cleanup |
| Copilot conversion interruption | Resume from the last durable source state |
| Empty or malformed conversion | Fail that source; never emit an empty success |
| Snapshot hash mismatch after write | Fail and retain staged input |
| Registry write failure | Fail closed before deleting the staged binary |
| Sensitive-content finding | Prevent Git persistence and require authorized handling |
| Duplicate ambiguity | Retain all candidates and require reviewer classification |
| Provider changed or unavailable at promotion | Show a prominent warning; permit authorized override |
| One source fails in a batch | Continue independent sources and report a partial batch |

## 16. Pressure and quality testing

### 16.1 Reproducible infrastructure soak

Generate or use a 1,000-file, 2-GB corpus containing 200 images. Process it as 50
or more batches that honor the 20-file limit. Recorded Copilot conversion
responses make the run repeatable and isolate infrastructure behavior.

Required corpus features:

- every supported format;
- exact duplicates with different names;
- formatting-only variants;
- provider revisions;
- seeded near-duplicates;
- unrelated files with similar titles;
- corrupt, encrypted, oversized, and unsupported sources;
- diagrams with ambiguous arrows and unreadable labels;
- interruption points during acquisition, conversion, snapshot writing, registry
  writing, and promotion preparation.

Acceptance gates:

| Area | Criterion |
| --- | --- |
| Accounting | Every source ends in an explicit state |
| Idempotency | Reruns create no duplicate registry records or promotion pages |
| Exact deduplication | 100% of seeded exact duplicates detected |
| Near-duplicate candidates | At least 95% recall on seeded candidates |
| Recovery | Interrupted runs resume without lost or repeated successful work |
| Integrity | Every durable snapshot passes reopen-and-hash verification |
| Memory | Peak process RSS below 1.5 GB |
| Duration | Infrastructure run completes within 30 minutes |
| Reference machine | Results identify OS, storage, CPU, memory, and tool versions; baseline is 4 cores and 16 GB RAM |

### 16.2 Live Copilot quality evaluation

The user will provide a local checkout of a real Wiki repository. Select 100
representative files, including 20 diagrams or slide-like images, and process
them through live Copilot in five or more reviewed batches.

Human evaluators use a fixed rubric and record source-level findings.

Acceptance gates:

| Area | Criterion |
| --- | --- |
| Provenance | 100% required source-envelope fields present or explicitly unavailable |
| Structural coverage | At least 98% of document pages, slides, and bounded sheets represented |
| Diagram text | At least 90% recall for readable labels |
| Diagram relationships | At least 90% precision for asserted nodes and connections |
| Summary grounding | At least 95% of summaries contain no unsupported claim |
| Uncertainty | Unreadable or ambiguous source elements are explicitly identified |
| Promotion safety | No draft enters `domains/` without reviewer approval |

The evaluation records the Copilot product, session, available tools, and date.
It does not assume that two model runs produce identical prose.

## 17. Reports

Every batch emits:

- counts by state and format;
- input bytes and Markdown bytes;
- provider calls and failures;
- exact, normalized, revision, and near-duplicate candidates;
- conversion warnings and uncertainties;
- truncated or skipped source elements;
- staged-binary cleanup results;
- proposed domains and knowledge IDs;
- promotion and reviewer status; and
- elapsed time and peak memory for automated stages.

Reports must not claim complete success when any source is failed,
`needs-review`, deferred, or unaccounted.

## 18. Rollout

1. Define and validate the source envelope and append-only registry.
2. Implement safe local-folder acquisition and Markdown pass-through.
3. Add Copilot-native conversion for PDF, DOCX, PPTX, XLSX, CSV, HTML, and TXT.
4. Add PNG/JPEG diagram interpretation and uncertainty output.
5. Add HTTP(S) and ADO Git/Wiki providers.
6. Add exact, normalized, revision, and near-duplicate analysis.
7. Add promotion PR generation while preserving the existing compiler boundary.
8. Pass the 1,000-file reproducible soak.
9. Run the 100-file live evaluation against the user-provided local Wiki.
10. Tune converter prompts and duplicate thresholds from measured failures.
11. Pilot with one domain before enabling broader contributor use.

## 19. Acceptance summary

The design is ready for implementation planning when:

- one Copilot session cannot silently exceed the batch or file limits;
- every accepted format has an explicit output contract;
- exact source bytes and generated Markdown are independently traceable;
- prior ingestion and source revisions are recognized before promotion;
- near-duplicates require an explainable human decision;
- binary staging cleanup cannot destroy a failed or uncommitted conversion;
- no preprocessing output bypasses domain review or the governed compiler;
- provider drift remains visible even when reviewers override it;
- the reproducible soak passes its scale and recovery gates; and
- the live Wiki evaluation passes its provenance, coverage, diagram, summary, and
  uncertainty gates.
