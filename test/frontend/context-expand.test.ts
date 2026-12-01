import { describe, expect, it } from "vitest";
import {
  buildDiff,
  expandGap,
  findGaps,
  initialVisibility,
  parseFullDiff,
} from "../../src/frontend/context-expand.js";

const HEADER = "diff --git a/f.txt b/f.txt\nindex 1..2 100644\n--- a/f.txt\n+++ b/f.txt";

/** Full-file diff of a 60-line file where line 30 is replaced. */
function fullDiff(): string {
  const body: string[] = [];
  for (let n = 1; n <= 60; n++) {
    if (n === 30) body.push("-old 30", "+new 30");
    else body.push(` line ${n}`);
  }
  return `${HEADER}\n@@ -1,60 +1,60 @@\n${body.join("\n")}\n`;
}

describe("parseFullDiff", () => {
  it("returns null for diffs without exactly one hunk", () => {
    expect(parseFullDiff(HEADER + "\n")).toBeNull();
    expect(parseFullDiff(`${HEADER}\n@@ -1,1 +1,1 @@\n a\n@@ -5,1 +5,1 @@\n b\n`)).toBeNull();
  });

  it("returns null when the single hunk doesn't start at the top of the file", () => {
    expect(parseFullDiff(`${HEADER}\n@@ -10,1 +10,1 @@\n a\n`)).toBeNull();
  });

  it("attaches a no-newline marker to the preceding line", () => {
    const parsed = parseFullDiff(`${HEADER}\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n`)!;
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0].trailer).toBe("\\ No newline at end of file");
  });
});

describe("context expansion", () => {
  const parsed = parseFullDiff(fullDiff())!;

  it("starts with 3 lines of context, matching git's default hunk", () => {
    const visible = initialVisibility(parsed.lines);
    expect(buildDiff(parsed, visible)).toBe(
      `${HEADER}\n@@ -27,7 +27,7 @@\n line 27\n line 28\n line 29\n-old 30\n+new 30\n line 31\n line 32\n line 33\n`,
    );
  });

  it("finds a leading and a trailing gap around the single hunk", () => {
    const gaps = findGaps(initialVisibility(parsed.lines));
    expect(gaps).toEqual([
      { start: 0, end: 26, beforeRegion: 0 },
      { start: 34, end: 61, beforeRegion: -1 },
    ]);
  });

  it("expands 20 lines up from the hunk and recomputes the header", () => {
    const visible = initialVisibility(parsed.lines);
    const [leading] = findGaps(visible);
    const diff = buildDiff(parsed, expandGap(visible, leading, "up"));
    expect(diff).toContain("@@ -7,27 +7,27 @@\n line 7\n");
  });

  it("expands 20 lines down into the trailing gap", () => {
    const visible = initialVisibility(parsed.lines);
    const trailing = findGaps(visible)[1];
    const diff = buildDiff(parsed, expandGap(visible, trailing, "down"));
    expect(diff).toContain("@@ -27,27 +27,27 @@");
    expect(diff.trimEnd().endsWith(" line 53")).toBe(true);
  });

  it("merges hunks once the gap between them is fully revealed", () => {
    const visible = initialVisibility(parsed.lines);
    const [leading] = findGaps(visible);
    const all = expandGap(visible, leading, "all");
    expect(findGaps(all)).toEqual([{ start: 34, end: 61, beforeRegion: -1 }]);
    expect(buildDiff(parsed, all).match(/^@@/gm)).toHaveLength(1);
  });

  it("uses start 0 for an empty old side (new file)", () => {
    const added = parseFullDiff(`${HEADER}\n@@ -0,0 +1,2 @@\n+a\n+b\n`)!;
    expect(buildDiff(added, initialVisibility(added.lines))).toContain("@@ -0,0 +1,2 @@");
  });
});
