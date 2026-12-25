import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseConfig } from "@nullius-inverba/claims";
import { describe, expect, it } from "vitest";

import { detect, detectHarness, mayWriteHooks } from "./detect";
import { findProfile, PROFILE_NAMES } from "./profiles";
import {
  applyPlan,
  buildPlan,
  POINTER_LINE,
  PR_TEMPLATE_POINTER_LINE,
  renderConfig,
  renderKitConfig,
  renderWorkflow,
} from "./render";

function scratch(): string {
  return mkdtempSync(join(tmpdir(), "nullius-init-"));
}

function plan(root: string, profileName = "specs") {
  const profile = findProfile(profileName);
  if (profile === null) throw new Error(`no profile ${profileName}`);
  return buildPlan({
    root,
    profile,
    kitVersion: "0.0.0-test",
    actionRef: "armanfatemi/nullius/action@v1",
    hookPolicy: mayWriteHooks(detectHarness(root)),
  });
}

describe("detection", () => {
  it("picks specs when openspec/ is present", () => {
    const root = scratch();
    mkdirSync(join(root, "openspec"));

    expect(detect(root).suggestedProfile).toBe("specs");
  });

  it("picks prs for a docs/ repo with no openspec/", () => {
    const root = scratch();
    mkdirSync(join(root, "docs"));

    expect(detect(root).suggestedProfile).toBe("prs");
  });

  it("falls back to plans, the smallest useful start", () => {
    expect(detect(scratch()).suggestedProfile).toBe("plans");
  });

  it("carries the reason, so the choice is auditable", () => {
    const root = scratch();
    mkdirSync(join(root, "openspec"));

    expect(detect(root).reason).toContain("openspec/");
  });
});

describe("plugin deference — one delivery mechanism per artifact", () => {
  it("never writes hooks on Claude Code, plugin or not", () => {
    const root = scratch();
    mkdirSync(join(root, ".claude"));

    expect(mayWriteHooks(detectHarness(root)).allowed).toBe(false);
  });

  it("detects an enabled plugin regardless of the marketplace it came from", () => {
    // `nullius@nullius` locally, `nullius@some-marketplace` elsewhere. Keying
    // on the whole string would miss real installs.
    for (const key of ["nullius", "nullius@nullius", "nullius@armanfatemi"]) {
      const root = scratch();
      mkdirSync(join(root, ".claude"));
      writeFileSync(
        join(root, ".claude", "settings.json"),
        JSON.stringify({ enabledPlugins: { [key]: true } }),
      );

      expect(detectHarness(root).pluginEnabled).toBe(true);
    }
  });

  it("treats unreadable settings as unknown, never as absent", () => {
    const root = scratch();
    mkdirSync(join(root, ".claude"));
    writeFileSync(join(root, ".claude", "settings.json"), "{ not json");

    const harness = detectHarness(root);
    expect(harness.settingsUnreadable).toBe(true);
    expect(harness.pluginEnabled).toBe(false);
    expect(mayWriteHooks(harness).reason).toContain("could not be parsed");
  });

  it("says so in the plan rather than omitting hooks silently", () => {
    const root = scratch();
    mkdirSync(join(root, ".claude"));

    expect(plan(root).notes.join(" ")).toContain("No hook entries written");
  });
});

describe("the plan is the unit — dry run and apply share it", () => {
  it("writes nothing until applyPlan is called", () => {
    const root = scratch();
    mkdirSync(join(root, "openspec"));

    const built = plan(root);
    expect(built.files.every((file) => file.disposition === "create")).toBe(true);
    // The plan exists and describes three creates; the directory is still bare.
    expect(() => readFileSync(join(root, "nullius.config.json"), "utf8")).toThrow();
  });

  it("creates every planned file on apply", () => {
    const root = scratch();
    const result = applyPlan(plan(root));

    expect(result.written).toContain("nullius.config.json");
    expect(result.written).toContain("nullius.kit.json");
    expect(result.written).toContain(".github/workflows/claims.yml");
  });
});

