import type { Element, ElementContent, Root, RootContent } from "hast";

// Static block elements keep block-level stream-in; only running prose splits into units.
const SKIPPED_TAGS = new Set([
  "pre",
  "code",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
  "svg",
  "math",
  "script",
  "style",
  "textarea",
]);
const SKIPPED_CLASS_PARTS = ["chat-markdown-math", "chat-markdown-shiki", "chat-markdown-mermaid"];
const SKIPPED_DATA_PROPERTIES = [
  "dataChatMarkdownArtifactTemplate",
  "dataMarkdownMermaid",
  "dataFootnotes",
  "dataFootnoteRef",
  "dataFootnoteBackref",
];
const CJK_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const WHITESPACE = /\s/u;
const BLUR_DELAY_STEP_MS = 40;
const MAX_BLUR_DELAY_MS = 320;
const MAX_TRACKED_STREAMS = 64;

/**
 * Session-level unit counts for streaming tail blocks. Bounded and keyed by stream + block,
 * so a remounted stream (thread switch, virtualized row) knows which units already arrived.
 */
const streamingBlurUnitCounts = new Map<string, number>();

export function getStreamingBlurUnitCount(streamKey: string): number {
  return streamingBlurUnitCounts.get(streamKey) ?? 0;
}

export function setStreamingBlurUnitCount(streamKey: string, unitCount: number): void {
  streamingBlurUnitCounts.delete(streamKey);
  streamingBlurUnitCounts.set(streamKey, unitCount);
  while (streamingBlurUnitCounts.size > MAX_TRACKED_STREAMS) {
    const oldest = streamingBlurUnitCounts.keys().next().value;
    if (oldest === undefined) break;
    streamingBlurUnitCounts.delete(oldest);
  }
}

let graphemeSegmenter: Intl.Segmenter | null = null;

function graphemes(text: string): string[] {
  if (typeof Intl.Segmenter === "function") {
    graphemeSegmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(graphemeSegmenter.segment(text), (entry) => entry.segment);
  }
  return Array.from(text);
}

interface Piece {
  readonly value: string;
  readonly unit: boolean;
}

function splitUnits(value: string): Piece[] {
  const pieces: Piece[] = [];
  let word = "";
  const flushWord = () => {
    if (word === "") return;
    pieces.push({ value: word, unit: true });
    word = "";
  };
  for (const grapheme of graphemes(value)) {
    if (CJK_CHARACTER.test(grapheme)) {
      flushWord();
      pieces.push({ value: grapheme, unit: true });
    } else if (WHITESPACE.test(grapheme)) {
      flushWord();
      pieces.push({ value: grapheme, unit: false });
    } else {
      word += grapheme;
    }
  }
  flushWord();
  return pieces;
}

function hasSkippedClass(node: Element): boolean {
  const className: unknown = node.properties.className;
  const classes: string[] = Array.isArray(className)
    ? className.map(String)
    : typeof className === "string"
      ? className.split(/\s+/)
      : [];
  return classes.some((name) => SKIPPED_CLASS_PARTS.some((part) => name.includes(part)));
}

function isSkippedElement(node: Element): boolean {
  if (SKIPPED_TAGS.has(node.tagName.toLowerCase())) return true;
  if (hasSkippedClass(node)) return true;
  return SKIPPED_DATA_PROPERTIES.some((property) => property in node.properties);
}

export interface StreamingBlurOptions {
  /** First prose unit index that arrived after the previous rendered chunk. */
  readonly firstNewUnit?: number;
  /** Delays assigned earlier in this mounted tail block; keeps their spans stable. */
  readonly animatedDelays?: ReadonlyMap<number, number>;
}

export interface StreamingBlurResult {
  readonly tree: Root;
  readonly unitCount: number;
  readonly animatedDelays: ReadonlyMap<number, number>;
  readonly addedUnits: boolean;
}

interface Walk {
  unitIndex: number;
  firstNewUnit: number;
  animatedDelays: Map<number, number>;
  addedUnits: boolean;
}

function streamingBlurDelay(unitIndex: number, firstNewUnit: number): number {
  return Math.min(MAX_BLUR_DELAY_MS, (unitIndex - firstNewUnit) * BLUR_DELAY_STEP_MS);
}

function transformChildren(
  children: ReadonlyArray<RootContent | ElementContent>,
  walk: Walk,
): Array<RootContent | ElementContent> {
  const output: Array<RootContent | ElementContent> = [];
  for (const child of children) {
    if (child.type === "text") {
      const pieces = splitUnits(child.value);
      if (!pieces.some((piece) => piece.unit)) {
        output.push(child);
        continue;
      }
      let pendingText = "";
      const flushPendingText = () => {
        if (pendingText === "") return;
        output.push({ type: "text", value: pendingText });
        pendingText = "";
      };
      for (const piece of pieces) {
        if (!piece.unit) {
          pendingText += piece.value;
          continue;
        }
        const unitIndex = walk.unitIndex++;
        let delay = walk.animatedDelays.get(unitIndex);
        if (delay === undefined && unitIndex >= walk.firstNewUnit) {
          delay = streamingBlurDelay(unitIndex, walk.firstNewUnit);
          walk.animatedDelays.set(unitIndex, delay);
          walk.addedUnits = true;
        }
        if (delay === undefined) {
          pendingText += piece.value;
          continue;
        }
        flushPendingText();
        output.push({
          type: "element",
          tagName: "span",
          properties: {
            dataBdBlurUnit: "",
            dataBdBlurNew: "",
            style: `--bd-blur-delay: ${delay}ms`,
          },
          children: [{ type: "text", value: piece.value }],
        });
      }
      flushPendingText();
      continue;
    }
    if (child.type === "element" && !isSkippedElement(child)) {
      output.push({
        ...child,
        children: transformChildren(child.children, walk) as ElementContent[],
      });
      continue;
    }
    output.push(child);
  }
  return output;
}

/**
 * Wraps the newly arrived prose suffix in word/CJK-grapheme unit spans. Units from earlier
 * chunks keep their assigned delay (and its span); units known to have arrived before a
 * remount stay plain text, so only the new suffix enters `@starting-style`.
 */
export function addStreamingBlurUnits(
  tree: Root,
  { firstNewUnit = 0, animatedDelays = new Map<number, number>() }: StreamingBlurOptions = {},
): StreamingBlurResult {
  const walk: Walk = {
    unitIndex: 0,
    firstNewUnit,
    animatedDelays: new Map(animatedDelays),
    addedUnits: false,
  };
  const nextTree: Root = {
    ...tree,
    children: transformChildren(tree.children, walk) as RootContent[],
  };
  return {
    tree: nextTree,
    unitCount: walk.unitIndex,
    animatedDelays: walk.animatedDelays,
    addedUnits: walk.addedUnits,
  };
}
