# 0008 — Standard domain template with section-to-type mapping

**Status:** accepted; supersedes ADR 0003 for target-state layout and taxonomy

Every Business Domain uses the same six-part navigation contract: Overview, Key
Concepts, Business Processes, Business Rules / Caveats, Key Business Events, and
References.

Sections determine where content belongs. Page types preserve semantic precision
within a section:

- Concepts: `business-concept`
- Processes: `business-process`, `runbook`
- Rules / Caveats: `business-rule`, `decision`, `gotcha`
- Events: `business-event`
- References: `source-reference`

The domain remains the first directory axis. Standard section subdirectories form
the second axis.

## Why

The original flat, five-type layout optimized a small bundle. The design review
and LB standardization meeting identified a larger need: every domain must expose
the same investigation path so agents can place and retrieve content without
learning a custom structure.

A section and a type solve different problems. Sections provide predictable
navigation; types state what a page means. Combining them into one taxonomy either
creates too many top-level sections or erases useful distinctions such as
decision versus rule.

## Consequences

- Each domain includes all standard sections, even when some are empty.
- `domain.yaml` defines ownership, routing synonyms, summary, and review interval.
- `index.md` provides the Overview and guided investigation paths.
- The build enforces type-to-section placement.
- A flat domain folder remains valid only for the superseded MVP design.

