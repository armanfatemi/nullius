#!/usr/bin/env node
/* eslint-disable no-console -- this is a CLI tool; console output is its user-facing surface */

import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { globSync } from "glob";

import {
  checkClaims,
  isFailure,
  verifyAtRev,
  type CheckDeps,
  type CheckOptions,
  type ClaimResult,
} from "./checkClaims";
import {
  allResults,
  anchorCount,
  citation,
  countFailures,
  describe,
  exitCode,
  label,
  buildReport,
  unhonouredStampsLine,
  type CloneHistory,
  renderCard,
  renderJson,
  summarize,
  type CheckedDocument,
  type CheckReport,
  type CheckRun,
} from "./checkReport";
import {
  canaryGuardResult,
  clearCanary,
  loadActiveCanary,
  normalizeRepoPath,
  plantCanary,
  verifyCanary,
  type CanaryEntry,
  describeCanary,
} from "./canary";
import {
  buildAuditBrief,
  buildComplianceBrief,
  buildExtractionBrief,
  extractAuditClaims,
  formatAuditPlan,
} from "./audit";
import {
  CliError,
  parseCli,
  type AuditArgs,
  type CanaryArgs,
  type CheckArgs,
  type RulesArgs,
  type WiringArgs,
  type WitnessArgs,
  type OracleArgs,
} from "./cliArgs";
import { parseConfig, type ClaimsConfig } from "./config";
import { checkOracles, globMatches, isOracleFailure } from "./oracle";
import { gitOracleDeps, parseRange, readRangeCommits } from "./oracleGit";
import { DEMO_DOC_PATH, demoResults, writeDemoFixture } from "./demo";
import { buildEagerPrompt } from "./eagerPrompt";
import { parseClaims, parsePresenceMarker } from "./parseClaims";
import { planRewrites, type Rewrite, type RewritePlan } from "./rewrite";
import {
  fileLinesReader,
  headRev,
  isShallowRepository,
  revFileReader,
  searchRunner,
} from "./runners";
import { checkRuleCoverage, isRuleCoverageFailure } from "./ruleCoverage";
import { checkRule, isRuleFailure, parseRuleHeader, selectRules } from "./rules";
import { scanRules } from "./rulesScan";
import { checkWiring, isWiringFailure } from "./wiring";
import { fsWiringDeps, scanHarnessRoot } from "./wiringScan";
import {
  isJournalFailure,
  surveyJournals,
  validateJournal,
  type JournalReport,
  type LedgerCounts,
  type ProvenanceCounts,
} from "./witness";
import {
  buildRunReport,
  parseBundle,
  reconstructJournal,
  renderMarkdown,
  // `witnessReport` names its JSON renderer `renderJson` too, and both are
  // imported here. The alias is at the import rather than at the definition:
  // each module's own name for its own renderer stays the obvious one.
  renderJson as renderRunReportJson,
  type RunBundle,
} from "./witnessReport";

const SPEC_URL =
  "https://github.com/armanfatemi/nullius/blob/main/spec/evidence-anchors.md";

const DEFAULT_CONFIG_PATH = "nullius.config.json";

/*
 * Help is one block per command. `nullius <command> --help` prints that block
 * alone; `nullius --help` prints every block, so there is exactly one copy of
 * each command's text and the overview cannot drift from the per-command
 * page. Each block carries the command's purpose, its options, and exactly
 * one `example:` line showing a real invocation — the characterization suite
 * counts them. The essays live in spec/; a block gets one sentence of why.
 */

const CHECK_HELP = `nullius check [globs...]
  verify every Evidence Anchor in the matched markdown documents against the
  working tree. Run from the repo root (citations are repo-relative). Globs
  come from the command line, or from the "docs" key of ${DEFAULT_CONFIG_PATH}
  when none are given.
  options:
    --config <path>     config file (default: ${DEFAULT_CONFIG_PATH} if present)
    --require-markers   fail when any matched document carries no grounding
                        markers (the floor is per document, not per run)
    --probing           suppress the CANARY-PRESENT merge guard, for the one run
                        that is deliberately checking a planted document
    --fix               repoint DRIFT / WRONG-LINE anchors that carry no @rev to
                        the line their quote uniquely matches; stamped anchors
                        are never moved
    --references        also check plain \`dir/file.ext:LINE\` code spans in prose
                        for a file that exists and a line that is in range;
                        they are not grounding markers and never satisfy
                        --require-markers
    --stamp             add @<head> to unstamped anchors that hold at HEAD as
                        well as in the working tree; exits 2 when HEAD cannot
                        be resolved
    --format <human|json>
                        json: one version-tagged JSON document on stdout and
                        nothing else; stderr and the exit code are unchanged
  example: nullius check 'docs/**/*.md' --require-markers`;

const DEMO_HELP = `nullius demo
  build a sandbox fixture and check it — one claim per verdict class, no
  adoption required. The ten-second tour.
  example: nullius demo`;

const AUDIT_HELP = `nullius audit <doc>
  list the document's claims as one dispatch each, for a model to try to
  REFUTE. check asks whether the author looked; audit asks whether the claim
  is true. Refutations come back as anchors, which \`check\` re-verifies.
  \`eager-prompt <doc>\` is a deprecated alias for \`audit <doc> --propose\`.
  options:
    --config <path>     config file (default: ${DEFAULT_CONFIG_PATH} if present)
    --emit-brief <id>   print the starved brief for one claim — one claim per
                        agent, with no siblings and no surrounding document, so
                        the model has no narrative to steelman
    --extract           print the brief that pulls UNANCHORED claims out of the
                        prose (extraction only; it may not judge them)
    --propose           the older confirmation-shaped mode: hunt evidence FOR the
                        document and propose anchors. Kept because retrofitting an
                        unanchored document needs it — but a model sent to find
                        support finds support, so prefer the default
  example: nullius audit docs/design.md --emit-brief c1`;

const WITNESS_HELP = `nullius witness <validate|survey|report>
  validate <journal.jsonl>
                        verify that a run's own record holds up — every
                        dispatch terminated, no verification cited after the
                        thing it verified changed, no omitted corrections.
                        Exactly one journal path.
  survey <glob...>      validate every matched journal INDEPENDENTLY and add up
                        the reports — \`nullius witness survey '.nullius/runs/*.jsonl'\`.
                        Records are never merged into one timeline: two
                        journals are two worktrees, and a mutation in one must
                        not stale a verification in the other. Quote the glob
                        to let the checker expand it. Exits non-zero if any
                        surveyed journal fails.
  report <base>..<head> | <sha>
                        render how a range was produced, in four provenance
                        tiers: code-verified (re-run here), then hook-attested,
                        self-reported and unattributed (read from a bundle
                        \`nullius-kit witness bundle\` wrote). A bare <sha> is
                        that commit against its parent. It RENDERS and does not
                        gate: exit 0 whenever a report was produced, 2 only on a
                        usage error or unreadable input. Every section shows its
                        data or says why it has none; a missing source is never
                        a zero.
  options:
    --bundle <path>     (report only) the envelope to read (default: the one
                        JSON file in nullius.runs/)
    --format <md|json>  (report only) md is what a PR comment carries; json is
                        the same data, tagged \`"kind": "run-report"\`
    --config <path>     (report only) config file (default: ${DEFAULT_CONFIG_PATH})
    --pr-body <path>    (report only) a file whose anchors are checked alongside
                        the range's touched documents
    --expect-rules <rule-id...>
                        (validate only) fail the run if any named rule id never
                        reached a delivered verdict in this journal
                        (SILENT-RULE otherwise) — the ids \`rules select\`
                        named for this run. Skipped when the journal itself is
                        UNSUPPORTED-VERSION: nothing past its header was read.
                        Comes AFTER the journal path.
  example: nullius witness validate spec/fixtures/valid-run.jsonl --expect-rules build-before-cli`;

const WIRING_HELP = `nullius wiring [root]
  verify that harness artifacts reference things that exist — agents, skills,
  read paths, applies_to globs, hook commands. A dispatch naming an agent with
  no definition file does not error at runtime; it no-ops.
  example: nullius wiring .`;

