/**
 * GitLab-style incremental context expansion.
 *
 * The payload's `expandedDiff` is the whole file as one hunk. We parse it into
 * a flat line list, keep a per-line "visible" mask, and rebuild a unified diff
 * from the visible lines so diff2html can render it. Hidden stretches between
 * visible regions are "gaps" the user can reveal 20 lines at a time.
 */

export const DEFAULT_CONTEXT = 3;
export const EXPAND_STEP = 20;

export interface DiffLine {
  /** " " context, "+" added, "-" removed. */
  kind: " " | "+" | "-";
  text: string;
  /** "\ No newline at end of file" marker that follows this line, if any. */
  trailer?: string;
  /** Old/new lines consumed before this line (0-based positions). */
  oldBefore: number;
  newBefore: number;
}

export interface ParsedFullDiff {
  header: string;
  lines: DiffLine[];
}

/** A hidden stretch of lines [start, end) in the full line list. */
export interface Gap {
  start: number;
  end: number;
  /** Index of the visible region right after this gap (= its hunk-header order), or -1 for the trailing gap. */
  beforeRegion: number;
}

/** Parses a single-hunk full-file diff; returns null when expansion can't be supported (binary, no hunk, several hunks). */
export function parseFullDiff(diff: string): ParsedFullDiff | null {
  const rawLines = diff.split("\n");
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === "") rawLines.pop();
  const hunkStarts = rawLines.flatMap((line, index) => (line.startsWith("@@") ? [index] : []));
  if (hunkStarts.length !== 1) return null;

  const header = rawLines.slice(0, hunkStarts[0]).join("\n");
  const lines: DiffLine[] = [];
  let oldPos = 0;
  let newPos = 0;
  for (const raw of rawLines.slice(hunkStarts[0] + 1)) {
    if (raw.startsWith("\\")) {
      if (lines.length > 0) lines[lines.length - 1].trailer = raw;
      continue;
    }
    const kind = raw[0] === "+" || raw[0] === "-" ? raw[0] : " ";
    lines.push({ kind, text: raw.slice(1), oldBefore: oldPos, newBefore: newPos });
    if (kind !== "+") oldPos++;
    if (kind !== "-") newPos++;
  }
  // The full-file hunk must start at line 1, otherwise lines are missing above it.
  const hunkHeader = rawLines[hunkStarts[0]];
  if (!/^@@ -[01](,\d+)? \+[01](,\d+)? @@/.test(hunkHeader)) return null;
  return { header, lines };
}

/** Initial mask: every line within `context` lines of a change is visible. */
export function initialVisibility(lines: DiffLine[], context = DEFAULT_CONTEXT): boolean[] {
  const visible = lines.map(() => false);
  lines.forEach((line, index) => {
    if (line.kind === " ") return;
    for (let i = Math.max(0, index - context); i <= Math.min(lines.length - 1, index + context); i++) visible[i] = true;
  });
  return visible;
}

/** Lists hidden stretches, each tagged with the visible region that follows it. */
export function findGaps(visible: boolean[]): Gap[] {
  const gaps: Gap[] = [];
  let region = 0;
  let index = 0;
  while (index < visible.length) {
    if (visible[index]) {
      while (index < visible.length && visible[index]) index++;
      region++;
      continue;
    }
    const start = index;
    while (index < visible.length && !visible[index]) index++;
    gaps.push({ start, end: index, beforeRegion: index < visible.length ? region : -1 });
  }
  return gaps;
}

/** Reveals up to `step` lines of a gap: "up" = the lines just above the next region, "down" = just below the previous one, "all" = everything. */
export function expandGap(visible: boolean[], gap: Gap, direction: "up" | "down" | "all", step = EXPAND_STEP): boolean[] {
  const next = [...visible];
  let from = gap.start;
  let to = gap.end;
  if (direction === "up") from = Math.max(gap.start, gap.end - step);
  if (direction === "down") to = Math.min(gap.end, gap.start + step);
  for (let i = from; i < to; i++) next[i] = true;
  return next;
}

/** Rebuilds a unified diff containing only visible lines, one hunk per contiguous region. */
export function buildDiff(parsed: ParsedFullDiff, visible: boolean[]): string {
  const out = [parsed.header];
  let index = 0;
  while (index < parsed.lines.length) {
    if (!visible[index]) {
      index++;
      continue;
    }
    const regionStart = index;
    while (index < parsed.lines.length && visible[index]) index++;
    const region = parsed.lines.slice(regionStart, index);
    const oldCount = region.filter((line) => line.kind !== "+").length;
    const newCount = region.filter((line) => line.kind !== "-").length;
    // Unified diff convention: an empty side's start is the line before it.
    const oldStart = oldCount > 0 ? region[0].oldBefore + 1 : region[0].oldBefore;
    const newStart = newCount > 0 ? region[0].newBefore + 1 : region[0].newBefore;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const line of region) {
      out.push(line.kind + line.text);
      if (line.trailer) out.push(line.trailer);
    }
  }
  return out.join("\n") + "\n";
}
