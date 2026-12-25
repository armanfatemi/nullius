# check-cli Specification

## Purpose
TBD - created by archiving change add-authoring-ergonomics. Update Purpose after archive.
## Requirements
### Requirement: Stamp anchors verified at HEAD

`check --stamp` SHALL rewrite an unstamped presence anchor to carry the
current short HEAD (`path:line@rev`) only when the anchor verifies at the
cited line in the working tree (`ok` or `weak-anchor`, or was repointed by
`--fix` in the same run) **and** the cited file, read at HEAD, holds the
quote at the cited line. An anchor that fails in the working tree SHALL NOT
be stamped whatever HEAD holds. HEAD SHALL be resolved once per run. An anchor whose cited file cannot be read at
HEAD, or whose quote is not at the cited line at HEAD, SHALL NOT be stamped
and SHALL be reported as skipped with the reason. When HEAD cannot be
resolved, `check --stamp` SHALL exit 2 without writing any document.

#### Scenario: only claims verified at HEAD are settled

- **WHEN** a document holds (a) an unstamped anchor whose quote is at the
  cited line both in the working tree and at HEAD, (b) an unstamped anchor
  whose quote an uncommitted edit added, so it is at the cited line locally
  but not at HEAD, and (c) an unstamped anchor whose quote an uncommitted
  edit removed, so it is `FABRICATED` locally but present at HEAD, and
  `check --stamp` runs
- **THEN** (a) gains `@<head>`, (b) is byte-identical and reported
  `not-at-rev`, and (c) is byte-identical and still `FABRICATED`

#### Scenario: no commit to claim

- **WHEN** `check --stamp` runs where HEAD cannot be resolved
- **THEN** it exits 2 and no document is written

### Requirement: Fix stale coordinates

`check --fix` SHALL rewrite the cited line number for `DRIFT` and
`WRONG-LINE` results whose anchor carries no `@rev` — the verdicts whose
quote still uniquely identifies real code. It SHALL NOT alter quoted text or
any byte outside the line-number span, SHALL NOT touch any anchor that
carries a `@rev` stamp whatever its verdict, and SHALL NOT touch
`FABRICATED`, `UNPINNED`, or any failing verdict. A marker whose line no
longer parses to the citation the result was computed from SHALL be skipped
and reported.

#### Scenario: drift repaired, fabrication untouched

- **WHEN** a document holds a `DRIFT` result (text moved from line 3 to
  line 1) and `check --fix` runs
- **THEN** the citation now reads `:1`, re-checking yields `OK`, and no other
  byte of the document changed

#### Scenario: a stamped anchor is never repointed

- **WHEN** a document holds a stamped anchor whose commit cannot be read, so
  the checker reports `DRIFT` for it on the fail-open path, and `check --fix`
  runs
- **THEN** that anchor is byte-identical

### Requirement: Machine-readable output

`check --format json` SHALL emit a stable JSON report: one entry per claim
(verdict, document location, citation, detail, `failing` computed by the
same predicate that decides the exit code) plus summary counts including
anchor density and zero-anchor documents by name. The report SHALL carry an
integer `version` field, bumped when a field is renamed or removed or when the
verdict vocabulary grows. Under `--format json` stdout SHALL be exactly one
JSON document on every run, including a run that matched no files; messages
that changed the exit code or the matched set SHALL appear in a `diagnostics`
array, and a non-zero exit SHALL imply `failures > 0`, `markerFloorFailed`, or
a non-empty `diagnostics`. The default human output SHALL be unchanged.

#### Scenario: scripting the checker

- **WHEN** `check --format json` runs over passing and failing documents
- **THEN** stdout parses as JSON, the exit code matches the human-mode exit
  code, and each failing claim appears with its verdict string

#### Scenario: nothing matched is still a document

- **WHEN** `check "no/such/**/*.md" --format json --require-markers` runs
- **THEN** it exits 1, stdout parses as JSON with an empty `documents` array,
  `summary.markerFloorFailed` is true, and `diagnostics[0]` begins with
  `no files matched`

### Requirement: The funnel names the next command

The final line of `check` output SHALL name the concrete retrofit command
for the largest matched document, in copy-pasteable form — replacing, not
following, the `All 0 grounding marker(s) verified.` line — whenever `check`
matches documents but finds zero grounding markers.

#### Scenario: anchorless repo gets a next step

- **WHEN** `check "docs/**/*.md"` matches five documents with no markers
- **THEN** the output ends with a `nullius audit <doc> --propose` invocation
  naming one of them

