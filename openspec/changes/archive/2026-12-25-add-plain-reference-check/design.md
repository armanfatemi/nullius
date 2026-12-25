# Design — add-plain-reference-check

## Decision 1 — a new claim kind, and no new verdict

A reference becomes its own claim kind, `reference`, produced only when the
caller passes `references: true` to the parser. It reuses three existing
verdicts instead of adding one.

The reason is the wire contract. The JSON report states that growing the
verdict vocabulary is a breaking change:

**Evidence:** `packages/claims/src/checkReport.ts:288@698f0a6` — `` * - Adding a member to the `Verdict` union is ALSO breaking — for any consumer``

The existing vocabulary already covers the cases. A missing file is the same
fact for a reference as for an anchor. A line past the end of the file is what
`unpinned` already means, read literally:

**Evidence:** `packages/claims/src/checkClaims.ts:44@698f0a6` — `   * neither half of the citation pins anything down, so there is nothing left`

A reference has no quote, so once its line number identifies nothing, neither
half of it does.

## Decision 2 — both failures fail, with no leniency for position

`drift` and `wrong-line` pass because the quote still identifies real code and
a moved line is a fact about the repository. A reference has no quote to fall
back on, so there is no second axis to forgive on. A reference to a line that
does not exist fails.

The cost of that is bounded by the lane being opt-in: a project that turns it
on has chosen to have its prose references kept true.

## Decision 3 — a reference is not a grounding marker

The marker floor decides "unanchored" from the parsed results:

**Evidence:** `packages/claims/src/checkReport.ts:131@698f0a6` — `    if (document.results.length === 0) {`

Left alone, one `path:line` in a document would lift it off the unanchored
list and satisfy `--require-markers` with a claim that quotes nothing. So the
summary counts anchors as the parsed results minus references, uses that count
for the unanchored list and for `checked`, and reports references in a field of
their own. The human output says what a passing reference establishes — that
the line exists — and that nothing more was shown.

## Decision 4 — the extractor is narrow on purpose

Prose is full of `word:number` that is not a citation. The extractor takes
only a whole inline code span whose content is a path with at least one `/`,
ending in a file extension, followed by `:LINE`, `:START-END` or `:LINE:COL`.
It ignores URLs, absolute and home-relative paths, bare filenames, and spans
containing anything else. Fenced and indented code is already skipped by the
parser, and a marker line's own citation is never counted a second time.

A false negative here costs a reference that goes unchecked, which is today's
behaviour. A false positive fails a document for a sentence that claimed
nothing about a file, which is the outcome that gets a checker switched off.

## Decision 5 — `summary.references` is optional on the type

Adding a field does not bump the report version. But the card is rendered from
reports written by other kernel versions, and one written before this field
has no `references`. The field is therefore optional on `ReportSummary`, always
written by this kernel, and read as zero when absent.

## Risks

- **A reference to code the change deletes.** A PR description that cites a
  line it removes will fail under this lane. The remedy is the one the
  convention already has: cite it as a stamped anchor, which is settled against
  the commit rather than the working tree.