const RULES_HELP = `nullius rules <select|check>
  select --paths <path...>
                        deterministic rule selection, no model involved: emit
                        the id of every rule under .claude/rules/ whose
                        applies_to matches at least one given path, in a
                        stable order, then print the excluded count.
  check [root]          verify every rule's frontmatter (closed keys, a
                        required id, a known severity) and its incident
                        anchor, the same way \`check\` verifies any other
                        document's Evidence Anchors. UNGROUNDED-RULE and
                        RULE-ROT are advisory; a malformed header fails.
  options:
    --emit-brief <rule-id>
                        (select only) print the starved compliance brief for
                        one selected rule instead — one rule per agent, with
                        no sibling rules and no plan rationale
  example: nullius rules select --paths packages/claims/src/cli.ts`;

const CANARY_HELP = `nullius canary <plant|verify|status|clear>
  plant <doc>           insert a registered, plausibly-false claim, then run
                        your review against the document. A pipeline that
                        flags it is demonstrably alive; one that misses it has
                        been measured dead rather than assumed alive.
  verify <report>       exit 0 CANARY-CAUGHT, 1 CANARY-MISSED, 3 CANARY-TAINTED
                        (the report named the probe machinery, so the probe is
                        invalid rather than passed), 2 when it could not run.
  status                report whether a canary is active and when it was
                        planted, never where; exit 1 when one is planted
  clear                 remove the planted claim, restoring the document
  example: nullius canary plant docs/design.md`;

const ORACLE_HELP = `nullius oracle <range>
  did anything that grades this project get weaker across the range, and did
  anybody say why? Reads declared \`oracles\` globs from nullius.config.json and
  classifies each changed path. deleted, skipped and weakened are hard and raise
  an obligation; every other change is listed and raises none. An obligation is
  discharged by a witness-journal \`decision\` carrying
  \`justifies: {path, change}\` naming the same pair.
  options:
    --journal <path>    journal to read justifications from. Omitted, none is
                        read, and the run says so rather than reporting a clean
                        zero
    --config <path>     config file (default: nullius.config.json if present)
    --strict            also fail on UNJUSTIFIED-ORACLE-CHANGE, which is
                        advisory by default. MALFORMED-JUSTIFICATION fails
                        either way — a mistyped class is an authoring error
  example: nullius oracle main...HEAD --journal .nullius/runs/latest.jsonl`;

/** Overview order. Keyed by the command word `parseCli` reports on help. */
const COMMAND_HELP: ReadonlyMap<string, string> = new Map([
  ["check", CHECK_HELP],
  ["demo", DEMO_HELP],
  ["audit", AUDIT_HELP],
  ["witness", WITNESS_HELP],
  ["wiring", WIRING_HELP],
  ["rules", RULES_HELP],
  ["canary", CANARY_HELP],
  ["oracle", ORACLE_HELP],
]);

const USAGE = `usage: nullius <command>

${[...COMMAND_HELP.values()].join("\n\n")}

global options:
  --help, -h          show this message; \`nullius <command> --help\` shows
                      one command
  --version           print the package version

The checker verifies a convention: on a repo with no anchors, \`check\` has
nothing to verify. Adoption starts with the authoring rule (one paste into
your agents' instructions) — see the spec.

spec: ${SPEC_URL}`;

/** One command's block when the parser named one; the overview otherwise. */
function helpFor(command: string | undefined): string {
  const block = command === undefined ? undefined : COMMAND_HELP.get(command);
  return block === undefined ? USAGE : `${block}\n\nspec: ${SPEC_URL}`;
}

/**
 * `isShallowRepository`, asked at most once per run and only if something asks.
 *
 * A property of the checkout cannot change while the checkout is being read,
 * so re-spawning git per anchor would buy nothing; and a run with no stamped
 * anchors that fail should not spawn git at all.
 */
function onceShallow(root?: string): () => boolean | null {
  let answer: boolean | null | undefined;
  return () => {
    if (answer === undefined) answer = isShallowRepository(root);
    return answer;
  };
}

function loadConfig(explicitPath: string | undefined): ClaimsConfig {
  const path = explicitPath ?? DEFAULT_CONFIG_PATH;
  if (!existsSync(path)) {
    if (explicitPath !== undefined) {
      throw new Error(`config file not found: ${explicitPath}`);
    }
    return {};
  }
  return parseConfig(JSON.parse(readFileSync(path, "utf8")), path);
}

/**
 * Prints one line per result, failures to stderr with their detail. Prints
 * only: the failure count comes from the collected structure (`summarize`),
 * so the exit code is decided once and no renderer re-derives it.
 */
function report(results: readonly ClaimResult[]): void {
  for (const result of results) {
    const { source } = result.claim;
    const where = `${source.doc}:${source.line}`;
    const what = describe(result);

    if (result.verdict === "ok") {
      console.log(`${label(result).padEnd(13)} ${where}  ${what}`);
      // An `ok` normally has nothing to add, and prints none. The exception is
      // an `ok` the stamp did not earn: the run's summary line says "re-pin
      // those anchors", and without this the anchors it means are the ones
      // rendered identically to every anchor that verified properly. A remedy
      // naming a set the output does not identify is not a remedy.
      if (result.stampUnhonoured === true && result.detail.length > 0) {
        console.log(`              ~ ${result.detail}`);
      }
      continue;
    }

    const line = `${label(result).padEnd(13)} ${where}  ${what}`;
    if (isFailure(result.verdict)) {
      console.error(line);
      console.error(`              ! ${result.detail}`);
    } else {
      console.log(line);
      console.log(`              ~ ${result.detail}`);
    }
  }
}

/**
 * One line per marker `--fix` / `--stamp` changed or declined to change, then
 * a count. Printed AFTER the verdict report for the document, so the run reads
 * "here is what was found; here is what was changed" — the exit code comes
 * from the first half and a rewrite never alters it.
 */
function reportRewrites(doc: string, plan: RewritePlan): void {
  const before = (rewrite: Rewrite): string => {
    const marker = parsePresenceMarker(rewrite.before);
    return marker === null ? rewrite.before.trim() : citation(marker);
  };
  for (const rewrite of plan.applied) {
    console.log(
      `rewrote  ${doc}:${rewrite.source.line}  ${before(rewrite)} -> ${citation(rewrite.claim)}`,
    );
  }
  for (const skip of plan.skipped) {
    console.log(`skipped  ${doc}:${skip.source.line}  ${skip.reason}`);
  }
  const fixed = plan.applied.filter((rewrite) => rewrite.kind === "fix").length;
  const stamped = plan.applied.length - fixed;
  if (fixed + stamped + plan.skipped.length > 0) {
    console.log(`${doc}: ${fixed} fixed, ${stamped} stamped, ${plan.skipped.length} skipped`);
  }
}

/**
 * Write via a sibling temp file and rename, so a document is either the old
 * bytes or the new ones — never a truncated file, which a crash mid-write
 * would otherwise leave a checker to read as a document with no anchors.
 */
function writeAtomically(path: string, content: string): void {
  const tmp = `${path}.nullius-tmp-${process.pid}`;
  try {
    writeFileSync(tmp, content);
    renameSync(tmp, path);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw error;
  }
}

function packageVersion(): string {
  // dist/cli.js sits one level below the package root.
  const url = new URL("../package.json", import.meta.url);
  const manifest = JSON.parse(readFileSync(url, "utf8")) as {
    version?: string;
  };
  return manifest.version ?? "unknown";
}

function runDemo(): number {
  const root = mkdtempSync(join(tmpdir(), "nullius-demo-"));
  const rev = writeDemoFixture(root);

  console.log(
    "Demo — a sandbox doc making claims about a sandbox file, one per verdict class.",
  );
  console.log(`Fixture: ${root}`);
  console.log("");
  console.log(`--- ${DEMO_DOC_PATH}`);
  const results = demoResults(root, rev);
  report(results);
  const failures = countFailures(results);

  console.log("");
  console.log(
    `${failures} failing claim(s) — a real \`check\` would exit 1 here; the demo exits 0.`,
  );
  console.log(
    `Poke the fixture and re-run: cd ${root} && npx @nullius-inverba/claims check ${DEMO_DOC_PATH}`,
  );
  console.log(`Authoring convention: ${SPEC_URL}`);
  return 0;
}