### Requirement: An unresolvable commit SHALL soften a failing verdict only on a clone that cannot read history

The checker SHALL treat a rev-stamped anchor whose commit does not resolve as
`unverifiable-rev` only when the repository is a shallow clone, or when the
shallowness of the repository cannot be determined. On a repository with full
history, the checker SHALL report the working-tree verdict unchanged,
including its failing verdicts.

The rev in a citation is supplied by the author of the document under test, so
it SHALL NOT by itself determine whether a failure is softened.

#### Scenario: A fabricated claim cannot be rescued by an invented commit

- **WHEN** a document cites text that does not appear in the file, stamped with a commit not present in a full-history clone
- **THEN** the verdict is `fabricated` and the run fails

#### Scenario: A shallow clone still refuses to accuse

- **WHEN** the same anchor is checked in a shallow clone
- **THEN** the verdict is `unverifiable-rev`, the run passes, and the detail names `fetch-depth: 0` as the remedy

#### Scenario: An honest anchor is unaffected either way

- **WHEN** a stamped anchor's quote is present in the working tree and its commit does not resolve
- **THEN** the verdict is the ordinary working-tree verdict, exactly as today

#### Scenario: No git access falls open

- **WHEN** the checker was built or invoked without a rev reader, or git cannot be run
- **THEN** shallowness cannot be determined, and a failing verdict is softened to `unverifiable-rev`

### Requirement: The run SHALL report how many stamps it could not honour

The checker SHALL count every rev-stamped anchor whose commit could not be
read, and SHALL surface that total on the plain, card and JSON reports. The
count SHALL include anchors whose working-tree fallback passed, because those
are the ones whose hard gate went unrun without any other trace. The count
SHALL be advisory and SHALL NOT change the exit code.

When the total is non-zero, the run SHALL NOT state that all grounding markers
were verified, and SHALL name the remedy that fits the clone it inspected:
`fetch-depth: 0` where the repository is shallow, re-pinning where it is not.

#### Scenario: An unreadable stamp whose quote still matches is counted

- **WHEN** a document's stamped anchor names a commit absent from a full-history clone and the quote is present in the working tree at the cited line
- **THEN** the verdict stays `ok`, the run still exits 0, and the report states that one stamp could not be honoured

#### Scenario: The closing line stops claiming full verification

- **WHEN** any stamp in a run could not be honoured
- **THEN** the plain report's closing line does not assert that all grounding markers were verified

#### Scenario: A shallow CI run says so

- **WHEN** a run checks stamped anchors in a shallow clone
- **THEN** the report states how many stamps went unhonoured and names `fetch-depth: 0`

#### Scenario: A full clone names the other remedy

- **WHEN** stamps go unhonoured on a repository with full history
- **THEN** the report names re-pinning rather than checkout depth, because depth is not the cause

#### Scenario: A run with no stamps says nothing new

- **WHEN** no anchor in the run carries a rev stamp
- **THEN** no unhonoured-stamp total is reported, because there is no omission to name

#### Scenario: The count never moves the exit code

- **WHEN** every claim verifies and some stamps could not be honoured
- **THEN** the run exits 0

### Requirement: A stamped anchor's verdict SHALL NOT depend on the length of its hash

The checker SHALL determine whether a stamped commit exists by asking git
directly, and SHALL NOT infer it from the wording of a path error. A commit
that does not exist SHALL be reported as unresolvable whether its hash is 7
characters or 40.

#### Scenario: The same absent commit, written two ways

- **WHEN** a document cites text present in the working tree, stamped with an absent commit written as 7 hex characters, and the same claim stamped with the same absent commit written as 40
- **THEN** both claims receive the same verdict

#### Scenario: A file genuinely absent at a resolvable commit still fails

- **WHEN** a stamped anchor names a commit that exists and cites a path that was not in it
- **THEN** the verdict is `missing-file-at-rev` and the run fails, unchanged

### Requirement: The git lane SHALL resolve paths from the checked root

The checker SHALL address blobs relative to the directory it was pointed at,
so that a citation refused by the working-tree lane for being outside that
directory is refused by the git lane as well.

#### Scenario: An out-of-scope path is refused on both lanes

- **WHEN** the checker runs in a subdirectory of a repository and a stamped anchor cites a file that exists above that subdirectory, using a path containing no `..`
- **THEN** the citation is not verified against that file

#### Scenario: Running at the repository root is unaffected

- **WHEN** the checked root is the repository root
- **THEN** every stamped anchor resolves exactly as before

### Requirement: Plain references are checked on request

