# MS BI Domain Knowledge Solution

A solution for a Microsoft Business Intelligence team to capture, maintain, and
retrieve the tribal/process knowledge that explains *why* their BI models and
reports are built the way they are. Built on the Open Knowledge Format (OKF) as
the artifact shape, Karpathy's compounding-wiki loop as the maintenance
philosophy, and GitHub Copilot + Azure DevOps as the tooling.

This file is the glossary (ubiquitous language) for the *solution design itself*.
It is intentionally free of implementation detail.

## Language

**Business Domain Knowledge** (anchor):
The tribal, process, and business-concept knowledge that explains *why* BI models
and reports are built the way they are — key business flows, decisions, runbooks,
and gotchas that normally live only in team members' heads. It is *not*
mechanically extractable from any system's metadata.
_Avoid_: "documentation" (too broad), "metadata" (implies system-extractable),
"data dictionary" (implies column-level catalog, which this is not).

**Raw Source**:
An immutable, human-authored artifact that Business Domain Knowledge is derived
from — a Teams thread, meeting transcript, ADO wiki page, PR discussion, or a
recorded answer to an elicitation question. The Raw Source itself **stays where
it lives** (Teams, ADO); the bundle stores only a **citation** to it — a
permalink plus a short human-picked excerpt — never the full document. Copilot
reads Raw Sources but never edits them; a citation is what an assertion is traced
back to.
_Avoid_: "input", "raw data" (collides with the BI team's actual datasets),
"attachment" (nothing is copied in wholesale).

**Elicitation**:
The fallback capture mode: when written sources don't cover a topic, the system
generates targeted questions ("why are test accounts excluded from Active
Users?") and a human's recorded answer becomes a new Raw Source. Contrast with
*mining*, which harvests knowledge that already exists in writing.
_Avoid_: "interview" (implies synchronous/scheduled; elicitation may be async).

**Business Domain**:
A coherent area of the business the BI team supports (e.g. "Subscriptions",
"Ad Revenue", "Customer Support"). The top-level unit the bundle is organized
by; each Business Domain has exactly one Owner. Business Domains are how
ownership and periodic review are scoped.
_Avoid_: "subject area", "topic", "workspace" (Fabric-loaded).

**Owner**:
The single person accountable for a Business Domain's Concept pages —
responsible for periodic review and for *verifying* that ingested knowledge is
correct. The Owner reviews and approves; Copilot does the editing.
_Avoid_: "maintainer" (implies who types the edits — that's Copilot), "steward".

**Verification**:
In this bundle a page is trusted because an **Owner approved the PR that merged
it** — not because it matches any system of record (tribal knowledge has no such
record). Verification is therefore an Owner's *dated attestation*, and it decays:
a page true when merged can silently go stale, so **freshness is tracked
separately** from trust and is the thing periodic review renews.
_Avoid_: "validation", "correctness", "ground truth" (there is none — only an
Owner vouching as of a date).

**Operating Manual**:
The instructions file that turns Copilot into a *disciplined* maintainer — it
encodes the five types and their tests, the Ingest procedure (read `index.md`
first, trace to a Raw Source, dedup against existing pages, stamp freshness), the
guardrails (never edit Raw Sources, read-only toward Fabric, one concept per
file), and the frontmatter contract. It is Karpathy's "schema" layer for this
bundle.
_Avoid_: "schema" (collides hard with BI/DB schema — star schema, table schema),
"prompt", "config".

**Ingest**:
The dominant maintenance action: a human feeds a Raw Source (a decision, a
process change, a retro) to Copilot after a business event, and Copilot
creates/updates the affected Concept pages in a reviewed PR. Contrast with the
Owner's periodic *review*, which is the backstop against decay, not the main
growth path.
_Avoid_: "import", "sync" (imply mechanical/automated; ingest is human-initiated
and interpretive).

**Gap Signal**:
A query whose answer is missing, thin, or had to be supplied verbally at ask
time — evidence that Business Domain Knowledge exists but isn't captured yet.
Gap Signals are the primary trigger for Ingest, so *consumption feeds
maintenance*: asking the knowledge base a question it can't answer is how the
next page gets written.
_Avoid_: "miss", "failure" (the query isn't wrong — the bundle is incomplete),
"search result".

**BI-Relevance Test**:
The capture gate applied before any Ingest: *would a BI developer need this to
define, build, or correctly interpret a metric, model, or dashboard?* Knowledge
that passes is captured; pure business-operations content (email templates,
mailbox facts, approval routing that never touches a number) is skipped even when
true and well-documented. The test is what keeps the bundle scoped to *BI* domain
knowledge rather than becoming a general operations wiki. Reference/dimension data
is a special case — it is **cited** from Fabric, not copied.
_Avoid_: "filter" (implies mechanical), "quality bar" (this is about relevance,
not correctness).

## Concept types

The five OKF `type` values the bundle uses. Each answers a distinct question;
that question is the test for which type a page is.

**Business Concept** — answers *"what is X?"*:
A defined business idea or entity and what it precisely means (e.g. what counts
as an "Active Subscriber"). *Distinct from Decision (the **why**) and Gotcha (how
it's **distorted** in practice).*
_Avoid_: "entity", "dimension" (Fabric-loaded), "definition".

**Business Flow** — answers *"how does X happen?"*:
An end-to-end business process as a sequence of steps and states (e.g. how a
subscription renewal proceeds). *Descriptive, third-person — distinct from Runbook,
which is prescriptive and tells **you** what to do.*
_Avoid_: "pipeline" (Fabric/ETL-loaded), "workflow", "process" (too generic).

**Decision** — answers *"why did we decide X?"*:
A record of a business-domain choice, the alternatives considered, why one was
picked, and who owns it (e.g. why trials are excluded from Active Subscriber). An
ADR for the business domain — the highest-value capture of tribal "why", and the
record that stops settled definitions from being re-litigated. *Distinct from
Business Concept: a concept says what the number **is**; a decision says **why**,
and what was ruled out.*
_Avoid_: "rationale", "note", "RFC".

**Runbook** — answers *"how do I handle X?"*:
A prescriptive, trigger-driven procedure for a recurring operational situation —
"when X, do 1-2-3", with hold/abort conditions (e.g. the month-end revenue refresh
sequence). Business-facing operations, *not* pure infra ("restart the gateway").
*Second-person and imperative — distinct from Business Flow, which merely describes.*
_Avoid_: "SOP", "guide", "playbook" (unless the team already says playbook).

**Gotcha** — answers *"what would surprise me about X?"*:
A trap, caveat, or by-design behaviour that silently distorts data, metrics, or
interpretation, plus the workaround (e.g. test tenants inflate MAU). Also covers
known limitations ("by design it does **not** do Y") when they change how the data
is read.
_Avoid_: "note", "warning", "caveat" (as a page kind).
