# 0006 — Copilot Operating Manual: canonical `copilot-instructions.md` + `AGENTS.md` pointer

**Status:** accepted

The "schema" layer of Karpathy's model is realized as a Copilot **Operating
Manual** shipped as **two files**:

- **`.github/copilot-instructions.md`** — the **canonical** manual, auto-loaded
  by VS Code Copilot Chat.
- **`AGENTS.md`** at repo root — a **thin pointer** for Copilot CLI users that
  references the canonical file and holds no rules of its own.

The manual encodes: the five `type` values and their "answers" tests; the Ingest
procedure (read `index.md` first → trace to a Raw Source → dedup against existing
pages → write/update the page → stamp `last_reviewed`); the Gap-Signal file-back
rule; guardrails (never edit Raw Sources; read-only toward Fabric; one concept
per file; tolerate unknown types and broken links per OKF); domain-first layout;
and the frontmatter contract.

## Why

Karpathy's compounding wiki depends on the LLM following a fixed set of
bookkeeping rules; without a loaded instruction file, Copilot free-styles and the
bundle loses its shape. Two clients (VS Code Chat and CLI) read two different
filenames, and the team has both kinds of user (ADR 0001), so both files must
exist — but duplicating the rules across them guarantees drift. Making one
canonical and the other a pointer keeps a single normative copy.

## Consequences

- **One source of truth for the rules.** `AGENTS.md` must never accumulate its
  own rules; if it does, the two files disagree and Copilot behaves differently
  by client. Reviews should reject rule content in `AGENTS.md`.
- The Operating Manual is itself business-domain knowledge about *how the bundle
  works* and must be maintained like any other page — when a procedure changes
  (e.g. a sixth type is added, per ADR 0003's reclassification note), the manual
  is updated in the same PR.
- Consumers/producers on clients that load **neither** file (e.g. web Copilot)
  get no guardrails; the manual assumes VS Code Chat or CLI, matching ADR 0001.
