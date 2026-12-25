# installer spec delta

## ADDED Requirements

### Requirement: The agent-instructions group covers Gemini and Copilot

`init` SHALL treat `GEMINI.md` and `.github/copilot-instructions.md` as further
spellings in the agent-instructions pointer group, tried after `CLAUDE.md` and
`AGENTS.md`, in that order. At most one host in the group SHALL receive the
pointer.

#### Scenario: a Gemini-only repository gets the pointer

- **WHEN** `init` runs in a repository whose only agent-instructions file is `GEMINI.md`
- **THEN** that file receives the pointer and no not-found note is emitted for the group

#### Scenario: a Copilot-only repository gets the pointer

- **WHEN** `init` runs in a repository whose only agent-instructions file is `.github/copilot-instructions.md`
- **THEN** that file receives the pointer and no not-found note is emitted for the group

#### Scenario: an earlier spelling still wins

- **WHEN** `init` runs in a repository holding both `AGENTS.md` and `GEMINI.md`
- **THEN** only `AGENTS.md` receives the pointer
