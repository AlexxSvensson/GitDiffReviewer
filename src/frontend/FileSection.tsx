import { html as diffToHtml } from "diff2html";
import { ColorSchemeType } from "diff2html/lib-esm/types.js";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { FilePayload } from "../review/types.js";
import { annotateFile } from "./annotate.js";
import type { CommentEntry, Verdict } from "./comment-state.js";
import { buildDiff, EXPAND_STEP, expandGap, findGaps, type Gap, initialVisibility, parseFullDiff } from "./context-expand.js";
import { highlightFile, highlightSides } from "./highlight.js";
import type { CommentTarget } from "./types.js";
import { VerdictButtons } from "./VerdictButtons.js";

export type DiffFormat = "side-by-side" | "line-by-line";

export interface FileSectionProps {
  file: FilePayload;
  diffFormat: DiffFormat;
  hidden: boolean;
  verdict: Verdict;
  commentEntries: CommentEntry[];
  onSetVerdict: (file: string, verdict: Verdict) => void;
  onOpenForm: (target: CommentTarget, anchorRect: DOMRect) => void;
}

function fileLabel(file: FilePayload): string {
  const prefix = file.status === "untracked" ? "[untracked] " : "";
  return file.oldPath ? `${prefix}${file.oldPath} → ${file.path}` : `${prefix}${file.path}`;
}

/** Expand-button markup for a gap; data attributes carry the gap so the delegated click handler can act on it. */
function expandButtonsHtml(gap: Gap): string {
  const size = gap.end - gap.start;
  const attrs = `data-gap-start="${gap.start}" data-gap-end="${gap.end}"`;
  if (size <= EXPAND_STEP) {
    return `<button type="button" class="expand-btn" ${attrs} data-expand="all" title="Show ${size} hidden lines">↕</button>`;
  }
  const up = `<button type="button" class="expand-btn" ${attrs} data-expand="up" title="Show ${EXPAND_STEP} lines above">↑</button>`;
  const down = `<button type="button" class="expand-btn" ${attrs} data-expand="down" title="Show ${EXPAND_STEP} lines below">↓</button>`;
  // Leading gap (above the first hunk) can only grow upwards from the hunk.
  return gap.start === 0 ? up : down + up;
}

