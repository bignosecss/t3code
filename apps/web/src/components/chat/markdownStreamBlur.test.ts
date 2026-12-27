import { toHtml } from "hast-util-to-html";
import { describe, expect, it } from "vite-plus/test";

import { wordsHast, type WordsHastOptions } from "../../markdown/wordsHast";
import { addStreamingBlurUnits } from "./markdownStreamBlur";

const OPTIONS: WordsHastOptions = {
  math: false,
  breaks: false,
  escapeHtml: false,
  insights: false,
  extensions: {},
};

const blurHtml = (markdown: string, options: Partial<WordsHastOptions> = {}) =>
  toHtml(addStreamingBlurUnits(wordsHast(markdown, { ...OPTIONS, ...options })));

describe("addStreamingBlurUnits", () => {
  it("wraps Latin words and CJK graphemes in staggered unit spans", () => {
    const html = blurHtml("Hi 世界");

    expect(html).toContain('<span data-bd-blur-unit="" style="--bd-blur-delay: 0ms">Hi</span>');
    expect(html).toContain('style="--bd-blur-delay: 40ms">世</span>');
    expect(html).toContain('style="--bd-blur-delay: 80ms">界</span>');
  });

  it("caps the staggered delay at 320ms", () => {
    const words = Array.from({ length: 12 }, (_, index) => `w${index}`).join(" ");
    const html = blurHtml(words);
    const delays = [...html.matchAll(/--bd-blur-delay: (\d+)ms/g)].map((match) => Number(match[1]));
    expect(delays.slice(0, 10)).toEqual([0, 40, 80, 120, 160, 200, 240, 280, 320, 0]);
    expect(Math.max(...delays)).toBe(320);
  });

  it("keeps code, tables, and math on block-level stream-in", () => {
    const html = blurHtml(
      "Plain `code` and $x^2$\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```ts\nconst a = 1;\n```",
      { math: true },
    );

    expect(html).toContain('<span data-bd-blur-unit=""');
    expect(html).toMatch(/<code[^>]*>code<\/code>/);
    expect(html).not.toMatch(/<code[^>]*>\s*<span data-bd-blur-unit/);
    expect(html).toMatch(/<td[^>]*>1<\/td>/);
    expect(html).not.toMatch(/<td[^>]*>\s*<span data-bd-blur-unit/);
    expect(html).toContain("const a = 1;");
    expect(html).not.toMatch(/<pre[\s\S]*data-bd-blur-unit/);
    expect(html).not.toMatch(/<svg[\s\S]*data-bd-blur-unit/);
  });
});
