import { BDESIGN_THEME_ID } from "@t3tools/shared/themePalettes";
import { describe, expect, it } from "vite-plus/test";

import "~/index.css";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

import { render } from "../../../test/render";
import { applyThemeCss, readAppliedThemeCss } from "../../themeCss";
import { applyThemePalette } from "../../themePalette";
import { designKitForTheme, skinCssForTheme } from "../designKits";
import { bdesignSkinCss } from "./skin";

function applyBdesignTheme(): Disposable {
  applyThemePalette(BDESIGN_THEME_ID);
  return {
    [Symbol.dispose]() {
      applyThemeCss(undefined);
      delete document.documentElement.dataset.designKit;
      delete document.documentElement.dataset.themeId;
    },
  };
}

describe("designKitForTheme", () => {
  it("maps bdesign to its skin", () => {
    expect(designKitForTheme(BDESIGN_THEME_ID)).toMatchObject({ id: "bdesign" });
    expect(skinCssForTheme(BDESIGN_THEME_ID)).toBe(bdesignSkinCss);
  });

  it("falls back to the default kit for every other theme", () => {
    const themeIds = ["t3-chat", "grove", "custom-theme", undefined];
    expect(themeIds.map((themeId) => designKitForTheme(themeId).id)).toEqual([
      "default",
      "default",
      "default",
      "default",
    ]);
    expect(themeIds.map((themeId) => skinCssForTheme(themeId))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("bdesign skin", () => {
  it("styles rendered primitives through the theme engine", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Button>Save</Button>
        <Input aria-label="Name" />
      </div>,
    );

    const button = screen.container.querySelector<HTMLElement>('[data-slot="button"]');
    const inputControl = screen.container.querySelector<HTMLElement>('[data-slot="input-control"]');
    if (!button || !inputControl) throw new Error("Expected the button and input to render");

    expect(document.documentElement.dataset.designKit).toBe("bdesign");
    expect(getComputedStyle(button).borderRadius).toBe("9999px");
    expect(getComputedStyle(inputControl).borderRadius).toBe("10px");
  });

  it("removes the skin when switching back to an official theme", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Button>Save</Button>
      </div>,
    );

    const button = screen.container.querySelector<HTMLElement>('[data-slot="button"]');
    if (!button) throw new Error("Expected the button to render");
    expect(getComputedStyle(button).borderRadius).toBe("9999px");
    expect(readAppliedThemeCss()).toContain('[data-slot="button"]');

    applyThemePalette("t3-chat");

    expect(document.documentElement.dataset.themeId).toBe("t3-chat");
    expect(document.documentElement.dataset.designKit).toBe("default");
    expect(getComputedStyle(button).borderRadius).not.toBe("9999px");
    expect(readAppliedThemeCss()).not.toContain('[data-slot="button"]');
  });

  it("clears the skin on the standard no-palette branch", async () => {
    using _theme = applyBdesignTheme();
    await using screen = await render(
      <div>
        <Button>Save</Button>
      </div>,
    );

    const button = screen.container.querySelector<HTMLElement>('[data-slot="button"]');
    if (!button) throw new Error("Expected the button to render");
    expect(getComputedStyle(button).borderRadius).toBe("9999px");

    applyThemePalette("light");

    expect(document.documentElement.dataset.themeId).toBeUndefined();
    expect(document.documentElement.dataset.designKit).toBeUndefined();
    expect(document.documentElement.style.getPropertyValue("--app-theme-canvas")).toBe("");
    expect(getComputedStyle(button).borderRadius).not.toBe("9999px");
    expect(readAppliedThemeCss()).not.toContain('[data-slot="button"]');
  });
});
