# Proposal — add-agent-instruction-hosts

> **Depends on:** None

## Problem

`init` appends its authoring pointer to an agent-instructions file, and looks
for exactly two spellings of one:

**Evidence:** `packages/kit/src/render.ts:304@e0d957b` — `    hosts: ["CLAUDE.md", "AGENTS.md"],`

A repository whose only agent-instructions file is `GEMINI.md` or
`.github/copilot-instructions.md` matches neither. It gets the not-found note
and no pointer, so the convention never reaches the agent that works there
unless a human copies the line across by hand.

## Proposal

Add `GEMINI.md` and `.github/copilot-instructions.md` to the
agent-instructions group, after the two existing spellings. The group's rule is
unchanged: the first host present receives the pointer, and at most one does.

## Out of scope

- Pointing more than one file in the group. A repository holding both
  `CLAUDE.md` and `AGENTS.md` as separate files still gets one pointer, in
  `CLAUDE.md`, so an agent that reads only `AGENTS.md` does not see it. That
  is the existing decision that the two are one document, and changing it is a
  separate question.
- Cursor rule files, which need frontmatter and live in a directory.
