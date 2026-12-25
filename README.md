<p align="center">
  <img src="docs/cover.png" width="860"
       alt="nullius — your agent wrote the code, nullius checks how it got there. An AI agent writes code and puts down claims in a plan, a PR description and a design doc. nullius re-opens the cited files to confirm the quoted lines are really there, records what actually happened from harness hooks, and checks test and grader health across a branch. A terminal shows two verified claims, one FABRICATED citation, and one weakened test, with the run recorded to .nullius/runs/. Ships as a CLI, a Claude Code plugin, and a GitHub Action.">
</p>

<h1 align="center">nullius</h1>

<p align="center">
  <strong>Your agent wrote the code. nullius checks how it got there.</strong>
</p>

<p align="center">
  <a href="https://github.com/armanfatemi/nullius/actions/workflows/ci.yml"><img src="https://github.com/armanfatemi/nullius/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/@nullius-inverba/claims"><img src="https://img.shields.io/npm/v/%40nullius-inverba%2Fclaims" alt="npm"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/%40nullius-inverba%2Fclaims" alt="license"></a>
  <a href="#roadmap"><img src="https://img.shields.io/badge/status-work%20in%20progress-orange" alt="status: work in progress"></a>
</p>

<p align="center">
  <a href="#quickstart"><strong>Quickstart</strong></a> ·
  <a href="#who">Who it's for</a> ·
  <a href="#maintainers">Maintainers</a> ·
  <a href="#verbs">The seven commands</a> ·
  <a href="#plugin">Claude Code plugin</a> ·
  <a href="#action">GitHub Action</a> ·
  <a href="#configuration">Config</a> ·
  <a href="#why">Why it's built this way</a>
</p>

> [!NOTE]
> Work in progress — read [the changelog](CHANGELOG.md) before upgrading.

---

## 🧭 What it does

You have an agent writing code in your repo. It also writes *sentences about*
your code — plans, PR descriptions, design docs — and some of them are wrong in
ways nobody catches, because every reviewer checks whether the plan is good, not
whether its premises are true.

**Most tools review the code your agent produced. nullius reviews how it got
there.** It is a **CLI** and a **GitHub Action** that do three things in any
repository, whatever agent wrote the change:

