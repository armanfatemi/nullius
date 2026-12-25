import { describe, expect, it } from "vitest";

import { parseClaims, rewriteMarker } from "./parseClaims";

describe("parseClaims", () => {
  it("parses a presence citation", () => {
    const claims = parseClaims(
      "design.md",
      "**Evidence:** `k8s/base/settings/deployment.yaml:12` — `  replicas: 2`",
    );

    expect(claims).toEqual([
      {
        kind: "presence",
        path: "k8s/base/settings/deployment.yaml",
        line: 12,
        text: "  replicas: 2",
        source: { doc: "design.md", line: 1 },
      },
    ]);
  });

  it("parses an absence citation with either arrow form", () => {
    const claims = parseClaims(
      "design.md",
      [
        "**Evidence:** `grep -rn 'x' services/` → 0 results",
        "**Evidence:** `grep -rn 'y' libs/` -> 3 results",
      ].join("\n"),
    );

    expect(claims).toEqual([
      {
        kind: "absence",
        command: "grep -rn 'x' services/",
        expectedCount: 0,
        source: { doc: "design.md", line: 1 },
      },
      {
        kind: "absence",
        command: "grep -rn 'y' libs/",
        expectedCount: 3,
        source: { doc: "design.md", line: 2 },
      },
    ]);
  });

  it('accepts the singular "1 result"', () => {
    const claims = parseClaims(
      "design.md",
      "**Evidence:** `grep -rn 'x' services/` → 1 result",
    );

    expect(claims[0]).toMatchObject({ kind: "absence", expectedCount: 1 });
  });

  it("parses a binding moment with or without backticks", () => {
    const claims = parseClaims(
      "design.md",
      ["**Binds at:** `rollout-window`", "**Binds at:** data-at-rest"].join(
        "\n",
      ),
    );

    expect(claims).toEqual([
      {
        kind: "moment",
        moment: "rollout-window",
        source: { doc: "design.md", line: 1 },
      },
      {
        kind: "moment",
        moment: "data-at-rest",
        source: { doc: "design.md", line: 2 },
      },
    ]);
  });

  it("preserves cited text containing a backtick, via a double-backtick span", () => {
    // A single-backtick code span cannot contain a backtick in Markdown, so
    // source text with one (a TS template literal here) must be double-spanned.
    const claims = parseClaims(
      "design.md",
      "**Evidence:** `libs/x.ts:4` — ``const q = `query {}`;``",
    );

    expect(claims[0]).toMatchObject({
      kind: "presence",
      path: "libs/x.ts",
      line: 4,
      text: "const q = `query {}`;",
    });
  });

  it("does not leave delimiters in the text when the double form is used", () => {
    const claims = parseClaims(
      "design.md",
      "**Evidence:** `docs/x.md:4` — ``plain text``",
    );

    expect(claims[0]).toMatchObject({ kind: "presence", text: "plain text" });
  });

  it("still parses the ordinary single-backtick span", () => {
    const claims = parseClaims(
      "design.md",
      "**Evidence:** `docs/x.md:4` — `status: Foo! @shareable`",
    );

    expect(claims[0]).toMatchObject({
      kind: "presence",
      text: "status: Foo! @shareable",
    });
  });

  it("flags an Evidence line that matches neither citation shape", () => {
    const claims = parseClaims(
      "design.md",
      "**Evidence:** the enum is shareable, trust me",
    );

    expect(claims).toEqual([
      {
        kind: "malformed",
        raw: "**Evidence:** the enum is shareable, trust me",
        source: { doc: "design.md", line: 1 },
      },
    ]);
  });

  it("flags a presence citation missing its quoted text", () => {
    const claims = parseClaims(
      "design.md",
      "**Evidence:** `services/alert/schema.graphqls:42`",
    );

    expect(claims[0]?.kind).toBe("malformed");
  });

  it("ignores prose and unrelated bold markers", () => {
    const claims = parseClaims(
      "design.md",
      [
        "# Design",
        "The enum is used in both positions.",
        "**Chosen:** add the value.",
        "**Rationale:** it is cheap.",
      ].join("\n"),
    );

    expect(claims).toEqual([]);
  });

  it("records 1-based line numbers within the document", () => {
    const claims = parseClaims(
      "proposal.md",
      ["intro", "", "**Binds at:** `event-consumption`"].join("\n"),
    );

    expect(claims[0]?.source).toEqual({ doc: "proposal.md", line: 3 });
  });

  it("ignores citations quoted inside fenced code blocks", () => {
    // A spec or review log that QUOTES a citation as an example is not
    // asserting it — only markers outside fences are claims.
    const claims = parseClaims(
      "spec.md",
      [
        "A citation looks like this:",
        "```markdown",
        "**Evidence:** `some/fictional/file.ts:1` — `example text`",
        "**Binds at:** `rollout-window`",
        "```",
        "**Binds at:** `data-at-rest`",
      ].join("\n"),
    );

    expect(claims).toEqual([
      {
        kind: "moment",
        moment: "data-at-rest",
        source: { doc: "spec.md", line: 6 },
      },
    ]);
  });

  it("handles tilde fences and resumes parsing after the block closes", () => {
    const claims = parseClaims(
      "doc.md",
      [
        "~~~",
        "**Evidence:** `inside/fence.ts:1` — `ignored`",
        "~~~",
        "**Evidence:** `real/file.ts:2` — `counted`",
      ].join("\n"),
    );

    expect(claims).toEqual([
      {
        kind: "presence",
        path: "real/file.ts",
        line: 2,
        text: "counted",
        source: { doc: "doc.md", line: 4 },
      },
    ]);
  });
});