`check --references` SHALL also verify plain `dir/file.ext:LINE` code spans in
prose, and SHALL extract none of them when neither the flag nor the
`references` config key is set. A reference to a file that does not exist
SHALL report `missing-file`, a reference to a line or range past the end of
the file SHALL report `unpinned`, and a reference whose path escapes the
repository SHALL report `unsafe-path` without the file being read.

#### Scenario: off by default

- **WHEN** `check` runs without `--references` over a document whose only citation is a plain reference to a missing file
- **THEN** it exits 0 and reports no reference

#### Scenario: a missing file and a line past the end both fail

- **WHEN** `check --references` runs over a document referencing a missing file and a line past the end of an existing one
- **THEN** it exits 1, reporting `MISSING-FILE` for the first and `UNPINNED` for the second

#### Scenario: the config key is the same switch

- **WHEN** `check` runs without the flag in a repository whose config sets `references` to `true`
- **THEN** plain references are checked exactly as under `--references`

#### Scenario: things shaped like a reference that are not one

- **WHEN** a document mentions a host and port, a URL, an absolute path, or a bare filename with a line number
- **THEN** none of them is extracted as a reference

### Requirement: A plain reference is never a grounding marker

A plain reference SHALL NOT count as a grounding marker: a document carrying
references and no anchors SHALL remain on the unanchored list and SHALL fail
`--require-markers`. The report SHALL count references apart from anchors, in
the human summary and as `summary.references` in `--format json`.

#### Scenario: references cannot satisfy the marker floor

- **WHEN** `check --references --require-markers` runs over a document whose only citations are plain references that resolve
- **THEN** it exits 1 and names the document as carrying no grounding markers

#### Scenario: the count is reported separately

- **WHEN** `check --references --format json` runs over a document with three plain references and no anchors
- **THEN** `summary.references` is 3 and `summary.presenceAnchors` is 0

### Requirement: `witness report` renders a run in four provenance tiers

The kernel SHALL provide `witness report <base>..<head> | <sha>` that renders
a markdown or JSON report in the fixed order code-verified, hook-attested,
self-reported, unattributed, with each tier under its own heading and
provenance statement, and SHALL never place values from two tiers in one
table. The report SHALL take its tier counts from the journal report's `provenance`,
SHALL NOT apply a tiering rule of its own, and SHALL render those counts
journal-wide rather than scoped to the range.

#### Scenario: a range with a bundle

- **WHEN** `witness report main..HEAD --bundle nullius.runs/feat.json --format md` runs on a branch whose bundle re-validates
- **THEN** the output carries the four tier headings in order, a flowchart, and no table containing both a CI-computed count and a bundle-derived count

#### Scenario: a single commit

- **WHEN** `witness report <sha>` is given a bare revision
- **THEN** the range is that commit against its parent, and the same tiers render for it

#### Scenario: a journal predating per-record attribution

- **WHEN** a bundled journal is below version `0.6`, so the validator computes no provenance for it
- **THEN** the hook-attested, self-reported and unattributed tiers each render *not recorded*, naming the journal's version and that per-record attribution arrived at `0.6`, and no count is printed for any of them

#### Scenario: out-of-range records are scoped by the report, not the bundle

- **WHEN** an included journal carries records keyed to paths outside the range
- **THEN** those records are present in the bundle, excluded from the report's mutation-derived tables and flowchart, and the number excluded is stated; records of kinds that carry no path are counted in full and the report says so

#### Scenario: range scoping does not reach the tier counts

- **WHEN** a journal at version `0.6` or above carries records both inside and outside the range
- **THEN** the tier counts remain the whole-journal `provenance` figures, unscoped by the range, because scoping them would require the report to re-partition records itself

### Requirement: `witness report` renders and does not gate

The verb SHALL exit 0 whenever it produced a report, SHALL reserve exit 2 for
a usage error or unreadable input, and SHALL NOT exit non-zero because a tier
it rendered contains a failure.

#### Scenario: a failing code-verified tier

- **WHEN** the anchor check over the touched documents reports a failure
- **THEN** the failure is rendered in the code-verified tier and the verb exits 0

#### Scenario: an unreadable bundle

- **WHEN** `--bundle` names a path that is not readable JSON
- **THEN** the verb exits 2 and names the path

### Requirement: Absence is rendered as not recorded, never as zero

Every section of the report SHALL render either its data or an explicit
*not recorded* line naming the reason, and SHALL NOT render a missing source
as a zero count.

#### Scenario: no bundle on the branch

