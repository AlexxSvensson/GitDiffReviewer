import { Diff2HtmlUI } from "diff2html/lib-esm/ui/js/diff2html-ui-slim.js";

/**
 * Syntax-highlights diff2html output already in the DOM. Reuses diff2html's
 * own highlighter (slim highlight.js bundle, language picked from the file's
 * extension via the wrapper's data-lang), which keeps the word-level <ins>/<del>
 * change markup intact. Lines are highlighted one at a time, so multi-line
 * constructs (block comments, template strings) only colour per line.
 */
export function highlightFile(containerEl: HTMLElement): void {
  // undefined diff input = work on the target's existing markup, no re-render.
  new Diff2HtmlUI(containerEl, undefined, {}).highlightCode();
}
