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
- idempotent stale-domain ADO work-item synchronization; and
- PR, publish, and scheduled-freshness pipeline stages.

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
