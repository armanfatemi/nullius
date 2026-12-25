# installer Specification

## Purpose

How a repository adopts nullius, and how it learns the adoption stopped
working.

Two commands. `init` applies one of the README's personas as a profile,
non-interactively, printing every file it writes — the primary operator is an
agent driving a terminal, then CI, then a human pasting from a README, and none
of the three can drive a wizard.

`doctor` exists because every delivery mechanism here fails open by design: a
hook that cannot run must never break a session, and a workflow missing
`fetch-depth: 0` quietly turns every rev-stamped anchor advisory. That posture
is right, and its cost is that every failure is silent. This is the only place
a user learns the ratchet stopped ratcheting.

Both are bound by the same rule the rest of this project runs on: state what
is checkable, label what is not, and never infer the difference.
## Requirements
### Requirement: Non-interactive init

The kit SHALL provide `init [--profile <name>] [--dry-run] [--yes]` that
completes without prompting, applies the named profile (default detected from
repo shape), and prints every file it wrote or would write. `--dry-run` SHALL
write nothing and print the full plan.

#### Scenario: agent-driven setup

- **WHEN** `init --profile specs --yes` runs in a repo with an `openspec/`
  directory
- **THEN** it exits 0 having written config pointing docs globs at
  `openspec/**` with require-markers, and printed each written path

#### Scenario: dry run is inert

- **WHEN** `init --dry-run` runs in any repo
- **THEN** the working tree is unchanged and the plan is printed

### Requirement: One delivery mechanism per artifact

On Claude Code, `init` SHALL NOT write hook, skill, or command content that
the plugin delivers; it SHALL surface the plugin install steps instead and
write only artifacts the plugin cannot carry (config, workflow, pointer
blocks).

#### Scenario: no duplicate hooks

- **WHEN** `init` runs in a repo where the nullius plugin is installed
- **THEN** `.claude/settings.json` gains no hook entry duplicating a
  plugin-delivered hook

### Requirement: Managed artifacts are pointers with owned identity

Content `init` places in user-owned markdown SHALL be a pointer to a kit-owned
file, not rendered content. Hook entries `init` manages SHALL be identified by
a command-path convention (the invoked command resolves to the kit), and
`doctor --fix` SHALL only modify entries matching that convention.

Kit-owned files SHALL NOT live under `.nullius/`. That directory's existence is
the witness recording opt-in, so putting kit artifacts there makes `init`
create it as a side effect and silently enables run recording — a consent
boundary set by a command that configures a document checker. Kit-owned files
sit at the repository root beside the kernel's config.

#### Scenario: user file survives re-render

- **WHEN** the kit re-renders its managed artifacts after an upgrade
- **THEN** every user-owned file is byte-identical, and only kit-owned files
  change

#### Scenario: init does not set the recording opt-in

- **WHEN** `init` runs under any profile in a repository with no `.nullius/`
- **THEN** no `.nullius/` directory is created, and an existing one is neither
  created nor removed

### Requirement: Kit settings live outside kernel config

Kit-owned settings SHALL be stored in a kit-owned file, never as new keys in
`nullius.config.json`. The kernel SHALL reserve a `configVersion` key: current
versions accept and ignore it; a future schema bump uses it to fail with one
clear message.

#### Scenario: older kernel in CI

- **WHEN** CI runs an older pinned kernel against a repo initialized by a
  newer kit
- **THEN** `check` parses `nullius.config.json` without error

### Requirement: Doctor diagnoses locally and proves liveness

`doctor` SHALL verify, from local state only: managed hooks present and their
commands resolvable, shims executable, config files parseable, journal
directory writable, workflow file present, and the harness payload shape
probe. Facts not locally checkable SHALL be reported as not checkable, never
inferred. `doctor` SHALL end by running a known-good fixture through the
installed pipeline and printing the verdict. `doctor --fix` SHALL re-render
managed artifacts from the installed kit version.

#### Scenario: dead hook is loud

- **WHEN** a managed hook's command no longer resolves
- **THEN** `doctor` reports that hook as failing with the command it tried,
  and exits non-zero

#### Scenario: absence of evidence is labeled

- **WHEN** the journal directory exists but contains no journals
- **THEN** `doctor` reports "no journals recorded" as a fact, without claiming
  the hook pack is broken

### Requirement: Doctor reports what the settings files say about payload capture