function runAudit(args: AuditArgs): number {
  const doc = args.docs[0];
  if (doc === undefined || args.docs.length > 1) {
    console.error(
      "usage: nullius audit <doc> [--emit-brief <id> | --extract | --propose]",
    );
    return 2;
  }
  if (!existsSync(doc)) {
    console.error(`no such file: ${doc}`);
    return 2;
  }

  let config: ClaimsConfig;
  try {
    config = loadConfig(args.configPath);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }

  const content = readFileSync(doc, "utf8");

  if (args.propose) {
    console.log(buildEagerPrompt(doc, content, config.moments));
    return 0;
  }
  if (args.extract) {
    console.log(buildExtractionBrief(doc, content));
    return 0;
  }

  const claims = extractAuditClaims(doc, content);

  if (args.emitBrief !== undefined) {
    const wanted = args.emitBrief;
    const claim = claims.find((candidate) => candidate.id === wanted);
    if (claim === undefined) {
      console.error(
        `no claim '${wanted}' in ${doc} — run \`nullius audit ${doc}\` for the list`,
      );
      return 2;
    }
    // Deliberately the ONLY thing on stdout: the brief is piped straight into
    // an agent, and anything else printed here is context the claim was
    // supposed to be starved of.
    console.log(buildAuditBrief(claim, config.moments));
    return 0;
  }

  console.log(formatAuditPlan(doc, claims));
  return 0;
}

const WITNESS_USAGE =
  "usage: nullius witness validate <journal.jsonl> [--expect-rules <rule-id...>]\n" +
  "       nullius witness survey <glob...>\n" +
  "       nullius witness report <base>..<head> | <sha> [--bundle <path>] [--format md|json]";

function runWitness(args: WitnessArgs): number {
  const [sub, journal] = args.operands;
  if (sub === "survey") return runWitnessSurvey(args);
  if (sub === "report") return runWitnessReport(args);
  // `validate` still takes EXACTLY one journal path, and `survey` above is the
  // reason it can keep doing so. Teaching `validate` to accept globs was
  // rejected in design.md Decision 1: it is a CI gate people have already
  // wired, and a verb that sometimes-aggregates invites the merge semantics
  // that decision forbids.
  if (sub !== "validate" || journal === undefined || args.operands.length > 2) {
    console.error(WITNESS_USAGE);
    return 2;
  }
  if (!existsSync(journal)) {
    console.error(`no such file: ${journal}`);
    return 2;
  }

  const content = readFileSync(journal, "utf8");
  const report = validateJournal(content);

  let failures = 0;
  for (const finding of report.findings) {
    const line = `${finding.verdict.toUpperCase().padEnd(20)} ${journal}:${finding.line}  ${finding.subject}`;
    if (isJournalFailure(finding.verdict)) {
      failures += 1;
      console.error(line);
      console.error(`                     ! ${finding.detail}`);
    } else {
      console.log(line);
      console.log(`                     ~ ${finding.detail}`);
    }
  }

  // A schema this build cannot read means the records below the header were
  // never looked at. Printing counts for them would be the exact move the
  // journal exists to catch: a summary standing in for work not done. And
  // for the same reason, rule coverage — which reads those same unread bytes
  // — must not run either (design.md Decisions 3 and 4): it would misreport
  // silence about content the validator explicitly declined to judge.
  const unreadable = report.findings.some((finding) => finding.verdict === "unsupported-version");
  if (unreadable) {
    console.error("");
    console.error(
      "Validation stopped at the header: this build does not read that schema, so it has no opinion on anything below it. Upgrade the validator rather than reading this as a verdict.",
    );
    return 1;
  }

  // `--expect-rules` rides along with journal validation rather than being a
  // separate command (design.md Decision 4) — a run that validates its
  // journal but forgets a separate coverage flag would recreate the exact
  // silent-check-skipped failure this proposal exists to catch.
  let coverageFailures = 0;
  if (args.expectRules !== undefined) {
    const coverage = checkRuleCoverage(content, args.expectRules);
    for (const finding of coverage) {
      // `RuleCoverageFinding` has no `line` field — an absent-rule finding is
      // about the journal's content as a whole, not one record — so this is
      // deliberately NOT the `<journal>:<line>` shape the loop above uses.
      const line = `${finding.verdict.toUpperCase()}  ${finding.ruleId}  ${finding.detail}`;
      if (isRuleCoverageFailure(finding.verdict)) {
        coverageFailures += 1;
        console.error(line);
      } else {
        console.log(line);
      }
    }
  }

  console.log("");
  console.log(
    `${report.records} record(s) read: ${report.dispatches} dispatch(es), ${report.verifications} verification(s), ${report.mutations} mutation(s).`,
  );
  // Three numbers, never two. A run that dropped agents on the floor and one
  // where every agent reported nothing summarise identically the moment these
  // are added together.
  console.log(
    `Outcomes: ${report.outcomes.found} found, ${report.outcomes.empty} explicitly empty, ${report.outcomes.noReport} never reported.`,
  );
  // Rendered on PRESENCE, never on a version comparison. `versionAtLeast` is
  // private to witness.ts on purpose: the floor is decided once, in the
  // kernel, and a second copy here would be a second chance to write it
  // backwards. A null block means this journal's schema has no ledger to
  // count, which is not the same claim as a block of zeros.
  if (report.ledger !== null) console.log(`Ledger: ${ledgerCounts(report.ledger)}.`);
  console.log(provenance(report));
  if (args.expectRules !== undefined) {
    console.log(
      `Rule coverage: ${args.expectRules.length} expected rule(s) checked, ${coverageFailures} silent.`,
    );
  }

  if (failures > 0 || coverageFailures > 0) {
    console.error("");
    if (failures > 0) {
      console.error(`${failures} invalid record(s) — this run's own account of itself does not hold up.`);
    }
    if (coverageFailures > 0) {
      console.error(
        `${coverageFailures} rule(s) never reached a delivered verdict in this journal — a terminal record existing is not the same as one being delivered.`,
      );
    }
    return 1;
  }

  console.log("Journal valid.");
  return 0;
}

/**
 * `witness survey <glob...>` — sixty-four journals, one number, still
 * sixty-four journals.
 *
 * Everything filesystem-shaped lives here, exactly as `validate`'s does:
 * globbing and reading in the CLI, aggregation in a pure function that is
 * handed content it never opened. `witness.ts` has no `node:fs` and keeps
 * none.
 *
 * The counting rule is not a new one. A journal fails iff one of its findings
 * fails `isJournalFailure`, which is the identical test `runWitness` applies
 * above; the survey exits non-zero iff at least one journal does. There is no
 * survey-level verdict, and inventing one would be a second place for pass and
 * fail to disagree.
 */