describe("parseClaims — fence delimiters", () => {
  it("does not let a ``` inside a ~~~ block toggle the fence", () => {
    // Getting this wrong flips the rest of the document into 'asserting' mode,
    // so a quoted example becomes a claim the checker enforces.
    const claims = parseClaims(
      "doc.md",
      [
        "~~~",
        "an example block that shows a fence:",
        "```",
        "**Evidence:** `not/a/real/claim.ts:1` — `quoted example`",
        "~~~",
        "",
        "**Evidence:** `real/file.ts:2` — `real claim`",
      ].join("\n"),
    );

    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ kind: "presence", path: "real/file.ts" });
  });

  it("treats an unterminated fence as swallowing the rest of the document", () => {
    const claims = parseClaims(
      "doc.md",
      ["```", "**Evidence:** `a.ts:1` — `example`"].join("\n"),
    );

    expect(claims).toEqual([]);
  });
});

describe("parseClaims — block form", () => {
  it("accepts a citation whose quote follows in a fenced block", () => {
    const claims = parseClaims(
      "doc.md",
      [
        "**Evidence:** `src/app.ts:12`",
        "",
        "```ts",
        "const x = compute();",
        "```",
      ].join("\n"),
    );

    expect(claims).toEqual([
      {
        kind: "presence",
        path: "src/app.ts",
        line: 12,
        text: "const x = compute();",
        source: { doc: "doc.md", line: 1 },
      },
    ]);
  });

  it("keeps further lines of the block as part of the assertion", () => {
    const claims = parseClaims(
      "doc.md",
      ["**Evidence:** `src/app.ts:12`", "```", "const a = 1;", "const b = 2;", "```"].join("\n"),
    );

    expect(claims[0]).toMatchObject({
      kind: "presence",
      text: "const a = 1;",
      extraLines: ["const b = 2;"],
    });
  });

  it("does not re-parse the block body as prose", () => {
    const claims = parseClaims(
      "doc.md",
      [
        "**Evidence:** `src/app.ts:12`",
        "```",
        "**Evidence:** `other.ts:1` — `not a separate claim`",
        "```",
      ].join("\n"),
    );

    // Asserting only the length would pass against the old parser too, which
    // produced a single `malformed` claim here — so assert the shape.
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({
      kind: "presence",
      path: "src/app.ts",
      line: 12,
      text: "**Evidence:** `other.ts:1` — `not a separate claim`",
    });
  });

  it("still reports a bare marker with no block as malformed", () => {
    const claims = parseClaims("doc.md", "**Evidence:** `src/app.ts:12`\n\nprose");
    expect(claims[0]?.kind).toBe("malformed");
  });
});