`doctor` SHALL report what each harness settings file says about live
payload capture, and whether any captures are present, as a fact rather than a
fault. It reports what it read, not a conclusion about whether capture is
running — sources it cannot read can enable capture, so the running state is not
a claim this check is entitled to make.

Not capturing SHALL NOT be a failure. Capture records raw payloads carrying
prompt text and absolute paths, so declining it is a legitimate configuration
and a check that failed on it would be disabled rather than heeded.

Capture state SHALL be determined from the harness settings files, not from
`doctor`'s own process environment. The variable governs the hook subprocess;
`doctor` runs in the operator's shell, so its own environment answers a
different question from the one being asked.

The check SHALL read every settings file it knows of — project-local,
project-shared, and user — and SHALL report each file that sets the variable
together with the value that file carries. It SHALL NOT assert which file wins.
Settings precedence is behaviour of the harness, and this repository contains
nothing that establishes it; a checker that named a deciding file would be
asserting external behaviour it cannot ground. Reporting every setter and its
value gives the reader what they need to act, and leaves the resolution to the
component that actually performs it.

A file SHALL be reported as enabling capture only when the value it carries is
exactly `1`. Any other value, including `0`, is reported as that file disabling
capture. Both readings SHALL be scoped to the file they came from: "this file
enables capture" is checkable, "capture is on" is not, for the same reason
"capture is off" is not.

Where no settings file sets the variable, the report SHALL state which files
were read and SHALL state that capture may still be enabled by sources this
check does not read, including — but not limited to — the environment of the
process that launched the harness. It SHALL NOT report that capture is off,
because that is a claim about sources it did not read, and SHALL NOT present its
list of unread sources as complete.

The state SHALL be reported as unknown only for a settings file that exists and
does not parse. An absent settings file is not an unreadable one, and the two
SHALL be distinguished: absence is an observation, and a file that exists but
cannot be parsed is a failure to determine.

The report SHALL name the environment variable that controls capture, so that a
reader can act on what was reported without consulting documentation.

Where payloads are held, the report SHALL state how many are held and when the
most recent was written, as an ISO-8601 UTC timestamp. The format is fixed
because a locale- or timezone-dependent rendering cannot be asserted
deterministically, which would make the requirement untestable on a machine
other than the author's.

The check SHALL read a user settings file whose location is not fixed to the
invoking user's home directory. Stated observably because it is a capability
requirement, not an implementation note: a check hard-wired to the real home
directory cannot be exercised against a fixture, and a requirement whose test
would have to mutate the developer's own configuration is not testable. The
seam this implies is named in `tasks.md` 1.0a.

The report SHALL distinguish the live capture directory from the committed probe
corpus, naming which of the two it is describing, because a reader who conflates
them will read a green corpus check as evidence that capture is on.

#### Scenario: no settings file mentions capture

- **WHEN** `doctor` runs and no settings file in the precedence chain sets the
  capture variable
- **THEN** the report names the files it read, names the variable, states that
  capture may still be enabled by sources this check does not read — including
  the launching environment — and does not fail

#### Scenario: one file enables capture and recordings are present

- **WHEN** exactly one settings file sets the capture variable, to `1`, and the
  live probe directory holds payloads
- **THEN** the report names that file as enabling capture, and states how many
  payloads are held and when the most recent was written, as a fact. It does not
  assert that capture is on globally, for the same reason it may not assert that
  capture is off

#### Scenario: one file explicitly disables capture

- **WHEN** exactly one settings file sets the variable, to a value other than
  `1`
- **THEN** the report states that that file disables capture, names it, and does
  not fail

#### Scenario: two settings files disagree

- **WHEN** the user settings file sets the capture variable to `1` and the
  project-local settings file sets it to `0`
- **THEN** the report names both files and the value each carries, and does not
  declare which one takes effect

#### Scenario: payloads are held while no settings file enables capture

- **WHEN** no settings file sets the capture variable and the live probe
  directory nonetheless holds payloads
- **THEN** the report states how many payloads are held and when the most recent
  was written, as a fact, and SHALL NOT state that they are stale or that they
  are not being refreshed — capture may be enabled by a source this check does
  not read

#### Scenario: a settings file does not parse

- **WHEN** a settings file in the chain exists and is not valid JSON, and no
  other file sets the capture variable
- **THEN** the capture-state report is unknown rather than assumed off, and
  names the file it could not parse

#### Scenario: one file does not parse while another sets the variable

- **WHEN** one settings file is not valid JSON and another sets the capture
  variable to `1`
