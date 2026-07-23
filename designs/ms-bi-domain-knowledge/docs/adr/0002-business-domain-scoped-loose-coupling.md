# 0002 — Business-domain-scoped bundle, loosely coupled to technical artifacts

**Status:** accepted (supersedes the Fabric-change PR gate explored under ADR 0001)

The OKF bundle captures **business-domain knowledge** — business concepts, flows,
decisions, runbooks, and gotchas — organized by **Business Domain**, each with an
**Owner**. It is deliberately **not** coupled to Fabric/technical artifacts:

- Concept pages MAY carry an optional OKF `resource:` link to a Fabric artifact
  for context, but this is *informational only* — there is no enforced binding.
- The bundle is **read-only** toward Fabric: it references artifacts by URI and
  never modifies them.
- Maintenance is **event-driven ingest** (dominant path) with **periodic Owner
  review** as the backstop. The Fabric-change PR gate explored earlier is
  **dropped**, because binding business knowledge to per-artifact commits
  conflicts with the separate-repo topology and with Fabric Git auto-sync.

## Why

Business domain knowledge ("why the business operates this way") changes with
*business* events — decisions, process changes, reorgs — not with technical
commits. Coupling it to Fabric artifact changes created a cross-repo enforcement
subsystem (custom status checks + two-PR atomicity) for a trigger that doesn't
even fire at the right times. Decoupling dissolves that whole problem and
realigns the design with the original intent (business concepts/flows/tribal
knowledge, not semantic-model documentation).

## Consequences

- The freshness trigger is **business events**, surfaced by humans — not
  detectable automatically. Residual decay risk is real and is mitigated *only*
  by Owner review cadence; that cadence must be tight enough to bound backlog.
- `resource:` links are best-effort context; consumers MUST tolerate them being
  absent, stale, or pointing at renamed artifacts.
- Reference/dimension data (lookup tables, code→label maps, valid-value lists)
  lives in Fabric and is **cited, not copied**; duplicating rows into markdown
  would create a second, staler source of truth. When a *membership rule* is the
  knowledge ("which products are in scope"), the page states the rule and points
  at the authoritative list.
- No cross-repo status check, no branch-policy engineering — the knowledge repo
  stands alone and simple.