describe("idempotency", () => {
  it("re-running changes nothing", () => {
    const root = scratch();
    applyPlan(plan(root));
    const second = applyPlan(plan(root));

    expect(second.written).toEqual([]);
    // Counted from the plan rather than hardcoded, so adding an artifact to a
    // profile does not silently weaken the idempotency claim.
    expect(second.unchanged).toHaveLength(plan(root).files.length);
  });

  it("re-renders a file a user edited, because the kit owns it outright", () => {
    const root = scratch();
    applyPlan(plan(root));
    writeFileSync(join(root, "nullius.config.json"), '{"docs":["nonsense/**"]}\n');

    const second = plan(root);
    const config = second.files.find((file) => file.path === "nullius.config.json");
    expect(config?.disposition).toBe("update");
  });

  it("treats a trailing-whitespace-only difference as unchanged", () => {
    const root = scratch();
    applyPlan(plan(root));
    const path = join(root, "nullius.config.json");
    writeFileSync(path, `${readFileSync(path, "utf8").trimEnd()}\n\n\n`);

    const config = plan(root).files.find((file) => file.path === "nullius.config.json");
    expect(config?.disposition).toBe("unchanged");
  });

  it("recreates a deleted file rather than reporting it current", () => {
    const root = scratch();
    applyPlan(plan(root));
    rmSync(join(root, "nullius.config.json"));

    const replanned = plan(root);
    expect(
      replanned.files.find((file) => file.path === "nullius.config.json")?.disposition,
    ).toBe("create");
    expect(applyPlan(replanned).written).toContain("nullius.config.json");
  });

  it("rewrites a file emptied by hand", () => {
    const root = scratch();
    applyPlan(plan(root));
    writeFileSync(join(root, "nullius.config.json"), "");

    expect(applyPlan(plan(root)).written).toContain("nullius.config.json");
  });
});

describe("what init writes stays readable by the kernel", () => {
  it("emits a config the strict kernel parser accepts", () => {
    const profile = findProfile("specs");
    if (profile === null) throw new Error("no specs profile");

    expect(() => parseConfig(JSON.parse(renderConfig(profile)), "c.json")).not.toThrow();
  });

  /**
   * The predecessor of this test imported the LOCAL parseConfig and claimed it
   * showed "a kernel that predates the reservation must not choke" — which is
   * the one thing it could not show, since the local parser is the one that
   * added the key. init briefly wrote `configVersion`, and every published
   * kernel rejected it.
   *
   * So the property is asserted against the released key set directly, rather
   * than against a parser that moves with this branch.
   */
  it("writes only keys that RELEASED kernels accept", () => {
    const releasedKeys = new Set([
      "docs",
      "exclude",
      "driftWindow",
      "moments",
      "ciCaughtMoments",
    ]);

    for (const name of PROFILE_NAMES) {
      const profile = findProfile(name);
      if (profile === null) throw new Error(`no profile ${name}`);
      for (const key of Object.keys(JSON.parse(renderConfig(profile)) as object)) {
        expect(releasedKeys, `${name} writes '${key}'`).toContain(key);
      }
    }
  });

  it("sets the specs profile's docs glob to openspec", () => {
    const profile = findProfile("specs");
    if (profile === null) throw new Error("no specs profile");

    expect(parseConfig(JSON.parse(renderConfig(profile)), "c.json").docs).toEqual([
      "openspec/**/*.md",
    ]);
  });
});

describe("init does not enable payload capture", () => {
  /**
   * Scoped to `nullius.kit.json` BY NAME, and asserted against the renderer's
   * in-memory output rather than a file on disk. `init` never writes
   * `.claude/settings.json` — the file the harness actually reads env from —
   * so an assertion scoped to THAT file would be vacuously true and would
   * prove nothing about whether init had enabled capture.
   */
  for (const name of PROFILE_NAMES) {
    it(`writes no probe key for the ${name} profile`, () => {
      const profile = findProfile(name);
      if (profile === null) throw new Error(`no profile ${name}`);

      const rendered = renderKitConfig(profile, "0.0.0-test");

      expect(rendered).not.toContain("NULLIUS_WITNESS_PROBE");
      // Not only the current spelling: any key naming a probe at all, so a
      // future addition under a different name is caught by this test too.
      const keys = Object.keys(JSON.parse(rendered) as Record<string, unknown>);
      expect(keys.filter((key) => /probe/i.test(key))).toEqual([]);
    });
  }
});