- **THEN** the report states what the readable file says, as a fact, and also
  names the file it could not parse. A determinate read is not discarded because
  a different file was unreadable

#### Scenario: the report distinguishes the live directory from the corpus

- **WHEN** `doctor` runs in a repository holding both a committed probe corpus
  and a live capture directory
- **THEN** the capture-state report names the live capture directory, and does
  so in terms that cannot be read as describing the committed corpus, which a
  different check reports on separately

#### Scenario: a settings file is absent

- **WHEN** a settings file in the chain does not exist
- **THEN** it is skipped as an observation and does not make the report unknown,
  because absence is not the same as unreadability

### Requirement: Init names probe capture without enabling it

`init` SHALL state that harness payload capture exists, what it records, and
that it is off unless explicitly requested.

`init` SHALL NOT enable capture, and SHALL NOT offer to enable it. Persisting
prompt text is a decision belonging to the operator, and an installer that
begins recording payloads as a side effect of setup has made that decision on
their behalf.

The kit settings file `nullius.kit.json` that `init` writes SHALL contain no
probe key. `init` does not write `.claude/settings.json`, so an assertion
scoped to that file would be vacuously true and would prove nothing.

#### Scenario: init mentions capture and leaves it off

- **WHEN** `init` runs in a project
- **THEN** its output names probe capture, and the `nullius.kit.json` it writes
  contains no probe key

### Requirement: The Action can run a locally built checker

The Action SHALL run a checker named by an environment override when one is
set, and SHALL otherwise install the pinned release exactly as it does today,
so that a repository developing the checker can render its own pull-request
comments from the code under review.

#### Scenario: the override runs instead of the pinned release

- **WHEN** the override names an executable checker
- **THEN** the Action runs it and does not install the pinned version

#### Scenario: an unset override changes nothing

- **WHEN** the override is not set
- **THEN** the Action installs and runs the pinned `claims-version` as before

### Requirement: A comment says when it was not produced by a released checker

The Action SHALL state in the comment which checker rendered it whenever the
override is in use, because a card rendered from a working tree and one rendered
from a release are otherwise indistinguishable to a reviewer.

#### Scenario: an overridden run is labelled

- **WHEN** the Action renders a comment using the override
- **THEN** the comment names the checker it ran rather than implying a released version

### Requirement: `witness bundle` selects journals by overlap and writes a committed envelope

The kit SHALL provide `witness bundle <base>..<head>` that classifies session
journals three ways — included, inconclusive, excluded — by record-time
overlap with the range's commits and by mutation paths intersecting the
range's changed files, never by the header's `branch`, and SHALL write a
redacted envelope outside `.nullius/` recording the rule and every candidate's
classification with its reason. The bundle SHALL carry every source line of an
included journal, in its original order — including lines the validator
rejects — and SHALL NOT remove lines for being outside the range.

#### Scenario: the producing session started on main

- **WHEN** a journal's header says `branch: main` and its mutations touch three files in the range
- **THEN** it is selected, and the envelope's `selection` names the mutation-path reason

#### Scenario: a review-only session

- **WHEN** a journal overlaps the range in time and mutates no file in it
- **THEN** it is classified inconclusive rather than excluded, carried in the envelope by session id, and surfaced by the report as not recorded with the `--include` remedy

#### Scenario: a session outside the range's time window

- **WHEN** a journal's records all fall outside the range's commit window
- **THEN** it is classified excluded, and the envelope records the reason

#### Scenario: an included journal holding out-of-range mutations

- **WHEN** an included journal carries mutations to paths the range never touched
- **THEN** those records are present in the envelope, and the report rather than the bundle excludes them from its counts

#### Scenario: an override

- **WHEN** `--exclude <session>` names a selected journal
- **THEN** it is omitted and the envelope records the exclusion as an override

### Requirement: Redaction rewrites fields on a line and never drops a line

The bundle SHALL redact by rewriting fields only, and only on lines carrying a
valid `id`: it SHALL preserve each `report.findings` array's length while
capping its entries, SHALL cap `finding.text`, `prompt.text` and
`report.statement`, SHALL record the statement cap under a flag of its own
rather than reusing `truncated` or `response_chars`, and SHALL carry those two
exactly as recorded. Under `--no-prompts` the
bundle SHALL convert each `prompt` record to its hashed form rather than
emptying its text. The bundle SHALL NOT drop any source line for any reason, so
that the reconstructed journal yields the same verdicts as the source.