- **WHEN** no envelope exists at the given or default path
- **THEN** the code-verified tier renders, and the hook-attested, self-reported and unattributed tiers each carry one line stating that no bundle was found at that path

#### Scenario: no oracles configured

- **WHEN** the configuration declares no `oracles`
- **THEN** the oracle row reads *not configured* with the key to add, rather than reporting zero changes

### Requirement: Bundled journals are re-validated before any count is rendered from them

The report SHALL run `validateJournal` over each journal reconstructed from
the bundle and SHALL render the hook-attested tier only when every journal
validates, otherwise stating which journal failed and why.

#### Scenario: a tampered bundle

- **WHEN** a bundled journal carries a dispatch with no terminal record
- **THEN** the hook-attested tier is replaced by the validator's finding for that journal, and no dispatch count is printed

### Requirement: Rendered strings are escaped and canary locations are never rendered

The renderer SHALL pass every bundle- or document-derived string through a
markdown-cell escaper and every flowchart label through a mermaid-label
escaper, and SHALL suppress the `source` of any `canary-present` result and
the out-of-scope canary warning.

#### Scenario: adversarial task name

- **WHEN** a dispatch's `task` contains a pipe, a newline, and `]`
- **THEN** the table row and the flowchart node render inert, and the mermaid block still parses

#### Scenario: canary present in a checked document

- **WHEN** the code-verified tier's anchor check reports `canary-present`
- **THEN** the failure is counted and neither the document nor the line is printed

### Requirement: The Action renders a structured grounding card

The Action SHALL render its report as a structured card derived from
`check --format json`, reading the report's `version` field before any other
field and falling back to the unstructured human-format report when that
version is not one it recognizes.

#### Scenario: card rendered from a recognized report

- **WHEN** the Action runs against a checker whose report version it recognizes
- **THEN** the PR comment carries a table of anchors checked and failures by verdict

#### Scenario: unrecognized version falls back rather than guessing

- **WHEN** the report's `version` is not recognized
- **THEN** no card is rendered, the human-format report is posted instead, and the reason is stated

### Requirement: Rendered values from the checked document are escaped

The Action SHALL escape every value it interpolates into a markdown table
cell or a GitHub workflow command, because the checked document is untrusted,
PR-controlled input.

#### Scenario: adversarial anchor text cannot break the table

- **WHEN** a checked document contains an anchor whose text includes a pipe, a newline, or `::`
- **THEN** the rendered card and annotations contain that text inertly, with table and command structure intact

### Requirement: The card does not claim entailment

The card SHALL state that verdicts certify the citation and not the argument
built on it, and SHALL NOT present a passing run as evidence that the
document's reasoning is sound.

#### Scenario: a fully passing run is reported modestly

- **WHEN** every anchor in a pull request verifies
- **THEN** the card reports anchor integrity and names `audit` as the check it has not performed

### Requirement: The card is rendered by the checker, not by the workflow

The checker SHALL render the card, and the Action SHALL post what it rendered,
because the escaping the card performs is security-relevant and a renderer
embedded in workflow YAML has nowhere to put a test for it.

#### Scenario: the card comes from the checker

- **WHEN** the Action posts a grounding card
- **THEN** the card text was produced by `check --format card` and the Action did not compose it

### Requirement: An annotation escapes its property values as well as its message

The Action SHALL escape a workflow command's property values with the
property-value encoding, which also covers `:` and `,`, and SHALL NOT reuse the
message encoding for them, because a document path is PR-controlled and either
character would end the property and begin another.

#### Scenario: a newline in a document path cannot split the annotation

- **WHEN** a failing result's document path contains a newline, a colon or a comma
- **THEN** the emitted annotation is a single line and the path appears percent-encoded inside the property

### Requirement: Annotation severity matches whether the run gates

The Action SHALL emit `::error` when it is configured to fail the job and
`::warning` when it is advisory, so an annotation's severity never disagrees
with whether the run blocks.

#### Scenario: an advisory run annotates as a warning

- **WHEN** the Action runs with strict disabled and a claim is unverified
- **THEN** the annotation is a warning and the job does not fail

### Requirement: The run report renders a reviewer card above the tiered document

`witness report` SHALL render a card of fixed rows above the tiered document,
one row per question a reviewer asks about how the change was produced, with
each row derived from a section of the same report rather than from any
additional input.

#### Scenario: the card leads the markdown document

- **WHEN** a run report is rendered as markdown
- **THEN** the card appears before the first tier heading, and the tiered document follows it unchanged

#### Scenario: a row is backed by a section

