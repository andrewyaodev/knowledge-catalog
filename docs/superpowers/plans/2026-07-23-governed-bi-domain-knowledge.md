# Governed BI Domain Knowledge Implementation Plan

> **Execution mode:** autonomous, test-driven, on branch
> `andrewyaodev-governed-bi-kb-architecture`.

**Goal:** Deliver a working reference implementation of the governed knowledge
build and domain-aware MCP router defined in
`../specs/2026-07-23-governed-bi-domain-knowledge-design.md`.

**Architecture:** Add a standalone TypeScript package under
`toolbox/bi-knowledge`. The package reads the authoritative Markdown bundle from
a local clone or allowlisted Azure DevOps path, normalizes and validates it,
generates deterministic Wiki/catalog/freshness artifacts, and serves the catalog
through bounded read-only MCP tools. It writes only append-only Gap Signals.

**Technology:** Node.js 22, TypeScript, Bun test runner, Zod, YAML, Model
Context Protocol SDK, Azure CLI authentication, Azure Pipelines.

---

## Task 1: Package and source contracts

**Files**

- Create: `toolbox/bi-knowledge/package.json`
- Create: `toolbox/bi-knowledge/tsconfig.json`
- Create: `toolbox/bi-knowledge/src/contracts.ts`
- Create: `toolbox/bi-knowledge/src/frontmatter.ts`
- Create: `toolbox/bi-knowledge/src/safety.ts`
- Create: `toolbox/bi-knowledge/tests/contracts.test.ts`
- Create: `toolbox/bi-knowledge/tests/fixtures/valid/domains/customer-support/**`
- Create: `toolbox/bi-knowledge/tests/fixtures/invalid/**`

**Steps**

1. Write failing tests for domain manifests, page frontmatter, required sections,
   allowed section/type combinations, stable IDs, dates, relationships, source
   references, lifecycle aliases/supersession, unsafe content, and Markdown
   frontmatter extraction.
2. Define a configurable safety contract with built-in checks for private keys,
   bearer tokens, Azure DevOps PATs, client secrets, and passwords. Seed one invalid
   fixture per category.
3. Implement Zod schemas and strongly typed normalized contracts.
4. Implement frontmatter parsing without silently accepting malformed YAML.
4. Run `npm test -- --test-name-pattern="contract|frontmatter"`.
5. Commit: `feat(bi-knowledge): define source contracts`.

## Task 2: Provenance-aware source adapters

**Files**

- Create: `toolbox/bi-knowledge/src/source.ts`
- Create: `toolbox/bi-knowledge/src/ado-source.ts`
- Create: `toolbox/bi-knowledge/tests/source.test.ts`

**Steps**

1. Write failing tests for path normalization, traversal rejection, allowlist
   enforcement, SHA-256 provenance, successful-read-only TTL caching, and
   fail-closed ADO error classification.
2. Implement `KnowledgeSource`, `LocalKnowledgeSource`, and
   `CachingKnowledgeSource`.
3. Implement `AzureDevOpsKnowledgeSource` using the Azure DevOps Items API and an
   Azure CLI token for resource `499b84ac-1321-427f-aa17-267ca6975798`.
4. Inject the HTTP transport so unit tests use deterministic stubs and never
   require credentials. Keep any live-ADO test behind an explicit environment
   variable.
5. Include source kind, repository, path, ref, and content hash on every read.
6. Run `npm test -- --test-name-pattern="source|cache|allowlist"`.
7. Commit: `feat(bi-knowledge): add governed source adapters`.

## Task 3: Governed validator and normalized catalog

**Files**

- Create: `toolbox/bi-knowledge/src/loader.ts`
- Create: `toolbox/bi-knowledge/src/validator.ts`
- Create: `toolbox/bi-knowledge/src/catalog.ts`
- Create: `toolbox/bi-knowledge/tests/build.test.ts`

**Steps**

1. Write failing tests for missing directories, duplicate IDs, unresolved
   relations, section/type violations, missing references, malformed internal
   Markdown links, generated-file contamination, deterministic heading chunks,
   former path aliases, supersession, and bounded warnings.
2. Load all manifests and Markdown pages through `KnowledgeSource`.
3. Validate the complete bundle after parsing so cross-page constraints are
   checked once.
4. Build a deterministic normalized catalog with stable chunk IDs and freshness
   state.
5. Return all validation issues; never drop a bad record or return a
   success-shaped fallback.
6. Treat missing review metadata as an error and overdue review state as a warning;
   stale pages remain in the catalog.
7. Run `npm test -- --test-name-pattern="validator|catalog|freshness"`.
8. Commit: `feat(bi-knowledge): build validated catalog`.

## Task 4: Generated Wiki and freshness projections

**Files**

