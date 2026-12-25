# check-cli spec delta

## ADDED Requirements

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
