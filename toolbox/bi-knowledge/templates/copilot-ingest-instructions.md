# Copilot conversion instructions

These instructions accompany every conversion request written by
`writeConversionRequest` (see `src/ingest/conversion.ts`). Copilot performs the
actual conversion outside this runtime; this repository only validates,
snapshots, and finalizes the result. Follow every instruction below for each
request.

1. Process one prepared request at a time. Read the request JSON under
   `ingest/batches/<ingest-id>/requests/<source-version-id>.json` before
   starting, and do not begin the next request until the current one has been
   finalized (or explicitly stopped per instruction 9).
2. Use MarkItDown-compatible tools for document structure when available (for
   example, native heading, table, and page/slide/sheet structure
   extraction). Do not invoke any separate OCR, vision, embedding, or
   document-intelligence service -- only the selected Copilot product and the
   tools already available to it for this conversion.
3. Inspect images and slides with multimodal capabilities built into the
   selected Copilot product itself.
4. Preserve the full extracted content of the source rather than a summary
   alone. Markdown output must reflect everything the source communicates,
   not a condensed restatement.
5. Separate visible text, structured relationships (nodes, connections, and
   groups), narrative description, and explicit uncertainty into distinct
   Markdown sections. This applies in particular to images, screenshots, and
   slides.
6. Avoid unsupported claims. Never invent content for text that is
   unreadable, unclear, ambiguous, or missing from the source -- record it as
   an explicit uncertainty instead of guessing.
7. Write the requested Markdown and JSON paths exactly as given in the
   request's `output.markdown_path` and `output.submission_path` fields. Do
   not choose alternate locations.
8. Run `ingest-finalize` after each source, passing the written Markdown and
   `ConversionSubmission` JSON so the runtime can validate coverage, run the
   safety scan, and durably record the result before any staged binary is
   removed.
9. Stop and retain the input if validation fails. Do not retry by inventing
   or guessing content to satisfy validation; leave the staged source
   untouched and report the failure so a human can review it.
10. Never edit anything under `domains/` during conversion. Conversion output
    only ever lands under `ingest/snapshots/<source-id>/`; promotion into
    `domains/` is a separate, later step outside this task.
