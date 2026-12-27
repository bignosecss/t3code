import { toHtml } from "hast-util-to-html";
import { describe, expect, it } from "vite-plus/test";

import { wordsHast, type WordsHastOptions } from "../../markdown/wordsHast";
import { addStreamingBlurUnits, type StreamingBlurOptions } from "./markdownStreamBlur";

const OPTIONS: WordsHastOptions = {
  math: false,
  breaks: false,
  escapeHtml: false,
  insights: false,
  extensions: {},
};

const blur = (
  markdown: string,
  options: StreamingBlurOptions = {},
  extra: Partial<WordsHastOptions> = {},
) => {
  const result = addStreamingBlurUnits(wordsHast(markdown, { ...OPTIONS, ...extra }), options);
  return { ...result, html: toHtml(result.tree) };
};

const delays = (html: string) =>
  [...html.matchAll(/--bd-blur-delay: (\d+)ms/g)].map((match) => Number(match[1]));

const words = (count: number) => Array.from({ length: count }, (_, index) => `w${index}`).join(" ");

describe("addStreamingBlurUnits", () => {
  it("wraps newly arrived Latin words and CJK graphemes with staggered delays", () => {
    const { html, unitCount } = blur("Hi 世界");

    expect(unitCount).toBe(3);
    expect(html).toContain(
      '<span data-bd-blur-unit="" data-bd-blur-new="" style="--bd-blur-delay: 0ms">Hi</span>',
    );
    expect(html).toContain('style="--bd-blur-delay: 40ms">世</span>');
    expect(html).toContain('style="--bd-blur-delay: 80ms">界</span>');
  });

  it("saturates at 320ms instead of wrapping after nine units", () => {
    const { html, unitCount } = blur(words(12), { firstNewUnit: 0 });

    expect(unitCount).toBe(12);
    expect(delays(html)).toEqual([0, 40, 80, 120, 160, 200, 240, 280, 320, 320, 320, 320]);
  });

  it("starts a single-word append at 0ms after a long stream and keeps prior delays stable", () => {
    const longStream = blur(words(12), { firstNewUnit: 0 });
    const appended = blur(words(13), {
      firstNewUnit: 12,
      animatedDelays: longStream.animatedDelays,
    });

    const nextDelays = delays(appended.html);
    expect(nextDelays.slice(0, 12)).toEqual(delays(longStream.html));
    expect(nextDelays[12]).toBe(0);
    expect(appended.addedUnits).toBe(true);
  });

  it("does not replay prior units on remount and only wraps the new suffix", () => {
    const remounted = blur(words(12), { firstNewUnit: 12 });

    expect(remounted.html).not.toContain("data-bd-blur-unit");
    expect(remounted.html).not.toContain("data-bd-blur-new");
    expect(remounted.addedUnits).toBe(false);

    const appendedAfterRemount = blur(words(13), {
      firstNewUnit: 12,
      animatedDelays: remounted.animatedDelays,
    });
    expect([...appendedAfterRemount.html.matchAll(/data-bd-blur-unit=""/g)]).toHaveLength(1);
    expect([...appendedAfterRemount.html.matchAll(/data-bd-blur-new=""/g)]).toHaveLength(1);
    expect(delays(appendedAfterRemount.html)).toEqual([0]);
  });

  it("keeps code, tables, and math on block-level stream-in", () => {
    const { html } = blur(
      "Plain `code` and $x^2$\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```ts\nconst a = 1;\n```",
      { firstNewUnit: 0 },
      { math: true },
    );

    expect(html).toContain('data-bd-blur-unit=""');
    expect(html).toMatch(/<code[^>]*>code<\/code>/);
    expect(html).not.toMatch(/<code[^>]*>\s*<span data-bd-blur-unit/);
    expect(html).toMatch(/<td[^>]*>1<\/td>/);
    expect(html).not.toMatch(/<td[^>]*>\s*<span data-bd-blur-unit/);
    expect(html).toContain("const a = 1;");
    expect(html).not.toMatch(/<pre[\s\S]*data-bd-blur-unit/);
    expect(html).not.toMatch(/<svg[\s\S]*data-bd-blur-unit/);
  });
});
