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
const MAX_BLUR_DELAY_MS = 320;
const BLUR_DELAY_STEP_MS = 40;
const BLUR_DELAY_PHASES = Math.floor(MAX_BLUR_DELAY_MS / BLUR_DELAY_STEP_MS) + 1;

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

interface Walk {
  unitIndex: number;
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
      for (const piece of pieces) {
        if (!piece.unit) {
          output.push({ type: "text", value: piece.value });
          continue;
        }
        const unitIndex = walk.unitIndex++;
        const delay = Math.min(
          MAX_BLUR_DELAY_MS,
          (unitIndex % BLUR_DELAY_PHASES) * BLUR_DELAY_STEP_MS,
        );
        output.push({
          type: "element",
          tagName: "span",
          properties: {
            dataBdBlurUnit: "",
            style: `--bd-blur-delay: ${delay}ms`,
          },
          children: [{ type: "text", value: piece.value }],
        });
      }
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
 * Wraps running prose in word/CJK-grapheme units for the bdesign blur-in transition.
 * Deterministic per tree so React keeps existing unit spans across streaming updates.
 */
export function addStreamingBlurUnits(tree: Root): Root {
  const walk: Walk = { unitIndex: 0 };
  return { ...tree, children: transformChildren(tree.children, walk) as RootContent[] };
}
