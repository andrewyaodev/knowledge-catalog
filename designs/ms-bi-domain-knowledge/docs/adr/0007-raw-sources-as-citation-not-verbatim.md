# 0007 — Raw Sources stored as citation (link + excerpt), not verbatim

**Status:** accepted

A Raw Source is **not copied into the repo**. Instead a page cites it with:

- a **permalink** to where it lives (Teams message link, ADO wiki URL, PR URL),
  and
- a **short, human-picked excerpt** (a few sentences) that carries the relevant
  context.

Full Teams threads / transcripts are **never** committed. Citations live inline
on the page and/or under OKF's `references/`.

## Why

The team is Microsoft-internal and Raw Sources routinely contain PII and
confidential discussion. Committing them verbatim would push that content into
git history **permanently and irrevocably**, a compliance liability out of
proportion to the benefit. A permalink plus a curated excerpt keeps enough to
trace and understand an assertion without hoarding sensitive raw text, and keeps
the repo small.

## Consequences

- **Link rot is accepted.** Teams permalinks and ADO URLs can break or become
  inaccessible over time; when that happens the excerpt is the fallback — it must
  be substantive enough to stand alone, so excerpt-picking is a real authoring
  responsibility, not a copy-paste of the first line.
- Traceability for **Verification** (ADR 0005) is therefore "link + excerpt," not
  "the whole thread" — an Owner vouches based on the cited excerpt and their own
  knowledge, accepting they can't always re-open the original.
- Excerpting is a **manual redaction point**: whoever ingests chooses what few
  sentences to quote, and must avoid pulling PII into the excerpt itself.
- Elicitation answers (which have no external permalink) are the exception: the
  recorded answer is quoted directly on the page as its own excerpt, with
  attribution to the person and date.
