# 0010 — Enforced domain review and automated freshness queue

**Status:** accepted; supersedes ADR 0005 for target-state governance

A page is trusted on `main` only when ADO policy enforces validation and approval
by an authorized reviewer for the affected domain.

Every domain defines a review interval. A scheduled job reports overdue pages,
opens or updates one review work item per overdue domain, and marks stale content
in the Wiki and retrieval catalog.

## Why

The original design relies on Owners to inspect dates manually. That approach
cannot surface neglected pages reliably across thousands of documents. Likewise,
“on main” proves little without branch and reviewer policy.

Automation should enforce mechanics, not business truth. A pipeline can verify
that review happened and that content is overdue; only a domain reviewer can
attest that the content remains correct.

## Consequences

- Direct pushes to `main` are blocked.
- The author cannot satisfy the domain reviewer requirement.
- Each domain has one accountable Owner and a reviewer group with at least two
  members.
- Stale content remains retrievable with a warning.
- Policy bypasses follow an auditable exception process.