describe("the generated workflow", () => {
  const profile = findProfile("specs");

  // The old version of this test passed the ref in and asserted the output
  // contained it — true of `(_, ref) => ref`. The real pin is the literal in
  // cli.ts, which is what the CLI-level test below actually exercises.
  it("interpolates whatever ref it is given, and nothing else", () => {
    if (profile === null) throw new Error("no specs profile");

    expect(renderWorkflow(profile, "acme/thing@v9")).toContain("uses: acme/thing@v9");
    expect(renderWorkflow(profile, "acme/thing@v9")).not.toContain("@main");
  });

  it("makes the specs profile's workflow able to FAIL a pull request", () => {
    if (profile === null) throw new Error("no specs profile");

    // The Action defaults strict:false, so without this the "full discipline"
    // profile produces a red PR comment and a green job.
    expect(renderWorkflow(profile, "x@v1")).toMatch(/^\s+strict: true$/m);
  });

  it("says so in the file when a profile's gate is only advisory", () => {
    const prs = findProfile("prs");
    if (prs === null) throw new Error("no prs profile");
    const yaml = renderWorkflow(prs, "x@v1");

    // The advisory NOTE mentions `strict: true` in prose, which is the point —
    // so this has to match the YAML key, not the sentence describing it.
    expect(yaml).not.toMatch(/^\s+strict: true$/m);
    expect(yaml).toContain("Advisory");
    expect(yaml).toContain("strict: true");
  });

  it("sets fetch-depth: 0, without which every rev-stamp degrades silently", () => {
    if (profile === null) throw new Error("no specs profile");

    expect(renderWorkflow(profile, "x@v1")).toContain("fetch-depth: 0");
  });

  it("carries require-markers only for the profile that asks for it", () => {
    const specs = findProfile("specs");
    const plans = findProfile("plans");
    if (specs === null || plans === null) throw new Error("missing profile");

    expect(renderWorkflow(specs, "x@v1")).toContain("require-markers: true");
    expect(renderWorkflow(plans, "x@v1")).not.toContain("require-markers");
  });
});

describe("profiles", () => {
  it("offers exactly the README's three personas", () => {
    expect(PROFILE_NAMES).toEqual(["plans", "prs", "specs"]);
  });

  it("gives every profile a config and kit-config artifact", () => {
    for (const name of PROFILE_NAMES) {
      const profile = findProfile(name);
      const paths = profile?.artifacts.map((artifact) => artifact.path) ?? [];
      expect(paths).toContain("nullius.config.json");
      expect(paths).toContain("nullius.kit.json");
    }
  });

  it("does not put a CI workflow in the plans profile — plan mode is local", () => {
    const paths = findProfile("plans")?.artifacts.map((artifact) => artifact.path) ?? [];

    expect(paths).not.toContain(".github/workflows/claims.yml");
  });
});