function runWitnessSurvey(args: WitnessArgs): number {
  const patterns = args.operands.slice(1);
  if (patterns.length === 0) {
    console.error(WITNESS_USAGE);
    return 2;
  }
  if (args.expectRules !== undefined) {
    // Refused, not ignored. Rule coverage asks whether the rules selected for
    // ONE run reached a delivered verdict in that run's journal; a survey has
    // no single run to ask it of, and silently dropping the flag would report
    // a coverage check that never ran.
    console.error(
      "--expect-rules belongs to `witness validate`: rule coverage is a question about one run, and a survey has no single run to ask it of.",
    );
    return 2;
  }

  // Deduped by the path the filesystem agrees on, not by the string the glob
  // produced. One file reached by two spellings — absolute against relative,
  // `SPEC/` against `spec/` on a case-insensitive volume, a symlink against
  // its target — is several distinct strings and would otherwise be surveyed
  // once per spelling, inflating every total INCLUDING the journal count
  // printed beside them. A survey whose denominator is wrong is worse than no
  // survey, because the number a reader would check the sums against is wrong
  // the same way the sums are.
  //
  // `realpathSync` rather than `resolve`: the latter normalises `..` and makes
  // a path absolute but neither case-folds nor follows links, so it closes the
  // spelling case and leaves the other two open. Where it cannot answer — a
  // broken link, a file that vanished between glob and here — fall back to
  // `resolve`, and let the read below report it.
  const seen = new Map<string, string>();
  for (const match of patterns.flatMap((pattern) => globSync(pattern))) {
    let key: string;
    try {
      key = realpathSync.native(match);
    } catch {
      key = resolve(match);
    }
    if (!seen.has(key)) seen.set(key, match);
  }
  const paths = [...seen.values()].sort();
  if (paths.length === 0) {
    console.error(`no journals matched: ${patterns.join(" ")}`);
    return 2;
  }

  const journals: { path: string; content: string }[] = [];
  for (const path of paths) {
    // Every way a match can fail to be a readable journal is reported the same
    // way, because they are the same mistake: a glob that named something this
    // command cannot read. A directory throws EISDIR, an unreadable file
    // EACCES, one deleted between the glob and here ENOENT — and an uncaught
    // throw exits 1, which is the code a genuinely FAILING journal returns. A
    // mistyped glob would then be indistinguishable from a finding, and the
    // operator would get a stack trace either way.
    //
    // Catching the read rather than stat-ing first is deliberate: a stat can
    // only predict what the read will do, and the gap between them is one more
    // place for the two to disagree.
    let content: string;
    try {
      content = readFileSync(path, "utf8");
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.error(`cannot read journal: ${reason}`);
      return 2;
    }
    journals.push({ path, content });
  }

  const survey = surveyJournals(journals);

  for (const journal of survey.journals) {
    const status = journal.failures > 0 ? "FAIL" : "ok";
    const detail =
      journal.failures > 0
        ? `${journal.failures} failing finding(s): ${journal.verdicts.join(", ")}`
        : `${journal.report.records} record(s), ${journal.terminals} terminal(s)`;
    const line = `${status.padEnd(6)}${journal.path}  ${detail}`;
    if (journal.failures > 0) console.error(line);
    else console.log(line);
  }

  console.log("");
  // The journal count sits in this block, on every line that carries a total.
  // A summed outcome triple with no denominator reads as one validated run,
  // which is the misreading the whole verb has to survive.
  console.log(
    `${survey.count} journal(s) surveyed, ${survey.failed} failing, ${survey.count - survey.failed} valid.`,
  );
  console.log(
    `${survey.records} record(s) read across ${survey.count} journal(s): ${survey.dispatches} dispatch(es), ${survey.verifications} verification(s), ${survey.mutations} mutation(s).`,
  );
  // Three numbers here for the same reason one journal keeps them three: a run
  // that dropped agents on the floor and one where every agent reported
  // nothing summarise identically the moment these are added together. And
  // "independently validated" is the other half — these totals are a sum of
  // per-journal reports, never a validation of one merged timeline.
  console.log(
    `Outcomes across ${survey.count} independently validated journal(s): ${survey.outcomes.found} found, ${survey.outcomes.empty} explicitly empty, ${survey.outcomes.noReport} never reported.`,
  );
  // On presence, exactly as `validate` renders it — and with its own
  // denominator, which is NOT `survey.count`. These blocks are summed over the
  // journals that carry them, so printing them against the surveyed total
  // would attribute the sums to journals nobody counted. The qualifying
  // journals are found the same way: by asking each report whether its block
  // is there, never by comparing a version.
  const qualifying = survey.journals.filter((journal) => journal.report.ledger !== null).length;
  if (survey.ledger !== null) {
    console.log(
      `Ledger over the ${qualifying} of ${survey.count} surveyed journal(s) that carry one: ${ledgerCounts(survey.ledger)}.`,
    );
  }
  if (survey.provenance !== null) {
    console.log(
      `Provenance over those same ${qualifying} journal(s): ${provenanceCounts(survey.provenance)}.`,
    );
  }
  if (survey.silent.length > 0) {
    // Named, not merely counted: "3 journals reached no terminal" tells you a
    // number, and the thing you need is which files to go and look at.
    console.log(
      `No terminal record at all (${survey.silent.length}): ${survey.silent.join(", ")}`,
    );
  }
  if (survey.unreadable.length > 0) {
    // Held apart from the line above. These journals contribute zeroes because
    // nothing below their header was read, not because nothing happened, and
    // filing them under "no terminal record" would be a summary standing in
    // for work not done.
    console.error(
      `Not read — this build does not know that schema (${survey.unreadable.length}): ${survey.unreadable.join(", ")}`,
    );
  }

  if (survey.failed > 0) {
    console.error("");
    console.error(
      `${survey.failed} of ${survey.count} surveyed journal(s) do not hold up — run \`nullius witness validate <path>\` on one for its findings.`,
    );
    return 1;
  }
  console.log(`All ${survey.count} surveyed journal(s) valid.`);
  return 0;
}

/**
 * Whose account this is — printed on every run, next to the verdict it
 * qualifies. "Journal valid" means something different depending on who wrote
 * the journal, and a summary that omits the difference invites the flattering
 * reading: a self-reported journal is internally consistent, which is a claim
 * about the text and not about the run.
 */
function provenance(report: JournalReport): string {
  const header = report.header;
  if (header === null) {
    return "Schema 0.1 (no header): this journal does not record who wrote it, so nothing here claims a harness did.";
  }
  // Presence of the counts is what says the header's origin no longer speaks
  // for the whole file — from 0.6 the four coordinator kinds carry their own.
  // The kernel decides that; this renders it. When the block is null every
  // branch below is byte-for-byte what it has always printed.
  const counts = report.provenance;
  const scoped = counts !== null;
  const sentence = ((): string => {
    switch (header.origin) {
      case "hooks":
        return scoped
          ? `Schema ${header.version}, origin: hooks — records carrying no origin of their own were emitted by the harness runtime, which the agent had no opportunity to decline.`
          : `Schema ${header.version}, origin: hooks — records emitted by the harness runtime, which the agent had no opportunity to decline.`;
      case "self-reported":
        return scoped
          ? `Schema ${header.version}, origin: self-reported — records carrying no origin of their own were written by the agent they describe. Valid means internally consistent; it is not evidence that the run went this way.`
          : `Schema ${header.version}, origin: self-reported — written by the agent it describes. Valid means internally consistent; it is not evidence that the run went this way.`;
      default:
        return `Schema ${header.version}, origin: unrecorded — see the MALFORMED finding on the header.`;
    }
  })();
  if (counts === null) return sentence;
  // A partition, printed as one: the three add up to every record the
  // validator could read APART FROM THE HEADER, so a tier cannot go missing
  // between them. Not the `N record(s) read` number printed above, which
  // counts the header too — the difference is exactly one, and claiming
  // otherwise would imply some tier owns the header.
  return `${sentence}\nProvenance: ${provenanceCounts(counts)}.`;
}

/**
 * The v0.6 ledger counters, without a label: `validate` counts one journal
 * and `survey` counts a subset of many, so each writes its own denominator
 * around this and the numbers themselves are written once.
 *
 * "finding record(s)", never "finding(s)": the summary already counts the
 * validator's own findings, and two different numbers under one word is how a
 * reader learns to trust neither.
 */
function ledgerCounts(counts: LedgerCounts): string {
  return `${counts.stages} stage(s), ${counts.findings} finding record(s), ${counts.resolutions} resolution(s), ${counts.checks} check(s), ${counts.decisions} decision(s), ${counts.prompts} prompt(s)`;
}

/**
 * The v0.6 provenance partition, same rule. `unattributed` is named rather
 * than folded into `hooks` — that fold is exactly the flattering default
 * per-record origin exists to remove.
 */
function provenanceCounts(counts: ProvenanceCounts): string {
  return `${counts.hooks} hook-tier, ${counts.selfReported} self-reported, ${counts.unattributed} unattributed`;
}

/* -------------------------------------------------------------------------
 * `witness report`
 * ---------------------------------------------------------------------- */

const REPORT_USAGE =
  "usage: nullius witness report <base>..<head> | <sha> [--bundle <path>] [--format md|json] [--config <path>] [--pr-body <path>]";

/** Where an envelope lives when `--bundle` was not given. */
const BUNDLE_DIR = "nullius.runs";

/**
 * The default bundle path.
 *
 * Discovery rather than naming. `witness bundle`'s default file name is
 * `<branch-slug>.json`, and re-deriving that here would put a second copy of
 * the kit's slug rule in the kernel — a rule that can drift, on the wrong side
 * of a dependency that runs kit → kernel and never back. So the verb looks in
 * the directory instead: one envelope there is unambiguous, several is a
 * question only the caller can answer, and none is an absence the report
 * renders rather than an error.
 */