export function FileSection({
  file,
  diffFormat,
  hidden,
  verdict,
  commentEntries,
  onSetVerdict,
  onOpenForm,
}: FileSectionProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const fileButtonRef = useRef<HTMLButtonElement>(null);

  // Incremental expansion needs the full-file diff; null falls back to the plain hunks/full toggle.
  const parsed = useMemo(() => parseFullDiff(file.expandedDiff), [file.expandedDiff]);
  // Whole-file highlighting is done once per file, not on every expand.
  const highlighted = useMemo(() => highlightSides(parsed, file.path), [parsed, file.path]);
  const [visible, setVisible] = useState<boolean[] | null>(() => (parsed ? initialVisibility(parsed.lines) : null));
  const [fallbackExpanded, setFallbackExpanded] = useState(false);

  const gaps = useMemo(() => (visible ? findGaps(visible) : []), [visible]);
  // Files that are all changes (new/deleted) have nothing to hide, so no full-file toggle.
  const collapsible = useMemo(
    () => !parsed || findGaps(initialVisibility(parsed.lines)).length > 0,
    [parsed],
  );
  const expanded = parsed && visible ? gaps.length === 0 : fallbackExpanded;
  const trailingGap = gaps.find((gap) => gap.beforeRegion === -1);

  const diffText = useMemo(() => {
    if (parsed && visible) return buildDiff(parsed, visible);
    return fallbackExpanded ? file.expandedDiff : file.hunkDiff;
  }, [parsed, visible, fallbackExpanded, file.expandedDiff, file.hunkDiff]);
  const renderedHtml = useMemo(
    () => diffToHtml(diffText, { outputFormat: diffFormat, drawFileList: false, colorScheme: ColorSchemeType.DARK }),
    [diffText, diffFormat],
  );

  /** Toggles between the full file and the default 3-line context. */
  function toggleFullFile(): void {
    if (!parsed) {
      setFallbackExpanded((current) => !current);
      return;
    }
    setVisible(expanded ? initialVisibility(parsed.lines) : parsed.lines.map(() => true));
  }

  /** Reveals part of one hidden gap. */
  function expand(gap: Gap, direction: "up" | "down" | "all"): void {
    setVisible((current) => (current ? expandGap(current, gap, direction) : current));
  }

  const changeCommentLines = useMemo(
    () =>
      new Set(
        commentEntries
          .filter((entry) => entry.comment.scope === "change" && entry.comment.file === file.path)
          .map((entry) => entry.comment.line),
      ),
    [commentEntries, file.path],
  );
  const fileCommentCount = useMemo(
    () => commentEntries.filter((entry) => entry.comment.scope === "file" && entry.comment.file === file.path).length,
    [commentEntries, file.path],
  );

  // Re-annotate and re-highlight rows every time diff2html's output is swapped in (context toggle).
  useEffect(() => {
    if (!containerRef.current) return;
    annotateFile(containerRef.current, file.path);
    highlightFile(containerRef.current, file.path, highlighted);
  }, [renderedHtml, file.path, highlighted]);

  // Mark rows that already have a change-scope comment with a visible dot,
  // so a comment is discoverable where it lives instead of only in the list.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.querySelectorAll<HTMLElement>("tr[data-file][data-line]").forEach((row) => {
      row.classList.toggle("has-comment", changeCommentLines.has(row.dataset.line ?? ""));
    });
  }, [renderedHtml, changeCommentLines]);

  // Latest expand() for the native click listener below, which isn't re-bound per render.
  const expandRef = useRef(expand);
  expandRef.current = expand;

  // Put expand arrows in the gutter of each hunk-header row. Header rows are
  // in region order, so header N sits right below the gap with beforeRegion N.
  // Side-by-side renders the header in both tables, and both get the arrows.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const sideTables = Array.from(el.querySelectorAll(".d2h-file-side-diff"));
    const tables = sideTables.length > 0 ? sideTables : Array.from(el.querySelectorAll(".d2h-file-diff"));
    for (const table of tables) {
      const headerCells = Array.from(
        table.querySelectorAll<HTMLElement>("td.d2h-code-side-linenumber.d2h-info, td.d2h-code-linenumber.d2h-info"),
      );
      for (const gap of gaps) {
        const cell = gap.beforeRegion >= 0 ? headerCells[gap.beforeRegion] : undefined;
        if (!cell) continue;
        cell.classList.add("expand-cell");
        cell.innerHTML = expandButtonsHtml(gap);
      }
    }
  }, [renderedHtml, gaps]);

  // Delegated click-to-comment on annotated rows — diff2html's markup isn't
  // Preact-managed, so this stays a plain native listener on the container.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    function handleClick(event: MouseEvent): void {
      const expandButton = (event.target as HTMLElement).closest<HTMLElement>("[data-expand]");
      if (expandButton) {
        const { gapStart, gapEnd, expand: direction } = expandButton.dataset;
        expandRef.current(
          { start: Number(gapStart), end: Number(gapEnd), beforeRegion: 0 },
          direction as "up" | "down" | "all",
        );
        return;
      }
      const row = (event.target as HTMLElement).closest<HTMLElement>("tr[data-file][data-line]");
      if (!row?.dataset.file || !row.dataset.line) return;
      onOpenForm({ scope: "change", file: row.dataset.file, line: row.dataset.line }, row.getBoundingClientRect());
    }
    el.addEventListener("click", handleClick);
    return () => el.removeEventListener("click", handleClick);
  }, [onOpenForm]);

  return (
    <section class="review-file" data-file={file.path} data-status={file.status} hidden={hidden}>
      <div class="review-file-toolbar">
        <span class="review-file-label">{fileLabel(file)}</span>
        <button
          ref={fileButtonRef}
          type="button"
          onClick={() =>
            onOpenForm({ scope: "file", file: file.path, line: "" }, fileButtonRef.current!.getBoundingClientRect())
          }
        >
          Comment on file
          {fileCommentCount > 0 && <span class="comment-badge">{fileCommentCount}</span>}
        </button>
        <VerdictButtons verdict={verdict} onChange={(next) => onSetVerdict(file.path, next)} />
        {collapsible && (
          <button type="button" onClick={toggleFullFile}>
            {expanded ? "Show hunks only" : "Show full file"}
          </button>
        )}
      </div>
      <div ref={containerRef} class="review-file-diff" dangerouslySetInnerHTML={{ __html: renderedHtml }} />
      {trailingGap && (
        <div class="expand-trailing">
          {trailingGap.end - trailingGap.start <= EXPAND_STEP ? (
            <button type="button" onClick={() => expand(trailingGap, "all")}>
              ↕ Show remaining {trailingGap.end - trailingGap.start} lines
            </button>
          ) : (
            <button type="button" onClick={() => expand(trailingGap, "down")}>
              ↓ Show {EXPAND_STEP} more lines
            </button>
          )}
        </div>
      )}
    </section>
  );
}
