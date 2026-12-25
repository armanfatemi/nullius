# Design — add-agent-instruction-hosts

## Decision 1 — further spellings in the existing group, not new groups

The two new hosts join the agent-instructions group rather than forming groups
of their own. A group is several spellings of one thing, visited in order, and
a missing group prints a note:

**Evidence:** `packages/kit/src/render.ts:268@e0d957b` — ` * A GROUP is several spellings of one thing; the first present wins. Groups are`

Separate groups would print a not-found note for
every harness a repository does not use, and would annotate every instructions
file in a repository that keeps several.

## Decision 2 — order

`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.github/copilot-instructions.md`. The
first two keep their positions, so no repository that got a pointer before gets
it in a different file now. The new hosts are reached only where both of the
old ones are absent, which is exactly the set of repositories that previously
got a note.