- Create: `toolbox/bi-knowledge/src/projections.ts`
- Create: `toolbox/bi-knowledge/tests/projections.test.ts`

**Steps**

1. Write failing tests for frontmatter removal, generated `.order`, breadcrumbs,
   readable ownership/freshness banners, hidden source-reference pages,
   deterministic JSON, stale-domain grouping, and post-write verification.
2. Render `catalog.json`, `validation-report.json`,
   `freshness-report.json`, and the clean Wiki tree.
3. Generate into a replaceable output directory; never write generated assets
   into the source tree.
4. Re-read generated outputs and fail if their structure or expected files do not
   verify.
5. Run `npm test -- --test-name-pattern="projection|wiki|verification"`.
6. Commit: `feat(bi-knowledge): generate governed projections`.

## Task 5: Domain-aware router and gap store

**Files**

- Create: `toolbox/bi-knowledge/src/router.ts`
- Create: `toolbox/bi-knowledge/src/gap-store.ts`
- Create: `toolbox/bi-knowledge/tests/router.test.ts`

**Steps**

1. Write failing tests for domain resolution, ambiguous domain refusal,
   code-enforced domain selection, section-scoped lexical search, five-hit
   defaults, heading-level concept loads, related traversal, 12,000-token budget,
   stale warnings, and append-only Gap Signals.
2. Implement `listDomains`, `resolveDomain`, `getDomainOverview`,
   `searchDomain`, `getConcept`, `getRelated`, and `reportGap`.
3. Keep source-reference bodies excluded unless explicitly requested.
4. Return structured gaps when content is absent; never invent an answer.
5. Run `npm test -- --test-name-pattern="router|search|gap"`.
6. Commit: `feat(bi-knowledge): add bounded domain router`.

## Task 6: MCP, CLI, and contract parity

**Files**

- Create: `toolbox/bi-knowledge/config/tool-contract.yaml`
- Create: `toolbox/bi-knowledge/src/mcp.ts`
- Create: `toolbox/bi-knowledge/src/cli.ts`
- Create: `toolbox/bi-knowledge/src/index.ts`
- Create: `toolbox/bi-knowledge/src/ado-work-items.ts`
- Create: `toolbox/bi-knowledge/tests/contract-parity.test.ts`
- Create: `toolbox/bi-knowledge/tests/freshness-queue.test.ts`

**Steps**

1. Write a failing test that compares declared tool names with exported MCP tool
   definitions.
2. Register the six public router tools through small per-tool handlers.
   `resolveDomain` remains internal and cannot be called to bypass the gate.
3. Add `validate`, `build`, `mcp`, and `freshness-queue` commands with local and
   ADO source options.
4. Implement an injectable Azure DevOps Work Items client that creates or updates
   one review item per overdue domain from `freshness-report.json`.
5. Test Work Items request shapes with an HTTP stub; do not require tenant
   credentials in unit tests.
6. Keep MCP responses bounded and include catalog build provenance.
7. Run `npm run compile && npm test`.
8. Commit: `feat(bi-knowledge): expose CLI and MCP tools`.

## Task 7: Pipeline, operating guide, and acceptance verification

**Files**

- Create: `toolbox/bi-knowledge/azure-pipelines.yml`
- Create: `toolbox/bi-knowledge/templates/pull_request_template.md`
- Create: `toolbox/bi-knowledge/README.md`
- Modify: `toolbox/README.md`
- Create: `designs/ms-bi-domain-knowledge/IMPLEMENTATION.md`

**Steps**

1. Add PR validation, projection artifact publishing, and scheduled
   `freshness-queue` stages using the same CLI.
2. Document how to point the package at the existing Business Domain Knowledge
   repository and how to treat the MSS COE Wiki as migration input.
3. Document required ADO branch policies: block direct pushes, require the
   validation pipeline, require an authorized non-author domain reviewer, and
   audit bypasses.
4. Add a reusable pull-request template with the five required reviewer checks.
5. Document the migration map from Overview / Flow / Supplemental to the standard
   sections.
6. Run `npm ci`, `npm run compile`, `npm test`, and an end-to-end build against
   the valid fixture.
7. Confirm generated artifacts contain no source frontmatter and catalog/MCP
   contract names remain aligned.
8. Run repository Markdown-link validation and `git diff --check`.
9. Commit: `docs(bi-knowledge): add pipeline and operating guide`.

## Acceptance boundary

This branch implements the portable build/runtime and pipeline contract. Enabling
ADO branch policy, reviewer groups, service connections, publish branches, and
scheduled work-item creation requires tenant identifiers and administrator
permissions, so those values remain deployment inputs even though the
`freshness-queue` client and pipeline stage are implemented. The implementation
must not hardcode user identities, tokens, repository GUIDs, or tenant secrets.
