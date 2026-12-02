import { getLanguage, mergeStreams, nodeStream } from "diff2html/lib-esm/ui/js/highlight.js-helpers.js";
import { hljs } from "diff2html/lib-esm/ui/js/highlight.js-slim.js";
import type { ParsedFullDiff } from "./context-expand.js";

/**
 * Syntax highlighting for diff2html output.
 *
 * Highlighting one line at a time breaks on multi-line constructs (a SQL body
 * inside a triple-quoted string gets its words coloured as code), so when the
 * whole file is available we highlight the complete old and new file once and
 * hand each rendered row its pre-highlighted line. Without the full file
 * (binary or unparseable diff) we fall back to per-line highlighting.
 */

/** Pre-highlighted HTML per line, indexed by 0-based line number on each side. */
export interface HighlightedSides {
  old: string[];
  new: string[];
}

/** highlight.js language for a path, or null when it has none we can highlight. */
export function languageForPath(filePath: string): string | null {
  const name = filePath.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const language = getLanguage(name.slice(dot + 1).toLowerCase());
  return language !== "plaintext" && hljs.getLanguage(language) ? language : null;
}

/**
 * Splits highlight.js HTML into one string per source line. Spans that are
 * open across a newline are closed at the end of the line and reopened on the
 * next, so every line is self-contained, balanced HTML.
 */
export function splitHighlightedLines(html: string): string[] {
  const lines: string[] = [];
  const open: string[] = [];
  let current = "";
  for (const token of html.match(/<span[^>]*>|<\/span>|\n|[^<\n]+|</g) ?? []) {
    if (token === "\n") {
      lines.push(current + "</span>".repeat(open.length));
      current = open.join("");
    } else {
      if (token.startsWith("<span")) open.push(token);
      else if (token === "</span>") open.pop();
      current += token;
    }
  }
  lines.push(current);
  return lines;
}

/** Highlights the full old and new file once; null when the file can't be highlighted as a whole. */
export function highlightSides(parsed: ParsedFullDiff | null, filePath: string): HighlightedSides | null {
  const language = languageForPath(filePath);
  if (!parsed || !language) return null;
  const render = (skip: "+" | "-"): string[] => {
    const text = parsed.lines.filter((line) => line.kind !== skip).map((line) => line.text).join("\n");
    return splitHighlightedLines(hljs.highlight(text, { language, ignoreIllegals: true }).value);
  };
  return { old: render("+"), new: render("-") };
}

/** Puts highlighted HTML into one code cell, keeping diff2html's word-level <ins>/<del> markup. */
function applyLine(cell: HTMLElement, highlighted: string | undefined, language: string): void {
  const text = cell.textContent ?? "";
  if (text === "") return; // diff2html's <br> placeholder for an empty line.
  const result = document.createElement("div");
  result.innerHTML = highlighted ?? "";
  // A mismatch means the line lookup went wrong; per-line colouring beats wrong text.
  if (result.textContent !== text) {
    result.innerHTML = hljs.highlight(text, { language, ignoreIllegals: true }).value;
  }
  const original = nodeStream(cell);
  cell.innerHTML = original.length ? mergeStreams(original, nodeStream(result), text) : result.innerHTML;
  cell.classList.add("hljs");
}

/** Highlights every code cell in a rendered file, using the whole-file result when there is one. */
export function highlightFile(containerEl: HTMLElement, filePath: string, sides: HighlightedSides | null): void {
  const language = languageForPath(filePath);
  if (!language) return;
  const lineAt = (side: "old" | "new", lineNumber: string | undefined): string | undefined =>
    sides && lineNumber ? sides[side][Number(lineNumber) - 1] : undefined;

  // Side-by-side: old table first, then new; the gutter holds the line number.
  containerEl.querySelectorAll<HTMLElement>(".d2h-file-side-diff").forEach((table, index) => {
    const side = index === 0 ? "old" : "new";
    table.querySelectorAll("tr").forEach((row) => {
      const cell = row.querySelector<HTMLElement>(".d2h-code-line-ctn");
      const lineNumber = row.querySelector(".d2h-code-side-linenumber")?.textContent?.trim();
      if (cell && lineNumber) applyLine(cell, lineAt(side, lineNumber), language);
    });
  });

  // Unified: one gutter with both numbers; removed lines only have the old one.
  containerEl.querySelectorAll(".d2h-file-diff tr").forEach((row) => {
    const cell = row.querySelector<HTMLElement>(".d2h-code-line-ctn");
    const newNumber = row.querySelector(".line-num2")?.textContent?.trim();
    const oldNumber = row.querySelector(".line-num1")?.textContent?.trim();
    if (!cell || (!newNumber && !oldNumber)) return;
    applyLine(cell, newNumber ? lineAt("new", newNumber) : lineAt("old", oldNumber), language);
  });
}