function defaultBundlePath(): { path: string; ambiguous: string[] } {
  let entries: string[];
  try {
    entries = globSync(join(BUNDLE_DIR, "*.json")).sort();
  } catch {
    entries = [];
  }
  if (entries.length === 1) return { path: entries[0] as string, ambiguous: [] };
  return { path: `${BUNDLE_DIR}/`, ambiguous: entries };
}

/**
 * The documents the code-verified tier re-checks: the range's changed files
 * that this project calls documents, plus the PR body when one was handed in.
 *
 * `config.docs` is the project's own answer to "what is a document here", so
 * it is used when it exists. Without it the fallback is markdown, which is
 * what every anchored document in this repository and in the spec is.
 */
function reportDocuments(
  changed: readonly string[],
  config: ClaimsConfig,
  prBody: string | undefined,
): string[] {
  const globs = config.docs ?? [];
  const excluded = config.exclude ?? [];
  const docs = changed.filter((path) => {
    if (excluded.some((pattern) => globMatches(pattern, path))) return false;
    if (globs.length > 0) return globs.some((pattern) => globMatches(pattern, path));
    return path.endsWith(".md");
  });
  if (prBody !== undefined) docs.push(prBody);
  // Deleted paths are in the diff and not on disk. A checker cannot re-read a
  // file that is not there, and reporting it as unreadable would be a finding
  // about the range rather than about a document.
  return [...new Set(docs)].filter((path) => existsSync(path)).sort();
}

function runWitnessReport(args: WitnessArgs): number {
  const spec = args.operands[1];
  if (spec === undefined || args.operands.length > 2) {
    console.error(REPORT_USAGE);
    return 2;
  }

  const parsed = parseRange(spec);
  if ("error" in parsed) {
    console.error(`${parsed.error}\n\n${REPORT_USAGE}`);
    return 2;
  }

  let config: ClaimsConfig;
  try {
    config = loadConfig(args.config);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }

  if (args.prBody !== undefined && !existsSync(args.prBody)) {
    console.error(`no such PR body file: ${args.prBody}`);
    return 2;
  }

  // --- The envelope. Missing is an absence the report renders; present and
  //     unreadable is exit 2, because a bundle nobody can parse is input this
  //     command was handed and could not use.
  const discovered = args.bundle === undefined ? defaultBundlePath() : null;
  const bundlePath = args.bundle ?? (discovered as { path: string }).path;
  let bundle: RunBundle | null = null;
  if (existsSync(bundlePath) && !bundlePath.endsWith("/")) {
    let text: string;
    try {
      text = readFileSync(bundlePath, "utf8");
    } catch (error) {
      console.error(`could not read the bundle at ${bundlePath}: ${(error as Error).message}`);
      return 2;
    }
    const read = parseBundle(text);
    if ("error" in read) {
      console.error(`the bundle at ${bundlePath} is not a witness bundle: ${read.error}`);
      return 2;
    }
    bundle = read;
  }
  if (discovered !== null && discovered.ambiguous.length > 1) {
    console.error(
      `note: ${String(discovered.ambiguous.length)} envelopes in ${BUNDLE_DIR}/ — name one with --bundle <path>`,
    );
  }

  // --- Every bundled journal is re-validated BEFORE any count is taken from
  //     it. `buildRunReport` reads these reports and never the raw journal for
  //     a count, which is what makes that ordering a property rather than a
  //     habit.
  const journalReports = (bundle?.journals ?? []).map((journal) => ({
    session: journal.session,
    report: validateJournal(reconstructJournal(journal.lines)),
  }));

  // --- git
  const root = process.cwd();
  const commits = readRangeCommits(parsed, root);
  const deps = gitOracleDeps(parsed, root, null);
  const diff = deps.diff();
  const changedFiles = diff === null ? [] : [...new Set(diff.map((entry) => entry.path))].sort();

  // --- The code-verified tier's anchor check. Collected here, exactly as
  //     `check` collects it, and rendered rather than gated: `exitCode` is
  //     never consulted.
  const docs = reportDocuments(changedFiles, config, args.prBody);
  // The warning is not decoration: `loadActiveCanary` returns a null entry with
  // one for an unparseable registry, an invalid entry, and an unsafe path, and
  // discarding it made the report say "no canary is registered" about a
  // registry it could not open.
  const { entry: activeCanary, warning: canaryWarning } = loadActiveCanary(root);
  let checkRun: CheckReport | null = null;
  let checkUnavailable: string | undefined;
  if (docs.length === 0) {
    checkUnavailable =
      diff === null
        ? "git could not be read for this range, so no document was checked"
        : "no document in this range matched the project's `docs` globs";
  } else {
    const checkArgs: CheckArgs = {
      kind: "check",
      globs: [],
      configPath: args.config,
      requireMarkers: false,
      format: "json",
      linkBase: undefined,
      probing: false,
      fix: false,
      stamp: false,
      references: config.references === true,
    };
    const options: CheckOptions = {};
    if (config.moments !== undefined) options.moments = config.moments;
    if (config.ciCaughtMoments !== undefined) options.ciCaughtMoments = config.ciCaughtMoments;
    if (config.driftWindow !== undefined) options.driftWindow = config.driftWindow;
    if (config.minAnchorChars !== undefined) options.minAnchorChars = config.minAnchorChars;
    if (config.relaxedControl !== undefined) options.relaxedControl = config.relaxedControl;
    const checkDeps: CheckDeps = {
      readFileLines: fileLinesReader(),
      readFileAtRev: revFileReader(),
      isShallowRepository: onceShallow(),
      runSearch: searchRunner(undefined, config.searchTimeoutMs),
    };
    checkRun = buildReport(
      collectCheck(docs, checkArgs, checkDeps, options, activeCanary, null),
    );
  }

  // --- `checkOracles` directly, never through `runOracle`, which exits 2 on an
  //     unconfigured project. An unconfigured project is a row that reads *not
  //     configured*, which is a thing to render rather than a reason to stop.
  const oracleReport = checkOracles(config.oracles, deps, { journalProvided: false });

  const report = buildRunReport({
    range: { spec, base: parsed.base, head: parsed.head },
    bundle,
    bundlePath,
    commits: "error" in commits ? [] : commits,
    ...("error" in commits ? { commitsUnreadable: commits.error } : {}),
    changedFiles,
    checkRun,
    ...(checkUnavailable === undefined ? {} : { checkUnavailable }),
    oracleReport,
    journalReports,
    canary: activeCanary,
    ...(canaryWarning === undefined ? {} : { canaryUnreadable: canaryWarning }),
  });

  process.stdout.write(
    args.format === "json" ? renderRunReportJson(report) : `${renderMarkdown(report)}\n`,
  );

  // Decision 13: a report was produced, so the verb exits 0. It renders three
  // checks that each already gate in CI on their own; minting a fourth verdict
  // here would be a fourth place for pass and fail to disagree.
  return 0;
}