describe("the generated workflow is valid YAML for any number of globs", () => {
  it("emits ONE scalar for multiple globs, not a sequence of quoted scalars", () => {
    // `globs: "a" "b"` is not valid YAML. GitHub rejects the whole workflow and
    // reports the run by FILE PATH instead of by `name`, which is a confusing
    // way to learn you have a syntax error — the job simply never runs.
    //
    // The action word-splits this input deliberately, so the list belongs
    // inside the quotes. Latent until now only because every shipped profile
    // declares exactly one glob.
    const twoGlobs = {
      ...(findProfile("specs") ?? (() => { throw new Error("no specs profile"); })()),
      docs: ["openspec/**/*.md", "spec/**/*.md"],
    };

    const line = renderWorkflow(twoGlobs, "o/r@v1")
      .split("\n")
      .find((each) => each.includes("globs:"));

    expect(line).toBeDefined();
    expect(line?.trim()).toBe('globs: "openspec/**/*.md spec/**/*.md"');
    // The failure shape, asserted directly: two quoted scalars separated by a
    // space is what the old join produced.
    expect(line).not.toMatch(/"\s+"/);
  });

  it("still emits a single glob unchanged", () => {
    const profile = findProfile("specs");
    if (profile === null) throw new Error("no specs profile");

    const line = renderWorkflow(profile, "o/r@v1")
      .split("\n")
      .find((each) => each.includes("globs:"));

    expect(line?.trim()).toBe('globs: "openspec/**/*.md"');
  });
});

describe("--run-report threads the config and the workflow together", () => {
  const profile = findProfile("specs");

  it("writes no `runReport` key when the flag is absent", () => {
    if (profile === null) throw new Error("no specs profile");

    const keys = Object.keys(
      JSON.parse(renderKitConfig(profile, "0.0.0-test")) as Record<string, unknown>,
    );
    // Absent rather than `false`. A config listing every default is one where a
    // deliberate choice cannot be told from a rendered one.
    expect(keys).not.toContain("runReport");
  });

  it("writes `runReport: true` only when asked", () => {
    if (profile === null) throw new Error("no specs profile");

    const parsed = JSON.parse(renderKitConfig(profile, "0.0.0-test", true)) as {
      runReport?: unknown;
    };
    expect(parsed.runReport).toBe(true);
  });

  it("emits the workflow input only when asked", () => {
    if (profile === null) throw new Error("no specs profile");

    expect(renderWorkflow(profile, "x@v1")).not.toContain("run-report:");
    expect(renderWorkflow(profile, "x@v1", true)).toMatch(/^\s+run-report: true$/m);
  });

  it("keeps the config and the workflow answering the same way", () => {
    if (profile === null) throw new Error("no specs profile");

    // The pairing is the thing `doctor` checks, so it is asserted here at the
    // point both are produced: one call site decides both, and a change that
    // moved only one of them would pass every test above and fail this one.
    for (const runReport of [false, true]) {
      const config = JSON.parse(renderKitConfig(profile, "0.0.0-test", runReport)) as {
        runReport?: unknown;
      };
      const workflow = renderWorkflow(profile, "x@v1", runReport);
      expect(config.runReport === true).toBe(workflow.includes("run-report: true"));
    }
  });
});

// ---------------------------------------------------------------------------
// Pointer host groups
//
// `POINTER_HOSTS` is a list of GROUPS, not a flat list of hosts. Every group is
// visited; within a group the first host present wins. That distinction is the
// whole feature: a flat list returns on the first host found, so in any
// repository with CLAUDE.md the pull-request-template entry would be
// unreachable and the feature would pass its tests while doing nothing.
// ---------------------------------------------------------------------------

/** Does this filesystem distinguish `a.md` from `A.md`? */
function caseSensitiveFs(root: string): boolean {
  writeFileSync(join(root, "CaseProbe.md"), "x");
  const insensitive = existsSync(join(root, "caseprobe.md"));
  rmSync(join(root, "CaseProbe.md"));
  return !insensitive;
}

const IN_CI = process.env["CI"] === "true" || process.env["CI"] === "1";

function pointerFiles(root: string) {
  return plan(root).files.filter(
    (f) => f.path === "CLAUDE.md" || f.path === "AGENTS.md" || f.path.startsWith(".github/"),
  );
}

