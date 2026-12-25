# Tasks — add-plain-reference-check

## 1. Kernel

- [x] Add the `reference` claim kind and `ParseOptions.references` to `parseClaims.ts`.
- [x] Extract references from prose lines only, never from a marker line.
- [x] Add `checkReference` to `checkClaims.ts`, reusing `missing-file`, `unpinned` and `unsafe-path`.
- [x] Handle the new kind in `audit.ts` and `checkReport.ts`.

## 2. Report

- [x] Count anchors as parsed results minus references, for the unanchored list and `checked`.
- [x] Add `references` to `CheckRun` and `summary.references` to the JSON report.
- [x] Show the count in the human summary and on the card.

## 3. CLI and config

- [x] Add `--references` to `check`, with its owner entry and help text.
- [x] Add the `references` config key to the closed key set.

## 4. Tests

- [x] Parser: extraction, and every near-miss that must not extract.
- [x] Checker: ok, missing file, past the end, reversed range, line 0, unsafe path.
- [x] Report: unanchored list, marker floor, failure count, card, JSON.
- [x] CLI: off by default, the flag, the config key, `--require-markers`, `--format json`.

## 5. Docs

- [x] `spec/evidence-anchors.md`, the README flag table, and the changelog.