- **WHEN** the card is built
- **THEN** every row names the section id it read, and a row whose section is absent is omitted rather than defaulted

### Requirement: Each card row states the tier its answer came from

The card SHALL read every row's provenance tier from the `ReportTier` that
contains the row's backing section, and SHALL NOT derive a tier from record
kinds or from any other second attribution it maintains itself.

#### Scenario: tier is read from the containing tier, never mapped

- **WHEN** a row is built from a section
- **THEN** its tier is the `id` of the `ReportTier` that section was found under, and no mapping from record kind to tier exists anywhere in the card

#### Scenario: a section that moves tier moves its row with it

- **WHEN** a section is relocated to a different tier in a later version
- **THEN** the row's printed tier changes with it, with no card-side edit

#### Scenario: a self-reported row is not presented as verified

- **WHEN** a row's containing tier is self-reported
- **THEN** the row is marked self-reported, and the card states that such a row is the coordinator's own account

### Requirement: A row with no data is distinguishable from a row with a clean result

The card SHALL render three distinct states — clear, attention, and not
recorded — and SHALL NOT render an unrecorded section as a clean result or as
a zero.

#### Scenario: a row's failing figure is a typed field, not a rendered cell

- **WHEN** a row's mark is computed
- **THEN** the figure is read from a numeric field on the section, and no card code parses a rendered table cell

#### Scenario: every row resolves to a section that exists

- **WHEN** the card is built
- **THEN** each row in the row table names a section present in the report, and a row cannot be added without one

#### Scenario: an absent section renders as unanswerable

- **WHEN** a row's backing section has status `not-recorded`
- **THEN** the row renders as not recorded, carrying the section's reason, and carries no count

#### Scenario: the header states how many rows are unanswerable

- **WHEN** any row is not recorded
- **THEN** a line above the table states how many rows are unanswerable and why

### Requirement: A section exposes the figure its card row is about

Every section a card row reads SHALL expose that row's figure as a named
numeric field, and a section whose figure exists today only inside a rendered
table or not at all SHALL gain one, because a mark derived from presentation is
a mark that changes when the presentation does.

#### Scenario: the never-reported count is readable without parsing

- **WHEN** the dispatch-outcomes row is built
- **THEN** it reads a named field carrying the never-reported count, not the section's total and not a table cell

#### Scenario: the review-probe row has a figure to read

- **WHEN** the review-probe row is built
- **THEN** the canary section exposes a numeric field for it, rather than only the note it carries today

### Requirement: The card reports no composite score

The card SHALL NOT render a score, grade, percentage of process followed, or
any single figure aggregating rows, because such a figure is a weighting the
report cannot justify presented in the form of a measurement.

#### Scenario: components are shown rather than combined

- **WHEN** steering is reported
- **THEN** each figure the card reports is printed on its own, and no figure is combined with another into a derived total

### Requirement: Dispatched agents are listed without role inference

The card SHALL list dispatched agents by name and count, and SHALL NOT
classify any agent as a critique, adversarial or review role, because the
renderer holds no vocabulary that would make such a classification checkable.

#### Scenario: agent names are printed verbatim

- **WHEN** a bundle carries dispatch records
- **THEN** the card lists each distinct agent name with its dispatch count and asserts nothing about the role

### Requirement: The card is emitted before any truncation can remove it

The card SHALL be emitted ahead of the tiered document so that the size budget,
which truncates from the end, removes detail before it removes the summary.

#### Scenario: a report over budget keeps its card

- **WHEN** a rendered report exceeds the markdown budget
- **THEN** the card is intact in the truncated output and the truncation notice is present

### Requirement: The JSON document carries the card under its own key

`witness report --format json` SHALL carry the card under a `card` key and
SHALL raise its document version, leaving the tiers as the source of the values
the card restates.

#### Scenario: a consumer can tell the shapes apart

- **WHEN** the JSON form is rendered
- **THEN** the document version is 2 and the tiers are unchanged from version 1

#### Scenario: a card value never disagrees with the section behind it

- **WHEN** the card and the tiers are rendered into one document
- **THEN** every value a row restates equals the value in the section the row names, and a test asserts that equality rather than assuming it

### Requirement: A row references its section by id rather than copying its identity

The card SHALL carry the backing section's `id` on every row so a consumer can
resolve a row to the section it came from, because the card restates values the
tiers already hold and a restatement that cannot be traced is the duplication
this report has already had to remove once.

#### Scenario: a row can be resolved to its source

- **WHEN** a consumer reads a card row
- **THEN** the row names the section id and tier id it was built from