describe("pointer host groups", () => {
  it("visits every group: CLAUDE.md and a PR template both get their own sentence", () => {
    const root = scratch();
    writeFileSync(join(root, "CLAUDE.md"), "# Instructions\n");
    mkdirSync(join(root, ".github"), { recursive: true });
    writeFileSync(join(root, ".github/PULL_REQUEST_TEMPLATE.md"), "## What changed\n");

    applyPlan(plan(root));

    const claude = readFileSync(join(root, "CLAUDE.md"), "utf8");
    const template = readFileSync(join(root, ".github/PULL_REQUEST_TEMPLATE.md"), "utf8");

    expect(claude).toContain(POINTER_LINE);
    expect(template).toContain(PR_TEMPLATE_POINTER_LINE);
    // Each group's own sentence, not the other's.
    expect(claude).not.toContain(PR_TEMPLATE_POINTER_LINE);
    expect(template).not.toContain(POINTER_LINE);
  });

  it("takes only the first host WITHIN a group: AGENTS.md is left alone", () => {
    const root = scratch();
    writeFileSync(join(root, "CLAUDE.md"), "# Instructions\n");
    writeFileSync(join(root, "AGENTS.md"), "# Also instructions\n");

    applyPlan(plan(root));

    expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toContain(POINTER_LINE);
    // The load-bearing assertion, though be precise about what it guards.
    // Flattening the two groups into one four-host list would NOT trip this:
    // that still resolves CLAUDE.md first and never touches AGENTS.md. The
    // sibling "visits every group" test is what catches that. This one catches
    // the opposite mutation — splitting CLAUDE.md and AGENTS.md into separate
    // single-host groups, which would annotate both.
    expect(readFileSync(join(root, "AGENTS.md"), "utf8")).not.toContain(POINTER_LINE);
    expect(pointerFiles(root).map((f) => f.path)).not.toContain("AGENTS.md");
  });

  // A repository that uses only Gemini or only Copilot used to get the
  // not-found note and no pointer, so the convention never reached its agent.
  it.each([["GEMINI.md"], [".github/copilot-instructions.md"]])(
    "points %s when it is the only agent-instructions file",
    (host) => {
      const root = scratch();
      mkdirSync(join(root, ".github"), { recursive: true });
      writeFileSync(join(root, host), "# Instructions\n");

      const p = plan(root);
      applyPlan(p);

      expect(readFileSync(join(root, host), "utf8")).toContain(POINTER_LINE);
      expect(p.notes.join(" ")).not.toContain("agent-instructions file");
    },
  );

  it("still prefers AGENTS.md over the later spellings, and annotates only one", () => {
    const root = scratch();
    writeFileSync(join(root, "AGENTS.md"), "# Instructions\n");
    writeFileSync(join(root, "GEMINI.md"), "# Also instructions\n");

    applyPlan(plan(root));

    expect(readFileSync(join(root, "AGENTS.md"), "utf8")).toContain(POINTER_LINE);
    expect(readFileSync(join(root, "GEMINI.md"), "utf8")).not.toContain(POINTER_LINE);
  });

  it("reports a missing group even when another group matched", () => {
    const root = scratch();
    writeFileSync(join(root, "CLAUDE.md"), "# Instructions\n");
    // No PR template. The CLAUDE.md-present half is the point: a fixture with
    // neither host is red pre-change for the wrong reason and would stay green
    // under a reintroduced first-match-wins suppression.
    const p = plan(root);
    applyPlan(p);

    expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toContain(POINTER_LINE);
    expect(p.notes.join(" ")).toContain("pull request template");
    expect(p.notes.join(" ")).toContain(PR_TEMPLATE_POINTER_LINE);
  });

  it("creates nothing when a group has no host present", () => {
    const root = scratch();
    const p = plan(root);
    applyPlan(p);

    expect(existsSync(join(root, "CLAUDE.md"))).toBe(false);
    expect(existsSync(join(root, ".github/PULL_REQUEST_TEMPLATE.md"))).toBe(false);
    expect(p.notes.join(" ")).toContain("agent-instructions file");
    expect(p.notes.join(" ")).toContain("pull request template");
  });

  it("is idempotent: a second run leaves both files byte-identical", () => {
    const root = scratch();
    writeFileSync(join(root, "CLAUDE.md"), "# Instructions\n");
    mkdirSync(join(root, ".github"), { recursive: true });
    writeFileSync(join(root, ".github/PULL_REQUEST_TEMPLATE.md"), "## What changed\n");

    applyPlan(plan(root));
    const afterFirst = {
      claude: readFileSync(join(root, "CLAUDE.md"), "utf8"),
      template: readFileSync(join(root, ".github/PULL_REQUEST_TEMPLATE.md"), "utf8"),
    };

    applyPlan(plan(root));

    expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toBe(afterFirst.claude);
    expect(readFileSync(join(root, ".github/PULL_REQUEST_TEMPLATE.md"), "utf8")).toBe(
      afterFirst.template,
    );
  });

  it("appends at the end and changes no existing byte", () => {
    const root = scratch();
    mkdirSync(join(root, ".github"), { recursive: true });
    const original = "## What changed\n\n<!-- a comment -->\n\n- [ ] a checklist item\n";
    writeFileSync(join(root, ".github/PULL_REQUEST_TEMPLATE.md"), original);

    applyPlan(plan(root));

    const after = readFileSync(join(root, ".github/PULL_REQUEST_TEMPLATE.md"), "utf8");
    expect(after.startsWith(original)).toBe(true);
    expect(after.slice(original.length)).toContain(PR_TEMPLATE_POINTER_LINE);
  });

  it("skips an unreadable host rather than clobbering it", () => {
    const root = scratch();
    mkdirSync(join(root, ".github"), { recursive: true });
    // A directory where the file should be: readFileSync throws EISDIR, which
    // is the same branch a permissions failure reaches, without needing chmod.
    mkdirSync(join(root, ".github/PULL_REQUEST_TEMPLATE.md"));

    const skipped = plan(root).files.find(
      (f) => f.path === ".github/PULL_REQUEST_TEMPLATE.md",
    );
    expect(skipped?.disposition).toBe("skip");
    expect(skipped?.contents).toBe(null);
  });
});