function runWiring(args: WiringArgs): number {
  if (!existsSync(args.root)) {
    console.error(`no such directory: ${args.root}`);
    return 2;
  }

  const artifacts = scanHarnessRoot(args.root);
  if (artifacts.length === 0) {
    console.error(
      `no harness artifacts under ${args.root} — expected .claude/agents, .claude/skills, .claude/rules, .claude/commands, or a hooks JSON file`,
    );
    return 2;
  }

  const report = checkWiring(artifacts, fsWiringDeps(args.root));

  let failures = 0;
  let advisories = 0;
  for (const finding of report.findings) {
    const line = `${finding.verdict.toUpperCase().padEnd(20)} ${finding.artifact}:${finding.line}  ${finding.subject}`;
    if (isWiringFailure(finding.verdict)) {
      failures += 1;
      console.error(line);
      console.error(`                     ! ${finding.detail}`);
    } else {
      advisories += 1;
      console.log(line);
      console.log(`                     ~ ${finding.detail}`);
    }
  }

  console.log("");
  console.log(
    `${report.artifacts} artifact(s) scanned, ${report.references} declared reference(s) checked.`,
  );

  // Four summary states, each its own sentence: a clean run, an
  // advisory-only run, a failing run, and a run that checked nothing must not
  // read alike. Every finding above is either a hard failure or a
  // `loose-reference` advisory — the checker never emits an `ok` finding — so
  // `failures` and `advisories` together account for every line printed, and
  // a run that stayed silent about a dozen advisories would look identical to
  // one that found nothing. Separately, `references === 0` means no
  // `dispatches`, `skills`, `reads`, `applies_to`, or hook `command` was ever
  // examined — "every declared reference resolves" is technically true of an
  // empty set, but it is the sentence a human skims and CI reads only the
  // exit code, so a scan that checked nothing must not say the word
  // "resolves" at all.
  if (failures > 0) {
    console.error("");
    console.error(
      `${failures} unresolved reference(s) — each one is an instruction addressed to something that is not there.`,
    );
    if (advisories > 0) {
      console.error(
        `${advisories} additional advisory loose-reference finding(s) above — not counted toward this failure.`,
      );
    }
    return 1;
  }

  if (report.references === 0) {
    console.log(
      "No declared references were found to check — this is not the same as everything resolving.",
    );
    if (advisories > 0) {
      console.log(
        `${advisories} advisory loose-reference finding(s) above — unresolvable prose paths, not declared references.`,
      );
    }
    return 0;
  }

  if (advisories > 0) {
    console.log(
      `Every declared reference resolves. ${advisories} advisory loose-reference finding(s) above — unresolvable prose paths, not declared references, so the run still passes.`,
    );
    return 0;
  }

  console.log("Every declared reference resolves. No advisories.");
  return 0;
}

/**
 * `rules select` (deterministic selection, no model) and `rules check`
 * (verify every rule's header and incident anchor) — the kernel half of
 * `add-rules-compliance`. Both scan `.claude/rules/*.md` under `args.root`
 * via `scanRules`, then hand the results to the pure functions in `rules.ts`.
 */
/**
 * `nullius oracle <range>` — did anything that grades this project get weaker,
 * and did anybody say why?
 *
 * The pass line states the limit rather than implying a broader one: the
 * verdict certifies that a reason was recorded, never that the reason is good.
 */
function runOracle(args: OracleArgs): number {
  const parsed = parseRange(args.range);
  if ("error" in parsed) {
    console.error(parsed.error);
    return 2;
  }

  let config: ClaimsConfig;
  try {
    config = loadConfig(args.config);
  } catch (err) {
    console.error((err as Error).message);
    return 2;
  }

  let journal: string | null = null;
  if (args.journal !== undefined) {
    if (!existsSync(args.journal)) {
      console.error(`no such journal: ${args.journal}`);
      return 2;
    }
    journal = readFileSync(args.journal, "utf8");
  }

  const deps = gitOracleDeps(parsed, process.cwd(), journal);
  const report = checkOracles(config.oracles, deps, {
    journalProvided: args.journal !== undefined,
  });

  // An unconfigured project is told, never reassured. A config that matches
  // nothing must not be able to say "no oracle changed".
  if (report.unconfigured) {
    console.error(
      "no `oracles` declared in nullius.config.json — this run checked nothing.\n" +
        "  An unconfigured project and a project whose oracle held still are different\n" +
        "  facts, and only one of them is evidence. Declare what grades this project:\n" +
        '  {"oracles": [{"glob": "test/**/*.test.ts", "weakening": "\\\\bexpect\\\\("}]}',
    );
    return 2;
  }

  for (const glob of report.weakeningUnchecked) {
    console.error(
      `note: '${glob}' declares no \`weakening\` pattern, so \`weakened\` went unchecked for it`,
    );
  }

  // An absent journal is the same species of silent zero as an absent config:
  // nothing can be discharged, and a clean run would otherwise read as "every
  // change was accounted for".
  if (report.journalAbsent) {
    console.error(
      "note: no --journal given, so no justification could discharge anything and\n" +
        "  `malformed-justification` was unreachable",
    );
  }

  for (const finding of report.findings) {
    const label = finding.verdict.toUpperCase();
    const where =
      finding.record === undefined
        ? `${finding.subject}${finding.change === undefined ? "" : ` (${finding.change})`}`
        : `${finding.subject}:${finding.record}`;
    const stream = isOracleFailure(finding.verdict) ? console.error : console.log;
    stream(`${label.padEnd(26)} ${where}`);
    stream(`${" ".repeat(26)} ! ${finding.detail}`);
  }

  for (const entry of report.justified) {
    console.log(`OK                         ${entry.path} (${entry.change}) — justified`);
  }

  for (const path of report.advisory) {
    console.log(`advisory                   ${path}`);
  }

  // Reported after the findings, not instead of them. An earlier version
  // returned here first, so a run with one unreadable file and a real
  // unjustified change printed only the incompleteness notice and threw the
  // finding away — a correct exit code delivered by discarding the thing the
  // reader needed.
  if (report.unreadable.length > 0) {
    console.error(
      "\ngit could not be read for this range, so this run checked less than it appears to:",
    );
    for (const reason of report.unreadable) console.error(`  ! ${reason}`);
    console.error(
      "  Refusing to report a clean result from an incomplete read; anything above is partial.",
    );
    return 2;
  }

  const hard = report.findings.filter((f) => isOracleFailure(f.verdict)).length;
  const soft = report.findings.length - hard;

  console.log(
    `\n${report.findings.length} finding(s): ${hard} failing, ${soft} advisory; ` +
      `${report.justified.length} justified, ${report.advisory.length} other change(s).`,
  );
  console.log(
    "This certifies that a reason was recorded, never that the reason is good.",
  );

  if (hard > 0) return 1;
  if (args.strict && soft > 0) return 1;
  return 0;
}

function runRules(args: RulesArgs): number {
  if (!existsSync(args.root)) {
    console.error(`no such directory: ${args.root}`);
    return 2;
  }

  const files = scanRules(args.root);

  if (args.sub === "select") {
    const result = selectRules(files, args.paths);

    if (args.emitBrief !== undefined) {
      const wanted = args.emitBrief;
      const selection = result.selected.find((rule) => rule.id === wanted);
      if (selection === undefined) {
        console.error(
          `no rule '${wanted}' selected for --paths ${args.paths.join(" ")} — run \`nullius rules select --paths ${args.paths.join(" ")}\` for the list`,
        );
        return 2;
      }
      const file = files.find((candidate) => candidate.path === selection.path);
      // `selection` came out of `selectRules(files, ...)` above, so a
      // matching entry in `files` always exists and its header always
      // reparses `ok` — both scans read the same in-memory `files`, not two
      // separate directory reads that could have drifted between calls.
      const header = file === undefined ? null : parseRuleHeader(file.content, file.path);
      if (file === undefined || header === null || header.verdict !== "ok") {
        console.error(`internal error: selected rule '${wanted}' has no readable header`);
        return 2;
      }
      const body = file.content.split("\n").slice(header.bodyLine - 1).join("\n").trim();
      // Deliberately the ONLY thing on stdout: the brief is piped straight
      // into an agent, and anything else printed here is context the rule
      // was supposed to be starved of.
      console.log(buildComplianceBrief({ id: header.id, text: body }, args.paths));
      return 0;
    }

    for (const rule of result.selected) {
      console.log(rule.id);
    }
    console.log("");
    console.log(
      `${result.selected.length} rule(s) selected, ${result.excludedCount} excluded — a selection that silently narrows is the failure this verb exists to prevent.`,
    );
    return 0;
  }

  // args.sub === "check"
  if (files.length === 0) {
    console.error(`no rule files under ${args.root} — expected .claude/rules/*.md`);
    return 2;
  }

  const deps = {
    readFileLines: fileLinesReader(args.root),
    readFileAtRev: revFileReader(args.root),
    isShallowRepository: onceShallow(args.root),
    runSearch: searchRunner(args.root),
  };

  let failures = 0;
  let advisories = 0;
  for (const file of files) {
    const result = checkRule(file, deps);
    const line = `${result.verdict.toUpperCase().padEnd(22)} ${result.path}  ${result.id ?? "(no id)"}`;
    if (isRuleFailure(result.verdict)) {
      failures += 1;
      console.error(line);
      console.error(`                       ! ${result.detail}`);
    } else {
      if (result.verdict !== "ok") advisories += 1;
      console.log(line);
      if (result.detail.length > 0) console.log(`                       ~ ${result.detail}`);
    }
  }

  console.log("");
  console.log(`${files.length} rule(s) scanned.`);

  if (failures > 0) {
    console.error("");
    console.error(
      `${failures} malformed rule header(s) — an unknown key, a missing id, or an invalid severity.`,
    );
    return 1;
  }

  if (advisories > 0) {
    console.log(
      `${advisories} advisory finding(s) above (ungrounded or rotted rules) — not counted toward this failure.`,
    );
  }

  console.log("Every rule header parses. No hard failures.");
  return 0;
}