describe("parseClaims — fence length", () => {
  it("does not let ``` close a ```` block", () => {
    // CommonMark: a closer must be at least as long as its opener. The spec and
    // the plugin skill both use ````markdown blocks containing ``` fences, so
    // getting this wrong makes the repo fail its own CI on an edit.
    const claims = parseClaims(
      "doc.md",
      [
        "````markdown",
        "```",
        "**Evidence:** `not/a/claim.ts:1` — `example`",
        "````",
        "",
        "**Evidence:** `real/file.ts:2` — `real claim`",
      ].join("\n"),
    );

    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ kind: "presence", path: "real/file.ts" });
  });

  it("closes a ``` block with a longer run", () => {
    const claims = parseClaims(
      "doc.md",
      ["```", "example", "`````", "**Evidence:** `real/file.ts:2` — `real claim`"].join("\n"),
    );

    expect(claims).toHaveLength(1);
  });
});

describe("parseClaims — blank lines in a block quote", () => {
  it("keeps an interior blank line as part of the quote", () => {
    // Dropping it made the surviving lines non-consecutive in the source, so a
    // correctly copy-pasted quote was reported FABRICATED — the most
    // accusatory verdict the tool has, against an honest author.
    const claims = parseClaims(
      "doc.md",
      [
        "**Evidence:** `src/app.ts:1`",
        "```ts",
        "function a() {",
        "",
        "  return 1;",
        "```",
      ].join("\n"),
    );

    expect(claims[0]).toMatchObject({
      kind: "presence",
      text: "function a() {",
      extraLines: ["", "  return 1;"],
    });
  });

  it("trims blank padding at the edges of the block", () => {
    const claims = parseClaims(
      "doc.md",
      ["**Evidence:** `src/app.ts:1`", "```", "", "const a = 1;", "", "```"].join("\n"),
    );

    expect(claims[0]).toMatchObject({ kind: "presence", text: "const a = 1;" });
    expect((claims[0] as { extraLines?: string[] }).extraLines).toBeUndefined();
  });
});

describe("indented code blocks are quoted, not asserted", () => {
  it("ignores an anchor inside a four-space indented block", () => {
    const doc = [
      "Here is how you write one:",
      "",
      "    **Evidence:** `src/app.ts:1` — `never asserted`",
      "",
      "That was an example.",
    ].join("\n");

    expect(parseClaims("readme.md", doc)).toEqual([]);
  });

  it("keeps reading anchors after the indented block ends", () => {
    const doc = [
      "Example:",
      "",
      "    **Evidence:** `src/example.ts:1` — `quoted`",
      "",
      "And a real one:",
      "",
      "**Evidence:** `src/app.ts:1` — `asserted`",
    ].join("\n");

    const claims = parseClaims("readme.md", doc);

    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ path: "src/app.ts" });
  });

  it("does not swallow an indented anchor that is list continuation", () => {
    // Four spaces under a bullet is the item's own text, not a code block —
    // silently skipping it would mean checking less than the author wrote.
    const doc = [
      "- The retry helper already exists.",
      "",
      "    **Evidence:** `src/app.ts:1` — `export function retry()`",
    ].join("\n");

    const claims = parseClaims("design.md", doc);

    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ kind: "presence", path: "src/app.ts" });
  });

  it("treats eight spaces under a bullet as a code block", () => {
    const doc = [
      "- How to write one:",
      "",
      "        **Evidence:** `src/app.ts:1` — `quoted`",
    ].join("\n");

    expect(parseClaims("design.md", doc)).toEqual([]);
  });

  it("does not treat an indented continuation line as a code block", () => {
    // An indented block cannot interrupt a paragraph, so this is prose.
    const doc = [
      "A sentence that runs on",
      "    **Evidence:** `src/app.ts:1` — `still asserted`",
    ].join("\n");

    expect(parseClaims("design.md", doc)).toHaveLength(1);
  });

  it("keeps a blank line from ending an indented block", () => {
    const doc = [
      "Example:",
      "",
      "    **Evidence:** `src/a.ts:1` — `quoted`",
      "",
      "    **Evidence:** `src/b.ts:1` — `also quoted`",
    ].join("\n");

    expect(parseClaims("readme.md", doc)).toEqual([]);
  });
});

