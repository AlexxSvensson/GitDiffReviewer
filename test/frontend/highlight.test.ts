import { describe, expect, it } from "vitest";
import { parseFullDiff } from "../../src/frontend/context-expand.js";
import { highlightSides, languageForPath, splitHighlightedLines } from "../../src/frontend/highlight.js";

const stripTags = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&quot;/g, "\"");

describe("splitHighlightedLines", () => {
  it("closes and reopens spans that cross a newline", () => {
    const html = '<span class="a">x<span class="b">1\n2</span>\ny</span>z';
    expect(splitHighlightedLines(html)).toEqual([
      '<span class="a">x<span class="b">1</span></span>',
      '<span class="a"><span class="b">2</span></span>',
      '<span class="a">y</span>z',
    ]);
  });

  it("keeps empty lines", () => {
    expect(splitHighlightedLines("a\n\nb")).toEqual(["a", "", "b"]);
  });
});

describe("languageForPath", () => {
  it("maps extensions and rejects unknown or missing ones", () => {
    expect(languageForPath("src/x.py")).toBe("python");
    expect(languageForPath("src/x.tsx")).toBe("typescript");
    expect(languageForPath("Makefile")).toBeNull();
    expect(languageForPath("data.unknownext")).toBeNull();
  });
});

describe("highlightSides", () => {
  it("highlights a multi-line string as one string, per side", () => {
    const diff = [
      "--- a/q.py",
      "+++ b/q.py",
      "@@ -1,3 +1,4 @@",
      ' sql = """',
      "-SELECT id",
      "+SELECT id, break",
      "+FROM t",
      ' """',
    ].join("\n");
    const sides = highlightSides(parseFullDiff(diff), "q.py");
    expect(sides).not.toBeNull();
    expect(sides!.new.map(stripTags)).toEqual(['sql = """', "SELECT id, break", "FROM t", '"""']);
    expect(sides!.old.map(stripTags)).toEqual(['sql = """', "SELECT id", '"""']);
    // Inside the string: whole line is string-coloured, `break` is not a keyword.
    expect(sides!.new[1]).toMatch(/^<span class="hljs-string">/);
    expect(sides!.new[1]).not.toContain("hljs-keyword");
  });
});