function runCheck(args: CheckArgs): number {
  let config: ClaimsConfig;
  try {
    config = loadConfig(args.configPath);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }

  const globs = args.globs.length > 0 ? args.globs : (config.docs ?? []);
  if (globs.length === 0) {
    console.error(
      `no documents to check — pass globs or set "docs" in ${DEFAULT_CONFIG_PATH}\n\n${USAGE}`,
    );
    return 2;
  }

  // `exclude` entries are globs matched against the full repo-relative path.
  // Matching on basename alone silently excluded same-named files in unrelated
  // directories — a checker that quietly checks less than you configured is
  // the failure mode the config module exists to prevent.
  const ignore = config.exclude ?? [];
  const docs = [
    ...new Set(globs.flatMap((pattern) => globSync(pattern, { ignore }))),
  ].sort();

  if (docs.length === 0) {
    const message = `no files matched: ${globs.join(" ")}`;
    console.error(message);
    // stdout is still one JSON document under --format json: an empty run,
    // with the diagnostic that explains the exit code. A consumer piping to
    // jq must never see a parse error on a legitimate result.
    if (args.format === "json") {
      // Nothing matched, so nothing was anchored: under --require-markers that
      // is the floor failing, and the report says so in its own field.
      const empty = { ...summarize([], args.requireMarkers), markerFloorFailed: args.requireMarkers };
      process.stdout.write(renderJson(empty, [message]));
    }
    return args.requireMarkers ? 1 : 0;
  }

  const options: CheckOptions = {};
  if (config.moments !== undefined) options.moments = config.moments;
  if (config.ciCaughtMoments !== undefined) {
    options.ciCaughtMoments = config.ciCaughtMoments;
  }
  if (config.driftWindow !== undefined) {
    options.driftWindow = config.driftWindow;
  }
  if (config.minAnchorChars !== undefined) {
    options.minAnchorChars = config.minAnchorChars;
  }
  if (config.relaxedControl !== undefined) {
    options.relaxedControl = config.relaxedControl;
  }

  const deps = {
    readFileLines: fileLinesReader(),
    // Only consulted by `path:line@rev` anchors; an unstamped anchor never
    // shells out to git.
    readFileAtRev: revFileReader(),
    // Decides whether an unresolvable commit may soften a FAILING verdict.
    // Consulted only on that branch, so a run with no stamps never spawns it.
    isShallowRepository: onceShallow(),
    runSearch: searchRunner(undefined, config.searchTimeoutMs),
  };

  // A stamp is a claim about a commit, so HEAD is resolved once, up front, and
  // no document is read — let alone written — when there is no commit to
  // claim. Resolved after the glob so an empty match keeps its own exit code.
  let head: string | null = null;
  if (args.stamp) {
    head = headRev();
    if (head === null) {
      console.error(
        "cannot stamp: HEAD could not be resolved — not a git repository, or git is unavailable",
      );
      return 2;
    }
  }

  // The canary merge guard: registry content is untrusted and read once; the
  // guard never opens a file — it only inspects documents already matched.
  const { entry: activeCanary, warning: canaryWarning } = loadActiveCanary(
    process.cwd(),
  );

  // The flag and the config key are one switch; either turns it on.
  const effective: CheckArgs = {
    ...args,
    references: args.references || config.references === true,
  };
  const run = collectCheck(docs, effective, deps, options, activeCanary, head);

  // An unreadable registry fails closed below; the JSON report must carry the
  // same reason, so it is known before the document is written.
  const registryFailure =
    canaryWarning === undefined
      ? []
      : [
          canaryWarning,
          "canary state cannot be determined — restore or delete .git/nullius/canaries.json, then re-run",
        ];

  if (args.format === "json") {
    // stdout is the document and nothing else. Every diagnostic below keeps
    // its stream, and the exit code is the same expression human mode uses.
    process.stdout.write(renderJson(run, registryFailure));
  } else if (args.format === "card") {
    // The same document `--format json` emits, rendered for a human to read in
    // a pull-request comment. Built from the report rather than from `run` so
    // that the card and the JSON cannot disagree about what was checked.
    const report = buildReport(run);
    if (registryFailure.length > 0) report.diagnostics = [...registryFailure];
    process.stdout.write(
      `${renderCard(report, args.linkBase === undefined ? {} : { linkBase: args.linkBase })}\n`,
    );
  } else {
    renderHumanDocuments(run);
  }

  if (canaryWarning !== undefined) {
    // Fail closed: an unreadable registry means canary state is unknown, and
    // a guard that silently stands down is the failure mode this tool exists
    // to prevent. Advisory would collapse "guarded" and "unguarded" again.
    for (const line of registryFailure) console.error(line);
    return 1;
  }

  if (activeCanary !== null) {
    const matched = docs.some(
      (doc) => normalizeRepoPath(doc) === activeCanary.doc,
    );
    if (!matched) {
      console.error(
        "warning: the registered canary points at a document outside the matched set — not read; run `canary clear` if it is stale",
      );
    } else if (!run.guardFired && !args.probing) {
      console.error(
        "warning: the registered canary is no longer present in the document it names — stale registry; delete .git/nullius/canaries.json after restoring the document",
      );
    }
  }

  if (args.format === "human") renderHumanSummary(run);
  return exitCode(run);
}

/**
 * The collect phase: reads, parses and verifies every matched document,
 * applies any `--fix` / `--stamp` rewrites, and returns the one structure
 * both renderers and the exit code read. The reads and writes ARE the check,
 * so they belong here; printing does not, and none happens.
 */
function collectCheck(
  docs: readonly string[],
  args: CheckArgs,
  deps: CheckDeps,
  options: CheckOptions,
  activeCanary: CanaryEntry | null,
  head: string | null,
): CheckRun {
  const documents: CheckedDocument[] = [];

  for (const doc of docs) {
    const content = readFileSync(doc, "utf8");
    const lines = content.split("\n").length;
    const claims = parseClaims(doc, content, { references: args.references });
    const results = checkClaims(claims, deps, options);
    const guard =
      activeCanary !== null && !args.probing
        ? canaryGuardResult(normalizeRepoPath(doc), content, activeCanary)
        : null;

    // Rewrites are planned from the parsed results, never the guard: the
    // canary is not a marker and must not reach the planner. The exit code
    // is counted from these same pre-rewrite verdicts.
    let plan: RewritePlan | null = null;
    if (args.fix || head !== null) {
      const rev = head;
      plan = planRewrites(content, results, {
        fix: args.fix,
        stamp:
          rev === null
            ? null
            : { rev, verify: (claim) => verifyAtRev(claim, rev, deps, options) },
      });
      if (plan.applied.length > 0) writeAtomically(doc, plan.content);
    }

    documents.push({ doc, lines, claims, results, guard, plan });
  }

  // Asked only when something went unhonoured, and memoised by `onceShallow`
  // either way — so a run with no stamps, or one whose every stamp was read,
  // still never spawns git for this. The probe answers three ways and all
  // three are kept: `null` is "could not ask", which is not the same as
  // "full" and must not be reported as either remedy.
  const anyUnhonoured = documents.some((document) =>
    allResults(document).some((result) => result.stampUnhonoured === true),
  );
  const cloneHistory: CloneHistory = !anyUnhonoured
    ? "not-asked"
    : ((shallow) => (shallow === true ? "shallow" : shallow === false ? "full" : "unknown"))(
        deps.isShallowRepository?.() ?? null,
      );

  return summarize(documents, args.requireMarkers, cloneHistory);
}