describe("markers written as list items", () => {
  it("reads a bulleted presence anchor", () => {
    const claims = parseClaims(
      "design.md",
      "- **Evidence:** `src/app.ts:12` — `const x = 1;`",
    );

    expect(claims[0]).toMatchObject({ kind: "presence", path: "src/app.ts", line: 12 });
  });

  it("reads a numbered absence anchor", () => {
    const claims = parseClaims(
      "design.md",
      "1. **Evidence:** `grep -rn 'x' src/` → 0 results",
    );

    expect(claims[0]).toMatchObject({ kind: "absence", expectedCount: 0 });
  });

  it("reads a bulleted binding moment", () => {
    const claims = parseClaims("design.md", "* **Binds at:** `rollout-window`");

    expect(claims[0]).toMatchObject({ kind: "moment", moment: "rollout-window" });
  });

  it("still reports a malformed bulleted marker", () => {
    const claims = parseClaims("design.md", "- **Evidence:** it's in the file somewhere");

    expect(claims[0]).toMatchObject({ kind: "malformed" });
  });
});

describe("rewriteMarker", () => {
  /**
   * Asserts that `after` differs from `before` only inside the first backtick
   * span, and that the span differs only after `path:`. Slicing, not quote
   * equality: the prefix and the separator must survive byte-for-byte.
   */
  function expectSpliced(before: string, after: string | null, span: string): void {
    expect(after).not.toBeNull();
    if (after === null) return;
    const open = before.indexOf("`") + 1;
    const close = before.indexOf("`", open);
    expect(after.slice(0, open)).toBe(before.slice(0, open));
    expect(after.slice(open, open + span.length)).toBe(span);
    expect(after.slice(open + span.length)).toBe(before.slice(close));
  }

  it("repoints the line of an inline single-backtick marker", () => {
    const before = "**Evidence:** `src/app.ts:12` — `const x = 1;`";
    const after = rewriteMarker(before, { line: 40 });

    expect(after).toBe("**Evidence:** `src/app.ts:40` — `const x = 1;`");
    expectSpliced(before, after, "src/app.ts:40");
  });

  it("repoints a double-backtick marker whose quote contains a backtick", () => {
    const before = "**Evidence:** `src/app.ts:12` — ``const s = `a${b}`;``";
    const after = rewriteMarker(before, { line: 7 });

    expect(after).toBe("**Evidence:** `src/app.ts:7` — ``const s = `a${b}`;``");
    expectSpliced(before, after, "src/app.ts:7");
  });

  it("repoints a block-head marker, trailing whitespace included", () => {
    const before = "**Evidence:** `src/app.ts:12`  ";
    const after = rewriteMarker(before, { line: 13 });

    expect(after).toBe("**Evidence:** `src/app.ts:13`  ");
    expectSpliced(before, after, "src/app.ts:13");
  });

  it("adds a stamp to an unstamped marker", () => {
    const before = "- **Evidence:** `src/app.ts:12` — `const x = 1;`";
    const after = rewriteMarker(before, { rev: "a1b2c3d" });

    expect(after).toBe("- **Evidence:** `src/app.ts:12@a1b2c3d` — `const x = 1;`");
    expectSpliced(before, after, "src/app.ts:12@a1b2c3d");
  });

  it("replaces an existing stamp, whatever its case", () => {
    const before = "1. **Evidence:** `src/app.ts:12@ABCDEF0` — ``x`y``";
    const after = rewriteMarker(before, { rev: "0123456789abcdef0123456789abcdef01234567" });

    expectSpliced(before, after, "src/app.ts:12@0123456789abcdef0123456789abcdef01234567");
  });

  it("keeps an existing stamp when only the line is patched", () => {
    const before = "**Evidence:** `src/app.ts:12@a1b2c3d`";
    const after = rewriteMarker(before, { line: 99 });

    expect(after).toBe("**Evidence:** `src/app.ts:99@a1b2c3d`");
  });

  it("patches line and stamp together", () => {
    const before = "  - **Evidence:** `src/app.ts:12` – `const x = 1;`";
    const after = rewriteMarker(before, { line: 3, rev: "deadbee" });

    expect(after).toBe("  - **Evidence:** `src/app.ts:3@deadbee` – `const x = 1;`");
    expectSpliced(before, after, "src/app.ts:3@deadbee");
  });

  it.each([
    ["em-dash", "—"],
    ["en-dash", "–"],
    ["hyphen", "-"],
    ["double hyphen", "--"],
  ])("copies a %s separator through verbatim", (_name, dash) => {
    const before = `**Evidence:** \`src/app.ts:12\`   ${dash}   \`const x = 1;\``;
    const after = rewriteMarker(before, { line: 2, rev: "abcdef1" });

    expect(after).toContain(`   ${dash}   `);
    expectSpliced(before, after, "src/app.ts:2@abcdef1");
  });

  it("returns the line unchanged for an empty patch", () => {
    const before = "**Evidence:** `src/app.ts:12` — `const x = 1;`";

    expect(rewriteMarker(before, {})).toBe(before);
  });

  it("returns null for anything that is not a presence marker", () => {
    expect(rewriteMarker("plain prose", { line: 1 })).toBeNull();
    expect(rewriteMarker("**Evidence:** `grep -rn 'x' src/` → 0 results", { line: 1 })).toBeNull();
    expect(rewriteMarker("**Binds at:** `rollout-window`", { line: 1 })).toBeNull();
    expect(rewriteMarker("**Evidence:** `src/app.ts` — `no line`", { line: 1 })).toBeNull();
    expect(rewriteMarker("**Evidence:** it's in there somewhere", { line: 1 })).toBeNull();
  });

  it.each(["ABCDEF1", "abc", "", "main", "0123456789abcdef0123456789abcdef012345678"])(
    "throws RangeError for the rev %j",
    (rev) => {
      expect(() =>
        rewriteMarker("**Evidence:** `src/app.ts:12` — `x`", { rev }),
      ).toThrow(RangeError);
    },
  );
});