#### Scenario: default bundle

- **WHEN** a journal with two `found` reports and one prompt is bundled
- **THEN** the envelope carries both reports with their findings arrays intact in length and each entry capped, with `response_chars` as recorded, and the prompt record present with capped text

#### Scenario: a journal carrying a line the validator rejects

- **WHEN** a journal contains an unparseable line and a duplicate id
- **THEN** both lines are present in the envelope verbatim, and the reconstruction still reports `malformed` and `duplicate-id`

#### Scenario: the bundle round-trips through the validator

- **WHEN** each bundled journal is reconstructed as JSONL and passed to `validateJournal`
- **THEN** its verdict set, compared on verdict and subject, is identical to the source journal's, neither gaining `collapsed-state`, `dangling-reference` or `malformed` nor losing `stale-verification`

#### Scenario: a capped statement

- **WHEN** a report's `statement` exceeds the bundle's budget
- **THEN** it is capped, the bundle's own cap flag is set, and `truncated` and `response_chars` are byte-identical to the source

#### Scenario: a line with no valid id

- **WHEN** a line carries a redactable `text` field but no valid `id`
- **THEN** it is copied byte-for-byte, and its `malformed` finding has the same subject in the source and the reconstruction

#### Scenario: prompts withheld

- **WHEN** `--no-prompts` is given and every line parses
- **THEN** every `prompt` record is present in its hashed form — `hash` and `chars`, no `text` — validates clean, and `selection` records the flag

#### Scenario: prompts withheld from a journal with an unparseable line

- **WHEN** `--no-prompts` is given and any line in a selected journal fails to parse
- **THEN** the bundle exits non-zero naming the session and line numbers, writes nothing, and points at `--exclude`, because an unparseable prompt line cannot be converted and must not ship its text

### Requirement: `init --run-report` enables the Action's report and `doctor` checks the pairing

`init` SHALL accept `--run-report`, record `runReport: true` in
`nullius.kit.json`, and render `run-report: true` into the generated workflow;
`doctor` SHALL report `fail` when the config asks for the report and the
workflow lacks the input, `pass` when both agree, and a `fact` when the config
does not ask.

#### Scenario: enabling on a `prs` profile

- **WHEN** `init --profile prs --run-report` runs
- **THEN** the plan shows the workflow with `run-report: true` and the kit config with `runReport: true`

#### Scenario: a hand-edited workflow drops the input

- **WHEN** `nullius.kit.json` says `runReport: true` and `.github/workflows/claims.yml` has no `run-report` input
- **THEN** `doctor` reports the `run report` check as `fail` and `doctor --fix` re-renders the workflow

### Requirement: The Action posts the report as a second comment

When `run-report` is `true` the Action SHALL post the markdown report under
its own marker `<!-- nullius-run-report -->`, distinct from and not a prefix
of the grounding comment's marker, SHALL upsert it in place, and SHALL state a
version it cannot render rather than posting a partial report.

#### Scenario: repeated runs

- **WHEN** the workflow runs twice on one pull request
- **THEN** exactly one comment carries the run-report marker and exactly one carries the grounding marker

#### Scenario: unrecognised report version

- **WHEN** the JSON report's `version` is not one the Action knows
- **THEN** no report comment is posted and the step summary names the version

### Requirement: The run report comment leads with the card and collapses the document

The Action SHALL post the run report comment with the card visible and the
tiered document collapsed beneath it in a details block, keeping the comment a
single self-contained artefact rather than a pointer to the job summary.

#### Scenario: the comment opens on the card

- **WHEN** the run report comment is upserted
- **THEN** the card is visible without expanding anything, and the tiered document is present inside a collapsed block

#### Scenario: the existing marker still finds the comment

- **WHEN** a run report comment already exists on the pull request
- **THEN** the upsert matches it on the unchanged run report marker and edits it in place

### Requirement: The Action accepts every document version it can render

The Action SHALL accept the raised run-report document version, because its
current gate compares the version for equality against `1` and would otherwise
post no comment at all once the version rises — deleting the artefact this
capability exists to produce.

#### Scenario: the raised version still posts

- **WHEN** the checker emits a run report at the raised document version
- **THEN** the Action renders and posts the comment

#### Scenario: a genuinely unknown version still refuses

- **WHEN** the checker emits a document whose version the Action does not recognise
- **THEN** no comment is posted and the reason names the version it saw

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