/** Human renderer, first half: one block per document that had anything to say. */
function renderHumanDocuments(run: CheckRun): void {
  for (const document of run.documents) {
    const results = allResults(document);
    if (results.length === 0) continue;

    console.log(
      `--- ${document.doc} — ${anchorCount(document)} anchor(s)${referenceSuffix(document)} / ${document.lines} lines`,
    );
    report(results);
    // AFTER the verdict report for the document, so the run reads "here is
    // what was found; here is what was changed".
    if (document.plan !== null) reportRewrites(document.doc, document.plan);
  }
}

/** `, N reference(s)` for a document that had any; empty otherwise, so a run without --references prints what it always did. */
function referenceSuffix(document: CheckedDocument): string {
  const references = document.results.length - anchorCount(document);
  return references === 0 ? "" : `, ${references} reference(s)`;
}

/** Human renderer, second half: density, counts, and the closing verdict. */
function renderHumanSummary(run: CheckRun): void {
  const { documents, unanchored } = run;

  // Anchor density is reported, never judged: the checker cannot know how
  // many claims a document OUGHT to carry, but a long document with zero
  // anchors should be visible at a glance, not silently skipped.
  if (unanchored.length > 0) {
    console.log("");
    console.log(`No anchors (${unanchored.length} document(s)):`);
    for (const entry of unanchored) {
      console.log(`  ${entry.doc} (${entry.lines} lines)`);
    }
  }

  console.log("");
  console.log(
    `${documents.length - unanchored.length} of ${documents.length} matched document(s) carry grounding markers.`,
  );
  // Presence and absence are counted apart because they are not the same
  // evidence. A presence anchor made the author open a file; an absence anchor
  // made them run one search. A proposal resting entirely on absence claims
  // should be visible as such at a glance.
  if (run.checked > 0) {
    console.log(
      `${run.presenceAnchors} presence anchor(s), ${run.absenceAnchors} search anchor(s).`,
    );
  }
  // Counted apart, and said to be what they are: a reference that resolved
  // establishes that a line exists, never what is on it.
  if (run.references > 0) {
    console.log(
      `${run.references} plain reference(s) checked — file and line exist; nothing was quoted, so nothing more is established.`,
    );
  }

  if (run.markerFloorFailed) {
    console.error("");
    console.error(
      `${unanchored.length} document(s) carry no grounding markers — under --require-markers a document with no citations is not a pass.`,
    );
    for (const entry of unanchored) {
      console.error(`  ${entry.doc} (${entry.lines} lines)`);
    }
  }

  // Both failure modes are reported: a run can breach the marker floor AND
  // carry unverified claims, and silently dropping one of the two summaries
  // hides work the author still has to do.
  if (run.failures > 0) {
    console.error("");
    console.error(`${run.failures} unverified claim(s).`);
    console.error(
      'Open the cited file and correct the claim, or move it to "Open questions".',
    );
  }

  if (exitCode(run) !== 0) console.error(`See ${SPEC_URL}.`);

  // The funnel REPLACES the closing line rather than following it: on a
  // zero-marker run "All 0 grounding marker(s) verified." reads as a pass on
  // a repository the tool has not examined. It prints on stdout whatever the
  // exit code — under --require-markers the floor's stderr block above says
  // why the run failed; this says what to do about it.
  // A stamp the run could not read means the anchor's hard gate — "this text
  // was in this file at that commit" — did not run. Saying "all verified"
  // after that asserts more than the run established, so the sentence changes
  // rather than gaining a caveat: appending the count after the word
  // `verified` leaves the false claim standing and asks the reader to subtract.
  const unhonoured = unhonouredStampsLine(buildReport(run).summary);

  if (run.next !== null) {
    console.log(`next: ${run.next}`);
  } else if (exitCode(run) === 0) {
    console.log(
      unhonoured === null
        ? `All ${run.checked} grounding marker(s) verified.`
        : `${String(run.checked - run.stampsUnhonoured)} of ${String(run.checked)} grounding marker(s) fully verified.`,
    );
  }

  // Printed whatever the exit code and whatever the funnel did: the fact that a
  // stamp went unread is true of the run either way, and is exactly the fact a
  // reader of a green run has no other way to learn.
  if (unhonoured !== null) console.log(unhonoured);
}

/**
 * The probe lifecycle. Every subcommand except `plant` fails closed on an
 * unreadable registry: "no active canary" would be a fabricated attestation
 * about the state of the machinery being probed.
 */
function runCanary(args: CanaryArgs): number {
  const [sub, operand, ...extra] = args.operands;
  const root = process.cwd();

  if (sub === "plant") {
    if (operand === undefined || extra.length > 0) {
      console.error("usage: nullius canary plant <doc>");
      return 2;
    }
    try {
      const entry = plantCanary(root, operand);
      console.log(`planted ${describeCanary(entry, { reveal: true })}`);
      console.log(
        "registry: .git/nullius/canaries.json (per-clone, never committed)",
      );
      console.log(
        "run your review, then `nullius canary verify <report>`; `check` will fail CANARY-PRESENT until cleared (suppress with --probing)",
      );
      return 0;
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      return 1;
    }
  }

  if (sub !== "verify" && sub !== "status" && sub !== "clear") {
    console.error(
      `usage: nullius canary <plant|verify|status|clear>\n\n${USAGE}`,
    );
    return 2;
  }

  const { entry, warning } = loadActiveCanary(root);
  if (warning !== undefined) {
    console.error(warning);
    console.error(
      "canary state cannot be determined — restore or delete .git/nullius/canaries.json, then re-run",
    );
    return 2;
  }

  if (sub === "verify") {
    if (operand === undefined || extra.length > 0) {
      console.error("usage: nullius canary verify <report-file>");
      return 2;
    }
    if (entry === null) {
      console.error("no active canary — plant one first");
      return 2;
    }
    // A read failure must not exit 1 — that code means CANARY-MISSED, and a
    // missing report file is not evidence that the review missed anything.
    let reportText: string;
    try {
      reportText = readFileSync(operand, "utf8");
    } catch (error) {
      console.error(
        `could not read ${operand}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return 2;
    }
    const outcome = verifyCanary(reportText, entry);
    if (outcome === "tainted") {
      console.log(
        "CANARY-TAINTED — the review output references the probe machinery; the probe is invalid, not caught",
      );
      return 3;
    }
    if (outcome === "caught") {
      console.log("CANARY-CAUGHT — the review flagged the planted claim");
      return 0;
    }
    console.log(
      "CANARY-MISSED — nothing in the review references the planted claim",
    );
    return 1;
  }

  if (sub === "status") {
    if (entry === null) {
      console.log("no active canary");
      return 0;
    }
    console.log(
      `active canary (${describeCanary(entry)})`,
    );
    return 1;
  }

  if (entry === null) {
    console.log("no active canary — nothing to clear");
    return 0;
  }
  try {
    clearCanary(root, entry);
    console.log(`cleared (${describeCanary(entry)})`);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

function main(): number {
  let command;
  try {
    command = parseCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    // A parse error prints its own sentence and the usage, because the two
    // together are what tell someone which of the two they got wrong.
    if (error instanceof CliError) console.error(`\n${USAGE}`);
    return 2;
  }

  switch (command.kind) {
    case "version":
      console.log(packageVersion());
      return 0;
    case "help":
      console.log(helpFor(command.command));
      // No arguments is not the same request as `--help`, and the exit code
      // is where the difference is visible to a script.
      return command.requested ? 0 : 2;
    case "demo":
      return runDemo();
    case "check":
      return runCheck(command);
    case "witness":
      return runWitness(command);
    case "wiring":
      return runWiring(command);
    case "rules":
      return runRules(command);
    case "oracle":
      return runOracle(command);
    case "canary":
      return runCanary(command);
    case "audit":
      if (command.viaAlias) {
        // Kept working so a pinned pipeline does not break; the name moved
        // because "find evidence for this document" is one mode of auditing,
        // and the confirmation-shaped one at that.
        console.error(
          "note: `eager-prompt` is now `audit <doc> --propose`; the old name still works.",
        );
      }
      return runAudit(command);
  }
}

process.exit(main());