describe("plain references — opt-in", () => {
  const refs = (content: string) =>
    parseClaims("doc.md", content, { references: true }).filter(
      (claim) => claim.kind === "reference",
    );

  it("extracts nothing unless asked", () => {
    expect(parseClaims("doc.md", "See `src/app.ts:12` for the retry.")).toEqual([]);
  });

  it("extracts a single line, a range and a line:column", () => {
    expect(
      refs("Retry is in `src/app.ts:12`, config in `./src/cfg.ts:3-9`, and `a/b.go:7:14`."),
    ).toEqual([
      { kind: "reference", path: "src/app.ts", line: 12, source: { doc: "doc.md", line: 1 } },
      {
        kind: "reference",
        path: "src/cfg.ts",
        line: 3,
        endLine: 9,
        source: { doc: "doc.md", line: 1 },
      },
      { kind: "reference", path: "a/b.go", line: 7, source: { doc: "doc.md", line: 1 } },
    ]);
  });

  // Each of these is shaped like `word:number` and is not a repo-relative
  // citation. Extracting one would fail a document for a sentence that never
  // claimed anything about a file.
  it.each([
    ["a host and port", "Listening on `localhost:3000`."],
    ["a dotted host and port", "Proxy to `api.example.com:443`."],
    ["a bare filename with no directory", "See `app.ts:12`."],
    ["a URL", "Fetch `https://example.com/a/b.js:12`."],
    ["an absolute path", "Logged at `/var/log/app/out.log:12`."],
    ["a home-relative path", "In `~/src/app.ts:12`."],
    ["a path with no extension", "See `src/Makefile:12`."],
    ["a stamped citation", "At `src/app.ts:12@a1b2c3d`."],
    ["a longer code span", "Run `grep -n retry src/app.ts:12`."],
    ["a time", "Deployed at `10:30`."],
  ])("ignores %s", (_name, content) => {
    expect(refs(content)).toEqual([]);
  });

  it("ignores a reference inside a fenced block", () => {
    expect(refs(["```", "`src/app.ts:12`", "```"].join("\n"))).toEqual([]);
  });

  it("never counts a marker line's own citation a second time", () => {
    const claims = parseClaims(
      "doc.md",
      "**Evidence:** `src/app.ts:12` — `const retry = 3;`",
      { references: true },
    );
    expect(claims.map((claim) => claim.kind)).toEqual(["presence"]);
  });

  it("leaves a malformed marker malformed rather than demoting it to a reference", () => {
    const claims = parseClaims("doc.md", "**Evidence:** `src/app.ts:12`", { references: true });
    expect(claims.map((claim) => claim.kind)).toEqual(["malformed"]);
  });
});