- **re-open every file your agent cited** and confirm the quoted line is really
  there — [`check`](#check), in CI and before you approve a plan;
- **check the PR description the same way** — the [Action](#action)'s `pr-body`
  lane, on by default, on the first PR from someone who has never heard of
  nullius;
- **flag tests and graders that got weaker** across a branch, and make somebody
  say why — [`oracle`](#oracle).

No model grades any of it. Every verdict is code re-reading the file, so you can
re-run it and get the same answer.

**That is the core, and it is where to start.** Everything else here — session
recording, claim audits, harness wiring, review canaries — is
[experimental](#experimental): it works and this repository uses it daily, but
it assumes Claude Code and its interfaces still move.

```sh
npx -y @nullius-inverba/claims demo   # watch it catch a fabricated citation, ~10 seconds
```

---

<a id="who"></a>

## 👥 Who it's for

Find your row. Each links to the part you need — the sections stand alone, so
you can read one and stop.

| If you… | You get | Start with |
| --- | --- | --- |
| 🛡️ **maintain an open-source repo** taking agent-written PRs | Process artifacts to check, instead of a PR description to trust | [For maintainers](#maintainers) |
| ✅ worry your **tests are being edited to pass** | Weakened graders raised as an obligation someone has to discharge | [`oracle`](#oracle) |
| 🔀 have agents write **PR descriptions** | "Safe — nothing else reads this field" becomes a checkable claim | [GitHub Action](#action) |
| 📐 have a **spec / RFC / ADR culture** | Fabricated premises die at authoring time; CI becomes a drift alarm | [`check`](#check) + [Action](#action) |
| 📝 use **plan mode** (Claude Code) | Plans verified *before* you hit approve | [plugin](#plugin) → [`check`](#check) |
| 💬 **just ask the agent to do things** | A retrofit lane — no doc culture required | [`audit`](#audit) · experimental |
| 🤖 run **multi-agent sessions** | A journal of what the harness actually did, not what it says it did | [plugin](#plugin) → [`witness`](#witness) · experimental |
| 🧩 maintain **agent harness config** (skills, subagents, hooks) | Dangling references caught before they silently no-op | [`wiring`](#wiring) · experimental |
| 🧪 run **agent code review** | Proof the review pipeline is alive, rather than the assumption | [`canary`](#canary) · experimental |

---

<a id="maintainers"></a>

## 🛡️ For open-source maintainers

Contributions are increasingly agent-written, and the reviewing side has not
scaled with them. A maintainer now reads a confident PR description, a diff that
looks plausible, and has no way to tell a change that was reasoned about from
one that was generated — the two arrive looking identical, and the volume makes
reading every line infeasible.

nullius does not judge whether a contribution is good. It produces **artifacts a
maintainer can check instead of taking on trust**, and the useful part is that
most of them cost the contributor nothing and cannot be faked from their side.

**What CI answers on its own.** These are recomputed in your repository, from
your checkout and your git history. A contributor cannot influence them, and
they work on the very first PR from someone who has never heard of this project:

| The maintainer's question | Answered by |
| --- | --- |
| Do the claims in this PR description point at code that exists? | `pr-body` — on by default, and the PR description is the one claim-carrying document every contribution has |
| Are the cited lines in the changed docs really there? | [`check`](#check) over your configured globs |
| Did this PR weaken a test, a snapshot or a golden file? | [`oracle`](#oracle), classified across the PR's own commit range |
| Is a review probe still planted in the branch? | [`canary`](#canary) |

**What needs the contributor's cooperation.** The witness journal is written by
harness hooks on the contributor's machine, so a maintainer cannot compel it —
and this README will not pretend otherwise. When a contributor has the plugin
and commits a run envelope, the report additionally answers *did agent review
happen at all*, *did reviewers run in parallel or in series*, and *did every
review report back*. When they have not, those rows say **not recorded** rather
than guessing, and that is the intended behaviour: a contribution with no
process record and one that is hiding something must not look the same as one
that is clean.

**How you set the expectation.** `init` writes `nullius.authoring.md` into your
repository and prints the one line to add to `CLAUDE.md` or `AGENTS.md`. That
file is the convention a contributor's agent reads, so the anchors show up in
their PR description without them learning a tool. Point at it from
`CONTRIBUTING.md` and the CI gate becomes the thing that enforces it rather than
a reviewer's patience.

`init` also appends a pointer to your pull request template
(`.github/PULL_REQUEST_TEMPLATE.md`, either casing) if you have one — the surface
a contributor's agent reads before writing the PR body the Action checks. As with
`CLAUDE.md`, it never creates the file and never rewrites the rest of it.

**Start advisory.** `strict` is `false` by default, so the Action comments and
never blocks. Run it that way until you trust the verdicts on your own
repository — the [design principles](#design-principles) argue why that ordering
matters, and turning it into a hard gate later is one input.

---

<a id="quickstart"></a>

## ⚡ Quickstart

<details open>
<summary><strong>⚡ Just set it up for me</strong></summary>

<br>

There is no single command, and that is deliberate: `init` will not create the
recording opt-in for you and will not install hooks. Three lines, then two in
Claude Code.

```sh
mkdir -p .nullius                          # opt in to session recording — a human decides this, not init
npx -y @nullius-inverba/kit init --action  # config + authoring docs + the CI workflow
npx -y @nullius-inverba/kit doctor         # what's live, what isn't, and why
```

Then, in Claude Code — hooks are delivered only by the plugin, and nothing else
can install them for you:

```
/plugin marketplace add armanfatemi/nullius
/plugin install nullius@nullius
```

**Rather have an agent do it?** With the plugin installed, ask it *"set up
nullius in this repo"* — the `nullius:setup` skill drives the same flow and
proposes Oracle globs detected from your test config instead of guessing.
Without the plugin, paste this:

```
Set up nullius in this repo. First run `npx -y @nullius-inverba/kit doctor` and tell
me the current state. Then `npx -y @nullius-inverba/kit init --root . --dry-run` and
show me the plan before writing anything. Run `--suggest-oracle` to propose test globs
— do not invent one if it detects nothing. Then run init for real with `--action` plus
any globs I accept, and report its write-log verbatim. Ask before creating `.nullius/`.
```

</details>

**1. Wire it into your repo.**

```sh
npx -y @nullius-inverba/kit init                 # detects your repo, prints every file it writes
npx -y @nullius-inverba/kit init --dry-run       # or see the plan first, and write nothing
npx -y @nullius-inverba/kit init --interactive   # or be walked through it — Oracle detection, CI opt-in
```

`init` picks a profile from what is actually on disk — `openspec/` means the
specs profile, `docs/` means prs, neither means plans — and tells you which
and why. Override with `--profile plans|prs|specs`.

<details>
<summary>⚙️ <strong>What <code>init</code> decides, and the two things it refuses to do</strong></summary>

<br>

`--interactive` is the only thing that ever prompts — every other form above
is exactly as scriptable as it has always been. It proposes Oracle globs
detected from your test framework config (never inferred silently — you
accept, edit, or skip each one) and offers to add the CI workflow if your
profile doesn't already include it. Running it with no terminal attached
(a CI job, an agent's tool call) falls back to the same defaults a flagless
run applies, and says so. If you're driving `init` from a script or an agent
rather than a keyboard, `--oracle <glob>[,...]`, `--action`, and the
read-only `--suggest-oracle` answer the same two questions directly — see
`nullius-kit init --help`.

Two things it deliberately **will not** do, and prints instead of doing:

- **It writes no hooks.** On Claude Code the plugin delivers those, and a
  second copy is a path nothing can tell apart from the first. It shows you
  the two `/plugin` lines instead.
- **It does not edit your agent instructions beyond one line.** Content goes
  in a kit-owned file under `.nullius/`; your CLAUDE.md gets a pointer at it,
  so upgrades never need merging.

</details>

**2. See it work — no adoption required.**

```sh
npx -y @nullius-inverba/claims demo
```

This builds a sandbox document plus a sandbox source file, then checks one
claim per verdict class.

<details>
<summary>📋 <strong>Every verdict class, as <code>demo</code> prints them</strong></summary>

```
OK            design.md:7  src/app.ts:1
DRIFT         design.md:11  src/app.ts:3
              ~ text is on line 1, not 3 — update the citation
FABRICATED    design.md:15  src/app.ts:2
              ! text does not appear anywhere in src/app.ts
WEAK-ANCHOR   design.md:20  src/app.ts:1
              ~ quote is 1 character(s) — quote enough of src/app.ts to be wrong if the code changes
WRONG-LINE    design.md:25  src/app.ts:5
              ~ text is on line 1, not 5 — the quote still identifies real code, so this is stale rather than wrong; update the citation
UNPINNED      design.md:30  src/app.ts:5
              ! quote matches several lines in src/app.ts and is on none of them at line 5 — neither half of this citation identifies anything
SEARCH-CLEAN  design.md:34  grep -rn 'MAX_RETRIES' src/ → 1
COUNT-MISMATCH design.md:38  grep -rn 'retry' src/ → 0
              ! claimed 0, actual 1
UNSAFE        design.md:42  grep -rn 'x' src/ && rm -rf / → 0
              ! not executed — contains forbidden character '&'
OK            design.md:46  binds at rollout-window
UNKNOWN-MOMENT design.md:47  binds at partial-composition
              ! 'partial-composition' is not a binding moment; use one of: build-time, rollout-window, inter-service-skew, event-consumption, replay-migration, data-at-rest
STALE         design.md:52  src/legacy.ts:1@782d707
              ~ verified at 782d707; that text is no longer in src/legacy.ts — the code moved on, so re-read it before relying on this claim
FABRICATED    design.md:57  src/legacy.ts:1@782d707
              ! text does not appear anywhere in src/legacy.ts as of 782d707 — that commit is immutable, so no later edit can explain this
```

</details>

**3. Check something of your own.**

```sh
npx -y @nullius-inverba/claims check 'docs/**/*.md'
```

**4. When something stops working.**

```sh
npx -y @nullius-inverba/kit doctor          # and `--fix` to re-render what it manages
```

Every mechanism here fails open — a hook that cannot run must never break your
session — so every failure is silent by design. `doctor` is where that silence
gets a voice. It checks only what local state can prove, labels the rest `??`
rather than guessing, and ends by running a fixture through your installed
recorder and validator, so the last line is a verdict you can re-run.

---

<a id="verbs"></a>

## 🧰 The verbs

Seven commands, one binary. Each asks a question that has a deterministic
answer — which is why none of them needs a model to decide anything.

Two of them are the core. They need no plugin, no harness and no cooperation
from whoever wrote the change, and they are the ones to adopt first:

| Core verb | The question it answers | Is a model involved? |
| --- | --- | --- |
| [🔍 `check`](#check) | Did the author actually look? | **No.** It opens the file |
| [📉 `oracle`](#oracle) | Did the thing that grades the work get weaker, and did anybody say why? | **No.** A range diff against declared globs |

<a id="experimental"></a>

The other five are **experimental**. They are real, tested and in daily use in
this repository, but they were built for one pipeline on one harness: most
assume Claude Code, their file formats and flags still change between releases,
and nobody outside this repository has yet reported running them. Try them once
the core has earned its place.

| Experimental verb | The question it answers | Is a model involved? |
| --- | --- | --- |
| [⚖️ `audit`](#audit) | Is the claim true? | Proposes only — `check` disposes |
| [📓 `witness`](#witness) | Did the checking actually happen? | **No.** A run's own journal, validated |
| [🔌 `wiring`](#wiring) | Do the harness's references point at things that exist? | **No.** Resolution against the filesystem |
| [📋 `rules`](#rules) | Which rules apply to these paths, and are they grounded? | **No.** Glob matching, then anchor verification |
| [🐤 `canary`](#canary) | Is the review pipeline that should catch this actually alive? | **No.** A registered plant, then a string search |

---

<a id="check"></a>

### 🔍 `check` — did the author look?

**What it does.** Re-verifies every Evidence Anchor in the matched markdown
against the working tree: the quoted text must be in that file, at that line.
It also runs *absence* claims — a declared `grep` whose result count the
document asserts — so "nothing else consumes this event" becomes falsifiable
too.

One looks like this:

```markdown
**Evidence:** `k8s/base/settings/deployment.yaml:12` — `  replicas: 2`
```

**Why it matters.** The value lands at a moment the checker never sees: **to
write a citation that will survive `check`, the agent has to open the file.**
Fabrication dies at authoring time, before any reviewer reads a word. This is
not a prompt trick — an instruction to "verify your claims" decays like every
instruction. What makes this one hold is that skipping it now produces a
deterministic `FABRICATED` verdict on the record instead of a private shortcut.
The checker is the ratchet; the authoring behavior is the product.

**Useful if you** write design docs, RFCs or ADRs · review agent-written plans ·
want a CI gate that cannot be argued with.

```sh
npx -y @nullius-inverba/claims check 'docs/**/*.md' --require-markers
```

```
OK           docs/rfcs/0004-cache.md:22  src/cache/index.ts:88
STALE        docs/rfcs/0004-cache.md:31  src/cache/evict.ts:14@a1b2c3d
             ~ verified at a1b2c3d; that text is no longer in src/cache/evict.ts
FABRICATED   docs/rfcs/0004-cache.md:44  src/cache/evict.ts:9
             ! text does not appear anywhere in src/cache/evict.ts
```

#### Two axes, which is why you stamp the commit

A citation asserts two different things, and they should not fail the same way.
Adding the commit you read at — `src/app.ts:12@a1b2c3d` — splits them:

- **"This text was in this file at this commit"** is a claim about the
  *author*. It is settled forever against something immutable, and it fails
  forever. Hard gate.
- **"It is on line N of the working tree"** is a claim about the *repository*.
  Once stamped it degrades only to the advisory `STALE`.

So a document cannot be turned red by someone else's refactor, and a
fabrication cannot be excused by one. Get the hash with
`git rev-parse --short HEAD` when you read the file, and check out with
`fetch-depth: 0` in CI so the history an anchor names is actually present.

**Stamping is opt-in, and it is the only thing here that cares how you merge.**
Squash and rebase-merge both rewrite the branch into new objects, so a stamp
written on the branch names a commit `main` no longer has. On a full checkout
the working-tree verdict then stands, which means an honest anchor whose code
has since moved reports `FABRICATED` rather than `STALE` — re-pin it, or don't
stamp. On a shallow checkout it fails open to the advisory `UNVERIFIABLE-REV`
instead, with the remedy in the message. An unstamped anchor is checked purely
against the working tree and does not care about your history at all; every
other verb in this README ignores git history entirely.

#### Coverage: the problem `check` cannot solve alone

An agent can anchor three easy truths and leave the load-bearing claim bare.
Three layers handle that:

1. **Anchor density.** `check` reports every document's anchor count against
   its length, with zero-anchor documents listed by name — so a 900-line plan
   with no checkable claims is visible at a glance. The checker never judges
   how many is enough; it makes the number legible. `--require-markers` sets
   the floor at one, **per document**, so one anchored file cannot license the
   rest.
2. **The [`[false-premise]` reviewer severity](plugin/reviewers/false-premise.md)**
   catches bare-prose claims the anchors missed.
3. **[`audit --propose`](#audit)** retrofits documents that were never
   anchored at all.

<details>
<summary>⚙️ <strong>Verdicts, and which ones fail</strong></summary>

| Verdict | Means | Fails? |
| --- | --- | --- |
| `OK` | Verified exactly as written | ✅ passes |
| `DRIFT` | Text found within a few lines of the cited one | ✅ passes (advisory) |
| `WRONG-LINE` | Text is in the file but nowhere near the cited line; the quote still identifies real code | ✅ passes (advisory) |
| `WEAK-ANCHOR` | Verified, but the quote is too short or too repeated to pin a line | ✅ passes (advisory) |
| `STALE` | Verified at the stamped commit; the working tree has moved on | ✅ passes (advisory) |
| `UNVERIFIABLE-REV` | The stamped commit is not in this clone — shallow checkout, fork, rewritten history | ✅ passes (fails open) |
| `UNPINNED` | The quote is **both** non-distinctive **and** not where it was cited — neither half identifies anything | ❌ **fails** |
| `FABRICATED` | The text is not in that file at all | ❌ **fails** |
| `COUNT-MISMATCH` | An absence search returned a different count than claimed | ❌ **fails** |
| `UNSAFE` | The declared search was refused by the sandbox | ❌ **fails** |
| `UNKNOWN-MOMENT` | A binding moment outside the project's closed vocabulary | ❌ **fails** |

`UNSAFE` is the security model working. Checked documents are untrusted,
PR-controlled input, so absence searches are parsed into an argv vector and
spawned **without a shell**, against a per-binary flag allowlist, and every
cited path — presence and absence lane alike — is validated before any file is
read.

</details>

<details>
<summary>⚙️ <strong>Flags</strong></summary>

| Flag | What it does |
| --- | --- |
| `--require-markers` | Fail when any matched document carries no grounding markers (floor is per document) |
| `--references` | Also check plain `dir/file.ext:LINE` code spans in prose — the references an agent writes unprompted — for a file that exists and a line in range. Off by default; `"references": true` in the config turns it on. They are not grounding markers and never satisfy `--require-markers` |
| `--fix` | Repoint `DRIFT` / `WRONG-LINE` anchors that carry no `@rev` to the line their quote uniquely matches. Stamped anchors are never moved |
| `--stamp` | Add `@<head>` to unstamped anchors that hold at HEAD as well as in the working tree. A locally failing anchor is never stamped |
| `--format json` | One version-tagged JSON document on stdout and nothing else |
| `--config <path>` | Config file (default `nullius.config.json` if present) |
| `--probing` | Suppress the `CANARY-PRESENT` merge guard, for the one run deliberately checking a planted document |

</details>

---

<a id="oracle"></a>

### 📉 `oracle` — did the graders get weaker?

**What it does.** Classifies every changed path across a git range against the
`oracles` globs you declare. `deleted`, `skipped` and `weakened` raise an
**obligation**, discharged by a witness-journal `decision` naming the same
`{path, change}` pair. Everything else is listed and raises nothing.

**Why it matters.** This is the question the other verbs cannot ask: **the
artifact that decides whether work is done is writable by the thing being
measured.** When a change makes a test fail there are two ways back to green,
and they produce identical output — fix the code, or fix the test.

Editing the test is *frequently correct*, so the check is not "did the oracle
change" but **was the change accounted for**. Git is the source rather than the
journal's own `mutation` records, because those come from hooks that watch
editing tools only: a `rm`, a `git rm`, or a script-driven deletion leaves no
record — and deletion is the highest-risk edit there is.

**Useful if you** let agents modify tests · maintain golden files or snapshots ·
have ever merged a green PR that got green by deleting an assertion.

```sh
npx -y @nullius-inverba/claims oracle main...HEAD --journal .nullius/runs/latest.jsonl
```

```json
{ "oracles": [{ "glob": "test/**/*.test.ts", "weakening": "\\bexpect\\(" }] }
```

Don't want to hand-write that block? `npx -y @nullius-inverba/kit init --interactive`
detects your test framework and proposes it for you — you still accept, edit,
or skip it, never a silent guess. See [Quickstart](#quickstart).

#### Two honest limits

`weakened` is a declared pattern's match count compared across two revisions,
not a parsed syntax tree.

- A refactor merging two assertions into one is a **false positive**.
- An assertion gutted from `expect(x).toEqual(full)` to `expect(x).toBeDefined()`
  is a **false negative** the count cannot see.

It catches deletion-shaped weakening, which is the common case, and never
pretends to catch the rest — which is why it is advisory by default, and why
the message names the pattern and both counts, so a false positive is
dismissible in seconds.

And a project that declares no `oracles` is **told so** rather than shown a
clean zero:

```
no `oracles` declared in nullius.config.json — this run checked nothing.
  An unconfigured project and a project whose oracle held still are different
  facts, and only one of them is evidence.
```

<details>
<summary>⚙️ <strong>Flags</strong></summary>

| Flag | What it does |
| --- | --- |
| `--journal <path>` | Journal to read justifications from. Omitted, none is read — and the run says so rather than reporting a clean zero |
| `--strict` | Also fail on `UNJUSTIFIED-ORACLE-CHANGE`, which is advisory by default. `MALFORMED-JUSTIFICATION` fails either way — a mistyped class is an authoring error |

</details>

---

<a id="audit"></a>

### ⚖️ `audit` — is the claim *true*?

> [!NOTE]
> [Experimental.](#experimental) Adopt [`check`](#check) first.

**What it does.** Lists a document's claims as one dispatch each, for a model
to try to **refute**. Refutations come back as Evidence Anchors, so `check`
re-verifies them.

**Why it matters.** `check` certifies **form** — the text is at the cited
location. It deliberately never certifies **entailment**: a real line, quoted
accurately, sitting under a sentence it does not support, passes. `audit` is
that second half.

<details>
<summary>🧠 <strong>Why each claim is dispatched alone</strong></summary>

<br>

The design detail that makes it work is *starvation*. Each claim goes to its
own agent, alone — no title, no surrounding paragraph, no sibling claims — and
is told to refute it. Claims presented together imply a narrative, and a model
handed a narrative argues for it. One starved sentence has nothing to be loyal
to. And because refutations return as anchors that `check` re-runs, **no model
is ever in the verification path.**

</details>

**Useful if you** inherited documents that were never anchored · want a second
pass on claims that already verify · are retrofitting a repo with no doc
culture at all.

```sh
npx -y @nullius-inverba/claims audit design.md                  # the claims, one dispatch each
npx -y @nullius-inverba/claims audit design.md --emit-brief c1  # the starved brief for one claim
```

#### The retrofit lane

`--propose` is the confirmation-shaped mode: point it at any existing document
and the model hunts evidence **for** it, proposing anchors the checker then
verifies.

```sh
claude -p "$(npx -y @nullius-inverba/claims audit design.md --propose)"
```

Or `/audit <doc>` with the plugin installed. `REFUTED` claims come back with
counter-evidence; `SUPPORTED` claims get proposed anchors — yours to adopt, and
adopting them **is** the entailment review. Everything else moves to "Open
questions".

It is deliberately a peer of the refute-first default rather than the main
road, because a model sent to find support will find support.

<details>
<summary>⚙️ <strong>Flags</strong></summary>

| Flag | What it does |
| --- | --- |
| `--emit-brief <id>` | Print the starved brief for one claim — no siblings, no surrounding document |
| `--extract` | Print the brief that pulls **unanchored** claims out of the prose (extraction only; it may not judge them) |
| `--propose` | Hunt evidence *for* the document and propose anchors — the retrofit mode |

</details>

---

<a id="witness"></a>

### 📓 `witness` — did the checking actually happen?

> [!NOTE]
> [Experimental](#experimental), and Claude Code only: the journal is written by
> that harness's hooks.

**What it does.** Validates the journal a multi-agent run leaves behind: every
dispatch terminated, no verification cited after the thing it verified changed,
no omitted corrections.

**Why it matters.** A run's own account of itself is exactly as trustworthy as
a design doc. A session that dropped three agents on the floor summarises
identically to one that finished — unless something recorded the dispatches
independently. That is what the journal is for, and why the producer is a
**harness hook** rather than the agent: the record is not the agent's account
of itself, and the agent gets no opportunity to decline being recorded.

**Useful if you** run orchestrated multi-agent pipelines · have ever wondered
whether a "review" actually dispatched anything · want retros grounded in
dispatch counts rather than recollection.

```sh
npx -y @nullius-inverba/claims witness validate .nullius/runs/<session>.jsonl
npx -y @nullius-inverba/claims witness survey '.nullius/runs/*.jsonl'
```

`survey` validates every matched journal **independently** and adds up the
reports. Records are never merged into one timeline: two journals are two
worktrees, and a mutation in one must not stale a verification in the other.

#### Turning recording on

Recording needs the [plugin](#plugin), plus one directory:

```sh
mkdir .nullius
```

**The `.nullius` directory is the opt-in, not a config file.** Recording writes
a journal into your project, so it happens only where a human asked for it —
the hooks check for the directory and exit silently otherwise. Set
`NULLIUS_WITNESS=1` instead if you would rather not commit the directory. The
agent still cannot decline to be recorded; a person decides which repos keep
journals.

By default the hooks fetch the published recorder, which is what this repo
itself does. To pin a local build instead — while developing the kit, say, when
you want your own sessions recorded by the code you are editing — set
`NULLIUS_KIT_BIN` in `.claude/settings.json`:

```json
{ "env": { "NULLIUS_KIT_BIN": "node packages/kit/dist/cli.js" } }
```

> [!WARNING]
> **Do not copy hook entries into `.claude/settings.json`.** The plugin
> delivers them keyed on `${CLAUDE_PLUGIN_ROOT}`, and a second copy is a path
> nothing can tell apart from the first — including `doctor`.

<details>
<summary>⚙️ <strong>Flags, and the two tiers in one journal</strong></summary>

`--expect-rules <rule-id...>` (validate only) fails the run if any named rule
id never reached a delivered verdict in this journal — `SILENT-RULE`
otherwise. The ids are what [`rules select`](#rules) named for that run.

Recording is the **hooks tier**: what the harness attests, and the agent had no
opportunity to decline. The **self-reported tier** — what an agent raised and
whether anyone answered — now has a producer too, as of
[schema 0.6](spec/witness-journal.md). The two are kept apart *inside* one
journal rather than by keeping them in separate files: `finding` records are
extracted by the recorder from what a reviewer returned, and the coordinator's
own `stage` / `resolution` / `decision` / `check` records each carry
`origin: "self-reported"` in the record itself, so a header saying `hooks` can
never speak for them. `validate` prints the two counts separately.

That split is what makes the cross-tier verdict mean anything:
`SUPPRESSED-FINDING` is a blocker the *harness* saw an agent raise and the
*coordinator* never answered — neither party could have reported it alone.

Journals not emitted by the harness at all must still say so: `--origin
self-reported` certifies internal consistency and nothing about what happened.

</details>

---

## 🛠️ Also shipped

Three narrower verbs, all [experimental](#experimental). They matter most once
you are running an agent harness with its own configuration, rather than just
checking documents.

<a id="wiring"></a>

### 🔌 `wiring` — do the references resolve?

<details>
<summary>A dispatch naming a subagent with no definition file does not error — <strong>it no-ops</strong>, and reports a completed review.</summary>

<br>

**What it does.** Verifies that harness artifacts point at things that exist —
subagents, skills, read paths, `applies_to` globs, hook commands.

**Why it matters.** The orchestration reports a completed review and nothing
reviewed anything, which looks exactly like the review that found no problems.

**Useful if you** maintain `.claude/` config, custom subagents, or skills that
reference each other.

```sh
npx -y @nullius-inverba/claims wiring .
```

```
LOOSE-REFERENCE  .claude/skills/openspec-explore/SKILL.md:106  openspec/changes/<name>/proposal.md
                 ~ looks like a repo path but does not resolve — an example, or a pointer that moved
```

</details>

<a id="rules"></a>

### 📋 `rules` — which rules apply, and are they grounded?

<details>
<summary>A rule that was never selected and a rule that was selected and satisfied produce the same silence. This prints what it <strong>excluded</strong>.</summary>

<br>

**What it does.** Two subcommands. `select` emits the id of every rule under
`.claude/rules/` whose `applies_to` matches at least one given path, in a
stable order, then prints the excluded count. `rules check` verifies each
rule's frontmatter and its incident anchor, the same way [`check`](#check)
verifies any other document.

**Why it matters.** Rule selection is the step most often handed to a model,
and it is the step where a quiet miss is invisible. `select` is glob matching, no model involved, and it prints what it **excluded**
so a selection that silently narrows is visible. `rules check` then asks
whether each rule is grounded at all: a rule with no anchor anywhere in its
body is folklore.

**Useful if you** keep written engineering rules that agents are supposed to
follow, and want to know they were actually consulted.

```sh
npx -y @nullius-inverba/claims rules select --paths packages/claims/src/cli.ts
npx -y @nullius-inverba/claims rules check .
```

```
build-before-cli
model-proposes-code-verifies
verdict-needs-fixture-and-test

3 rule(s) selected, 5 excluded — a selection that silently narrows is the failure this verb exists to prevent.
```

Pair it with [`witness validate --expect-rules`](#witness) to fail a run where
a selected rule never reached a delivered verdict.

</details>

<a id="canary"></a>

### 🐤 `canary` — is the review pipeline alive?

<details>
<summary>A review pipeline that has silently stopped reviewing produces the same output as one that found nothing wrong. This tells them apart.</summary>

<br>

**What it does.** `plant` inserts a registered, plausibly-false claim into a
document. You then run your review against it. `verify` reads the review's
report and exits `0` **CANARY-CAUGHT**, `1` **CANARY-MISSED**, or `3`
**CANARY-TAINTED** — the report named the probe machinery, so the probe is
invalid rather than passed.

**Why it matters.** A pipeline that flags the plant is **demonstrably** alive;
one that misses it has been *measured* dead rather than *assumed* alive.

**Useful if you** run automated review as a gate and have no independent
evidence it still works.

```sh
npx -y @nullius-inverba/claims canary plant docs/design.md
# ... run your review, capture its report ...
npx -y @nullius-inverba/claims canary verify report.md
npx -y @nullius-inverba/claims canary clear
```

`status` shows the active canary and exits 1 while one is planted, so a planted
document cannot be merged by accident.

</details>

---

## 🔗 Where it plugs in

<a id="plugin"></a>

### Claude Code plugin

```
/plugin marketplace add armanfatemi/nullius
/plugin install nullius@nullius
```

Both lines are needed: `install` resolves `nullius@nullius` as
*plugin@marketplace*, so the marketplace has to be registered first.

| It delivers | What that gets you |
| --- | --- |
| `ExitPlanMode` hook | Every plan's anchors checked before you approve it (fail-open — it never breaks plan mode) |
| Authoring skill | The agent writes anchors in the first place |
| Witness recording hooks | The journal [`witness`](#witness) validates — see the `.nullius` opt-in |
| `/ground`, `/audit` | Check or audit any file on demand |
| `nullius:setup` skill | Walks through Oracle detection and the CI opt-in conversationally — everything `init --interactive` does, for whoever already has the plugin and would rather ask than type flags |
| `[false-premise]` reviewer block | A severity your reviewer agents can raise |

Details: [plugin/](plugin/).

<a id="action"></a>

### GitHub Action

It upserts one comment on the PR. This is a real one, rendered by this repo's
own CI against its own change proposals:

> ### Nullius Claims Check — all grounding markers verified
>
> | | check | detail |
> | --- | --- | --- |
> | ✅ clear | Do all matched documents carry grounding markers? | 26/26 carry markers |
> | ✅ clear | Are all cited claims verified? | 0 failing of 163 |
>
> 151 presence, 12 absence anchors checked. Verdicts: ok 62, stale 105.
>
> _A verdict certifies the citation and not the argument built on it: a real
> line, quoted accurately, can still support a false conclusion. Reasoning is
> what `nullius audit` examines, and it did not run here._

A failing run names each unverified claim, with the file, the line, and what
the checker found instead. Wiring it up:

```yaml
# .github/workflows/claims.yml
on: pull_request
permissions: { contents: read, pull-requests: write }
jobs:
  claims:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # `git show <rev>:<path>` needs the commit an anchor names
      - uses: armanfatemi/nullius/action@v1
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

Zero further config: `pr-body` defaults to true, so this already checks the PR
description itself — **advisory only**. It comments; it never blocks until you
set `strict: true`.

| Input | Default | What it does |
| --- | --- | --- |
| `globs` | *(from config)* | Documents to check, space-separated and quoted |
| `pr-body` | `true` | Also check the PR description — the one claim-carrying document every workflow has |
| `strict` | `false` | Fail the job when any claim is unverified |
| `require-markers` | `false` | Fail when any matched document carries no anchors |
| `comment` | `true` | Upsert a PR comment with the report |
| `claims-version` | pinned | Pinning the action without pinning its checker is not a pin |
| `run-report` | `false` | Post a second comment on how the PR was produced — needs a committed `nullius.runs/` envelope, see [action/](action/) |
| `run-report-bundle` | *(conventional path)* | Path to that envelope; empty means `nullius.runs/<branch-slug>.json` |

<a id="configuration"></a>

### Configuration

Optional. Lives in `nullius.config.json` at the repo root.

| Key | Default | What it sets |
| --- | --- | --- |
| `docs` | — | Glob patterns to check when none are given on the command line |
| `exclude` | — | Documents to skip — e.g. review logs that *quote* findings rather than assert them |
| `driftWindow` | `3` | How far from the cited line a match still counts as `DRIFT` |
| `moments` | six defaults | The project's closed binding-moment vocabulary |
| `minAnchorChars` | `8` | Shortest quote that reads as a real citation |
| `relaxedControl` | `true` | Re-run a zero-result absence search with a broadened pattern, as a control against a search pointed at nothing |
| `searchTimeoutMs` | `10000` | Wall-clock budget for a single absence search |
| `oracles` | — | The artifacts that grade this project — see [`oracle`](#oracle) |

Unknown keys are a **hard error**, deliberately. Details:
[packages/claims/](packages/claims/).

---

## 📚 What's here

| Piece | What it is |
| --- | --- |
| [Evidence Anchors spec](spec/evidence-anchors.md) | The authoring convention: load-bearing claims about existing code carry a re-verifiable citation |
| [Binding Moments spec](spec/binding-moments.md) | The companion for compatibility risks: name *when* the risk binds, from a closed per-project vocabulary |
| [Witness journal schema](spec/witness-journal.md) | What a run records, and the invariants `witness validate` enforces |
| [`@nullius-inverba/claims`](packages/claims/) | The CLI and library — all seven verbs plus `demo` |
| [`@nullius-inverba/kit`](packages/kit/) | `init`, `doctor`, and `witness record` — the producer that writes the journal from harness hooks |
| [GitHub Action](action/) | Advisory PR comments, `pr-body` mode, a hard gate when you opt in |
| [Claude Code plugin](plugin/) | Authoring skill, plan-approval hook, witness recording, `/ground`, `/audit`, `[false-premise]` |
| [Adopting the pipeline](docs/adopting-the-pipeline.md) | The longer walkthrough |
| [Known defects](docs/known-defects.md) | What is currently broken, recorded rather than hidden |

---

<br>

# Why it is built this way

*Everything above is what you install. Everything below is why the format is
shaped like that. Neither needs the other to be useful.*

---

<a id="why"></a>

## 🧠 The incident

Agents state things about your codebase constantly — in plans, PR descriptions,
design docs. *"Nothing else consumes this event."* *"The helper for X doesn't
exist yet."* *"This enum is `@shareable`."*

Some of those claims are wrong, and in multi-step, multi-agent development the
wrongness is invisible. Every later step reasons from the recorded claim rather
than the code, and every reviewer — human or LLM — checks whether the *plan* is
good, not whether its *premises* are true.

> **A false premise that supports a correct conclusion is invisible to every
> reviewer who agrees with the conclusion.**

We watched exactly that pass three review gates in the pipeline this tool was
extracted from. The incident is told in full in
[the spec](spec/evidence-anchors.md).

The fix is not a smarter reviewer. It is a citation convention plus a
deterministic checker that re-executes every citation, forever.

#### The mechanism, in full

An agent's claim about your code is not knowledge. It is text.

nullius makes that text refusable. A load-bearing claim carries a citation —
an **Evidence Anchor** — in a fixed grammar:

```markdown
**Evidence:** `k8s/base/settings/deployment.yaml:12` — `  replicas: 2`
```

A checker then opens the file and re-verifies it. Every time. Forever.

```
OK          design.md:7   src/app.ts:1
FABRICATED  design.md:15  src/app.ts:2
          ! text does not appear anywhere in src/app.ts
```

That is the entire mechanism. Everything in the first half of this README is
what gets built on top of it: seven commands that ask seven different
deterministic questions, and three places to plug them in.

**The boundary that defines this project:** a model may propose, argue, draft,
and extract. Nothing a model returns is ever trusted as a result. Every verdict
that decides an outcome is produced by code re-reading the artifact.

**At length:**
[Nobody Opposed the Delay](https://armanfatemi.substack.com/p/nobody-opposed-the-delay)
— why the useful question about a wrong claim is not why it was made but what
happened to the objection, and why the answer turned out to be a pipeline
rather than a better reviewer. It also tells the second incident behind this
repo: a rule checker that went quiet for a week while everything looked fine,
which is where the insistence on making absence loud comes from.

---

## 🤔 Why not transclusion?

Tools already exist that pull real source into a document — `embedme`, Sphinx
`literalinclude`, mdBook `{{#include}}`. They keep the snippet in sync
automatically. So why write the citation by hand?

**Because a transcluded snippet is true by construction, and that is exactly
why it proves nothing.**

The build step guarantees the text matches the file. It guarantees nothing
about whether anyone read it — a generated snippet attests that a build ran. An
Evidence Anchor is written by the author and can therefore be **wrong**, which
is what makes writing one require opening the file. Falsifiability is the
product.

So the two compose rather than compete: **transclude for documentation, anchor
for claims.**

| Approach | Drift-proof? | Catches fabrication? | Machine-re-checkable? |
| --- | --- | --- | --- |
| Prose claim | — | ❌ | ❌ |
| Transclusion (`embedme`, `literalinclude`) | ✅ | ❌ — generated text cannot be wrong | ✅ |
| GitHub permalink | ✅ | ❌ — nobody clicks it | ❌ |
| Link checker | — | ❌ — existence, not content | ✅ |
| Doctest | ✅ | ❌ — behaviour, not the claim | ✅ |
| **Evidence Anchor** | via `@rev` + `STALE` | ✅ | ✅ |

"A falsifiable, machine-re-checkable assertion about code" is the empty cell.

Which makes the modest description the accurate one, and it is worth saying
plainly: **this is a linter for a citation format.** The epistemics are why the
format is shaped this way; the linter is what you install.

---

<a id="design-principles"></a>

## 📐 Design principles

1. **Deterministic over model-judged.** No model certifies truth anywhere in
   the loop — the checker opens the file. A verdict you can re-run is a verdict
   you can trust in CI.
2. **Verdicts certify form, never entailment.** A real-but-selectively-quoted
   line passes; whether the evidence supports the decision stays with
   reviewers. Advertised limits are the credibility.
3. **Untrusted input.** Checked documents are PR-controlled content: path guard
   before any read, grep/rg-only command sandbox, no chaining or redirection.
4. **Closed vocabularies.** An invented binding moment fails loudly instead of
   sliding through as plausible prose.
5. **Advisory first, facts only.** Report-only in CI until the team trusts the
   verdicts — and no anchors on judgment calls; citation theater trains readers
   to skim.
6. **Absence is loud.** A check that stopped running and a check that found
   nothing must never produce the same output. This is what `doctor`,
   `canary`, `rules select`'s excluded count, and the "no oracles declared"
   message all exist for.

---

<a id="roadmap"></a>

## 🗺️ Roadmap

**Status.** The conventions here are in daily use by the pipeline they came
from, and still moving. Both releases so far carried breaking changes — read
[the changelog](CHANGELOG.md) before upgrading. Issues and pushback welcome.

- **`witness harvest`** — the other half of the retro kit: a bounded
  PR-evidence harvester plus the "bad witness" retro-agent conventions. The
  journal validator ships now; the harvester is held back until its conventions
  have more real-world mileage.
- **Retros rendered from the journal** — the self-reported tier now has a
  producer ([schema 0.6](spec/witness-journal.md): findings extracted from what
  reviewers returned, plus `witness ledger` for the coordinator's own records).
  What is missing is the renderer that turns a session's journal into a
  retrospective, so today the evidence exists and is read by hand.
- **Open threads:** [`init`](https://github.com/armanfatemi/nullius/issues/1) ·
  [embedded `--eager`](https://github.com/armanfatemi/nullius/issues/6).

---

## 🏷️ The name

**nullius** is the first word of the motto the Royal Society chose in the 1660s
— coined for eminent men asserting things fluently while rooms of other eminent
men nodded. The npm scope
[`@nullius-inverba`](https://www.npmjs.com/org/nullius-inverba) takes the whole
of it.

Extracted from a working agent pipeline, where it gates every proposal before
any reviewer reads it.

---

## 🤝 Contributing

Issues and pushback are welcome — including on the conventions themselves.

- **[CONTRIBUTING.md](CONTRIBUTING.md)** — setup, the house rules, and the one
  test failure that is not your fault (6 `flagConformance` tests fail on macOS
  with ugrep installed; that is environmental, and the table should not be
  changed to match).
- **[SECURITY.md](SECURITY.md)** — checked documents are untrusted input, so
  the interesting boundary is everything a document can reach. Report privately;
  never in a public issue.
- **[Code of conduct](CODE_OF_CONDUCT.md)** — criticise work, not people.

PRs land as **merge commits — never squashed, never rebase-merged**: both
rewrite the branch into new objects, orphaning the commits that rev-stamped
anchors name, and an honest anchor whose code has since moved then reports a
hard `FABRICATED` instead of the advisory `STALE` it was entitled to.

**That is this repo's policy, not something nullius requires of yours.**
Stamping is opt-in; a project that never stamps has no dependency on commit
reachability, and can squash and rebase freely. See [`check`](#check) for what
the stamp buys and what it costs.

---

## License

MIT