describe("pointer host groups — filesystem case", () => {
  // Skipping is the wrong default in CI, for the reason flagConformance.test.ts
  // documents: a silent skip drops every assertion below and the run still goes
  // green. On a case-insensitive filesystem existsSync on the uppercase
  // spelling returns true when only the lowercase file exists, so the loop
  // matches at position 1 and the fallthrough is never exercised.
  const probe = scratch();
  const sensitive = caseSensitiveFs(probe);

  it.skipIf(!IN_CI)("the filesystem is case-sensitive in CI", () => {
    expect(
      sensitive,
      "CI must run on a case-sensitive filesystem: without one, both spelling " +
        "tests below are skipped and the alternate-spelling path is never covered.",
    ).toBe(true);
  });

  it.skipIf(!sensitive)("finds the lowercase spelling when it is the only one", () => {
    const root = scratch();
    mkdirSync(join(root, ".github"), { recursive: true });
    writeFileSync(join(root, ".github/pull_request_template.md"), "## What changed\n");

    const p = plan(root);
    applyPlan(p);

    expect(readFileSync(join(root, ".github/pull_request_template.md"), "utf8")).toContain(
      PR_TEMPLATE_POINTER_LINE,
    );
    expect(p.notes.join(" ")).not.toContain("pull request template");
  });

  it.skipIf(!sensitive)("prefers the uppercase spelling when both exist", () => {
    const root = scratch();
    mkdirSync(join(root, ".github"), { recursive: true });
    writeFileSync(join(root, ".github/PULL_REQUEST_TEMPLATE.md"), "## Upper\n");
    writeFileSync(join(root, ".github/pull_request_template.md"), "## Lower\n");

    applyPlan(plan(root));

    expect(readFileSync(join(root, ".github/PULL_REQUEST_TEMPLATE.md"), "utf8")).toContain(
      PR_TEMPLATE_POINTER_LINE,
    );
    expect(readFileSync(join(root, ".github/pull_request_template.md"), "utf8")).not.toContain(
      PR_TEMPLATE_POINTER_LINE,
    );
  });
});
