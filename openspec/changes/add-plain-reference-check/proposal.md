# Proposal — add-plain-reference-check

> **Depends on:** None

## Problem

`check` verifies a claim only when it is written as an Evidence Anchor. A line
without the exact `**Evidence:**` prefix is skipped by the parser before any
shape is tried:

**Evidence:** `packages/claims/src/parseClaims.ts:410@698f0a6` — `    if (!EVIDENCE_PREFIX.test(raw)) continue;`

That is the right rule for an anchor, and it leaves the commonest citation an
agent writes unchecked. Agents put `path:line` references in plans, PR
descriptions and design notes without being asked, and they write them in
repositories that have never heard of this convention. Those references are
the cheapest fabrication to catch — a file that does not exist, or a line past
the end of one — and today a document made of nothing else reports as
unanchored and is not examined at all.

The cost shows up as an adoption problem rather than a correctness one. The
value of `check` is gated on a contributor's agent adopting a marker grammar
first, so a repository gets nothing from the tool on the first pull request
from someone who has not.

## Proposal

Add an opt-in lane, `check --references` (and a `references` config key), that
also extracts plain `dir/file.ext:LINE` code spans from prose and checks each
for a file that exists and a line that is in range.

- Off by default. Nothing changes for a run that does not ask.
- No new verdict. `MISSING-FILE`, `UNPINNED` and `UNSAFE-PATH` already name the
  three ways such a reference can be wrong.
- A reference is never a grounding marker. It is counted apart from anchors and
  cannot satisfy `--require-markers`.

## Out of scope

- Passing `--references` from the Action. It runs a pinned published kernel,
  and a flag that kernel does not know is an error. The config key is the route
  once the pinned version has it; that is a release decision, not this change.
- Bare filenames (`app.ts:12`), which cannot be told from a host and port.
- `path:line@rev` references. A stamp belongs on an anchor, which can say what
  it quoted.
- Turning the lane on by default for the PR-description check. That is where it
  would help most, and it is a behaviour change that deserves its own decision
  after the lane has been run on real pull requests.
